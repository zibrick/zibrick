// Programs that come to the app from outside, not through its own "Open" button:
//   - Android's "Share" menu (manifest share_target): the service worker (public/share-target-sw.js)
//     receives the POST, keeps the files and the text in a cache and opens /?shared;
//   - the computer's file manager, when the app is installed (manifest file_handlers → launchQueue).
// Files go to the Programs tab ('openFile'); a ZiBrick program link in the shared text goes the same
// way as an opened link (`onShareCode`).
import { sendToBlocks } from './commandBus.js';

export const SHARE_CACHE = 'zibrick-share';

/** The program code of a ZiBrick share link (…#/blocks?share=CODE) inside any text, or null. */
export function shareCodeIn(text) {
  const m = /zibrick\.app\/[^\s]*[?&]share=([A-Za-z0-9_-]+)/.exec(String(text ?? ''));
  return m ? m[1] : null;
}

// the name the service worker kept (URI-encoded); a broken one must not lose the shared files
function fileName(raw) {
  try {
    return decodeURIComponent(raw || 'shared.zibrick');
  } catch {
    return 'shared.zibrick';
  }
}

/**
 * Start listening. `openTab()` shows the Programs tab, `onShareCode(code)` handles a shared link.
 * Call once, after the router is ready.
 */
export async function listenIncoming({ openTab, onShareCode }) {
  const take = (files) => {
    if (!files.length) return;
    openTab();
    files.forEach((f) => sendToBlocks('openFile', f));
  };

  // installed app on a computer: a .zibrick / LEGO file opened with ZiBrick
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => {
      const files = await Promise.all((params.files ?? []).map((h) => h.getFile()));
      take(files);
    });
  }

  // Android "Share": what the service worker kept
  const search = new URLSearchParams(location.search);
  if (!search.has('shared')) return;
  history.replaceState(null, '', location.pathname + location.hash);
  if (!('caches' in window)) return;
  const cache = await caches.open(SHARE_CACHE);
  const keys = await cache.keys();
  const files = [];
  let text = '';
  for (const req of keys) {
    const res = await cache.match(req);
    if (new URL(req.url).pathname === '/shared/text') text = await res.text();
    else files.push(new File([await res.blob()], fileName(res.headers.get('x-name'))));
  }
  await caches.delete(SHARE_CACHE);
  const code = shareCodeIn(text);
  if (code) onShareCode(code);
  take(files);
}
