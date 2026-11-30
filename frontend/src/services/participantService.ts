import axios from 'axios';
import { api } from './authService';
import type { ParticipantResponse } from '../types/participant';

export type PublicScanErrorCode =
  | 'invalid_format'
  | 'invalid_registration'
  | 'rate_limit_exceeded';

const SCAN_ERROR_CODES: PublicScanErrorCode[] = [
  'invalid_format',
  'invalid_registration',
  'rate_limit_exceeded',
];

export const participantService = {
  async getParticipant(registrationId: string): Promise<ParticipantResponse> {
    const { data } = await api.get<ParticipantResponse>(
      `/public/participants/scan/${encodeURIComponent(registrationId)}`,
    );
    return data;
  },

  /** Code stable renvoyé par l'API publique, ou null pour une erreur réseau/500. */
  errorCode(error: unknown): PublicScanErrorCode | null {
    if (!axios.isAxiosError(error)) return null;
    const code = (error.response?.data as { error?: string } | undefined)?.error;
    return SCAN_ERROR_CODES.find((candidate) => candidate === code) ?? null;
  },
};
