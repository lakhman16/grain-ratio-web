const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const rootDir = path.resolve(__dirname, "..");
const htmlSource = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
const appSource = fs.readFileSync(path.join(rootDir, "app.js"), "utf8");
const swSource = fs.readFileSync(path.join(rootDir, "sw.js"), "utf8");
const measurements = require("../measurements.js");
const grainsData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/grains.json"), "utf8"));

const LOCALES = ["en", "ta", "ml", "hi", "kn", "te", "ja"];

function createMockElement(id = "", tagName = "DIV") {
  const listeners = new Map();
  const children = [];
  const attrs = new Map();
  const classes = new Set();
  return {
    id,
    tagName: tagName.toUpperCase(),
    textContent: "",
    innerHTML: "",
    value: "",
    title: "",
    hidden: false,
    disabled: false,
    tabIndex: 0,
    dataset: {},
    style: { setProperty() {} },
    children,
    scrollLeft: 0,
    scrollWidth: 600,
    clientWidth: 260,
    offsetLeft: 0,
    offsetWidth: 48,
    className: "",
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, f) => {
        const next = f === undefined ? !classes.has(c) : Boolean(f);
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      }
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k),
    addEventListener(t, fn) {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    removeEventListener() {},
    dispatchEvent(evt) {
      for (const fn of listeners.get(evt.type) || []) fn(evt);
    },
    click() {
      if (this.disabled) return;
      for (const fn of listeners.get("click") || []) {
        fn({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} });
      }
    },
    append(...nodes) {
      for (const n of nodes) if (n) children.push(n);
    },
    appendChild(n) {
      children.push(n);
      return n;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    focus() {},
    scrollIntoView() {},
    scrollTo() {}
  };
}

async function mountApp({ savedState = {}, savedLang = "en" } = {}) {
  const byId = new Map();
  const storage = new Map();
  storage.set("graincue_lang_v1", savedLang);
  storage.set("grainratio_state_v1", JSON.stringify(savedState));
  let chimeCount = 0;

  const doc = {
    readyState: "complete",
    hidden: false,
    documentElement: createMockElement("html", "HTML"),
    body: createMockElement("body", "BODY"),
    activeElement: null,
    getElementById(id) {
      if (!byId.has(id)) byId.set(id, createMockElement(id));
      return byId.get(id);
    },
    createElement: (tag) => createMockElement("", tag),
    createElementNS: (_ns, tag) => createMockElement("", tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {}
  };
  for (const m of htmlSource.matchAll(/id="([^"]+)"/g)) {
    doc.getElementById(m[1]);
  }

  class FakeAudioCtx {
    constructor() {
      this.state = "running";
      this.currentTime = 0;
      this.destination = {};
    }
    resume() {
      return Promise.resolve();
    }
    createOscillator() {
      chimeCount += 1;
      return {
        type: "sine",
        frequency: { setValueAtTime() {} },
        connect() {},
        start() {},
        stop() {}
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {}
        },
        connect() {}
      };
    }
  }

  const win = {
    document: doc,
    location: { protocol: "https:", origin: "https://example.test", href: "https://example.test/" },
    innerWidth: 360,
    innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ fontSize: "16px", getPropertyValue: () => "" }),
    requestAnimationFrame: (fn) => {
      fn();
      return 1;
    },
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    history: { pushState() {}, back() {}, replaceState() {} },
    navigator: { vibrate: () => true },
    AudioContext: FakeAudioCtx,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    fetch: async () => ({ ok: true, json: async () => JSON.parse(JSON.stringify(grainsData)) }),
    GrainRatioMeasurements: measurements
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
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Promise,
    Error,
    Map,
    Set,
    URL,
    parseFloat,
    isFinite
  });

  vm.runInContext(appSource, ctx, { filename: "app.js" });
  for (let i = 0; i < 8; i += 1) {
    await new Promise((r) => setImmediate(r));
  }

  return {
    getEl: (id) => doc.getElementById(id),
    storage,
    getState: () => JSON.parse(storage.get("grainratio_state_v1")),
    getChimeCount: () => chimeCount
  };
}

