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

const LOCALES = ["en", "ta", "ml", "hi", "kn", "te", "ja"];
const EXPECTED_SHORT_LABELS = {
  en: "EN",
  ta: "அ",
  ml: "അ",
  hi: "अ",
  kn: "ಕ",
  te: "తె",
  ja: "あ",
};
const SCRIPT_RANGES = {
  ta: /[\u0B80-\u0BFF]/,
  ml: /[\u0D00-\u0D7F]/,
  hi: /[\u0900-\u097F]/,
  kn: /[\u0C80-\u0CFF]/,
  te: /[\u0C00-\u0C7F]/,
  ja: /[\u3040-\u30FF\u4E00-\u9FFF]/,
};
const localeRaw = Object.fromEntries(
  LOCALES.map((code) => [
    code,
    fs.readFileSync(path.join(rootDir, "data", "i18n", `${code}.json`), "utf8"),
  ])
);
const localeDicts = Object.fromEntries(
  LOCALES.map((code) => [code, JSON.parse(localeRaw[code])])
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
    this.hidden = ["cookingModeOverlay", "infoModal", "grainPickerModal", "notesSheetModal", "setupsModal", "langModal", "whistlePrivacyModal", "customGrainModal"].includes(id);
    this.disabled = false;
    this._textContent = "";
    this.value = "";
    this.scrollLeft = 0;
    this.scrollWidth = 0;
    this.clientWidth = 360;
    this.offsetLeft = 0;
    this.offsetWidth = 80;
  }
  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map((c) => c.textContent || "").join("");
  }
  set textContent(v) {
    this._textContent = String(v);
    if (this.children.length > 0) this.children = [];
  }
  get innerHTML() { return this._innerHTML || ""; }
  set innerHTML(v) { this._innerHTML = String(v); if (v === "") { this.children = []; this._textContent = ""; } }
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

async function mountI18nApp({
  savedLang = null,
  navLanguage = "en-US",
  overrideDicts = null,
  capacitorPlugins = null,
  initialState = null,
} = {}) {
  const byId = new Map();
  const storage = new Map();
  if (savedLang) storage.set("graincue_lang_v1", savedLang);
  if (initialState) storage.set("grainratio_state_v1", JSON.stringify(initialState));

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
  // Register info trigger buttons with dataset.infoTopic
  const infoButtons = ["cup-size", "ratio", "soak"].map((topic) => {
    const b = new FakeElement("button", `infoBtn_${topic}`);
    b.dataset.infoTopic = topic;
    return b;
  });
  doc.querySelectorAll = (sel) => (sel.includes("[data-info-topic]") ? infoButtons : []);

  const dicts = overrideDicts || localeDicts;
  let copiedText = "";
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
      clipboard: { writeText: async (text) => { copiedText = String(text); } },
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
  if (capacitorPlugins) {
    win.Capacitor = {
      isNativePlatform: () => true,
      Plugins: capacitorPlugins,
    };
  }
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
  for (let i = 0; i < 14; i += 1) {
    await new Promise((r) => setImmediate(r));
  }

  return {
    doc,
    storage,
    infoButtons,
    getCopiedText: () => copiedText,
    getEl: (id) => doc.getElementById(id),
    async switchLang(code) {
      doc.getElementById("langToggleBtn").click();
      const btn = doc.getElementById("langList").children.find((b) => b.getAttribute("lang") === code);
      assert.ok(btn, `Missing lang button for ${code}`);
      btn.click();
      for (let i = 0; i < 10; i += 1) await new Promise((r) => setImmediate(r));
    },
  };
}

test("All 7 locale JSONs have valid syntax, zero duplicate keys, 100% key/placeholder parity, zero wrong-script chars, and are precached in sw.js v26", () => {
  const enKeys = Object.keys(localeDicts.en).sort();
  assert.ok(enKeys.length >= 500, `Expected full translation dictionary, got ${enKeys.length}`);

  for (const code of LOCALES) {
    const raw = localeRaw[code];
    const keyMatches = [...raw.matchAll(/^\s*"([^"]+)"\s*:/gm)].map((m) => m[1]);
    assert.equal(keyMatches.length, new Set(keyMatches).size, `Duplicate JSON key found in ${code}.json`);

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
      if (code !== "en") {
        for (const [otherCode, re] of Object.entries(SCRIPT_RANGES)) {
          if (otherCode === code) continue;
          assert.equal(
            re.test(dict[key]),
            false,
            `Wrong-script (${otherCode}) character in ${code}.${key}: ${dict[key]}`
          );
        }
      }
    }

    assert.match(swSource, new RegExp(`"\\./data/i18n/${code}\\.json"`));
  }

  assert.match(swSource, /const CACHE_NAME = "grain-ratio-v33";/);
});

