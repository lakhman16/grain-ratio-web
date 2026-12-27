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
const swSource = fs.readFileSync(path.join(rootDir, "sw.js"), "utf8");
const grainsData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/grains.json"), "utf8"));
const measurementsApi = require("../measurements.js");

const LOCALES = ["en", "ta", "ml", "hi"];
const localeDicts = Object.fromEntries(
  LOCALES.map((code) => [
    code,
    JSON.parse(fs.readFileSync(path.join(rootDir, "data", "i18n", `${code}.json`), "utf8")),
  ])
);

function extractTokens(str) {
  return [...String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join(",");
}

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
    this.hidden = ["cookingModeOverlay", "infoModal", "grainPickerModal", "notesSheetModal", "setupsModal", "langModal"].includes(id);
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

async function mountI18nApp({ savedLang = null, navLanguage = "en-US", overrideDicts = null } = {}) {
  const byId = new Map();
  const storage = new Map();
  if (savedLang) storage.set("graincue_lang_v1", savedLang);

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
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };

  for (const m of htmlSource.matchAll(/id="([^"]+)"/g)) {
    doc.getElementById(m[1]);
  }

  const dicts = overrideDicts || localeDicts;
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
      language: navLanguage,
      languages: [navLanguage],
      vibrate: () => true,
    },
    localStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    fetch: async (url) => {
      const m = String(url).match(/data\/i18n\/([a-z]+)\.json/);
      if (m && dicts[m[1]]) {
        return { ok: true, json: async () => JSON.parse(JSON.stringify(dicts[m[1]])) };
      }
      if (String(url).includes("grains.json")) {
        return { ok: true, json: async () => JSON.parse(JSON.stringify(grainsData)) };
      }
      return { ok: false, json: async () => ({}) };
    },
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
    Date, Math, JSON, Number, String, Boolean, Array, Object, Promise, Error, Map, Set, URL,
    Event: class { constructor(t) { this.type = t; } },
  });

  vm.runInContext(appSource, ctx, { filename: "app.js" });
  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setImmediate(r));
  }

  return { doc, storage, getEl: (id) => doc.getElementById(id) };
}

test("All Batch 1 locale JSONs have valid syntax, 100% key parity, matching placeholders, and are precached in sw.js v25", () => {
  const enKeys = Object.keys(localeDicts.en).sort();
  assert.ok(enKeys.length >= 300, `Expected full translation dictionary, got ${enKeys.length}`);

  for (const code of LOCALES) {
    const dict = localeDicts[code];
    assert.equal(dict["meta.locale"], code);
    const keys = Object.keys(dict).sort();
    assert.deepEqual(keys, enKeys, `${code}.json must match en.json key set exactly`);

    for (const key of enKeys) {
      assert.equal(typeof dict[key], "string", `${code}.${key} must be a string`);
      assert.ok(dict[key].trim().length > 0, `${code}.${key} must be non-empty`);
      assert.equal(
        extractTokens(dict[key]),
        extractTokens(localeDicts.en[key]),
        `Placeholder mismatch in ${code}.${key}`
      );
    }

    assert.match(swSource, new RegExp(`"\\./data/i18n/${code}\\.json"`));
  }

  assert.match(swSource, /const CACHE_NAME = "grain-ratio-v25";/);
});

test("Language picker persists choice in localStorage, updates document lang, translates UI, and falls back to en for missing keys", async () => {
  // Navigator language auto-detection (Tamil)
  const taAuto = await mountI18nApp({ navLanguage: "ta-IN" });
  assert.equal(taAuto.doc.documentElement.lang, "ta");
  assert.equal(taAuto.getEl("langToggleLabel").textContent, "அ");
  assert.equal(taAuto.getEl("preCookSafetyBadge").textContent, "தகவல்");

  // Saved locale overrides navigator.language
  const mlSaved = await mountI18nApp({ savedLang: "ml", navLanguage: "hi-IN" });
  assert.equal(mlSaved.doc.documentElement.lang, "ml");
  assert.equal(mlSaved.getEl("langToggleLabel").textContent, "അ");
  assert.equal(mlSaved.getEl("openCookingModeLabel").textContent, "പാചകം തുടങ്ങുക");

  // Switching via #langModal updates lang, localStorage, and UI live
  mlSaved.getEl("langToggleBtn").click();
  assert.equal(mlSaved.getEl("langModal").hidden, false);
  const langButtons = mlSaved.getEl("langList").children;
  assert.equal(langButtons.length, 4);
  const hiBtn = langButtons.find((b) => b.getAttribute("lang") === "hi");
  assert.ok(hiBtn);
  hiBtn.click();
  for (let i = 0; i < 8; i += 1) await new Promise((r) => setImmediate(r));
  assert.equal(mlSaved.doc.documentElement.lang, "hi");
  assert.equal(mlSaved.storage.get("graincue_lang_v1"), "hi");
  assert.equal(mlSaved.getEl("langToggleLabel").textContent, "अ");
  assert.equal(mlSaved.getEl("openCookingModeLabel").textContent, "पकाना शुरू करें");
  assert.equal(mlSaved.getEl("langModal").hidden, true);

  // Missing key in active locale falls back cleanly to en (never raw key / undefined)
  const partialDicts = {
    en: localeDicts.en,
    hi: { ...localeDicts.hi },
  };
  delete partialDicts.hi["setup.startCooking"];
  const fallbackApp = await mountI18nApp({ savedLang: "hi", overrideDicts: partialDicts });
  assert.equal(fallbackApp.getEl("openCookingModeLabel").textContent, "Start Cooking");
});

test("AMOLED Dot monochrome logo, brighter #cmAccentDot pulse floor, and Indic safeguards are properly scoped", () => {
  assert.match(stylesSource, /@keyframes cm-red-dot-pulse\s*\{[\s\S]*?50%\s*\{[^}]*opacity:\s*0\.5;/);
  assert.match(stylesSource, /:root\[data-theme="matrix"\]\s+\.brand-mark\s+svg\s*\{[^}]*grayscale\(1\)/s);
  assert.match(stylesSource, /:root:is\(\[lang="ta"\],\s*\[lang="ml"\],\s*\[lang="hi"\]\)\s+body\s*\{[^}]*line-height:\s*1\.5;/s);
  assert.match(stylesSource, /:root\[data-theme="matrix"\]\s+\.lang-option-btn\[aria-checked="true"\]\s*\{[^}]*border-color:\s*#d71921;/s);
  assert.match(htmlSource, /id="langToggleBtn"/);
  assert.match(htmlSource, /id="langModal"/);
});
