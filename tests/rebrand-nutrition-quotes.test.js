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
const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));
const capConfig = JSON.parse(fs.readFileSync(path.join(rootDir, "capacitor.config.json"), "utf8"));
const iconSvg = fs.readFileSync(path.join(rootDir, "icons/icon.svg"), "utf8");
const grainsData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/grains.json"), "utf8"));
const workflowSource = fs.readFileSync(
  path.join(rootDir, ".github/workflows/build-android.yml"),
  "utf8"
);
const pluginJavaSource = fs.readFileSync(
  path.join(
    rootDir,
    "plugins/live-timer/android/src/main/java/com/lakhman16/grainratio/livetimer/LiveTimerPlugin.java"
  ),
  "utf8"
);
const receiverJavaSource = fs.readFileSync(
  path.join(
    rootDir,
    "plugins/live-timer/android/src/main/java/com/lakhman16/grainratio/livetimer/LiveTimerAlarmReceiver.java"
  ),
  "utf8"
);
const alarmActivityJavaSource = fs.readFileSync(
  path.join(
    rootDir,
    "plugins/live-timer/android/src/main/java/com/lakhman16/grainratio/livetimer/LiveTimerAlarmActivity.java"
  ),
  "utf8"
);
const measurementsApi = require("../measurements.js");

class FakeElement {
  constructor(tagName = "div", id = "") {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    this.className = "";
    this.textContent = "";
    this._innerHTML = "";
    this.value = "";
    this.title = "";
    this.type = "";
    this.hidden = id === "cookingModeOverlay" || id === "infoModal" || id === "grainPickerModal" || id === "notesSheetModal";
    this.disabled = false;
    this.tabIndex = 0;
    this.children = [];
    this.parentElement = null;
    this.attrs = new Map();
    this.dataset = {};
    this.style = { setProperty() {}, getPropertyValue: () => "" };
    this.classList = { add() {}, remove() {}, contains: () => false };
    this._listeners = new Map();
    this.scrollLeft = 0;
    this.scrollWidth = 772;
    this.clientWidth = 220;
    this.offsetLeft = 0;
    this.offsetWidth = 44;
  }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(val) {
    this._innerHTML = String(val);
    if (val === "") this.children = [];
  }
  appendChild(child) {
    if (child && typeof child === "object") {
      child.parentElement = this;
      this.children.push(child);
    }
    return child;
  }
  append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
  removeAttribute(name) { this.attrs.delete(name); }
  querySelectorAll() { return []; }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  click() {
    for (const fn of this._listeners.get("click") || []) {
      fn({ type: "click", preventDefault() {}, stopPropagation() {} });
    }
  }
  focus() {}
}

async function mountApp({ savedState = null, randomValue = 0 } = {}) {
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, new FakeElement("div", id));
    return elements.get(id);
  };
  getEl("cupDialWrap").appendChild(getEl("cupDial"));

  const localStore = new Map();
  if (savedState) localStore.set("grainratio_state_v1", JSON.stringify(savedState));

  const doc = {
    readyState: "complete",
    hidden: false,
    documentElement: new FakeElement("html"),
    body: new FakeElement("body"),
    activeElement: null,
    getElementById: (id) => getEl(id),
    querySelectorAll: () => [],
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    addEventListener() {}
  };

  const win = {
    document: doc,
    location: { protocol: "https:" },
    GrainRatioMeasurements: measurementsApi,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    requestAnimationFrame(fn) { fn(); return 1; }
  };

  const fakeMath = Object.create(Math);
  fakeMath.random = () => randomValue;

  const sandbox = {
    window: win,
    document: doc,
    navigator: {},
    localStorage: {
      getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
      setItem: (k, v) => localStore.set(k, v)
    },
    console: { log() {}, warn() {}, error() {} },
    fetch: async () => ({ ok: true, json: async () => grainsData }),
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    Date,
    Math: fakeMath,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Promise,
    Set,
    Map,
    parseFloat,
    isFinite
  };

  vm.runInNewContext(appSource, sandbox, { filename: "app.js" });
  for (let i = 0; i < 12; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  return { getEl };
}

test("All 16 grains carry valid dry per-100g nutrition baselines and scale accurately", () => {
  assert.equal(grainsData.grains.length, 16);
  for (const grain of grainsData.grains) {
    const n = grain.nutrition;
    assert.ok(n && typeof n === "object", `${grain.id} missing nutrition object`);
    assert.ok(n.kcalPer100g >= 300 && n.kcalPer100g <= 400, `${grain.id} unexpected kcalPer100g`);
    assert.ok(n.proteinPer100g >= 5 && n.proteinPer100g <= 30, `${grain.id} unexpected proteinPer100g`);
    assert.ok(n.servingGramsDry >= 40 && n.servingGramsDry <= 75, `${grain.id} unexpected servingGramsDry`);
    assert.ok(n.cookedYieldMultiplier >= 2 && n.cookedYieldMultiplier <= 3.5, `${grain.id} unexpected yield`);
  }

  const sona = grainsData.grains.find((g) => g.id === "sona-masoori-ponni");
  const oneCup = measurementsApi.calculateBatchNutrition(190, sona.nutrition);
  assert.equal(oneCup.servingsText, "~3 servings");
  assert.equal(oneCup.kcalText, "~676 kcal");
  assert.equal(oneCup.proteinText, "~13 g protein");

  const rajma = grainsData.grains.find((g) => g.id === "rajma-kidney-beans");
  const rajmaOneCup = measurementsApi.calculateBatchNutrition(185, rajma.nutrition);
  assert.equal(rajmaOneCup.servingsText, "~3–4 servings");
  assert.equal(rajmaOneCup.kcalText, "~616 kcal");
  assert.equal(rajmaOneCup.proteinText, "~44 g protein");

  assert.equal(measurementsApi.calculateBatchNutrition(0, sona.nutrition), null);
});

