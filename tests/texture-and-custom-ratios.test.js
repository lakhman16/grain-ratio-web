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
const grainsData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/grains.json"), "utf8"));
const battersData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/batters.json"), "utf8"));
const enDict = JSON.parse(fs.readFileSync(path.join(rootDir, "data/i18n/en.json"), "utf8"));
const m = require("../measurements.js");

class FakeClassList {
  constructor() { this._set = new Set(); }
  add(c) { this._set.add(c); }
  remove(c) { this._set.delete(c); }
  contains(c) { return this._set.has(c); }
  toggle(c, force) {
    const on = force !== undefined ? Boolean(force) : !this._set.has(c);
    if (on) this._set.add(c); else this._set.delete(c);
    return on;
  }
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
    this.hidden = [
      "cookingModeOverlay",
      "infoModal",
      "grainPickerModal",
      "batterPickerModal",
      "notesSheetModal",
      "setupsModal",
      "langModal",
      "whistlePrivacyModal",
      "customGrainModal",
      "customGrainError",
      "customGrainDeleteConfirm",
      "deleteCustomGrainBtn",
      "editCustomGrainBtn",
      "loadError",
      "emptyState",
      "preCookSafetyCard",
      "safetyNoteLine",
      "tweakedPillBtn",
      "tweakResetBtn",
      "setupSessionStatus",
      "timerMiniBar",
      "batterSelectorCard",
      "batterResultsPanel",
      "batterNotesGuide",
      "setupsSaveForm",
      "setupsFinishConfirmBox",
      "setupsTimerNotice",
      "setupsStorageNotice",
    ].includes(id);
    this.disabled = false;
    this._textContent = "";
    this._innerHTML = "";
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
  get innerHTML() { return this._innerHTML; }
  set innerHTML(v) {
    this._innerHTML = String(v);
    if (v === "") { this.children = []; this._textContent = ""; }
  }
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
  submit() {
    this.dispatchEvent({ type: "submit", target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} });
  }
  focus() {}
  closest(sel) {
    if (sel === "[data-texture]" && this.dataset.texture) return this;
    return null;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const ch of node.children || []) {
        if (sel === "[data-texture]" && ch.dataset && ch.dataset.texture) out.push(ch);
        else if (sel === "[data-role=\"grain-edit\"]" && ch.dataset && ch.dataset.role === "grain-edit") out.push(ch);
        else if (sel === "[data-role=\"grain-select\"]" && ch.dataset && ch.dataset.role === "grain-select") out.push(ch);
        else if (sel.includes("data-setup-action=\"restore\"")) {
          const idMatch = sel.match(/data-setup-id="([^"]+)"/);
          if (ch.dataset && ch.dataset.setupAction === "restore" && (!idMatch || ch.dataset.setupId === idMatch[1])) {
            out.push(ch);
          }
        }
        walk(ch);
      }
    };
    walk(this);
    return out;
  }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
}

