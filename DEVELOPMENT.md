# GrainCue Development Guide

## Structure

- `data/grains.json` — 26 built-in grain, millet, dal, and legume varieties (plus user-added custom varieties) with region, cup density, soak time, nutrition, safety notes, and 104 per-vessel cooking profiles
- `index.html` — Mobile-first semantic HTML5 UI with inline SVG icons, bottom-docked notes/timer bar, and accessible modal dialogs
- `styles.css` — Light/dark/AMOLED Dot design tokens, adaptive two-mode accessibility layout, and responsive Cooking Mode styling
- `app.js` — Grain filtering, `0.5`–`8` cup dial, My Cooking Setups (`Capacitor Preferences` / `localStorage`), unified vessel guidance, 3-stage timer, and native `LiveTimer` integration
- `measurements.js` — Shared cup/ml/gram measurement formatting and scaling helpers
- `whistle-detector.js` — Zero-dependency 4-gate DSP whistle detector, WebView mic controller, diagnostics helper, and Android native fallback router
- `sw.js` — Service worker for offline web caching (`grain-ratio-v33`)
- `plugins/live-timer/` — Local Capacitor Android plugin for foreground live timer notifications and lock-screen alarms
- `plugins/whistle-audio/` — Local Capacitor Android plugin for offline in-memory `AudioRecord` whistle detection fallback
- `tests/` — Automated Node.js test suite covering measurements, cooking safety, whistle flow, audio detection, accessibility, saved setups, and release configuration
- `package.json` / `capacitor.config.json` / `scripts/build-www.js` — Capacitor configuration (`com.lakhman16.grainratio`) that packages root web assets into `www/`

## Running Locally

Because `app.js` fetches `./data/grains.json`, serve the folder over a local HTTP server instead of opening `index.html` via `file://`:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in your browser. All preferences, saved setups, personal notes, and active timer states stay locally on-device with zero external APIs or logins.

## Building & Testing

Run the web asset build and full unit test suite:

```bash
npm run build:www
node --test tests/*.test.js
```

### Building the Android App (Capacitor)

Prerequisites: Node.js 22+, Java 21, npm, and [Android Studio](https://developer.android.com/studio) (with the Android SDK installed).

```bash
npm install
npm run build:www
npx cap add android
npx cap sync android
node scripts/configure-android-release.js
npx cap open android
```

- `npm run build:www` copies the static web files from the repository root into `www/` (gitignored), keeping the GitHub Pages deployment intact.
- After making web changes later, re-run `npm run build:www && npx cap sync android && node scripts/configure-android-release.js` before rebuilding in Android Studio.
- In Android Studio, you can build a debug APK (**Build → Build Bundle(s) / APK(s) → Build APK(s)**) for local testing or a signed release build (**Build → Generate Signed Bundle / APK…**).
