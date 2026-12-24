"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const rootDir = path.resolve(__dirname, "..");
const appSource = fs.readFileSync(path.join(rootDir, "app.js"), "utf8");
const stylesSource = fs.readFileSync(path.join(rootDir, "styles.css"), "utf8");
const htmlSource = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");

test("toggle pills clearly show Screen off when inactive on both Stage Timer and Cooking Mode", () => {
  assert.match(htmlSource, /id="wakeLockToggleLabel">Screen off<\/span>/);
  assert.match(htmlSource, /id="cmWakeLockLabel">Screen off<\/span>/);
  assert.match(appSource, /const pillText = state\.keepAwake \? "Screen on" : "Screen off";/);
});

test("grain thumbnails use transparent SVGs with muted dark olive/charcoal surface in dark mode", () => {
  const dir = path.join(rootDir, "assets", "grains");
  const svgs = fs.readdirSync(dir).filter((f) => f.endsWith(".svg"));
  assert.equal(svgs.length, 16);
  for (const file of svgs) {
    const svg = fs.readFileSync(path.join(dir, file), "utf8");
    assert.doesNotMatch(
      svg,
      /<rect width="120" height="120" rx="24" fill=/,
      `${file} should not bake an opaque light background rect`
    );
  }
  const darkMatches = stylesSource.match(/--grain-thumb-bg:\s*#2a352e;/g) || [];
  assert.equal(darkMatches.length, 2, "expected --grain-thumb-bg in both dark theme blocks");
  assert.match(stylesSource, /\.grain-thumb\s*\{[^}]*--grain-thumb-bg/s);
  assert.match(appSource, /setProperty\("--thumb-light-bg"/);
});

test("CSS polish applies textarea resize:none, visible disabled steppers, balanced hints, Stage wording, and picker safe-area clearance", () => {
  assert.match(stylesSource, /\.personal-note-input\s*\{[^}]*resize:\s*none;/s);
  assert.match(
    stylesSource,
    /\.step-btn:disabled\s*\{[^}]*background:\s*var\(--surface-inset\);[^}]*border-color:\s*var\(--border\);/s
  );
  assert.match(stylesSource, /\.stage-hint\s*\{[^}]*text-wrap:\s*balance;/s);
  assert.match(
    stylesSource,
    /\.picker-list-wrap\s*\{[^}]*padding:\s*12px 16px calc\(24px \+ env\(safe-area-inset-bottom\)\);/s
  );
  assert.match(appSource, /Stage \$\{idx \+ 1\}/);
  assert.doesNotMatch(appSource, /Step \$\{idx \+ 1\}/);
});
