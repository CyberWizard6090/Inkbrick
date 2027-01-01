import { describe, expect, it } from 'vitest';
import {
  withSchemaIntrospection,
  createSchemaRegistry,
  HeadingSchema,
  z,
} from '@inkbrick/document';

describe('schema introspection', () => {
  it('reflects defaults, roles and live nesting rules', () => {
    const registry = withSchemaIntrospection(createSchemaRegistry());
    const heading = registry.describe('block:heading')!;
    expect(heading.defaultProps).toEqual(registry.createProps('block:heading'));
    expect(heading.allowedParents.rule).toEqual(['role:hub']);
    expect(heading.allowedParents.matches).toContain('block:note');
    expect(heading.allowedChildren.matches).toEqual([]);
    expect(registry.describe('unknown')).toBeUndefined();
    expect(registry.describeAll()).toHaveLength(registry.getAllBlockSchemas().length);
  });
  it('keeps required fields, partial defaults, deprecated fields and runtime constraints', () => {
    const registry = withSchemaIntrospection(createSchemaRegistry());
    registry.registerBlock({
      ...HeadingSchema,
      flavour: 'custom',
      version: 3,
      allowedParents: (parent) => parent === 'block:note',
      propsSchema: z
        .object({
          name: z.string().min(2),
          size: z.enum(['s', 'm']).default('m'),
          old: z.string().meta({ deprecated: true }).optional(),
        })
        .refine((value) => value.name !== 'bad'),
      runtimeConstraints: ['Name cannot be bad'],
    });
    registry.registerInline({
      type: 'mention',
      name: 'Mention',
      rendererHint: 'mention',
      shortcuts: ['@'],
    });
    const manifest = registry.exportManifest();
    expect(JSON.parse(JSON.stringify(manifest))).toEqual(manifest);
    expect(registry.describeInline('mention')).toEqual(manifest.inline[0]);
    expect(registry.describe('custom')).toMatchObject({
      version: 3,
      defaultProps: { size: 'm' },
      allowedParents: { rule: 'predicate', matches: ['block:note'] },
      propsSchema: {
        required: ['name'],
        properties: {
          name: { minLength: 2 },
          size: { enum: ['s', 'm'] },
          old: { deprecated: true },
        },
      },
      runtimeConstraints: ['Name cannot be bad'],
    });
    expect(registry.validateProps('custom', { name: 'bad' }).success).toBe(false);
    registry.unregisterBlock('custom');
    expect(registry.describeRelations('custom')).toBeUndefined();
  });
});
