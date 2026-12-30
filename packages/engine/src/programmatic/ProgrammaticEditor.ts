import { DocumentIntegrations } from './integrations';
import { LayoutAPI } from './layout';
import { RenderAPI } from './render';
import { semantic } from './semantic';
import { EditorEvents } from './events';
import { DocumentDiff } from './diff';
import { Preview } from './preview';
import { Diagnostics } from './diagnostics';
import {
  withSchemaIntrospection,
  SNAPSHOT_VERSION,
  type SchemaIntrospection,
  type SchemaRegistry,
} from '@inkbrick/document';
import { Editor, type EditorOptions } from '../editor/Editor';
import { ProgrammaticCommands } from './operations';
import { DocumentQuery } from './query';
import pkg from '../../package.json' with { type: 'json' };
import { resolveFeatures } from '../feature';
import {
  registries,
  type CapabilityDescriptor,
  type FeatureManifest,
  type ManifestRegistry,
} from './features';

/** Opt-in entry point for integrations, keeping discovery out of the default editor bundle. */
export class ProgrammaticEditor extends Editor {
  declare readonly schema: SchemaRegistry & SchemaIntrospection;
  readonly integrations = new DocumentIntegrations(this);
  readonly diff = new DocumentDiff();
  readonly preview: Preview;
  readonly patch: Preview['patch'];
  readonly diagnostics = new Diagnostics(this);
  readonly semantic: ReturnType<typeof semantic>;
  readonly events: EditorEvents;
  readonly layout: LayoutAPI;
  readonly render: RenderAPI;
  readonly commands: ProgrammaticCommands;
  readonly query: DocumentQuery;
  readonly revision = {
    get: () => this.query.getRevision(),
    matches: (revision: string) => this.query.getRevision() === revision,
  };
  readonly features: ManifestRegistry<FeatureManifest>;
  readonly capabilities: ManifestRegistry<CapabilityDescriptor>;
  constructor(
    options: EditorOptions & { commandPolicy?: import('./operations').CommandPolicy } = {},
  ) {
    super(options);
    try {
      withSchemaIntrospection(this.schema);
      this.query = new DocumentQuery(this);
      this.layout = new LayoutAPI(this.query);
      this.render = new RenderAPI(this.query, this.layout);
      this.events = new EditorEvents(this);
      this.commands = new ProgrammaticCommands(
        this,
        this.query,
        this.events,
        options.commandPolicy,
      );
      const installed = resolveFeatures(options.features ?? [], options.blocks ?? []).features;
      this.preview = new Preview(this, installed);
      this.patch = this.preview.patch;
      const { features, capabilities } = registries(this, installed);
      this.features = features;
      this.capabilities = capabilities;
      this.semantic = semantic(this);
    } catch (error) {
      try {
        this.dispose();
      } catch (cleanup) {
        throw new AggregateError([error, cleanup], 'Editor initialization and cleanup failed', {
          cause: cleanup,
        });
      }
      throw error;
    }
  }

  override dispose() {
    try {
      this.events?.dispose();
      this.commands?.dispose();
      this.integrations?.dispose();
    } finally {
      super.dispose();
    }
  }

  describe() {
    return {
      manifestVersion: 1,
      engineVersion: pkg.version,
      documentFormatVersion: SNAPSHOT_VERSION,
      features: this.features.list(),
      capabilities: this.capabilities.list(),
      ...this.schema.exportManifest(),
      commands: this.commands.list(),
      queries: queryNames.map((id) => ({ id, requiresDOM: false, supportsHeadless: true })),
      supportedFormats: [
        'json',
        'markdown',
        'text',
        'html',
        'outline',
        'tree',
        'flat',
        'sections',
        ...this.render.formats().filter((f) => f !== 'html'),
      ],
    };
  }
}

const queryNames = [
  'getRevision',
  'getBlock',
  'getBlocks',
  'getChildren',
  'getParent',
  'getAncestors',
  'getSiblings',
  'getPath',
  'getDescendants',
  'getBlocksByType',
  'listBlocks',
  'getDocument',
  'getText',
  'getMarkdown',
  'getHtml',
  'getHtmlBlocks',
  'getTree',
  'getMetadata',
  'getStatistics',
  'getSections',
  'getSection',
  'getSectionBlocks',
  'getSectionText',
  'getOutline',
  'search',
] as const satisfies readonly (keyof DocumentQuery)[];
export type EditorManifest = ReturnType<ProgrammaticEditor['describe']>;
