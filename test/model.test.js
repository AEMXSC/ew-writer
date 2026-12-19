import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHECK_FORMAT, DEFAULT_VOICE_PATH, GENERIC_VOICE, PRESETS, VOICE_CHAR_LIMIT,
  applyQuote, applyTextChanges, blockHtml, buildCheckRequest, buildRewriteRequest, escapeHtml, extractBlocks,
  formatHistoryNote, normalizeVoicePath, parseCheckResult, parseRewriteResult, replacePrompt, safeUrl,
  summarizeIssues, voiceGuideText, voiceGuideUrl, wordDiff,
} from '../tools/writer/model.js';
import { createDemoWorkspace, createDemoWriter } from '../tools/writer/demo-adapter.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT_DIR = path.join(ROOT_DIR, 'tools', 'writer');

const PAGE = [
  '<main><div>',
  '<div class="cards" data-block-index="1" data-cursor-remote="x"><div><div>',
  '<h3>Sunrise yoga</h3>',
  '<p>Join our <strong>world-class</strong> instructors!</p>',
  '<p>Mats and fresh <a href="/drinks" title="Drinks">coconut water</a> are included.</p>',
  '<p><strong><a href="/book">Reserve a mat</a></strong></p>',
  '<ul><li>Towels</li><li>Water &amp; fruit</li></ul>',
  '</div></div></div>',
  '<p data-block-index="0">Hello&nbsp;there<br>next line</p>',
  '</div><div class="metadata"><div><div>Title</div><div>Secret</div></div></div></main>',
].join('');

describe('HTML to text blocks and back', () => {
  it('lists headings, paragraphs, list items and button labels in order, with positions', () => {
    const { blocks, segments } = extractBlocks(PAGE);
    assert.deepEqual(blocks.map((b) => [b.kind, b.text, b.segment]), [
      ['heading', 'Sunrise yoga', 1],
      ['paragraph', 'Join our world-class instructors!', 1],
      ['paragraph', 'Mats and fresh coconut water are included.', 1],
      ['button', 'Reserve a mat', 1],
      ['list item', 'Towels', 1],
      ['list item', 'Water & fruit', 1],
      ['paragraph', 'Hello there next line', 0],
    ]);
    assert.deepEqual(blocks.map((b) => b.position), [0, 1, 2, 3, 4, 5, 6]);
    assert.deepEqual(segments.map((s) => s.name), ['p', 'cards']);
    assert.ok(!blocks.some((b) => b.text.includes('Secret')), 'metadata is not copy');
  });

  it('scopes to the Workspace block the cursor is in, keeping page positions', () => {
    const { blocks } = extractBlocks(PAGE, { blockIndex: 0 });
    assert.deepEqual(blocks.map((b) => [b.index, b.position, b.text]), [[0, 6, 'Hello there next line']]);
    assert.equal(extractBlocks(PAGE, { blockIndex: 7 }).blocks.length, 0);
  });

  it('round-trips unchanged and changes text nodes only, keeping tags, links and attributes', () => {
    assert.equal(applyTextChanges(PAGE, []), PAGE);
    const out = applyTextChanges(PAGE, [{
      position: 2,
      before: 'Mats and fresh coconut water are included.',
      after: 'Mats, towels and fresh coconut water are waiting for you & yours.',
    }]);
    assert.ok(out.includes('<p>Mats, towels and fresh <a href="/drinks" title="Drinks">coconut water</a> are waiting for you &amp; yours.</p>'));
    assert.equal(out.replace(/>[^<]*</g, '><'), PAGE.replace(/>[^<]*</g, '><'), 'markup is identical');
  });

  it('keeps a replaced word inside its link', () => {
    const out = applyTextChanges(PAGE, [{ position: 2, after: 'Mats and fresh lime water are included.' }]);
    assert.ok(out.includes('<a href="/drinks" title="Drinks">lime water</a>'));
  });

  it('builds the block for replace without Workspace instrumentation, and refuses changed text', () => {
    const html = blockHtml(PAGE, 1, [{ position: 1, before: 'Join our world-class instructors!', after: 'Join our instructors.' }]);
    assert.ok(html.startsWith('<div class="cards"><div><div><h3>Sunrise yoga</h3>'));
    assert.ok(!/data-(block-index|cursor-remote)/.test(html));
    assert.ok(html.includes('<a href="/book">Reserve a mat</a>'));
    assert.throws(() => blockHtml(PAGE, 1, [{ position: 1, before: 'Something else', after: 'x' }]), { code: 'changed' });
    assert.throws(() => blockHtml(PAGE, 0, [{ position: 1, before: 'Join our world-class instructors!', after: 'x' }]), { code: 'changed' });
  });
});

