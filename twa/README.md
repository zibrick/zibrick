# Android app (Trusted Web Activity)

The Google Play app is a small Android wrapper: it opens https://zibrick.app in Chrome, full screen, without an
address bar. The app itself is the same PWA from GitHub Pages, so new versions reach phones with the next tag; the
AAB is rebuilt only to change the name, icon, colors or Android settings.

- Package: `app.zibrick` (permanent once published).
- Start URL `/?src=twa`: `index.html` sees it (or the `android-app://` referrer) and loads no analytics and no
  cookie banner (Google Play Families policy). Remembered in sessionStorage only: the app shares localStorage with Chrome.
- Privacy policy for the store listing: https://zibrick.com/privacy/

## Build the AAB

Bubblewrap (needs JDK 17 and the Android SDK; it offers to download both on the first run):

```bash
cd twa
npx @bubblewrap/cli build          # reads twa-manifest.json; first run creates the project and zibrick-upload.keystore
```

It produces `app-release-bundle.aab` (for Play) and `app-release-signed.apk` (to install on a phone directly).
For each new AAB raise `appVersionCode` (and `appVersionName`) in `twa-manifest.json`.

Or PWABuilder (https://www.pwabuilder.com → zibrick.app → Package for stores → Android), with the same values:
package `app.zibrick`, start URL `/?src=twa`, display standalone, colors from `twa-manifest.json`.

**Keep `zibrick-upload.keystore` and its passwords safe** (not in git): updates must be signed with the same key.

## Digital Asset Links

Chrome hides the address bar only if https://zibrick.app/.well-known/assetlinks.json lists the key that signed the app:

```bash
keytool -list -v -keystore twa/zibrick-upload.keystore -alias zibrick | grep SHA256   # upload key
node scripts/assetlinks.mjs <upload SHA-256> <Play app signing SHA-256>
```

The second fingerprint is in Play Console → Test and release → App integrity → App signing (Google re-signs the app).
The file goes to `public/.well-known/` and is published with the next tag (`upload-pages-artifact@v3` keeps
dot-folders; v4 would need `include-hidden-files: true`). Check: https://developers.google.com/digital-asset-links/tools/generator

## Google Play

1. Play Console account (one-time fee). A new personal account must run a closed test with 12 testers for 14 days
   before production.
2. Create the app, upload the AAB to closed testing.
3. Store listing: description, phone and tablet screenshots, 512×512 icon, 1024×500 feature graphic.
4. App content: privacy policy URL; Data safety — no data collected or shared; target audience — includes children
   (Families policy: no ads, no analytics in the app); category Education.
