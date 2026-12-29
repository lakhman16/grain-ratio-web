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
const measurementsSource = fs.readFileSync(path.join(rootDir, "measurements.js"), "utf8");
const grainsData = JSON.parse(
  fs.readFileSync(path.join(rootDir, "data", "grains.json"), "utf8")
);

function createClassList() {
  const set = new Set();
  return {
    add(...cls) {
      cls.forEach((c) => set.add(c));
    },
    remove(...cls) {
      cls.forEach((c) => set.delete(c));
    },
    contains(c) {
      return set.has(c);
    }
  };
}

class FakeElement {
  constructor(tagName = "div", id = "") {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    this.className = "";
    this.classList = createClassList();
    this.dataset = {};
    this.style = {
      setProperty() {},
      removeProperty() {}
    };
    this.attributes = new Map();
    this.children = [];
    this.listeners = new Map();
    this.textContent = "";
    this.value = "";
    this.title = "";
    this.disabled = false;
    this.hidden = false;
    this.inert = false;
    this.parentNode = null;
    this.tabIndex = 0;
    this.scrollLeft = 0;
    this.clientWidth = 360;
    this.scrollWidth = 360;
    this.maxLength = -1;
    this.type = "";
    this.noValidate = false;
    this._ownerDoc = null;
    this._innerHtmlWrites = 0;
  }

  get innerHTML() {
    return "";
  }
  set innerHTML(val) {
    if (val !== "") {
      this._innerHtmlWrites += 1;
      throw new Error(`Unexpected non-empty innerHTML write: ${val}`);
    }
    this.children.forEach((c) => {
      c.parentNode = null;
    });
    this.children = [];
  }

