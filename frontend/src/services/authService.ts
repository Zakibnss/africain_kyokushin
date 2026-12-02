import axios from 'axios';
import type { LoginRequest, LoginResponse, MeResponse, AuthUser } from '../types/auth';

const TOKEN_KEY = 'kyokushin.access_token';
const REFRESH_KEY = 'kyokushin.refresh_token';
const EXPIRES_KEY = 'kyokushin.expires_at';

export const api = axios.create({

  baseURL: '/api',

  // `/api` en relatif : le proxy Vite gère le dev local et Vercel route
  // /api/* vers le backend en production. VITE_API_URL reste optionnel et
  // ne doit PAS être défini dans les variables du projet Vercel.

  timeout: 30_000,
});

api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (
      axios.isAxiosError(error) &&
      error.response?.status === 401 &&
      error.config?.url !== '/auth/login'
    ) {
      clearSession();
    }
    return Promise.reject(error);
  },
);

export function getAccessToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(EXPIRES_KEY);
}

export const authService = {
  async login(payload: LoginRequest): Promise<LoginResponse> {
    const { data } = await api.post<LoginResponse>('/auth/login', payload);
    localStorage.setItem(TOKEN_KEY, data.access_token);
    localStorage.setItem(REFRESH_KEY, data.refresh_token);
    if (data.expires_at !== null && data.expires_at !== undefined) {
      localStorage.setItem(EXPIRES_KEY, String(data.expires_at));
    }
    return data;
  },

  async logout(): Promise<void> {
    try {
      await api.post('/auth/logout');
    } finally {
      clearSession();
    }
  },

  async getMe(): Promise<AuthUser> {
    const { data } = await api.get<MeResponse>('/me');
    return data.user;
  },
};
