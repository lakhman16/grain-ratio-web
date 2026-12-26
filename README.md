# GrainCue

**Measure. Cook. Rest.** — An offline-first Android & web water-ratio scaler, cooking-safety reference, and 3-stage cooking timer for rice, split dal, and whole legumes (v1.0.1).

## Install on Android (Auto-Updates)

- **Obtainium** (recommended for automatic updates): Add `https://github.com/lakhman16/grain-ratio-web` as a GitHub Releases app source.
- **Komi Store**: Search for `GrainCue` to install and receive release updates.
- **Direct APK**: Download `GrainCue-v1.0.1.apk` (and optional `.sha256` checksum) directly from [GitHub Releases](https://github.com/lakhman16/grain-ratio-web/releases).

## Features

- **16 Varieties × 4 Cooking Vessels**: Country-specific rice, split dal, and whole legumes across India, Japan, and Global staples for **Stovetop Cooker**, **Rice Cooker**, **Instant Pot**, and **Open Pot**.
- **0.5–8 Cup Dial & Cup Standards**: Swipeable/keyboard-accessible `0.5`-cup dial (`0.5`–`8` cups), switcher for `240 ml` US, `200 ml` Tea, and `180 ml` Gō cups, water/grain readouts (cups, ml, grams), and batch nutrition estimates.
- **My Cooking Setups**: Save, name, restore, rename, and delete up to 20 cooking configurations with active-timer protection.
- **Pre-Cook Safety Guidance**: Unified `Information`, `Caution`, and `Critical` guidance cards across all four vessels, including Rajma (kidney bean) soaking/boiling safeguards.
- **3-Stage Cooking Mode Timer**: Guided **Soak → Cook → Release / Rest** stages with Stovetop Cooker first-whistle confirmation, cross-grain timer protection, `Finish Cooking` / `Start Over` session cleanup, and native Android lock-screen alarms (`LiveTimer`).
- **Adaptive Accessibility & Offline-First**: Two-mode responsive layout supporting Android Font/Display scaling, TalkBack navigation, light/dark themes, personal cooking notes, and full offline caching (`sw.js`).

## Structure

- `data/grains.json` — 16 grain, split dal, and whole legume varieties with region, cup density, soak time, nutrition, safety notes, and 64 per-vessel cooking profiles
- `index.html` — Mobile-first semantic HTML5 UI with inline SVG icons, bottom-docked notes/timer bar, and accessible modal dialogs
- `styles.css` — Light/dark design tokens, adaptive two-mode accessibility layout, and responsive Cooking Mode styling
- `app.js` — Grain filtering, `0.5`–`8` cup dial, My Cooking Setups (`Capacitor Preferences` / `localStorage`), unified vessel guidance, 3-stage timer, and native `LiveTimer` integration
- `measurements.js` — Shared cup/ml/gram measurement formatting and scaling helpers
- `sw.js` — Service worker for offline web caching (`grain-ratio-v21`)
- `plugins/live-timer/` — Local Capacitor Android plugin for foreground live timer notifications and lock-screen alarms
- `tests/` — Automated Node.js test suite covering measurements, cooking safety, whistle flow, accessibility, saved setups, and release configuration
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
npx cap open android
```

- `npm run build:www` copies the static web files from the repository root into `www/` (gitignored), keeping the GitHub Pages deployment intact.
- After making web changes later, re-run `npm run build:www && npx cap sync android` before rebuilding in Android Studio.
- In Android Studio, you can build a debug APK (**Build → Build Bundle(s) / APK(s) → Build APK(s)**) for local testing or a signed release build (**Build → Generate Signed Bundle / APK…**).
