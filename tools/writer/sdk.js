import { readyEvent } from './handshake.js';

export const SDK_URL = 'https://da.live/nx/utils/sdk.js';

export function sdkUrl(search) {
  return new URLSearchParams(search).get('nx') === 'sclive'
    ? 'https://sclive--da-nx--adobe.aem.live/nx/utils/sdk.js' : SDK_URL;
}

/** Replay an early host handshake to the selected Adobe SDK, not a custom messaging adapter. */
export async function loadSdk(search = window.location.search) {
  const { default: DA_SDK } = await import(sdkUrl(search));
  const event = readyEvent();
  if (event) window.dispatchEvent(new MessageEvent('message', { data: event.data, ports: [...event.ports] }));
  return DA_SDK;
}
