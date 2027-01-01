// Бюджет размера: сколько Inkbrick добавляет в бандл приложения (минификация + gzip, зависимости — внешние).
// Запуск: pnpm size. Превышение бюджета — ошибка (CI падает), чтобы размер не рос незаметно.
// `pnpm size:dist` (после `pnpm build:packages`) — то же по собранным `dist`, то есть по тому, что уходит в npm: сборка
// пакета не должна мешать приложению выбрасывать неиспользуемое и грузить лениво то, что ленивое в исходниках.
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const dist = process.argv.includes('--dist');
const dir = dist ? 'dist' : 'src';
const ext = dist ? 'js' : 'ts';
const pkg = (name) =>
  fileURLToPath(new URL(`../packages/${name}/${dir}/index.${ext}`, import.meta.url));

const alias = {
  '@inkbrick/document/markdown': fileURLToPath(
    new URL(`../packages/document/${dir}/markdown.${ext}`, import.meta.url),
  ),
  '@inkbrick/document': pkg('document'),
  '@inkbrick/store': pkg('store'),
  '@inkbrick/engine/internal': fileURLToPath(
    new URL(`../packages/engine/${dir}/internal.${ext}`, import.meta.url),
  ),
  '@inkbrick/engine/html': fileURLToPath(
    new URL(`../packages/engine/${dir}/html.${ext}`, import.meta.url),
  ),
  '@inkbrick/engine/versions': fileURLToPath(
    new URL(`../packages/engine/${dir}/versions.${ext}`, import.meta.url),
  ),
  '@inkbrick/engine': pkg('engine'),
  // Каталог, а не файл: подпуть `@inkbrick/locales/ru` (ленивый язык) разрешается внутрь него.
  '@inkbrick/locales': fileURLToPath(new URL(`../packages/locales/${dir}`, import.meta.url)),
  // Каталог: подпути (`@inkbrick/dom/color-picker`) разрешаются внутрь него.
  '@inkbrick/dom': fileURLToPath(new URL(`../packages/dom/${dir}`, import.meta.url)),
  '@inkbrick/view/internal': fileURLToPath(
    new URL(`../packages/view/${dir}/internal.${ext}`, import.meta.url),
  ),
  '@inkbrick/view': pkg('view'),
  '@inkbrick/react': pkg('react'),
};
const external = ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client', 'temml', 'zod'];

// Общие возможности Editor (проверка свойств и зависимостей блоков, журнал транзакций)
// добавляют ~2 KB. API запросов, предпросмотра и экспорта измеряем отдельно.
const cases = [
  {
    name: 'document model',
    budget: 4,
    code: "import { createDocument, serializeDocument } from '@inkbrick/document'; console.log(createDocument, serializeDocument);",
  },
  {
    name: 'engine (headless editor)',
    budget: 24,
    code: "import { Editor } from '@inkbrick/engine'; console.log(Editor);",
  },
  {
    // Всё, что получает приложение с редактором, вместе с zod: так виден и вес зависимостей.
    name: 'app: editor with zod',
    // Учитываем изменения движка, типографику и контраст пользовательского фона.
    budget: 104,
    bundled: ['zod'],
    code: "import { EditorProvider, DocumentView } from '@inkbrick/react'; import { Editor } from '@inkbrick/engine'; console.log(EditorProvider, DocumentView, Editor);",
  },
  {
    // Пакет отдельно от редактора: окно обрезки, просмотр и геометрия (редактор грузит его лениво).
    name: 'dom/image-tools: cropper + viewer',
    budget: 8,
    code: "import { openCropper, openViewer, cropImage } from '@inkbrick/dom/image-tools'; console.log(openCropper, openViewer, cropImage);",
  },
  {
    // Выбор цвета отдельно от редактора (редактор грузит его лениво, когда открывают «Свой цвет…»).
    name: 'dom/color-picker',
    budget: 4,
    code: "import { createColorPicker } from '@inkbrick/dom/color-picker'; console.log(createColorPicker);",
  },
  {
    name: 'engine (programmatic editor)',
    budget: 63,
    programmatic: true,
    code: "import { ProgrammaticEditor } from '@inkbrick/engine'; console.log(ProgrammaticEditor);",
  },
  {
    name: 'react: EditorProvider + DocumentView',
    // +3,5 KB: режим исходного Markdown. Разбор и слияние — в ленивом чанке, но esbuild раскладывает код по чанкам целыми
    // файлами: файл экспорта Markdown (`toMarkdown`) достижим из основного графа, поэтому весь уходит в общий с ним чанк.
    // Rollup (Vite) раскладывает уже после удаления неиспользуемого кода, и там экспорт остаётся в ленивом чанке.
    // +0,5 KB: серверный рендер (SSR), см. выше.
    budget: 78.2, // Общий движок и стили блоков, как в замере с zod.
    code: "import { EditorProvider, DocumentView } from '@inkbrick/react'; import { Editor } from '@inkbrick/engine'; console.log(EditorProvider, DocumentView, Editor);",
  },
];

/**
 * Бюджеты замера через Vite (ниже): основной чанк, который приложение грузит сразу. Это главные цифры для пользователя
 * библиотеки; бюджеты esbuild выше нужны для своих причин (сборка пакетов tsup, `pnpm size:dist`).
 */
// Общий движок, типографика и контраст фона (+3 KB).
const viteBudgets = { react: 63, app: 86.5 };

let failed = false;

