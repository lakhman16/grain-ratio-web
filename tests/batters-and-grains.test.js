const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const rootDir = path.resolve(__dirname, "..");
const grainsData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/grains.json"), "utf8"));
const battersData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/batters.json"), "utf8"));
const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
const stylesSource = fs.readFileSync(path.join(rootDir, "styles.css"), "utf8");
const swSource = fs.readFileSync(path.join(rootDir, "sw.js"), "utf8");
const appSource = fs.readFileSync(path.join(rootDir, "app.js"), "utf8");
const enLocale = JSON.parse(fs.readFileSync(path.join(rootDir, "data/i18n/en.json"), "utf8"));
const measurements = require(path.join(rootDir, "measurements.js"));

function createMockElement(tagName = "div", id = "") {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    value: "",
    textContent: "",
    title: "",
    placeholder: "",
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    children: [],
    parentElement: null,
    scrollLeft: 0,
    scrollWidth: 0,
    clientWidth: 0,
    offsetLeft: 0,
    offsetWidth: 0,
    inert: false,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (x, force) => {
        if (force === undefined) {
          if (classes.has(x)) classes.delete(x);
          else classes.add(x);
        } else if (force) classes.add(x);
        else classes.delete(x);
      },
      contains: (x) => classes.has(x),
    },
    setAttribute(k, v) {
      const str = String(v);
      attrs.set(k, str);
      if (k === "id") el.id = str;
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      const ev = event || { type: "click" };
      if (!ev.target) ev.target = el;
      if (!ev.preventDefault) ev.preventDefault = () => {};
      if (!ev.stopPropagation) ev.stopPropagation = () => {};
      for (const fn of listeners.get(ev.type) || []) {
        fn(ev);
      }
    },
    click(targetOverride = null) {
      el.dispatchEvent({
        type: "click",
        target: targetOverride || el,
        preventDefault() {},
        stopPropagation() {},
      });
    },
    focus() {},
    appendChild(child) {
      if (!child) return child;
      child.parentElement = el;
      el.children.push(child);
      return child;
    },
    append(...items) {
      for (const it of items) {
        if (typeof it === "string") continue;
        el.appendChild(it);
      }
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const match = (node) => {
        if (!node || !node.dataset) return false;
        if (sel.startsWith(".")) {
          const targetClass = sel.slice(1);
          if (node.classList && node.classList.contains(targetClass)) return true;
          if (typeof node.className === "string" && node.className.split(/\s+/).includes(targetClass)) return true;
          return false;
        }
        const attrMatch = sel.match(/^\[([a-z0-9-]+)\]$/i);
        if (attrMatch) {
          const camel = attrMatch[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          return node.dataset[camel] !== undefined;
        }
        return false;
      };
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (match(ch)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (sel.startsWith("[")) {
          const m = sel.match(/^\[([a-z0-9-]+)\]$/i);
          if (m) {
            const camel = m[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            if (cur.dataset && cur.dataset[camel] !== undefined) return cur;
          }
        }
        if (sel.startsWith(".") && cur.classList && cur.classList.contains(sel.slice(1))) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    get innerHTML() {
      return "";
    },
    set innerHTML(_v) {
      el.children = [];
    },
  };
  return el;
}

async function mountAppWithBatters() {
  const byId = new Map();
  const hiddenModals = new Set([
    "batterPickerModal",
    "grainPickerModal",
    "notesSheetModal",
    "infoModal",
    "setupsModal",
    "langModal",
    "whistlePrivacyModal",
    "cookingModeOverlay",
    "cmConfirmBar",
    "batterSelectorCard",
    "batterResultsPanel",
    "batterNotesGuide",
  ]);
  const make = (id, tag = "div") => {
    const node = createMockElement(tag, id);
    if (hiddenModals.has(id)) node.hidden = true;
    byId.set(id, node);
    return node;
  };
  const getEl = (id) => byId.get(id) || make(id);

  // Seed key structural nodes
  const scalerSection = getEl("scalerSection");
  const resultsBlock = createMockElement("div", "");
  resultsBlock.classList.add("results-block");
  scalerSection.appendChild(resultsBlock);

  const grinderToggle = getEl("batterGrinderToggle");
  for (const g of ["wet_grinder", "mixer"]) {
    const btn = createMockElement("button", "");
    btn.dataset.grinder = g;
    grinderToggle.appendChild(btn);
  }
  const tempToggle = getEl("batterTempToggle");
  for (const rt of ["warm", "mild", "cool"]) {
    const btn = createMockElement("button", "");
    btn.dataset.roomTemp = rt;
    tempToggle.appendChild(btn);
  }
  const inputModeToggle = getEl("inputModeToggle");
  for (const m of ["cups", "g", "people"]) {
    const btn = createMockElement("button", "");
    btn.dataset.inputMode = m;
    inputModeToggle.appendChild(btn);
  }

  const storage = new Map();
  const doc = {
    readyState: "complete",
    hidden: false,
    body: createMockElement("body", ""),
    documentElement: createMockElement("html", ""),
    activeElement: null,
    getElementById: (id) => getEl(id),
    createElement: (tag) => createMockElement(tag, ""),
    createElementNS: (_ns, tag) => createMockElement(tag, ""),
    createTextNode: (text) => ({ textContent: String(text), classList: { contains: () => false }, dataset: {}, children: [] }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  };

  const sandbox = {
    window: null,
    document: doc,
    console,
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    navigator: { languages: ["en"], language: "en", vibrate: () => {} },
    location: { protocol: "https:", origin: "https://example.test", href: "https://example.test/" },
    history: { pushState() {}, replaceState() {}, back() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes("batters.json")) return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(battersData)) };
      if (s.includes("grains.json")) return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(grainsData)) };
      if (s.includes("i18n/")) return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(enLocale)) };
      return { ok: false, status: 404, json: async () => ({}) };
    },
    GrainRatioMeasurements: measurements,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Promise,
    Set,
    Map,
    parseFloat,
    isFinite,
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};

  vm.runInNewContext(appSource, sandbox, { filename: "app.js" });
  for (let i = 0; i < 16; i += 1) {
    await new Promise((r) => setImmediate(r));
  }
  return { getEl, storage };
}