  setAttribute(k, v) {
    this.attributes.set(k, String(v));
    if (k.startsWith("data-")) {
      const key = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[key] = String(v);
    }
  }
  getAttribute(k) {
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  removeAttribute(k) {
    this.attributes.delete(k);
  }
  appendChild(child) {
    if (child && typeof child === "object") {
      child.parentNode = this;
      this.children.push(child);
    }
    return child;
  }
  append(...nodes) {
    nodes.forEach((n) => this.appendChild(n));
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, event = {}) {
    const ev = {
      type,
      target: this,
      stopPropagation() {},
      preventDefault() {
        this.defaultPrevented = true;
      },
      defaultPrevented: false,
      ...event
    };
    for (const fn of this.listeners.get(type) || []) fn(ev);
    return ev;
  }
  click() {
    if (this.disabled) return;
    this.dispatch("click");
  }
  input(val) {
    this.value = val;
    this.dispatch("input");
  }
  submit() {
    this.dispatch("submit");
  }
  focus() {
    if (this._ownerDoc) this._ownerDoc.activeElement = this;
  }
  scrollIntoView() {}
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (sel === "[hidden]" && cur.hidden) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(sel) {
    const results = [];
    const match = (node) => {
      if (sel === ".cup-dial-pill") return node.className.split(/\s+/).includes("cup-dial-pill");
      if (sel === ".setup-card") return node.className.split(/\s+/).includes("setup-card");
      if (sel === ".setups-delete-confirm") {
        return node.className.split(/\s+/).includes("setups-delete-confirm");
      }
      if (sel === ".setup-card-name") {
        return node.className.split(/\s+/).includes("setup-card-name");
      }
      if (sel === 'button[data-setup-action="restore"]') {
        return node.tagName === "BUTTON" && node.dataset.setupAction === "restore";
      }
      if (sel === 'button[data-setup-action="rename"]') {
        return node.tagName === "BUTTON" && node.dataset.setupAction === "rename";
      }
      if (sel === 'button[data-setup-action="delete"]') {
        return node.tagName === "BUTTON" && node.dataset.setupAction === "delete";
      }
      const actionIdMatch = sel.match(/^button\[data-setup-action="([^"]+)"\]\[data-setup-id="([^"]+)"\]$/);
      if (actionIdMatch) {
        return (
          node.tagName === "BUTTON" &&
          node.dataset.setupAction === actionIdMatch[1] &&
          node.dataset.setupId === actionIdMatch[2]
        );
      }
      const renameInputMatch = sel.match(/^input\[data-setup-rename-input="([^"]+)"\]$/);
      if (renameInputMatch) {
        return node.tagName === "INPUT" && node.dataset.setupRenameInput === renameInputMatch[1];
      }
      const deleteCancelMatch = sel.match(/^button\[data-setup-delete-cancel="([^"]+)"\]$/);
      if (deleteCancelMatch) {
        return node.tagName === "BUTTON" && node.dataset.setupDeleteCancel === deleteCancelMatch[1];
      }
      if (sel.includes("button:not([disabled])")) {
        return (
          (node.tagName === "BUTTON" || node.tagName === "INPUT" || node.tagName === "TEXTAREA") &&
          !node.disabled
        );
      }
      return false;
    };
    const walk = (node) => {
      for (const ch of node.children || []) {
        if (match(ch)) results.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return results;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  getBoundingClientRect() {
    return { width: 100, height: 44, top: 0, left: 0, right: 100, bottom: 44 };
  }
}

async function mountApp({
  savedState = null,
  rawLocalSetups = null,
  localSetItemHook = null,
  nativePrefs = null,
  rawPrefsSetups = null,
  prefsSetHook = null,
  liveTimer = null
} = {}) {
  const elements = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const localStore = new Map();
  const prefsStore = new Map();
  const historyCalls = [];
  const timers = [];
  let nextTimerId = 1;

  if (savedState) {
    localStore.set("grainratio_state_v1", JSON.stringify(savedState));
  }
  if (rawLocalSetups !== null) {
    localStore.set("graincue_saved_setups_v1", rawLocalSetups);
  }
  if (rawPrefsSetups !== null) {
    prefsStore.set("graincue_saved_setups_v1", rawPrefsSetups);
  }

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: new FakeElement("html"),
    body: new FakeElement("body"),
    createElement(tag) {
      const el = new FakeElement(tag);
      el._ownerDoc = doc;
      return el;
    },
    createElementNS(_ns, tag) {
      const el = new FakeElement(tag);
      el._ownerDoc = doc;
      return el;
    },
    createTextNode(text) {
      return { textContent: String(text), parentNode: null };
    },
    getElementById(id) {
      if (!elements.has(id)) {
        const el = new FakeElement("div", id);
        el._ownerDoc = doc;
        if (
          id === "cookingModeOverlay" ||
          id === "infoModal" ||
          id === "grainPickerModal" ||
          id === "notesSheetModal" ||
          id === "setupsModal" ||
          id === "setupsSaveForm" ||
          id === "setupsTimerNotice" ||
          id === "setupsTimerError" ||
          id === "setupsFinishSessionBtn" ||
          id === "setupsFinishConfirmBox" ||
          id === "setupsStorageNotice" ||
          id === "setupsLimitNote" ||
          id === "cmConfirmBar" ||
          id === "cmAlarmBanner" ||
          id === "emptyState" ||
          id === "setupsEmptyState" ||
          id === "timerMiniBar"
        ) {
          el.hidden = true;
        }
        elements.set(id, el);
      }
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };
  doc.activeElement = doc.body;

  const plugins = {};
  if (nativePrefs) {
    plugins.Preferences = {
      async get({ key }) {
        return { value: prefsStore.has(key) ? prefsStore.get(key) : null };
      },
      async set({ key, value }) {
        if (prefsSetHook) {
          await prefsSetHook(key, value, prefsStore);
        }
        prefsStore.set(key, String(value));
      }
    };
  }
  if (liveTimer) {
    plugins.LiveTimer = liveTimer;
  }
  const capacitorObj =
    nativePrefs || liveTimer
      ? {
          isNativePlatform: () => true,
          Plugins: plugins
        }
      : undefined;

  const sandbox = {
    window: null,
    document: doc,
    Capacitor: capacitorObj,
    history: {
      pushState(state, title) {
        historyCalls.push({ action: "pushState", state, title });
      },
      back() {
        historyCalls.push({ action: "back" });
      }
    },
    localStorage: {
      getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
      setItem: (k, v) => {
        if (localSetItemHook) localSetItemHook(k, v);
        localStore.set(k, String(v));
      },
      removeItem: (k) => localStore.delete(k)
    },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async () => ({ ok: true, json: async () => grainsData }),
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timers.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const t = timers.find((item) => item.id === id);
      if (t) t.cleared = true;
    },
    setInterval: () => 999,
    clearInterval() {},
    requestAnimationFrame(fn) {
      fn();
      return 1;
    },
    console: { log() {}, warn() {}, error() {} }
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  };

  vm.createContext(sandbox);
  vm.runInContext(measurementsSource, sandbox, { filename: "measurements.js" });
  vm.runInContext(appSource, sandbox, { filename: "app.js" });

  const flush = async () => {
    for (let i = 0; i < 6; i += 1) {
      await new Promise((r) => setImmediate(r));
    }
  };
  await flush();

  return {
    doc,
    getEl: (id) => doc.getElementById(id),
    localStore,
    prefsStore,
    historyCalls,
    flush,
    flushTimers(maxMs = 2000) {
      let ran = true;
      let guard = 0;
      while (ran && guard < 20) {
        ran = false;
        guard += 1;
        for (const t of [...timers]) {
          if (!t.cleared && t.ms <= maxMs) {
            t.cleared = true;
            t.fn();
            ran = true;
          }
        }
      }
    },
    fireKey(key, shiftKey = false) {
      const ev = {
        key,
        shiftKey,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        }
      };
      for (const fn of docListeners.get("keydown") || []) fn(ev);
      return ev;
    },
    firePopstate(state = undefined) {
      for (const fn of winListeners.get("popstate") || []) {
        fn({ type: "popstate", state });
      }
    }
  };
}

function makeSetup(overrides = {}) {
  return {
    id: overrides.id || "setup_1",
    name: overrides.name || "Weekday Dal",
    grainId: overrides.grainId || "toor-dal",
    vesselId: overrides.vesselId || "pressure_cooker",
    cupStandardId: overrides.cupStandardId || "metric_200",
    cups: overrides.cups !== undefined ? overrides.cups : 1,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides
  };
}

async function saveViaUi(app, name) {
  app.getEl("setupsShowSaveBtn").click();
  app.getEl("setupNameInput").input(name);
  app.getEl("setupsSaveForm").submit();
  await app.flush();
}

test("Markup puts #openSetupsBtn in .top-actions, #setupsModal before announcers, and keeps tokens", () => {
  assert.match(htmlSource, /class="top-actions"[\s\S]*?id="openSetupsBtn"[\s\S]*?id="themeToggle"/);
  const modalIdx = htmlSource.indexOf('id="setupsModal"');
  const announcerIdx = htmlSource.indexOf('id="srAnnouncer"');
  assert.ok(modalIdx > 0 && modalIdx < announcerIdx, "#setupsModal must appear before #srAnnouncer");
  assert.match(stylesSource, /\.setups-header-btn\s*\{/);
  assert.match(stylesSource, /\.setup-card-actions\s+\.btn\s*\{[^}]*min-height:\s*44px;/s);
});

test("Save, restore, rename, delete, duplicate names, and preservation of favorites/notes", async () => {
  const app = await mountApp({
    savedState: {
      grainId: "toor-dal",
      vessel: "pressure_cooker",
      cupStandardId: "metric_200",
      cups: 1.5,
      favorites: ["aged-basmati"],
      notes: { "toor-dal": "Pinch of turmeric" }
    }
  });

  app.getEl("openSetupsBtn").click();
  assert.equal(app.getEl("setupsModal").hidden, false);
  assert.equal(app.getEl("appShell").inert, true);
  assert.equal(app.getEl("srAnnouncer").inert, false);

  // Save current setup
  await saveViaUi(app, "Weekday Dal");
  app.flushTimers(100);
  assert.match(app.getEl("srAnnouncer").textContent, /Saved setup Weekday Dal/);

  // Verify schema stores references only — no ratios, nutrition, durations, or timer state
  const rawStored = JSON.parse(app.localStore.get("graincue_saved_setups_v1"));
  assert.equal(rawStored.version, 1);
  assert.equal(rawStored.setups.length, 1);
  const savedItem = rawStored.setups[0];
  assert.deepEqual(
    Object.keys(savedItem).sort(),
    ["createdAt", "cupStandardId", "cups", "grainId", "grams", "id", "inputMode", "name", "people", "updatedAt", "vesselId"]
  );

  // Duplicate name allowed with non-blocking hint
  app.getEl("setupsShowSaveBtn").click();
  app.getEl("setupNameInput").input("weekday dal");
  assert.match(app.getEl("setupSaveFeedback").textContent, /Another setup already uses this name/);
  app.getEl("setupsSaveForm").submit();
  await app.flush();
  assert.equal(JSON.parse(app.localStore.get("graincue_saved_setups_v1")).setups.length, 2);

  // Rename first setup (does not alter cooking selections)
  const firstId = JSON.parse(app.localStore.get("graincue_saved_setups_v1")).setups[0].id;
  app.getEl("setupsList").querySelector(`button[data-setup-action="rename"][data-setup-id="${firstId}"]`).click();
  const renameInput = app.getEl("setupsList").querySelector(`input[data-setup-rename-input="${firstId}"]`);
  renameInput.input("Sunday Dal");
  renameInput.parentNode.submit();
  await app.flush();
  const afterRename = JSON.parse(app.localStore.get("graincue_saved_setups_v1")).setups[0];
  assert.equal(afterRename.name, "Sunday Dal");
  assert.equal(afterRename.grainId, "toor-dal");
  assert.equal(afterRename.cups, 1.5);

  // Delete confirmation focuses Cancel first, Escape cancels delete
  app.getEl("setupsList").querySelector(`button[data-setup-action="delete"][data-setup-id="${firstId}"]`).click();
  const cancelBtn = app.getEl("setupsList").querySelector(`button[data-setup-delete-cancel="${firstId}"]`);
  assert.equal(app.doc.activeElement, cancelBtn);
  app.fireKey("Escape");
  assert.equal(app.getEl("setupsModal").hidden, false, "Escape cancels inline delete before closing modal");
  assert.equal(JSON.parse(app.localStore.get("graincue_saved_setups_v1")).setups.length, 2);

  // Confirm delete removes only that setup and preserves favorites & notes
  app.getEl("setupsList").querySelector(`button[data-setup-action="delete"][data-setup-id="${firstId}"]`).click();
  const confirmBox = app.getEl("setupsList").querySelector(".setups-delete-confirm");
  const confirmDeleteBtn = confirmBox.querySelectorAll("button:not([disabled])")[1];
  confirmDeleteBtn.click();
  await app.flush();
  assert.equal(JSON.parse(app.localStore.get("graincue_saved_setups_v1")).setups.length, 1);
  const appState = JSON.parse(app.localStore.get("grainratio_state_v1"));
  assert.deepEqual(appState.favorites, ["aged-basmati"]);
  assert.equal(appState.notes["toor-dal"], "Pinch of turmeric");
});

test("Empty name, max name length (40), and 20-setup limit enforced cleanly", async () => {
  const twenty = Array.from({ length: 20 }, (_, i) =>
    makeSetup({ id: `s_${i}`, name: `Setup ${i + 1}` })
  );
  const app = await mountApp({
    rawLocalSetups: JSON.stringify({ version: 1, setups: [] })
  });
  app.getEl("openSetupsBtn").click();

  // Empty name rejected
  await saveViaUi(app, "   ");
  assert.match(app.getEl("setupSaveFeedback").textContent, /Enter a name/);
  assert.equal(app.localStore.get("graincue_saved_setups_v1"), JSON.stringify({ version: 1, setups: [] }));

  // Over 40 chars rejected
  await saveViaUi(app, "A".repeat(41));
  assert.match(app.getEl("setupSaveFeedback").textContent, /40 characters or fewer/);

  // 20-setup limit disables Save button and explains limit without deleting older setups
  const fullApp = await mountApp({
    rawLocalSetups: JSON.stringify({ version: 1, setups: twenty })
  });
  fullApp.getEl("openSetupsBtn").click();
  assert.equal(fullApp.getEl("setupsShowSaveBtn").disabled, true);
  assert.equal(fullApp.getEl("setupsLimitNote").hidden, false);
  assert.equal(JSON.parse(fullApp.localStore.get("graincue_saved_setups_v1")).setups.length, 20);
  // Restore, rename, delete stay available at limit
  const firstRestore = fullApp.getEl("setupsList").querySelector('button[data-setup-action="restore"]');
  const firstRename = fullApp.getEl("setupsList").querySelector('button[data-setup-action="rename"]');
  const firstDelete = fullApp.getEl("setupsList").querySelector('button[data-setup-action="delete"]');
  assert.equal(firstRestore.disabled, false);
  assert.equal(firstRename.disabled, false);
  assert.equal(firstDelete.disabled, false);
});

test("Invalid grain/vessel/cup/quantity records stay visible as Unavailable with Restore disabled", async () => {
  const badSetups = [
    makeSetup({ id: "bad_grain", name: "Old Grain", grainId: "deleted-grain" }),
    makeSetup({ id: "bad_vessel", name: "Old Vessel", vesselId: "air_fryer" }),
    makeSetup({ id: "bad_cup", name: "Old Cup", cupStandardId: "mega_500" }),
    makeSetup({ id: "bad_qty", name: "Bad Qty", cups: 99 })
  ];
  const app = await mountApp({
    rawLocalSetups: JSON.stringify({ version: 1, setups: badSetups })
  });
  app.getEl("openSetupsBtn").click();
  const cards = app.getEl("setupsList").querySelectorAll(".setup-card");
  assert.equal(cards.length, 4);
  for (const card of cards) {
    assert.equal(card.dataset.status, "unavailable");
    const restoreBtn = card.querySelector('button[data-setup-action="restore"]');
    assert.equal(restoreBtn.disabled, true);
  }
});

test("Corrupt JSON and future schema version leave raw storage completely untouched and read-only", async () => {
  const corruptRaw = "{not valid json";
  const corruptApp = await mountApp({ rawLocalSetups: corruptRaw });
  corruptApp.getEl("openSetupsBtn").click();
  assert.equal(corruptApp.getEl("setupsStorageNotice").hidden, false);
  assert.equal(corruptApp.getEl("setupsShowSaveBtn").disabled, true);
  assert.equal(corruptApp.localStore.get("graincue_saved_setups_v1"), corruptRaw);

  const futureRaw = JSON.stringify({ version: 2, setups: [makeSetup()] });
  const futureApp = await mountApp({ rawLocalSetups: futureRaw });
  futureApp.getEl("openSetupsBtn").click();
  assert.match(futureApp.getEl("setupsStorageNotice").textContent, /newer version/i);
  assert.equal(futureApp.getEl("setupsShowSaveBtn").disabled, true);
  assert.equal(futureApp.localStore.get("graincue_saved_setups_v1"), futureRaw);
});

test("Native Capacitor Preferences persistence, migration, write failure, and serialized concurrent writes", async () => {
  // Preferences authoritative + survives restart
  const initialPref = JSON.stringify({ version: 1, setups: [makeSetup({ id: "p1", name: "From Prefs" })] });
  const localStale = JSON.stringify({ version: 1, setups: [makeSetup({ id: "l1", name: "Stale Local" })] });
  const app = await mountApp({
    nativePrefs: true,
    rawPrefsSetups: initialPref,
    rawLocalSetups: localStale
  });
  app.getEl("openSetupsBtn").click();
  assert.equal(app.getEl("setupsList").querySelectorAll(".setup-card").length, 1);
  assert.equal(app.getEl("setupsList").querySelector(".setup-card-name").textContent, "From Prefs");

  // Write failure does not announce success or mutate state
  const failApp = await mountApp({
    nativePrefs: true,
    prefsSetHook: async () => {
      throw new Error("Disk full");
    }
  });
  failApp.getEl("openSetupsBtn").click();
  await saveViaUi(failApp, "Should Fail");
  failApp.flushTimers(100);
  assert.equal(failApp.prefsStore.has("graincue_saved_setups_v1"), false);
  assert.doesNotMatch(failApp.getEl("srAnnouncer").textContent, /Saved setup Should Fail/);
  assert.match(failApp.getEl("setupSaveFeedback").textContent, /Could not save/);

  // Concurrent write ordering serialized via queue (first slow, second fast)
  const writeOrder = [];
  const raceApp = await mountApp({
    nativePrefs: true,
    prefsSetHook: async (_k, value) => {
      const parsed = JSON.parse(value);
      const count = parsed.setups.length;
      writeOrder.push(`start:${count}`);
      if (count === 1) {
        await new Promise((r) => setTimeout(r, 20));
      }
      writeOrder.push(`end:${count}`);
    }
  });
  raceApp.getEl("openSetupsBtn").click();
  raceApp.getEl("setupsShowSaveBtn").click();
  raceApp.getEl("setupNameInput").input("First");
  raceApp.getEl("setupsSaveForm").submit();
  raceApp.getEl("setupNameInput").input("Second");
  raceApp.getEl("setupsSaveForm").submit();
  await new Promise((r) => setTimeout(r, 60));
  await raceApp.flush();
  assert.deepEqual(writeOrder, ["start:1", "end:1", "start:2", "end:2"]);
  assert.equal(JSON.parse(raceApp.prefsStore.get("graincue_saved_setups_v1")).setups.length, 2);
});

test("Active timer AND completed-but-not-reset timer block Restore without modifying timer state", async () => {
  const cases = [
    {
      label: "running",
      timer: {
        grainId: "aged-basmati",
        vessel: "pressure_cooker",
        stageIndex: 1,
        remainingMs: 300000,
        durationMs: 600000,
        running: true,
        endTimeMs: Date.now() + 300000,
        completedStages: [true, false, false],
        awaitingNext: false,
        allDone: false,
        alarmRinging: false
      }
    },
    {
      label: "completed-not-reset (allDone && !alarmRinging)",
      timer: {
        grainId: "aged-basmati",
        vessel: "pressure_cooker",
        stageIndex: 2,
        remainingMs: 0,
        durationMs: 600000,
        running: false,
        endTimeMs: null,
        completedStages: [true, true, true],
        awaitingNext: false,
        allDone: true,
        alarmRinging: false
      }
    }
  ];

  for (const tc of cases) {
    const app = await mountApp({
      savedState: {
        grainId: "sona-masoori-ponni",
        vessel: "rice_cooker",
        cups: 2,
        timer: tc.timer
      },
      rawLocalSetups: JSON.stringify({
        version: 1,
        setups: [makeSetup({ id: "s1", name: "Dal Setup", grainId: "toor-dal" })]
      })
    });
    app.getEl("openSetupsBtn").click();
    assert.equal(app.getEl("setupsTimerNotice").hidden, false, tc.label);
    const restoreBtn = app.getEl("setupsList").querySelector('button[data-setup-action="restore"]');
    assert.equal(restoreBtn.disabled, true, tc.label);
    // Saving current calculator selection still works while timer is engaged
    assert.equal(app.getEl("setupsShowSaveBtn").disabled, false, tc.label);
  }
});

test("Rajma unvalidated preset shows safety warning, restores without auto-switching, keeps Start Cooking disabled, and focuses Open Pot action", async () => {
  const app = await mountApp({
    savedState: {
      grainId: "sona-masoori-ponni",
      vessel: "rice_cooker",
      cups: 1
    },
    rawLocalSetups: JSON.stringify({
      version: 1,
      setups: [
        makeSetup({
          id: "rajma_pc",
          name: "Rajma Cooker",
          grainId: "rajma-kidney-beans",
          vesselId: "pressure_cooker",
          cupStandardId: "standard_240",
          cups: 1
        })
      ]
    })
  });
  app.getEl("openSetupsBtn").click();
  const card = app.getEl("setupsList").querySelector(".setup-card");
  assert.equal(card.dataset.status, "restricted");

  card.querySelector('button[data-setup-action="restore"]').click();
  assert.equal(app.getEl("setupsModal").hidden, true);
  assert.equal(app.getEl("selectedGrainName").textContent, "Rajma (Kidney Beans)");
  assert.equal(app.getEl("openCookingModeBtn").dataset.action, "use-open-pot", "CTA must switch to Open Pot guidance");
  assert.equal(app.getEl("preCookSafetyCard").hidden, false);
  assert.equal(app.doc.activeElement, app.getEl("openCookingModeBtn"));
});

test("User-entered setup names with HTML are rendered safely via textContent, with distinct accessible labels and Back/Forward support", async () => {
  const xssName = "<img src=x onerror=alert(1)> Dal";
  const app = await mountApp({
    rawLocalSetups: JSON.stringify({
      version: 1,
      setups: [makeSetup({ id: "xss_1", name: xssName })]
    })
  });
  app.getEl("openSetupsBtn").click();
  const titleEl = app.getEl("setupsList").querySelector(".setup-card-name");
  assert.equal(titleEl.textContent, xssName);
  assert.equal(app.getEl("setupsList")._innerHtmlWrites, 0);

  const restoreBtn = app.getEl("setupsList").querySelector('button[data-setup-action="restore"]');
  const renameBtn = app.getEl("setupsList").querySelector('button[data-setup-action="rename"]');
  const deleteBtn = app.getEl("setupsList").querySelector('button[data-setup-action="delete"]');
  assert.match(restoreBtn.getAttribute("aria-label"), /^Restore <img/);
  assert.equal(renameBtn.getAttribute("aria-label"), `Rename ${xssName}`);
  assert.equal(deleteBtn.getAttribute("aria-label"), `Delete ${xssName}`);

  // Real Back depth closes modal, Forward is safe no-op
  const depth = app.historyCalls.at(-1).state.grainCueDepth;
  app.firePopstate({ grainCueDialog: "setupsModal", grainCueDepth: 0 });
  assert.equal(app.getEl("setupsModal").hidden, true);
  assert.equal(app.doc.activeElement, app.getEl("openSetupsBtn"));
  app.firePopstate({ grainCueDialog: "setupsModal", grainCueDepth: depth });
  assert.equal(app.getEl("setupsModal").hidden, true);
});

test("Skip stage, awaitingNext stage, and allDone+ringing keep Restore blocked without offering Finish Session", async () => {
  const cases = [
    {
      label: "stage_skipped",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 1,
        remainingMs: 600000,
        durationMs: 600000,
        running: false,
        endTimeMs: null,
        completedStages: [true, false, false],
        awaitingNext: false,
        allDone: false,
        alarmRinging: false
      }
    },
    {
      label: "awaiting_next",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 0,
        remainingMs: 0,
        durationMs: 1200000,
        running: false,
        endTimeMs: null,
        completedStages: [true, false, false],
        awaitingNext: true,
        allDone: false,
        alarmRinging: false
      }
    },
    {
      label: "alarm_ringing",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 2,
        remainingMs: 0,
        durationMs: 600000,
        running: false,
        endTimeMs: null,
        completedStages: [true, true, true],
        awaitingNext: false,
        allDone: true,
        alarmRinging: true
      }
    }
  ];

  for (const tc of cases) {
    const app = await mountApp({
      savedState: { timer: tc.timer },
      rawLocalSetups: JSON.stringify({ version: 1, setups: [makeSetup({ id: "s1", name: "Dal" })] })
    });
    app.getEl("openSetupsBtn").click();
    assert.equal(app.getEl("setupsTimerNotice").hidden, false, tc.label);
    assert.equal(app.getEl("setupsTimerNotice").dataset.sessionState, tc.label);
    assert.equal(app.getEl("setupsFinishSessionBtn").hidden, true, `${tc.label} must not show Finish Session`);
    assert.equal(app.getEl("setupsList").querySelector('button[data-setup-action="restore"]').disabled, true, tc.label);
  }
});

