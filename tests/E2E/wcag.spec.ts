import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

import { useTool } from './sandbox';

/*
 * Критерии WCAG 2.2 AA, которые axe не проверяет или проверяет не до конца: размер целей, выход из редактора с
 * клавиатуры, перекладка на узком экране, интервалы текста, анимации, видимость фокуса, перетаскивание без
 * перетаскивания. Сводка — docs/accessibility.md.
 */

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

const settle = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
    ),
  );

/**
 * Цели меньше 24 × 24 px (2.5.8). Элемент меньше этого проверяется по тому, куда на самом деле попадает указатель: вокруг
 * него должен найтись квадрат 24 × 24, весь попадающий в элемент (так учитывается невидимая область нажатия).
 * Исключения критерия: ссылки в тексте и цели, у которых есть равнозначная замена нужного размера (маркеры вставки
 * строк и столбцов, ручки ширины столбца — пункты и ползунок в меню строки и столбца).
 */
async function smallTargets(page: Page, scroll = false): Promise<string[]> {
  await settle(page);

  return page.evaluate((scrollToEach) => {
    const exempt =
      '[data-inkbrick-part="row-insert"], [data-inkbrick-part="column-insert"], [data-inkbrick-ui="table-controls"][data-inkbrick-part="resize"], .editor-width-handle, .editable a';
    const selector =
      '.inkbrick-editor button, .inkbrick-editor input, .inkbrick-editor [role="button"], .inkbrick-editor [role="separator"][tabindex], [data-inkbrick-ui] button, [data-inkbrick-ui] [role="menuitem"], [data-inkbrick-ui] [role="option"], [data-inkbrick-ui] input';
    const hits = (element: Element, x: number, y: number) => {
      const target = document.elementFromPoint(x, y);

      return !!target && (target === element || element.contains(target));
    };

    const scroll = [scrollX, scrollY] as const;

    const small = [...document.querySelectorAll<HTMLElement>(selector)]
      .filter((element) => {
        if (element.matches(exempt) || element.closest('[aria-hidden="true"], [inert]'))
          return false;

        const style = getComputedStyle(element);
        let box = element.getBoundingClientRect();

        // Точки проверки должны быть на экране: элемент у края окна прокручивается к середине (при обходе всего
        // документа) или пропускается — прокрутка прячет то, что появилось по наведению (ручку блока, ручки таблицы).
        const edge =
          box.top < 12 ||
          box.left < 12 ||
          box.bottom > innerHeight - 12 ||
          box.right > innerWidth - 12;

        if (edge && !scrollToEach) return false;

        if (edge) {
          element.scrollIntoView({ block: 'center', inline: 'nearest' });
          box = element.getBoundingClientRect();
        }

        const { width, height, left, top } = box;

        if (width === 0 || height === 0 || style.visibility === 'hidden') return false;
        if (Number(style.opacity) === 0 || style.pointerEvents === 'none') return false;

        // Элемент, которого не видно в точке его центра (закрыт другим), здесь не проверяется.
        if (!hits(element, left + width / 2, top + height / 2)) return false;
        // Не меньше 24 × 24 сам по себе — подходит.
        if (width >= 24 && height >= 24) return false;

        // Есть ли квадрат 24 × 24, накрывающий элемент, все углы и центр которого попадают в него. Квадрат не обязан
        // стоять по центру: область нажатия может расти в одну сторону (ручки таблицы — наружу от неё).
        for (let x = Math.min(left, left + width - 24); x <= left; x++) {
          for (let y = Math.min(top, top + height - 24); y <= top; y++) {
            if (
              hits(element, x + 1, y + 1) &&
              hits(element, x + 23, y + 1) &&
              hits(element, x + 1, y + 23) &&
              hits(element, x + 23, y + 23) &&
              hits(element, x + 12, y + 12)
            )
              return false;
          }
        }

        return true;
      })
      .map((element) => {
        const { width, height } = element.getBoundingClientRect();
        const name = element.getAttribute('aria-label') ?? element.textContent ?? '';

        return `${element.getAttribute('data-inkbrick-part') ?? element.tagName.toLowerCase()} ${Math.round(width)}×${Math.round(height)} "${name.trim().slice(0, 24)}"`;
      });

    // Прокрутка проверки не должна сдвигать сценарий теста.
    scrollTo(...scroll);

    return small;
  }, scroll);
}

