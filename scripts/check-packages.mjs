// Проверка того, что уходит в npm, а не того, что лежит в репозитории: пакеты собираются так же, как при публикации
// (`pnpm pack`: подставляются `publishConfig`, версии `workspace:*`), и проверяются снаружи, как их увидит пользователь.
//
//   1. publint — ошибки и предупреждения в package.json (exports, types, files);
//   2. are-the-types-wrong — типы совпадают с кодом при разных `moduleResolution` (CSS-пакет пропускается);
//   3. установка в чистый проект из tarball'ов (с подменой зависимостей между пакетами на tarball'ы);
//   4. импорт каждой точки входа в чистом Node (без DOM);
//   5. мини-приложение на Vite и на webpack: собирается и тянет редактор.
//
// Нужна сборка пакетов (`pnpm build:packages`). Запуск: `pnpm check:packages`; `--keep` оставляет временную папку.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const keep = process.argv.includes('--keep');
const work = mkdtempSync(join(tmpdir(), 'inkbrick-packages-'));
const tarballs = join(work, 'tarballs');
const project = join(work, 'project');

const run = (command, args, options = {}) =>
  execFileSync(command, args, { stdio: 'pipe', encoding: 'utf8', ...options });

const step = (title) => console.log(`\n▸ ${title}`);

const failures = [];

function check(title, action) {
  try {
    action();
    console.log(`  ✓ ${title}`);
  } catch (error) {
    const detail = String(error.stdout ?? '') + String(error.stderr ?? '') || error.message;

    failures.push(title);
    console.log(`  ✗ ${title}\n${detail.trim().replace(/^/gm, '      ')}`);
  }
}

/** Публичные пакеты монорепозитория. */
function listPackages() {
  return readdirSync(join(root, 'packages'))
    .map((dir) => ({
      dir,
      json: JSON.parse(readFileSync(join(root, 'packages', dir, 'package.json'), 'utf8')),
    }))
    .filter(({ json }) => !json.private);
}

const packages = listPackages();
const NOT_FOR_NODE = new Set(['@inkbrick/spellcheck/worker']);

/** package.json так, как он лежит в tarball'е: `pnpm pack` подставляет `publishConfig` и версии. */
const publishedJson = (name) =>
  JSON.parse(run('tar', ['-xzOf', tarballOf.get(name), 'package/package.json']));

const exportTargets = (json) =>
  Object.entries(json.exports ?? { '.': json.main }).map(([key, target]) => [
    key,
    typeof target === 'string' ? target : (target?.import ?? target?.default),
  ]);

const isCode = ([key, target]) =>
  typeof target === 'string' && /\.m?js$/.test(target) && !key.includes('*');

const hasCode = (json) => exportTargets(json).some(isCode);

const tarballOf = new Map();