test("All done + dismissed offers Finish Session & Unlock Setups, confirms with Cancel focused first, cleans up native timer, unlocks Restore, and preserves setups", async () => {
  const stopCalls = [];
  const app = await mountApp({
    savedState: {
      grainId: "sona-masoori-ponni",
      vessel: "rice_cooker",
      cups: 1,
      timer: {
        grainId: "aged-basmati",
        vessel: "pressure_cooker",
        stageIndex: 2,
        remainingMs: 0,
        durationMs: 600000,
        running: false,
        endTimeMs: null,
        completedStages: [true, true, true],
        awaitingNext: false,
        allDone: true,
        alarmRinging: false
      }
    },
    rawLocalSetups: JSON.stringify({
      version: 1,
      setups: [
        makeSetup({ id: "s1", name: "Weekday Dal", grainId: "toor-dal" }),
        makeSetup({ id: "s2", name: "Rajma Cooker", grainId: "rajma-kidney-beans", vesselId: "pressure_cooker" })
      ]
    }),
    liveTimer: {
      async getNativeState() {
        return { state: "IDLE", stageIndex: 2, pendingSync: false };
      },
      async stop(opts) {
        stopCalls.push({ ...opts });
      }
    }
  });

  app.getEl("openSetupsBtn").click();
  assert.equal(app.getEl("setupsTimerNotice").dataset.sessionState, "completed_dismissed");
  assert.equal(
    app.getEl("setupsTimerNoticeText").textContent,
    "Cooking session completed. Finish this session to restore a saved setup."
  );
  assert.equal(app.getEl("setupsFinishSessionBtn").hidden, false);
  assert.equal(app.getEl("setupsList").querySelector('button[data-setup-action="restore"]').disabled, true);

  // Open confirmation -> Cancel focused first -> Escape cancels without unlocking
  app.getEl("setupsFinishSessionBtn").click();
  assert.equal(app.getEl("setupsFinishConfirmBox").hidden, false);
  assert.equal(app.doc.activeElement, app.getEl("setupsFinishCancelBtn"));
  app.fireKey("Escape");
  assert.equal(app.getEl("setupsFinishConfirmBox").hidden, true);
  assert.equal(app.getEl("setupsModal").hidden, false);
  assert.equal(app.getEl("setupsList").querySelector('button[data-setup-action="restore"]').disabled, true);

  // Confirm Finish Session -> awaits native stop -> resets timer -> unlocks Restore -> keeps both setups
  app.getEl("setupsFinishSessionBtn").click();
  app.getEl("setupsFinishConfirmBtn").click();
  await app.flush();

  assert.deepEqual(stopCalls, [{ clearAlarm: true }]);
  assert.equal(app.getEl("setupsTimerNotice").hidden, true);
  const restores = app.getEl("setupsList").querySelectorAll('button[data-setup-action="restore"]');
  assert.equal(restores.length, 2);
  assert.equal(restores[0].disabled, false);
  assert.equal(restores[1].disabled, false);
  assert.equal(JSON.parse(app.localStore.get("graincue_saved_setups_v1")).setups.length, 2);
  const resetTimer = JSON.parse(app.localStore.get("grainratio_state_v1")).timer;
  assert.equal(resetTimer.allDone, false);
  assert.equal(resetTimer.stageIndex, 0);
  assert.deepEqual(resetTimer.completedStages, [false, false, false]);

  // Restoring Rajma preset after Finish Session still enforces PR #30 safety restrictions
  restores[1].click();
  assert.equal(app.getEl("openCookingModeBtn").dataset.action, "use-open-pot");
  assert.equal(app.getEl("preCookSafetyCard").hidden, false);
  assert.equal(app.doc.activeElement, app.getEl("openCookingModeBtn"));
});