test("Reverse scaling math: Cups <-> g (25 g steps) <-> People, nearest 5 ml rounding, and tweak clamping", () => {
  // 1 cup Sona Masoori (190 g/240ml cup, ratio 1:2) in cups mode with 0% tweak = 480 ml exact
  const cupsBatch = measurements.computeScaledBatch({
    inputMode: "cups",
    cups: 1,
    gramsPer240mlCup: 190,
    cupMl: 240,
    waterRatio: 2,
    servingGramsDry: 60,
    waterPct: 0
  });
  assert.equal(cupsBatch.grainGrams, 190);
  assert.equal(cupsBatch.waterMl, 480);

  // +10% water tweak: 480 * 1.10 = 528 ml -> rounds cleanly to nearest 5 ml = 530 ml
  const tweakedWater = measurements.computeScaledBatch({
    inputMode: "cups",
    cups: 1,
    gramsPer240mlCup: 190,
    cupMl: 240,
    waterRatio: 2,
    servingGramsDry: 60,
    waterPct: 10
  });
  assert.equal(tweakedWater.waterMl, 530);

  // -15% water tweak on 480 ml: 480 * 0.85 = 408 ml -> 410 ml
  const minusWater = measurements.computeScaledBatch({
    inputMode: "cups",
    cups: 1,
    gramsPer240mlCup: 190,
    cupMl: 240,
    waterRatio: 2,
    servingGramsDry: 60,
    waterPct: -15
  });
  assert.equal(minusWater.waterMl, 410);

  // Water pct clamping & snapping to 5% steps (-15..+15)
  assert.equal(measurements.clampWaterPct(25), 15);
  assert.equal(measurements.clampWaterPct(-30), -15);
  assert.equal(measurements.clampWaterPct(7), 5);
  assert.equal(measurements.clampWaterPct(-8), -10);

  // Grams mode: 75 g solo portion & 125 g step, water rounded to nearest 5 ml
  const g75 = measurements.computeScaledBatch({
    inputMode: "g",
    grams: 75,
    gramsPer240mlCup: 190,
    cupMl: 240,
    waterRatio: 2,
    servingGramsDry: 60
  });
  assert.equal(g75.grainGrams, 75);
  assert.equal(g75.waterMl % 5, 0);
  // (75 / 190) * 240 * 2 = 189.47 -> 190 ml
  assert.equal(g75.waterMl, 190);

  // People mode: 4 people * 60 g = 240 g dry grain
  const p4 = measurements.computeScaledBatch({
    inputMode: "people",
    people: 4,
    gramsPer240mlCup: 190,
    cupMl: 240,
    waterRatio: 2,
    servingGramsDry: 60
  });
  assert.equal(p4.grainGrams, 240);
  assert.equal(p4.waterMl % 5, 0);

  // Mode conversion snaps cleanly to closest valid step
  assert.equal(
    measurements.convertInputModeValue({
      fromMode: "cups",
      toMode: "g",
      cups: 1,
      gramsPer240mlCup: 190,
      cupMl: 240,
      servingGramsDry: 60
    }),
    200 // 190 g snaps to closest 25 g step = 200 g
  );
  assert.equal(
    measurements.convertInputModeValue({
      fromMode: "g",
      toMode: "people",
      grams: 125,
      gramsPer240mlCup: 190,
      cupMl: 240,
      servingGramsDry: 60
    }),
    2 // 125 / 60 = 2.08 -> 2 people
  );
  assert.equal(
    measurements.convertInputModeValue({
      fromMode: "people",
      toMode: "cups",
      people: 3,
      gramsPer240mlCup: 190,
      cupMl: 240,
      servingGramsDry: 60
    }),
    1 // 180 / 190 = 0.947 -> 1 cup
  );

  // cookDelta clamping for whistles (-2..+3, final >= 1) and minutes (-5..+10, final >= 1)
  assert.equal(measurements.clampCookDelta(-5, 3, { isWhistle: true }), -2);
  assert.equal(measurements.clampCookDelta(-2, 1, { isWhistle: true }), 0); // cannot drop below 1 whistle
  assert.equal(measurements.clampCookDelta(5, 3, { isWhistle: true }), 3);
  assert.equal(measurements.clampCookDelta(-8, 12, { isWhistle: false }), -5);
  assert.equal(measurements.clampCookDelta(-5, 4, { isWhistle: false }), -3); // cannot drop below 1 min
  assert.equal(measurements.clampCookDelta(20, 12, { isWhistle: false }), 10);

  // parseWhistleTarget
  assert.equal(measurements.parseWhistleTarget("2–3 whistles (medium)"), 3);
  assert.equal(measurements.parseWhistleTarget("1 whistle (low-medium)"), 1);
  assert.equal(measurements.parseWhistleTarget("High Pressure"), null);
  assert.equal(measurements.parseWhistleTarget(null), null);
});

