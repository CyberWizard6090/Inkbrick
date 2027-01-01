import type { Editor } from './editor/Editor';
import type { EditorFeature } from './feature';

type Value = number | string | boolean;

/** Direct block props. The block schema remains the authority for validation. */
export type PropertyDescriptor = {
  id: string;
  flavour: string;
  key: string;
  label: string;
  group?: string;
} & (
  | { control: 'number'; min: number; max: number; unit?: string; defaultValue: number }
  | { control: 'toggle'; defaultValue: boolean }
  | {
      control: 'select';
      options: readonly { label: string; value: string }[];
      defaultValue: string;
    }
);

function accepts(field: PropertyDescriptor, value: unknown): value is Value {
  switch (field.control) {
    case 'number':
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= field.min &&
        value <= field.max
      );
    case 'toggle':
      return typeof value === 'boolean';
    case 'select':
      return field.options.some((option) => option.value === value);
    default:
      return false;
  }
}

export class PropertyRegistry {
  private readonly fields = new Map<string, PropertyDescriptor>();

  constructor(
    private readonly editor: Editor,
    features: readonly EditorFeature[],
  ) {
    for (const feature of features) {
      for (const field of feature.properties ?? []) {
        if (this.fields.has(field.id)) throw new Error('Duplicate property: ' + field.id);
        if (
          !field.id ||
          !field.key ||
          !accepts(field, field.defaultValue) ||
          ['constructor', 'prototype', '__proto__'].includes(field.key)
        )
          throw new Error('Invalid property: ' + field.id);
        this.fields.set(field.id, structuredClone(field));
      }
    }
  }

  list(ids: readonly string[]) {
    const blocks = ids.map((id) => this.editor.document.getBlock(id));
    return [...this.fields.values()].flatMap((field) => {
      if (!blocks.length || !blocks.every((block) => block?.flavour === field.flavour)) return [];
      const values = blocks.map((block) => block!.props[field.key] ?? field.defaultValue);
      const value = values[0];
      if (!accepts(field, value)) return [];
      return [
        {
          field: structuredClone(field),
          value,
          mixed: values.some((other) => other !== value),
          disabled: this.editor.readOnly,
        },
      ];
    });
  }

  /** Undefined resets the stored property. A rejected edit rolls back the entire selection. */
  set(ids: readonly string[], id: string, value: Value | undefined): boolean {
    const field = this.fields.get(id);
    const { editor } = this;
    if (
      !field ||
      !ids.length ||
      editor.readOnly ||
      editor.dispatcher.inBatch ||
      (value !== undefined && !accepts(field, value))
    )
      return false;
    const rejected = new Error('Property update rejected');
    try {
      return editor.batch(() => {
        let changed = false;
        for (const blockId of new Set(ids)) {
          const block = editor.document.getBlock(blockId);
          if (!block || block.flavour !== field.flavour) throw rejected;
          if (block.props[field.key] === value) continue;
          const props = { [field.key]: value };
          const parsed = editor.schema.validateProps(block.flavour, { ...block.props, ...props });
          if (
            !parsed.success ||
            (value !== undefined && (parsed.data as Record<string, unknown>)[field.key] !== value)
          )
            throw rejected;
          if (!editor.dispatcher.executeInBatch('setBlockProps', { blockId, props }))
            throw rejected;
          changed = true;
        }
        return changed;
      });
    } catch (error) {
      if (error === rejected) return false;
      throw error;
    }
  }
}
