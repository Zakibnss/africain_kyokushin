import axios from 'axios';
import { api } from './authService';
import type { ParticipantResponse } from '../types/participant';

export const participantService = {
  async getParticipant(token: string): Promise<ParticipantResponse> {
    const { data } = await api.get<ParticipantResponse>(
      `/public/participants/${encodeURIComponent(token)}`,
    );
    return data;
  },

  isInvalidToken(error: unknown): boolean {
    return axios.isAxiosError(error) && error.response?.status === 404;
  },
};