test("Interactive Whistle Counter: +1, -1, Reset, final whistle auto-advance, and non-whistle fallback", async () => {
  const grain = grainsData.grains.find((g) => g.id === "sona-masoori-ponni");
  const app = await mountApp({
    savedState: {
      grainId: grain.id,
      vessel: "pressure_cooker",
      timer: {
        grainId: grain.id,
        vessel: "pressure_cooker",
        stageIndex: 1,
        cookMode: "whistle",
        whistleCount: 0,
        whistleStartedAtMs: null,
        remainingMs: 420000,
        durationMs: 420000,
        running: false,
        endTimeMs: null,
        completedStages: [true, false, false],
        awaitingNext: false,
        allDone: false,
        alarmRinging: false,
        whistleConfirmed: false
      }
    }
  });

  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cmCookModeToggle").hidden, false);
  assert.equal(app.getEl("cmTimerDigits").textContent, "0 / 3");
  assert.equal(app.getEl("cmTimerSubStatus").textContent, "whistles");
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "+1 Whistle");
  assert.equal(app.getEl("cmWhistleMinusBtn").disabled, true);

  // +1 -> 1 / 3
  app.getEl("cmPrimaryBtn").click();
  assert.equal(app.getEl("cmTimerDigits").textContent, "1 / 3");
  assert.equal(app.getEl("cmWhistleMinusBtn").disabled, false);

  // -1 -> 0 / 3
  app.getEl("cmWhistleMinusBtn").click();
  assert.equal(app.getEl("cmTimerDigits").textContent, "0 / 3");
  assert.equal(app.getEl("cmWhistleMinusBtn").disabled, true);

  // +1, +1 -> 2 / 3 then Reset -> 0 / 3
  app.getEl("cmPrimaryBtn").click();
  app.getEl("cmPrimaryBtn").click();
  assert.equal(app.getEl("cmTimerDigits").textContent, "2 / 3");
  app.getEl("cmResetBtn").click();
  assert.equal(app.getEl("cmTimerDigits").textContent, "0 / 3");

  // 1 -> 2 -> 3 (final whistle auto-advances to Pressure Release with chime)
  app.getEl("cmPrimaryBtn").click();
  app.getEl("cmPrimaryBtn").click();
  app.getEl("cmPrimaryBtn").click();
  assert.equal(app.getState().timer.stageIndex, 2);
  assert.equal(app.getState().timer.completedStages[1], true);
  assert.ok(app.getChimeCount() >= 1);
  assert.equal(app.getEl("cmCookModeToggle").hidden, true);

  // Non-whistle fallback: Instant Pot has "High Pressure" (non-numeric) -> standard timer
  const ipApp = await mountApp({
    savedState: {
      grainId: grain.id,
      vessel: "instant_pot",
      timer: {
        grainId: grain.id,
        vessel: "instant_pot",
        stageIndex: 1,
        cookMode: "whistle",
        remainingMs: 360000,
        durationMs: 360000,
        running: false,
        endTimeMs: null,
        completedStages: [true, false, false],
        awaitingNext: false,
        allDone: false,
        alarmRinging: false,
        whistleConfirmed: false
      }
    }
  });
  ipApp.getEl("openCookingModeBtn").click();
  assert.equal(ipApp.getEl("cmCookModeToggle").hidden, true);
  assert.equal(ipApp.getEl("cmTimerDigits").textContent, "06:00");
});

