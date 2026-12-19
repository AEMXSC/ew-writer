import { summarizeIssues } from './model.js';
import { voiceLine } from './scope-view.js';
import {
  el, icon, spinner, statusLight,
} from './ui.js';

function issueRow(issue, field, ctx) {
  const busy = Boolean(ctx.state.busy);
  const { conflict } = issue;
  return el('li', { className: 'ew-issue' },
    statusLight(issue.severity, `${issue.severity[0].toUpperCase()}${issue.severity.slice(1)}`),
    el('blockquote', { className: 'ew-quote' }, issue.quote),
    el('p', { className: 'ew-issue-text' }, issue.issue),
    el('p', { className: 'ew-suggestion' }, el('span', { className: 'ew-label' }, 'Suggestion'), issue.suggestion),
    issue.error && el('p', { className: 'ew-note is-error', role: 'alert' }, issue.error),
    conflict && el('div', { className: 'ew-stack' },
      el('p', {}, el('span', { className: 'ew-label' }, 'Current field'), String(conflict.current ?? '')),
      el('p', {}, el('span', { className: 'ew-label' }, 'Suggested field'), conflict.change.after),
      el('div', { className: 'ew-actions' },
        el('button', {
          key: `keep-${issue.id}`,
          type: 'button',
          className: 'nx-btn-outline nx-btn-sm',
          disabled: busy,
          onClick: () => ctx.resolveRecordConflict(issue, false),
        }, 'Keep author version'),
        el('button', {
          key: `replace-${issue.id}`,
          type: 'button',
          className: 'nx-btn-primary nx-btn-sm',
          disabled: busy,
          onClick: () => ctx.resolveRecordConflict(issue, true),
        }, 'Use suggested version'))),
    !conflict && issue.state !== 'uncertain' && el('div', { className: 'ew-actions' },
      field.writable && issue.suggestion && el('label', {},
        el('input', {
          key: `accept-${issue.id}`,
          type: 'checkbox',
          className: 'nx-checkbox',
          checked: issue.accepted !== false,
          disabled: busy,
          onChange: (event) => ctx.acceptRecordIssue(issue, event.target.checked),
        }), 'Include in Apply all'),
      el('button', {
        key: `apply-${issue.id}`,
        type: 'button',
        className: 'nx-btn-primary nx-btn-sm',
        disabled: busy || !field.writable || !issue.suggestion,
        onClick: () => ctx.applyRecordIssues([issue]),
      }, 'Apply suggestion'),
      el('button', {
        key: `dismiss-${issue.id}`,
        type: 'button',
        className: 'nx-action-btn-quiet nx-btn-sm',
        disabled: busy,
        onClick: () => ctx.dismissRecordIssue(issue),
      }, 'Dismiss')));
}

export function recordView(ctx) {
  const { record } = ctx;
  const { result } = record;
  const issues = result?.issues.filter((issue) => ['open', 'uncertain'].includes(issue.state)) || [];
  const accepted = issues.filter((issue) => issue.accepted !== false && issue.state === 'open'
    && !issue.conflict && issue.suggestion && result.blocks[issue.blockIndex]?.writable);
  const readonly = result?.blocks.filter((field) => !field.writable) || [];
  return el('div', { className: 'ew-stack' },
    el('p', { className: 'ew-fine' }, 'Record mode. Changes are unsaved edits; save in the editor as usual.'),
    voiceLine(ctx),
    record.loading && el('p', { role: 'status' }, 'Reading record schema\u2026'),
    !record.snapshot?.json && el('p', { role: 'status' }, 'Waiting for an open record.'),
    record.error && el('p', { className: 'ew-note is-error', role: 'alert' }, record.error),
    el('button', {
      key: 'run-check',
      type: 'button',
      className: 'nx-btn-accent ew-run',
      disabled: Boolean(ctx.state.busy) || !ctx.ready || record.loading || !record.snapshot?.json,
      onClick: ctx.runCheck,
    }, ctx.state.busy === 'Checking' ? spinner() : icon('aigenerate'), result ? 'Check again' : 'Check against voice'),
    result?.stale && el('p', { className: 'ew-note is-warn', role: 'status' },
      'The record changed since this check. Check again for current findings. Applying still checks for conflicts.'),
    result && el('p', { className: 'ew-summary' },
      `${summarizeIssues(issues)} \u00b7 ${result.issues.filter((issue) => issue.state === 'applied').length} applied`),
    result?.truncated && el('p', { className: 'ew-fine' }, 'This record is long: only its first fields were checked.'),
    result?.dropped > 0 && el('p', { className: 'ew-fine' }, `${result.dropped} suggestions did not match the checked text and were left out.`),
    accepted.length > 0 && el('button', {
      key: 'apply-all',
      type: 'button',
      className: 'nx-btn-primary nx-btn-sm ew-start',
      disabled: Boolean(ctx.state.busy),
      onClick: () => ctx.applyRecordIssues(accepted),
    }, 'Apply all accepted suggestions'),
    result?.blocks.map((field) => {
      const findings = issues.filter((issue) => result.blocks[issue.blockIndex]?.pointer === field.pointer);
      if (!findings.length) return null;
      return el('section', { className: 'ew-card' },
        el('h3', {}, ctx.caps.selectField ? el('button', {
          key: `jump-${field.index}`,
          type: 'button',
          className: 'nx-action-btn-quiet nx-btn-sm',
          disabled: Boolean(ctx.state.busy),
          onClick: () => ctx.jumpToField(field.pointer),
        }, field.title) : field.title),
        el('p', { className: 'ew-fine ew-record-pointer' }, field.pointer),
        !field.writable && el('p', { className: 'ew-fine' }, 'Array item: read-only finding. Edit it in the form.'),
        el('ul', { className: 'ew-issues' }, findings.map((issue) => issueRow(issue, field, ctx))));
    }),
    readonly.length > 0 && el('section', { className: 'ew-card' },
      el('h3', {}, 'Array text (read-only)'),
      el('p', { className: 'ew-fine' }, 'Array items can be checked but cannot be applied from this panel.'),
      readonly.map((field) => el('p', {}, el('span', { className: 'ew-label' }, field.title), field.text))));
}
