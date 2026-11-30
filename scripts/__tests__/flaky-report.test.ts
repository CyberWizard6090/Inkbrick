import { describe, expect, it } from 'vitest';

// @ts-expect-error — обычный .mjs без типов
import { buildReport, collectTests } from '../flaky-report.mjs';

/** Кусок настоящего JSON Playwright: наборы вложены друг в друга, у теста — список попыток. */
const report = {
  suites: [
    {
      title: 'editor.spec.ts',
      file: 'editor.spec.ts',
      specs: [],
      suites: [
        {
          title: 'Editor',
          specs: [
            {
              title: 'types text',
              file: 'editor.spec.ts',
              tests: [
                {
                  projectName: 'chromium',
                  status: 'expected',
                  results: [{ status: 'passed' }],
                },
              ],
            },
            {
              title: 'drags a block | to the side',
              file: 'editor.spec.ts',
              tests: [
                {
                  projectName: 'webkit',
                  status: 'flaky',
                  results: [
                    {
                      status: 'failed',
                      error: { message: '\u001b[31mTimeout 5000ms\u001b[39m\nexpected visible' },
                    },
                    { status: 'passed' },
                  ],
                },
              ],
            },
            {
              title: 'always broken',
              file: 'editor.spec.ts',
              tests: [
                {
                  projectName: 'firefox',
                  status: 'unexpected',
                  results: [{ status: 'failed', error: { message: 'boom' } }, { status: 'failed' }],
                },
                { projectName: 'chromium', status: 'skipped', results: [{ status: 'skipped' }] },
              ],
            },
          ],
          suites: [],
        },
      ],
    },
  ],
};

describe('flaky test report', () => {
  const tests = collectTests(report);

  it('walks nested suites and reads status, project and attempts', () => {
    expect(tests).toHaveLength(4);
    expect(tests.find((test: { status: string }) => test.status === 'flaky')).toMatchObject({
      file: 'editor.spec.ts',
      title: 'Editor › drags a block | to the side',
      project: 'webkit',
      attempts: 2,
      error: 'Timeout 5000ms',
    });
  });

  it('lists flaky and failed tests in separate tables, escapes pipes, strips terminal colours', () => {
    const text = buildReport(tests);

    expect(text).toContain('Всего 4: прошло 1, нестабильных 1, упало 1, пропущено 1.');
    expect(text).toContain('### Нестабильные (прошли только с повтора)');
    expect(text).toContain('### Упавшие');
    expect(text).toContain('drags a block \\| to the side');
    expect(text).not.toContain('\u001b');
    expect(text).not.toContain('types text');
  });

  it('says so when nothing is flaky, and survives an empty report', () => {
    expect(buildReport([])).toContain('Нестабильных тестов нет.');
    expect(collectTests({})).toEqual([]);
  });
});
