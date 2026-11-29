import { supabaseAdmin } from './supabaseAdmin';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityTable: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}

/**
 * Écrit un événement dans audit_logs.
 * Les tokens QR (clair OU hash) ne doivent JAMAIS être passés dans details.
 * Un échec d'audit ne fait pas échouer l'opération métier, mais est signalé.
 */
export async function logAudit(entry: AuditEntry): Promise<void> {
  const { error } = await supabaseAdmin.from('audit_logs').insert({
    actor_id: entry.actorId ?? null,
    action: entry.action,
    entity_table: entry.entityTable,
    entity_id: entry.entityId ?? null,
    details: entry.details ?? {},
  });

  if (error) {
    console.error('[audit] Impossible d\'écrire dans audit_logs :', error.message);
  }
}
