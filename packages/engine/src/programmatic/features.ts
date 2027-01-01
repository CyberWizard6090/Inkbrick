import type { Editor } from '../editor/Editor';
import type { EditorFeature } from '../feature';
import { columnsFeature } from '../columns';
import { tableFeature } from '../table/tableBlocks';
import { footnoteFeature } from '../footnote';
import { tocFeature } from '../toc';
import { toggleFeature } from '../toggle';

export interface FeatureDependency {
  id: string;
  versionRange?: string;
  optional?: boolean;
}
export interface FeatureManifest {
  id: string;
  version: string;
  title: string;
  description?: string;
  dependencies?: readonly FeatureDependency[];
  capabilities: readonly CapabilityDescriptor[];
}
export interface CapabilityDescriptor {
  id: string;
  version: number;
  title: string;
  description: string;
  category: string;
  commands: readonly string[];
  queries?: readonly string[];
  blockTypes?: readonly string[];
  requiresDOM: boolean;
  supportsHeadless: boolean;
}
export interface ManifestRegistry<T> {
  list(): T[];
  has(id: string): boolean;
  describe(id: string): T | undefined;
}

function registry<T extends { id: string }>(read: () => readonly T[]): ManifestRegistry<T> {
  return {
    list: () => structuredClone([...read()]),
    has: (id) => read().some((item) => item.id === id),
    describe: (id) => structuredClone(read().find((item) => item.id === id)),
  };
}

function capability(
  id: string,
  description: string,
  commands: string[] = [],
): CapabilityDescriptor {
  const category = id.split('.')[0];
  return {
    id,
    title: description,
    description,
    category,
    version: 1,
    commands,
    blockTypes: ['block:' + category],
    requiresDOM: false,
    supportsHeadless: true,
  };
}

function builtins(feature: EditorFeature): CapabilityDescriptor[] {
  switch (feature) {
    case tableFeature:
      return [
        capability('table.create', 'Insert a table', ['insertBlock']),
        capability('table.edit', 'Edit rows and columns', [
          'insertTableRow',
          'deleteTableRow',
          'insertTableColumn',
          'deleteTableColumn',
        ]),
        capability('table.sort', 'Sort rows', ['sortTableRows']),
        capability('table.merge', 'Merge and split cells', ['mergeTableCells', 'splitTableCell']),
      ];
    case columnsFeature:
      return [
        capability('columns.create', 'Place blocks side by side', ['moveBlockToSide']),
        capability('columns.resize', 'Resize columns', ['setColumnRatios']),
      ];
    case footnoteFeature:
      return [capability('footnote.create', 'Insert a footnote', ['insertBlock'])];
    case tocFeature:
      return [capability('toc.create', 'Insert a table of contents', ['insertBlock'])];
    case toggleFeature:
      return [capability('toggle.create', 'Insert a collapsible block', ['insertBlock'])];
    default:
      return [];
  }
}

export function registries(editor: Editor, features: readonly EditorFeature[]) {
  const installed = features.map(
    (feature) =>
      feature.manifest ?? {
        id: feature.name,
        title: feature.name,
        version: '1.0.0',
        capabilities: builtins(feature),
      },
  );
  const core = [
    capability('image.insert', 'Insert an image', ['insertBlock']),
    capability('image.configure', 'Change image properties', ['setBlockProps']),
    capability('formula.insert', 'Insert a formula block', ['insertBlock']),
    capability('formula.update', 'Change a formula block', ['setBlockProps']),
    ...['undo', 'redo'].map((action) => ({
      ...capability('history.' + action, action),
      blockTypes: [],
    })),
  ];
  const available = (item: CapabilityDescriptor) =>
    item.commands.every((id) => editor.dispatcher.has(id)) &&
    (item.blockTypes ?? []).every((type) => editor.schema.hasBlock(type));
  const active = () =>
    installed.map((feature) => ({
      ...feature,
      capabilities: feature.capabilities.filter(available),
    }));
  return {
    features: registry<FeatureManifest>(active),
    capabilities: registry<CapabilityDescriptor>(() => [
      ...core.filter(available),
      ...active().flatMap((item) => item.capabilities),
    ]),
  };
}
