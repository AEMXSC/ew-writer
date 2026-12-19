import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectRecordFields, createRecordSession, loadRecordSchema } from '../tools/writer/record.js';
import { readCaps } from '../tools/writer/workspace.js';
import { SDK_URL, sdkUrl } from '../tools/writer/sdk.js';

test('SDK source uses sclive only for the explicitly allowed panel query', () => {
  assert.equal(sdkUrl(''), SDK_URL);
  assert.equal(sdkUrl('?demo=1'), SDK_URL);
  assert.equal(sdkUrl('?nx=sclive'), 'https://sclive--da-nx--adobe.aem.live/nx/utils/sdk.js');
  for (const value of ['other', 'evil.example.com%2F', '__proto__', 'constructor', 'sclive%2F..', 'https%3A%2F%2Fevil.example']) {
    assert.equal(sdkUrl(`?nx=${value}`), SDK_URL);
  }
});

const PAGE = { org: 'aemxsc', site: 'frescopa26-hlx6' };
const BASE = 'https://admin.da.live/source/aemxsc/frescopa26-hlx6/.da/forms/schemas/';
const SCHEMA = {
  properties: {
    metadata: { $ref: 'https://headless.adobe.net/schemas/shared/metadata/versions/1.0.0' },
    data: {
      type: 'object',
      properties: {
        sku: { type: 'string', title: 'Commerce SKU', pattern: '^[A-Za-z0-9-]{2,40}$' },
        name: { type: 'string', title: 'Name' },
        description: { type: 'string', title: 'Description', maxLength: 400 },
        image: { type: 'string', title: 'Image URL', pattern: '^https://' },
        imageAlt: { type: 'string', title: 'Image alt text', maxLength: 160 },
        roastLevel: { type: 'string', enum: ['light', 'dark'] },
        tastingNotes: { type: 'array', title: 'Tasting notes', items: { type: 'string', title: 'Note' } },
        price: { type: 'number' },
        featured: { type: 'boolean' },
      },
    },
  },
};
const snapshot = (data = {}, source = undefined) => ({
  path: '/roasts/atelier-decaf',
  json: {
    metadata: { schemaName: 'roast' },
    data: { description: 'Amazing coffee!', name: 'Atelier decaf', ...data },
  },
  selection: null,
  source,
});
const issue = (blockIndex = 1, quote = 'Amazing', suggestion = 'Smooth') => ({
  blockIndex, quote, suggestion, severity: 'medium', issue: 'Avoid hype.',
});
const writer = (issues = [issue()]) => ({
  check: async () => ({ ok: true, issues, dropped: 0 }),
});

async function session(options = {}) {
  const calls = [];
  const actions = {
    subscribeLiveData: () => () => {},
    setValue: async (...args) => { calls.push(args); return { ok: true }; },
    ...options.actions,
  };
  const result = createRecordSession({
    page: PAGE, actions, loadSchema: async () => SCHEMA, ...options,
  });
  await result.receive(snapshot());
  return { result, calls };
}

test('record capabilities require flags and methods; selection is guarded independently', () => {
  const actions = { subscribeLiveData() {}, setValue() {}, setSelection() {}, saveDocument() {}, openComparison() {} };
  assert.equal(readCaps({}, actions).record, false);
  assert.equal(readCaps({ liveData: 1 }, actions).record, false);
  assert.equal(readCaps({ liveData: 1, setValue: 1 }, {}).record, false);
  const caps = readCaps({ liveData: 1, setValue: 1 }, actions);
  assert.equal(caps.record, true);
  assert.equal(caps.selectField, false);
  assert.equal(caps.review, false, 'record mode must not save or compare pages');
  assert.equal(readCaps({ setSelection: 1 }, actions).selectField, true);
});

test('collects roast copy by schema, preserving exact text and read-only array findings', () => {
  const { json } = snapshot({
    sku: 'ATELIER-01',
    image: 'https://example.com/coffee.jpg',
    imageAlt: 'A coffee bag',
    roastLevel: 'light',
    tastingNotes: ['Chocolate', 'Caramel'],
    price: 24,
    featured: true,
    unknown: 'Not declared in the schema',
  });
  const fields = collectRecordFields(json, SCHEMA);
  assert.deepEqual(fields.map((field) => [field.index, field.pointer, field.title, field.writable]), [
    [0, '/data/name', 'Name', true],
    [1, '/data/description', 'Description', true],
    [2, '/data/imageAlt', 'Image alt text', true],
    [3, '/data/tastingNotes/0', 'Note', false],
    [4, '/data/tastingNotes/1', 'Note', false],
  ]);
  assert.equal(fields[1].text, 'Amazing coffee!');
  assert.deepEqual(collectRecordFields(null, SCHEMA), []);
});

