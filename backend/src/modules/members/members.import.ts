import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import * as XLSX from 'xlsx';
import { MEMBER_ROLES, type MemberRole } from '../../domain/roles';
import { env } from '../../config/env';
import { db, withTransaction } from '../../services/db';
import { badRequest } from '../../types/errors';
import { listCountries, type CountryDTO } from './members.service';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_ROWS = 2000;
const PARSE_TIMEOUT_MS = 15_000;
const TOKEN_TTL_MS = 15 * 60 * 1000;

export interface ImportValidRow {
  line: number;
  member_id: string;
  first_name: string;
  last_name: string;
  country_name: string;
  role: MemberRole;
}

interface ResolvedRow extends ImportValidRow {
  country_id: number;
}

export interface ImportError {
  line: number;
  column: string;
  message: string;
  raw_value: string;
}

export interface ImportDuplicate {
  line: number;
  member_id: string;
}

export interface ImportPreview {
  columns_detected: string[];
  format: 'A' | 'B';
  total_rows: number;
  valid_rows: ImportValidRow[];
  errors: ImportError[];
  duplicates_in_file: ImportDuplicate[];
  duplicates_in_db: ImportDuplicate[];
  warnings: string[];
  preview_token: string;
}

export interface AnalyzeResult {
  preview: ImportPreview;
  insertRows: ResolvedRow[];
  fileHash: string;
}

function normalizeText(value: string): string {
  return value
    .trim()
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function normalizeHeader(value: string): string {
  return normalizeText(value).replace(/[\s_-]/g, '');
}

function fail(line: number, column: string, message: string, rawValue: string): ImportError {
  return { line, column, message, raw_value: rawValue };
}

function validateUpload(file: Express.Multer.File | undefined): Buffer {
  if (!file) {
    throw badRequest('file_required', 'Fichier manquant (champ « file »).');
  }
  if (!/\.xlsx$/i.test(file.originalname)) {
    throw badRequest('invalid_file_type', 'Seuls les fichiers .xlsx sont acceptés.');
  }
  if (file.size > MAX_FILE_SIZE || file.buffer.length > MAX_FILE_SIZE) {
    throw badRequest('file_too_large', 'Fichier trop volumineux (5 Mo maximum).');
  }
  // Signature ZIP/PK — garde-fou contre un simple renommage en .xlsx.
  const signature = file.buffer.subarray(0, 4);
  if (
    signature.length < 4 ||
    signature[0] !== 0x50 ||
    signature[1] !== 0x4b ||
    signature[2] !== 0x03 ||
    signature[3] !== 0x04
  ) {
    throw badRequest('invalid_file_type', 'Signature XLSX invalide.');
  }
  return file.buffer;
}

export function fileHash(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

/** Garde-fou de 15 s autour du parseur SheetJS. */
async function withParseTimeout<T>(work: () => T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(work),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(badRequest('parse_timeout', 'Analyse du fichier trop longue.')),
          PARSE_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface ParsedSheet {
  columns: string[];
  rows: Array<Record<string, unknown>>;
}

async function parseWorkbook(buffer: Buffer): Promise<ParsedSheet> {
  return withParseTimeout(() => {
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
    } catch {
      throw badRequest('invalid_xlsx', 'Fichier XLSX illisible ou corrompu.');
    }

    const sheetName = workbook.SheetNames[0];
    const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
    if (!sheet) {
      throw badRequest('invalid_xlsx', 'Aucune feuille lisible dans le fichier.');
    }

    const headerMatrix = XLSX.utils.sheet_to_json<string[]>(sheet, {
      header: 1,
      defval: '',
      raw: false,
    });
    const columns = (headerMatrix[0] ?? [])
      .map((value) => String(value ?? '').trim())
      .filter(Boolean);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: false,
    });

    return { columns, rows };
  });
}

function buildColumnMap(keys: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const key of keys) {
    const normalized = normalizeHeader(key);
    if (!normalized) continue;
    if (['id', 'memberid'].includes(normalized)) map.set('id', key);
    else if (normalized === 'prenom') map.set('first_name', key);
    else if (normalized === 'nomcomplet') map.set('full_name', key);
    else if (normalized === 'nom') map.set('last_name', key);
    else if (normalized === 'pays') map.set('country', key);
    else if (normalized === 'role') map.set('role', key);
    // Toute autre colonne (dont « Catégorie ») est volontairement ignorée.
  }
  return map;
}

function valueOf(row: Record<string, unknown>, columnMap: Map<string, string>, key: string): string {
  const actual = columnMap.get(key);
  if (!actual) return '';
  return String(row[actual] ?? '').trim();
}

/**
 * Parse + valide un fichier SANS aucune écriture en base.
 * Le jeton signé est ajouté par le contrôleur (il dépend du hash du fichier).
 */