test("All 7 locales cover 100% of 26 grains, filter categories, 5 batters, and Batter UI keys", () => {
  const battersData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/batters.json"), "utf8"));
  const requiredKeys = [
    "app.modeCook",
    "app.modeBatter",
    "setups.title",
    "setups.reasonBatterMissing",
    "setups.unknownBatter",
    "batter.modeGrams",
    "batter.dryMixWeight",
    "batter.grinder",
    "batter.wetGrinder",
    "batter.mixer",
    "batter.roomTemp",
    "batter.tempWarm",
    "batter.tempMild",
    "batter.tempCool",
    "batter.scaledIngredients",
    "batter.grindingWater",
    "batter.copyAria",
    "batter.stageSoak",
    "batter.stageGrind",
    "batter.stageFerment",
    "batter.stageRest",
    "batter.unitHr",
    "batter.unitTsp",
    "batter.classic-idli.ingNote.fenugreek.wet_grinder",
    "batter.classic-idli.ingNote.fenugreek.mixer",
    "notes.helperText",
    "notes.savedShort",
    "notes.clearedShort",
    "setups.empty",
    "batter.pickerCount",
    "batter.pickerCountOne",
    "batter.today",
    "batter.tomorrow",
    "batter.readyEstimate",
    "batter.startTimer",
    "batter.resumeTimer",
    "batter.notesTitle",
    "batter.notePlaceholder",
    "batter.pickerTitle",
    "batter.pickerTagFerment",
    "batter.pickerTagRest",
    "batter.pickerTagInstant",
    "batter.startGrind",
    "batter.finish",
    "batter.readyPrefix",
    "batter.estYieldLabel",
    "batter.carbsFiberNote"
  ];

  for (const cat of grainsData.meta.categories) {
    requiredKeys.push(`category.${cat.id}`);
  }
  for (const grain of grainsData.grains) {
    requiredKeys.push(
      `grain.${grain.id}.name`,
      `grain.${grain.id}.subtitle`,
      `grain.${grain.id}.soakNote`,
      `grain.${grain.id}.textureNote`
    );
    if (grain.safetyNote) requiredKeys.push(`grain.${grain.id}.safetyNote`);
    for (const vid of ["pressure_cooker", "rice_cooker", "instant_pot", "open_pot"]) {
      requiredKeys.push(`grain.${grain.id}.tip.${vid}`);
    }
  }
  for (const batter of battersData.batters) {
    requiredKeys.push(
      `batter.${batter.id}.name`,
      `batter.${batter.id}.subtitle`,
      `batter.${batter.id}.grindCue`,
      `batter.${batter.id}.safetyNote`,
      `batter.${batter.id}.stageHint.0`,
      `batter.${batter.id}.stageHint.1`,
      `batter.${batter.id}.stageHint.2`,
      `batter.${batter.id}.yieldUnit`,
      `batter.${batter.id}.yieldUnitSingular`
    );
    if (batter.supportsGrinderToggle && batter.ratioLabels) {
      for (const gKey of Object.keys(batter.ratioLabels)) {
        requiredKeys.push(`batter.${batter.id}.ratioLabel.${gKey}`);
      }
    } else if (batter.ratioLabel) {
      requiredKeys.push(`batter.${batter.id}.ratioLabel`);
    }
  }
  for (let i = 0; i < battersData.meta.fermentationTips.length; i += 1) {
    requiredKeys.push(`batter.tip.${i}`);
  }

  for (const code of LOCALES) {
    const dict = localeDicts[code];
    for (const key of requiredKeys) {
      assert.ok(typeof dict[key] === "string" && dict[key].trim().length > 0, `Missing ${code}.${key}`);
    }
  }
});