describe('voice guide', () => {
  it('reads the page main as text and caps it at 4,000 characters', () => {
    const html = '<body><header><p>Nav</p></header><main><div><h1>Voice</h1><p>Warm, never salesy.</p></div></main></body>';
    assert.equal(voiceGuideText(html), 'Voice\nWarm, never salesy.');
    const long = `<main>${'<p>Speak to the guest as you, warmly and plainly.</p>'.repeat(200)}</main>`;
    const text = voiceGuideText(long);
    assert.ok(text.length <= VOICE_CHAR_LIMIT);
    assert.ok(text.endsWith('\u2026'));
  });

  it('normalizes the path and builds the DA source URL', () => {
    assert.equal(normalizeVoicePath('brand/voice-guide.html'), DEFAULT_VOICE_PATH);
    assert.equal(normalizeVoicePath('/brand/tone/'), '/brand/tone');
    assert.equal(normalizeVoicePath('../x'), '');
    assert.equal(normalizeVoicePath('/'), '');
    assert.equal(voiceGuideUrl({ org: 'o', site: 's' }, '/brand/voice-guide'), 'https://admin.da.live/source/o/s/brand/voice-guide.html');
  });
});

const BLOCKS = extractBlocks(PAGE).blocks;

describe('prompt builders', () => {
  it('check sends the voice guide, the blocks as JSON and a JSON schema response format', () => {
    const req = buildCheckRequest({ voice: { text: 'No exclamation marks.' }, blocks: BLOCKS.slice(0, 2) });
    assert.equal(req.messages[0].role, 'system');
    assert.match(req.messages[0].content, /No exclamation marks\./);
    assert.match(req.messages[0].content, /"quote" must be copied exactly/);
    const sent = JSON.parse(req.messages[1].content.split('\n').slice(1).join('\n'));
    assert.deepEqual(sent, [
      { blockIndex: 0, type: 'heading', text: 'Sunrise yoga' },
      { blockIndex: 1, type: 'paragraph', text: 'Join our world-class instructors!' },
    ]);
    assert.equal(req.response_format, CHECK_FORMAT);
    assert.deepEqual(req.response_format.json_schema.schema.properties.issues.items.properties.severity.enum, ['high', 'medium', 'low']);
  });

  it('labels the generic voice when there is no guide', () => {
    const req = buildCheckRequest({ voice: { text: GENERIC_VOICE, generic: true }, blocks: BLOCKS });
    assert.match(req.messages[0].content, /No brand voice guide is available/);
  });

  it('each rewrite preset has its own task, and the free-text instruction is added', () => {
    const tasks = PRESETS.map((p) => buildRewriteRequest({ voice: { text: 'Warm.' }, blocks: BLOCKS, preset: p.value }).messages[0].content);
    assert.equal(new Set(tasks).size, PRESETS.length);
    assert.match(tasks[3], /60 words or fewer/);
    assert.match(tasks[4], /155 characters or fewer/);
    const meta = buildRewriteRequest({ voice: { text: 'Warm.' }, blocks: BLOCKS, preset: 'meta' });
    assert.deepEqual(meta.response_format.json_schema.schema.required, ['text']);
    const custom = buildRewriteRequest({
      voice: { text: 'Warm.' }, blocks: BLOCKS, preset: 'shorter', instruction: '  mention free parking ',
    });
    assert.match(custom.messages[0].content, /instruction from the author: mention free parking/);
    assert.ok(!buildRewriteRequest({ voice: { text: 'Warm.' }, blocks: BLOCKS, preset: 'shorter' }).messages[0].content.includes('instruction from the author'));
  });
});

