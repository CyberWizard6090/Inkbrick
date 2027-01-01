import type { ProgrammaticEditor, PreviewResult, BatchOperation } from '@inkbrick/engine';

const shortcuts = new Map(
  Object.entries({
    block_insert: 'insertBlock',
    block_update: 'setBlockProps',
    block_delete: 'delete-block',
    block_move: 'moveBlock',
    text_replace: 'replaceText',
    format_text: 'setInlineAttributes',
  }),
);
const allowed = new Set([
  ...shortcuts.values(),
  'toggleFormat',
  'duplicateBlock',
  'convertBlock',
  'setAlign',
  'setLineHeight',
  'splitBlock',
  'indentBlock',
  'outdentBlock',
  'insertFormula',
]);
type Args = {
  revision: string;
  previewId: string;
  command?: string;
  blockId: string;
  limit?: number;
  cursor?: string;
  parentId?: string;
  text: string;
  offset?: number;
  format: string;
  operations: BatchOperation[];
  payload: unknown;
};
export type Review = {
  name: string;
  revision: string;
  changes?: PreviewResult['changes'];
  decide: (accept: boolean) => void;
};
type Options = {
  editor: ProgrammaticEditor;
  write: boolean;
  key: string;
  port: number;
  label: string;
  review: (request: Review | null) => void;
  status: (connected: boolean) => void;
  log: (message: string) => void;
};

async function sign(key: string, value: string) {
  const encode = new TextEncoder();
  const secret = await crypto.subtle.importKey(
    'raw',
    encode.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = await crypto.subtle.sign('HMAC', secret, encode.encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function connect({ editor, write, key, port, label, review, status, log }: Options) {
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/inkbrick');
  const { query, revision } = editor;
  const client = crypto.randomUUID();
  let nonce = '',
    ready = false,
    closed = false;
  let plan: { id: string; preview: PreviewResult; expires: number } | undefined;
  let pending: { id: string; decide: Review['decide'] } | undefined;
  const timeout = setTimeout(() => socket.close(), 8000);
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    pending?.decide(false);
    plan = undefined;
    socket.close();
    status(false);
  }
  function check(expected: string) {
    if (closed || socket.readyState !== WebSocket.OPEN || !write || editor.readOnly)
      throw new Error('READ_ONLY');
    if (!revision.matches(expected)) throw new Error('REVISION_CONFLICT');
  }
  async function handle(id: string, name: string, args: Args) {
    const rev = revision.get();
    const limit = Math.min(args.limit ?? 50, 100);
    switch (name) {
      case 'document_read':
        return query.listBlocks({
          limit,
          cursor: args.cursor,
          parentId: args.parentId,
          includeContent: true,
          includeProps: true,
        });
      case 'block_get':
        return { revision: rev, block: query.getBlock(args.blockId) ?? null };
      case 'selection_get':
        return { revision: rev, selection: editor.selection.get() };
      case 'document_outline': {
        const all = query.getOutline(),
          start = args.offset ?? 0;
        return { revision: rev, total: all.length, items: all.slice(start, start + limit) };
      }
      case 'document_search':
        return { revision: rev, matches: query.search({ text: args.text, limit }) };
      case 'document_export':
        return {
          revision: rev,
          value:
            args.format === 'json'
              ? query.getDocument()
              : args.format === 'markdown'
                ? query.getMarkdown()
                : args.format === 'html'
                  ? query.getHtml()
                  : query.getText(),
        };
      case 'capabilities_list': {
        if (args.command && !allowed.has(args.command)) throw new Error('COMMAND_DENIED');
        return {
          revision: rev,
          write: write && !editor.readOnly,
          commands: args.command
            ? editor.commands.describe(args.command)
            : [...allowed].filter((c) => editor.commands.has(c)),
        };
      }
    }
    if (pending) throw new Error('BUSY');
    const command = shortcuts.get(name);
    if (command || name === 'changes_preview') {
      check(args.revision);
      const ops = command ? [{ command, payload: args.payload }] : args.operations;
      if (!ops.length || ops.length > 50 || ops.some((o) => !allowed.has(o.command)))
        throw new Error('COMMAND_DENIED');
      const preview = editor.preview.execute(ops);
      plan = undefined;
      if (!preview.valid) throw new Error(JSON.stringify(preview.diagnostics));
      if (JSON.stringify(preview.changes).length > 120000) throw new Error('PREVIEW_TOO_LARGE');
      plan = { id: crypto.randomUUID(), preview, expires: Date.now() + 300000 };
      return { previewId: plan.id, ...preview };
    }
    const item = name === 'changes_apply' ? plan : undefined;
    if (name === 'changes_apply') {
      if (!item || item.id !== args.previewId || item.expires < Date.now())
        throw new Error('INVALID_PREVIEW');
      plan = undefined;
    } else if (name !== 'history_undo' && name !== 'history_redo') throw new Error('UNKNOWN_TOOL');
    const expected = item?.preview.baseRevision ?? args.revision;
    check(expected);
    const accepted = await new Promise<boolean>((resolve) => {
      const decide = (ok: boolean) => {
        if (pending?.id !== id) return;
        clearTimeout(timer);
        pending = undefined;
        review(null);
        resolve(ok);
      };
      const timer = setTimeout(() => decide(false), 40000);
      pending = { id, decide };
      review({
        name,
        revision: expected,
        changes: item?.preview.changes,
        decide,
      });
    });
    if (!accepted) throw new Error('DECLINED');
    check(expected);
    if (item) {
      editor.sealHistory();
      const result = editor.preview.apply(item.preview, {
        source: 'automation',
        actorId: 'sandbox-mcp',
        expectedRevision: expected,
      });
      editor.sealHistory();
      if (!result.success) throw new Error(JSON.stringify(result.errors));
      return {
        revision: revision.get(),
        created: result.createdBlocks,
        removed: result.removedBlocks,
        affected: result.affectedBlocks,
      };
    }
    const changed = name === 'history_undo' ? editor.undo() : editor.redo();
    return { revision: revision.get(), changed: !!changed };
  }
  socket.onclose = stop;
  socket.onerror = stop;
  socket.onmessage = async (event) => {
    if (closed) return;
    try {
      if (typeof event.data !== 'string' || event.data.length > 65536) return stop();
      const msg = JSON.parse(event.data);
      if (!nonce) {
        if (typeof msg.nonce !== 'string' || msg.nonce.length !== 36) return stop();
        nonce = msg.nonce;
        const proof = await sign(key, 'client:' + nonce + ':' + client);
        socket.send(JSON.stringify({ proof, client }));
        return;
      }
      if (!ready) {
        if (msg.proof !== (await sign(key, 'server:' + nonce + ':' + client)) || closed)
          return stop();
        ready = true;
        socket.send(JSON.stringify({ ready: msg.session, label, write }));
        clearTimeout(timeout);
        status(true);
        return;
      }
      if (msg.cancel) {
        if (pending?.id === msg.cancel) pending?.decide(false);
        return;
      }
      const { id, name, args } = msg;
      try {
        const result = await handle(id, name, args);
        const response = JSON.stringify({ id, result });
        if (new TextEncoder().encode(response).length > 900000)
          throw new Error('RESULT_TOO_LARGE: use document_read with a smaller limit');
        if (!closed) {
          socket.send(response);
          log(name + ' ✓');
        }
      } catch (error) {
        if (!closed) {
          socket.send(JSON.stringify({ id, error: String(error).slice(0, 4096) }));
          log(name + ' ×');
        }
      }
    } catch {
      stop();
    }
  };
  return stop;
}
