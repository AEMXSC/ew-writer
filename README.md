# WRITER brand voice for Experience Workspace

A right-rail panel for [Adobe Experience Workspace](https://www.aem.live/docs/ew/developing/apps-plugins)
that runs the page or block an author is editing through WRITER's Palmyra models: check the copy
against the brand voice, rewrite it, and apply the result as an edit the author reviews before
publishing.

Built by Adobe on the Experience Workspace extension SDK, using the WRITER API. WRITER suggests and
the author decides: the panel never previews or publishes.

**Try it without signing in:** [`tools/writer/writer.html?demo=1`](https://main--ew-writer--aemxsc.aem.page/tools/writer/writer.html?demo=1)
(sample resort page, sample voice guide and canned answers; nothing is sent anywhere).

## How an author uses it

1. **Connect once.** In **Settings**, paste a WRITER API key. It stays in this browser's
   `localStorage`, is only sent to `api.writer.com`, and **Disconnect** removes it. The panel makes
   one minimal call to show **Connected**, **Invalid key** or **Unreachable**.
2. **Pick the scope.** **Block** (default) sends the block the cursor is in; **Page** sends the
   whole page. On hosts without live document support the panel uses the author's selection.
3. **Check.** **Check against voice** returns issues with a severity, the quoted text, the problem
   and a suggestion, plus a summary such as *3 issues: 1 high, 2 medium*. Each issue has
   **Apply suggestion** and **Dismiss**.
4. **Rewrite.** Pick a preset (*In our voice*, *Shorter*, *More descriptive*, *For a mobile screen
   (60 words max)*, *Meta description (155 characters max)*), optionally add an instruction, and
   see a word-level before/after diff. **Apply**, **Try again** or **Copy**.
5. **Review.** After applying, **Review changes** saves the document and opens Workspace's
   comparison of the document against the live page.
6. **History.** Applied changes for this browser session (time, page, preset or check, before and
   after, model). **Copy as note** puts them on the clipboard for a review ticket.

## The voice guide

The brand voice is a normal page on the site, so the brand team edits it like any other content.
The panel reads `/brand/voice-guide` (change the path in **Settings**) through
`https://admin.da.live/source/{org}/{site}{path}.html`, strips it to text and caps it at 4,000
characters. It never writes to it. When the page is missing the panel says
*No voice guide found at {path}*, links to create it, and falls back to a generic
"clear, warm, concise" voice, labelled as such.

## How edits are applied

- **Replace:** on hosts with `capabilities.sendHTMLReplace === 1`, when every change is in the block
  the cursor is in, the panel rebuilds that block with the new text (text nodes only: tags, links
  and attributes are kept) and calls `sendHTML(html, { replace: true, expected })`. If the block
  changed since it was read, the panel refuses and asks the author to run the check again.
- **Assistant fallback:** otherwise (older hosts, the author's selection, or text in another block
  in Page scope) it prefills the Workspace assistant with `Replace "…" with "…"` and does not send
  it. A meta description is prefilled as `Set this page's meta description to "…"`.
- A timed-out `sendHTML` is never retried.

## Register it on a site

Add a row to the site's DA `library` sheet ([guide](docs/hosting-and-registration.md)):

| title | path | icon | experience |
| --- | --- | --- | --- |
| WRITER brand voice | `https://main--ew-writer--aemxsc.aem.page/tools/writer/writer.html` | `https://main--ew-writer--aemxsc.aem.page/tools/writer/icon.svg` | |

Each author adds their own WRITER API key in the panel. Keys never go in DA config sheets.

## Data and security

- Text the author checks or rewrites, and the voice guide text, are sent to WRITER
  (`POST https://api.writer.com/v1/chat`, model `palmyra-x6`). The panel says so under the key field.
- The only external origin in the panel's CSP `connect-src` is `https://api.writer.com`.
- Model output is treated as untrusted and only rendered as text.
- History lives in memory and `sessionStorage` and is never sent anywhere.
- Not used: streaming, WRITER Knowledge Graph, the Applications API, legacy WRITER endpoints,
  translation, writing audit records, a server-side proxy.

## Phase 0: OPEN

These checks need a WRITER API key and have **not been run yet**. Until they are, the panel is
verified in demo mode and against a stubbed `fetch` only.

- [ ] **CORS:** call `POST /v1/chat` with a one-word prompt from a page on `localhost:3000` and from
  `*.aem.page`. If the browser blocks it, stop: a proxy is a separate decision.
- [ ] **Cost guard:** make one call and record the token usage from the response (`usage`) before
  any test loop. Automated tests never call WRITER; they stub `fetch`.

## Develop

Zero build, vanilla ES modules, Spectrum 2 via `da.live/nx2`. Start with [AGENTS.md](AGENTS.md).

```bash
npm ci
npm run dev        # http://localhost:3000/tools/writer/writer.html?demo=1
npm test           # node --test: model, WRITER client (stubbed fetch), Workspace apply logic
npm run lint
```

| Path | Purpose |
| --- | --- |
| `tools/writer/writer.html` | CSP, import map, `nx2` CSS, entry module |
| `tools/writer/panel.js` | State, tabs, render guard; views in `*-view.js` |
| `tools/writer/model.js` | Pure helpers: prompts, response validation, summaries, history note (re-exports `html.js` and `diff.js`) |
| `tools/writer/html.js` | HTML to text blocks and back, changing text nodes only |
| `tools/writer/api.js` | WRITER REST client (`fetch` only) |
| `tools/writer/workspace.js` | Capabilities, voice guide, scope, applying edits |
| `tools/writer/demo-adapter.js` | Sample page, voice guide and canned answers for `?demo=1` |
| `marketplace/row.json` | Marketplace listing row |

## Adobe docs

- [Developing apps & plugins (aem.live)](https://www.aem.live/docs/ew/developing/apps-plugins)
- [Extending Edge Delivery Services with micro-frontends (aem.live)](https://www.aem.live/docs/ew/developing/micro-frontends)
