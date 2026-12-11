#!/usr/bin/env node
// Writes public/.well-known/assetlinks.json for the Android app (twa/README.md).
// Chrome opens the app without an address bar only if the key that signed the APK is listed here.
//   node scripts/assetlinks.mjs <SHA-256> [<SHA-256> …]
// Give the upload key's fingerprint and, with Play App Signing, the one from
// Play Console → Test and release → App integrity → App signing key certificate.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = 'app.zibrick'; // keep in step with twa/twa-manifest.json

const prints = process.argv.slice(2).map((s) => s.trim().toUpperCase());
const bad = prints.filter((s) => !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
if (!prints.length || bad.length) {
  console.error('usage: node scripts/assetlinks.mjs AA:BB:…(32 bytes) [more]');
  if (bad.length) console.error('not a SHA-256 fingerprint:', bad.join(', '));
  process.exit(1);
}

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/.well-known/assetlinks.json');
const json = [{
  relation: ['delegate_permission/common.handle_all_urls'],
  target: { namespace: 'android_app', package_name: PACKAGE, sha256_cert_fingerprints: [...new Set(prints)] },
}];
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(json, null, 2) + '\n');
console.log('written', out);
