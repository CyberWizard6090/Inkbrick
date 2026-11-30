import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['packages/*/vitest.config.ts', 'scripts/vitest.config.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: [
        '**/index.ts',
        'packages/react/src/icons/lucide.ts',
        'packages/react/src/icons/lucideExtra.ts',
        'packages/view/src/math/mathCss.ts',
      ],
      reporter: ['text-summary', 'html', 'lcov'],
      thresholds: { lines: 93, statements: 91, functions: 91.5, branches: 83 },
    },
  },
});
