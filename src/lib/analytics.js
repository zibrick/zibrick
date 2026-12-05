// Analytics events for Google Tag Manager (container in index.html).
// Only what helps decide what to work on: which kits people connect and how.
// Never send program contents, device names or addresses: the site promises that
// programs go nowhere. Consent Mode (index.html, useConsent.js) decides what GA may store.

/** Push one event to the GTM data layer; does nothing where there is none (tests, no network). */
export function track(event, params = {}) {
  const dl = typeof window !== 'undefined' ? window.dataLayer : null;
  if (!Array.isArray(dl)) return;
  dl.push({ event, ...params });
}
