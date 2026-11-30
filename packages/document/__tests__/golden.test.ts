import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  createSchemaRegistry,
  deserializeDocument,
  footnoteBlockSchemas,
  SNAPSHOT_VERSION,
  serializeDocument,
  tableBlockSchemas,
  toggleBlockSchemas,
  toHtml,
  toMarkdown,
  toPlainText,
  validateSnapshot,
  type DocumentSnapshot,
} from '../src';

/*
 * Золотые снимки: документы, сохранённые форматом прошлых версий (`fixtures/*.snapshot.json`), должны открываться и давать
 * тот же результат. Файл снимка НЕЛЬЗЯ править: это то, что когда-то записали у пользователя. Менялся формат — добавьте
 * миграцию, чтобы старый файл открывался, а изменившиеся ожидания (`.md`, `.html`, `.txt`, `.resaved.json`) обновите
 * `UPDATE_GOLDEN=1 pnpm vitest run packages/document/__tests__/golden.test.ts` и посмотрите разницу в git.
 */

const dir = new URL('./fixtures/', import.meta.url);
const schema = createSchemaRegistry([
  ...tableBlockSchemas,
  ...toggleBlockSchemas,
  ...footnoteBlockSchemas,
]);
const update = process.env.UPDATE_GOLDEN === '1';

const fixtures = readdirSync(dir)
  .filter((name) => name.endsWith('.snapshot.json'))
  .map((name) => name.replace('.snapshot.json', ''));

const read = (name: string) => readFileSync(new URL(name, dir), 'utf8');

function expectGolden(actual: string, file: string) {
  if (update) writeFileSync(new URL(file, dir), actual);

  expect(existsSync(new URL(file, dir)), `${file} is missing: run with UPDATE_GOLDEN=1`).toBe(true);
  expect(actual).toBe(read(file));
}

describe('golden snapshots of saved documents', () => {
  it('has a fixture for every snapshot format version, so a new format keeps the old files opening', () => {
    for (let version = 1; version <= SNAPSHOT_VERSION; version++) {
      expect(fixtures, `no fixture named v${version}-*`).toContainEqual(
        expect.stringMatching(new RegExp(`^v${version}-`)),
      );
    }
  });

  for (const name of fixtures) {
    describe(name, () => {
      const snapshot = JSON.parse(read(`${name}.snapshot.json`)) as DocumentSnapshot;
      const document = deserializeDocument(snapshot, { schema });

      it('opens and is valid', () => {
        expect(validateSnapshot(serializeDocument(document, schema), schema)).toEqual([]);
      });

      it('saves again exactly as before', () => {
        expectGolden(
          `${JSON.stringify(serializeDocument(document, schema), null, 2)}\n`,
          `${name}.resaved.json`,
        );
      });

      it('exports the same Markdown, HTML and plain text', () => {
        expectGolden(toMarkdown(document, { schema }), `${name}.md`);
        expectGolden(toHtml(document), `${name}.html`);
        expectGolden(toPlainText(document), `${name}.txt`);
      });

      it('opens the saved-again file to the same document', () => {
        const again = deserializeDocument(JSON.parse(read(`${name}.resaved.json`)), { schema });

        expect(serializeDocument(again, schema)).toEqual(serializeDocument(document, schema));
      });
    });
  }
});
