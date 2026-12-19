/**
 * Entry point: sets codeBase before loading the shared nx2 Spectrum 2 components, waits for the
 * Experience Workspace SDK (falling back to the demo workspace outside Workspace or with ?demo=1)
 * and mounts the panel.
 */
import { setConfig } from 'https://da.live/nx2/scripts/nx.js';
import { createWriterClient } from './api.js';
import { createDemoWorkspace, createDemoWriter } from './demo-adapter.js';
import { loadSdk } from './sdk.js';
import {
  browserStorage, memoryStore, panelStore, sessionHistory,
} from './storage.js';
import { CODE_BASE } from './ui.js';

// Restored SC panels receive ready after form and IMS loading (measured at almost 4 seconds).
const SDK_TIMEOUT_MS = 10000;
const SHARED = 'https://da.live/nx2/blocks/shared';
const SHARED_COMPONENTS = ['picker/picker', 'menu/menu', 'segmented-btn/segmented', 'toast/toast']
  .map((name) => `${SHARED}/${name}.js`);

function framed() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function connect(forceDemo) {
  let sdk = null;
  if (!forceDemo && framed()) {
    const timeout = new Promise((resolve) => { setTimeout(() => resolve(null), SDK_TIMEOUT_MS); });
    sdk = await Promise.race([loadSdk(), timeout]).catch(() => null);
  }
  if (sdk) {
    const { context = {}, capabilities = {}, actions = {} } = sdk;
    return {
      demo: false,
      embedded: true,
      page: { org: context.org ?? '', site: context.site || context.repo || '', path: context.path || '/' },
      capabilities,
      actions,
    };
  }
  const { showToast } = await import(`${SHARED}/toast/toast.js`);
  return createDemoWorkspace({ notify: (text) => showToast({ text, timeout: 8000 }) });
}

async function init() {
  const root = document.getElementById('app');
  // Shared components resolve their icons from codeBase when they load, so set it first.
  await setConfig({ codeBase: CODE_BASE });
  await Promise.all(SHARED_COMPONENTS.map((url) => import(url)));
  const { mountPanel } = await import('./panel.js');

  const params = new URLSearchParams(window.location.search);
  const workspace = await connect(params.get('demo') === '1');
  const { store, persistent } = panelStore();

  const dispose = mountPanel(root, {
    workspace,
    // Demo mode never touches a real key: anything typed there stays in memory.
    storage: browserStorage(workspace.demo ? memoryStore() : store),
    persistent: workspace.demo || persistent,
    history: sessionHistory(),
    writerFactory: workspace.demo ? () => createDemoWriter() : (key) => createWriterClient({ key }),
  });
  window.addEventListener('pagehide', dispose, { once: true });
}

init().catch((err) => {
  const root = document.getElementById('app');
  if (root) root.textContent = `WRITER brand voice could not start: ${err.message}`;
});