test("data/grains.json has 26 strictly unique varieties (unique id & name) passing schema, density, and 4-vessel checks", () => {
  assert.equal(grainsData.grains.length, 26);

  const vesselIds = ["pressure_cooker", "rice_cooker", "instant_pot", "open_pot"];
  const seenIds = new Set();
  const seenNames = new Set();

  for (const grain of grainsData.grains) {
    assert.ok(grain.id && typeof grain.id === "string", "Missing grain.id");
    assert.equal(seenIds.has(grain.id), false, `Duplicate grain id: ${grain.id}`);
    seenIds.add(grain.id);

    const normName = String(grain.name || "").trim().toLowerCase();
    assert.ok(normName.length > 0, `Missing grain.name for ${grain.id}`);
    assert.equal(seenNames.has(normName), false, `Duplicate grain name: ${grain.name}`);
    seenNames.add(normName);

    assert.ok(grain.region && grain.category, `${grain.id} missing core metadata`);
    assert.ok(
      Number.isFinite(grain.gramsPer240mlCup) && grain.gramsPer240mlCup >= 80 && grain.gramsPer240mlCup <= 240,
      `${grain.id} invalid gramsPer240mlCup: ${grain.gramsPer240mlCup}`
    );
    assert.ok(Number.isFinite(grain.soakMinutes) && grain.soakMinutes >= 0, `${grain.id} invalid soakMinutes`);
    assert.ok(grain.soakNote && grain.textureNote, `${grain.id} missing soakNote/textureNote`);

    assert.ok(grain.nutrition, `${grain.id} missing nutrition`);
    assert.ok(grain.nutrition.kcalPer100g >= 300 && grain.nutrition.kcalPer100g <= 400);
    assert.ok(grain.nutrition.proteinPer100g >= 5 && grain.nutrition.proteinPer100g <= 30);

    for (const vid of vesselIds) {
      const profile = grain.vessels && grain.vessels[vid];
      assert.ok(profile, `${grain.id} missing vessel profile ${vid}`);
      assert.ok(Number.isFinite(profile.waterRatio) && profile.waterRatio > 0);
      assert.ok(Number.isFinite(profile.cookMinutes) && profile.cookMinutes > 0);
      assert.ok(Number.isFinite(profile.naturalReleaseMinutes) && profile.naturalReleaseMinutes >= 0);
      assert.ok(typeof profile.tip === "string" && profile.tip.trim().length > 0);
    }
  }

  // Only one Whole Green Moong entry exists
  const moongEntries = grainsData.grains.filter((g) => /whole green moong/i.test(g.name));
  assert.equal(moongEntries.length, 1);
  assert.equal(moongEntries[0].id, "whole-green-moong");

  // Kodo Millet (Varagu) is present with requested profile
  const kodo = grainsData.grains.find((g) => g.id === "kodo-millet");
  assert.ok(kodo, "Missing kodo-millet variety");
  assert.equal(kodo.name, "Kodo Millet (Varagu)");
  assert.equal(kodo.region, "India");
  assert.equal(kodo.category, "millet");
  assert.equal(kodo.soakMinutes, 20);
  assert.equal(kodo.vessels.pressure_cooker.waterRatio, 1.75);
  assert.equal(kodo.vessels.instant_pot.waterRatio, 1.75);
  assert.equal(kodo.vessels.instant_pot.cookMinutes, 6);
  assert.equal(kodo.vessels.rice_cooker.waterRatio, 2);
  assert.equal(kodo.vessels.open_pot.waterRatio, 2);
  assert.equal(kodo.vessels.open_pot.cookMinutes, 14);

  // Verify safety/caution notes on specific varieties
  assert.match(grainsData.grains.find((g) => g.id === "kerala-red-matta-rice").safetyNote, /50%/);
  assert.match(grainsData.grains.find((g) => g.id === "quinoa").safetyNote, /saponins/i);
  assert.match(grainsData.grains.find((g) => g.id === "kala-chana").safetyNote, /overnight soak/i);
});

