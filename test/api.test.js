import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENDPOINT, MODEL, WriterError, createWriterClient,
} from '../tools/writer/api.js';
import { extractBlocks } from '../tools/writer/model.js';

// Stubbed fetch only: these tests never call WRITER.
function fakeFetch(replies) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    const next = replies.shift();
    if (next instanceof Error) throw next;
    const [status, body] = next;
    return { ok: status < 400, status, json: async () => body };
  };
  return { fetch, calls };
}

const reply = (content) => [200, {
  id: 'x', object: 'chat.completion', model: MODEL, choices: [{ index: 0, message: { role: 'assistant', content } }], usage: { total_tokens: 12 },
}];

test('model is palmyra-x6 and the endpoint is the v1 chat API', () => {
  assert.equal(MODEL, 'palmyra-x6');
  assert.equal(ENDPOINT, 'https://api.writer.com/v1/chat');
});

test('chat posts to /v1/chat with a bearer key and the documented body', async () => {
  const { fetch, calls } = fakeFetch([reply('Hello')]);
  const client = createWriterClient({ key: ' SECRET ', fetch });
  const out = await client.chat({
    messages: [{ role: 'user', content: 'Hi' }], temperature: 0.2, max_tokens: 50, response_format: { type: 'json_schema', json_schema: { schema: {} } },
  });
  assert.deepEqual(out, { content: 'Hello', usage: { total_tokens: 12 } });
  const [call] = calls;
  assert.equal(call.url, 'https://api.writer.com/v1/chat');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers.Authorization, 'Bearer SECRET');
  assert.equal(call.init.headers['Content-Type'], 'application/json');
  assert.deepEqual(call.body, {
    model: 'palmyra-x6',
    messages: [{ role: 'user', content: 'Hi' }],
    temperature: 0.2,
    max_tokens: 50,
    response_format: { type: 'json_schema', json_schema: { schema: {} } },
  });
  assert.ok(!('stream' in call.body), 'no streaming');
});

test('response_format is left out when not asked for, and ping is one tiny call', async () => {
  const { fetch, calls } = fakeFetch([reply('OK')]);
  assert.equal(await createWriterClient({ key: 'k', fetch }).ping(), true);
  assert.equal(calls.length, 1);
  assert.ok(!('response_format' in calls[0].body));
  assert.equal(calls[0].body.max_tokens, 2);
});

test('401 is an invalid key, 429 is rate limiting, a thrown fetch is a network failure', async () => {
  const unauthorized = fakeFetch([[401, { errors: [{ description: 'Invalid API key' }] }]]);
  await assert.rejects(createWriterClient({ key: 'bad', fetch: unauthorized.fetch }).ping(),
    (e) => e instanceof WriterError && e.code === 'unauthorized' && e.status === 401);
  const rate = fakeFetch([[429, {}]]);
  await assert.rejects(createWriterClient({ key: 'k', fetch: rate.fetch }).ping(), { code: 'rate', status: 429 });
  const offline = fakeFetch([new TypeError('Failed to fetch')]);
  await assert.rejects(createWriterClient({ key: 'k', fetch: offline.fetch }).ping(), { code: 'network' });
  const failed = fakeFetch([[500, { errors: [{ description: 'Model overloaded' }] }]]);
  await assert.rejects(createWriterClient({ key: 'k', fetch: failed.fetch }).ping(), { code: 'failed', message: 'Model overloaded' });
  const empty = fakeFetch([[200, { choices: [{ message: { content: '' } }] }]]);
  await assert.rejects(createWriterClient({ key: 'k', fetch: empty.fetch }).ping(), { code: 'empty' });
});

test('a hung request times out as a network failure', async () => {
  const fetch = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  await assert.rejects(createWriterClient({ key: 'k', fetch, timeout: 10 }).ping(), { code: 'network', message: /too long/ });
});

test('no key means no request', async () => {
  const { fetch, calls } = fakeFetch([]);
  await assert.rejects(createWriterClient({ key: '', fetch }).ping(), { code: 'unauthorized' });
  assert.equal(calls.length, 0);
});

test('check and rewrite send their prompts and validate the answers', async () => {
  const { blocks } = extractBlocks('<h2>Spa offer</h2><p>Our world-class spa awaits!</p>');
  const answer = JSON.stringify({
    issues: [
      { blockIndex: 1, quote: 'world-class', issue: 'Superlative.', severity: 'medium', suggestion: 'quiet' },
      { blockIndex: 1, quote: 'invented', issue: 'x', severity: 'low', suggestion: 'y' },
    ],
  });
  const { fetch, calls } = fakeFetch([reply(answer), reply(JSON.stringify({ blocks: [{ blockIndex: 1, text: 'Our quiet spa awaits.' }] }))]);
  const client = createWriterClient({ key: 'k', fetch });
  const checked = await client.check({ voice: { text: 'No hype.' }, blocks });
  assert.deepEqual(checked.issues.map((i) => i.quote), ['world-class']);
  assert.equal(checked.dropped, 1);
  assert.equal(calls[0].body.response_format.type, 'json_schema');
  const rewritten = await client.rewrite({ voice: { text: 'No hype.' }, blocks, preset: 'shorter' });
  assert.deepEqual(rewritten.changes, [{ blockIndex: 1, before: 'Our world-class spa awaits!', after: 'Our quiet spa awaits.' }]);
  assert.ok(calls.every((c) => c.body.model === 'palmyra-x6'));
});
