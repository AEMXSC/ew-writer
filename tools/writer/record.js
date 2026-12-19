import { limitBlocks } from './model.js';

const segment = (value) => String(value).replaceAll('~', '~0').replaceAll('/', '~1');
const decode = (value) => value.replaceAll('~1', '/').replaceAll('~0', '~');

function atPointer(root, pointer) {
  if (!pointer) return root;
  return pointer.slice(1).split('/').reduce((value, key) => (
    value && Object.hasOwn(value, decode(key)) ? value[decode(key)] : undefined
  ), root);
}

function copyString(schema) {
  const pattern = schema.pattern || '';
  const identifier = /^\^\[[a-z0-9\\_-]+\](?:[+*]|\{)/i.test(pattern);
  return schema.type === 'string' && !schema.enum && schema.const === undefined
    && !schema.readOnly && !schema.readonly
    && !identifier && !/(?:https?|ftp):/.test(pattern)
    && !['uri', 'uri-reference', 'url', 'uuid', 'id', 'email', 'date', 'date-time', 'time'].includes(schema.format)
    && !['id', 'asset', 'reference'].includes(schema['x-type']);
}

/** Only schema-declared copy is sent; array descendants are findings, never write targets. */
export function collectRecordFields(json, schema) {
  const fields = [];
  function walk(value, definition, pointer, title, inArray = false, readonly = false) {
    if (!definition || value === null || value === undefined) return;
    if (definition['x-type'] === 'asset' || definition.type === 'asset') return;
    const locked = readonly || definition.readOnly || definition.readonly;
    if (copyString(definition) && !locked && typeof value === 'string' && value.trim()
      && !/^(?:https?|ftp):\/\/\S+$/i.test(value.trim())) {
      fields.push({
        index: fields.length,
        kind: 'text',
        pointer,
        title: definition.title || title,
        text: value,
        writable: !inArray,
      });
    } else if (definition.type === 'array' && Array.isArray(value)) {
      value.forEach((item, index) => walk(item, definition.items, `${pointer}/${index}`,
        `${definition.title || title} ${index + 1}`, true, locked));
    } else if (definition.properties && typeof value === 'object' && !Array.isArray(value)) {
      Object.entries(definition.properties).forEach(([key, child]) => {
        if (/^(id|sku)$/i.test(key) || /(?:Id|_id)$/.test(key)) return;
        walk(value[key], child, `${pointer}/${segment(key)}`, child.title || key, inArray, locked);
      });
    }
  }
  walk(json?.data, schema?.properties?.data, '/data', 'Record');
  return fields;
}

const sourceBase = ({ org, site }) => {
  if (!org || !site || !/^[a-z0-9_-]+$/i.test(org) || !/^[a-z0-9_-]+$/i.test(site)) {
    throw new Error('Open a record in Experience Workspace to read its schema.');
  }
  return `https://admin.da.live/source/${org}/${site}/.da/forms/schemas/`;
};

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
};

/** Helix 5 sites keep a schema as an HTML document with the JSON in its first <code>. */
export function schemaFromHtml(html) {
  const code = /<code[^>]*>([\s\S]*?)<\/code>/i.exec(String(html))?.[1];
  if (code === undefined) throw new Error('The record schema is invalid.');
  const text = code.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] !== '#') return ENTITIES[entity.toLowerCase()] ?? match;
    return String.fromCodePoint(entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
  });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The record schema is invalid.');
  }
}

/**
 * Resolve document/data refs and their descendants, not metadata. Local JSON pointers and
 * relative site schema files use the author's daFetch; shared Adobe schemas are public reads.
 */
