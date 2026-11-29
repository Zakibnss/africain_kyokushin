import { AxiosError } from 'axios';
import { describe, expect, it } from 'vitest';
import { apiErrorCode, apiErrorData, apiMessage } from './apiMessage';

function httpError(data: unknown): AxiosError {
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    data,
    status: 400,
    statusText: 'Bad Request',
    headers: {},
    config: {} as never,
  });
}

describe('apiMessage — messages d’erreur API sans fuite de détails techniques', () => {
  it('préfère le message métier renvoyé par le backend', () => {
    expect(apiMessage(httpError({ error: 'room_capacity_exceeded', message: 'Chambre pleine.' })))
      .toBe('Chambre pleine.');
  });

  it('retombe sur le code, puis sur le premier détail de validation', () => {
    expect(apiMessage(httpError({ error: 'validation_error' }))).toBe('validation_error');
    expect(apiMessage(httpError({ details: [{ path: 'amount', message: 'Montant invalide.' }] })))
      .toBe('Montant invalide.');
  });

  it('utilise le texte par défaut pour une erreur non-API', () => {
    expect(apiMessage(new Error('stack technique'))).toBe('Une erreur est survenue.');
    expect(apiMessage(new Error('stack technique'), 'Impossible de continuer.')).toBe('Impossible de continuer.');
  });

  it('expose le code et les données métier sans analyser la stack', () => {
    const error = httpError({ error: 'already_paid', current_room: { room_number: '101' } });
    expect(apiErrorCode(error)).toBe('already_paid');
    expect(apiErrorData<{ current_room: { room_number: string } }>(error)?.current_room.room_number).toBe('101');
    expect(apiErrorCode(new Error('autre'))).toBeUndefined();
  });
});