test("Native cleanup failure keeps Restore blocked and preserves completed session and saved setups", async () => {
  const app = await mountApp({
    savedState: {
      grainId: "sona-masoori-ponni",
      vessel: "pressure_cooker",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 2,
        remainingMs: 0,
        durationMs: 600000,
        running: false,
        endTimeMs: null,
        completedStages: [true, true, true],
        awaitingNext: false,
        allDone: true,
        alarmRinging: false
      }
    },
    rawLocalSetups: JSON.stringify({
      version: 1,
      setups: [makeSetup({ id: "s1", name: "Weekday Dal" })]
    }),
    liveTimer: {
      async getNativeState() {
        return { state: "IDLE", stageIndex: 2, pendingSync: false };
      },
      async stop() {
        throw new Error("Native stop failed");
      }
    }
  });

  app.getEl("openSetupsBtn").click();
  app.getEl("setupsFinishSessionBtn").click();
  app.getEl("setupsFinishConfirmBtn").click();
  await app.flush();

  assert.equal(app.getEl("setupsTimerError").hidden, false);
  assert.match(app.getEl("setupsTimerError").textContent, /Could not clear/);
  assert.equal(app.getEl("setupsList").querySelector('button[data-setup-action="restore"]').disabled, true);
  const timerState = JSON.parse(app.localStore.get("grainratio_state_v1")).timer;
  assert.equal(timerState.allDone, true);
  assert.equal(JSON.parse(app.localStore.get("graincue_saved_setups_v1")).setups.length, 1);
});