for (const { name, budget, code, bundled = [], programmatic = false } of cases) {
  const result = await build({
    stdin: { contents: code, resolveDir: process.cwd(), loader: 'ts' },
    alias,
    external: external.filter((name) => !bundled.includes(name)),
    // Кириллица и прочий не-ASCII текст — как есть, без \uXXXX: так же собираются пакеты (tsup).
    charset: 'utf8',
    bundle: true,
    splitting: true,
    outdir: 'size-out',
    minify: true,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    write: false,
    metafile: true,
    logLevel: 'error',
  });
  const files = new Map(
    result.outputFiles.map((file) => [file.path.replace(/\\/g, '/'), file.contents]),
  );
  const outputs = result.metafile.outputs;
  const entry = Object.keys(outputs).find((path) => outputs[path].entryPoint === '<stdin>');

  // Считаем только то, что грузится сразу: точку входа и её статические импорты (ленивые чанки — отдельно).
  const eager = new Set();
  const visit = (path) => {
    if (eager.has(path)) return;
    eager.add(path);
    for (const imported of outputs[path].imports)
      if (imported.kind === 'import-statement' && outputs[imported.path]) visit(imported.path);
  };
  visit(entry);

  if (!programmatic) {
    for (const path of eager) {
      for (const [input, { bytesInOutput }] of Object.entries(outputs[path].inputs)) {
        // mathStyles is the shared lazy CSS loader for both renderers.
        if (
          bytesInOutput &&
          input.includes(`/engine/${dir}/programmatic/`) &&
          !input.endsWith(`/mathStyles.${ext}`)
        ) {
          throw new Error(`${name} unexpectedly bundles ${input}`);
        }
      }
    }
  }

  const contentsOf = (path) =>
    [...files].find(([full]) => full.endsWith(path.replace(/^size-out\//, '')))[1];
  const sum = (paths) =>
    paths.reduce(
      (total, path) => {
        const bytes = contentsOf(path);
        return { min: total.min + bytes.length, gzip: total.gzip + gzipSync(bytes).length };
      },
      { min: 0, gzip: 0 },
    );
  const now = sum([...eager]);
  const lazy = sum(Object.keys(outputs).filter((path) => path.endsWith('.js') && !eager.has(path)));
  const gzip = now.gzip / 1024;
  const ok = gzip <= budget;

  failed ||= !ok;
  console.log(
    `${ok ? '✓' : '✗'} ${name}: ${(now.min / 1024).toFixed(1)} KB min, ${gzip.toFixed(1)} KB gzip (budget ${budget} KB)` +
      (lazy.min > 0 ? `; lazy chunks ${(lazy.gzip / 1024).toFixed(1)} KB gzip` : ''),
  );
}

/*
 * Тот же замер сборщиком приложения — Vite (Rolldown), как собирают пользователи. esbuild раскладывает код по чанкам
 * целыми файлами и тянет в основной чанк то, что нужно только ленивому (экспорт Markdown для режима исходника),
 * Rolldown — после удаления неиспользуемого. Бюджеты здесь свои: это то, что приложение на самом деле грузит сразу.
 */
const viteCases = [
  { name: 'react (Vite)', budget: viteBudgets.react, source: cases.at(-1) },
  { name: 'app: editor with zod (Vite)', budget: viteBudgets.app, source: cases[2] },
];

if (!dist) {
  const { build: viteBuild } = await import('vite');
  const root = mkdtempSync(join(tmpdir(), 'inkbrick-size-'));

  try {
    for (const { name, budget, source } of viteCases) {
      const entry = join(root, 'entry.ts');

      writeFileSync(entry, source.code);

      const result = await viteBuild({
        configFile: false,
        logLevel: 'silent',
        root,
        resolve: {
          // Подпути раньше самих пакетов: алиасы проверяются по порядку.
          alias: Object.entries(alias)
            .sort(([a], [b]) => b.length - a.length)
            .map(([find, replacement]) => ({
              find: new RegExp(`^${find.replace(/[/.]/g, '\\$&')}(/.*)?$`),
              replacement: `${replacement}$1`,
            })),
          dedupe: ['react', 'react-dom'],
        },
        build: {
          write: false,
          modulePreload: false,
          reportCompressedSize: false,
          rolldownOptions: {
            input: entry,
            external: external.filter((item) => !(source.bundled ?? []).includes(item)),
          },
        },
      });
      const chunks = (Array.isArray(result) ? result[0] : result).output.filter(
        (item) => item.type === 'chunk',
      );
      const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
      const eager = new Set();
      const visit = (chunk) => {
        if (eager.has(chunk)) return;
        eager.add(chunk);
        for (const imported of chunk.imports) if (byName.has(imported)) visit(byName.get(imported));
      };

      visit(chunks.find((chunk) => chunk.isEntry));

      const size = (list) =>
        list.reduce(
          (total, chunk) => ({
            min: total.min + Buffer.byteLength(chunk.code),
            gzip: total.gzip + gzipSync(chunk.code).length,
          }),
          { min: 0, gzip: 0 },
        );
      const now = size([...eager]);
      const lazy = size(chunks.filter((chunk) => !eager.has(chunk)));
      const gzip = now.gzip / 1024;
      const ok = gzip <= budget;

      failed ||= !ok;
      console.log(
        `${ok ? '✓' : '✗'} ${name}: ${(now.min / 1024).toFixed(1)} KB min, ${gzip.toFixed(1)} KB gzip (budget ${budget} KB); lazy chunks ${(lazy.gzip / 1024).toFixed(1)} KB gzip`,
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (failed) process.exitCode = 1;