test("Language picker lists all 7 languages, persists choice, uses requested short labels, and falls back to en", async () => {
  const app = await mountI18nApp({ navLanguage: "kn-IN" });
  assert.equal(app.doc.documentElement.lang, "kn");
  assert.equal(app.getEl("langToggleLabel").textContent, "ಕ");

  app.getEl("langToggleBtn").click();
  assert.equal(app.getEl("langModal").hidden, false);
  const langButtons = app.getEl("langList").children;
  assert.equal(langButtons.length, 7);

  for (const code of LOCALES) {
    await app.switchLang(code);
    assert.equal(app.doc.documentElement.lang, code);
    assert.equal(app.storage.get("graincue_lang_v1"), code);
    assert.equal(app.getEl("langToggleLabel").textContent, EXPECTED_SHORT_LABELS[code]);
    assert.equal(app.getEl("langModal").hidden, true);
  }

  // Missing key in active locale falls back cleanly to en
  const partialDicts = {
    en: localeDicts.en,
    ja: { ...localeDicts.ja },
  };
  delete partialDicts.ja["setup.startCooking"];
  const fallbackApp = await mountI18nApp({ savedLang: "ja", overrideDicts: partialDicts });
  assert.equal(fallbackApp.getEl("openCookingModeLabel").textContent, "Start Cooking");
});

test("All three (i) info sheets, mismatch banner, Copy output, and vessel tips are localized with zero (estimate) leak", async () => {
  // Check trimmed 1-sentence English cup-size intro
  assert.equal(
    localeDicts.en["info.cupSize.intro"],
    "Match the cup you actually scoop with so ml and grams stay accurate."
  );

  // Non-English pressure-cooker notes templates never leak English "(estimate)"
  for (const code of ["ta", "ml", "hi", "kn", "te", "ja"]) {
    assert.doesNotMatch(localeDicts[code]["notes.tipWithWhistlesPressure"], /\(estimate\)/i);
  }

  const endTimeMs = Date.now() + 20 * 60 * 1000;
  const app = await mountI18nApp({
    savedLang: "ml",
    initialState: {
      grainId: "aged-basmati",
      vessel: "pressure_cooker",
      cups: 1,
      cupStandardId: "metric_200",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 0,
        durationMs: 20 * 60 * 1000,
        remainingMs: 12 * 60 * 1000,
        running: false,
        endTimeMs: null,
        completedStages: [false, false, false],
        awaitingNext: false,
        allDone: false,
        alarmRinging: false,
        whistleConfirmed: false,
      },
    },
  });

  // Zero English "(estimate)" leak in Cooking Notes vessel tip
  assert.doesNotMatch(app.getEl("vesselTipText").textContent, /\(estimate\)/i);

  // Active-timer mismatch banner uses localized grain and vessel names
  assert.doesNotMatch(app.getEl("timerLockText").textContent, /Active timer|Calculator:/);
  assert.match(app.getEl("timerLockText").textContent, /സോന മസൂരി|കാൽക്കുലേറ്റർ/);

  // Object-first SOV active-timer Setup CTA
  assert.equal(
    app.getEl("openCookingModeLabel").textContent,
    localeDicts.ml["setup.openActiveGrain"].replace("{grain}", localeDicts.ml["grain.sona-masoori-ponni.name"])
  );

  // Paused resume CTA uses unambiguous natural phrasing
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "കുതിർക്കൽ തുടരുക");

  // All 3 (i) info sheets localize cleanly
  for (const btn of app.infoButtons) {
    btn.click();
    assert.equal(app.getEl("infoModal").hidden, false);
    const bodyText = app.getEl("infoModalBody").textContent;
    assert.doesNotMatch(bodyText, /How many cups\?|Size of your cup|Switching cooking methods|Soaking softens/);
  }

  // Copy output uses active locale (no English Method:/Water:/Stages:)
  app.getEl("copyRatioBtn").click();
  await new Promise((r) => setImmediate(r));
  const copied = app.getCopiedText();
  assert.ok(copied.length > 20);
  assert.doesNotMatch(copied, /^Method:|^Water:|^Stages:/m);

  // Verify timer running with live notification re-sync preserves exact endTimeMs on language switch
  const startCalls = [];
  const liveApp = await mountI18nApp({
    savedLang: "en",
    capacitorPlugins: {
      LiveTimer: {
        start: async (payload) => { startCalls.push(payload); return { started: true, alarmScheduled: true, exactAlarm: true }; },
        stop: async () => {},
        getNativeState: async () => ({ state: "RUNNING", stageIndex: 0, endTimeMs, enableAlarm: true }),
      },
      LocalNotifications: {
        checkPermissions: async () => ({ display: "granted" }),
        requestPermissions: async () => ({ display: "granted" }),
        createChannel: async () => {},
        schedule: async () => {},
        cancel: async () => {},
      },
    },
    initialState: {
      grainId: "sona-masoori-ponni",
      vessel: "pressure_cooker",
      cups: 1,
      cupStandardId: "standard_240",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 0,
        durationMs: 20 * 60 * 1000,
        remainingMs: 20 * 60 * 1000,
        running: true,
        endTimeMs,
        completedStages: [false, false, false],
        awaitingNext: false,
        allDone: false,
        alarmRinging: false,
        whistleConfirmed: false,
      },
    },
  });

  startCalls.length = 0;
  await liveApp.switchLang("ja");
  assert.ok(startCalls.length >= 1, "Expected LiveTimer.start re-sync on language switch");
  const jaPayload = startCalls[startCalls.length - 1];
  assert.equal(jaPayload.endTimeMs, endTimeMs, "Re-sync must preserve exact endTimeMs");
  assert.match(jaPayload.title, /ソナマスリ/);
  assert.match(jaPayload.body, /圧力鍋/);
  assert.doesNotMatch(jaPayload.body, /Tap to return/);
  assert.equal(jaPayload.dismissLabel, localeDicts.ja["notif.dismissAction"]);

  await liveApp.switchLang("kn");
  const knPayload = startCalls[startCalls.length - 1];
  assert.equal(knPayload.endTimeMs, endTimeMs);
  assert.match(knPayload.title, /ಸೋನಾ ಮಸೂರಿ/);
  assert.match(knPayload.body, /ಟೈಮರ್‌ಗೆ ಮರಳಲು/);
});

