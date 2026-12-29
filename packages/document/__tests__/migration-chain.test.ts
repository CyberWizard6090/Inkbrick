import { describe, expect, it } from 'vitest';
import {
  ParagraphSchema,
  SchemaRegistry,
  deserializeDocument,
  serializeDocument,
  migrateSnapshot,
  type DocumentSnapshot,
} from '@inkbrick/document';

describe('extension schema upgrades', () => {
  it('runs ordered steps on detached props', () => {
    const schema = new SchemaRegistry([
      {
        ...ParagraphSchema,
        version: 3,
        migrations: {
          1: (props) => Object.assign(props, { stage: 2 }),
          2: (props) => ({ previous: props.stage }),
        },
      },
    ]);
    const input = { stage: 1 };
    expect(schema.migrateProps(ParagraphSchema.flavour, input, 1)).toEqual({ previous: 2 });
    expect(input.stage).toBe(1);
  });

  it('fails closed on a missing step without mutating caller data', () => {
    const schema = new SchemaRegistry([
      {
        ...ParagraphSchema,
        version: 3,
        migrations: { 1: (props) => Object.assign(props, { changed: true }) },
      },
    ]);
    const props = {};
    expect(() => schema.migrateProps(ParagraphSchema.flavour, props, 1)).toThrow(
      /Missing migration/,
    );
    expect(props).toEqual({});
  });

  it('retains the legacy version of an unavailable extension', () => {
    const schema = new SchemaRegistry();
    const snapshot = {
      rootId: 'root',
      schemaVersions: { 'app:widget': 4 },
      blocks: {
        root: {
          id: 'root',
          flavour: 'app:widget',
          parentId: null,
          children: [],
          content: [],
          props: {},
        },
      },
    } as unknown as DocumentSnapshot;
    const migrated = migrateSnapshot(snapshot, schema);
    expect(migrated.blocks.root.version).toBe(4);
    expect(snapshot.blocks.root.version).toBeUndefined();
    const document = deserializeDocument(migrated, { schema });
    expect(serializeDocument(document, schema).schemaVersions).toEqual(snapshot.schemaVersions);
  });
});
