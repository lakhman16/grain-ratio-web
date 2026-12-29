"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  formatDryGrainPractical,
  formatPracticalBreakdown,
  formatWaterMeasurement
} = require("../measurements.js");

const ROOT = path.resolve(__dirname, "..");
const I18N_DIR = path.join(ROOT, "data", "i18n");
const LOCALES = ["en", "ta", "ml", "hi", "kn", "te", "ja"];

test("formatDryGrainPractical rounds non-clean decimals to kitchen fractions + tbsp (no raw decimals)", () => {
  assert.equal(formatDryGrainPractical(1.07, 240), "1 cup + 1 tbsp");
  assert.equal(formatDryGrainPractical(0.97, 240), "1 cup");
  assert.equal(formatDryGrainPractical(1.5, 240), "1½ cups");
  assert.equal(formatDryGrainPractical(0.5, 200), "½ cup");
  for (const val of [0.31, 0.67, 0.97, 1.07, 1.33, 2.18, 3.42]) {
    const out = formatDryGrainPractical(val, 240);
    assert.doesNotMatch(out, /\d\.\d+/, `unexpected raw decimal for ${val}: ${out}`);
  }
});

test("localized unit labels prevent English cup/cups/tbsp leaks across all 7 locales", () => {
  for (const loc of LOCALES) {
    const dict = JSON.parse(fs.readFileSync(path.join(I18N_DIR, `${loc}.json`), "utf8"));
    const units = {
      cup: dict["setup.cupSingular"],
      cups: dict["setup.cupPlural"],
      tbsp: dict["info.cupSize.tbspUnit"]
    };
    const waterClean = formatWaterMeasurement(7.5, 180, units);
    assert.equal(waterClean.heroUnit, units.cups, `${loc} water hero unit`);
    const breakdown = formatPracticalBreakdown(255, 240, units);
    assert.ok(breakdown.includes(units.cup), `${loc} breakdown must include ${units.cup}: ${breakdown}`);
    assert.ok(breakdown.includes(units.tbsp), `${loc} breakdown must include ${units.tbsp}: ${breakdown}`);
    if (loc !== "en") {
      assert.notEqual(units.tbsp, "tbsp", `${loc} must localize info.cupSize.tbspUnit`);
      assert.doesNotMatch(`${waterClean.heroValue} ${waterClean.heroUnit}`, /\bcups?\b/i);
      assert.doesNotMatch(breakdown, /\bcups?\b|\btbsp\b/i, `${loc} leaked English unit: ${breakdown}`);
    }
  }
});

test("7-locale key/placeholder parity and v1.0.6 polish strings", () => {
  const en = JSON.parse(fs.readFileSync(path.join(I18N_DIR, "en.json"), "utf8"));
  const enKeys = Object.keys(en).sort();
  const placeholderRe = /\{[a-zA-Z0-9_]+\}/g;

  assert.equal(en["setup.badgeInfo"], "Safety");
  assert.equal(en["cm.confirmSkipBtn"], "Skip Stage");
  assert.equal(en["setup.resumeCooking"], "Resume Cooking");
  assert.equal(en["setup.openTimer"], "Open Timer");
  assert.equal(en["setup.sessionDone"], "Done · Ready to serve");
  assert.equal(en["cm.whistleSubWait"], "Waiting for first whistle");
  assert.equal(en["cm.whistleRestartBtn"], "Restart from first whistle");
  assert.match(en["grain.rajma-kidney-beans.stage2Hint"], /100°C/);
  assert.match(en["grain.rajma-kidney-beans.stage2Hint"], /30 min/);
  assert.doesNotMatch(en["notes.placeholder"], /10 ml|3 whistles/i);

  for (const loc of LOCALES) {
    const dict = JSON.parse(fs.readFileSync(path.join(I18N_DIR, `${loc}.json`), "utf8"));
    const keys = Object.keys(dict).sort();
    assert.deepEqual(keys, enKeys, `key parity mismatch for ${loc}`);
    for (const k of enKeys) {
      const enPh = (String(en[k]).match(placeholderRe) || []).sort();
      const locPh = (String(dict[k]).match(placeholderRe) || []).sort();
      assert.deepEqual(locPh, enPh, `placeholder mismatch for ${loc}.${k}`);
    }
    if (loc === "ja") {
      assert.equal(dict["setup.sessionDone"], "できあがり");
    }
    assert.doesNotMatch(dict["cm.whistleHintAnchored"], /\([^)]*\{whistles\}[^)]*\)/, `${loc} nested parens in whistleHintAnchored`);
    assert.doesNotMatch(dict["grain.rajma-kidney-beans.safetyNote"], /70\s*min/, `${loc} hardcoded 70 min in Rajma safetyNote`);
    assert.match(dict["grain.rajma-kidney-beans.safetyNote"], /~1 hr 10 min/, `${loc} missing ~1 hr 10 min in Rajma safetyNote`);
    assert.doesNotMatch(dict["grain.rajma-kidney-beans.tip.open_pot"], /70\s*min/, `${loc} hardcoded 70 min in Rajma Open Pot tip`);
  }
});

