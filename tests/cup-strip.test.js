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
    this._captureListeners = new Map();
    this._bubbleListeners = new Map();
    this.scrollLeft = 0;
    this.scrollWidth = 0;
    this.clientWidth = 0;
    this.offsetLeft = 0;
    this.offsetWidth = 0;
    this.scrollIntoViewCalls = [];
    this.scrollToCalls = [];
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(val) {
    this._innerHTML = String(val);
    if (val === "") {
      this.children = [];
    }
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

  querySelectorAll(selector) {
    if (selector === ".cup-dial-pill") {
      return this.children.filter((c) => c.className === "cup-dial-pill");
    }
    return [];
  }

  addEventListener(type, listener, options) {
    const capture = options === true || Boolean(options && options.capture);
    const map = capture ? this._captureListeners : this._bubbleListeners;
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(listener);
  }

  dispatchEvent(event) {
    const evt = {
      bubbles: true,
      cancelable: true,
      defaultPrevented: false,
      propagationStopped: false,
      target: this,
      currentTarget: null,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.propagationStopped = true;
      },
      ...event
    };

    const ancestors = [];
    let node = this;
    while (node) {
      ancestors.push(node);
      node = node.parentElement;
    }

    // Capture phase (root -> target)
    for (let i = ancestors.length - 1; i >= 0; i -= 1) {
      const current = ancestors[i];
      evt.currentTarget = current;
      const list = current._captureListeners.get(evt.type) || [];
      for (const fn of list) {
        fn(evt);
        if (evt.propagationStopped) return !evt.defaultPrevented;
      }
    }

    // Target & bubble phase (target -> root)
    for (let i = 0; i < ancestors.length; i += 1) {
      const current = ancestors[i];
      evt.currentTarget = current;
      const list = current._bubbleListeners.get(evt.type) || [];
      for (const fn of list) {
        fn(evt);
        if (evt.propagationStopped) return !evt.defaultPrevented;
      }
      if (!evt.bubbles) break;
    }
    return !evt.defaultPrevented;
  }

  click() {
    this.dispatchEvent({ type: "click", bubbles: true });
  }

  focus() {}

  scrollIntoView(opts) {
    this.scrollIntoViewCalls.push(opts);
  }

  scrollTo(opts) {
    this.scrollToCalls.push(opts);
    if (opts && typeof opts.left === "number") {
      this.scrollLeft = opts.left;
    }
  }
}

async function mountApp({ savedCups = 1, cupDialWidth = 220 } = {}) {
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) {
      elements.set(id, new FakeElement("div", id));
    }
    return elements.get(id);
  };

  // Pre-seed key DOM hierarchy matching index.html
  const cupDialWrap = getEl("cupDialWrap");
  const cupDial = getEl("cupDial");
  cupDialWrap.appendChild(cupDial);
  cupDial.clientWidth = cupDialWidth;
  cupDial.scrollWidth = 16 * 44 + 15 * 4 + 8; // 16 pills (44px) + 15 gaps (4px) + 2*4px padding = 772

  const origAppendChild = cupDial.appendChild.bind(cupDial);
  cupDial.appendChild = (child) => {
    const idx = cupDial.children.length;
    child.offsetLeft = 4 + idx * (44 + 4);
    child.offsetWidth = 44;
    return origAppendChild(child);
  };

  const localStore = new Map();
  const prefStore = new Map();
  const prefSets = [];
  const localSets = [];
  if (savedCups !== null) {
    localStore.set("grainratio_state_v1", JSON.stringify({ cups: savedCups }));
    prefStore.set("grainratio_cups_v1", String(savedCups));
  }

  let nextTimerId = 1;
  const timers = new Map();
  const fakeSetTimeout = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { fn, ms });
    return id;
  };
  const fakeClearTimeout = (id) => {
    timers.delete(id);
  };
  const flushTimers = () => {
    const pending = [...timers.entries()];
    timers.clear();
    for (const [, entry] of pending) {
      entry.fn();
    }
  };

  const doc = {
    readyState: "complete",
    hidden: false,
    documentElement: new FakeElement("html"),
    body: new FakeElement("body"),
    activeElement: null,
    getElementById(id) {
      return getEl(id);
    },
    querySelectorAll() {
      return [];
    },
    createElement(tag) {
      return new FakeElement(tag);
    },
    createElementNS(_ns, tag) {
      return new FakeElement(tag);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text) };
    },
    addEventListener() {}
  };

  const win = {
    document: doc,
    location: { protocol: "https:" },
    GrainRatioMeasurements: measurementsApi,
    matchMedia() {
      return { matches: false };
    },
    getComputedStyle() {
      return {
        getPropertyValue(name) {
          if (name === "--dial-fade-w") return "24px";
          if (name === "--dial-pad-x") return "4px";
          return "";
        }
      };
    },
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    setInterval() {
      return 1;
    },
    clearInterval() {},
    requestAnimationFrame(fn) {
      fn();
      return 1;
    },
    Capacitor: {
      isNativePlatform() {
        return true;
      },
      Plugins: {
        Preferences: {
          async get({ key }) {
            return { value: prefStore.has(key) ? prefStore.get(key) : null };
          },
          async set({ key, value }) {
            prefStore.set(key, value);
            prefSets.push({ key, value });
          }
        }
      }
    }
  };

  const sandbox = {
    window: win,
    document: doc,
    navigator: {},
    localStorage: {
      getItem(k) {
        return localStore.has(k) ? localStore.get(k) : null;
      },
      setItem(k, v) {
        localStore.set(k, v);
        localSets.push({ key: k, value: v });
      }
    },
    console: {
      log() {},
      warn() {},
      error() {}
    },
    fetch: async () => ({
      ok: true,
      json: async () => grainsData
    }),
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    Date,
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
  // Wait for async init() promises (Preferences + fetch + renderAll)
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }

  return {
    getEl,
    cupDial,
    cupDialWrap,
    prefStore,
    prefSets,
    localStore,
    localSets,
    flushTimers,
    getPill(value) {
      return cupDial.children.find((p) => Math.abs(Number(p.dataset.cups) - value) < 1e-6);
    },
    getSelectedCup() {
      const selected = cupDial.children.filter((p) => p.getAttribute("aria-selected") === "true");
      assert.equal(selected.length, 1, "expected exactly one active cup pill");
      return Number(selected[0].dataset.cups);
    }
  };
}