test("SOV CTA templates, unambiguous resume phrasing, and Noto Sans CSS safeguards cover all 7 scripts", () => {
  // Object-first active-timer CTA across all 6 non-English locales
  for (const code of ["ta", "ml", "hi", "kn", "te", "ja"]) {
    assert.ok(
      localeDicts[code]["setup.openActiveGrain"].startsWith("{grain}"),
      `Expected object-first {grain} template in ${code}`
    );
  }
  assert.equal(localeDicts.ta["cm.resumeSoak"], "ஊறவைப்பதைத் தொடர்");
  assert.equal(localeDicts.ml["cm.resumeSoak"], "കുതിർക്കൽ തുടരുക");
  assert.equal(localeDicts.hi["cm.resumeSoak"], "भिगोना जारी रखें");
  assert.doesNotMatch(localeDicts.hi["cm.resumeStage"], /फिर चलाएं/);
  assert.equal(localeDicts.ja["cm.resumeSoak"], "浸水を再開");

  // Android Noto Sans CSS safeguards
  assert.match(stylesSource, /@keyframes cm-red-dot-pulse\s*\{[\s\S]*?50%\s*\{[^}]*opacity:\s*0\.5;/);
  assert.match(stylesSource, /:root\[data-theme="matrix"\]\s+\.brand-mark\s+svg\s*\{[^}]*grayscale\(1\)/s);
  assert.match(
    stylesSource,
    /:root:is\(\[lang="ta"\],\s*\[lang="ml"\],\s*\[lang="hi"\],\s*\[lang="kn"\],\s*\[lang="te"\]\)\s+body\s*\{[^}]*line-height:\s*1\.55;/s
  );
  assert.match(
    stylesSource,
    /:root:is\(\[lang="ta"\],\s*\[lang="ml"\],\s*\[lang="hi"\],\s*\[lang="kn"\],\s*\[lang="te"\]\)\s+\.stage-tab-step\s*\{[^}]*overflow:\s*visible;/s
  );
  assert.match(stylesSource, /\.stage-tab-time\s*\{[^}]*margin-top:\s*auto;/s);
  assert.match(stylesSource, /:root\[lang="ta"\]\s+\.vessel-btn\s*\{/);
  assert.match(
    stylesSource,
    /:root:is\(\[lang="ta"\],\s*\[lang="ml"\],\s*\[lang="hi"\],\s*\[lang="kn"\],\s*\[lang="te"\],\s*\[lang="ja"\]\)\s+\.seg-sub\s*\{[^}]*font-size:\s*0\.72rem;/s
  );
  assert.doesNotMatch(stylesSource, /@media \(max-height: 879px\)/);
  assert.doesNotMatch(stylesSource, /@media \(max-height: 869px\)/);
  assert.doesNotMatch(htmlSource, /data-icon="info"/);
  assert.doesNotMatch(htmlSource, /quickSteps\.fullNotes/);
  assert.equal(localeDicts.ml["dock.notesTitle"], "പാചക രീതി & കുറിപ്പ്");
  assert.equal(localeDicts.ja["cm.alarmOn"], "アラームオン");
  assert.equal(localeDicts.ja["cm.alarmOff"], "アラームオフ");
  assert.ok(localeDicts.ta["vessel.pressure_cooker.safetyNote"].endsWith("."));
  assert.equal(localeDicts.ta["picker.favorites"], "பிடித்தவை");
  assert.equal(localeDicts.ja["cm.startSoak"], "浸水を開始");
  assert.match(stylesSource, /\.lang-list\s*\{[^}]*overflow-y:\s*auto;/s);
  assert.match(stylesSource, /:root\[lang="ja"\]\s+body\s*\{[^}]*line-height:\s*1\.5;/s);
  assert.match(stylesSource, /:root\[data-theme="matrix"\]\s+\.lang-option-btn\[aria-checked="true"\]\s*\{[^}]*border-color:\s*#d71921;/s);
  assert.match(htmlSource, /id="langToggleBtn"/);
  assert.match(htmlSource, /id="langModal"/);
});

test("All 7 locales include 100% parity for Texture toggle and Custom Ratios keys", () => {
  const requiredNewKeys = [
    "texture.label",
    "texture.firm",
    "texture.standard",
    "texture.soft",
    "texture.aria",
    "texture.copyLine",
    "texture.ratioNote",
    "custom.badge",
    "custom.subtitle",
    "custom.addBtn",
    "custom.addAria",
    "custom.duplicateBtn",
    "custom.editBtn",
    "custom.editAria",
    "custom.modalCreateTitle",
    "custom.modalEditTitle",
    "custom.closeAria",
    "custom.fieldName",
    "custom.namePlaceholder",
    "custom.fieldCategory",
    "custom.fieldWaterRatio",
    "custom.fieldSoak",
    "custom.unitMin",
    "custom.unitHr",
    "custom.fieldTimingWhistles",
    "custom.fieldTimingMinutes",
    "custom.fieldRelease",
    "custom.save",
    "custom.cancel",
    "custom.delete",
    "custom.deleteConfirm",
    "custom.deleteConfirmYes",
    "custom.errorNameRequired",
    "custom.errorRatioInvalid",
    "custom.errorSoakInvalid",
    "custom.errorTimingInvalid",
    "custom.errorReleaseInvalid",
    "custom.errorDeleteActiveTimer",
    "custom.savedAnnounce",
    "custom.deletedAnnounce",
    "info.ratio.customNutritionNote",
    "tweaks.whistleUnitSingular",
  ];

  for (const code of LOCALES) {
    const dict = localeDicts[code];
    for (const key of requiredNewKeys) {
      assert.equal(typeof dict[key], "string", `${code}.${key} missing or not a string`);
      assert.ok(dict[key].trim().length > 0, `${code}.${key} must be non-empty`);
      assert.equal(
        extractTokens(dict[key]),
        extractTokens(localeDicts.en[key]),
        `Placeholder mismatch in ${code}.${key}`
      );
    }
    if (code !== "en") {
      assert.notEqual(dict["texture.firm"], localeDicts.en["texture.firm"], `${code}.texture.firm should be translated`);
      assert.notEqual(dict["custom.addBtn"], localeDicts.en["custom.addBtn"], `${code}.custom.addBtn should be translated`);
      assert.notEqual(dict["custom.duplicateBtn"], localeDicts.en["custom.duplicateBtn"], `${code}.custom.duplicateBtn should be translated`);
      assert.notEqual(dict["info.ratio.customNutritionNote"], localeDicts.en["info.ratio.customNutritionNote"], `${code}.info.ratio.customNutritionNote should be translated`);
    }
  }
  assert.equal(localeDicts.en["tweaks.whistleUnitSingular"], "whistle");
  assert.equal(localeDicts.en["batter.tip.2"], undefined);
  assert.equal(
    localeDicts.en["vessel.pressure_cooker.safetyNote"],
    "Follow your cooker's fill limit & vent guide; whistles are estimates."
  );
});

