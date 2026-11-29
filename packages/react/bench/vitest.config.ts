import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    // Подпути (`@inkbrick/engine/html`, `@inkbrick/dom/keys`) — раньше самих пакетов: алиасы проверяются по порядку.
    alias: [
      { find: '@inkbrick/document/markdown', replacement: src('document/src/markdown.ts') },
      {
        find: /^@inkbrick\/engine\/(internal|html|versions)$/,
        replacement: src('engine/src/$1.ts'),
      },
      { find: '@inkbrick/view/internal', replacement: src('view/src/internal.ts') },
      { find: /^@inkbrick\/dom\/(.+)$/, replacement: src('dom/src/$1/index.ts') },
      { find: /^@inkbrick\/locales\/(.+)$/, replacement: src('locales/src/$1.ts') },
      {
        find: /^@inkbrick\/(document|store|engine|dom|locales|view|react)$/,
        replacement: src('$1/src/index.ts'),
      },
    ],
    dedupe: ['react', 'react-dom'],
  },
  test: {
    include: ['bench/**/*.bench.tsx'],
    environment: 'jsdom',
    testTimeout: 600_000,
    pool: 'forks',
    execArgv: ['--expose-gc', '--stack-size=4000'],
  },
});