test("Reset / Start Over in Cooking Mode immediately unlocks Restore in My Setups, and app restart reconciles active native state", async () => {
  // Start Over from completed-dismissed state
  const app = await mountApp({
    savedState: {
      grainId: "sona-masoori-ponni",
      vessel: "pressure_cooker",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 2,
        remainingMs: 0,
        durationMs: 600000,
        running: false,
        endTimeMs: null,
        completedStages: [true, true, true],
        awaitingNext: false,
        allDone: true,
        alarmRinging: false
      }
    },
    rawLocalSetups: JSON.stringify({
      version: 1,
      setups: [makeSetup({ id: "s1", name: "Weekday Dal" })]
    })
  });

  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Finish Cooking");
  assert.equal(app.getEl("cmResetBtn").textContent, "Start Over");
  app.getEl("cmPrimaryBtn").click();
  await app.flush();
  assert.equal(app.getEl("cookingModeOverlay").hidden, true);

  app.getEl("openSetupsBtn").click();
  assert.equal(app.getEl("setupsTimerNotice").hidden, true);
  assert.equal(app.getEl("setupsList").querySelector('button[data-setup-action="restore"]').disabled, false);

  // App restart where native reports RUNNING keeps Restore blocked even if JS saved allDone
  const restartApp = await mountApp({
    savedState: {
      grainId: "sona-masoori-ponni",
      vessel: "pressure_cooker",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 2,
        remainingMs: 0,
        durationMs: 600000,
        running: false,
        endTimeMs: null,
        completedStages: [true, true, true],
        awaitingNext: false,
        allDone: true,
        alarmRinging: false
      }
    },
    rawLocalSetups: JSON.stringify({
      version: 1,
      setups: [makeSetup({ id: "s1", name: "Weekday Dal" })]
    }),
    liveTimer: {
      async getNativeState() {
        return {
          state: "RUNNING",
          stageIndex: 1,
          endTimeMs: Date.now() + 180000,
          pendingSync: true
        };
      }
    }
  });

  restartApp.getEl("openSetupsBtn").click();
  assert.equal(restartApp.getEl("setupsTimerNotice").dataset.sessionState, "running");
  assert.equal(restartApp.getEl("setupsFinishSessionBtn").hidden, true);
  assert.equal(restartApp.getEl("setupsList").querySelector('button[data-setup-action="restore"]').disabled, true);
});

