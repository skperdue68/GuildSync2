// Desktop assets use a Wails origin which the system browser cannot load.
// Open the same help page from the configured GuildSync backend instead.
export function manualBrowserURL(currentPage, backendURL = 'https://guildsync.perdues.me') {
  const base = new URL(backendURL || 'https://guildsync.perdues.me');
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('The GuildSync help server must use HTTP or HTTPS without URL credentials.');
  }
  const valid = /^\/manual\/[a-z-]+\.html$/.test(String(currentPage?.pathname || ''));
  const target = new URL(valid ? currentPage.pathname : '/manual/index.html', base.origin);
  if (valid) target.hash = String(currentPage.hash || '');
  return target.href;
}