export async function loadRecordSchema({ page, name, daFetch, fetchImpl = fetch }) {
  if (typeof name !== 'string' || !/^[a-z0-9_-]+$/i.test(name)) {
    throw new Error('The record has no valid schema name.');
  }
  if (typeof daFetch !== 'function') throw new Error('Workspace cannot read the record schema.');
  const base = sourceBase(page);
  const documents = new Map();
  async function read(url) {
    if (!documents.has(url)) {
      const siteSchema = url.startsWith(base);
      const location = new URL(url);
      const publicSchema = location.origin === 'https://headless.adobe.net' && !location.username && !location.password;
      if (!siteSchema && !publicSchema) throw new Error('The schema references an unsupported location.');
      const response = siteSchema ? await daFetch(url) : await fetchImpl(url, { credentials: 'omit' });
      if (!response.ok) {
        const error = new Error(`Couldn't read the record schema (${response.status}).`);
        error.status = response.status;
        throw error;
      }
      const json = siteSchema && location.pathname.endsWith('.html')
        ? schemaFromHtml(await response.text()) : await response.json();
      if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('The record schema is invalid.');
      documents.set(url, json);
    }
    return documents.get(url);
  }
  async function resolve(node, url, refs = [], documentRoot = false) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
    let resolved = node;
    let documentUrl = url;
    let chain = refs;
    if (node.$ref) {
      const ref = new URL(node.$ref, url);
      const key = ref.href;
      if (refs.includes(key)) throw new Error('The record schema has a circular reference.');
      const pointer = decodeURIComponent(ref.hash.slice(1));
      ref.hash = '';
      documentUrl = ref.href;
      const target = atPointer(await read(documentUrl), pointer);
      if (!target) throw new Error('A record schema reference could not be resolved.');
      chain = [...refs, key];
      resolved = { ...await resolve(target, documentUrl, chain, documentRoot), ...node };
      delete resolved.$ref;
    }
    if (resolved.properties) {
      const entries = await Promise.all(Object.entries(resolved.properties)
        .filter(([key]) => !documentRoot || key !== 'metadata')
        .map(async ([key, child]) => [key, await resolve(child, documentUrl, chain)]));
      resolved = { ...resolved, properties: Object.fromEntries(entries) };
    }
    if (resolved.items) resolved = { ...resolved, items: await resolve(resolved.items, documentUrl, chain) };
    return resolved;
  }
  let url = `${base}${name}.json`;
  let root;
  try {
    root = await read(url);
  } catch (error) {
    if (error.status !== 404) throw error;
    url = `${base}${name}.html`;
    // A Helix 5 schema describes the data fields at its top level, without metadata and data.
    root = { type: 'object', properties: { data: await read(url) } };
  }
  const schema = await resolve(root, url, [], true);
  if (!schema.properties?.data) throw new Error('The schema does not describe a record with data fields.');
  return schema;
}

export const RECORD_ERRORS = {
  'not-open': 'This record is no longer open. Check the current record again.',
  'not-found': 'The field no longer exists. Check again.',
  invalid: 'The editor rejected this value. Check the field constraints.',
  unsupported: 'The editor cannot write this field.',
  readonly: 'This field is read-only.',
  conflict: 'The author changed this field after the check. Choose which version to keep.',
  timeout: 'Workspace did not answer. The edit may have landed; inspect the field and check again. It was not retried.',
};

const fingerprint = (snapshot) => JSON.stringify([snapshot?.path, snapshot?.json?.data ?? null]);

