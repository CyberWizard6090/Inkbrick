import { expect, test, type Page } from '@playwright/test';

import { useTool } from '../E2E/sandbox';

/*
 * Редактор под строгой CSP из SECURITY.md (script-src 'self', без unsafe-eval и unsafe-inline для скриптов). Любое
 * нарушение — ошибка: блокированный скрипт, `eval`, `new Function`, inline-обработчик. Сценарий проходит по тем
 * местам, где код грузится лениво или собирается на лету (подсветчик, формулы, меню, таблицы, версии).
 */

async function watch(page: Page) {
  const problems: string[] = [];

  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { __csp: string[] }).__csp ??= [];
      (window as unknown as { __csp: string[] }).__csp.push(
        `${event.violatedDirective} ${event.blockedURI} ${event.sample} at ${event.sourceFile}:${event.lineNumber}:${event.columnNumber}`,
      );
    });
  });

  return {
    async violations() {
      return [
        ...problems,
        ...((await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp)) ?? []),
      ];
    },
  };
}

test('the policy is really applied: an inline script is blocked and reported', async ({ page }) => {
  const response = await page.goto('/');
  const policy = response?.headers()['content-security-policy'] ?? '';

  expect(policy).toContain("script-src 'self'");
  expect(policy).not.toContain('unsafe-eval');

  // `page.evaluate` идёт мимо CSP (через отладчик), поэтому проверка — вставка inline-скрипта в страницу.
  const ran = await page.evaluate(async () => {
    const violation = new Promise<boolean>((resolve) => {
      document.addEventListener('securitypolicyviolation', () => resolve(true), { once: true });
      setTimeout(() => resolve(false), 1000);
    });
    const script = document.createElement('script');

    script.textContent = 'window.__ranInline = true';
    document.head.append(script);

    return { blocked: await violation, ran: 'ranInline' in window };
  });

  expect(ran).toEqual({ blocked: true, ran: false });
});

test('typing, menus, code, formulas, tables and versions work without a single violation', async ({
  page,
}) => {
  const watcher = await watch(page);

  await page.goto('/');
  await page.locator('.editable').first().click();
  await page.keyboard.type('Hello under CSP ');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('bold');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Enter');

  // Slash-меню и ленивые чанки.
  await page.keyboard.type('/code');
  await page.keyboard.press('Enter');
  await page.locator('[data-inkbrick-block="code"] [data-inkbrick-part="language"]').click();
  await page.locator('[data-inkbrick-ui="select"] [data-value="typescript"]').click();
  await page.locator('[data-inkbrick-block="code"] [data-inkbrick-part="content"]').click();
  await page.keyboard.type('const answer = 42;');
  await expect(page.locator('[data-inkbrick-token]').first()).toBeVisible();

  // Формула (Temml рисует MathML и свой <style>).
  await page.locator('.editable').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/formula');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x^2');
  await page.keyboard.press('Escape');

  // Таблица, образец документа, окно версий.
  await useTool(page, 'load-sample');
  await expect(page.locator('.editable').first()).toBeVisible();
  await useTool(page, 'show-versions');
  await page.keyboard.press('Escape');

  expect(await watcher.violations()).toEqual([]);
});
