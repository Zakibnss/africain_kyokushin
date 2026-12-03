import { describe, expect, it } from 'vitest';
import { extractRegistrationId } from './qr';

describe('extractRegistrationId — contenu QR → ID membre', () => {
  it('extrait l’ID d’une URL publique /scan/:registration_id', () => {
    expect(extractRegistrationId('https://africainkyokushin.vercel.app/scan/KYK-001')).toEqual({
      ok: true,
      id: 'KYK-001',
    });
  });

  it('décode un ID encodé dans l’URL et ignore query/fragment', () => {
    expect(extractRegistrationId('https://example.test/scan/KYK%2D002?from=qr#top')).toEqual({
      ok: true,
      id: 'KYK-002',
    });
  });

  it('accepte un chemin local /scan/ID', () => {
    expect(extractRegistrationId('/scan/KYOKU-42')).toEqual({ ok: true, id: 'KYOKU-42' });
  });

  it('accepte un QR mal formé contenant juste l’ID', () => {
    expect(extractRegistrationId('  KYK-003  ')).toEqual({ ok: true, id: 'KYK-003' });
  });

  it('refuse une URL sans segment /scan/', () => {
    expect(extractRegistrationId('https://example.test/members/KYK-001')).toEqual({
      ok: false,
      error: 'invalid',
    });
  });

  it('refuse un contenu vide ou un ID invalide', () => {
    expect(extractRegistrationId('   ')).toEqual({ ok: false, error: 'empty' });
    expect(extractRegistrationId('KYK/001')).toEqual({ ok: false, error: 'invalid' });
    expect(extractRegistrationId('https://example.test/scan/')).toEqual({
      ok: false,
      error: 'invalid',
    });
  });
});
