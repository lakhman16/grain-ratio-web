"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const rootDir = path.resolve(__dirname, "..");
const appSource = fs.readFileSync(path.join(rootDir, "app.js"), "utf8");
const stylesSource = fs.readFileSync(path.join(rootDir, "styles.css"), "utf8");
const htmlSource = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
const grainsData = JSON.parse(
  fs.readFileSync(path.join(rootDir, "data/grains.json"), "utf8")
);
const measurementsApi = require("../measurements.js");

class FakeClassList {
  constructor() {
    this._set = new Set();
  }
  add(cls) {
    this._set.add(cls);
  }
  remove(cls) {
    this._set.delete(cls);
  }
  contains(cls) {
    return this._set.has(cls);
  }
}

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
    this.hidden = id === "cookingModeOverlay" || id === "infoModal" || id === "grainPickerModal";
    this.disabled = false;
    this.tabIndex = 0;
    this.children = [];
    this.parentElement = null;
    this.attrs = new Map();
    this.dataset = {};
    this.style = { setProperty() {}, getPropertyValue: () => "" };
    this.classList = new FakeClassList();
    this._listeners = new Map();
    this.scrollLeft = 0;
    this.scrollWidth = 772;
    this.clientWidth = 220;
    this.offsetLeft = 0;
    this.offsetWidth = 44;
    this.focused = false;
  }

  get innerHTML() {
    return this._innerHTML;
  }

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

  append(...nodes) {
    nodes.forEach((n) => this.appendChild(n));
  }

  setAttribute(name, value) {
    this.attrs.set(name, String(value));
  }

  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  removeAttribute(name) {
    this.attrs.delete(name);
  }

  querySelectorAll() {
    return [];
  }

  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }

  click() {
    const list = this._listeners.get("click") || [];
    for (const fn of list) fn({ type: "click", preventDefault() {}, stopPropagation() {} });
  }

  focus() {
    this.focused = true;
  }
}

async function mountApp({ savedState = null, initialNow = 1_700_000_000_000 } = {}) {
  let nowMs = initialNow;
  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [nowMs]));
    }
    static now() {
      return nowMs;
    }
  }

  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, new FakeElement("div", id));
    return elements.get(id);
  };
  getEl("cupDialWrap").appendChild(getEl("cupDial"));

  const localStore = new Map();
  if (savedState) localStore.set("grainratio_state_v1", JSON.stringify(savedState));

  const docListeners = new Map();
  const winListeners = new Map();
  const historyCalls = [];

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
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };

  const win = {
    document: doc,
    location: { protocol: "https:" },
    GrainRatioMeasurements: measurementsApi,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    history: {
      pushState(state, title) {
        historyCalls.push({ action: "pushState", state, title });
      },
      back() {
        historyCalls.push({ action: "back" });
      }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    requestAnimationFrame(fn) {
      fn();
      return 1;
    }
  };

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
    Date: FakeDate,
    Math,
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
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }

  return {
    getEl,
    doc,
    historyCalls,
    getSavedTimer: () => JSON.parse(localStore.get("grainratio_state_v1")).timer,
    pressEscape() {
      for (const fn of docListeners.get("keydown") || []) {
        fn({ key: "Escape", preventDefault() {} });
      }
    },
    firePopstate() {
      for (const fn of winListeners.get("popstate") || []) {
        fn({ type: "popstate" });
      }
    }
  };
}

test("Cooking Mode opens/closes without interrupting an active countdown and locks background scroll", async () => {
  const startNow = 1_700_000_000_000;
  const grain = grainsData.grains.find((g) => g.id === "sona-masoori-ponni");
  const cookMs = grain.vessels.pressure_cooker.cookMinutes * 60_000;

  const app = await mountApp({
    initialNow: startNow,
    savedState: {
      grainId: grain.id,
      vessel: "pressure_cooker",
      timer: {
        grainId: grain.id,
        vessel: "pressure_cooker",
        stageIndex: 1,
        remainingMs: cookMs,
        durationMs: cookMs,
        running: true,
        endTimeMs: startNow + cookMs,
        completedStages: [true, false, false],
        awaitingNext: false,
        allDone: false,
        alarmRinging: false,
        whistleConfirmed: false
      }
    }
  });

  // Open Cooking Mode
  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cookingModeOverlay").hidden, false);
  assert.equal(app.doc.body.classList.contains("cooking-mode-open"), true);
  assert.equal(app.getEl("cmGrainName").textContent, grain.name);
  assert.equal(app.getEl("cmMethodMeta").textContent, "Stovetop Cooker");
  assert.equal(app.getEl("cmWhistleControlBox").hidden, false);
  assert.equal(app.historyCalls.at(-1).action, "pushState");
  assert.equal(app.getSavedTimer().running, true);
  assert.equal(app.getSavedTimer().endTimeMs, startNow + cookMs);

  // Android back button (popstate) closes without calling history.back() or pausing
  app.firePopstate();
  assert.equal(app.getEl("cookingModeOverlay").hidden, true);
  assert.equal(app.doc.body.classList.contains("cooking-mode-open"), false);
  assert.equal(app.historyCalls.filter((c) => c.action === "back").length, 0);
  assert.equal(app.getSavedTimer().running, true);
  assert.equal(app.getSavedTimer().endTimeMs, startNow + cookMs);

  // Reopen, trigger reset confirm bar, verify Escape clears confirm before closing overlay
  app.getEl("openCookingModeBtn").click();
  app.getEl("cmResetBtn").click();
  assert.equal(app.getEl("cmConfirmBar").hidden, false);
  app.pressEscape();
  assert.equal(app.getEl("cmConfirmBar").hidden, true);
  assert.equal(app.getEl("cookingModeOverlay").hidden, false);
  app.pressEscape();
  assert.equal(app.getEl("cookingModeOverlay").hidden, true);
  assert.equal(app.historyCalls.filter((c) => c.action === "back").length, 1);
  assert.equal(app.getSavedTimer().running, true);
});

test("Cooking Mode allows one-tap skip for unstarted optional soak and hides whistle control on other cookers", async () => {
  const grain = grainsData.grains.find((g) => g.id === "jasmine-rice");
  const app = await mountApp({
    savedState: { grainId: grain.id, vessel: "rice_cooker" }
  });

  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cmSkipBtn").textContent, "Skip optional soak");
  assert.equal(app.getEl("cmWhistleControlBox").hidden, true);

  app.getEl("cmSkipBtn").click();
  assert.equal(app.getEl("cmConfirmBar").hidden, true);
  assert.equal(app.getSavedTimer().stageIndex, 1);
  assert.equal(app.getEl("cmWhistleControlBox").hidden, true);
});

test("Cooking Mode markup and styles keep safe-area fallbacks without viewport-fit=cover", () => {
  assert.doesNotMatch(htmlSource, /viewport-fit=cover/);
  assert.match(htmlSource, /id="cookingModeOverlay"/);
  assert.match(htmlSource, /id="openCookingModeBtn"/);
  assert.match(stylesSource, /env\(safe-area-inset-top\)/);
  assert.match(stylesSource, /env\(safe-area-inset-bottom\)/);
  assert.match(stylesSource, /body\.cooking-mode-open/);
});