try {
  step('pnpm pack');
  mkdirSync(tarballs, { recursive: true });

  for (const { dir, json } of packages) {
    run('pnpm', ['pack', '--pack-destination', tarballs], { cwd: join(root, 'packages', dir) });
    tarballOf.set(
      json.name,
      join(tarballs, `${json.name.replace('@', '').replace('/', '-')}-${json.version}.tgz`),
    );
    console.log(`  ${json.name}`);
  }

  step('publint');

  for (const { dir, json } of packages) {
    check(json.name, () =>
      run('npx', ['publint', join('packages', dir), '--pack', 'pnpm', '--strict'], { cwd: root }),
    );
  }

  step('are-the-types-wrong (ESM-only: ignores the CommonJS resolutions)');

  for (const { json } of packages) {
    // Пакет только со стилями: в нём нет кода и типов, проверять нечего.
    if (!hasCode(publishedJson(json.name))) continue;

    check(json.name, () =>
      run('npx', ['attw', tarballOf.get(json.name), '--profile', 'esm-only', '--no-emoji'], {
        cwd: root,
      }),
    );
  }

  step('install into a clean project');
  mkdirSync(project, { recursive: true });

  const versionOf = (name) =>
    JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies?.[name];
  const files = Object.fromEntries([...tarballOf].map(([name, file]) => [name, `file:${file}`]));

  writeFileSync(
    join(project, 'package.json'),
    JSON.stringify(
      {
        name: 'inkbrick-consumer',
        private: true,
        type: 'module',
        dependencies: { ...files, react: '^19', 'react-dom': '^19' },
        devDependencies: {
          vite: versionOf('vite') ?? '^8',
          webpack: '^5',
          'webpack-cli': '^6',
          'css-loader': '^7',
          'mini-css-extract-plugin': '^2',
        },
        // Пакеты ссылаются друг на друга по версии из npm; подменяем их на только что собранные tarball'ы.
        overrides: files,
      },
      null,
      2,
    ),
  );
  check('npm install', () =>
    run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: project }),
  );

  step('import every entry point in plain Node');

  const entries = [];

  for (const { json } of packages) {
    for (const [key, target] of exportTargets(publishedJson(json.name))) {
      if (!isCode([key, target])) continue;

      const name = key === '.' ? json.name : `${json.name}/${key.slice(2)}`;

      // Точка входа Web Worker использует `self`: в Node её не импортируют.
      if (!NOT_FOR_NODE.has(name)) entries.push(name);
    }
  }

  writeFileSync(
    join(project, 'imports.mjs'),
    `const failed = [];
for (const name of ${JSON.stringify(entries)}) {
  try {
    const module = await import(name);
    if (Object.keys(module).length === 0) failed.push(name + ': no exports');
  } catch (error) {
    failed.push(name + ': ' + error.message);
  }
}
if (failed.length) { console.error(failed.join('\\n')); process.exit(1); }
console.log('imported ' + ${entries.length} + ' entry points');
`,
  );
  check(`${entries.length} entry points`, () =>
    console.log(run('node', ['imports.mjs'], { cwd: project }).trim()),
  );

  step('a small app on Vite and on webpack');
  mkdirSync(join(project, 'src'), { recursive: true });
  writeFileSync(
    join(project, 'src', 'main.js'),
    `import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Editor } from '@inkbrick/engine';
import { DocumentView, EditorProvider } from '@inkbrick/react';
import '@inkbrick/styles';

const editor = new Editor();
createRoot(document.getElementById('root')).render(
  createElement(EditorProvider, { editor }, createElement(DocumentView)),
);
`,
  );
  writeFileSync(
    join(project, 'index.html'),
    '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.js"></script></body></html>\n',
  );
  check('vite build', () => {
    run('npx', ['vite', 'build', '--logLevel', 'warn'], { cwd: project });

    if (
      readdirSync(join(project, 'dist', 'assets')).filter((name) => name.endsWith('.js')).length ===
      0
    ) {
      throw new Error('vite produced no JavaScript');
    }
  });
  writeFileSync(
    join(project, 'webpack.config.mjs'),
    `import MiniCssExtractPlugin from 'mini-css-extract-plugin';

export default {
  mode: 'production',
  entry: './src/main.js',
  output: { path: new URL('./webpack-dist', import.meta.url).pathname, clean: true },
  module: { rules: [{ test: /\\.css$/, use: [MiniCssExtractPlugin.loader, 'css-loader'] }] },
  plugins: [new MiniCssExtractPlugin()],
  performance: { hints: false },
};
`,
  );
  check('webpack build', () => {
    run('npx', ['webpack', '--config', 'webpack.config.mjs'], { cwd: project });

    if (
      readdirSync(join(project, 'webpack-dist')).filter((name) => name.endsWith('.js')).length === 0
    ) {
      throw new Error('webpack produced no JavaScript');
    }
  });
} finally {
  if (keep) console.log(`\nkept: ${work}`);
  else rmSync(work, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}

console.log('\nAll package checks passed.');
