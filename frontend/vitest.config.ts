import { defineConfig } from 'vitest/config';

/**
 * Configuration Vitest du frontend (Phase 9).
 *
 * Périmètre volontairement limité aux utilitaires testables sans navigateur :
 * aucun objectif de couverture n'est fixé sur les composants purement UI.
 * La cible > 70 % porte sur les modules métier du backend.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
      include: ['src/utils/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
    },
  },
});
