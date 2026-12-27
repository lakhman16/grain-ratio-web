"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const rootDir = path.resolve(__dirname, "..");
const htmlSource = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
const stylesSource = fs.readFileSync(path.join(rootDir, "styles.css"), "utf8");
const appSource = fs.readFileSync(path.join(rootDir, "app.js"), "utf8");
const grainsData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/grains.json"), "utf8"));
const measurementsApi = require("../measurements.js");

class FakeClassList {
  constructor() { this._set = new Set(); }
  add(c) { this._set.add(c); }
  remove(c) { this._set.delete(c); }
  contains(c) { return this._set.has(c); }
}

class FakeElement {
  constructor(tag = "div", id = "") {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.className = "";
    this.classList = new FakeClassList();
    this.dataset = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.children = [];
    this.parentNode = null;
    this.style = { setProperty() {}, removeProperty() {} };
    this.hidden =
      id === "cookingModeOverlay" ||
      id === "infoModal" ||
      id === "grainPickerModal" ||
      id === "notesSheetModal" ||
      id === "setupsModal";
    this.disabled = false;
    this.textContent = "";
    this.value = "";
    this.scrollLeft = 0;
    this.scrollWidth = 0;
    this.clientWidth = 360;
    this.offsetLeft = 0;
    this.offsetWidth = 80;
  }
  get innerHTML() { return this._innerHTML || ""; }
  set innerHTML(v) { this._innerHTML = String(v); if (v === "") this.children = []; }
  appendChild(ch) { ch.parentNode = this; this.children.push(ch); return ch; }
  append(...nodes) { for (const n of nodes) if (n && typeof n === "object") this.appendChild(n); }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  removeAttribute(k) { this.attributes.delete(k); }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener() {}
  dispatchEvent(ev) {
    for (const fn of this.listeners.get(ev.type) || []) fn(ev);
  }
  click() {
    if (this.disabled) return;
    this.dispatchEvent({ type: "click", target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} });
  }
  focus() {}
  closest() { return null; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
}

async function mountApp({ savedState = null, initialNow = 1_700_000_000_000 } = {}) {
  let nowMs = initialNow;
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [nowMs])); }
    static now() { return nowMs; }
  }

  const byId = new Map();
  const vibrateCalls = [];
  let wakeLockRequests = 0;
  let wakeLockReleases = 0;
  const storage = new Map();
  if (savedState) storage.set("grainratio_state_v1", JSON.stringify(savedState));

  const metaLight = new FakeElement("meta");
  metaLight.setAttribute("name", "theme-color");
  metaLight.setAttribute("media", "(prefers-color-scheme: light)");
  metaLight.setAttribute("content", "#F7F9F6");
  const metaDark = new FakeElement("meta");
  metaDark.setAttribute("name", "theme-color");
  metaDark.setAttribute("media", "(prefers-color-scheme: dark)");
  metaDark.setAttribute("content", "#111613");
  const metaThemeTags = [metaLight, metaDark];

  const doc = {
    documentElement: new FakeElement("html"),
    body: new FakeElement("body"),
    activeElement: null,
    hidden: false,
    visibilityState: "visible",
    fonts: { ready: Promise.resolve() },
    getElementById(id) {
      if (!byId.has(id)) byId.set(id, new FakeElement("div", id));
      return byId.get(id);
    },
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (t) => ({ textContent: String(t) }),
    createDocumentFragment: () => new FakeElement("fragment"),
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === 'meta[name="theme-color"]' ? metaThemeTags : []),
    addEventListener() {},
    removeEventListener() {},
  };

  for (const m of htmlSource.matchAll(/id="([^"]+)"/g)) {
    doc.getElementById(m[1]);
  }

  const win = {
    document: doc,
    location: { protocol: "https:", origin: "https://example.test", href: "https://example.test/" },
    innerWidth: 360,
    innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ fontSize: "16px", getPropertyValue: () => "" }),
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    history: { pushState() {}, back() {}, replaceState() {} },
    navigator: {
      vibrate: (ms) => { vibrateCalls.push(ms); return true; },
      wakeLock: {
        request: async () => {
          wakeLockRequests += 1;
          return {
            addEventListener() {},
            release: async () => { wakeLockReleases += 1; },
          };
        },
      },
    },
    localStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    fetch: async () => ({ ok: true, json: async () => JSON.parse(JSON.stringify(grainsData)) }),
    GrainRatioMeasurements: measurementsApi,
  };
  win.window = win;

  const ctx = vm.createContext({
    window: win,
    document: doc,
    navigator: win.navigator,
    localStorage: win.localStorage,
    fetch: win.fetch,
    history: win.history,
    console: { log() {}, warn() {}, error() {} },
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    setInterval: win.setInterval,
    clearInterval: win.clearInterval,
    Date: FakeDate,
    Math, JSON, Number, String, Boolean, Array, Object, Promise, Error, Map, Set, URL,
    Event: class { constructor(t) { this.type = t; } },
  });

  vm.runInContext(appSource, ctx, { filename: "app.js" });
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setImmediate(r));
  }

  return {
    doc,
    metaThemeTags,
    getEl: (id) => doc.getElementById(id),
    vibrateCalls,
    getWakeLockStats: () => ({ requests: wakeLockRequests, releases: wakeLockReleases }),
    storage,
  };
}