test("Nutrition snapshot bar renders neutrally between readout and timing meta and scales live", async () => {
  const readoutIdx = htmlSource.indexOf('class="readout-panel"');
  const snapIdx = htmlSource.indexOf('id="nutritionSnapshot"');
  const timingIdx = htmlSource.indexOf('class="timing-meta"');
  assert.ok(readoutIdx > 0 && snapIdx > readoutIdx && timingIdx > snapIdx);
  assert.match(htmlSource, /class="nutrition-caption"[^>]*>per batch estimate<\/p>/);
  assert.match(stylesSource, /\.nutrition-pill\s*\{[^}]*background:\s*var\(--surface-inset\);/s);

  const app = await mountApp({
    savedState: { grainId: "toor-dal", cups: 1, cupStandardId: "standard_240" }
  });
  assert.equal(app.getEl("nutritionSnapshot").hidden, false);
  assert.equal(app.getEl("servingsPill").textContent, "~4 servings");
  assert.equal(app.getEl("kcalPill").textContent, "~686 kcal");
  assert.equal(app.getEl("proteinPill").textContent, "~43 g protein");

  app.getEl("cupPlusBtn").click();
  assert.equal(app.getEl("servingsPill").textContent, "~6 servings");
  assert.equal(app.getEl("kcalPill").textContent, "~1,029 kcal");
  assert.equal(app.getEl("proteinPill").textContent, "~65 g protein");
});

test("Mindful quote banner sits between Start Cooking and bottom dock and picks a curated quote on load", async () => {
  const ctaIdx = htmlSource.indexOf('id="openCookingModeBtn"');
  const quoteIdx = htmlSource.indexOf('id="mindfulQuoteBanner"');
  const dockIdx = htmlSource.indexOf('id="bottomDock"');
  assert.ok(ctaIdx > 0 && quoteIdx > ctaIdx && dockIdx > quoteIdx);
  assert.match(stylesSource, /\.mindful-quote-text\s*\{[^}]*font-style:\s*italic;/s);

  const gandhiApp = await mountApp({ randomValue: 0 });
  assert.equal(
    gandhiApp.getEl("mindfulQuoteText").textContent,
    "“To those who are hungry, bread is the face of God.”"
  );
  assert.equal(gandhiApp.getEl("mindfulQuoteAuthor").hidden, false);
  assert.match(gandhiApp.getEl("mindfulQuoteAuthor").textContent, /Mahatma Gandhi/);

  const unattributedApp = await mountApp({ randomValue: 0.99 });
  assert.equal(
    unattributedApp.getEl("mindfulQuoteText").textContent,
    "“Food is a blessing to be shared, not an excess to be discarded.”"
  );
  assert.equal(unattributedApp.getEl("mindfulQuoteAuthor").hidden, true);
});

test("GrainCue rebrand updates all visible brand strings, tagline, and icons while keeping upgrade-safe IDs intact", () => {
  // Visible brand & tagline
  assert.match(htmlSource, /<title>GrainCue — Measure\. Cook\. Rest\.<\/title>/);
  assert.match(htmlSource, /<h1 class="brand-title">GrainCue<\/h1>/);
  assert.match(htmlSource, /<span class="brand-subtitle"[^>]*>Measure\. Cook\. Rest\.<\/span>/);
  assert.match(htmlSource, /GrainCue works fully offline/);
  assert.doesNotMatch(htmlSource, /GrainRatio/);

  assert.equal(manifest.name, "GrainCue");
  assert.equal(manifest.short_name, "GrainCue");
  assert.equal(manifest.theme_color, "#092e1e");

  assert.equal(capConfig.appName, "GrainCue");
  assert.match(iconSvg, /#092e1e/);
  assert.match(iconSvg, /#f7f4ec/);
  assert.match(iconSvg, /#7be393/);
  assert.ok(fs.existsSync(path.join(rootDir, "resources/icon-foreground.png")));
  assert.ok(fs.existsSync(path.join(rootDir, "resources/icon-background.png")));
  assert.match(workflowSource, /--iconBackgroundColor '#092E1E'/);

  assert.match(pluginJavaSource, /GrainCue stage is running/);
  assert.match(pluginJavaSource, /GrainCue stage finishes/);
  assert.match(receiverJavaSource, /GrainCue · Stage complete/);
  assert.match(alarmActivityJavaSource, /GRAINCUE ALARM/);
  assert.match(appSource, /name:\s*(?:tOpt\("notif\.channelName",\s*)?"GrainCue Timer Alarms"/);
  assert.match(appSource, /GrainCue — \$\{grain(?:Name|\.name)\}/);

  // Upgrade-safe internal IDs MUST remain unchanged
  assert.equal(capConfig.appId, "com.lakhman16.grainratio");
  assert.match(appSource, /const STORAGE_KEY = "grainratio_state_v1";/);
  assert.match(appSource, /const NOTES_PREF_KEY = "grainratio_notes_v1";/);
  assert.match(pluginJavaSource, /PREFS_NAME = "grainratio_live_timer_state"/);
  assert.match(pluginJavaSource, /ALARM_CHANNEL_ID = "grainratio-alarm-v5"/);
});