describe('response validation', () => {
  const issue = (over) => ({
    blockIndex: 1, quote: 'world-class', issue: 'Superlative.', severity: 'medium', suggestion: 'skilled', ...over,
  });

  it('rejects answers that are not the expected JSON', () => {
    assert.deepEqual(parseCheckResult('Sure! Here are the issues:', BLOCKS), { ok: false, issues: [], dropped: 0 });
    assert.equal(parseCheckResult('{"issues": "none"}', BLOCKS).ok, false);
    assert.equal(parseRewriteResult('not json', BLOCKS, 'voice').ok, false);
  });

  it('drops unknown blockIndex, quotes not found in the block and unknown severities', () => {
    const content = JSON.stringify({
      issues: [
        issue(),
        issue({ blockIndex: 99 }),
        issue({ blockIndex: '1' }),
        issue({ quote: 'not on the page' }),
        issue({ blockIndex: 0 }),
        issue({ severity: 'critical' }),
        issue({ quote: 'instructors!', severity: 'HIGH' }),
      ],
    });
    const result = parseCheckResult(content, BLOCKS);
    assert.equal(result.ok, true);
    assert.deepEqual(result.issues.map((i) => [i.quote, i.severity]), [['world-class', 'medium'], ['instructors!', 'high']]);
    assert.equal(result.dropped, 5);
    assert.equal(parseCheckResult(`\`\`\`json\n${JSON.stringify([issue()])}\n\`\`\``, BLOCKS).issues.length, 1);
  });

  it('rewrites keep known, changed blocks; meta is capped at 155 characters; mobile warns over 60 words', () => {
    const content = JSON.stringify({
      blocks: [
        { blockIndex: 1, text: 'Join our instructors.' },
        { blockIndex: 0, text: 'Sunrise yoga' },
        { blockIndex: 42, text: 'x' },
        { blockIndex: 2, text: '' },
      ],
    });
    assert.deepEqual(parseRewriteResult(content, BLOCKS, 'voice').changes, [
      { blockIndex: 1, before: 'Join our world-class instructors!', after: 'Join our instructors.' },
    ]);
    const meta = parseRewriteResult(JSON.stringify({ text: 'word '.repeat(60) }), BLOCKS, 'meta');
    assert.ok(meta.text.length <= 155);
    assert.match(meta.warning, /155/);
    const long = parseRewriteResult(JSON.stringify({ blocks: [{ blockIndex: 1, text: 'many '.repeat(70) }] }), BLOCKS, 'mobile');
    assert.match(long.warning, /over the 60-word limit/);
  });
});

describe('diff, summary, applying and history', () => {
  it('wordDiff marks deletions and insertions at word level', () => {
    assert.deepEqual(wordDiff('Join our world-class instructors!', 'Join our skilled instructors.'), [
      { type: 'same', text: 'Join our ' },
      { type: 'del', text: 'world-class instructors!' },
      { type: 'ins', text: 'skilled instructors.' },
    ]);
    assert.deepEqual(wordDiff('Book now before spots run out.', 'Spaces are limited.'), [
      { type: 'del', text: 'Book now before spots run out.' },
      { type: 'ins', text: 'Spaces are limited.' },
    ]);
    assert.deepEqual(wordDiff('a b c', 'a c'), [
      { type: 'same', text: 'a ' },
      { type: 'del', text: 'b ' },
      { type: 'same', text: 'c' },
    ]);
    assert.deepEqual(wordDiff('same  text', 'same text'), [{ type: 'same', text: 'same text' }]);
  });

  it('summarizes issues by severity', () => {
    assert.equal(summarizeIssues([{ severity: 'medium' }, { severity: 'high' }, { severity: 'medium' }]), '3 issues: 1 high, 2 medium');
    assert.equal(summarizeIssues([{ severity: 'low' }]), '1 issue: 1 low');
    assert.equal(summarizeIssues([]), 'No issues found');
  });

  it('applies a suggestion to the quote and builds the assistant fallback prompt', () => {
    assert.equal(applyQuote('Join us now!', 'now!', 'soon.'), 'Join us soon.');
    assert.equal(applyQuote('Join us now!', 'later', 'x'), null);
    assert.equal(replacePrompt([{ before: 'now!', after: 'soon.' }]), 'Replace "now!" with "soon."');
  });

  it('formats the history as a plain-text note', () => {
    const at = new Date(2026, 11, 16, 9, 5).getTime();
    const note = formatHistoryNote([{
      at, path: '/stays', source: 'Check', model: 'palmyra-x6', method: 'replace', before: 'Book now!', after: 'Book soon.',
    }]);
    assert.equal(note, [
      'Copy changes made with WRITER (1)',
      '',
      '1. 09:05 \u00b7 /stays \u00b7 Check \u00b7 palmyra-x6 \u00b7 replaced in the editor',
      '   Before: Book now!',
      '   After: Book soon.',
    ].join('\n'));
    assert.match(formatHistoryNote([]), /No changes/);
  });

  it('safeUrl allows only http(s) and escapeHtml escapes markup', () => {
    assert.equal(safeUrl('https://dev.writer.com/x'), 'https://dev.writer.com/x');
    assert.equal(safeUrl(['javascript', ':alert(1)'].join('')), '');
    assert.equal(escapeHtml("a'b<c>"), 'a&#39;b&lt;c&gt;');
  });
});

