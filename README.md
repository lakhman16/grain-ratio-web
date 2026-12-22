# grain-ratio-web

Offline, mobile-friendly country-specific rice, dal, and legume water-ratio scaler and multi-stage timer (Phase 1 web prototype).

## Structure

- `data/grains.json` — 14 starter grain, split dal, and whole legume varieties with region, cup density, soak time, and per-vessel ratios/whistles/timings
- `index.html` — Mobile-first semantic HTML5 UI with inline SVG icon/logo (no external requests)
- `styles.css` — Light/dark friendly Vanilla CSS design tokens and responsive layout
- `app.js` — Filtering, cup stepper (`0.5`–`3`), cup-standard switcher (`240 ml` / `200 ml` / `180 ml Gō`), cups/ml/grams conversions, Web Audio chime, and 3-stage timer (pauses between stages)

## Running Locally

Because `app.js` fetches `./data/grains.json`, serve the folder over a local HTTP server instead of opening `index.html` via `file://`:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in your browser. All preferences and active timer states stay locally in `localStorage` with zero external APIs or logins.