export async function analyzeFile(file: Express.Multer.File | undefined): Promise<AnalyzeResult> {
  const buffer = validateUpload(file);
  const hash = fileHash(buffer);
  const { columns, rows } = await parseWorkbook(buffer);

  if (rows.length > MAX_ROWS) {
    throw badRequest('too_many_rows', `${MAX_ROWS} lignes maximum par import.`, {
      max_rows: MAX_ROWS,
      received: rows.length,
    });
  }

  const sourceKeys = rows.length > 0 ? Object.keys(rows[0]!) : columns;
  const columnMap = buildColumnMap(sourceKeys);
  const format: 'A' | 'B' | null =
    columnMap.has('first_name') && columnMap.has('last_name')
      ? 'A'
      : columnMap.has('full_name')
        ? 'B'
        : null;

  if (!format) {
    throw badRequest(
      'invalid_columns',
      'Colonnes requises : ID, Prénom, Nom, Pays, Rôle (format A) ou ID, Nom complet, Pays, Rôle (format B).',
      { columns_detected: columns },
    );
  }

  const required =
    format === 'A'
      ? ['id', 'first_name', 'last_name', 'country', 'role']
      : ['id', 'full_name', 'country', 'role'];
  const missing = required.filter((key) => !columnMap.has(key));
  if (missing.length > 0) {
    throw badRequest('invalid_columns', 'Colonnes obligatoires manquantes.', {
      columns_detected: columns,
      missing,
    });
  }

  const countries = await listCountries();
  const countriesByKey = new Map<string, CountryDTO>();
  for (const country of countries) {
    countriesByKey.set(normalizeText(country.iso2), country);
    countriesByKey.set(normalizeText(country.name), country);
  }
  const rolesByKey = new Map<string, MemberRole>(
    MEMBER_ROLES.map((role) => [normalizeText(role), role]),
  );

  const errors: ImportError[] = [];
  const duplicatesInFile: ImportDuplicate[] = [];
  const valid: ResolvedRow[] = [];
  const seenIds = new Map<string, number>();

  rows.forEach((row, index) => {
    const line = index + 2;
    const memberId = valueOf(row, columnMap, 'id');

    if (!memberId) {
      errors.push(fail(line, 'ID', 'Identifiant manquant.', memberId));
      return;
    }
    if (memberId.length > 100) {
      errors.push(fail(line, 'ID', 'Identifiant trop long (100 caractères max).', memberId));
      return;
    }
    if (seenIds.has(memberId)) {
      duplicatesInFile.push({ line, member_id: memberId });
      return;
    }
    seenIds.set(memberId, line);

    const firstName = valueOf(row, columnMap, format === 'A' ? 'first_name' : 'full_name');
    const lastName = format === 'A' ? valueOf(row, columnMap, 'last_name') : '-';
    if (!firstName) {
      errors.push(
        fail(line, format === 'A' ? 'Prénom' : 'Nom complet', 'Nom manquant.', firstName),
      );
      return;
    }
    if (format === 'A' && !lastName) {
      errors.push(fail(line, 'Nom', 'Nom manquant.', lastName));
      return;
    }
    if (firstName.length > 120 || lastName.length > 120) {
      errors.push(fail(line, format === 'A' ? 'Prénom' : 'Nom complet', 'Nom trop long.', firstName));
      return;
    }

    const countryRaw = valueOf(row, columnMap, 'country');
    const country = countriesByKey.get(normalizeText(countryRaw));
    if (!countryRaw) {
      errors.push(fail(line, 'Pays', 'Pays manquant.', countryRaw));
      return;
    }
    if (!country) {
      errors.push(fail(line, 'Pays', 'Pays inconnu.', countryRaw));
      return;
    }

    const roleRaw = valueOf(row, columnMap, 'role');
    const role = rolesByKey.get(normalizeText(roleRaw));
    if (!roleRaw) {
      errors.push(fail(line, 'Rôle', 'Rôle manquant.', roleRaw));
      return;
    }
    if (!role) {
      errors.push(fail(line, 'Rôle', 'Rôle invalide.', roleRaw));
      return;
    }

    valid.push({
      line,
      member_id: memberId,
      first_name: firstName,
      last_name: lastName,
      country_name: country.name,
      country_id: country.id,
      role,
    });
  });

  const duplicatesInDb: ImportDuplicate[] = [];
  let insertRows = valid;
  if (valid.length > 0) {
    const { rows: existing } = await db.query<{ member_id: string }>(
      'SELECT member_id FROM public.members WHERE member_id = ANY($1::text[])',
      [valid.map((row) => row.member_id)],
    );
    const existingIds = new Set(existing.map((row) => row.member_id));
    const lineById = new Map(valid.map((row) => [row.member_id, row.line]));
    for (const memberId of existingIds) {
      duplicatesInDb.push({ line: lineById.get(memberId) ?? 0, member_id: memberId });
    }
    insertRows = valid.filter((row) => !existingIds.has(row.member_id));
  }

  const validRows: ImportValidRow[] = insertRows.map((row) => ({
    line: row.line,
    member_id: row.member_id,
    first_name: row.first_name,
    last_name: row.last_name,
    country_name: row.country_name,
    role: row.role,
  }));

  const warnings =
    format === 'B'
      ? [
          'Format B détecté : « Nom complet » est stocké dans Prénom et Nom vaut « - ». Utilisez le modèle (format A) pour séparer prénom et nom.',
        ]
      : [];

  return {
    preview: {
      columns_detected: columns,
      format,
      total_rows: rows.length,
      valid_rows: validRows,
      errors,
      duplicates_in_file: duplicatesInFile,
      duplicates_in_db: duplicatesInDb,
      warnings,
      preview_token: '', // renseigné par le contrôleur
    },
    insertRows,
    fileHash: hash,
  };
}

