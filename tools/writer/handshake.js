/** Capture the host's one ready message before the selected SDK finishes loading. */
let captured = null;

function onMessage(event) {
  if (event.source !== window.parent || !event.data?.ready || !event.ports?.length) return;
  captured = event;
  window.removeEventListener('message', onMessage);
}

if (typeof window !== 'undefined' && window.parent !== window) window.addEventListener('message', onMessage);

export const readyEvent = () => captured;
