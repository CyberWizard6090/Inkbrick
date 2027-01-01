import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { preview as serveBuild } from 'vite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = fileURLToPath(new URL('./server.mjs', import.meta.url));
const config = JSON.parse(
  execFileSync(process.execPath, [script, '--config'], { encoding: 'utf8' }),
).mcpServers.inkbrick;
const key = config.env.INKBRICK_KEY;
const port = String(20000 + Math.floor(Math.random() * 30000));
const client = new Client({ name: 'sandbox-test', version: '1' });
const browser = await chromium.launch();
let app;
try {
  if (!process.env.INKBRICK_ORIGIN)
    app = await serveBuild({ root, preview: { host: '127.0.0.1', port: 0, strictPort: false } });
  const origin = process.env.INKBRICK_ORIGIN ?? 'http://127.0.0.1:' + app.httpServer.address().port;
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await client.connect(
    new StdioClientTransport({
      ...config,
      env: { ...config.env, INKBRICK_PORT: port, INKBRICK_ORIGIN: origin },
    }),
  );
  const tools = await client.listTools();
  assert(tools.tools.some((t) => t.name === 'changes_preview'));
  const call = async (name, args = {}, error) => {
    const response = await client.callTool({ name, arguments: args });
    const text = response.content[0].text;
    if (error) {
      assert(response.isError, text);
      assert.match(text, error);
      return;
    }
    assert(!response.isError, text);
    return JSON.parse(text);
  };
  async function sessions(n) {
    for (let i = 0; i < 50; i++) {
      const list = await call('sessions_list');
      if (list.length === n) return list;
      await sleep(80);
    }
    throw new Error('Expected ' + n + ' sessions');
  }
  await page.goto(origin + '/?lang=en');
  await page.locator('.editable').first().waitFor();
  assert.equal(await page.getByTestId('mcp-panel').count(), 0);
  await page.goto(origin + '/?mcp=1&lang=en');
  const editor = page.locator('.editable').first();
  await editor.click();
  await page.keyboard.type('Hello');
  const panel = page.getByTestId('mcp-panel');
  async function pair(write, token = key, tab = page) {
    await tab.getByTestId('mcp-panel').click();
    const pageForm = tab.locator('.mcp-dialog').first();
    await pageForm.locator('input[name="port"]').fill(port);
    await pageForm.locator('input[name="key"]').fill(token);
    await pageForm.locator('input[name="write"]').setChecked(write);
    await pageForm.locator('button[type="submit"]').click();
    await pageForm.locator('header button').click();
  }
  await pair(false, '0'.repeat(64));
  await page.getByText('MCP · Disconnected', { exact: true }).waitFor();
  await sessions(0);
  await pair(false);
  const [ro] = await sessions(1);
  const first = await call('document_read', { session: ro.session });
  const op = {
    command: 'replaceText',
    payload: {
      blockId: first.items.find((b) => b.flavour === 'block:paragraph').id,
      from: 0,
      to: 5,
      text: 'World',
    },
  };
  await call(
    'changes_preview',
    { session: ro.session, revision: first.revision, operations: [op] },
    /READ_ONLY/,
  );
  await panel.click();
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.locator('.mcp-dialog header button').click();
  await sessions(0);
  await pair(true);
  const [{ session }] = await sessions(1);
  assert.notEqual(ro.session, session);
  await call('selection_get', { session: ro.session }, /unavailable/);
  const resources = await client.listResources();
  assert.equal(resources.resources.length, 3);
  const md = await client.readResource({ uri: 'inkbrick://sandbox/' + session + '/document.md' });
  assert.match(md.contents[0].text, /Hello/);
  const read = () => call('document_read', { session });
  const caps = await call('capabilities_list', { session, command: 'replaceText' });
  assert.equal(caps.commands.id, 'replaceText');
  const results = await call('document_search', { session, text: 'Hello' });
  assert.equal(results.matches[0].blockId, op.payload.blockId);
  const rev = (await read()).revision;
  await call(
    'changes_preview',
    { session, revision: rev, operations: [{ command: 'restoreDocument', payload: {} }] },
    /COMMAND_DENIED/,
  );
  await call(
    'changes_preview',
    { session, revision: rev, operations: [op, { ...op, payload: { ...op.payload, to: 900 } }] },
    /INVALID_RANGE/,
  );
  assert.equal((await read()).revision, rev);
  const preview = async () =>
    call('changes_preview', { session, revision: (await read()).revision, operations: [op] });
  const apply = (plan, error) =>
    call('changes_apply', { session, previewId: plan.previewId }, error);
  const plan = await preview();
  const prompt = await client.getPrompt({
    name: 'review_document',
    arguments: { session, task: 'Edit the greeting' },
  });
  assert.match(prompt.messages[0].content.text, /Edit the greeting/);
  const other = await browser.newPage();
  await other.goto(origin + '/?mcp=1&lang=en');
  await pair(true, key, other);
  const second = (await sessions(2)).find((s) => s.session !== session);
  await call(
    'changes_apply',
    { session: second.session, previewId: plan.previewId },
    /INVALID_PREVIEW/,
  );
  assert.equal((await client.listResources()).resources.length, 6);
  await other.close();
  await sessions(1);
  assert.equal(await editor.innerText(), 'Hello');
  const reject = apply(plan, /DECLINED/);
  await page.getByTestId('mcp-reject').click();
  await reject;
  assert.equal(await editor.innerText(), 'Hello');
  await apply(plan, /INVALID_PREVIEW/);
  const stale = await preview();
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await apply(stale, /REVISION_CONFLICT/);
  const next = await preview();
  const accepted = apply(next);
  assert.equal(await page.locator('.mcp-changes ins').first().innerText(), 'World!');
  await page.getByTestId('mcp-approve').click();
  await accepted;
  await page.getByText('World!', { exact: true }).first().waitFor();
  const undo = call('history_undo', { session, revision: (await read()).revision });
  await page.getByTestId('mcp-approve').click();
  await undo;
  assert.equal(await editor.innerText(), 'Hello!');
  const redo = call('history_redo', { session, revision: (await read()).revision });
  await page.getByTestId('mcp-approve').click();
  await redo;
  assert.equal(await editor.innerText(), 'World!');
  const insert = await call('block_insert', {
    session,
    revision: (await read()).revision,
    payload: {
      flavour: 'block:paragraph',
      afterId: op.payload.blockId,
      content: [{ insert: 'Second' }],
    },
  });
  const inserted = apply(insert);
  await page.getByTestId('mcp-approve').click();
  await inserted;
  await page.locator('.editable').nth(1).waitFor();
  assert.equal(await page.locator('.editable').nth(1).innerText(), 'Second');
  const firstPage = await call('document_read', { session, limit: 1 });
  assert(firstPage.hasMore);
  const secondPage = await call('document_read', {
    session,
    limit: 1,
    cursor: firstPage.nextCursor,
  });
  assert.notEqual(firstPage.items[0].id, secondPage.items[0].id);
  assert.deepEqual(errors, []);
  await page.close();
  await sessions(0);
  process.stdout.write('MCP integration passed\n');
} finally {
  await client.close();
  await browser.close();
  await app?.close();
}