test.describe('WCAG 2.2 AA', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?formatting=toolbar&lang=en');
    await useTool(page, 'load-sample');
  });

  test('2.5.8 target size: every control is at least 24 × 24 where the pointer lands', async ({
    page,
  }) => {
    // Ручка блока, меню блока, панель форматирования.
    await page.locator('.editable').first().hover();
    await page.locator('[data-testid="block-handle"] [data-action="grip"]').click();
    await expect(page.getByTestId('block-menu')).toBeVisible();
    expect(await smallTargets(page)).toEqual([]);
    await page.keyboard.press('Escape');

    await page.locator('.editable').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    await expect(page.getByTestId('toolbar')).toBeVisible();
    expect(await smallTargets(page)).toEqual([]);

    // Управление таблицей появляется у таблицы под указателем.
    const cell = page.locator('[data-inkbrick-block="table-cell"]').first();

    await cell.scrollIntoViewIfNeeded();
    await cell.hover();
    await expect(page.locator('[data-inkbrick-part="row-grip"]').first()).toBeVisible();
    expect(await smallTargets(page)).toEqual([]);

    // Весь документ: флажки, переключатели, сноски, разделители колонок (проверка прокручивает к каждому).
    await page.mouse.move(0, 0);
    expect(await smallTargets(page, true)).toEqual([]);
  });

  test('2.1.2 no keyboard trap: Escape, then Tab leaves the editor; the hint says so', async ({
    page,
  }) => {
    const editor = page.locator('.inkbrick-editor');

    await expect(editor).toHaveAttribute('aria-description', /Escape, then Tab/);

    await page.locator('.editable').first().click();
    await page.keyboard.press('Tab');
    // Tab с кареткой в тексте — отступ, фокус остаётся в редакторе.
    expect(await editor.evaluate((root) => root.contains(document.activeElement))).toBe(true);

    await page.keyboard.press('Escape');

    // Дальше Tab идёт по элементам управления внутри документа (флажок, кнопка переключателя…) и выходит из него.
    let inside = true;

    for (let step = 0; step < 40 && inside; step++) {
      await page.keyboard.press('Tab');
      inside = await editor.evaluate((root) => root.contains(document.activeElement));
    }

    expect(inside).toBe(false);
  });

  test('1.4.10 reflow: at 320 px wide nothing but tables and code scrolls sideways', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 });

    const overflow = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth - innerWidth,
      wide: [...document.querySelectorAll('.inkbrick-editor *')]
        .filter(
          (element) =>
            element.getBoundingClientRect().right > innerWidth + 1 &&
            !element.closest(
              '[data-inkbrick-block="table"], [data-inkbrick-block="code"], math, .temml',
            ),
        )
        .map((element) => element.className.toString()),
    }));

    expect(overflow).toEqual({ page: 0, wide: [] });
  });

  test('1.4.12 text spacing: menus keep every label whole with wider spacing', async ({ page }) => {
    await page.addStyleTag({
      content:
        '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }',
    });
    await page.locator('.editable').first().hover();
    await page.locator('[data-testid="block-handle"] [data-action="grip"]').click();
    await expect(page.getByTestId('block-menu')).toBeVisible();
    await settle(page);

    const clipped = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-inkbrick-ui] [role="menuitem"], [data-inkbrick-ui] button',
        ),
      ]
        .filter((element) => {
          const style = getComputedStyle(element);
          const hides = style.overflow === 'hidden' && style.textOverflow !== 'ellipsis';

          return (
            hides &&
            (element.scrollWidth > element.clientWidth + 1 ||
              element.scrollHeight > element.clientHeight + 1)
          );
        })
        .map((element) => element.textContent),
    );

    expect(clipped).toEqual([]);
  });

  test('2.4.7 / 2.4.11 focus: keyboard focus is visible and not hidden under the top bar', async ({
    page,
  }) => {
    await page.locator('.editable').first().hover();
    await page.locator('[data-testid="block-handle"] [data-action="grip"]').click();
    await expect(page.getByTestId('block-menu')).toBeVisible();
    await page.keyboard.press('ArrowDown');

    const focus = async () => {
      await settle(page);

      return page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        const style = getComputedStyle(element);
        const { left, top, width, height } = element.getBoundingClientRect();
        const atCenter = document.elementFromPoint(left + width / 2, top + height / 2);

        return {
          element: `${element.tagName.toLowerCase()}[${element.getAttribute('data-inkbrick-part') ?? element.getAttribute('role') ?? ''}]`,
          indicator:
            (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 1) ||
            style.boxShadow !== 'none' ||
            style.backgroundColor !== 'rgba(0, 0, 0, 0)',
          visible: !!atCenter && (atCenter === element || element.contains(atCenter)),
        };
      });
    };

    expect(await focus()).toMatchObject({ indicator: true, visible: true });

    // Кнопки панели форматирования с клавиатуры.
    await page.keyboard.press('Escape');
    await page.locator('.editable').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    await page.getByTestId('toolbar').locator('button').first().focus();
    await page.keyboard.press('Tab');
    expect(await focus()).toMatchObject({ indicator: true, visible: true });
  });

  test('2.3.3 reduced motion: menus appear without animation', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();

    await page.goto('/?lang=en');
    await useTool(page, 'load-sample');
    await page.locator('.editable').first().hover();
    await page.locator('[data-testid="block-handle"] [data-action="grip"]').click();
    await expect(page.getByTestId('block-menu')).toBeVisible();

    const running = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((animation) => {
          const timing = animation.effect?.getComputedTiming();

          return Number(timing?.duration ?? 0) > 1 && animation.playState === 'running';
        })
        .map((animation) => (animation as CSSAnimation).animationName ?? 'transition'),
    );

    expect(running).toEqual([]);
    await context.close();
  });

  test('1.4.3 / 1.4.11 contrast in the dark theme: the document and the menus', async ({
    page,
  }) => {
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-inkbrick-theme', 'dark');
      document.documentElement.style.colorScheme = 'dark';
    });

    const violations = async () => {
      await settle(page);

      const result = await new AxeBuilder({ page })
        .include('.inkbrick-editor')
        .include('[data-inkbrick-ui]')
        .analyze();

      return result.violations.map((violation) => violation.id);
    };

    expect(await violations()).toEqual([]);

    await page.locator('.editable').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    await expect(page.getByTestId('toolbar')).toBeVisible();
    expect(await violations()).toEqual([]);
  });

  test('4.1.3 status messages: moving a block is announced', async ({ page }) => {
    const region = page.locator('[data-inkbrick-ui="announcer"]');

    await expect(region).toHaveAttribute('aria-live', 'polite');

    await page.locator('.editable').nth(1).click();
    await page.keyboard.press(`${modifier}+Shift+ArrowUp`);
    await expect(region).toHaveText(/^Moved up: 1/);

    await page.keyboard.press(`${modifier}+z`);
    await expect(region).toHaveText(/^Undone/);
  });
});