test("initial load jumps immediately to saved cup without animation and populates header readout", async () => {
  const app = await mountApp({ savedCups: 6, cupDialWidth: 220 });
  assert.equal(app.getSelectedCup(), 6);
  assert.equal(app.getEl("cupsReadout").textContent, "6 cups");
  assert.equal(app.getEl("grainCupsValue").textContent, "6");
  assert.equal(app.getEl("grainUnitLabel").textContent, "cups");
  assert.equal(app.cupDial.scrollToCalls.length, 0);
  for (const pill of app.cupDial.children) {
    assert.equal(pill.scrollIntoViewCalls.length, 0);
  }
  assert.ok(app.cupDial.scrollLeft > 0, "expected strip to jump right so pill 6 is visible");
  assert.equal(app.cupDialWrap.dataset.fadeLeft, "true");
  assert.equal(app.cupDialWrap.dataset.fadeRight, "true");

  const halfApp = await mountApp({ savedCups: 0.5, cupDialWidth: 220 });
  assert.equal(halfApp.getSelectedCup(), 0.5);
  assert.equal(halfApp.getEl("cupsReadout").textContent, "½ cup");
  assert.equal(halfApp.cupDial.scrollLeft, 0);
  assert.equal(halfApp.cupDialWrap.dataset.fadeLeft, "false");
  assert.equal(halfApp.cupDialWrap.dataset.fadeRight, "true");
});

test("scrolling the strip only browses and never changes selection, readout, math, or storage", async () => {
  const app = await mountApp({ savedCups: 1, cupDialWidth: 220 });
  const initialWater = app.getEl("waterCupsValue").textContent;
  const initialGrams = app.getEl("grainGramsValue").textContent;
  const initialJarFillY = app.getEl("waterJarFill").getAttribute("y");
  const initialBowlTransform = app.getEl("grainMoundLevel").style.transform;
  const initialPrefCount = app.prefSets.length;
  const initialLocalCount = app.localSets.length;

  // Swipe across to middle and then all the way to the right extreme
  app.cupDial.scrollLeft = 320;
  app.cupDial.dispatchEvent({ type: "scroll" });
  app.cupDial.dispatchEvent({ type: "scrollend" });
  app.flushTimers();

  assert.equal(app.getSelectedCup(), 1);
  assert.equal(app.getEl("cupsReadout").textContent, "1 cup");
  assert.equal(app.getEl("waterCupsValue").textContent, initialWater);
  assert.equal(app.getEl("grainGramsValue").textContent, initialGrams);
  assert.equal(app.getEl("waterJarFill").getAttribute("y"), initialJarFillY);
  assert.equal(app.getEl("grainMoundLevel").style.transform, initialBowlTransform);
  assert.equal(app.prefSets.length, initialPrefCount);
  assert.equal(app.localSets.length, initialLocalCount);
  assert.equal(app.cupDialWrap.dataset.fadeLeft, "true");
  assert.equal(app.cupDialWrap.dataset.fadeRight, "true");

  // Reach right extreme -> right fade turns off
  app.cupDial.scrollLeft = app.cupDial.scrollWidth - app.cupDial.clientWidth;
  app.cupDial.dispatchEvent({ type: "scroll" });
  app.flushTimers();
  assert.equal(app.cupDialWrap.dataset.fadeLeft, "true");
  assert.equal(app.cupDialWrap.dataset.fadeRight, "false");
  assert.equal(app.getSelectedCup(), 1);
});