async function mountApp({ initialState = null, initialCustomGrains = null, initialSetups = null, capacitorPrefs = null } = {}) {
  const byId = new Map();
  const storage = new Map();
  if (initialState) storage.set("grainratio_state_v1", JSON.stringify(initialState));
  if (initialCustomGrains) storage.set("graincue_custom_grains_v1", JSON.stringify(initialCustomGrains));
  if (initialSetups) storage.set("graincue_saved_setups_v1", JSON.stringify(initialSetups));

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

  for (const match of htmlSource.matchAll(/id="([^"]+)"/g)) {
    doc.getElementById(match[1]);
  }

  // Build texture toggle buttons inside cookTextureToggle matching index.html
  const texToggle = doc.getElementById("cookTextureToggle");
  const texButtons = {};
  for (const tex of ["firm", "standard", "soft"]) {
    const btn = new FakeElement("button", `tex_${tex}`);
    btn.dataset.texture = tex;
    btn.setAttribute("aria-pressed", String(tex === "standard"));
    texToggle.appendChild(btn);
    texButtons[tex] = btn;
  }

  // Register info trigger buttons
  const infoButtons = ["cup-size", "ratio", "soak"].map((topic) => {
    const b = new FakeElement("button", `infoBtn_${topic}`);
    b.dataset.infoTopic = topic;
    return b;
  });
  doc.querySelectorAll = (sel) => (sel.includes("[data-info-topic]") ? infoButtons : []);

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
      language: "en-US",
      languages: ["en-US"],
      vibrate: () => true,
      clipboard: { writeText: async (text) => { copiedText = String(text); } },
    },
    localStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    fetch: async (url) => {
      if (String(url).includes("data/i18n/en.json")) {
        return { ok: true, json: async () => JSON.parse(JSON.stringify(enDict)) };
      }
      if (String(url).includes("grains.json")) {
        return { ok: true, json: async () => JSON.parse(JSON.stringify(grainsData)) };
      }
      if (String(url).includes("batters.json")) {
        return { ok: true, json: async () => JSON.parse(JSON.stringify(battersData)) };
      }
      return { ok: false, json: async () => ({}) };
    },
    GrainRatioMeasurements: m,
  };
  if (capacitorPrefs) {
    win.Capacitor = {
      isNativePlatform: () => true,
      Plugins: { Preferences: capacitorPrefs },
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
  const flush = async () => {
    for (let i = 0; i < 16; i += 1) await new Promise((r) => setImmediate(r));
  };
  await flush();

  return {
    doc,
    storage,
    texButtons,
    infoButtons,
    flush,
    getCopiedText: () => copiedText,
    getEl: (id) => doc.getElementById(id),
    getState: () => JSON.parse(storage.get("grainratio_state_v1") || "{}"),
    getCustomGrains: () => JSON.parse(storage.get("graincue_custom_grains_v1") || '{"grains":[]}').grains,
    getSavedSetups: () => JSON.parse(storage.get("graincue_saved_setups_v1") || '{"setups":[]}').setups,
  };
}

test("Texture math applies category-aware offsets with 1:1.0 water floor across all 5 categories", () => {
  // Rice: Firm = -0.25 water, -1 whistle (min 1) / -10% min; Soft = +0.5 water, +1 whistle / +15% min
  const riceStd = m.computeTextureAdjustedProfile({ category: "rice", baseWaterRatio: 2, baseCookMinutes: 7, baseWhistles: 3, texture: "standard" });
  assert.equal(riceStd.waterRatio, 2);
  assert.equal(riceStd.whistleTarget, 3);
  assert.equal(riceStd.cookMinutes, 7);

  const riceFirm = m.computeTextureAdjustedProfile({ category: "rice", baseWaterRatio: 2, baseCookMinutes: 10, baseWhistles: 3, texture: "firm" });
  assert.equal(riceFirm.waterRatio, 1.75);
  assert.equal(riceFirm.whistleTarget, 2);
  assert.equal(riceFirm.cookMinutes, 9);

  const riceSoft = m.computeTextureAdjustedProfile({ category: "rice", baseWaterRatio: 2, baseCookMinutes: 20, baseWhistles: 3, texture: "soft" });
  assert.equal(riceSoft.waterRatio, 2.5);
  assert.equal(riceSoft.whistleTarget, 4);
  assert.equal(riceSoft.cookMinutes, 23);

  // Water floor at 1 : 1.0 and whistle floor at 1
  const riceFloor = m.computeTextureAdjustedProfile({ category: "rice", baseWaterRatio: 1.1, baseCookMinutes: 1, baseWhistles: 1, texture: "firm" });
  assert.equal(riceFloor.waterRatio, 1.0);
  assert.equal(riceFloor.whistleTarget, 1);
  assert.equal(riceFloor.cookMinutes, 1);

  // Split Dal matches Rice offsets
  const dalFirm = m.computeTextureAdjustedProfile({ category: "split_dal", baseWaterRatio: 3, baseCookMinutes: 10, baseWhistles: 4, texture: "firm" });
  assert.equal(dalFirm.waterRatio, 2.75);
  assert.equal(dalFirm.whistleTarget, 3);
  assert.equal(dalFirm.cookMinutes, 9);

  const dalSoft = m.computeTextureAdjustedProfile({ category: "split_dal", baseWaterRatio: 3, baseCookMinutes: 20, baseWhistles: 4, texture: "soft" });
  assert.equal(dalSoft.waterRatio, 3.5);
  assert.equal(dalSoft.whistleTarget, 5);
  assert.equal(dalSoft.cookMinutes, 23);

  // Millet & Global Grain: Firm = -0.15 water, -10% cook; Soft = +0.25 water, +15% cook
  const milletFirm = m.computeTextureAdjustedProfile({ category: "millet", baseWaterRatio: 1.75, baseCookMinutes: 20, baseWhistles: null, texture: "firm" });
  assert.equal(milletFirm.waterRatio, 1.6);
  assert.equal(milletFirm.cookMinutes, 18);

  const grainSoft = m.computeTextureAdjustedProfile({ category: "grain", baseWaterRatio: 1.5, baseCookMinutes: 20, baseWhistles: null, texture: "soft" });
  assert.equal(grainSoft.waterRatio, 1.75);
  assert.equal(grainSoft.cookMinutes, 23);

  // Whole Legumes: Firm = 0 water, -1 whistle / -10% cook; Soft = +0.25 water, +2 whistles / +20% cook
  const legumeFirm = m.computeTextureAdjustedProfile({ category: "whole_legumes", baseWaterRatio: 3.5, baseCookMinutes: 20, baseWhistles: 5, texture: "firm" });
  assert.equal(legumeFirm.waterRatio, 3.5);
  assert.equal(legumeFirm.whistleTarget, 4);
  assert.equal(legumeFirm.cookMinutes, 18);

  const legumeSoft = m.computeTextureAdjustedProfile({ category: "whole_legumes", baseWaterRatio: 3.5, baseCookMinutes: 20, baseWhistles: 5, texture: "soft" });
  assert.equal(legumeSoft.waterRatio, 3.75);
  assert.equal(legumeSoft.whistleTarget, 7);
  assert.equal(legumeSoft.cookMinutes, 24);
});

test("Texture toggle HTML/CSS reuses Batter Room Temp segmented control styling", () => {
  assert.match(htmlSource, /id="cookTextureWrap" class="batter-option-group cook-texture-group"/);
  assert.match(htmlSource, /id="cookTextureToggle" class="segmented-control batter-segmented"/);
  assert.match(htmlSource, /data-texture="firm"/);
  assert.match(htmlSource, /data-texture="standard" aria-pressed="true"/);
  assert.match(htmlSource, /data-texture="soft"/);
  assert.match(stylesSource, /\.cook-texture-group/);
  assert.match(htmlSource, /id="openAddCustomGrainBtn"/);
  assert.doesNotMatch(htmlSource, /id="duplicateCustomizeGrainBtn"/);
  assert.doesNotMatch(htmlSource, /id="editCustomGrainBtn"/);
  assert.match(htmlSource, /id="customGrainModal"/);
  assert.match(stylesSource, /\.custom-grain-modal\s*\{\s*z-index:\s*130;/);
  assert.match(stylesSource, /\.custom-grain-form\s*\{[\s\S]*?padding:\s*4px 20px/);
  assert.match(stylesSource, /\.notes-sheet\s*\{[\s\S]*?max-height:\s*90dvh;/);
  assert.match(stylesSource, /\.setups-sheet\s*\{[\s\S]*?max-height:\s*90dvh;/);
  assert.match(stylesSource, /\.custom-grain-sheet\s*\{[\s\S]*?max-height:\s*90dvh;/);
  assert.match(stylesSource, /var\(--keyboard-height,\s*0px\)/);
  assert.match(appSource, /visualViewport/);
  assert.match(appSource, /scrollIntoView\(\{\s*behavior:\s*"smooth",\s*block:\s*"center"\s*\}\)/);
  assert.match(htmlSource, /<div id="cookNotesGuide">\s*<div class="info-card">/);
  assert.match(stylesSource, /\.info-card\s*\{[\s\S]*?gap:\s*8px;/);
  assert.match(stylesSource, /\.info-card\s+\.note-line\s*\{[\s\S]*?line-height:\s*1\.45;/);
  assert.match(stylesSource, /\.note-safety\s*\{[\s\S]*?margin:\s*12px 0;/);
});

test("Texture toggle updates scaler, (i) ratio modal, Copy output, timer, and persists in Saved Setups", async () => {
  const app = await mountApp({
    initialState: { grainId: "sona-masoori-ponni", vessel: "pressure_cooker", cups: 1, cupStandardId: "standard_240", texture: "standard" },
  });

  // Standard baseline: Sona Masoori PC -> 1:2, 2–3 whistles (target 3)
  assert.equal(app.getEl("waterCupsValue").textContent, "2");
  assert.equal(app.getEl("cookEstimateValue").textContent, "3 whistles");
  assert.equal(app.texButtons.standard.getAttribute("aria-pressed"), "true");

  // Switch to Soft: +0.5 water (1:2.5), +1 whistle (4 whistles)
  app.texButtons.soft.click();
  await app.flush();
  assert.equal(app.getState().texture, "soft");
  assert.equal(app.texButtons.soft.getAttribute("aria-pressed"), "true");
  assert.equal(app.getEl("waterCupsValue").textContent, "2½");
  assert.equal(app.getEl("cookEstimateValue").textContent, "4 whistles");

  // Copy output reflects adjusted ratio, whistle target, and Texture line
  app.getEl("copyRatioBtn").click();
  await app.flush();
  const copied = app.getCopiedText();
  assert.match(copied, /Ratio 1 : 2\.5/);
  assert.match(copied, /4 whistles/);
  assert.match(copied, /Texture: Soft/);

  // Info (i) modal reflects adjusted ratio and texture badge
  app.infoButtons.find((b) => b.dataset.infoTopic === "ratio").click();
  await app.flush();
  assert.equal(app.getEl("infoModal").hidden, false);
  assert.match(app.getEl("infoModalBody").textContent, /1 : 2\.5/);
  assert.match(app.getEl("infoModalBody").textContent, /Adjusted for Soft texture/);
  assert.match(app.getEl("infoModalBody").textContent, /kcal/);
  assert.doesNotMatch(app.getEl("infoModalBody").textContent, /Custom variety — nutrition not estimated/);
  app.getEl("closeInfoModalBtn").click();

  // Save setup preserves texture: "soft"
  app.getEl("openSetupsBtn").click();
  app.getEl("setupsShowSaveBtn").click();
  app.getEl("setupNameInput").value = "Soft Ponni";
  app.getEl("setupsSaveForm").submit();
  await app.flush();
  const saved = app.getSavedSetups();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].texture, "soft");
  assert.match(app.getEl("setupsList").textContent, /Soft/);

  // Switch to Firm, verify water = 1.75 & whistles = 2
  app.getEl("closeSetupsModalBtn").click();
  app.texButtons.firm.click();
  await app.flush();
  assert.equal(app.getState().texture, "firm");
  assert.equal(app.getEl("waterCupsValue").textContent, "1¾");
  assert.equal(app.getEl("cookEstimateValue").textContent, "2 whistles");

  // Restore saved "Soft Ponni" setup -> restores texture: "soft"
  app.getEl("openSetupsBtn").click();
  const restoreBtn = app.getEl("setupsList").querySelector(`button[data-setup-action="restore"][data-setup-id="${saved[0].id}"]`);
  assert.ok(restoreBtn, "Expected restore button for saved setup");
  restoreBtn.click();
  await app.flush();
  assert.equal(app.getState().texture, "soft");
  assert.equal(app.getEl("cookEstimateValue").textContent, "4 whistles");
});

test("Custom grain CRUD: Add Custom, Custom filter pill, Duplicate & Customize, Edit, Delete, and persistence", async () => {
  const prefStore = new Map();
  const fakePrefs = {
    async get({ key }) { return { value: prefStore.get(key) ?? null }; },
    async set({ key, value }) { prefStore.set(key, String(value)); },
  };
  const app = await mountApp({ capacitorPrefs: fakePrefs });

  // Initially 0 custom grains -> no Custom filter pill
  assert.equal(
    app.getEl("categoryFilters").children.some((b) => b.dataset.categoryId === "custom"),
    false,
    "Custom filter pill should be hidden when no custom grains exist"
  );

  // Create custom grain via + Add Custom
  app.getEl("openGrainPickerBtn").click();
  app.getEl("openAddCustomGrainBtn").click();
  assert.equal(app.getEl("customGrainModal").hidden, false);
  assert.equal(app.getEl("deleteCustomGrainBtn").hidden, true);

  app.getEl("customGrainNameInput").value = "My Wild Rice";
  app.getEl("customGrainCategorySelect").value = "grain";
  app.getEl("customWaterRatioInput").value = "2.5";
  app.getEl("customGrainSoakInput").value = "1";
  app.getEl("customGrainSoakUnitSelect").value = "hr";
  app.getEl("customGrainTimingInput").value = "4";
  app.getEl("customGrainReleaseInput").value = "12";
  app.getEl("customGrainForm").submit();
  await app.flush();

  assert.equal(app.getEl("customGrainModal").hidden, true);
  assert.equal(app.getCustomGrains().length, 1);
  const created = app.getCustomGrains()[0];
  assert.equal(created.name, "My Wild Rice");
  assert.equal(created.category, "grain");
  assert.equal(created.soakMinutes, 60);
  assert.equal(created.vessels.pressure_cooker.waterRatio, 2.5);
  assert.equal(created.vessels.pressure_cooker.naturalReleaseMinutes, 12);
  assert.ok(prefStore.has("graincue_custom_grains_v1"), "Custom grains must persist to Capacitor Preferences");

  // Selected grain is now the custom grain, and Custom filter pill appears
  assert.equal(app.getEl("selectedGrainName").textContent, "My Wild Rice");
  assert.equal(app.getEl("soakTimeValue").textContent, "1 hr");
  assert.equal(app.getEl("releaseTimeValue").textContent, "12 min");
  assert.equal(app.getEl("textureNoteLine").hidden, true, "Empty Texture row must be hidden on custom grains");
  assert.equal(
    app.getEl("categoryFilters").children.some((b) => b.dataset.categoryId === "custom"),
    true,
    "Custom filter pill should appear once at least one custom grain exists"
  );

  // Texture toggle works on custom grain (grain category soft = +0.25 -> 2.75)
  app.texButtons.soft.click();
  await app.flush();
  app.getEl("copyRatioBtn").click();
  await app.flush();
  assert.match(app.getCopiedText(), /GrainCue — My Wild Rice/);
  assert.match(app.getCopiedText(), /Ratio 1 : 2\.75/);

  // Honest nutrition display for custom grains: keep Dry weight & Servings, show "—" for Calories/Protein + muted note
  app.infoButtons.find((b) => b.dataset.infoTopic === "ratio").click();
  await app.flush();
  const findById = (node, targetId) => {
    if (!node) return null;
    if (node.id === targetId) return node;
    for (const ch of node.children || []) {
      const hit = findById(ch, targetId);
      if (hit) return hit;
    }
    return null;
  };
  const infoBody = app.getEl("infoModalBody");
  assert.equal(findById(infoBody, "batchCaloriesValue").textContent, "—");
  assert.equal(findById(infoBody, "batchProteinValue").textContent, "—");
  assert.match(findById(infoBody, "batchDryWeightValue").textContent, /\d+\s*g/);
  assert.match(findById(infoBody, "batchServingsValue").textContent, /\d/);
  assert.equal(
    findById(infoBody, "customNutritionNote").textContent,
    "Custom variety — nutrition not estimated."
  );
  assert.doesNotMatch(infoBody.textContent, /kcal/);
  app.getEl("closeInfoModalBtn").click();

  // Edit custom grain solely via Choose Variety picker edit button (and verify notes drawer closes if open)
  app.getEl("openNotesSheetBtn").click();
  assert.equal(app.getEl("notesSheetModal").hidden, false);
  app.getEl("openGrainPickerBtn").click();
  const editBtn = app.getEl("grainList").querySelector('[data-role="grain-edit"]');
  assert.ok(editBtn, "Expected edit icon button on custom grain row in Choose Variety picker");
  editBtn.click();
  assert.equal(app.getEl("notesSheetModal").hidden, true, "notesSheetModal must close before opening customGrainModal");
  assert.equal(app.getEl("customGrainModal").hidden, false);
  assert.equal(app.getEl("deleteCustomGrainBtn").hidden, false);
  app.getEl("customGrainNameInput").value = "My Wild Rice v2";
  app.getEl("customWaterRatioInput").value = "3";
  app.getEl("customGrainForm").submit();
  await app.flush();
  assert.equal(app.getCustomGrains()[0].name, "My Wild Rice v2");
  assert.equal(app.getEl("selectedGrainName").textContent, "My Wild Rice v2");

  // Delete custom grain with confirmation step from Choose Variety picker edit button
  app.getEl("openGrainPickerBtn").click();
  const editBtn2 = app.getEl("grainList").querySelector('[data-role="grain-edit"]');
  assert.ok(editBtn2, "Expected edit icon button for deletion");
  editBtn2.click();
  app.getEl("deleteCustomGrainBtn").click();
  assert.equal(app.getEl("customGrainDeleteConfirm").hidden, false);
  app.getEl("customGrainDeleteConfirmBtn").click();
  await app.flush();
  assert.equal(app.getCustomGrains().length, 0);
  assert.equal(
    app.getEl("categoryFilters").children.some((b) => b.dataset.categoryId === "custom"),
    false,
    "Custom filter pill should hide after deleting the last custom grain"
  );
});

test("Singular/plural whistle formatting renders '1 whistle' in Cook summary and Adjust water & cook", async () => {
  // Seeraga Samba PC has 2 whistles; Firm (-1) => 1 whistle
  const app = await mountApp({
    initialState: { grainId: "seeraga-samba", vessel: "pressure_cooker", cups: 1, cupStandardId: "standard_240", texture: "standard" },
  });
  assert.equal(app.getEl("cookEstimateValue").textContent, "2 whistles");
  assert.equal(app.getEl("tweakCookSummary").textContent, "2 whistles");

  app.texButtons.firm.click();
  await app.flush();
  assert.equal(app.getEl("cookEstimateValue").textContent, "1 whistle");
  assert.equal(app.getEl("tweakCookSummary").textContent, "1 whistle");

  // Back to Standard (2 whistles), tweak -1 whistle => -1 whistle & "2 → 1 whistle"
  app.texButtons.standard.click();
  await app.flush();
  app.getEl("tweakCookMinusBtn").click();
  await app.flush();
  assert.equal(app.getEl("cookEstimateValue").textContent, "1 whistle");
  assert.equal(app.getEl("tweakCookValue").textContent, "-1 whistle");
  assert.equal(app.getEl("tweakCookSummary").textContent, "2 → 1 whistle");
});

test("Custom Rajma varieties match English, whitespace-varied, and all 7 localized names while ignoring non-matches", async () => {
  const i18nFiles = ["en", "hi", "ja", "kn", "ml", "ta", "te"];
  const localizedNames = [];
  for (const code of i18nFiles) {
    const dict = JSON.parse(fs.readFileSync(path.join(rootDir, "data/i18n", `${code}.json`), "utf8"));
    const fullName = dict["grain.rajma-kidney-beans.name"];
    assert.ok(fullName, `Missing grain.rajma-kidney-beans.name in ${code}.json`);
    localizedNames.push(fullName);
    for (const part of fullName.split(/[()（）]/).map((s) => s.trim()).filter(Boolean)) {
      localizedNames.push(part);
    }
  }

  const matchingNames = [
    "rajma",
    "RAJMAH",
    "Chitra Rajma",
    "  Red   Kidney   Beans  ",
    "Jammu\u00a0Kidney\u00a0Bean",
    "キドニービーンズ",
    ...new Set(localizedNames),
  ];
  const nonMatchingNames = [
    "My Wild Rice",
    "Green Beans",
    "Black-Eyed Peas",
    "Kabuli Chana",
    "Mung Dal",
    "Red Lentil",
  ];

  const makeCustom = (id, name) => {
    const base = grainsData.grains.find((g) => g.id === "kala-chana");
    return {
      id,
      isCustom: true,
      name,
      subtitle: "Custom variety",
      region: "Custom",
      countries: ["Custom"],
      category: "whole_legumes",
      gramsPer240mlCup: 190,
      nutrition: { kcalPer100g: 364, proteinPer100g: 19.3, servingGramsDry: 60, cookedYieldMultiplier: 2.6 },
      soakMinutes: 480,
      soakOptional: false,
      soakNote: "",
      textureNote: "",
      safetyNote: "",
      vessels: JSON.parse(JSON.stringify(base.vessels)),
      createdAt: 1,
      updatedAt: 1,
    };
  };

  for (const name of matchingNames) {
    const app = await mountApp({
      initialState: { grainId: "custom-match", vessel: "pressure_cooker", cups: 1, cupStandardId: "standard_240" },
      initialCustomGrains: { version: 1, grains: [makeCustom("custom-match", name)] },
    });
    assert.equal(app.getEl("preCookSafetyCard").hidden, false, `Expected critical card for "${name}"`);
    assert.equal(app.getEl("preCookSafetyCard").dataset.severity, "critical", `Expected critical severity for "${name}"`);
    assert.equal(app.getEl("openCookingModeBtn").dataset.action, "use-open-pot", `Expected timer block for "${name}"`);
  }

  for (const name of nonMatchingNames) {
    const app = await mountApp({
      initialState: { grainId: "custom-nonmatch", vessel: "pressure_cooker", cups: 1, cupStandardId: "standard_240" },
      initialCustomGrains: { version: 1, grains: [makeCustom("custom-nonmatch", name)] },
    });
    assert.equal(app.getEl("preCookSafetyCard").hidden, true, `Did not expect critical card for "${name}"`);
    assert.notEqual(app.getEl("openCookingModeBtn").dataset.action, "use-open-pot", `Did not expect timer block for "${name}"`);
  }
});

test("Custom Rajma enforces identical warnings, timer block, Copy output, saved-setup note, info modal, and stage2Hint across all 4 vessels", async () => {
  const base = grainsData.grains.find((g) => g.id === "kala-chana");
  const rajmaSafetyEn = enDict["grain.rajma-kidney-beans.safetyNote"];
  assert.ok(rajmaSafetyEn && rajmaSafetyEn.includes("100°C"));

  const customRajma = {
    id: "custom-rajma-1",
    isCustom: true,
    name: "  Kashmiri   RAJMA  ",
    subtitle: "Custom variety",
    region: "Custom",
    countries: ["Custom"],
    category: "whole_legumes",
    gramsPer240mlCup: 190,
    nutrition: { kcalPer100g: 340, proteinPer100g: 22, servingGramsDry: 60, cookedYieldMultiplier: 2.6 },
    soakMinutes: 480,
    soakOptional: false,
    soakNote: "",
    textureNote: "",
    safetyNote: "",
    vessels: JSON.parse(JSON.stringify(base.vessels)),
    createdAt: 1,
    updatedAt: 1,
  };

  const vesselLabels = {
    pressure_cooker: "Stovetop Cooker",
    rice_cooker: "Rice Cooker",
    instant_pot: "Instant Pot",
    open_pot: "Open Pot",
  };

  for (const [vesselId, label] of Object.entries(vesselLabels)) {
    const app = await mountApp({
      initialState: { grainId: "custom-rajma-1", vessel: vesselId, cups: 1, cupStandardId: "standard_240" },
      initialCustomGrains: { version: 1, grains: [customRajma] },
    });

    const card = app.getEl("preCookSafetyCard");
    const badge = app.getEl("preCookSafetyBadge");
    const text = app.getEl("preCookSafetyText");
    assert.equal(card.hidden, false, `${vesselId} card should be visible`);
    assert.ok(text.textContent.includes(rajmaSafetyEn), `${vesselId} card should reuse built-in Rajma localized safety text`);

    // Copy output
    app.getEl("copyRatioBtn").click();
    await app.flush();
    const copied = app.getCopiedText();

    // Saved setup modal note
    app.getEl("openSetupsBtn").click();
    await app.flush();
    const setupSafetyNote = app.getEl("setupsCurrentSafetyNote");

    if (vesselId !== "open_pot") {
      assert.equal(card.dataset.severity, "critical", `${vesselId} severity`);
      assert.equal(badge.textContent, "Critical", `${vesselId} badge`);
      assert.equal(app.getEl("openCookingModeBtn").dataset.action, "use-open-pot", `${vesselId} launcher blocked`);
      assert.match(copied, /NOT validated for dried kidney beans/);
      assert.match(copied, /Do not use this preset timer for dried Rajma\./);
      assert.ok(copied.includes(rajmaSafetyEn), `${vesselId} copy output should include localized Rajma safety text`);
      assert.equal(setupSafetyNote.hidden, false, `${vesselId} saved-setup safety note must be visible`);
      assert.equal(setupSafetyNote.textContent, enDict["setups.rajmaSaveNote"]);

      // Clicking Start Cooking on cooker vessel switches to Open Pot instead of opening timer
      app.getEl("closeSetupsModalBtn").click();
      app.getEl("openCookingModeBtn").click();
      await app.flush();
      assert.equal(app.getState().vessel, "open_pot", `${vesselId} CTA should switch to open_pot`);
      assert.equal(app.getEl("cookingModeOverlay").hidden, true, `${vesselId} CTA must not launch cooker timer`);
    } else {
      assert.equal(card.dataset.severity, "info", `${vesselId} severity`);
      assert.equal(badge.textContent, "Safety", `${vesselId} badge`);
      assert.notEqual(app.getEl("openCookingModeBtn").dataset.action, "use-open-pot", `${vesselId} launcher allowed`);
      assert.doesNotMatch(copied, /NOT validated for dried kidney beans/);
      assert.equal(setupSafetyNote.hidden, true, `${vesselId} saved-setup safety note should be hidden`);

      // Soak info modal reuses built-in Rajma localized safety text
      app.getEl("closeSetupsModalBtn").click();
      app.infoButtons.find((b) => b.dataset.infoTopic === "soak").click();
      await app.flush();
      assert.ok(app.getEl("infoModalBody").textContent.includes(rajmaSafetyEn));
      app.getEl("closeInfoModalBtn").click();

      // Open Pot Cooking Mode Stage 2 displays Rajma's boil hint
      app.getEl("openCookingModeBtn").click();
      await app.flush();
      assert.equal(app.getEl("cookingModeOverlay").hidden, false);
      app.getEl("cmSkipBtn").click();
      await app.flush();
      assert.ok(
        app.getEl("cmStageHintText").textContent.includes(enDict["grain.rajma-kidney-beans.stage2Hint"]),
        `Expected Rajma stage2Hint on Open Pot Stage 2, got "${app.getEl("cmStageHintText").textContent}"`
      );
    }

    assert.ok(label.length > 0);
  }
});

test("Renaming a custom variety to or from Rajma dynamically toggles boil-safety guardrails", async () => {
  const base = grainsData.grains.find((g) => g.id === "kala-chana");
  const initialCustom = {
    id: "custom-rename-1",
    isCustom: true,
    name: "Grandma Bean Mix",
    subtitle: "Custom variety",
    region: "Custom",
    countries: ["Custom"],
    category: "whole_legumes",
    gramsPer240mlCup: 190,
    nutrition: { kcalPer100g: 360, proteinPer100g: 19, servingGramsDry: 60, cookedYieldMultiplier: 2.6 },
    soakMinutes: 480,
    soakOptional: false,
    soakNote: "",
    textureNote: "",
    safetyNote: "",
    vessels: JSON.parse(JSON.stringify(base.vessels)),
    createdAt: 1,
    updatedAt: 1,
  };

  const app = await mountApp({
    initialState: { grainId: "custom-rename-1", vessel: "pressure_cooker", cups: 1, cupStandardId: "standard_240" },
    initialCustomGrains: { version: 1, grains: [initialCustom] },
  });

  // Initially non-Rajma -> no critical warning, cooker timer allowed
  assert.equal(app.getEl("preCookSafetyCard").hidden, true);
  assert.notEqual(app.getEl("openCookingModeBtn").dataset.action, "use-open-pot");

  // Rename TO a Rajma name (with extra whitespace & mixed case)
  app.getEl("openGrainPickerBtn").click();
  app.getEl("grainList").querySelector('[data-role="grain-edit"]').click();
  app.getEl("customGrainNameInput").value = "  Red   Kidney   Beans  ";
  app.getEl("customGrainForm").submit();
  await app.flush();

  assert.equal(app.getEl("preCookSafetyCard").hidden, false);
  assert.equal(app.getEl("preCookSafetyCard").dataset.severity, "critical");
  assert.equal(app.getEl("openCookingModeBtn").dataset.action, "use-open-pot");
  app.getEl("copyRatioBtn").click();
  await app.flush();
  assert.match(app.getCopiedText(), /Do not use this preset timer for dried Rajma\./);

  // Rename FROM Rajma back to a non-Rajma name
  app.getEl("openGrainPickerBtn").click();
  app.getEl("grainList").querySelector('[data-role="grain-edit"]').click();
  app.getEl("customGrainNameInput").value = "Grandma Bean Mix";
  app.getEl("customGrainForm").submit();
  await app.flush();

  assert.equal(app.getEl("preCookSafetyCard").hidden, true);
  assert.notEqual(app.getEl("openCookingModeBtn").dataset.action, "use-open-pot");
  app.getEl("copyRatioBtn").click();
  await app.flush();
  assert.doesNotMatch(app.getCopiedText(), /Do not use this preset timer for dried Rajma\./);
});

