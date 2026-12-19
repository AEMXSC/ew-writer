# ew-writer

WRITER brand voice panel for Adobe Experience Workspace (EW): checks page/block or structured record copy with the WRITER API (`palmyra-x6`) and applies edits for the author to review. Page mode also offers rewrites. Built on the zero-build EW extension starter (`DA_SDK` + `nx2` Spectrum 2). Product specs: GitHub issues AEMXSC/ew-writer#1 and #3.

## Routing

| Task | Read first |
| --- | --- |
| Build or change the panel | [skills/ew-extension-builder/SKILL.md](./skills/ew-extension-builder/SKILL.md) |
| Experience Workspace SDK (`DA_SDK`, `actions`, `daFetch`) | [docs/ew-sdk.md](./docs/ew-sdk.md) |
| SDK branch selection and early host handshake | [tools/writer/sdk.js](./tools/writer/sdk.js), [tools/writer/handshake.js](./tools/writer/handshake.js) |
| Spectrum 2 styling, tokens, and `nx2` shared components | [docs/spectrum-2-nx2.md](./docs/spectrum-2-nx2.md) |
| CSP hash, secrets storage, and upgraded EW assistant rules | [docs/security-and-assistant.md](./docs/security-and-assistant.md) |
| Hosting, AEM Code Sync, DA `library` config | [docs/hosting-and-registration.md](./docs/hosting-and-registration.md) |
| Panel entry (`?demo=1` works without sign-in or key) | [tools/writer/writer.html](./tools/writer/writer.html) |
| WRITER calls (endpoint, model, errors) | [tools/writer/api.js](./tools/writer/api.js) |
| HTML to text blocks and back, prompts, validation | [tools/writer/html.js](./tools/writer/html.js), [tools/writer/model.js](./tools/writer/model.js) |
| Applying edits (replace guard, assistant fallback) | [tools/writer/workspace.js](./tools/writer/workspace.js) |
| Structured record fields, schema refs, guarded writes | [tools/writer/record.js](./tools/writer/record.js), [tools/writer/record-view.js](./tools/writer/record-view.js) |
| Tests (model, CSP hash, icons, stubbed WRITER client, apply logic) | [test/](./test/) |
| Marketplace listing | [marketplace/row.json](./marketplace/row.json) |

## Stack & Commands

- Vanilla ES modules (`type: "module"`), zero runtime dependencies, no build step.
- Test: `npm test` (`node --test test/*.test.js`)
- Lint: `npm run lint` (ESLint `@adobe/helix` + Stylelint `stylelint-config-standard`)
- Local preview: `npm run dev` -> `http://localhost:3000/tools/writer/writer.html?demo=1`

## Repo Guardrails

- Runtime files live in `tools/writer/`; non-deployed folders are listed in `.hlxignore`.
- Preserve the exact `da-lit` import map string to keep the CSP `'sha256-...'` hash; `npm test` verifies it. Beyond the SDK/admin origins, `connect-src` allows only `https://api.writer.com` and public shared schema reads from `https://headless.adobe.net` (no author token).
- The model id `palmyra-x6` is defined once, in `tools/writer/api.js`. Only `POST https://api.writer.com/v1/chat`; never the Applications API or legacy enterprise endpoints.
- Tests never call WRITER: stub `fetch`. Phase 0 (CORS, cost guard) needs a real key and is tracked in README.md.
- Model output is untrusted: render it as text only (`el()` in `ui.js`), never `innerHTML`.
- The WRITER key stays in browser `localStorage` (with Disconnect); never in DA config sheets, `.env` files or commits.
- Describe the panel as "built by Adobe on the Experience Workspace extension SDK, using the WRITER API"; never native, official, certified or a WRITER product. No WRITER logo, no real hotel or customer brand names in demo data.