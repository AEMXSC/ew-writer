# WRITER brand voice for Experience Workspace

A side panel for [Adobe Experience Workspace](https://www.aem.live/docs/ew/developing/apps-plugins)
that runs the page, block or structured record an author is editing through [WRITER](https://writer.com)'s Palmyra
models: check the copy against the brand voice, rewrite it, and apply the result as an edit the
author reviews before publishing.

![A resort page open in Experience Workspace with the WRITER brand voice panel: the check found three issues in the sunrise yoga copy, including an exclamation mark and the superlative "world-class"](docs/img/workspace-check.jpg)

Built by Adobe on the Experience Workspace extension SDK, using the WRITER API. It is not a WRITER
product.

## Why use it

Brand voice lives in a PDF or a wiki page that authors read once. Copy drifts: exclamation marks,
superlatives, urgency that the brand team would never sign off. Reviewers catch it late, and the fix
is another round trip.

The panel puts the voice guide next to the copy while the author writes. WRITER suggests; the author
decides. Every change is an edit the author can compare with the live page before publishing, and
the panel never previews or publishes on its own.

## How an author uses it

1. **Connect once.** Open **Settings** from the **⋯** menu and paste a WRITER API key. The panel
   makes one small call to show **Connected**, **Invalid key** or **Unreachable**.
2. **Pick the scope.** **Block** (the default) sends the block the cursor is in; **Page** sends the
   whole page.
3. **Check.** **Check against voice** lists issues with a severity, the quoted text, the problem and
   a suggestion, with a summary such as *3 issues: 1 high, 2 medium*. Each issue has
   **Apply suggestion** and **Dismiss**.
4. **Rewrite.** Pick a preset (*In our voice*, *Shorter*, *More descriptive*, *For a mobile screen*,
   *Meta description*), optionally add an instruction, and compare before and after word by word.
   **Apply**, **Try again** or **Copy**.

   ![The Rewrite tab beside the same copy: deleted phrases struck through in red, new phrases highlighted in green](docs/img/workspace-rewrite.jpg)
5. **Review.** After applying, **Review changes** saves the page and opens Workspace's comparison
   with the live page.
6. **History.** Every change applied this session, with the time, page, preset or check, before and
   after, and model. **Copy as note** puts the list on the clipboard for a review ticket.

## Try it without an account

[Open the demo](https://main--ew-writer--aemxsc.aem.page/tools/writer/writer.html?demo=1): a sample
resort page, a sample voice guide and canned WRITER answers. No WRITER key, no Workspace sign-in,
nothing sent anywhere. **Apply** shows the HTML that would go to the editor.

<img src="docs/img/panel.png" alt="The Check tab in demo mode with three issues" width="380"> <img src="docs/img/history.png" alt="The History tab listing three applied changes" width="380">

## Before you start

- **An Experience Workspace site** (a DA site with Experience Workspace enabled).
- **A WRITER API key** for each author, created in WRITER AI Studio.
- **A voice guide page** on the site (see below). Without one, checks use a generic "clear, warm,
  concise" voice and say so.
- **Phase 0 checks** (below) done once.

## Add it to a site

1. Open the site config: `https://da.live/config#/{org}/{site}/`.
2. In the `library` sheet (add a tab called `library` if there is none), add a row:

   | title | path | icon |
   |---|---|---|
   | WRITER brand voice | `https://main--ew-writer--aemxsc.aem.page/tools/writer/writer.html` | `https://main--ew-writer--aemxsc.aem.page/tools/writer/icon.svg` |

   Leave `ref`, `experience` and `format` empty.
3. Save the config.
4. Create the voice guide page at `/brand/voice-guide`.
5. Open a page in Workspace and choose **WRITER brand voice** in the **Panels** menu under
   Extensions. Each author adds their own key once.

### The voice guide

The brand voice is a normal page on the site, so the brand team edits it like any other content.
Short, concrete rules work best:

> Warm, understated, never salesy. Speak to the guest as "you". No exclamation marks. Prefer specific
> sensory detail over superlatives.

The panel reads `/brand/voice-guide` (change the path in Settings), strips it to text and sends at
most 4,000 characters with each request. It never writes to it. When the page is missing, the panel
says *No voice guide found at {path}* and links to create it.

### Structured records (SC Editor)

Record mode is selected only when the host advertises `liveData === 1` and `setValue === 1`
and the SDK exposes both methods. Other hosts keep the existing page mode. Record mode has
**Check** and **History** tabs; page rewrite presets and **Review changes** do not run in this mode.

Add a separate row to the site's **`sc-library`** sheet (canvas's `library` is unchanged):

| title | path | experience | schemas |
|---|---|---|---|
| WRITER brand voice | `https://main--ew-writer--aemxsc.aem.page/tools/writer/writer.html?nx=sclive` | *(empty)* | *(empty, or e.g. `roast`)* |

The SC extension contract is currently on `sclive`: see
[da-live extensions](https://github.com/adobe/da-live/blob/sclive/blocks/form/docs/extensions.md)
and [da-nx SDK messaging](https://github.com/adobe/da-nx/blob/sclive/docs/sdk-messaging.md).
Until [da-nx #1174](https://github.com/adobe/da-nx/pull/1174) ships to `da.live`, append
**`?nx=sclive` to the panel's `sc-library` path**. This selects the Adobe branch SDK at
`https://sclive--da-nx--adobe.aem.live/nx/utils/sdk.js`, which exposes `subscribeLiveData`,
`setValue` and `setSelection`. Every other `nx` value uses the production `da.live` SDK;
arbitrary branch URLs are not accepted. Opening the `sclive` form alone does not change the
SDK loaded by the panel. The panel captures and replays an early host handshake to the SDK
and waits up to 10 seconds when framed, since restored SC panels may receive `ready` after
almost 4 seconds of form/IMS loading. Unframed/demo startup does not wait for a host.
Remove the panel query after the production SDK ships the actions. No custom messaging shim is used.
For the test site, open
`https://sclive--da-live--adobe.aem.live/form?nx=sclive#/aemxsc/frescopa26-hlx6/roasts/atelier-decaf`.
The panel allows framing by `https://da.live`; hosting must not add an incompatible frame header.

- **Check** uses the latest live, unsaved record, not a saved DA source. The panel reads
  `.da/forms/schemas/<schemaName>.json` with the author's `daFetch`, including the root `data`
  wrapper. Helix 5 sites have no `.json` schema: on a 404 the panel reads
  `<schemaName>.html`, takes the JSON from its `<code>` block, and treats its top-level
  properties as the data fields. Local `$defs`/`definitions` pointers, relative site schema refs and public
  `headless.adobe.net` refs are resolved; metadata is not checked. Unsupported locations,
  missing refs and circular refs produce an error instead of guessing fields.
- Only nonempty schema string copy fields are sent. Enums, constants, identifier and URL patterns,
  URL-only values, ID/SKU property keys, URI/UUID/date/email fields, assets and read-only fields
  are excluded. Array text is checked and listed as read-only findings.
- Issues are grouped by the schema field title. Click a field title to focus it when the host
  also supports `setSelection`. **Apply suggestion** writes one string field with an
  `expected` value and a record path guard. **Apply all accepted suggestions** combines
  accepted, non-overlapping suggestions into one write per field and reports failed fields.
- On conflict, both the current field and proposed field are shown. **Keep author version**
  dismisses the field's proposal; **Use suggested version** still compares against the
  displayed current value, so another edit triggers another conflict, never a silent overwrite.
- **Check again** refreshes findings. External record edits mark results stale; selection-only
  events and the panel's own writes do not. Own writes still update the latest snapshot.
  A timeout stops Apply all and locks the uncertain suggestion until another check; inspect the
  form first, since the edit may have landed.
- Writes are **unsaved edits**. Save in the form as usual. Record mode never saves, previews,
  publishes or falls back to canvas/assistant mutations.

Live acceptance is pending authenticated verification: check `/roasts/atelier-decaf`, apply
`description`, confirm the unsaved form value, save it in the editor and confirm persistence.
Repeat with author typing between Check and Apply to confirm the conflict choice. Automated
tests stub the SDK and WRITER; they do not prove live authentication, CORS or saving.

### Run your own copy

The row above loads the code from this repository. To review updates first:

1. Fork this repository.
2. Install [AEM Code Sync](https://github.com/apps/aem-code-sync/installations/new) on the fork. If
   your org uses the aem.live configuration service, also create a site config for the repo,
   otherwise `aem.page` answers 404.
3. Use `https://main--{repo}--{owner}.aem.page/tools/writer/writer.html` (and `icon.svg`) in the
   library row.

There is no build step and there are no runtime dependencies.

## How edits are applied

- **Replace in the block.** When every change is in the block the cursor is in, the panel rebuilds
  that block with the new text (text only: tags, links and attributes are kept) and replaces it in
  the editor. If the block changed since it was read, the panel refuses and asks the author to run
  the check again.
- **Through the assistant.** Otherwise (changes in another block, a plain text selection, or hosts
  without replace) it fills the Workspace assistant with `Replace "…" with "…"` for the author to
  send. A meta description is filled as `Set this page's meta description to "…"`.
- A timed-out edit is reported, never retried: Workspace may still have applied it.

## What data goes where

- **The WRITER key** stays in the author's browser, in local storage of the panel's web address. It
  is sent only to `api.writer.com`, never to Adobe and never into the site config. **Disconnect**
  removes it.
- **WRITER gets** the text of the block, page or record copy fields being checked or rewritten, and the voice guide text
  (`POST https://api.writer.com/v1/chat`, model `palmyra-x6`). The panel says so under the key field.
  Long pages are cut at 12,000 characters, and the panel says when.
- **Adobe's admin APIs** use the author's Workspace sign-in to read the voice guide and record
  schemas. Shared schema refs on `headless.adobe.net` are read without the author's token.
- **History** stays in the browser tab (memory and `sessionStorage`) and is never sent anywhere.
- **The panel page** has a strict Content Security Policy, allowing the SDK/admin origins,
  public Adobe schemas and `api.writer.com`. WRITER's answers are treated as untrusted and shown only as text.

## Phase 0: open

These checks need a WRITER key and haven't been run yet. Everything above is built and tested
against demo mode and a stubbed `fetch`.

1. **CORS.** Call `POST /v1/chat` with a one-word prompt from a page on `localhost:3000` and from
   `*.aem.page`. If the browser blocks it, stop: a proxy is a separate decision.
2. **Cost.** Make one call and record the token usage (`usage`) before any test loop. Automated
   tests never call WRITER.

## Limits

- No streaming: the answer appears when WRITER finishes.
- Direct replace works on the block the cursor is in; other changes go through the assistant.
- Record mode writes string copy fields only; array findings must be edited in the form.
- The panel never previews or publishes.
- Not used: WRITER Knowledge Graph, the Applications API, legacy WRITER endpoints, translation.

## Roadmap

- **Streaming**, so long rewrites appear as they are written.
- **Audit records**: save applied changes with the page, not just in the session history.

## Develop

```sh
npm ci
npm test        # node --test: HTML to blocks and back, prompts, validation, diff, client, apply logic
npm run lint    # ESLint and Stylelint
npm run dev     # http://localhost:3000/tools/writer/writer.html?demo=1
```

| File | What it does |
|---|---|
| [tools/writer/writer.html](tools/writer/writer.html) | CSP, import map, Spectrum 2 CSS, entry module |
| [tools/writer/writer.js](tools/writer/writer.js) | Waits for the Workspace SDK, falls back to demo |
| [tools/writer/handshake.js](tools/writer/handshake.js), [tools/writer/sdk.js](tools/writer/sdk.js) | Capture early ready messages and select the allowlisted Adobe SDK |
| [tools/writer/panel.js](tools/writer/panel.js) | State and tabs; views in `*-view.js` |
| [tools/writer/model.js](tools/writer/model.js) | Prompts, answer validation, summaries, history note (pure, tested) |
| [tools/writer/html.js](tools/writer/html.js) | HTML to text blocks and back, changing text only |
| [tools/writer/diff.js](tools/writer/diff.js) | Word-level diff |
| [tools/writer/api.js](tools/writer/api.js) | WRITER REST client (`fetch` only) |
| [tools/writer/workspace.js](tools/writer/workspace.js) | Voice guide, scope, applying edits |
| [tools/writer/record.js](tools/writer/record.js) | Schema-driven record fields, live snapshots, conflicts and guarded writes |
| [tools/writer/record-view.js](tools/writer/record-view.js) | Field-grouped check results and conflict choices |
| [tools/writer/demo-adapter.js](tools/writer/demo-adapter.js) | Sample page, voice guide and answers for `?demo=1` |
| [marketplace/row.json](marketplace/row.json) | Marketplace listing |

## License

Apache 2.0. See [LICENSE](LICENSE).
