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
const pluginIndexSource = fs.readFileSync(
  path.join(rootDir, "plugins/live-timer/index.js"),
  "utf8"
);
const pluginManifestSource = fs.readFileSync(
  path.join(rootDir, "plugins/live-timer/android/src/main/AndroidManifest.xml"),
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
const liveTimerWeb = require("../plugins/live-timer/index.js");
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
    this.hidden =
      id === "cookingModeOverlay" ||
      id === "infoModal" ||
      id === "grainPickerModal" ||
      id === "notesSheetModal" ||
      id === "setupsModal" ||
      id === "langModal" ||
      id === "fullScreenIntentNotice" ||
      id === "exactAlarmNotice";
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

  input(value) {
    this.value = value;
    const list = this._listeners.get("input") || [];
    for (const fn of list) fn({ type: "input", preventDefault() {}, stopPropagation() {} });
  }

  focus() {
    this.focused = true;
  }
}

async function mountApp({
  savedState = null,
  initialNow = 1_700_000_000_000,
  nativeStateResponse = { state: "IDLE", pendingSync: false },
  fullScreenGranted = true,
  isNative = true
} = {}) {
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

  const ratioInfoBtn = new FakeElement("button", "ratioInfoBtn");
  ratioInfoBtn.dataset.infoTopic = "ratio";

  const localStore = new Map();
  if (savedState) localStore.set("grainratio_state_v1", JSON.stringify(savedState));

  const docListeners = new Map();
  const winListeners = new Map();
  const historyCalls = [];
  const liveTimerCalls = {
    start: [],
    stop: [],
    getNativeState: 0,
    openFullScreenIntentSettings: 0
  };
  let appStateListener = null;
  let currentNativeState = nativeStateResponse;
  let currentFullScreenGranted = fullScreenGranted;

  const doc = {
    readyState: "complete",
    hidden: false,
    documentElement: new FakeElement("html"),
    body: new FakeElement("body"),
    activeElement: null,
    getElementById: (id) => getEl(id),
    querySelectorAll: (sel) => (sel === ".info-btn[data-info-topic]" ? [ratioInfoBtn] : []),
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

  if (isNative) {
    win.Capacitor = {
      isNativePlatform: () => true,
      Plugins: {
        LiveTimer: {
          async start(payload) {
            liveTimerCalls.start.push(payload);
            return { started: true, alarmScheduled: true, exactAlarm: true };
          },
          async stop(opts) {
            liveTimerCalls.stop.push(opts);
          },
          async getNativeState() {
            liveTimerCalls.getNativeState += 1;
            return currentNativeState;
          },
          async checkExactAlarmPermission() {
            return { granted: true };
          },
          async checkFullScreenIntentPermission() {
            return { granted: currentFullScreenGranted };
          },
          async openFullScreenIntentSettings() {
            liveTimerCalls.openFullScreenIntentSettings += 1;
          }
        },
        App: {
          addListener(eventName, fn) {
            if (eventName === "appStateChange") appStateListener = fn;
          }
        },
        Preferences: {
          async get() {
            return { value: null };
          },
          async set() {}
        }
      }
    };
  }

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
  const flush = async () => {
    for (let i = 0; i < 12; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  await flush();

  return {
    getEl,
    doc,
    ratioInfoBtn,
    historyCalls,
    liveTimerCalls,
    flush,
    setNativeState(next) {
      currentNativeState = next;
    },
    setFullScreenGranted(granted) {
      currentFullScreenGranted = granted;
    },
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
    },
    async fireAppStateActive() {
      if (appStateListener) {
        appStateListener({ isActive: true });
        await flush();
      }
    },
    async fireVisibilityVisible() {
      doc.hidden = false;
      for (const fn of docListeners.get("visibilitychange") || []) {
        fn({ type: "visibilitychange" });
      }
      await flush();
    }
  };
}

test("Bottom-docked How to cook & notes tab shows dynamic grain cue, opens/closes sheet via X, backdrop, Escape, and popstate, and swaps cleanly with mini-bar", async () => {
  const grain = grainsData.grains.find((g) => g.id === "sona-masoori-ponni");
  const app = await mountApp({
    savedState: { grainId: grain.id, vessel: "pressure_cooker" }
  });

  // Idle dock shows pull-up tab with real grains.json whistle cue and hides mini-bar
  assert.equal(app.getEl("openNotesSheetBtn").hidden, false);
  assert.equal(app.getEl("timerMiniBar").hidden, true);
  assert.equal(app.getEl("notesCuePill").textContent, grain.vessels.pressure_cooker.whistles);
  assert.equal(app.getEl("notesCuePill").hidden, false);
  assert.equal(app.getEl("noteSavedBadge").hidden, true);

  // Opening sheet locks scroll, sets aria-expanded, pushes history, and displays notes
  app.getEl("openNotesSheetBtn").click();
  assert.equal(app.getEl("notesSheetModal").hidden, false);
  assert.equal(app.doc.body.classList.contains("drawer-open"), true);
  assert.equal(app.getEl("openNotesSheetBtn").getAttribute("aria-expanded"), "true");
  assert.equal(app.historyCalls.at(-1).action, "pushState");
  assert.equal(app.getEl("soakNoteText").textContent, grain.soakNote);
  assert.equal(app.getEl("textureNoteText").textContent, grain.textureNote);

  // Saving a personal note swaps cue pill cleanly to "Note saved"
  app.getEl("personalNoteInput").input("Use 10 ml less water");
  assert.equal(app.getEl("noteSavedBadge").hidden, false);
  assert.equal(app.getEl("noteSavedBadge").textContent, "Note saved");
  assert.equal(app.getEl("notesCuePill").hidden, true);

  // Close via backdrop click
  app.getEl("notesSheetBackdrop").click();
  assert.equal(app.getEl("notesSheetModal").hidden, true);
  assert.equal(app.doc.body.classList.contains("drawer-open"), false);
  assert.equal(app.getEl("openNotesSheetBtn").getAttribute("aria-expanded"), "false");

  // Reopen and close via Escape
  app.getEl("openNotesSheetBtn").click();
  assert.equal(app.getEl("notesSheetModal").hidden, false);
  app.pressEscape();
  assert.equal(app.getEl("notesSheetModal").hidden, true);

  // Reopen and close via Android back button (popstate)
  const backCountBefore = app.historyCalls.filter((c) => c.action === "back").length;
  app.getEl("openNotesSheetBtn").click();
  app.firePopstate();
  assert.equal(app.getEl("notesSheetModal").hidden, true);
  assert.equal(
    app.historyCalls.filter((c) => c.action === "back").length,
    backCountBefore,
    "popstate should not call history.back()"
  );

  // Start timer and minimize -> mini-bar replaces dock tab, notes button still opens sheet mid-cook
  app.getEl("openCookingModeBtn").click();
  app.getEl("cmPrimaryBtn").click();
  app.getEl("closeCookingModeBtn").click();
  assert.equal(app.getEl("openNotesSheetBtn").hidden, true);
  assert.equal(app.getEl("timerMiniBar").hidden, false);
  assert.equal(app.getEl("cookingModeOverlay").hidden, true);

  app.getEl("miniBarNotesBtn").click();
  assert.equal(app.getEl("notesSheetModal").hidden, false);
  assert.equal(
    app.getEl("cookingModeOverlay").hidden,
    true,
    "tapping mini-bar notes button must not open Cooking Mode"
  );
  app.getEl("closeNotesSheetBtn").click();
  assert.equal(app.getEl("notesSheetModal").hidden, true);
});

test("Rice Cooker cue pill falls back cleanly to stage label & estimate when whistles is null", async () => {
  const grain = grainsData.grains.find((g) => g.id === "sona-masoori-ponni");
  const app = await mountApp({
    savedState: { grainId: grain.id, vessel: "rice_cooker" }
  });
  assert.equal(
    app.getEl("notesCuePill").textContent,
    `Cook ~${grain.vessels.rice_cooker.cookMinutes} min`
  );
  assert.equal(app.getEl("notesCuePill").hidden, false);
});

test("Scaled recipe header drops 1:2 badge, uses bold sentence case, and (i) info sheet keeps ratio explanation", async () => {
  assert.match(
    htmlSource,
    /<span class="field-label field-label-friendly"[^>]*>Scaled recipe<\/span>/
  );
  assert.doesNotMatch(htmlSource, /id="ratioDisplay"/);
  assert.doesNotMatch(htmlSource, /class="ratio-pill"/);
  assert.match(stylesSource, /\.app-shell\s*\{[^}]*min-height:\s*100dvh;[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s);
  assert.match(stylesSource, /\.personal-note-input\s*\{[^}]*resize:\s*none;/s);

  const grain = grainsData.grains.find((g) => g.id === "sona-masoori-ponni");
  const app = await mountApp({
    savedState: { grainId: grain.id, vessel: "pressure_cooker" }
  });
  app.ratioInfoBtn.click();
  assert.equal(app.getEl("infoModal").hidden, false);
  assert.equal(app.getEl("infoModalTitle").textContent, "What does the ratio mean?");
  const collectText = (node) => {
    if (!node) return "";
    if (node.nodeType === 3) return node.textContent || "";
    const childText = Array.isArray(node.children)
      ? node.children.map(collectText).join("")
      : "";
    return (node.textContent || "") + childText;
  };
  assert.match(collectText(app.getEl("infoModalBody")), /1 : 2/);
});

test("Stage 2 Stovetop Cooker trims duplicate whistle restart text from ring caption", async () => {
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
  assert.equal(app.getEl("cmStageHintText").textContent, "Pressure cooking");
  assert.doesNotMatch(app.getEl("cmStageHintText").textContent, /restart/i);
  assert.match(app.getEl("cmWhistleStatusText").textContent, /Tap to restart 7 min/);
});

test("Native state reconciliation syncs RUNNING advance, NEXT_READY handoff, and IDLE clearing without clobbering alarms", async () => {
  const startNow = 1_700_000_000_000;
  const grain = grainsData.grains.find((g) => g.id === "sona-masoori-ponni");
  const cookMs = grain.vessels.pressure_cooker.cookMinutes * 60_000;

  // 1) User tapped Next Stage from lock screen while JS was still on stage 0 ringing
  const app = await mountApp({
    initialNow: startNow,
    savedState: {
      grainId: grain.id,
      vessel: "pressure_cooker",
      timer: {
        grainId: grain.id,
        vessel: "pressure_cooker",
        stageIndex: 0,
        remainingMs: 0,
        durationMs: grain.soakMinutes * 60_000,
        running: false,
        endTimeMs: null,
        completedStages: [true, false, false],
        awaitingNext: true,
        allDone: false,
        alarmRinging: true,
        whistleConfirmed: false
      }
    },
    nativeStateResponse: {
      state: "RUNNING",
      stageIndex: 1,
      endTimeMs: startNow + cookMs,
      pendingSync: true
    }
  });

  let t = app.getSavedTimer();
  assert.equal(t.stageIndex, 1);
  assert.equal(t.running, true);
  assert.equal(t.alarmRinging, false);
  assert.equal(t.endTimeMs, startNow + cookMs);
  assert.equal(app.liveTimerCalls.start.length, 0, "must not restart native alarm on lock-screen handoff sync");

  // 2) User dismissed ringing stage 1 alarm -> NEXT_READY silences alarm & prepares stage 2
  app.setNativeState({
    state: "NEXT_READY",
    stageIndex: 1,
    endTimeMs: 0,
    pendingSync: true
  });
  await app.fireAppStateActive();
  t = app.getSavedTimer();
  assert.equal(t.stageIndex, 1);
  assert.equal(t.running, false);
  assert.equal(t.alarmRinging, false);
  assert.equal(t.awaitingNext, true);
  assert.equal(t.allDone, false);

  // 3) Native state reports IDLE after final stage dismissed -> clears stale ringing UI
  app.setNativeState({
    state: "IDLE",
    stageIndex: -1,
    endTimeMs: 0,
    pendingSync: true
  });
  await app.fireVisibilityVisible();
  t = app.getSavedTimer();
  assert.equal(t.running, false);
  assert.equal(t.alarmRinging, false);
});

test("Android 14+ full-screen intent permission banner shows only when Alarm on and denied, hides on mute, and opens settings", async () => {
  const app = await mountApp({
    fullScreenGranted: false
  });
  assert.equal(app.getEl("fullScreenIntentNotice").hidden, false);

  // Tapping CTA opens Android full-screen intent settings
  app.getEl("openFullScreenIntentSettingsBtn").click();
  assert.equal(app.liveTimerCalls.openFullScreenIntentSettings, 1);

  // Muting alarm hides the banner; unmuting brings it back
  app.getEl("cmMuteBtn").click();
  assert.equal(app.getEl("fullScreenIntentNotice").hidden, true);
  app.getEl("cmMuteBtn").click();
  assert.equal(app.getEl("fullScreenIntentNotice").hidden, false);

  // Dismiss button hides banner cleanly
  app.getEl("dismissFullScreenIntentNoticeBtn").click();
  assert.equal(app.getEl("fullScreenIntentNotice").hidden, true);

  // Granting permission keeps banner hidden after foreground resume
  app.setFullScreenGranted(true);
  await app.fireAppStateActive();
  assert.equal(app.getEl("fullScreenIntentNotice").hidden, true);
});

test("LiveTimer native plugin & web no-ops expose v5 channel, fullScreenIntent (1008), overlay Activity, and permission helpers", async () => {
  assert.equal((await liveTimerWeb.LiveTimer.checkFullScreenIntentPermission()).granted, true);
  assert.equal(await liveTimerWeb.LiveTimer.openFullScreenIntentSettings(), undefined);
  assert.match(pluginIndexSource, /checkFullScreenIntentPermission/);
  assert.match(pluginIndexSource, /openFullScreenIntentSettings/);

  assert.match(pluginManifestSource, /android\.permission\.USE_FULL_SCREEN_INTENT/);
  assert.match(pluginManifestSource, /LiveTimerAlarmActivity/);

  assert.match(pluginJavaSource, /ALARM_CHANNEL_ID\s*=\s*"grainratio-alarm-v5"/);
  assert.match(pluginJavaSource, /REQ_ALARM_FULL_SCREEN\s*=\s*1008/);
  assert.match(pluginJavaSource, /setBypassDnd\(true\)/);
  assert.match(pluginJavaSource, /Notification\.VISIBILITY_PUBLIC/);
  assert.match(pluginJavaSource, /ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT/);
  assert.match(pluginJavaSource, /checkFullScreenIntentPermission/);
  assert.match(pluginJavaSource, /openFullScreenIntentSettings/);

  assert.match(receiverJavaSource, /setFullScreenIntent\(fullScreenIntent,\s*true\)/);
  assert.match(receiverJavaSource, /LiveTimerAlarmActivity\.finishIfOpen\(\)/);
  assert.match(receiverJavaSource, /performStartNextStage/);
  assert.match(receiverJavaSource, /performStopAlarm/);

  assert.match(alarmActivityJavaSource, /setShowWhenLocked\(true\)/);
  assert.match(alarmActivityJavaSource, /setTurnScreenOn\(true\)/);
  assert.match(alarmActivityJavaSource, /FLAG_KEEP_SCREEN_ON/);
  assert.match(alarmActivityJavaSource, /"Dismiss"/);
});
