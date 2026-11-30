import { afterEach, beforeEach, vi, type MockInstance } from 'vitest';

/*
 * Строгая консоль для unit-тестов: любой `console.error` и `console.warn` во время теста — падение теста. Предупреждения
 * React (гидратация, ключи списка, `act`), «не передан компонент для блока» и ошибки библиотеки иначе проходят молча и
 * оседают в логе CI, где их никто не читает.
 *
 * Тест, который ждёт предупреждение (проверяет, что библиотека его выводит), объявляет это: `expectConsole(/текст/)`. Тогда
 * совпавшие сообщения не считаются ошибкой, а тест падает, если ожидаемого не было. Тест, который сам подменил
 * `console.error` через `vi.spyOn(...)`, управляет им сам: подмена заменяет наш перехват.
 */

const NAMES = ['error', 'warn'] as const;

let spies: Array<MockInstance<(...args: unknown[]) => void>> = [];
let seen: string[] = [];
let expected: RegExp[] = [];
let allowed: RegExp[] = [];
let matched = new Set<RegExp>();

const format = (args: unknown[]) =>
  args
    .map((arg) => (arg instanceof Error ? `${arg.name}: ${arg.message}` : String(arg)))
    .join(' ')
    .slice(0, 600);

/** Сообщения, которые этот тест ждёт: они не считаются ошибкой, но хотя бы одно совпадение с каждым обязательно. */
export function expectConsole(...patterns: RegExp[]): void {
  expected.push(...patterns);
}

/**
 * Сообщения, которые тест терпит, но не требует: они могут появиться или нет (React печатает пойманную границей ошибку
 * не при каждом запуске и по-разному в версиях 18 и 19).
 */
export function allowConsole(...patterns: RegExp[]): void {
  allowed.push(...patterns);
}

beforeEach(() => {
  seen = [];
  expected = [];
  allowed = [];
  matched = new Set();
  spies = NAMES.map((name) =>
    vi.spyOn(console, name).mockImplementation((...args: unknown[]) => {
      // Где в тесте это случилось: первая строка стека из файла теста (иначе «обновление вне act» не найти).
      const limit = Error.stackTraceLimit;

      Error.stackTraceLimit = 80;

      const stack = new Error().stack;

      Error.stackTraceLimit = limit;

      const where = stack
        ?.split('\n')
        .find((line) => /\/(tests|__tests__)\//.test(line) && !line.includes('strictConsole'))
        ?.trim();
      const text = `${format(args)}${where ? `\n      ${where}` : ''}`;
      const hit = expected.find((pattern) => pattern.test(text));

      if (hit) matched.add(hit);
      else if (allowed.some((pattern) => pattern.test(text))) return;
      else seen.push(`console.${name}: ${text}`);
    }),
  );
});

afterEach(() => {
  const missing = expected.filter((pattern) => !matched.has(pattern));
  const problems = [
    ...seen,
    ...missing.map((pattern) => `expected console message not printed: ${pattern}`),
  ];

  // Возвращаем настоящий `console`, чтобы следующий тест начал с чистого перехвата.
  for (const spy of spies) spy.mockRestore();
  spies = [];

  if (problems.length > 0) {
    throw new Error(`The test printed to the console:\n  ${problems.join('\n  ')}`);
  }
});
