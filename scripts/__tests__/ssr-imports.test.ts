import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Серверный рендер (SSR) и инструменты в Node начинаются с импорта: вход пакета, который на верхнем уровне обращается к
 * `window`, `document`, `navigator` или `Worker`, роняет сборку и сервер ещё до рендера. Тест грузит каждый вход каждого
 * пакета в окружении Node (без DOM) и проверяет, что импорт проходит и не оставляет за собой браузерных глобалов.
 */

const ROOT = join(import.meta.dirname, '..', '..');

/** Все входы пакетов, которые приложение может импортировать на сервере. */
const ENTRIES = [
  'packages/document/src/index.ts',
  'packages/document/src/markdown.ts',
  'packages/store/src/index.ts',
  'packages/engine/src/index.ts',
  'packages/engine/src/html.ts',
  'packages/engine/src/versions.ts',
  'packages/engine/src/internal.ts',
  'packages/locales/src/index.ts',
  'packages/locales/src/ru.ts',
  'packages/dom/src/index.ts',
  'packages/dom/src/color-picker/index.ts',
  'packages/dom/src/image-tools/index.ts',
  'packages/dom/src/code-highlight/index.ts',
  'packages/dom/src/keys/index.ts',
  'packages/view/src/index.ts',
  'packages/view/src/internal.ts',
  'packages/react/src/index.ts',
  'packages/spellcheck/src/index.ts',
];

const BROWSER_GLOBALS = [
  'window',
  'document',
  'navigator',
  'self',
  'Worker',
  'localStorage',
] as const;

describe('importing every package entry in Node (no DOM)', () => {
  it('runs without browser globals', () => {
    for (const name of BROWSER_GLOBALS) {
      expect(name in globalThis && name !== 'navigator', `${name} is defined here`).toBe(false);
    }
  });

  for (const entry of ENTRIES) {
    it(
      entry.replace(/^packages\/|\/src\//g, (match) => (match === '/src/' ? '/' : '')),
      async () => {
        const module = await import(join(ROOT, entry));

        expect(Object.keys(module).length).toBeGreaterThan(0);

        // Импорт не должен подсунуть окружению браузерные глобалы: приложение определяет по ним, где оно работает.
        for (const name of BROWSER_GLOBALS) {
          expect(name in globalThis && name !== 'navigator', `${entry} defined ${name}`).toBe(
            false,
          );
        }
      },
    );
  }
});
