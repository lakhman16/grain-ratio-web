"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const rootDir = path.resolve(__dirname, "..");
const appSource = fs.readFileSync(path.join(rootDir, "app.js"), "utf8");
const grainsData = JSON.parse(
  fs.readFileSync(path.join(rootDir, "data/grains.json"), "utf8")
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
    this.hidden = false;
    this.disabled = false;
    this.tabIndex = 0;
    this.children = [];
    this.parentElement = null;
    this.attrs = new Map();
    this.dataset = {};
    this.style = {
      setProperty() {},
      getPropertyValue() {
        return "";
      }
    };
    this.classList = {
      add() {},
      remove() {},
      contains() {
        return false;
      }
    };
    this._listeners = new Map();
    this.scrollLeft = 0;
    this.scrollWidth = 772;
    this.clientWidth = 220;
    this.offsetLeft = 0;
    this.offsetWidth = 44;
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

  focus() {}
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
  if (savedState) {
    localStore.set("grainratio_state_v1", JSON.stringify(savedState));
  }
  const liveTimerStarts = [];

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
    requestAnimationFrame(fn) {
      fn();
      return 1;
    },
    Capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        LiveTimer: {
          async start(payload) {
            liveTimerStarts.push(payload);
            return { exactAlarm: true };
          },
          async stop() {},
          async getNativeState() {
            return { state: "IDLE", pendingSync: false };
          }
        },
        Preferences: {
          async get() {
            return { value: null };
          },
          async set() {}
        }
      }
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
    localStore,
    liveTimerStarts,
    advanceMs(ms) {
      nowMs += ms;
    },
    getSavedTimer() {
      return JSON.parse(localStore.get("grainratio_state_v1")).timer;
    }
  };
}

test("First whistle heard is shown only on Stovetop Cooker Cook stage with real grains.json whistle text", async () => {
  const grain = grainsData.grains.find((g) => g.id === "sona-masoori-ponni");
  const cookMs = grain.vessels.pressure_cooker.cookMinutes * 60_000;

  // Stage 0 (Soak): hidden
  const soakApp = await mountApp({
    savedState: { grainId: grain.id, vessel: "pressure_cooker" }
  });
  assert.equal(soakApp.getEl("cmWhistleControlBox").hidden, true);

  // Stage 1 (Cook) on pressure_cooker in Timer mode: visible with real whistles text
  const cookApp = await mountApp({
    savedState: {
      grainId: grain.id,
      vessel: "pressure_cooker",
      timer: {
        grainId: grain.id,
        vessel: "pressure_cooker",
        stageIndex: 1,
        cookMode: "timer",
        remainingMs: cookMs,
        durationMs: cookMs,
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
  assert.equal(cookApp.getEl("cmWhistleControlBox").hidden, false);
  assert.equal(cookApp.getEl("cmFirstWhistleBtn").textContent, "First whistle heard");
  assert.match(cookApp.getEl("cmWhistleStatusText").textContent, /Waiting for first whistle/);
  assert.match(
    cookApp.getEl("cmWhistleStatusText").textContent,
    new RegExp(grain.vessels.pressure_cooker.whistles.replace(/[()]/g, "\\$&"))
  );
  assert.equal(cookApp.getEl("cmTimerSubStatus").textContent, "Waiting for 1st whistle");

  // Stage 2 (Release) on pressure_cooker: hidden
  const releaseMs = grain.vessels.pressure_cooker.naturalReleaseMinutes * 60_000;
  const releaseApp = await mountApp({
    savedState: {
      grainId: grain.id,
      vessel: "pressure_cooker",
      timer: {
        grainId: grain.id,
        vessel: "pressure_cooker",
        stageIndex: 2,
        remainingMs: releaseMs,
        durationMs: releaseMs,
        running: false,
        endTimeMs: null,
        completedStages: [true, true, false],
        awaitingNext: false,
        allDone: false,
        alarmRinging: false,
        whistleConfirmed: false
      }
    }
  });
  assert.equal(releaseApp.getEl("cmWhistleControlBox").hidden, true);

  // Hidden on all other 3 cooking methods during Cook stage
  for (const vesselId of ["rice_cooker", "instant_pot", "open_pot"]) {
    const ms = grain.vessels[vesselId].cookMinutes * 60_000;
    const otherApp = await mountApp({
      savedState: {
        grainId: grain.id,
        vessel: vesselId,
        timer: {
          grainId: grain.id,
          vessel: vesselId,
          stageIndex: 1,
          remainingMs: ms,
          durationMs: ms,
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
    assert.equal(
      otherApp.getEl("cmWhistleControlBox").hidden,
      true,
      `expected cmWhistleControlBox hidden on ${vesselId}`
    );
  }
});

test("First whistle heard anchors cook countdown, updates LiveTimer wrapper, preserves state across pause/resume, and clears on reset", async () => {
  const startNow = 1_700_000_000_000;
  const grain = grainsData.grains.find((g) => g.id === "aged-basmati");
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
        cookMode: "timer",
        remainingMs: cookMs,
        durationMs: cookMs,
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

  // Tap First whistle heard -> starts anchored countdown from now
  app.getEl("cmFirstWhistleBtn").click();
  let t = app.getSavedTimer();
  assert.equal(t.running, true);
  assert.equal(t.whistleConfirmed, true);
  assert.equal(t.endTimeMs, startNow + cookMs);
  assert.equal(app.getEl("cmFirstWhistleBtn").dataset.anchored, "true");
  assert.equal(app.getEl("cmFirstWhistleBtn").textContent, "Restart from 1st whistle");
  assert.match(app.getEl("cmWhistleStatusText").textContent, /First whistle logged/);
  assert.equal(app.liveTimerStarts.at(-1).endTimeMs, startNow + cookMs);

  // Advance 90s then pause -> whistleConfirmed stays true
  app.advanceMs(90_000);
  app.getEl("cmPrimaryBtn").click();
  t = app.getSavedTimer();
  assert.equal(t.running, false);
  assert.equal(t.whistleConfirmed, true);
  assert.equal(t.remainingMs, cookMs - 90_000);
  assert.match(app.getEl("cmWhistleStatusText").textContent, /Paused after first whistle/);

  // Resume -> keeps remaining time & whistleConfirmed
  app.advanceMs(10_000);
  app.getEl("cmPrimaryBtn").click();
  t = app.getSavedTimer();
  assert.equal(t.running, true);
  assert.equal(t.whistleConfirmed, true);
  assert.equal(t.endTimeMs, startNow + 100_000 + (cookMs - 90_000));

  // Re-tap Restart from 1st whistle -> re-anchors full cookMs from current nowMs
  app.advanceMs(5_000);
  app.getEl("cmFirstWhistleBtn").click();
  t = app.getSavedTimer();
  assert.equal(t.running, true);
  assert.equal(t.whistleConfirmed, true);
  assert.equal(t.endTimeMs, startNow + 105_000 + cookMs);
  assert.equal(app.liveTimerStarts.at(-1).endTimeMs, startNow + 105_000 + cookMs);

  // Reset (confirm bar flow) -> clears whistleConfirmed and returns to stage 0
  app.getEl("cmResetBtn").click();
  app.getEl("cmConfirmProceedBtn").click();
  t = app.getSavedTimer();
  assert.equal(t.stageIndex, 0);
  assert.equal(t.running, false);
  assert.equal(t.whistleConfirmed, false);
  assert.equal(app.getEl("cmWhistleControlBox").hidden, true);
});