test('handles nested objects, escaped pointers, inherited read-only and typed exclusions', () => {
  const schema = { properties: { data: { properties: {
    'hero/~title': { type: 'string', title: 'Hero' },
    nested: { type: 'object', properties: { body: { type: 'string' } } },
    locked: { type: 'object', readOnly: true, properties: { body: { type: 'string' } } },
    url: { type: 'string', format: 'uri' },
    id: { type: 'string' },
    identity: { type: 'string', format: 'uuid' },
    body: { type: 'string', pattern: '^.{1,100}$' },
    constant: { type: 'string', const: 'fixed' },
    date: { type: 'string', format: 'date' },
    empty: { type: 'string' },
    asset: { type: 'object', 'x-type': 'asset' },
  } } } };
  const fields = collectRecordFields({ data: {
    'hero/~title': 'Hello\n world',
    nested: { body: 'Body' },
    locked: { body: 'Locked' },
    url: 'https://example.com',
    id: '123',
    identity: '123',
    body: 'Copy with a length pattern',
    constant: 'fixed',
    date: '2026-12-18',
    empty: '  ',
    asset: { src: 'https://example.com/image.jpg', alt: 'Not plain copy' },
  } }, schema);
  assert.deepEqual(fields.map((field) => [field.pointer, field.text]), [
    ['/data/hero~1~0title', 'Hello\n world'], ['/data/nested/body', 'Body'],
    ['/data/body', 'Copy with a length pattern'],
  ]);
});

test('resolves local and relative site refs without reading the metadata reference', async () => {
  const urls = [];
  const schema = {
    $defs: { text: { type: 'string', title: 'Reusable text' } },
    properties: {
      metadata: SCHEMA.properties.metadata,
      data: { type: 'object',
        properties: {
          title: { $ref: '#/$defs/text' },
          body: { $ref: 'shared.json#/$defs/body', title: 'Body override' },
        } },
    },
  };
  const loaded = await loadRecordSchema({
    page: PAGE,
    name: 'roast',
    daFetch: async (url) => {
      urls.push(url);
      return { ok: true,
        json: async () => (url.endsWith('shared.json')
          ? { $defs: { body: { type: 'string', maxLength: 400 } } } : schema) };
    },
    fetchImpl: () => { throw new Error('Metadata must not be fetched'); },
  });
  assert.deepEqual(urls, [`${BASE}roast.json`, `${BASE}shared.json`]);
  assert.equal(loaded.properties.data.properties.title.type, 'string');
  assert.deepEqual(loaded.properties.data.properties.body, { type: 'string', maxLength: 400, title: 'Body override' });
});

test('Helix 5 sites: falls back to the .html schema only when .json is missing', async () => {
  const legacy = JSON.stringify(SCHEMA.properties.data).replace('"Description"', '"Description &amp; story"');
  const html = `<body><main><div><pre><code>${legacy.replaceAll('"', '&quot;')}</code></pre></div></main></body>`;
  const urls = [];
  const daFetch = async (url) => {
    urls.push(url);
    return url.endsWith('.json') ? { ok: false, status: 404 } : { ok: true, text: async () => html };
  };
  const loaded = await loadRecordSchema({ page: PAGE, name: 'roast', daFetch });
  assert.deepEqual(urls, [`${BASE}roast.json`, `${BASE}roast.html`]);
  const fields = collectRecordFields(snapshot({ description: 'Smooth.', name: 'Decaf' }).json, loaded);
  assert.deepEqual(fields.map((field) => [field.pointer, field.title]),
    [['/data/name', 'Name'], ['/data/description', 'Description & story']]);
  await assert.rejects(loadRecordSchema({
    page: PAGE, name: 'roast', daFetch: async () => ({ ok: false, status: 403 }),
  }), /403/);
});