test("Native Capacitor SW bypass unregisters existing SWs and evicts legacy grain-ratio-* caches", async () => {
  const inlineMatch = htmlSource.match(/<script>\s*(\(function \(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/);
  assert.ok(inlineMatch, "expected inline SW bootstrap script in index.html");
  const scriptCode = inlineMatch[1];

  // Native path: must NOT register, must unregister & delete only grain-ratio-* caches
  const unregistered = [];
  const deletedCaches = [];
  let nativeRegisterCalls = 0;
  const nativeCtx = vm.createContext({
    window: {
      Capacitor: { isNativePlatform: () => true },
      location: { protocol: "https:" },
      addEventListener() {}
    },
    navigator: {
      serviceWorker: {
        register: () => {
          nativeRegisterCalls += 1;
          return Promise.resolve();
        },
        getRegistrations: async () => [
          { unregister: async () => { unregistered.push("sw-1"); } },
          { unregister: async () => { unregistered.push("sw-2"); } }
        ]
      }
    },
    caches: {
      keys: async () => ["grain-ratio-v26", "grain-ratio-v27", "unrelated-cache"],
      delete: async (k) => {
        deletedCaches.push(k);
        return true;
      }
    },
    console: { warn() {} }
  });
  vm.runInContext(scriptCode, nativeCtx);
  for (let i = 0; i < 6; i += 1) await new Promise((r) => setImmediate(r));
  assert.equal(nativeRegisterCalls, 0);
  assert.deepEqual(unregistered, ["sw-1", "sw-2"]);
  assert.deepEqual(deletedCaches, ["grain-ratio-v26", "grain-ratio-v27"]);

  // Web PWA path: registers ./sw.js on load
  let webRegisterArg = null;
  let loadHandler = null;
  const webCtx = vm.createContext({
    window: {
      location: { protocol: "https:" },
      addEventListener: (t, fn) => {
        if (t === "load") loadHandler = fn;
      }
    },
    navigator: {
      serviceWorker: {
        register: (url) => {
          webRegisterArg = url;
          return Promise.resolve();
        }
      }
    },
    console: { warn() {} }
  });
  vm.runInContext(scriptCode, webCtx);
  assert.ok(loadHandler);
  loadHandler();
  assert.equal(webRegisterArg, "./sw.js");
  assert.match(swSource, /const CACHE_NAME = "grain-ratio-v31";/);
});

test("100% key and placeholder parity across all 7 locale JSONs including v1.0.6 keys", () => {
  const dicts = Object.fromEntries(
    LOCALES.map((code) => [
      code,
      JSON.parse(fs.readFileSync(path.join(rootDir, "data/i18n", `${code}.json`), "utf8"))
    ])
  );
  const enKeys = Object.keys(dicts.en).sort();
  const extractTokens = (str) => (str.match(/\{[a-zA-Z0-9_]+\}/g) || []).sort().join(",");

  for (const code of LOCALES) {
    assert.deepEqual(Object.keys(dicts[code]).sort(), enKeys, `Key mismatch in ${code}.json`);
    for (const key of enKeys) {
      assert.equal(typeof dicts[code][key], "string");
      assert.ok(dicts[code][key].trim().length > 0, `Empty string at ${code}.${key}`);
      assert.equal(
        extractTokens(dicts[code][key]),
        extractTokens(dicts.en[key]),
        `Placeholder mismatch at ${code}.${key}`
      );
    }
  }

  // Verify exact ultra-short mode labels specified for v1.0.6
  assert.equal(dicts.en["setup.modeCups"], "Cups");
  assert.equal(dicts.ta["setup.modeCups"], "கப்");
  assert.equal(dicts.ml["setup.modeCups"], "കപ്പ്");
  assert.equal(dicts.hi["setup.modeCups"], "कप");
  assert.equal(dicts.kn["setup.modeCups"], "ಕಪ್");
  assert.equal(dicts.te["setup.modeCups"], "కప్పు");
  assert.equal(dicts.ja["setup.modeCups"], "カップ");
  assert.equal(dicts.en["setup.modePeople"], "People");
  assert.equal(dicts.ta["setup.modePeople"], "நபர்");
  assert.equal(dicts.ml["setup.modePeople"], "പേർ");
  assert.equal(dicts.hi["setup.modePeople"], "लोग");
  assert.equal(dicts.kn["setup.modePeople"], "ಜನ");
  assert.equal(dicts.te["setup.modePeople"], "మంది");
  assert.equal(dicts.ja["setup.modePeople"], "人分");
  for (const code of LOCALES) {
    assert.equal(dicts[code]["setup.modeGrams"], "g");
  }
});