export function createRecordSession({ actions, page, onChange = () => {}, loadSchema = loadRecordSchema }) {
  const state = {
    snapshot: null, schema: null, loading: false, error: '', result: null,
  };
  let generation = 0;
  let schemaName = '';
  let unsubscribe = null;
  let disposed = false;

  async function receive(snapshot) {
    const previous = state.snapshot;
    state.snapshot = snapshot;
    if (state.result && snapshot.source !== 'self'
      && fingerprint(snapshot) !== fingerprint(previous)) state.result.stale = true;
    const name = snapshot.json?.metadata?.schemaName;
    if (!snapshot.json) {
      generation += 1;
      schemaName = '';
      Object.assign(state, { schema: null, loading: false, error: '' });
    } else if (name !== schemaName || (!state.schema && !state.loading)) {
      generation += 1;
      const seq = generation;
      schemaName = name;
      Object.assign(state, { schema: null, loading: true, error: '' });
      onChange();
      try {
        const schema = await loadSchema({ page, name, daFetch: actions.daFetch });
        if (seq === generation && !disposed) Object.assign(state, { schema, loading: false });
      } catch (error) {
        if (seq === generation && !disposed) Object.assign(state, { loading: false, error: error.message });
      }
    }
    if (!disposed) onChange();
  }

  async function check(writer, voice) {
    if (!state.snapshot?.json || state.loading) throw new Error('The record is still loading. Try again in a moment.');
    if (!state.schema) await receive(state.snapshot);
    if (!state.schema) throw new Error(state.error || 'The record schema is not available.');
    const { snapshot } = state;
    const fields = collectRecordFields(snapshot.json, state.schema);
    const scope = limitBlocks(fields);
    if (!scope.blocks.length) throw new Error('This record has no copy fields to check.');
    const answer = await writer.check({ voice, blocks: scope.blocks });
    if (!answer.ok) throw new Error('WRITER\'s answer couldn\'t be read. Try again.');
    if (snapshot.path !== state.snapshot?.path || !state.snapshot?.json) {
      throw new Error('The open record changed. Check again.');
    }
    state.result = {
      ...scope,
      path: snapshot.path,
      fingerprint: fingerprint(snapshot),
      stale: fingerprint(snapshot) !== fingerprint(state.snapshot),
      dropped: answer.dropped,
      issues: answer.issues.map((issue, id) => ({ ...issue, id, state: 'open' })),
    };
    onChange();
    return state.result;
  }

  function plan(issues) {
    const { result } = state;
    const changes = new Map();
    issues.forEach((issue) => {
      const field = result.blocks[issue.blockIndex];
      if (!field?.writable || !issue.suggestion || issue.state !== 'open' || issue.conflict) return;
      const change = changes.get(field.pointer) || {
        pointer: field.pointer, title: field.title, before: field.text, after: field.text, issues: [],
      };
      if (!change.after.includes(issue.quote)) {
        change.error = 'This suggestion overlaps another change. Check again.';
      } else {
        change.after = change.after.replace(issue.quote, () => issue.suggestion);
      }
      change.issues.push(issue);
      changes.set(field.pointer, change);
    });
    return [...changes.values()];
  }

  async function write(change, expected = change.before) {
    let response;
    try {
      response = await actions.setValue(change.pointer, change.after, { expected, path: state.result.path });
    } catch (error) {
      response = { ok: false, error: typeof error === 'string' ? error : error.message };
    }
    if (response?.ok) {
      change.issues.forEach((issue) => {
        Object.assign(issue, { state: 'applied', conflict: null, error: '' });
      });
      state.result.blocks = state.result.blocks.map((field) => (
        field.pointer === change.pointer ? { ...field, text: change.after } : field
      ));
    } else {
      change.issues.forEach((issue) => {
        issue.error = RECORD_ERRORS[response?.error] || 'The field could not be updated.';
        if (response?.error === 'conflict' && Object.hasOwn(response, 'value')) {
          issue.conflict = { current: response.value, change };
        }
        if (response?.error === 'timeout') issue.state = 'uncertain';
      });
    }
    onChange();
    return { ...response, change };
  }

  return {
    state,
    start() {
      unsubscribe = actions.subscribeLiveData(receive);
      return () => { disposed = true; generation += 1; unsubscribe?.(); };
    },
    receive,
    check,
    async apply(issues) {
      const outcomes = [];
      for (const change of plan(issues)) {
        let outcome;
        if (change.error) {
          change.issues.forEach((issue) => { issue.error = change.error; });
          outcome = { ok: false, error: 'overlap', change };
          onChange();
        } else {
          // Field writes are sequential so a timeout stops the batch.
          // eslint-disable-next-line no-await-in-loop
          outcome = await write(change);
        }
        outcomes.push(outcome);
        if (outcome.error === 'timeout') break;
      }
      return outcomes;
    },
    async resolveConflict(issue, keepSuggestion) {
      const { conflict } = issue;
      if (!conflict) return null;
      if (keepSuggestion) return write(conflict.change, conflict.current);
      conflict.change.issues.forEach((item) => {
        Object.assign(item, { state: 'dismissed', conflict: null, error: '' });
      });
      onChange();
      return null;
    },
  };
}