test("data/batters.json has 5 profiles scaling accurately across cups, grams, standards, grinder toggles, and room temps", () => {
  assert.equal(battersData.batters.length, 5);
  assert.ok(Array.isArray(battersData.meta.fermentationTips) && battersData.meta.fermentationTips.length >= 2);

  const cupStandards = [240, 200, 180];
  const cupSizes = [0.5, 2, 5, 8];

  for (const batter of battersData.batters) {
    assert.ok(batter.id && batter.name && batter.grindCue);
    assert.equal(batter.stageLabels.length, 3);
    assert.equal(batter.stageHints.length, 3);

    for (const cupMl of cupStandards) {
      for (const totalCups of cupSizes) {
        const batch = measurements.computeBatterBatch({
          batter,
          totalCups,
          cupMl,
          grinder: batter.defaultGrinder || "wet_grinder",
          roomTemp: "mild"
        });
        assert.ok(batch);
        assert.equal(batch.totalCups, totalCups);
        assert.equal(batch.cupMl, cupMl);
        assert.ok(batch.ingredients.length >= 2);
        assert.ok(batch.waterMl > 0 && batch.waterMl % 5 === 0, `${batter.id} waterMl should round to 5ml`);
        assert.ok(batch.totalDryGrams > 0);
        for (const ing of batch.ingredients) {
          assert.ok(ing.cups > 0 && ing.ml > 0 && ing.grams > 0, `${batter.id}:${ing.id} invalid scaling`);
        }
      }
    }

    // Grams mode scaling (200 g to 1000 g in 100 g steps)
    for (const totalGrams of [200, 500, 1000]) {
      const gBatch = measurements.computeBatterBatch({
        batter,
        inputMode: "g",
        totalGrams,
        cupMl: 240,
        grinder: batter.defaultGrinder || "wet_grinder",
        roomTemp: "mild"
      });
      assert.equal(gBatch.inputMode, "g");
      assert.equal(gBatch.totalGrams, totalGrams);
      assert.ok(Math.abs(gBatch.totalDryGrams - totalGrams) <= 3, `${batter.id} totalDryGrams drift at ${totalGrams}g`);
      assert.ok(gBatch.waterMl > 0 && gBatch.waterMl % 5 === 0);
    }
  }

  // Classic Idli Wet Grinder (4:1) vs Mixer (3:1)
  const idli = battersData.batters.find((b) => b.id === "classic-idli");
  const wg = measurements.computeBatterBatch({ batter: idli, totalCups: 5, cupMl: 240, grinder: "wet_grinder", roomTemp: "warm" });
  const mx = measurements.computeBatterBatch({ batter: idli, totalCups: 4, cupMl: 240, grinder: "mixer", roomTemp: "cool" });
  assert.equal(Math.round(wg.ingredients[0].cups * 100) / 100, 4);
  assert.equal(Math.round(wg.ingredients[1].cups * 100) / 100, 1);
  assert.equal(wg.fermentHours, 8);
  assert.equal(Math.round(mx.ingredients[0].cups * 100) / 100, 3);
  assert.equal(Math.round(mx.ingredients[1].cups * 100) / 100, 1);
  assert.equal(mx.fermentHours, 18);
});