test.describe('2.5.7 dragging movements', () => {
  test('a column divider moves with two clicks, no dragging; Escape cancels', async ({ page }) => {
    await page.goto('/?lang=en');
    await page.locator('.editable').first().click();
    await page.keyboard.press(`${modifier}+End`);
    await page.keyboard.press('Enter');
    await page.keyboard.type('/2 col');
    await page.keyboard.press('Enter');

    const columns = page.locator('[data-inkbrick-block="columns"]');
    const first = columns.locator('[data-inkbrick-block="column"]').first();
    const width = () => first.evaluate((element) => element.getBoundingClientRect().width);
    const before = await width();

    await columns.hover({ position: { x: 20, y: 10 } });

    const divider = page.locator('[data-inkbrick-part="divider"]');
    const box = (await divider.boundingBox())!;
    const y = box.y + box.height / 2;

    await divider.click();
    await expect(divider).toHaveAttribute('data-state', 'placing');
    await page.mouse.move(box.x + 100, y, { steps: 4 });
    await page.mouse.click(box.x + 100, y);
    await expect(divider).not.toHaveAttribute('data-state', 'placing');
    expect(await width()).toBeGreaterThan(before + 60);

    const placed = await width();

    await divider.click();
    await page.mouse.move(box.x - 100, y, { steps: 4 });
    await page.keyboard.press('Escape');
    await expect(divider).not.toHaveAttribute('data-state', 'placing');
    expect(Math.abs((await width()) - placed)).toBeLessThan(2);
  });
});