test("Start Over secondary button resets in-place, and unfinished awaitingNext/ringing sessions require confirmation", async () => {
  const app = await mountApp({
    savedState: {
      grainId: "sona-masoori-ponni",
      vessel: "pressure_cooker",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 2,
        remainingMs: 0,
        durationMs: 600000,
        running: false,
        endTimeMs: null,
        completedStages: [true, true, true],
        awaitingNext: false,
        allDone: true,
        alarmRinging: false
      }
    },
    rawLocalSetups: JSON.stringify({
      version: 1,
      setups: [makeSetup({ id: "s1", name: "Weekday Dal" })]
    })
  });

  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Finish Cooking");
  assert.equal(app.getEl("cmResetBtn").textContent, "Start Over");
  app.getEl("cmResetBtn").click();
  await app.flush();
  // Start Over stays in Cooking Mode at Stage 1 and unlocks Restore
  assert.equal(app.getEl("cookingModeOverlay").hidden, false);
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Start Soak");
  app.getEl("closeCookingModeBtn").click();
  app.getEl("openSetupsBtn").click();
  assert.equal(app.getEl("setupsList").querySelector('button[data-setup-action="restore"]').disabled, false);

  // Unfinished awaitingNext session requires confirmation before resetting
  const awaitingApp = await mountApp({
    savedState: {
      grainId: "sona-masoori-ponni",
      vessel: "pressure_cooker",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 0,
        remainingMs: 0,
        durationMs: 1200000,
        running: false,
        endTimeMs: null,
        completedStages: [true, false, false],
        awaitingNext: true,
        allDone: false,
        alarmRinging: false
      }
    }
  });
  awaitingApp.getEl("openCookingModeBtn").click();
  awaitingApp.getEl("cmResetBtn").click();
  assert.equal(awaitingApp.getEl("cmConfirmBar").hidden, false);
  assert.equal(awaitingApp.doc.activeElement, awaitingApp.getEl("cmConfirmCancelBtn"));
  awaitingApp.getEl("cmConfirmCancelBtn").click();
  assert.equal(awaitingApp.getEl("cmConfirmBar").hidden, true);
  assert.equal(JSON.parse(awaitingApp.localStore.get("grainratio_state_v1")).timer.awaitingNext, true);
});

