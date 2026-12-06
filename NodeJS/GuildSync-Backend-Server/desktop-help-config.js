// The desktop client asks this public endpoint which copy of the user manual to
// open. The value lives in Administrator Configuration so an administrator can
// try the server-hosted manual before it becomes the default, without shipping a
// client release. Clients treat every failure as "bundled", so an unreachable or
// older server keeps the installed copy working.
export const DESKTOP_HELP_SOURCE_KEY = 'GUILDSYNC_DESKTOP_HELP_SOURCE';
export const DEFAULT_DESKTOP_HELP_SOURCE = 'bundled';
const HELP_SOURCES = new Set(['bundled', 'online']);

export function normalizeDesktopHelpSource(value) {
  const source = String(value ?? '').trim().toLowerCase();
  return HELP_SOURCES.has(source) ? source : DEFAULT_DESKTOP_HELP_SOURCE;
}

export function desktopHelpSource(configuration) {
  const settings = Array.isArray(configuration?.settings) ? configuration.settings : [];
  return normalizeDesktopHelpSource(settings.find((setting) => setting?.key === DESKTOP_HELP_SOURCE_KEY)?.value);
}

export function registerDesktopHelpRoute(app, { getConfiguration } = {}) {
  app.get('/api/desktop-help', (req, res) => {
    // The choice is live, so a browser or proxy must not keep an old answer.
    res.set('Cache-Control', 'no-store');
    let configuration = null;
    try {
      configuration = getConfiguration?.();
    } catch {
      // Configuration is not ready yet; the bundled copy is always safe.
    }
    res.json({ ok: true, source: desktopHelpSource(configuration) });
  });
}
