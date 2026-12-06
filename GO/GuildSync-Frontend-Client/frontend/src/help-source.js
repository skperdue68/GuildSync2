// Administrator Configuration decides whether the desktop client shows the
// manual bundled with the app or the copy the server serves at /manual/. This
// asks the server's public endpoint; any problem - no server, an old server
// without the endpoint, a slow answer, an unusable address - keeps the bundled
// copy, so help always opens.
import {manualBrowserURL} from './manual-browser.js';

// Returns the server's manual URL when the online copy is selected, otherwise
// null. The caller is already showing the bundled pages.
export async function loadOnlineManualURL(serverURL, {fetchImpl = globalThis.fetch, timeoutMs = 2500} = {}) {
  if (typeof fetchImpl !== 'function') return null;
  let endpoint;
  let manualURL;
  try {
    const base = new URL(String(serverURL || ''));
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) return null;
    endpoint = new URL('/api/desktop-help', base.origin).href;
    // manualBrowserURL owns the /manual/ path and its validation.
    manualURL = manualBrowserURL(null, base.origin);
  } catch {
    return null;
  }
  let timer;
  try {
    // A slow or hanging server must not hold the manual window shut; the timeout
    // resolves the race and the bundled pages stay on screen.
    const response = await Promise.race([
      fetchImpl(endpoint, {cache: 'no-store', headers: {Accept: 'application/json'}}),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); })
    ]);
    if (!response?.ok) return null;
    const {source} = await response.json();
    return String(source ?? '').trim().toLowerCase() === 'online' ? manualURL : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
