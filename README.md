# MixDeck for Android

One standalone APK for tablets. It runs MixDeck with no PC or Docker:

- **X32 / M32 / TF1** (from `X32 App`): Mix, DiGiCo view, Follow, FX, scenes, patching.
- **Allen & Heath SQ** (from `SQ5 App`): Mix, DiGiCo view, Follow, meters, RTA.

Settings → App: pick the console family (the app restarts) and check for updates.

## How it works

- The Python server of each web app runs inside the APK ([Chaquopy](https://chaquo.com/chaquopy/)). It listens on `127.0.0.1:18080` only, so it has no login.
- A full-screen WebView shows the UI. The screen stays on.
- One console family runs at a time. Switching restarts the app.
- Not in the app: console link (sync between two consoles) and Web MIDI controllers (Android WebView has no Web MIDI).

## Install

1. Open the latest [release](https://github.com/daviied/mixdeck-android/releases/latest) on the tablet and download `mixdeck.apk`.
2. Allow your browser to install unknown apps, then install.
3. The tablet must be on the same network as the console.

## Updates

At each start the app checks the latest GitHub release. If it is newer, it downloads the APK and Android asks you to install it. The first time, allow MixDeck to install unknown apps. Updates never start while the app is running a show; they only show at start.

## Build

Each push to `main` runs `.github/workflows/android.yml`. It builds a signed APK and publishes release `v1.0.<run number>`.

Repository secrets:

- `KEYSTORE_B64`: base64 of a PKCS12 keystore with key alias `mixdeck`.
- `KEYSTORE_PASSWORD`: its password.

Keep the keystore safe. A different key cannot update an installed app (you must uninstall first). Without the secrets the build uses a debug key.

To update the web apps: change them in `../X32 App` and `../SQ5 App`, run `python tools/sync.py`, commit, push.
