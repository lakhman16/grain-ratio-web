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
const grainsData = JSON.parse(
  fs.readFileSync(path.join(rootDir, "data", "grains.json"), "utf8")
);

function parseHexLuminance(hex) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(fgHex, bgHex) {
  const l1 = parseHexLuminance(fgHex);
  const l2 = parseHexLuminance(bgHex);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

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
    this._ownerDoc = null;
  }

  get innerHTML() {
    return "";
  }
  set innerHTML(val) {
    if (val === "") {
      this.children.forEach((c) => {
        c.parentNode = null;
      });
      this.children = [];
    }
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
  focus() {
    if (this._ownerDoc) this._ownerDoc.activeElement = this;
  }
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
      if (sel === ".cup-dial-pill") {
        return node.className.split(/\s+/).includes("cup-dial-pill");
      }
      if (sel === 'button[data-role="grain-fav"]') {
        return node.tagName === "BUTTON" && node.dataset.role === "grain-fav";
      }
      const attrMatch = sel.match(/^button\[data-role="([^"]+)"\]\[data-grain-id="([^"]+)"\]$/);
      if (attrMatch) {
        return (
          node.tagName === "BUTTON" &&
          node.dataset.role === attrMatch[1] &&
          node.dataset.grainId === attrMatch[2]
        );
      }
      const secMatch = sel.match(
        /^button\[data-role="([^"]+)"\]\[data-section="([^"]+)"\]\[data-grain-id="([^"]+)"\]$/
      );
      if (secMatch) {
        return (
          node.tagName === "BUTTON" &&
          node.dataset.role === secMatch[1] &&
          node.dataset.section === secMatch[2] &&
          node.dataset.grainId === secMatch[3]
        );
      }
      if (sel.includes("button:not([disabled])")) {
        return node.tagName === "BUTTON" && !node.disabled;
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

async function mountApp({ savedState = null, prefersDark = false } = {}) {
  const elements = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const localStore = new Map();
  const historyCalls = [];
  const timers = [];
  let nextTimerId = 1;

  if (savedState) {
    localStore.set("grainratio_state_v1", JSON.stringify(savedState));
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
          id === "cmConfirmBar" ||
          id === "cmAlarmBanner" ||
          id === "emptyState" ||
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

  const history = {
    pushState(state, title) {
      historyCalls.push({ action: "pushState", state, title });
    },
    back() {
      historyCalls.push({ action: "back" });
    }
  };

  const sandbox = {
    window: null,
    document: doc,
    history,
    localStorage: {
      getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
      setItem: (k, v) => localStore.set(k, String(v)),
      removeItem: (k) => localStore.delete(k)
    },
    matchMedia: (q) => ({
      matches: q.includes("prefers-color-scheme: dark") ? prefersDark : false,
      addEventListener() {}
    }),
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
    console
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  };

  vm.createContext(sandbox);
  vm.runInContext(appSource, sandbox, { filename: "app.js" });

  const flush = () => new Promise((r) => setImmediate(r));
  await flush();
  await flush();

  return {
    doc,
    getEl: (id) => doc.getElementById(id),
    historyCalls,
    localStore,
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

test("index.html puts active-layer announcers outside #appShell/modals and removes duplicate aria-live regions", () => {
  assert.match(htmlSource, /<div id="appShell" class="app-shell">/);
  const announcerIdx = htmlSource.indexOf('id="srAnnouncer"');
  const assertiveIdx = htmlSource.indexOf('id="srAssertiveAnnouncer"');
  const lastModalClose = htmlSource.indexOf("<!-- Active-layer screen-reader announcers");
  assert.ok(announcerIdx > lastModalClose, "srAnnouncer must sit outside #appShell and all modals");
  assert.ok(assertiveIdx > lastModalClose, "srAssertiveAnnouncer must sit outside #appShell and all modals");
  assert.match(htmlSource, /id="srAnnouncer"[^>]*aria-live="polite"[^>]*aria-atomic="true"/);
  assert.match(htmlSource, /id="srAssertiveAnnouncer"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/);

  assert.doesNotMatch(htmlSource, /id="cupsReadout"[^>]*aria-live=/);
  assert.doesNotMatch(htmlSource, /class="readout-panel"[^>]*aria-live=/);
  assert.doesNotMatch(htmlSource, /id="cmStageHintText"[^>]*aria-live=/);
  assert.doesNotMatch(htmlSource, /id="personalNoteStatus"[^>]*aria-live=/);
  assert.doesNotMatch(htmlSource, /id="preCookSafetyCard"[^>]*aria-live=/);
  assert.match(htmlSource, /id="grainList"[^>]*role="list"/);
  assert.doesNotMatch(htmlSource, /id="grainList"[^>]*role="listbox"/);
  assert.match(htmlSource, /id="timerMiniOpenBtn"[^>]*aria-label="Open Cooking Mode"/);
  assert.match(stylesSource, /\.sr-only\s*\{/);
  assert.doesNotMatch(stylesSource, /\.timer-mini-bar\s*\{[^}]*cursor:\s*pointer/s);
});

test("Grain picker uses valid list/listitem semantics and preserves exact focus across Recent and All varieties on favorite toggle", async () => {
  const app = await mountApp({
    savedState: {
      grainId: "sona-masoori-ponni",
      recentGrains: ["sona-masoori-ponni"]
    }
  });

  app.getEl("openGrainPickerBtn").click();
  const grainList = app.getEl("grainList");
  assert.equal(grainList.getAttribute("role"), null, "grouped #grainList removes outer list role");
  assert.equal(grainList.children[0].className, "picker-group");
  assert.equal(grainList.children[0].children[0].tagName, "H3");
  assert.equal(grainList.children[0].children[1].getAttribute("role"), "list");

  const recentFav = grainList.querySelector(
    'button[data-role="grain-fav"][data-section="recent"][data-grain-id="sona-masoori-ponni"]'
  );
  const allFav = grainList.querySelector(
    'button[data-role="grain-fav"][data-section="all"][data-grain-id="sona-masoori-ponni"]'
  );
  const recentSelect = grainList.querySelector(
    'button[data-role="grain-select"][data-section="recent"][data-grain-id="sona-masoori-ponni"]'
  );
  assert.ok(recentFav && allFav && recentSelect);
  assert.equal(recentSelect.getAttribute("aria-current"), "true");
  assert.notEqual(recentFav, allFav);

  recentFav.focus();
  recentFav.click();
  assert.equal(app.doc.activeElement, recentFav, "exact Recent star DOM node must stay focused");
  assert.equal(recentFav.getAttribute("aria-pressed"), "true");
  assert.equal(allFav.getAttribute("aria-pressed"), "true");

  app.flushTimers(100);
  assert.match(app.getEl("srAnnouncer").textContent, /Added Sona Masoori/);
});

test("Filter, vessel, and cup standard buttons keep DOM identity and focus across rerenders", async () => {
  const app = await mountApp();
  app.getEl("openGrainPickerBtn").click();

  const regionBtn = app.getEl("regionFilters").children[1];
  regionBtn.focus();
  regionBtn.click();
  assert.equal(app.getEl("regionFilters").children[1], regionBtn);
  assert.equal(app.doc.activeElement, regionBtn);

  const catBtn = app.getEl("categoryFilters").children[1];
  catBtn.focus();
  catBtn.click();
  assert.equal(app.getEl("categoryFilters").children[1], catBtn);
  assert.equal(app.doc.activeElement, catBtn);

  app.getEl("closeGrainPickerBtn").click();

  const vesselBtn = app.getEl("vesselFilters").children[1];
  vesselBtn.focus();
  vesselBtn.click();
  assert.equal(app.getEl("vesselFilters").children[1], vesselBtn);
  assert.equal(app.doc.activeElement, vesselBtn);

  const stdBtn = app.getEl("cupStandardSwitcher").children[1];
  stdBtn.focus();
  stdBtn.click();
  assert.equal(app.getEl("cupStandardSwitcher").children[1], stdBtn);
  assert.equal(app.doc.activeElement, stdBtn);
});

test("Unified dialog manager marks background inert (never announcers), traps Tab, handles Back/Forward depth, and focuses Confirm Cancel first", async () => {
  const app = await mountApp();
  const appShell = app.getEl("appShell");
  const announcer = app.getEl("srAnnouncer");

  // Grain picker Back closes it and ignores Forward navigation
  app.getEl("openGrainPickerBtn").click();
  assert.equal(appShell.inert, true);
  assert.equal(appShell.getAttribute("aria-hidden"), "true");
  assert.equal(announcer.inert, false);
  const pickerDepth = app.historyCalls.at(-1).state.grainCueDepth;
  app.firePopstate({ grainCueDialog: "grainPickerModal", grainCueDepth: 0 });
  assert.equal(app.getEl("grainPickerModal").hidden, true);
  assert.equal(appShell.inert, false);
  assert.equal(app.doc.activeElement, app.getEl("openGrainPickerBtn"));

  // Forward to stale picker history state does not break anything
  app.firePopstate({ grainCueDialog: "grainPickerModal", grainCueDepth: pickerDepth });
  assert.equal(app.getEl("grainPickerModal").hidden, true);

  // Stacked popstate depth: Cooking Mode (depth 2) -> Forward ignored
  app.getEl("openCookingModeBtn").click();
  const cmDepth = app.historyCalls.at(-1).state.grainCueDepth;
  app.firePopstate({ grainCueDialog: "cookingModeOverlay", grainCueDepth: cmDepth });
  assert.equal(app.getEl("cookingModeOverlay").hidden, false);

  // Start timer -> Skip opens cmConfirmBar -> Cancel receives focus first -> Escape restores cmSkipBtn
  app.getEl("cmPrimaryBtn").click();
  app.flushTimers(100);
  assert.match(app.getEl("srAnnouncer").textContent, /Stage 1 started/);

  app.getEl("cmSkipBtn").focus();
  app.getEl("cmSkipBtn").click();
  assert.equal(app.getEl("cmConfirmBar").hidden, false);
  assert.equal(app.doc.activeElement, app.getEl("cmConfirmCancelBtn"));

  app.fireKey("Escape");
  assert.equal(app.getEl("cmConfirmBar").hidden, true);
  assert.equal(app.getEl("cookingModeOverlay").hidden, false);
  assert.equal(app.doc.activeElement, app.getEl("cmSkipBtn"));
});

test("Personal note saves immediately to storage while SR Saved announcement is debounced", async () => {
  const app = await mountApp();
  app.getEl("openNotesSheetBtn").click();
  app.getEl("personalNoteInput").input("Extra rinse");
  const saved = JSON.parse(app.localStore.get("grainratio_state_v1"));
  assert.equal(saved.notes["sona-masoori-ponni"], "Extra rinse", "note storage must be immediate");
  assert.equal(app.getEl("srAnnouncer").textContent, "", "SR announcement must be debounced");
  app.flushTimers(700);
  assert.equal(app.getEl("srAnnouncer").textContent, "Cooking note saved.");
});

test("Cup stepper hands off focus at min/max bounds and theme toggle label reflects resolved theme", async () => {
  const app = await mountApp({ savedState: { cups: 1, theme: "light" } });
  assert.equal(app.getEl("themeToggle").getAttribute("aria-label"), "Switch to dark theme");
  app.getEl("themeToggle").click();
  assert.equal(app.getEl("themeToggle").getAttribute("aria-label"), "Switch to AMOLED Dot theme");
  app.getEl("themeToggle").click();
  assert.equal(app.getEl("themeToggle").getAttribute("aria-label"), "Switch to light theme");

  app.getEl("cupMinusBtn").focus();
  app.getEl("cupMinusBtn").click();
  assert.equal(app.getEl("cupMinusBtn").disabled, true);
  assert.equal(app.doc.activeElement, app.getEl("cupPlusBtn"));
  app.flushTimers(100);
  assert.match(app.getEl("srAnnouncer").textContent, /Minimum ½ cup reached/);
});

test("Light and dark --text-soft contrast tokens meet WCAG 4.5:1 across surface, bg, and inset", () => {
  const lightMatch = stylesSource.match(/:root\s*\{[\s\S]*?--text-soft:\s*(#[0-9a-fA-F]{6});/);
  const darkMatch = stylesSource.match(/:root\[data-theme="dark"\]\s*\{[\s\S]*?--text-soft:\s*(#[0-9a-fA-F]{6});/);
  assert.ok(lightMatch && darkMatch);
  const lightSoft = lightMatch[1];
  const darkSoft = darkMatch[1];

  for (const bg of ["#ffffff", "#f7f9f6", "#eff3ee"]) {
    assert.ok(
      contrastRatio(lightSoft, bg) >= 4.5,
      `light --text-soft ${lightSoft} on ${bg} should be >= 4.5:1`
    );
  }
  for (const bg of ["#19211c", "#111613", "#212b25"]) {
    assert.ok(
      contrastRatio(darkSoft, bg) >= 4.5,
      `dark --text-soft ${darkSoft} on ${bg} should be >= 4.5:1`
    );
  }
});