test("tapping a pill updates selection, readout, and storage immediately while horizontal drags do not", async () => {
  const app = await mountApp({ savedCups: 1, cupDialWidth: 220 });
  const initialPrefCount = app.prefSets.length;
  const pill25 = app.getPill(2.5);
  const pill5 = app.getPill(5);

  // Horizontal drag ending over pill 5 must not trigger selection
  pill5.dispatchEvent({ type: "pointerdown", pointerId: 7, clientX: 100, clientY: 20 });
  app.cupDial.scrollLeft = 180;
  pill5.dispatchEvent({ type: "pointermove", pointerId: 7, clientX: 40, clientY: 21 });
  pill5.dispatchEvent({ type: "pointerup", pointerId: 7, clientX: 40, clientY: 21 });
  pill5.click();

  assert.equal(app.getSelectedCup(), 1);
  assert.equal(app.getEl("cupsReadout").textContent, "1 cup");
  assert.equal(app.prefSets.length, initialPrefCount);

  // Quick tap immediately after a canceled drag must select right away
  pill25.dispatchEvent({ type: "pointerdown", pointerId: 8, clientX: 120, clientY: 20 });
  pill25.dispatchEvent({ type: "pointerup", pointerId: 8, clientX: 121, clientY: 20 });
  pill25.click();

  assert.equal(app.getSelectedCup(), 2.5);
  assert.equal(app.getEl("cupsReadout").textContent, "2½ cups");
  assert.deepEqual({ ...app.prefSets.at(-1) }, { key: "grainratio_cups_v1", value: "2.5" });
  assert.equal(JSON.parse(app.localStore.get("grainratio_state_v1")).cups, 2.5);
});

test("minus and plus buttons step by 0.5 and smoothly scroll only with inline nearest", async () => {
  const app = await mountApp({ savedCups: 1, cupDialWidth: 220 });

  app.getEl("cupMinusBtn").click();
  assert.equal(app.getSelectedCup(), 0.5);
  assert.equal(app.getEl("cupsReadout").textContent, "½ cup");
  assert.equal(app.getEl("cupMinusBtn").disabled, true);
  assert.deepEqual({ ...app.getPill(0.5).scrollIntoViewCalls.at(-1) }, {
    behavior: "smooth",
    block: "nearest",
    inline: "nearest"
  });

  app.getEl("cupPlusBtn").click();
  assert.equal(app.getSelectedCup(), 1);
  assert.equal(app.getEl("cupsReadout").textContent, "1 cup");
  assert.equal(app.getEl("cupMinusBtn").disabled, false);
  assert.deepEqual({ ...app.getPill(1).scrollIntoViewCalls.at(-1) }, {
    behavior: "smooth",
    block: "nearest",
    inline: "nearest"
  });
});

test("CSS and HTML use free horizontal scrolling, dynamic fades, scroll-margin-inline, and header readout", () => {
  assert.match(stylesSource, /\.cup-dial\s*\{[^}]*scroll-snap-type:\s*none;/s);
  assert.match(stylesSource, /\.cup-dial\s*\{[^}]*overscroll-behavior-x:\s*contain;/s);
  assert.doesNotMatch(stylesSource, /scroll-snap-type:\s*x\s+mandatory/);
  assert.doesNotMatch(stylesSource, /\.cup-dial::before\s*,/);
  assert.match(stylesSource, /\.cup-dial-pill\s*\{[^}]*scroll-margin-inline:/s);
  assert.match(stylesSource, /\.cups-header-readout\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/s);
  assert.match(stylesSource, /\.cup-dial-wrap\[data-fade-left="true"\]::before/);
  assert.match(stylesSource, /\.cup-dial-wrap\[data-fade-right="true"\]::after/);
  assert.match(htmlSource, /id="cupsReadout"/);
  assert.match(htmlSource, /id="cupDialWrap"/);
});