test("Cross-grain browsing preserves active timer, blocks syncTimerBtn while active, and allows Finish & Load after completion", async () => {
  const futureEnd = Date.now() + 300000;
  const app = await mountApp({
    savedState: {
      grainId: "aged-basmati",
      vessel: "pressure_cooker",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 1,
        remainingMs: 300000,
        durationMs: 420000,
        running: true,
        endTimeMs: futureEnd,
        completedStages: [true, false, false],
        awaitingNext: false,
        allDone: false,
        alarmRinging: false
      }
    }
  });

  // Main CTA identifies the active timer grain rather than the browsed grain
  assert.match(app.getEl("openCookingModeLabel").textContent, /Sona Masoori/i);

  // Opening Cooking Mode shows distinct active vs calculator text and hides/blocks syncTimerBtn
  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("timerLockNotice").hidden, false);
  assert.match(app.getEl("timerLockText").textContent, /Active timer.*Sona Masoori/i);
  assert.match(app.getEl("timerLockText").textContent, /Calculator:.*Aged Basmati/i);
  assert.equal(app.getEl("syncTimerBtn").hidden, true);
  assert.equal(app.getEl("syncTimerBtn").disabled, true);
  const timerAfterOpen = JSON.parse(app.localStore.get("grainratio_state_v1")).timer;
  assert.equal(timerAfterOpen.grainId, "sona-masoori-ponni");
  assert.equal(timerAfterOpen.running, true);
  assert.equal(timerAfterOpen.stageIndex, 1);

  // Completed-and-dismissed cross-grain timer offers Finish & Load and safely cleans up before loading
  const stopCalls = [];
  const doneApp = await mountApp({
    savedState: {
      grainId: "aged-basmati",
      vessel: "rice_cooker",
      timer: {
        grainId: "sona-masoori-ponni",
        vessel: "pressure_cooker",
        stageIndex: 2,
        remainingMs: 0,
        durationMs: 600000,
        running: false,
        endTimeMs: null,
        completedStages: [true, true, true],
        awaitingNext: false,
        allDone: true,
        alarmRinging: false
      }
    },
    liveTimer: {
      async getNativeState() {
        return { state: "IDLE", stageIndex: 2, pendingSync: false };
      },
      async stop(opts) {
        stopCalls.push({ ...opts });
      }
    }
  });

  doneApp.getEl("openCookingModeBtn").click();
  assert.equal(doneApp.getEl("timerLockNotice").hidden, false);
  assert.equal(doneApp.getEl("syncTimerBtn").hidden, false);
  assert.match(doneApp.getEl("syncTimerBtn").textContent, /Finish & Load Aged Basmati/i);
  doneApp.getEl("syncTimerBtn").click();
  await doneApp.flush();
  assert.deepEqual(stopCalls, [{ clearAlarm: true }]);
  const loadedTimer = JSON.parse(doneApp.localStore.get("grainratio_state_v1")).timer;
  assert.equal(loadedTimer.grainId, "aged-basmati");
  assert.equal(loadedTimer.vessel, "rice_cooker");
  assert.equal(loadedTimer.allDone, false);
  assert.equal(doneApp.getEl("timerLockNotice").hidden, true);
});