describe('demo mode', () => {
  it('canned check finds 3 issues on the sample card, including "!" and "world-class"', async () => {
    const ws = createDemoWorkspace({ notify: () => {} });
    const html = await new Promise((resolve) => { ws.actions.subscribeLiveDocument((doc) => resolve(doc.html)); });
    const { blocks } = extractBlocks(html, { blockIndex: 1 });
    const result = await createDemoWriter().check({ blocks });
    assert.equal(summarizeIssues(result.issues), '3 issues: 1 high, 2 medium');
    assert.ok(result.issues.some((i) => i.quote.includes('!')));
    assert.ok(result.issues.some((i) => i.quote.includes('world-class')));
    const meta = await createDemoWriter().rewrite({ blocks, preset: 'meta' });
    assert.ok(meta.text.length <= 155);
  });
});

describe('CSP and icon integrity', () => {
  const html = fs.readFileSync(path.join(EXT_DIR, 'writer.html'), 'utf8');
  const csp = html.match(/http-equiv="Content-Security-Policy"[\s\S]*?content="([^"]+)"/)?.[1] ?? '';

  it('writer.html CSP sha256 matches inline importmap hash', () => {
    const scriptMatch = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, 'Expected inline importmap script');
    const digest = crypto.createHash('sha256').update(scriptMatch[1], 'utf8').digest('base64');
    assert.ok(csp, 'Expected Content-Security-Policy meta tag');
    assert.ok(csp.includes(`'sha256-${digest}'`), `CSP does not contain expected importmap hash 'sha256-${digest}'`);
  });

  it('connect-src permits only WRITER and public Adobe schemas beyond the starter hosts', () => {
    const connect = csp.match(/connect-src ([^;]+)/)[1].trim().split(/\s+/);
    assert.deepEqual(connect, ["'self'", 'https://da.live', 'https://admin.da.live', 'https://admin.hlx.page',
      'https://*.aem.page', 'https://*.aem.live', 'https://headless.adobe.net', 'https://api.writer.com']);
  });

  it('all panel and nx2-required S2 icons exist with id="icon"', () => {
    const referenced = new Set(['chevronleft-10', 'search-20', 'close-20', 'more-20']);
    const sources = fs.readdirSync(EXT_DIR).filter((f) => f.endsWith('.js'))
      .map((f) => fs.readFileSync(path.join(EXT_DIR, f), 'utf8')).join('\n');
    for (const match of sources.matchAll(/icon\(['"]([a-z0-9-]+)['"](?:,\s*(\d+))?\)/g)) {
      referenced.add(`${match[1]}-${match[2] ?? 20}`);
    }
    for (const match of sources.matchAll(/icon:\s*['"]([a-z0-9-]+)['"]/g)) referenced.add(`${match[1]}-20`);
    for (const match of sources.matchAll(/iconButton\(['"]([a-z0-9-]+)['"]/g)) referenced.add(`${match[1]}-20`);

    const iconsDir = path.join(EXT_DIR, 'img', 'icons');
    for (const iconKey of referenced) {
      const filePath = path.join(iconsDir, `s2-icon-${iconKey}-n.svg`);
      assert.ok(fs.existsSync(filePath), `Missing icon SVG: ${filePath}`);
      assert.ok(fs.readFileSync(filePath, 'utf8').includes('id="icon"'), `Icon SVG missing id="icon": ${filePath}`);
    }
    const bundled = fs.readdirSync(iconsDir).map((f) => f.replace(/^s2-icon-|-n\.svg$/g, ''));
    assert.deepEqual(bundled.filter((name) => !referenced.has(name)), [], 'bundle only the icons the panel uses');
  });

  it('never calls the Applications API or the legacy enterprise endpoints', () => {
    const sources = fs.readdirSync(EXT_DIR).filter((f) => /\.(js|html)$/.test(f))
      .map((f) => fs.readFileSync(path.join(EXT_DIR, f), 'utf8')).join('\n');
    assert.ok(!sources.includes('enterprise-api.writer.com'));
    assert.ok(!sources.includes('/v1/applications'));
  });
});
