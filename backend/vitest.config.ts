import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    clearMocks: true,
    restoreMocks: false,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
      include: [
        'src/modules/payments/**/*.ts',
        'src/modules/receipts/**/*.ts',
        'src/modules/catering/**/*.ts',
        'src/modules/accommodation/**/*.ts',
      ],
      exclude: ['**/*.schemas.ts'],
      // Seuils > 70 % par module métier (agrégat, pas par fichier : les
      // contrôleurs contiennent des branches défensives rarement atteintes).
      thresholds: {
        statements: 71,
        branches: 71,
        functions: 71,
        lines: 71,
        globs: {
          'src/modules/payments/**/*.ts': {
            statements: 71,
            branches: 71,
            functions: 71,
            lines: 71,
          },
          'src/modules/receipts/**/*.ts': {
            statements: 71,
            branches: 71,
            functions: 71,
            lines: 71,
          },
          'src/modules/catering/**/*.ts': {
            statements: 71,
            branches: 71,
            functions: 71,
            lines: 71,
          },
          'src/modules/accommodation/**/*.ts': {
            statements: 71,
            branches: 71,
            functions: 71,
            lines: 71,
          },
        },
      },
    },
  },
});
