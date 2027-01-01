import {
  FORMULA_CHAR,
  fontStyles,
  isColorName,
  isSafeUrl,
  safeCssColor,
  type InlineNode,
  type TextAttributes,
} from '@inkbrick/document';

/*
 * Строковая версия `renderInline` и `renderCode` для серверного рендера (SSR): та же разметка, но строкой, без DOM. На
 * сервере эффекты не выполняются, и без неё блоки приходили бы пустыми; в браузере после гидратации содержимое
 * перерисовывает `renderInline` — результат тот же, поэтому смещения курсора и вид не меняются.
 *
 * Отличия от DOM-версии: формулы и ссылки на сноски — атомы без теневого корня (`data-state="fallback"`: исходный код
 * формулы и «*» показывает CSS), код без подсветки (подсветчик грузится отдельным чанком).
 */

const TEXT = /[&<>]/g;
const ATTRIBUTE = /[&<>"']/g;
const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeText = (value: string) => value.replace(TEXT, (char) => ESCAPES[char]);
const escapeAttribute = (value: string) => value.replace(ATTRIBUTE, (char) => ESCAPES[char]);

function atom(attributes: string, repeat: number): string {
  return `<span ${attributes} contenteditable="false" spellcheck="false" data-state="fallback">${FORMULA_CHAR}</span>`.repeat(
    repeat,
  );
}

function renderNode(insert: string, attributes: TextAttributes | undefined): string {
  let html: string;

  if (typeof attributes?.footnote === 'string') {
    html = atom(
      `data-inkbrick-footnote="${escapeAttribute(attributes.footnote)}" data-inkbrick-part="footnote-ref"`,
      insert.length,
    );
  } else if (typeof attributes?.formula === 'string') {
    html = atom(
      `data-inkbrick-formula="" data-inkbrick-part="formula-inline" data-latex="${escapeAttribute(attributes.formula)}"`,
      insert.length,
    );
  } else {
    html = escapeText(insert);
  }

  if (!attributes) return html;

  if (attributes.code) html = `<code spellcheck="false">${html}</code>`;
  if (attributes.bold) html = `<strong>${html}</strong>`;
  if (attributes.italic) html = `<em>${html}</em>`;
  if (attributes.underline) html = `<u>${html}</u>`;
  if (attributes.strike) html = `<s>${html}</s>`;

  if (typeof attributes.link === 'string' && isSafeUrl(attributes.link)) {
    html = `<a spellcheck="false" href="${escapeAttribute(attributes.link.trim())}" rel="noopener noreferrer" target="_blank">${html}</a>`;
  }

  const fonts = fontStyles(attributes);
  const color = attributes.color;
  const background = attributes.backgroundColor;
  const safeColor = isColorName(color) ? null : safeCssColor(color);
  const safeBackground = isColorName(background) ? null : safeCssColor(background);

  if (
    fonts.length ||
    isColorName(color) ||
    isColorName(background) ||
    safeColor ||
    safeBackground
  ) {
    const parts: string[] = [];
    const style = fonts;

    if (isColorName(color)) parts.push(`data-inkbrick-color="${escapeAttribute(color)}"`);
    else if (safeColor) style.push(`color:${safeColor}`);

    if (isColorName(background)) parts.push(`data-inkbrick-bg="${escapeAttribute(background)}"`);
    else if (safeBackground) {
      parts.push(
        `data-inkbrick-bg="${/^#[\da-f]{8}$/i.test(safeBackground) ? 'custom-alpha' : 'custom'}"`,
      );
      style.push(`--inkbrick-custom-bg:${safeBackground}`);
    }

    if (style.length > 0) parts.push(`style="${escapeAttribute(style.join(';'))}"`);
    html = `<span ${parts.join(' ')}>${html}</span>`;
  }

  return html;
}

/**
 * Содержимое блока строкой HTML — то, что `renderInline` строит в DOM. Весь текст экранируется, ссылки и цвета проходят
 * те же проверки (`isSafeUrl`, `safeCssColor`), что и в браузере.
 */
export function renderInlineToString(nodes: readonly InlineNode[]): string {
  let html = '';

  for (const { insert, attributes } of nodes) {
    if (insert.length > 0) html += renderNode(insert, attributes);
  }

  const text = nodes.map((node) => node.insert).join('');
  const last = nodes.findLast((node) => node.insert.length > 0);
  const endsWithObject =
    typeof last?.attributes?.formula === 'string' || typeof last?.attributes?.footnote === 'string';

  // <br> — в тех же трёх случаях, что и в `renderInline`.
  if (text === '' || text.endsWith('\n') || endsWithObject) html += '<br>';

  return html;
}

/** Текст блока кода строкой HTML, без подсветки (как `renderCode` без токенов). */
export function renderCodeToString(text: string): string {
  return escapeText(text) + (text === '' || text.endsWith('\n') ? '<br>' : '');
}