test('public Adobe data refs never receive the author token or daFetch', async () => {
  const publicUrl = 'https://headless.adobe.net/schemas/shared/copy/versions/1.0.0';
  const calls = [];
  const loaded = await loadRecordSchema({
    page: PAGE,
    name: 'roast',
    daFetch: async (url) => {
      assert.equal(url, `${BASE}roast.json`);
      return { ok: true, json: async () => ({ properties: { data: { $ref: publicUrl } } }) };
    },
    fetchImpl: async (...args) => {
      calls.push(args);
      return { ok: true, json: async () => ({ type: 'object', properties: { title: { type: 'string' } } }) };
    },
  });
  assert.equal(loaded.properties.data.properties.title.type, 'string');
  assert.deepEqual(calls, [[publicUrl, { credentials: 'omit' }]]);
});

test('invalid schema names, unresolved/circular refs and external origins fail without guessing', async () => {
  const load = (schema, name = 'roast') => loadRecordSchema({
    page: PAGE, name, daFetch: async () => ({ ok: true, json: async () => schema }),
  });
  await assert.rejects(load({}, '../secret'), /valid schema name/);
  await assert.rejects(load({ properties: { data: { $ref: '#/$defs/missing' } } }), /could not be resolved/);
  await assert.rejects(load({ properties: { data: { $ref: 'https://untrusted.example/schema' } } }), /unsupported location/);
  await assert.rejects(load({
    $defs: { loop: { $ref: '#/$defs/loop' } }, properties: { data: { $ref: '#/$defs/loop' } },
  }), /circular reference/);
});

test('conflict preserves both versions and explicit replacement remains compare-and-set guarded', async () => {
  const calls = [];
  const { result } = await session({ actions: {
    setValue: async (...args) => {
      calls.push(args);
      return calls.length === 1 ? { ok: false, error: 'conflict', value: 'Author copy' } : { ok: true };
    },
  } });
  const checked = await result.check(writer(), {});
  const item = checked.issues[0];
  const outcomes = await result.apply([item]);
  assert.equal(outcomes[0].ok, false);
  assert.equal(item.conflict.current, 'Author copy');
  assert.equal(item.conflict.change.after, 'Smooth coffee!');
  assert.equal(item.state, 'open');
  await result.resolveConflict(item, true);
  assert.deepEqual(calls, [
    ['/data/description', 'Smooth coffee!', { expected: 'Amazing coffee!', path: '/roasts/atelier-decaf' }],
    ['/data/description', 'Smooth coffee!', { expected: 'Author copy', path: '/roasts/atelier-decaf' }],
  ]);
  assert.equal(item.state, 'applied');
});

test('keeping author version makes no further write and repeated conflict never overwrites', async () => {
  let writes = 0;
  const { result } = await session({ actions: {
    setValue: async () => {
      writes += 1;
      return { ok: false, error: 'conflict', value: `Author ${writes}` };
    },
  } });
  const checked = await result.check(writer(), {});
  const item = checked.issues[0];
  await result.apply([item]);
  await result.resolveConflict(item, true);
  assert.equal(item.conflict.current, 'Author 2');
  await result.resolveConflict(item, false);
  assert.equal(writes, 2);
  assert.equal(item.state, 'dismissed');
});

test('Apply all combines each field into one write, skips arrays and reports failures', async () => {
  const calls = [];
  const { result } = await session({ actions: {
    setValue: async (...args) => {
      calls.push(args);
      return args[0] === '/data/name' ? { ok: false, error: 'readonly' } : { ok: true };
    },
  } });
  await result.receive(snapshot({ tastingNotes: ['Amazing'] }));
  const checked = await result.check(writer([
    issue(1), issue(1, 'coffee!', 'coffee.'), issue(0, 'Atelier', 'Quiet'), issue(2),
  ]), {});
  const outcomes = await result.apply(checked.issues);
  assert.deepEqual(calls.map(([pointer, value]) => [pointer, value]), [
    ['/data/description', 'Smooth coffee.'], ['/data/name', 'Quiet decaf'],
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.ok).length, 1);
  assert.equal(outcomes[1].error, 'readonly');
  assert.match(checked.issues[2].error, /read-only/);
  assert.equal(checked.issues[3].state, 'open');
});

test('timeout is not retried, locks the uncertain finding and stops Apply all', async () => {
  let writes = 0;
  const { result } = await session({ actions: {
    setValue: async () => { writes += 1; return { ok: false, error: 'timeout' }; },
  } });
  const checked = await result.check(writer([issue(1), issue(0, 'Atelier', 'Quiet')]), {});
  const outcomes = await result.apply(checked.issues);
  assert.equal(writes, 1);
  assert.equal(outcomes.length, 1);
  assert.equal(checked.issues[0].state, 'uncertain');
  await result.apply([checked.issues[0]]);
  assert.equal(writes, 1);
});

