import { toJSONSchema, type core } from 'zod';
import type { BlockSchema, FlavourConstraint } from './BlockSchema';
import type { InlineSchema } from './InlineSchema';
import type { SchemaRegistry } from './SchemaRegistry';

export interface RelationDescriptor {
  rule: '*' | 'predicate' | readonly string[];
  /** Matches among currently registered flavours, considering both sides of the relation. */
  matches: string[];
}
export interface BlockRelations {
  allowedParents: RelationDescriptor;
  allowedChildren: RelationDescriptor;
}
export interface BlockSchemaDescriptor extends BlockRelations {
  flavour: string;
  version: number;
  title: string;
  description?: string;
  category?: string;
  role: string;
  propsSchema: core.JSONSchema.JSONSchema;
  defaultProps: Record<string, unknown>;
  supportsInlineContent: boolean;
  capabilities: string[];
  runtimeConstraints: readonly string[];
  requiresRuntimeValidation: true;
}
export interface SchemaManifest {
  blocks: BlockSchemaDescriptor[];
  inline: InlineSchema[];
}
export interface SchemaIntrospection {
  describe(flavour: string): BlockSchemaDescriptor | undefined;
  describeAll(): BlockSchemaDescriptor[];
  describeInline(type: string): InlineSchema | undefined;
  describeRelations(flavour: string): BlockRelations | undefined;
  exportManifest(): SchemaManifest;
}

function relation(rule: FlavourConstraint, matches: string[]): RelationDescriptor {
  return {
    rule: typeof rule === 'function' ? 'predicate' : rule === '*' ? rule : [...rule],
    matches,
  };
}

/** Install only when requested so ordinary editors can omit the JSON Schema converter. */
export function withSchemaIntrospection<T extends SchemaRegistry>(
  registry: T,
): T & SchemaIntrospection {
  function relations(schema: BlockSchema): BlockRelations {
    const flavours = registry.getAllBlockSchemas().map((block) => block.flavour);
    return {
      allowedParents: relation(
        schema.allowedParents,
        flavours.filter((parent) => registry.validateRelation(parent, schema.flavour)),
      ),
      allowedChildren: relation(
        schema.allowedChildren,
        flavours.filter((child) => registry.validateRelation(schema.flavour, child)),
      ),
    };
  }
  function describeBlock(schema: BlockSchema): BlockSchemaDescriptor {
    const propsSchema = toJSONSchema(schema.propsSchema, { io: 'input', unrepresentable: 'any' });
    const defaults = Object.entries(propsSchema.properties ?? {}).flatMap(([key, value]) =>
      typeof value === 'object' && 'default' in value ? [[key, value.default]] : [],
    );
    const { flavour, version, name, description, category, role = 'content' } = schema;
    return {
      flavour,
      version,
      title: name,
      ...(description ? { description } : {}),
      ...(category ? { category } : {}),
      role,
      propsSchema,
      defaultProps: Object.fromEntries(defaults),
      ...relations(schema),
      supportsInlineContent: schema.inline !== false,
      capabilities: [
        ...new Set([
          ...(schema.capabilities ?? []),
          ...schema.commands,
          ...(['plainText', 'indentable', 'isolating'] as const).filter((key) => schema[key]),
        ]),
      ],
      runtimeConstraints: [...(schema.runtimeConstraints ?? [])],
      requiresRuntimeValidation: true,
    };
  }
  const describeAll = () => registry.getAllBlockSchemas().map(describeBlock);
  const api: SchemaIntrospection = {
    describe(flavour) {
      const schema = registry.getBlockSchema(flavour);
      return schema && describeBlock(schema);
    },
    describeAll,
    describeInline(type) {
      return structuredClone(registry.getAllInlineSchemas().find((schema) => schema.type === type));
    },
    describeRelations(flavour) {
      const schema = registry.getBlockSchema(flavour);
      return schema && relations(schema);
    },
    exportManifest() {
      return { blocks: describeAll(), inline: structuredClone(registry.getAllInlineSchemas()) };
    },
  };
  return Object.assign(registry, api);
}