test("app.js loads batters.json, supports Cups | Grams toggle, starts Grind timer (no auto-skip), shows FERMENT/REST ring labels, and Batter ready / Finish completion copy", async () => {
  assert.match(appSource, /fetch\("\.\/data\/batters\.json"/);

  const app = await mountAppWithBatters();

  // Switch to Batter mode
  app.getEl("appModeBatterBtn").click();

  // Cups | Grams toggle is visible (People hidden)
  const toggleBtns = app.getEl("inputModeToggle").children;
  const gModeBtn = toggleBtns.find((c) => c.dataset.inputMode === "g");
  const peopleModeBtn = toggleBtns.find((c) => c.dataset.inputMode === "people");
  assert.equal(app.getEl("inputModeToggle").hidden, false);
  assert.equal(peopleModeBtn.hidden, true);
  assert.equal(gModeBtn.textContent, "Grams");

  // Scaled ingredients, grinding water, and Soak/Grind/Ferment are all populated
  assert.ok(app.getEl("batterIngredientsList").children.length >= 3, "Scaled ingredients should be rendered");
  assert.match(app.getEl("batterWaterValue").textContent, /ml/);
  assert.notEqual(app.getEl("batterStage0Value").textContent, "—");
  assert.notEqual(app.getEl("batterStage1Value").textContent, "—");
  assert.notEqual(app.getEl("batterStage2Value").textContent, "—");
  assert.equal(app.getEl("batterStage2Value").textContent, "12 hr");
  assert.equal(app.getEl("openCookingModeLabel").textContent, "Start Batter Timer");

  // Switch to Grams mode -> dial steps 200..1000 in 100g increments
  app.getEl("inputModeToggle").click(gModeBtn);
  assert.equal(app.getEl("cupsLabel").textContent, "Dry mix weight");
  assert.equal(app.getEl("cupDial").children[0].dataset.cups, "200");
  assert.equal(app.getEl("cupDial").children[1].dataset.cups, "300");
  assert.equal(app.getEl("cupDial").children[app.getEl("cupDial").children.length - 1].dataset.cups, "1000");
  const firstIngPrimary = app.getEl("batterIngredientsList").children[0].querySelector(".batter-ingredient-primary");
  assert.match(firstIngPrimary.textContent, /g$/);
  // Tap-to-check ingredient row toggles aria-checked and resets when switching quantity
  const firstIngRow = app.getEl("batterIngredientsList").children[0];
  assert.equal(firstIngRow.getAttribute("aria-checked"), "false");
  firstIngRow.click();
  assert.equal(firstIngRow.getAttribute("aria-checked"), "true");
  // Ready-by estimate is populated
  assert.match(app.getEl("batterReadyEstimate").textContent, /Start now → Ready ~/);
  // Switch back to Cups -> checked state resets cleanly
  const cupsModeBtn = toggleBtns.find((c) => c.dataset.inputMode === "cups");
  app.getEl("inputModeToggle").click(cupsModeBtn);
  assert.equal(app.getEl("cupsLabel").textContent, "How many cups?");
  assert.equal(app.getEl("batterIngredientsList").children[0].getAttribute("aria-checked"), "false");

  // Room temp toggle updates Ferment duration dynamically
  const warmBtn = app.getEl("batterTempToggle").children.find((c) => c.dataset.roomTemp === "warm");
  app.getEl("batterTempToggle").click(warmBtn);
  assert.equal(app.getEl("batterStage2Value").textContent, "8 hr");

  // Choose Batter picker lists all 5 batters with quick-scan tags
  app.getEl("openBatterPickerBtn").click();
  assert.equal(app.getEl("batterPickerModal").hidden, false);
  assert.equal(app.getEl("batterPickerList").children.length, 5);
  assert.match(app.getEl("batterPickerList").children[0].querySelector(".batter-picker-item-meta").textContent, /Fermented · 8 hr/);
  assert.match(app.getEl("batterPickerList").children[2].querySelector(".batter-picker-item-meta").textContent, /No ferment · 30 min rest/);
  assert.match(app.getEl("batterPickerList").children[3].querySelector(".batter-picker-item-meta").textContent, /No ferment · Instant/);
  app.getEl("closeBatterPickerBtn").click();

  // How to prepare & notes drawer has separate guidance & separate batter:<id> notes storage
  assert.equal(app.getEl("notesDockTitle").textContent, "How to prepare & notes");
  app.getEl("openNotesSheetBtn").click();
  assert.equal(app.getEl("notesSheetTitle").textContent, "How to prepare & notes");
  assert.equal(app.getEl("batterNotesGuide").hidden, false);
  assert.equal(app.getEl("cookNotesGuide").hidden, true);
  assert.equal(app.getEl("tweakControlsBlock").hidden, true);
  assert.match(app.getEl("batterNotesSoakText").textContent, /5 hr/);
  assert.match(app.getEl("batterNotesGrindText").textContent, /ml/);
  assert.match(app.getEl("batterNotesFermentSummary").textContent, /8 hr/);

  // Save a batter-specific note and verify Cook grain note stays separate
  app.getEl("personalNoteInput").value = "Add extra fenugreek in winter";
  app.getEl("personalNoteInput").dispatchEvent({ type: "input" });
  app.getEl("appModeCookBtn").click();
  assert.equal(app.getEl("notesDockTitle").textContent, "How to cook & notes");
  assert.equal(app.getEl("batterNotesGuide").hidden, true);
  assert.equal(app.getEl("cookNotesGuide").hidden, false);
  assert.equal(app.getEl("personalNoteInput").value, "");
  app.getEl("appModeBatterBtn").click();
  assert.equal(app.getEl("personalNoteInput").value, "Add extra fenugreek in winter");

  // Launch Batter Timer -> uses active batter (Soak -> Grind -> Ferment), NOT Cook grain
  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cmGrainName").textContent, "Classic Idli Batter");
  assert.equal(app.getEl("cmMethodMeta").textContent, "Batter");
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Start Soak");

  // Cross-mode timer protection: switching to Cook while Batter timer is running does NOT overwrite it
  app.getEl("cmPrimaryBtn").click(); // starts Soak
  app.getEl("closeCookingModeBtn").click();
  app.getEl("appModeCookBtn").click();
  assert.match(app.getEl("openCookingModeLabel").textContent, /Open Classic Idli Batter/);
  app.getEl("appModeBatterBtn").click();
  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Pause");
  app.getEl("cmPrimaryBtn").click(); // pause Soak before skipping

  // Skip Stage 1 (Soak) -> Stage 2 (Grind) shows Start Grind (NOT auto-skip)
  app.getEl("cmSkipBtn").click();
  if (app.getEl("cmConfirmProceedBtn") && !app.getEl("cmConfirmBar").hidden) {
    app.getEl("cmConfirmProceedBtn").click();
  }
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Start Grind");
  assert.doesNotMatch(app.getEl("cmStageHintText").textContent, /100°C/);
  assert.match(app.getEl("cmStageHintText").textContent, /Grinding water/i);

  // Tapping Start Grind starts the countdown timer (switches primary button to Pause, stays on Stage 2)
  app.getEl("cmPrimaryBtn").click();
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Pause");
  assert.equal(app.getEl("cmActiveStageLabel").textContent, "Grind");

  // Wait briefly so remainingMs < durationMs, then tapping Pause shows Resume Grind
  await new Promise((r) => setTimeout(r, 15));
  app.getEl("cmPrimaryBtn").click();
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Resume Grind");

  // Skip Stage 2 (Grind) -> Stage 3 (Ferment) displays Ferment inside the ring (NOT Steam & Rest)
  app.getEl("cmSkipBtn").click();
  if (app.getEl("cmConfirmProceedBtn") && !app.getEl("cmConfirmBar").hidden) {
    app.getEl("cmConfirmProceedBtn").click();
  }
  assert.equal(app.getEl("cmActiveStageLabel").textContent, "Ferment");
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Start Ferment");

  // Skip Stage 3 (Ferment) -> Completion screen shows Batter ready & Finish
  app.getEl("cmSkipBtn").click();
  if (app.getEl("cmConfirmProceedBtn") && !app.getEl("cmConfirmBar").hidden) {
    app.getEl("cmConfirmProceedBtn").click();
  }
  assert.equal(app.getEl("cmStageHintText").textContent, "Batter ready — Classic Idli Batter");
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Finish");

  // Reset & switch to Adai -> Stage 3 ring label shows Rest
  app.getEl("cmResetBtn").click();
  if (app.getEl("cmConfirmProceedBtn") && !app.getEl("cmConfirmBar").hidden) {
    app.getEl("cmConfirmProceedBtn").click();
  }
  await new Promise((r) => setImmediate(r));
  app.getEl("closeCookingModeBtn").click();
  app.getEl("openBatterPickerBtn").click();
  const adaiBtn = app.getEl("batterPickerList").children.find((c) => c.dataset.batterPickerId === "adai");
  app.getEl("batterPickerList").click(adaiBtn);
  app.getEl("openCookingModeBtn").click();
  app.getEl("cmSkipBtn").click(); // skip Soak
  app.getEl("cmSkipBtn").click(); // skip Grind
  assert.equal(app.getEl("cmActiveStageLabel").textContent, "Rest");
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Start Rest");

  // Reset & switch to Pesarattu -> Start Grind starts timer, Skip Stage finishes directly
  app.getEl("cmResetBtn").click();
  if (app.getEl("cmConfirmProceedBtn") && !app.getEl("cmConfirmBar").hidden) {
    app.getEl("cmConfirmProceedBtn").click();
  }
  app.getEl("closeCookingModeBtn").click();
  app.getEl("openBatterPickerBtn").click();
  const pesarattuBtn = app.getEl("batterPickerList").children.find((c) => c.dataset.batterPickerId === "pesarattu");
  app.getEl("batterPickerList").click(pesarattuBtn);
  app.getEl("openCookingModeBtn").click();
  assert.equal(app.getEl("cmGrainName").textContent, "Pesarattu (Moong Dosa)");
  app.getEl("cmSkipBtn").click();
  if (app.getEl("cmConfirmProceedBtn") && !app.getEl("cmConfirmBar").hidden) {
    app.getEl("cmConfirmProceedBtn").click();
  }
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Start Grind");
  app.getEl("cmSkipBtn").click();
  assert.equal(app.getEl("cmStageHintText").textContent, "Batter ready — Pesarattu (Moong Dosa)");
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Finish");
  assert.equal(app.getEl("cmResetBtn").textContent, "Start Over");
});

test("Batter nutrition/yield scaling, Ready-by ETA rollover, and saved Batter setups work accurately", async () => {
  // All 5 batters have valid dry per-100g nutrition & yield baselines
  for (const batter of battersData.batters) {
    const nut = measurements.calculateBatterNutrition(500, batter.nutrition);
    assert.ok(nut, `${batter.id} missing nutrition`);
    assert.ok(nut.kcal > 1000 && nut.kcal < 2500);
    assert.ok(nut.proteinGrams > 20 && nut.proteinGrams < 200);
    assert.ok(nut.carbsGrams > 100 && nut.fiberGrams > 5);
    assert.ok(nut.yieldCount >= 5);
    assert.ok(nut.yieldUnit && typeof nut.yieldUnit === "string");
  }

  // Same-day and next-day Ready-by estimate
  const morningMs = new Date(2026, 11, 30, 8, 0, 0).getTime();
  const sameDay = measurements.computeBatterReadyEstimate(morningMs, 180); // 11:00 AM today
  assert.equal(sameDay.dayKey, "today");
  assert.equal(sameDay.timeText, "11:00 AM");
  const eveningMs = new Date(2026, 11, 30, 18, 0, 0).getTime();
  const nextDay = measurements.computeBatterReadyEstimate(eveningMs, 17 * 60 + 35); // 11:35 AM tomorrow
  assert.equal(nextDay.dayKey, "tomorrow");
  assert.equal(nextDay.timeText, "11:35 AM");

  // Save & restore Batter setup through My Saved Setups
  const app = await mountAppWithBatters();
  app.getEl("appModeBatterBtn").click();
  const mixerBtn = app.getEl("batterGrinderToggle").children.find((c) => c.dataset.grinder === "mixer");
  app.getEl("batterGrinderToggle").click(mixerBtn);
  const coolBtn = app.getEl("batterTempToggle").children.find((c) => c.dataset.roomTemp === "cool");
  app.getEl("batterTempToggle").click(coolBtn);
  const gModeBtn = app.getEl("inputModeToggle").children.find((c) => c.dataset.inputMode === "g");
  app.getEl("inputModeToggle").click(gModeBtn);

  app.getEl("openSetupsBtn").click();
  assert.match(app.getEl("setupsCurrentSummary").textContent, /Classic Idli Batter/);
  assert.match(app.getEl("setupsCurrentSummary").textContent, /Mixer/);
  app.getEl("setupsShowSaveBtn").click();
  app.getEl("setupNameInput").value = "Sunday Idli";
  app.getEl("setupsSaveForm").dispatchEvent({ type: "submit" });
  for (let i = 0; i < 6; i += 1) await new Promise((r) => setImmediate(r));
  const savedPayload = JSON.parse(app.storage.get("graincue_saved_setups_v1"));
  assert.equal(savedPayload.setups.length, 1);
  assert.equal(savedPayload.setups[0].kind, "batter");
  assert.equal(savedPayload.setups[0].batterGrinder, "mixer");
  assert.equal(savedPayload.setups[0].batterRoomTemp, "cool");
  assert.equal(savedPayload.setups[0].batterInputMode, "g");

  // Switch back to Cook mode, open My Saved Setups, restore Sunday Idli -> switches back to Batter & hydrates!
  app.getEl("closeSetupsModalBtn").click();
  app.getEl("appModeCookBtn").click();
  app.getEl("openSetupsBtn").click();
  const card = app.getEl("setupsList").children[0];
  const restoreBtn = card.querySelectorAll(".setup-action-restore")[0];
  restoreBtn.click();
  assert.equal(app.getEl("appModeBatterBtn").getAttribute("aria-pressed"), "true");
  assert.equal(app.getEl("batterGrinderToggle").children.find((c) => c.dataset.grinder === "mixer").getAttribute("aria-pressed"), "true");
  assert.equal(app.getEl("batterTempToggle").children.find((c) => c.dataset.roomTemp === "cool").getAttribute("aria-pressed"), "true");
  assert.equal(app.getEl("cupsLabel").textContent, "Dry mix weight");
});

test("Micro-polish: quarter-cup precision, 3 tsp -> 1 tbsp, hydration 0.9, Mixer fenugreek note, and Pesarattu 2-stage completion", async () => {
  // Quarter-cup precision on 1-cup Ragi / Millet Dosa: 0.5 + 0.25 + 0.25 = 1.0 cup
  const ragi = battersData.batters.find((b) => b.id === "ragi-millet-dosa");
  assert.equal(ragi.waterRatioPerTotalCup, 0.9);
  const ragi1 = measurements.computeBatterBatch({ batter: ragi, totalCups: 1, cupMl: 240, roomTemp: "mild" });
  assert.equal(measurements.formatBatterCupAmount(ragi1.ingredients[0].cups), "0.5 cup");
  assert.equal(measurements.formatBatterCupAmount(ragi1.ingredients[1].cups), "0.25 cup");
  assert.equal(measurements.formatBatterCupAmount(ragi1.ingredients[2].cups), "0.25 cup");

  // Spoon conversion: >= 3 tsp -> tbsp (Chana Dal in 1-cup Crispy Dosa -> 1 tbsp)
  const dosa = battersData.batters.find((b) => b.id === "crispy-dosa");
  assert.equal(dosa.waterRatioPerTotalCup, 0.9);
  const dosa1 = measurements.computeBatterBatch({ batter: dosa, totalCups: 1, cupMl: 240, roomTemp: "mild" });
  const chanaDal = dosa1.ingredients.find((i) => i.id === "chana-dal");
  assert.equal(measurements.formatBatterCupAmount(chanaDal.cups), "1 tbsp");
  assert.equal(measurements.formatBatterCupAmount(3 / 48), "1 tbsp");
  assert.equal(measurements.formatBatterCupAmount(4.5 / 48), "1.5 tbsp");
  assert.equal(measurements.formatBatterCupAmount(2 / 48), "2 tsp");

  // Classic Idli (Mixer) fenugreek note shows mixer aeration cue, not wet-grinder note
  const app = await mountAppWithBatters();
  app.getEl("appModeBatterBtn").click();
  const wgNote = app.getEl("batterIngredientsList").children[2].querySelector(".batter-ingredient-note").textContent;
  assert.match(wgNote, /Optional/i);
  const mixerBtn = app.getEl("batterGrinderToggle").children.find((c) => c.dataset.grinder === "mixer");
  app.getEl("batterGrinderToggle").click(mixerBtn);
  const mxNote = app.getEl("batterIngredientsList").children[2].querySelector(".batter-ingredient-note").textContent;
  assert.match(mxNote, /Helps aeration in mixer jars/i);

  // Pesarattu 2-stage timer: natural completion of Grind finishes directly (never lands on 00:00 Stage 3)
  app.getEl("openBatterPickerBtn").click();
  const pesarattuBtn = app.getEl("batterPickerList").children.find((c) => c.dataset.batterPickerId === "pesarattu");
  app.getEl("batterPickerList").click(pesarattuBtn);
  app.getEl("openCookingModeBtn").click();
  app.getEl("cmSkipBtn").click(); // skip Soak -> Stage 2 Grind
  assert.equal(app.getEl("cmActiveStageLabel").textContent, "Grind");
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Start Grind");
  // Simulate skipping Stage 2 -> Batter ready directly
  app.getEl("cmSkipBtn").click();
  assert.equal(app.getEl("cmStageHintText").textContent, "Batter ready — Pesarattu (Moong Dosa)");
  assert.equal(app.getEl("cmPrimaryBtn").textContent, "Finish");
  assert.equal(app.getEl("cmActiveStageLabel").textContent, "Done");

  // SW cache version bumped past v21 and includes batters.json
  const verMatch = swSource.match(/const CACHE_NAME = "grain-ratio-v(\d+)";/);
  assert.ok(verMatch && Number(verMatch[1]) > 21, "SW cache version must be > v21");
  assert.match(swSource, /"\.\/data\/batters\.json"/);
});

test("Offline SW precache, cleaned Batter 1-page UI, Cook-mode visual continuity, and compact 2-row filter bar CSS are in place", () => {
  assert.match(swSource, /"\.\/data\/batters\.json"/);
  assert.match(indexHtml, /id="appModeToggle"/);
  assert.match(indexHtml, /id="openBatterPickerBtn"/);
  assert.match(indexHtml, /id="batterPickerModal"/);
  assert.match(indexHtml, /id="batterRatioInfoBtn"/);
  assert.match(indexHtml, /id="copyBatterBtn"/);
  assert.match(indexHtml, /id="batterReadyEstimate"/);
  assert.match(indexHtml, /data-i18n="notes\.helperText"/);
  assert.match(indexHtml, /batter-water-drop-icon/);
  assert.match(indexHtml, /batter-thumb/);
  assert.match(indexHtml, /My Saved Setups/);
  assert.match(indexHtml, /id="notesDockTitle"/);
  assert.match(indexHtml, /id="batterNotesGuide"/);
  assert.doesNotMatch(indexHtml, /id="batterPickerStrip"/);
  assert.doesNotMatch(indexHtml, /id="batterGrindCue"/);
  assert.doesNotMatch(indexHtml, /id="batterTipsCard"/);
  assert.doesNotMatch(indexHtml, /class="seg-btn"/);
  assert.match(indexHtml, /picker-filter-bar-compact/);
  assert.match(stylesSource, /\.picker-filter-row\s*\{[^}]*flex-wrap:\s*nowrap/s);
  assert.match(stylesSource, /\.picker-filter-row\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(stylesSource, /\.picker-filter-row-types\s*\{[^}]*flex-wrap:\s*wrap/s);
  assert.doesNotMatch(stylesSource, /--surface-muted/);
});
