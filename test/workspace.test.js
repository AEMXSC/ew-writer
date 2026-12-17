import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractBlocks } from '../tools/writer/model.js';
import {
  CHANGED, applyChanges, loadVoiceGuide, readCaps, readScope, reviewChanges,
} from '../tools/writer/workspace.js';

const HTML = '<main><div><div class="cards" data-block-index="0"><div><div><p>Book now!</p><p>Mats <a href="/m">included</a>.</p></div></div></div>'
  + '<div class="teaser" data-block-index="1"><div><div><p>Dinner by the water!</p></div></div></div></div></main>';

function fakeActions(sendResult = { ok: true }) {
  const calls = [];
  return {
    calls,
    sendHTML: async (html, opts) => { calls.push(['sendHTML', html, opts]); return sendResult; },
    setPrompt: (text, opts) => calls.push(['setPrompt', text, opts]),
    subscribeLiveDocument: () => () => {},
    saveDocument: async () => { calls.push(['saveDocument']); return { ok: true }; },
    openComparison: (opts) => calls.push(['openComparison', opts]),
  };
}

const change = (position, before, after, pair) => {
  const block = extractBlocks(HTML).blocks[position];
  return {
    position, segment: block.segment, before, after, pair,
  };
};

test('replaces the current block with the expected guard when the host supports it', async () => {
  const actions = fakeActions();
  const caps = readCaps({ liveDocument: 1, sendHTMLReplace: 1 }, actions);
  const liveDoc = { html: HTML, blockIndex: 0 };
  const out = await applyChanges({ changes: [change(0, 'Book now!', 'Book soon.')], liveDoc, caps, actions });
  assert.equal(out.ok, true);
  assert.equal(out.method, 'replace');
  const [name, html, opts] = actions.calls[0];
  assert.equal(name, 'sendHTML');
  assert.equal(html, '<div class="cards"><div><div><p>Book soon.</p><p>Mats <a href="/m">included</a>.</p></div></div></div>');
  assert.deepEqual(opts, { replace: true, expected: { html: HTML, blockIndex: 0 } });
});

test('refuses when the block changed since it was read', async () => {
  const actions = fakeActions();
  const caps = readCaps({ liveDocument: 1, sendHTMLReplace: 1 }, actions);
  const edited = { html: HTML.replace('Book now!', 'Book today!'), blockIndex: 0 };
  const out = await applyChanges({ changes: [change(0, 'Book now!', 'Book soon.')], liveDoc: edited, caps, actions });
  assert.deepEqual(out, { ok: false, code: 'changed', message: CHANGED });
  assert.equal(actions.calls.length, 0);
});

test('a timed-out replace is reported once and never retried', async () => {
  const actions = fakeActions({ ok: false, error: 'timeout' });
  const caps = readCaps({ liveDocument: 1, sendHTMLReplace: 1 }, actions);
  const out = await applyChanges({ changes: [change(0, 'Book now!', 'Book soon.')], liveDoc: { html: HTML, blockIndex: 0 }, caps, actions });
  assert.equal(out.ok, false);
  assert.match(out.message, /Check the page before you try again/);
  assert.equal(actions.calls.length, 1);
});

test('falls back to an assistant prompt without replace support or when the cursor is elsewhere', async () => {
  const noReplace = fakeActions();
  const capsNoReplace = readCaps({ liveDocument: 1 }, noReplace);
  const pair = { before: 'now!', after: 'soon.' };
  const out = await applyChanges({
    changes: [change(0, 'Book now!', 'Book soon.', pair)], liveDoc: { html: HTML, blockIndex: 0 }, caps: capsNoReplace, actions: noReplace,
  });
  assert.equal(out.method, 'assistant');
  assert.deepEqual(noReplace.calls, [['setPrompt', 'Replace "now!" with "soon."', { autoSend: false }]]);

  const elsewhere = fakeActions();
  const caps = readCaps({ liveDocument: 1, sendHTMLReplace: 1 }, elsewhere);
  await applyChanges({
    changes: [change(2, 'Dinner by the water!', 'Dinner by the water.')], liveDoc: { html: HTML, blockIndex: 0 }, caps, actions: elsewhere,
  });
  assert.equal(elsewhere.calls[0][0], 'setPrompt');
});

test('reads the block or the page from the live document', async () => {
  const caps = readCaps({ liveDocument: 1 }, fakeActions());
  const block = await readScope({ scope: 'block', caps, liveDoc: { html: HTML, blockIndex: 1 } });
  assert.deepEqual(block.blocks.map((b) => b.text), ['Dinner by the water!']);
  const page = await readScope({ scope: 'page', caps, liveDoc: { html: HTML, blockIndex: null } });
  assert.equal(page.blocks.length, 3);
  await assert.rejects(readScope({ scope: 'block', caps, liveDoc: { html: HTML, blockIndex: null } }), /Click in a block/);
});

test('falls back to the selection, and asks for one when there is none', async () => {
  const caps = readCaps({}, { getSelection: () => {} });
  const ok = await readScope({ scope: 'block', caps, actions: { getSelection: async () => '<p>Selected words!</p>' } });
  assert.deepEqual(ok.blocks.map((b) => b.text), ['Selected words!']);
  await assert.rejects(readScope({ scope: 'block', caps, actions: { getSelection: () => Promise.reject(new Error('No selection found')) } }),
    /Select the text/);
});

test('voice guide: read only, missing pages reported', async () => {
  const urls = [];
  const daFetch = async (url, opts) => {
    urls.push([url, opts]);
    return url.includes('voice-guide')
      ? { ok: true, status: 200, text: async () => '<main><p>Warm.</p></main>' }
      : { ok: false, status: 404, text: async () => '' };
  };
  const page = { org: 'o', site: 's' };
  assert.deepEqual(await loadVoiceGuide({ daFetch, page, path: '/brand/voice-guide' }), { status: 'ok', path: '/brand/voice-guide', text: 'Warm.' });
  assert.deepEqual(await loadVoiceGuide({ daFetch, page, path: '/brand/tone' }), { status: 'missing', path: '/brand/tone' });
  assert.deepEqual(urls.map(([url, opts]) => [url, opts]), [
    ['https://admin.da.live/source/o/s/brand/voice-guide.html', undefined],
    ['https://admin.da.live/source/o/s/brand/tone.html', undefined],
  ], 'GET only');
});

test('Review changes saves first, then opens the comparison against live', async () => {
  const actions = fakeActions();
  await reviewChanges(actions);
  assert.deepEqual(actions.calls, [['saveDocument'], ['openComparison', { candidate: 'document', baseline: 'live' }]]);
});
