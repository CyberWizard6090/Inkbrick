import { describe, expect, it } from 'vitest';

import { MAX_DATA_IMAGE_LENGTH, isSafeImageUrl, isSafeUrl, normalizeLinkUrl } from '../src';

/*
 * Границы проверок адресов. Мутационное тестирование (Stryker) показало, что обычные примеры не замечают, если правило
 * чуть сдвинуть: потерять якорь регулярного выражения, сузить список форматов, забыть обрезку пробелов. Здесь каждое
 * такое место проверено с обеих сторон.
 */

describe('isSafeUrl boundaries', () => {
  it('trims the outer spaces before checking, and refuses an empty address', () => {
    expect(isSafeUrl('  https://example.com  ')).toBe(true);
    expect(isSafeUrl('   ')).toBe(false);
    expect(isSafeUrl('')).toBe(false);
  });
});

describe('normalizeLinkUrl boundaries', () => {
  it('makes a mailto: only from a whole address, not from a part of the text', () => {
    expect(normalizeLinkUrl('me@site.org')).toBe('mailto:me@site.org');
    expect(normalizeLinkUrl('  me@site.org  ')).toBe('mailto:me@site.org');
    expect(normalizeLinkUrl('see me@site.org')).toBeNull();
    expect(normalizeLinkUrl('me@site.org now')).toBeNull();
  });

  it('knows a scheme only at the very start', () => {
    expect(normalizeLinkUrl('mailto:me@site.org')).toBe('mailto:me@site.org');
    expect(normalizeLinkUrl('example.com/a:b')).toBe('https://example.com/a:b');
    expect(normalizeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeLinkUrl('/path')).toBe('/path');
    expect(normalizeLinkUrl('#anchor')).toBe('#anchor');
    expect(normalizeLinkUrl('   ')).toBeNull();
  });
});

describe('isSafeImageUrl boundaries', () => {
  const png = (payload: string) => `data:image/png;base64,${payload}`;

  it('accepts the raster data: formats, with and without padding, and nothing after the payload', () => {
    expect(isSafeImageUrl(png('AAAA'))).toBe(true);
    expect(isSafeImageUrl(png('AAA='))).toBe(true);
    expect(isSafeImageUrl(png('AA=='))).toBe(true);
    expect(isSafeImageUrl('data:image/jpg;base64,AAAA')).toBe(true);
    expect(isSafeImageUrl('data:image/jpeg;base64,AAAA')).toBe(true);
    expect(isSafeImageUrl('data:image/webp;base64,AAAA')).toBe(true);
    expect(isSafeImageUrl(png('AAAA!'))).toBe(false);
    expect(isSafeImageUrl(png('AAAA data'))).toBe(false);
    expect(isSafeImageUrl(png(''))).toBe(false);
    expect(isSafeImageUrl('data:image/svg+xml;base64,AAAA')).toBe(false);
    expect(isSafeImageUrl('data:text/html;base64,AAAA')).toBe(false);
  });

  it('keeps a data: image at the size limit and refuses one byte more', () => {
    const prefix = png('');

    expect(isSafeImageUrl(prefix + 'A'.repeat(MAX_DATA_IMAGE_LENGTH - prefix.length))).toBe(true);
    expect(isSafeImageUrl(prefix + 'A'.repeat(MAX_DATA_IMAGE_LENGTH - prefix.length + 1))).toBe(
      false,
    );
  });

  it('treats data: as a scheme only at the start, and accepts http as well as https', () => {
    expect(isSafeImageUrl('https://example.com/a?data:1')).toBe(true);
    expect(isSafeImageUrl('http://example.com/a.png')).toBe(true);
    expect(isSafeImageUrl('https://example.com/a.png')).toBe(true);
    expect(isSafeImageUrl('/images/a.png')).toBe(true);
    expect(isSafeImageUrl('//evil.test/a.png')).toBe(false);
    expect(isSafeImageUrl('/\\evil.test/a.png')).toBe(false);
    expect(isSafeImageUrl('ftp://example.com/a.png')).toBe(false);
  });

  it('trims the outer spaces and refuses an empty address', () => {
    expect(isSafeImageUrl('  https://example.com/a.png  ')).toBe(true);
    expect(isSafeImageUrl(`  ${png('AAAA')}  `)).toBe(true);
    expect(isSafeImageUrl('')).toBe(false);
    expect(isSafeImageUrl('   ')).toBe(false);
  });
});