/** HMAC court : HMAC(fileHash + timestamp) tronqué à 32 hex + timestamp. */
function signature(fileHash: string, timestamp: number): string {
  return createHmac('sha256', env.SUPABASE_JWT_SECRET)
    .update(`${fileHash}:${timestamp}`)
    .digest('hex')
    .slice(0, 32);
}

export function createPreviewToken(fileHash: string): string {
  const timestamp = Date.now();
  return `${timestamp}.${signature(fileHash, timestamp)}`;
}

export function verifyPreviewToken(token: string, fileHash: string): void {
  const parts = token.split('.');
  if (parts.length !== 2 || !/^\d+$/.test(parts[0]!) || parts[1]!.length !== 32) {
    throw badRequest('hash_mismatch', 'Jeton d\'import invalide.');
  }

  const timestamp = Number(parts[0]);
  if (!Number.isSafeInteger(timestamp) || Date.now() - timestamp > TOKEN_TTL_MS || timestamp > Date.now() + 60_000) {
    throw badRequest('expired', 'Session d\'import expirée, recommencez.');
  }

  const expected = signature(fileHash, timestamp);
  const received = Buffer.from(parts[1]!, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  if (
    received.length !== expectedBuffer.length ||
    !timingSafeEqual(received, expectedBuffer)
  ) {
    throw badRequest('hash_mismatch', 'Le fichier a changé entre la prévisualisation et la confirmation.');
  }
}

/** Insertion de toutes les lignes valides en UNE transaction PostgreSQL. */
export async function insertMembers(
  rows: ResolvedRow[],
): Promise<Array<{ id: string; member_id: string }>> {
  if (rows.length === 0) return [];

  return withTransaction(async (client) => {
    const values: unknown[] = [];
    const tuples = rows.map((row, index) => {
      const base = index * 5;
      values.push(row.member_id, row.first_name, row.last_name, row.country_id, row.role);
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}::bigint, $${base + 5}::public.member_role)`;
    });

    const sql = `
      INSERT INTO public.members (member_id, first_name, last_name, country_id, role)
      SELECT v.member_id, v.first_name, v.last_name, v.country_id::bigint, v.role::public.member_role
      FROM (VALUES ${tuples.join(',')}) AS v(member_id, first_name, last_name, country_id, role)
      ON CONFLICT (member_id) DO NOTHING
      RETURNING id, member_id
    `;
    const { rows: inserted } = await client.query<{ id: string; member_id: string }>(sql, values);
    return inserted;
  });
}

/** Modèle XLSX : format A + ligne d'exemple + onglet Instructions. */
export function buildTemplate(): Buffer {
  const workbook = XLSX.utils.book_new();

  const members = XLSX.utils.aoa_to_sheet([
    ['ID', 'Prénom', 'Nom', 'Pays', 'Rôle'],
    ['KYO-001', 'Amine', 'BENALI', 'DZ', 'athlete'],
    ['KYO-002', 'Sarah', 'KARIM', 'Maroc', 'coach'],
  ]);
  XLSX.utils.book_append_sheet(workbook, members, 'Membres');

  const instructions = XLSX.utils.aoa_to_sheet([
    ['IMPORT DES MEMBRES'],
    [],
    ['Format A (recommandé)'],
    ['ID', 'Prénom', 'Nom', 'Pays', 'Rôle'],
    ['KYO-001', 'Amine', 'BENALI', 'DZ', 'athlete'],
    [],
    ['Format B (rétrocompatible)'],
    ['ID', 'Nom complet', 'Pays', 'Rôle'],
    ['KYO-003', 'Amine BENALI', 'DZ', 'athlete'],
    ['En format B, le texte complet est stocké dans Prénom et Nom vaut "-".'],
    [],
    ['Pays'],
    ['Code ISO2 (ex. DZ, MA) ou nom exact (ex. Algérie, Maroc), insensible à la casse.'],
    [],
    ['Rôle (valeurs acceptées)'],
    ...MEMBER_ROLES.map((role) => [role]),
    [],
    ['La colonne Catégorie est ignorée : elle n\'existe pas dans le schéma actuel.'],
    ['5 Mo maximum, 2000 lignes maximum, fichier .xlsx uniquement.'],
  ]);
  XLSX.utils.book_append_sheet(workbook, instructions, 'Instructions');

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}