test("app.js wires v1.0.6 polish behaviors (boil override, hr/min tweak readout, Done cleanup, whistle header sync)", () => {
  const appSource = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  assert.match(appSource, /grain\.\$\{timerGrain\.id\}\.stage2Hint/);
  assert.match(appSource, /formatCookEstimate\(eff\.cookMinutes\)/);
  assert.match(appSource, /el\.cmAddMinuteBtn\.hidden = whistleCounterMode \|\| Boolean\(t\.allDone\)/);
  assert.match(appSource, /el\.cmSkipBtn\.hidden = Boolean\(t\.allDone\)/);
  assert.match(appSource, /const showWhistlesInHeader = effCook\.isWhistle && t\.cookMode !== "timer"/);
  assert.match(appSource, /formatDryGrainRoundedLocalized\(batch\.dryCups, cupStandard\.ml\)/);
  assert.match(appSource, /if \(el\.setupQuoteBanner\) \{\s*el\.setupQuoteBanner\.hidden = showingSafetyCard;/);
  // Final v1.0.6 audit checks
  assert.match(appSource, /if \(engaged && timerGrainForCta && !isMiniBarActive\)/);
  assert.match(appSource, /wetHandRow\.classList\.add\("cm-wet-hand-actions-single"\)/);
  assert.match(appSource, /function formatInlineWhistles\(/);
  assert.doesNotMatch(appSource, /switchToOpenPotBtn/);
});

test("index.html and styles.css implement balanced Setup layout, 3-column stage strip, and wider gram pills", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  assert.match(html, /class="timing-meta timing-stage-strip"/);
  assert.match(html, /id="setupMiddleZone"/);
  assert.match(html, /id="setupQuoteBanner"/);
  assert.match(html, /id="setupSessionStatus"/);
  assert.match(html, /id="setupCtaAnchor"/);
  assert.doesNotMatch(html, /id="switchToOpenPotBtn"/);
  assert.match(css, /\.app-main\s*\{[^}]*flex:\s*1 0 auto;/s);
  assert.match(css, /\.cup-dial-pill\[data-mode="g"\]\s*\{[^}]*min-width:\s*3\.45rem;/s);
  assert.match(css, /--dial-chevron-slot:\s*1\.35rem;/);
  assert.match(css, /margin-inline:\s*var\(--dial-chevron-slot\);/);
  assert.match(css, /\.cm-wet-hand-actions\.cm-wet-hand-actions-single\s*\{[^}]*grid-template-columns:\s*1fr;/s);
  assert.match(css, /--cm-dot-off:\s*rgba\(255,\s*255,\s*255,\s*0\.24\)/);
  const ml = JSON.parse(fs.readFileSync(path.join(I18N_DIR, "ml.json"), "utf8"));
  assert.doesNotMatch(ml["info.ratio.body"], /\{vessel\}-ൽ/);
  assert.match(ml["grain.rajma-kidney-beans.safetyNote"], /തുറന്ന പാത്ര ഏകദേശ സമയം/);
  assert.doesNotMatch(ml["grain.rajma-kidney-beans.tip.pressure_cooker"], /6–12/);
});