test("v1.1 setup screen keeps favorite star grouped with grain title, unified neutral badges, and zero external font/image bloat", () => {
  assert.match(htmlSource, /class="active-grain-title-row"[\s\S]*?id="selectedGrainName"[\s\S]*?id="selectedFavBtn"[\s\S]*?<\/div>/);
  assert.doesNotMatch(stylesSource, /data-severity="caution"/);
  assert.match(stylesSource, /\.pre-cook-safety-text\s*\{[^}]*min-height:\s*calc\(3 \* 1\.3em\);/s);
  assert.match(stylesSource, /\.nutrition-snapshot\s*\{[^}]*flex-direction:\s*row;/s);
  assert.doesNotMatch(htmlSource, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.doesNotMatch(stylesSource, /@font-face/);
});

test("v1.1 Nothing-style AMOLED Dot (matrix) timer renders dot-matrix SVG, 60-dot ring, red accent dot, uppercase stage label, and +1 min control", async () => {
  const app = await mountApp({ savedState: { theme: "matrix" } });

  assert.equal(app.doc.documentElement.getAttribute("data-theme"), "matrix");
  assert.ok(app.metaThemeTags.every((m) => m.getAttribute("content") === "#000000"));

  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cookingModeOverlay").hidden, false);
  assert.equal(app.getEl("cmDotRing").children.length, 60);
  assert.equal(app.getEl("cmDotMatrixDigits").children.length, 1);
  assert.equal(app.getEl("cmDotMatrixDigits").children[0].tagName, "SVG");
  assert.equal(app.getEl("cmActiveStageLabel").textContent, "Soak");
  assert.equal(app.getEl("cmAccentDot").dataset.active, "false");
  assert.equal(app.getEl("cmAddMinuteBtn").disabled, false);

  const initialDigits = app.getEl("cmTimerDigits").textContent;
  assert.equal(initialDigits, "20:00");

  // +1 min while paused
  app.getEl("cmAddMinuteBtn").click();
  assert.equal(app.getEl("cmTimerDigits").textContent, "21:00");

  // Start timer -> accent dot turns active, Wake Lock acquired automatically
  app.getEl("cmPrimaryBtn").click();
  await new Promise((r) => setImmediate(r));
  assert.equal(app.getEl("cmAccentDot").dataset.active, "true");
  assert.equal(app.getWakeLockStats().requests, 1);

  // +1 min while running
  app.getEl("cmAddMinuteBtn").click();
  assert.equal(app.getEl("cmTimerDigits").textContent, "22:00");

  // Pause -> Wake Lock released and accent dot deactivates
  app.getEl("cmPrimaryBtn").click();
  await new Promise((r) => setImmediate(r));
  assert.equal(app.getEl("cmAccentDot").dataset.active, "false");
  assert.equal(app.getWakeLockStats().releases, 1);

  // Start again, then exit Cooking Mode -> Wake Lock released cleanly
  app.getEl("cmPrimaryBtn").click();
  await new Promise((r) => setImmediate(r));
  assert.equal(app.getWakeLockStats().requests, 2);
  app.getEl("closeCookingModeBtn").click();
  await new Promise((r) => setImmediate(r));
  assert.equal(app.getWakeLockStats().releases, 2);
});

test("3-theme system cycles Light -> Dark -> AMOLED Dot -> Light, persists theme, updates meta theme-color, and scopes dot-matrix SVG strictly to matrix", async () => {
  const app = await mountApp({ savedState: { theme: "light" } });
  assert.equal(app.doc.documentElement.getAttribute("data-theme"), "light");
  assert.ok(app.metaThemeTags.every((m) => m.getAttribute("content") === "#F7F9F6"));
  assert.equal(app.getEl("themeToggle").getAttribute("aria-label"), "Switch to dark theme");

  // Light Cooking Mode uses standard timer (short-circuits dot-matrix SVG)
  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cmTimerDigits").textContent, "20:00");
  assert.equal(app.getEl("cmDotMatrixDigits").children.length, 0);
  app.getEl("cmAddMinuteBtn").click();
  assert.equal(app.getEl("cmTimerDigits").textContent, "21:00");
  assert.equal(app.getEl("cmDotMatrixDigits").children.length, 0);

  // Light -> Dark
  app.getEl("themeToggle").click();
  assert.equal(app.doc.documentElement.getAttribute("data-theme"), "dark");
  assert.ok(app.metaThemeTags.every((m) => m.getAttribute("content") === "#111613"));
  assert.equal(app.getEl("themeToggle").getAttribute("aria-label"), "Switch to AMOLED Dot theme");
  assert.equal(app.getEl("cmDotMatrixDigits").children.length, 0);
  assert.equal(JSON.parse(app.storage.get("grainratio_state_v1")).theme, "dark");

  // Dark -> AMOLED Dot (matrix) renders SVG live
  app.getEl("themeToggle").click();
  assert.equal(app.doc.documentElement.getAttribute("data-theme"), "matrix");
  assert.ok(app.metaThemeTags.every((m) => m.getAttribute("content") === "#000000"));
  assert.equal(app.getEl("themeToggle").getAttribute("aria-label"), "Switch to light theme");
  assert.equal(app.getEl("cmDotMatrixDigits").children.length, 1);
  assert.equal(app.getEl("cmDotMatrixDigits").children[0].tagName, "SVG");
  assert.equal(JSON.parse(app.storage.get("grainratio_state_v1")).theme, "matrix");

  // AMOLED Dot -> Light clears SVG and restores theme-color
  app.getEl("themeToggle").click();
  assert.equal(app.doc.documentElement.getAttribute("data-theme"), "light");
  assert.ok(app.metaThemeTags.every((m) => m.getAttribute("content") === "#F7F9F6"));
  assert.equal(app.getEl("cmDotMatrixDigits").children.length, 0);
  assert.equal(JSON.parse(app.storage.get("grainratio_state_v1")).theme, "light");

  // CSS strictly scopes AMOLED pure black, #D71921 accent, and dot-matrix visibility to data-theme="matrix"
  assert.match(stylesSource, /:root\[data-theme="matrix"\]\s*\{[^}]*--bg:\s*#000000;/s);
  assert.match(stylesSource, /:root\[data-theme="matrix"\]\s+\.cooking-mode-overlay\s*\{[^}]*--cm-bg:\s*#000000;[^}]*--cm-accent-red:\s*#d71921;/s);
  assert.match(stylesSource, /\.cooking-mode-overlay\s*\{[^}]*--cm-bg:\s*var\(--bg\);/s);
  assert.match(stylesSource, /\.cm-dot-matrix\s*\{[^}]*display:\s*none;/s);
  assert.match(stylesSource, /:root\[data-theme="matrix"\]\s+\.cooking-mode-overlay:not\(\.cm-a11y-mode\)\s+\.cm-dot-matrix\s*\{[^}]*display:\s*flex;/s);
  assert.match(stylesSource, /:root\[data-theme="matrix"\]\s+\.cooking-mode-overlay:not\(\.cm-a11y-mode\)\s+\.cm-digits\s*\{[^}]*position:\s*absolute;/s);
  assert.match(stylesSource, /:root\[data-theme="matrix"\]\s+\.notes-dock-tab,[\s\S]*?\.app-footer,[\s\S]*?\.picker-sheet\s*\{[^}]*border-bottom-style:\s*none;/s);
  assert.doesNotMatch(stylesSource, /prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{/);
  assert.match(htmlSource, /class="icon-matrix"/);
});

test("Quick Cook Steps preview uses existing data, opens How to cook & notes, and is height-gated cleanly", async () => {
  const app = await mountApp();

  assert.match(stylesSource, /\.quick-cook-preview\s*\{[^}]*display:\s*none;/s);
  assert.match(stylesSource, /@media\s*\(min-height:\s*840px\)\s*\{\s*\.quick-cook-preview\s*\{\s*display:\s*flex;/s);
  assert.match(stylesSource, /@media\s*\(max-height:\s*879px\)\s*\{[^}]*:root:is\(\[lang="ta"\],\s*\[lang="ml"\],\s*\[lang="hi"\],\s*\[lang="kn"\],\s*\[lang="te"\]\)\s+\.quick-cook-preview\s*\{\s*display:\s*none;/s);
  assert.match(stylesSource, /@media\s*\(max-height:\s*869px\)\s*\{\s*body\.mini-bar-visible\s+\.quick-cook-preview\s*\{\s*display:\s*none;/s);
  assert.match(stylesSource, /body\.a11y-layout\s+\.quick-cook-step-text\s*\{[^}]*white-space:\s*normal;/s);
  assert.match(stylesSource, /body\.a11y-layout\s+\.pre-cook-safety-text\s*\{[^}]*min-height:\s*0;/s);

  const preview = app.getEl("quickCookPreview");
  assert.equal(app.getEl("quickStepSoakLabel").textContent, "Soak");
  assert.match(app.getEl("quickStepSoakText").textContent, /Rinse 2–3×/);
  assert.equal(app.getEl("quickStepCookLabel").textContent, "Cook");
  assert.match(app.getEl("quickStepCookText").textContent, /2–3 whistles/);
  assert.equal(app.getEl("quickStepReleaseLabel").textContent, "Release");
  assert.match(app.getEl("quickStepReleaseText").textContent, /10 min/);

  // Tapping preview opens existing How to cook & notes modal
  assert.equal(app.getEl("notesSheetModal").hidden, true);
  preview.click();
  assert.equal(app.getEl("notesSheetModal").hidden, false);
  assert.equal(preview.getAttribute("aria-expanded"), "true");
  app.getEl("closeNotesSheetBtn").click();
  assert.equal(app.getEl("notesSheetModal").hidden, true);
  assert.equal(preview.getAttribute("aria-expanded"), "false");

  // Switching to Open Pot updates Release -> Rest and keeps preview in sync
  const openPotBtn = app.getEl("vesselFilters").children.find((b) => b.textContent === "Open Pot");
  assert.ok(openPotBtn);
  openPotBtn.click();
  assert.equal(app.getEl("quickStepReleaseLabel").textContent, "Rest");
});

test("v1.1 triggers light 10ms haptic pulse on vessel switch, cup size switch, and Start/Pause", async () => {
  const app = await mountApp();

  const vesselBtns = app.getEl("vesselFilters").children;
  const instantPotBtn = vesselBtns.find((b) => b.textContent === "Instant Pot");
  assert.ok(instantPotBtn);
  instantPotBtn.click();

  const cupStdBtns = app.getEl("cupStandardSwitcher").children;
  assert.ok(cupStdBtns.length >= 2);
  cupStdBtns[1].click();

  app.getEl("openCookingModeBtn").click();
  app.getEl("cmPrimaryBtn").click();

  assert.ok(app.vibrateCalls.length >= 4);
  assert.ok(app.vibrateCalls.every((ms) => ms === 10), `Expected all haptic pulses to be 10ms, got ${app.vibrateCalls}`);
});
