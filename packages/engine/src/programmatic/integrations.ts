import { deserializeDocument, type BaseBlock, type DocumentSnapshot } from '@inkbrick/document';
import { onPatch, type LocalPatch, type DocumentPatch } from '../sync';
import type { ProgrammaticEditor } from './ProgrammaticEditor';

export interface PatchTransport {
  send(patch: LocalPatch): void | Promise<void>;
  subscribe(receive: (patch: DocumentPatch) => void): () => void;
  onError(error: unknown): void;
}

export interface DocumentCodec {
  encode(snapshot: DocumentSnapshot): string;
  decode(input: string): DocumentSnapshot;
}

export interface ResourceProvider {
  resolve(id: string, signal: AbortSignal): Promise<string>;
}

export type BlockReference =
  | { kind: 'block'; blockId: string; documentId?: string; relation: string }
  | { kind: 'resource'; resourceId: string };

export class ResourceManager {
  private cache = new Map<string, { controller: AbortController; value: Promise<string> }>();
  private provider?: ResourceProvider;

  use(provider: ResourceProvider) {
    this.clear();
    this.provider = provider;
  }

  resolve(id: string): Promise<string> {
    const provider = this.provider;
    if (!provider || !id) return Promise.reject(new Error('Missing resource provider or ID'));
    const previous = this.cache.get(id);
    if (previous) return previous.value;
    const controller = new AbortController();
    const value = Promise.resolve()
      .then(async () => {
        controller.signal.throwIfAborted();
        const url = await provider.resolve(id, controller.signal);
        controller.signal.throwIfAborted();
        return url;
      })
      .catch((error) => {
        if (this.cache.get(id)?.controller === controller) this.cache.delete(id);
        throw error;
      });
    this.cache.set(id, { controller, value });
    return value;
  }

  release(id: string) {
    const entry = this.cache.get(id);
    this.cache.delete(id);
    entry?.controller.abort();
  }

  clear() {
    for (const id of [...this.cache.keys()]) this.release(id);
    this.provider = undefined;
  }
}

export class DocumentIntegrations {
  private readonly codecs = new Map<string, DocumentCodec>();
  private readonly readers = new Map<string, (block: BaseBlock) => readonly BlockReference[]>();
  private disconnect?: () => void;
  readonly resources = new ResourceManager();

  constructor(private readonly editor: ProgrammaticEditor) {}

  registerCodec(id: string, codec: DocumentCodec) {
    if (!id || this.codecs.has(id)) throw new Error('Invalid or duplicate codec: ' + id);
    this.codecs.set(id, codec);
    return () => {
      if (this.codecs.get(id) === codec) this.codecs.delete(id);
    };
  }

  encode(id: string) {
    const codec = this.codecs.get(id);
    if (!codec) throw new Error('Unknown codec: ' + id);
    return codec.encode(this.editor.serialize());
  }

  /** Decode into a separate document. The host chooses how and when to replace live state. */
  decode(id: string, input: string) {
    const codec = this.codecs.get(id);
    if (!codec) throw new Error('Unknown codec: ' + id);
    return deserializeDocument(codec.decode(input), { schema: this.editor.schema });
  }

  registerReferences(flavour: string, read: (block: BaseBlock) => readonly BlockReference[]) {
    if (this.readers.has(flavour)) throw new Error('Duplicate reference reader: ' + flavour);
    this.readers.set(flavour, read);
    return () => {
      if (this.readers.get(flavour) === read) this.readers.delete(flavour);
    };
  }

  references() {
    const snapshot = this.editor.serialize();
    return Object.values(snapshot.blocks).flatMap((block) => {
      const read = this.readers.get(block.flavour);
      if (!read) return [];
      return read(structuredClone(block)).map((target) => ({
        sourceId: block.id,
        target: structuredClone(target),
        broken:
          target.kind === 'block' &&
          target.documentId === undefined &&
          !Object.hasOwn(snapshot.blocks, target.blockId),
      }));
    });
  }

  preload() {
    const ids = new Set(
      this.references().flatMap(({ target }) =>
        target.kind === 'resource' ? [target.resourceId] : [],
      ),
    );
    return Promise.all([...ids].map((id) => this.resources.resolve(id)));
  }

  /** Trusted, ordered patches only. Concurrency resolution belongs to the provider. */
  connect(transport: PatchTransport) {
    if (this.disconnect) throw new Error('Transport already connected');
    let active = true;
    const unsubscribe = transport.subscribe((patch) => {
      if (!active) return;
      const result = this.editor.patch.apply(patch);
      if (!result.success) transport.onError(result.errors);
    });
    const detach = onPatch(this.editor, (patch) => {
      if (!active) return;
      try {
        void Promise.resolve(transport.send(structuredClone(patch))).catch((error) =>
          transport.onError(error),
        );
      } catch (error) {
        transport.onError(error);
      }
    });
    this.disconnect = () => {
      if (!active) return;
      active = false;
      this.disconnect = undefined;
      detach();
      unsubscribe();
    };
    return this.disconnect;
  }

  dispose() {
    this.resources.clear();
    this.readers.clear();
    this.codecs.clear();
    this.disconnect?.();
  }
}
