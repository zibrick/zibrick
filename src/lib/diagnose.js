// "Check the connection": what stands between the app and the robot, step by step. Each check
// gives { id, state: 'ok' | 'warn' | 'fail', key, params } (key: an i18n key under diag.*);
// the UI (components/ConnectionCheck.vue) shows them in order. Nothing here asks the user for a
// device: only what the browser already allows is looked at.

const nav = () => (typeof navigator === 'undefined' ? {} : navigator);

// the browser API behind each kind of connection of a model (lib/bricks/*.js transports)
export const API_OF = { serial: 'serial', usb: 'usb', ble: 'bluetooth', hid: 'hid' };
const API_NAME = { serial: 'Web Serial', usb: 'WebUSB', bluetooth: 'Web Bluetooth', hid: 'WebHID' };

/** Devices this site may already use, per API (null: the browser can't tell). */
async function allowed(api) {
  const n = nav();
  try {
    if (api === 'serial') return (await n.serial.getPorts()).length;
    if (api === 'usb') return (await n.usb.getDevices()).length;
    if (api === 'hid') return (await n.hid.getDevices()).length;
    if (api === 'bluetooth' && n.bluetooth?.getDevices) return (await n.bluetooth.getDevices()).length;
  } catch {}
  return null;
}

/**
 * The checks, for a model's connection kinds ({ kind: supported }) and the connected client (or
 * null). ping(): one round trip to the brick (resolves or throws).
 */
export async function diagnose({ support, connected, ping, platform = nav().userAgentData?.platform ?? nav().platform ?? '' }) {
  const out = [];
  const add = (id, state, key, params = {}) => out.push({ id, state, key, params });

  add('secure', globalThis.isSecureContext === false ? 'fail' : 'ok', globalThis.isSecureContext === false ? 'diag.insecure' : 'diag.secure');
  if (typeof window !== 'undefined' && window.top !== window.self) add('frame', 'warn', 'diag.frame');

  const kinds = Object.keys(support).filter((k) => k in API_OF);
  let linux = false;
  const usable = kinds.filter((k) => support[k]);
  if (!kinds.length) add('kinds', 'ok', 'diag.simOnly');
  else if (!usable.length) add('kinds', 'fail', 'diag.noApi', { kinds: kinds.join(', ') });
  for (const k of kinds) {
    const api = API_OF[k];
    if (!support[k]) {
      add(`api-${k}`, 'warn', 'diag.apiMissing', { api: API_NAME[api] });
      continue;
    }
    add(`api-${k}`, 'ok', 'diag.apiOk', { api: API_NAME[api] });
    if (api === 'bluetooth' && nav().bluetooth?.getAvailability) {
      const on = await nav().bluetooth.getAvailability().catch(() => null);
      if (on === false) add('bt-off', 'fail', 'diag.btOff');
    }
    const n = await allowed(api);
    if (n != null) add(`allowed-${k}`, n ? 'ok' : 'warn', n ? 'diag.allowed' : 'diag.noneAllowed', { n, api: API_NAME[api] });
    if (/linux/i.test(platform) && !/android/i.test(nav().userAgent ?? '') && api !== 'bluetooth') linux = true;
  }
  if (linux) add('linux', 'warn', 'diag.linux');

  if (!connected) {
    add('brick', 'warn', 'diag.notConnected');
    return out;
  }
  // five round trips: how fast and how reliable the link is
  const times = [];
  let lost = 0;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    try {
      await ping();
      times.push(performance.now() - t0);
    } catch {
      lost++;
    }
  }
  if (!times.length) add('brick', 'fail', 'diag.noAnswer');
  else {
    const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
    const state = lost ? 'warn' : avg > 500 ? 'warn' : 'ok';
    add('brick', state, lost ? 'diag.lossy' : avg > 500 ? 'diag.slow' : 'diag.fast', { ms: avg, lost, n: 5 });
  }
  return out;
}

/** A cheap command every client has (getBatteryMv / getBatteryPct / getDeviceInfo). */
export function pingOf(client) {
  if (client.getBatteryMv) return () => client.getBatteryMv();
  if (client.getBatteryPct) return () => client.getBatteryPct();
  return () => client.getDeviceInfo();
}
