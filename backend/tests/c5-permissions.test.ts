import { describe, expect, it, vi } from 'vitest';

/**
 * Les contrôleurs sont remplacés par un handler neutre : on teste exactement le
 * câblage route → authenticate → requireRole → contrôleur, sans base de données.
 */
vi.mock('../src/middleware/auth', () => ({
  authenticate: (req: any, res: any, next: any) => {
    const header = req.header('x-test-roles');
    if (!header) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    req.user = {
      id: '99999999-9999-4999-8999-999999999999',
      email: 'test@example.test',
      display_name: null,
      roles: String(header).split(','),
    };
    next();
  },
  currentUser: (req: any) => req.user,
}));

vi.mock('../src/modules/accommodation/accommodation.controller', async () => {
  const { okHandler } = await import('./helpers/mocks');
  return Object.fromEntries([
    'listBlocks', 'createBlock', 'updateBlock', 'deleteBlock', 'listRooms', 'createRoom',
    'updateRoom', 'deleteRoom', 'assignRoom', 'cancelAssignment', 'getMemberAccommodation',
    'getRoomByNumber', 'getOccupancy', 'exportRooms',
  ].map((name) => [name, okHandler]));
});
vi.mock('../src/modules/catering/catering.controller', async () => {
  const { okHandler } = await import('./helpers/mocks');
  return Object.fromEntries(['exportMeals', 'getHistory', 'getReports', 'getStatus', 'validateMeal']
    .map((name) => [name, okHandler]));
});
vi.mock('../src/modules/payments/payments.controller', async () => {
  const { okHandler } = await import('./helpers/mocks');
  return Object.fromEntries([
    'cancelTransaction', 'createCollective', 'createIndividual', 'createRate', 'deactivateRate',
    'getMemberHistory', 'getStatus', 'getTransaction', 'listRates', 'listTypes', 'updateRate',
  ].map((name) => [name, okHandler]));
});
vi.mock('../src/modules/receipts/receipts.controller', async () => {
  const { okHandler } = await import('./helpers/mocks');
  return Object.fromEntries(['cancel', 'download', 'generate', 'generateCollective', 'getById', 'getPdf', 'list']
    .map((name) => [name, okHandler]));
});
vi.mock('../src/modules/admin/users.service', () => ({
  listAllAuthUsers: vi.fn(async () => []),
  loadProfiles: vi.fn(async () => new Map()),
  loadRolesByUser: vi.fn(async () => new Map()),
  toAdminUserView: (user: unknown) => user,
  countActiveAdmins: vi.fn(async () => 2),
  getProfile: vi.fn(async () => ({ is_active: true })),
  getRoles: vi.fn(async () => []),
  getAuthUser: vi.fn(async () => ({})),
  loadProfilesByIds: vi.fn(async () => new Map()),
}));
vi.mock('../src/modules/reports/reports.controller', async () => {
  const { okHandler } = await import('./helpers/mocks');
  return { exportFinancialReport: okHandler, getFinancialReport: okHandler };
});
vi.mock('../src/modules/members/members.controller', async () => {
  const { okHandler } = await import('./helpers/mocks');
  return Object.fromEntries([
    'createMemberRecord', 'deleteNotSupported', 'downloadTemplate', 'getCountries', 'getMember',
    'getPublicUrl', 'importConfirm', 'importPreview', 'listMembers', 'revokeMemberQrCode',
    'updateMemberRecord',
  ].map((name) => [name, okHandler]));
});

import request from 'supertest';
import app from '../src/app';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

interface Endpoint {
  name: string;
  method: Method;
  path: string;
  allowed: string[];
  denied: string[];
}

const ALL_ROLES = [
  'admin', 'member_manager', 'accommodation_manager', 'catering_manager',
  'cashier', 'finance_manager',
];

const endpoints: Endpoint[] = [
  { name: 'création bloc hébergement', method: 'post', path: '/api/accommodation/blocks', allowed: ['admin', 'accommodation_manager'], denied: ['cashier', 'catering_manager'] },
  { name: 'suppression chambre', method: 'delete', path: '/api/accommodation/rooms/1', allowed: ['admin'], denied: ['accommodation_manager', 'cashier'] },
  { name: 'affectation chambre', method: 'post', path: '/api/accommodation/assign', allowed: ['admin', 'accommodation_manager'], denied: ['member_manager', 'finance_manager'] },
  { name: 'validation repas', method: 'post', path: '/api/catering/validate', allowed: ['admin', 'catering_manager'], denied: ['cashier', 'accommodation_manager'] },
  { name: 'rapport restauration', method: 'get', path: '/api/catering/reports', allowed: ALL_ROLES, denied: [] },
  { name: 'paiement individuel', method: 'post', path: '/api/payments/individual', allowed: ['admin', 'cashier', 'finance_manager'], denied: ['member_manager', 'catering_manager'] },
  { name: 'paiement collectif', method: 'post', path: '/api/payments/collective', allowed: ['admin', 'cashier', 'finance_manager'], denied: ['member_manager', 'accommodation_manager'] },
  { name: 'annulation transaction', method: 'post', path: '/api/payments/transactions/1/cancel', allowed: ['admin', 'finance_manager'], denied: ['cashier', 'member_manager'] },
  { name: 'statut des paiements', method: 'get', path: '/api/payments/status', allowed: ['admin', 'cashier', 'finance_manager', 'member_manager'], denied: ['catering_manager', 'accommodation_manager'] },
  { name: 'génération reçu', method: 'post', path: '/api/receipts/generate', allowed: ['admin', 'cashier', 'finance_manager'], denied: ['member_manager', 'catering_manager'] },
  { name: 'annulation reçu', method: 'post', path: '/api/receipts/1/cancel', allowed: ['admin', 'finance_manager'], denied: ['cashier', 'member_manager'] },
  { name: 'lecture rapport financier', method: 'get', path: '/api/reports/financial', allowed: ['admin', 'finance_manager', 'cashier'], denied: ['member_manager', 'catering_manager'] },
  { name: 'export rapport financier', method: 'get', path: '/api/reports/financial/export', allowed: ['admin', 'finance_manager'], denied: ['cashier', 'member_manager'] },
  { name: 'gestion utilisateurs', method: 'get', path: '/api/admin/users', allowed: ['admin'], denied: ['finance_manager', 'cashier'] },
];

function call(endpoint: Endpoint, roles?: string) {
  const req = request(app)[endpoint.method](endpoint.path);
  return roles ? req.set('x-test-roles', roles) : req;
}

describe('C.5 — matrice de permissions (14 endpoints)', () => {
  it.each(endpoints)('$name : roles autorisés', async (endpoint) => {
    for (const role of endpoint.allowed) {
      const response = await call(endpoint, role);
      expect(response.status, `${endpoint.path} avec ${role}`).toBe(200);
    }
  });

  it.each(endpoints)('$name : roles refusés (403)', async (endpoint) => {
    for (const role of endpoint.denied) {
      const response = await call(endpoint, role);
      expect(response.status, `${endpoint.path} avec ${role}`).toBe(403);
    }
  });

  it.each(endpoints)('$name : JWT obligatoire (401)', async (endpoint) => {
    const response = await call(endpoint);
    expect(response.status).toBe(401);
  });

  it('couvre au moins 14 endpoints et 6 rôles applicatifs', () => {
    expect(endpoints).toHaveLength(14);
    expect(ALL_ROLES).toHaveLength(6);
  });
});