test('self snapshots stay current without marking stale; selection-only events also do not', async () => {
  const { result } = await session();
  const checked = await result.check(writer(), {});
  await result.receive({ ...snapshot(), selection: { pointer: '/data/name' } });
  assert.equal(checked.stale, false);
  await result.receive(snapshot({ description: 'Smooth coffee!' }, 'self'));
  assert.equal(result.state.snapshot.json.data.description, 'Smooth coffee!');
  assert.equal(checked.stale, false);
  await result.receive({ ...snapshot({ description: 'Smooth coffee!' }), selection: { pointer: '/data/name' } });
  assert.equal(checked.stale, false);
  await result.receive(snapshot({ description: 'Author edit' }));
  assert.equal(checked.stale, true);
  const again = await result.check(writer([]), {});
  assert.equal(again.blocks[1].text, 'Author edit');
  assert.equal(again.stale, false);
});

test('live changes during a check mark results stale and unloaded records cannot be checked', async () => {
  const { result } = await session();
  const checked = await result.check({ check: async () => {
    await result.receive(snapshot({ description: 'Author edit' }));
    return { ok: true, issues: [issue()], dropped: 0 };
  } }, {});
  assert.equal(checked.stale, true);
  assert.equal(checked.blocks[1].text, 'Amazing coffee!');
  await result.receive({ path: '/roasts/atelier-decaf', json: null, selection: null });
  await assert.rejects(result.check(writer(), {}), /still loading/);
});

test('subscription synchronously returns cleanup and late schema reads cannot restore unloaded data', async () => {
  let complete;
  let unsubscribed = false;
  let callback;
  const result = createRecordSession({
    page: PAGE,
    actions: { subscribeLiveData: (cb) => { callback = cb; return () => { unsubscribed = true; }; } },
    loadSchema: () => new Promise((resolve) => { complete = resolve; }),
  });
  const stop = result.start();
  const loading = callback(snapshot());
  await result.receive({ path: '', json: null });
  complete(SCHEMA);
  await loading;
  assert.equal(result.state.schema, null);
  assert.equal(result.state.loading, false);
  stop();
  assert.equal(unsubscribed, true);
});

test('overlapping accepted suggestions fail without a partial field write', async () => {
  const { result, calls } = await session();
  const checked = await result.check(writer([issue(1), issue(1, 'Amazing coffee', 'Quiet coffee')]), {});
  const outcomes = await result.apply(checked.issues);
  assert.equal(calls.length, 0);
  assert.equal(outcomes[0].ok, false);
  assert.match(checked.issues[0].error, /overlaps/);
});

test('successive suggestions compare against the last confirmed panel write', async () => {
  const { result, calls } = await session();
  const checked = await result.check(writer([issue(1), issue(1, 'coffee!', 'coffee.')]), {});
  await result.apply([checked.issues[0]]);
  await result.apply([checked.issues[1]]);
  assert.deepEqual(calls, [
    ['/data/description', 'Smooth coffee!', { expected: 'Amazing coffee!', path: '/roasts/atelier-decaf' }],
    ['/data/description', 'Smooth coffee.', { expected: 'Smooth coffee!', path: '/roasts/atelier-decaf' }],
  ]);
});

test('navigation retains the checked path guard and cannot write into the new record', async () => {
  const calls = [];
  const { result } = await session({ actions: {
    setValue: async (...args) => { calls.push(args); return { ok: false, error: 'not-open' }; },
  } });
  const checked = await result.check(writer(), {});
  await result.receive({ ...snapshot(), path: '/roasts/another-record' });
  const outcomes = await result.apply(checked.issues);
  assert.equal(checked.stale, true);
  assert.equal(calls[0][2].path, '/roasts/atelier-decaf');
  assert.equal(outcomes[0].error, 'not-open');
  assert.equal(checked.issues[0].state, 'open');
});

test('Check retries a failed schema read without requiring another live update', async () => {
  let reads = 0;
  const { result } = await session({ loadSchema: async () => {
    reads += 1;
    if (reads === 1) throw new Error('Schema unavailable');
    return SCHEMA;
  } });
  assert.equal(result.state.error, 'Schema unavailable');
  const checked = await result.check(writer(), {});
  assert.equal(reads, 2);
  assert.equal(checked.blocks[1].pointer, '/data/description');
});
