# WRITER brand voice for Experience Workspace

A side panel for [Adobe Experience Workspace](https://www.aem.live/docs/ew/developing/apps-plugins)
that runs the page or block an author is editing through [WRITER](https://writer.com)'s Palmyra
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
- **WRITER gets** the text of the block or page being checked or rewritten, and the voice guide text
  (`POST https://api.writer.com/v1/chat`, model `palmyra-x6`). The panel says so under the key field.
  Long pages are cut at 12,000 characters, and the panel says when.
- **Adobe's APIs** are called with the author's Workspace sign-in only to read the voice guide page.
- **History** stays in the browser tab (memory and `sessionStorage`) and is never sent anywhere.
- **The panel page** has a strict Content Security Policy; the only external address it can call is
  `api.writer.com`. WRITER's answers are treated as untrusted and shown only as text.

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
- The panel never previews or publishes.
- Not used: WRITER Knowledge Graph, the Applications API, legacy WRITER endpoints, translation.

## Roadmap

- **Structured content**: check and rewrite text fields in structured content records.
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
| [tools/writer/panel.js](tools/writer/panel.js) | State and tabs; views in `*-view.js` |
| [tools/writer/model.js](tools/writer/model.js) | Prompts, answer validation, summaries, history note (pure, tested) |
| [tools/writer/html.js](tools/writer/html.js) | HTML to text blocks and back, changing text only |
| [tools/writer/diff.js](tools/writer/diff.js) | Word-level diff |
| [tools/writer/api.js](tools/writer/api.js) | WRITER REST client (`fetch` only) |
| [tools/writer/workspace.js](tools/writer/workspace.js) | Voice guide, scope, applying edits |
| [tools/writer/demo-adapter.js](tools/writer/demo-adapter.js) | Sample page, voice guide and answers for `?demo=1` |
| [marketplace/row.json](marketplace/row.json) | Marketplace listing |

## License

Apache 2.0. See [LICENSE](LICENSE).
