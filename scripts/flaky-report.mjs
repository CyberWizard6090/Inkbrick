// Отчёт о нестабильных тестах по JSON-результатам Playwright (`reporter: json`).
//
// Тест, который упал и прошёл с повтора, в CI выглядит зелёным, и нестабильность копится незаметно. Скрипт собирает такие
// тесты (статус `flaky`) и упавшие в таблицу для $GITHUB_STEP_SUMMARY: видно, кто мигает, в каком браузере и сколько
// попыток понадобилось.
//
//   node scripts/flaky-report.mjs playwright-report/results.json [ещё.json ...]
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Обходит дерево наборов и отдаёт каждый тест: файл, название, проект, статус, число попыток и первую ошибку. */
export function collectTests(report) {
  const tests = [];

  const visit = (suite, titles) => {
    const path = suite.title && !suite.file ? [...titles, suite.title] : titles;

    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const results = test.results ?? [];
        const failed = results.find(
          (result) => result.status !== 'passed' && result.status !== 'skipped',
        );

        tests.push({
          file: spec.file ?? suite.file ?? '',
          title: [...path, spec.title].join(' › '),
          project: test.projectName ?? '',
          status: test.status,
          attempts: results.length,
          error: firstLine(failed?.error?.message ?? failed?.errors?.[0]?.message ?? ''),
        });
      }
    }

    for (const child of suite.suites ?? []) visit(child, path);
  };

  for (const suite of report.suites ?? []) visit(suite, []);

  return tests;
}

const firstLine = (text) =>
  text
    // eslint-disable-next-line no-control-regex -- цвета терминала в сообщениях Playwright
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .find((line) => line.trim() !== '')
    ?.trim()
    .slice(0, 160) ?? '';

const cell = (text) => String(text).replace(/\|/g, '\\|');

/** Markdown-отчёт: счётчики, потом таблицы нестабильных и упавших тестов. */
export function buildReport(tests) {
  const count = (status) => tests.filter((test) => test.status === status).length;
  const flaky = tests.filter((test) => test.status === 'flaky');
  const failed = tests.filter((test) => test.status === 'unexpected');
  const lines = [
    '## Playwright: нестабильные тесты',
    '',
    `Всего ${tests.length}: прошло ${count('expected')}, нестабильных ${flaky.length}, упало ${failed.length}, пропущено ${count('skipped')}.`,
    '',
  ];

  const table = (title, rows) => {
    if (rows.length === 0) return;

    lines.push(
      `### ${title}`,
      '',
      '| Тест | Проект | Попыток | Ошибка |',
      '| --- | --- | ---: | --- |',
      ...rows.map(
        (test) =>
          `| ${cell(`${test.file}: ${test.title}`)} | ${cell(test.project)} | ${test.attempts} | ${cell(test.error)} |`,
      ),
      '',
    );
  };

  table('Нестабильные (прошли только с повтора)', flaky);
  table('Упавшие', failed);

  if (flaky.length === 0 && failed.length === 0) lines.push('Нестабильных тестов нет.', '');

  return lines.join('\n');
}

function main(files) {
  if (files.length === 0) {
    console.error('Usage: node scripts/flaky-report.mjs <results.json> [...]');
    process.exit(2);
  }

  const tests = files.flatMap((file) => collectTests(JSON.parse(readFileSync(file, 'utf8'))));
  const report = buildReport(tests);

  console.log(report);

  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
