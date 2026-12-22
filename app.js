(() => {
  "use strict";

  const STORAGE_KEY = "grainratio_state_v1";
  const CUP_PRESETS = [0.5, 1, 1.5, 2, 3];
  const RING_RADIUS = 80;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

  const state = {
    data: null,
    region: "all",
    category: "all",
    vessel: "pressure_cooker",
    grainId: "sona-masoori-ponni",
    cups: 1,
    cupStandardId: "standard_240",
    theme: "auto",
    muted: false,
    timer: {
      grainId: null,
      vessel: null,
      stageIndex: 0, // 0 = Soak, 1 = Cook, 2 = Release/Rest
      remainingMs: 0,
      durationMs: 0,
      running: false,
      endTimeMs: null,
      completedStages: [false, false, false],
      awaitingNext: false, // True when a stage ended and waits for user tap
      allDone: false
    }
  };

  let timerIntervalId = null;
  let audioCtx = null;

  const el = {};

  function cacheElements() {
    const ids = [
      "themeToggle",
      "loadError",
      "loadErrorMessage",
      "regionFilters",
      "categoryFilters",
      "vesselFilters",
      "varietyCount",
      "grainList",
      "emptyState",
      "resetFiltersBtn",
      "scalerSection",
      "selectedRegionTag",
      "selectedCategoryTag",
      "selectedGrainName",
      "selectedGrainSubtitle",
      "ratioDisplay",
      "cupMinusBtn",
      "cupPlusBtn",
      "cupPresets",
      "cupStandardSwitcher",
      "waterCupsValue",
      "waterUnitLabel",
      "waterFractionHint",
      "waterMlValue",
      "grainCupsValue",
      "grainUnitLabel",
      "grainGramsValue",
      "cupStandardNote",
      "soakTimeValue",
      "cookSpecLabel",
      "cookEstimateValue",
      "releaseSpecLabel",
      "releaseTimeValue",
      "soakNoteText",
      "vesselTipLabel",
      "vesselTipText",
      "textureNoteText",
      "timerSection",
      "timerContextText",
      "muteToggleBtn",
      "muteLabel",
      "timerLockNotice",
      "timerLockText",
      "syncTimerBtn",
      "stageStepper",
      "progressRingFill",
      "activeStageLabel",
      "timerDigits",
      "timerSubStatus",
      "stageHintText",
      "timerPrimaryBtn",
      "timerSkipBtn",
      "timerResetBtn"
    ];
    ids.forEach((id) => {
      el[id] = document.getElementById(id);
    });
  }

  /* -------------------- Persistence -------------------- */

  function loadPersistedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return;

      if (typeof saved.region === "string") state.region = saved.region;
      if (typeof saved.category === "string") state.category = saved.category;
      if (typeof saved.vessel === "string") state.vessel = saved.vessel;
      if (typeof saved.grainId === "string") state.grainId = saved.grainId;
      if (CUP_PRESETS.includes(saved.cups)) state.cups = saved.cups;
      if (typeof saved.cupStandardId === "string") state.cupStandardId = saved.cupStandardId;
      if (["auto", "light", "dark"].includes(saved.theme)) state.theme = saved.theme;
      if (typeof saved.muted === "boolean") state.muted = saved.muted;

      if (saved.timer && typeof saved.timer === "object") {
        state.timer = {
          ...state.timer,
          ...saved.timer,
          completedStages: Array.isArray(saved.timer.completedStages)
            ? saved.timer.completedStages.slice(0, 3)
            : [false, false, false]
        };
      }
    } catch {
      // Ignore corrupt localStorage entries gracefully
    }
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          region: state.region,
          category: state.category,
          vessel: state.vessel,
          grainId: state.grainId,
          cups: state.cups,
          cupStandardId: state.cupStandardId,
          theme: state.theme,
          muted: state.muted,
          timer: state.timer
        })
      );
    } catch {
      // Ignore quota / privacy mode failures
    }
  }

  /* -------------------- Theme & Audio -------------------- */

  function applyTheme() {
    if (state.theme === "light" || state.theme === "dark") {
      document.documentElement.setAttribute("data-theme", state.theme);
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
  }

  function toggleTheme() {
    const prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const currentlyDark =
      state.theme === "dark" || (state.theme === "auto" && prefersDark);
    state.theme = currentlyDark ? "light" : "dark";
    applyTheme();
    saveState();
  }

  function unlockAudio() {
    if (state.muted) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioCtx) audioCtx = new AudioContextClass();
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
    } catch {
      // Audio is optional
    }
  }

  function playChime() {
    if (state.muted) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioCtx) audioCtx = new AudioContextClass();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});

      const now = audioCtx.currentTime;
      const notes = [523.25, 659.25, 783.99]; // Warm C5-E5-G5 bell chord
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.16);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.16 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.9);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.95);
      });
    } catch {
      // Ignore if audio playback blocked
    }
  }

  /* -------------------- Data Helpers -------------------- */

  function getFilteredGrains() {
    return state.data.grains.filter((grain) => {
      const matchRegion = state.region === "all" || grain.region === state.region;
      const matchCategory = state.category === "all" || grain.category === state.category;
      return matchRegion && matchCategory;
    });
  }

  function getGrainById(id) {
    return state.data.grains.find((g) => g.id === id) || null;
  }

  function getVesselMeta(id) {
    return (
      state.data.meta.vessels.find((v) => v.id === id) || state.data.meta.vessels[0]
    );
  }

  function getCupStandard(id) {
    return (
      state.data.meta.cupStandards.find((c) => c.id === id) ||
      state.data.meta.cupStandards[0]
    );
  }

  function getCategoryLabel(id) {
    const found = state.data.meta.categories.find((c) => c.id === id);
    return found ? found.label : id;
  }

  function getStageDurationsMs(grain, vesselId) {
    const vesselData = grain.vessels[vesselId];
    return [
      grain.soakMinutes * 60 * 1000,
      vesselData.cookMinutes * 60 * 1000,
      vesselData.naturalReleaseMinutes * 60 * 1000
    ];
  }

  /* -------------------- Formatting Helpers -------------------- */

  function formatNumber(value, maxDecimals = 2) {
    const factor = 10 ** maxDecimals;
    return String(Math.round((value + Number.EPSILON) * factor) / factor);
  }

  function formatCupUnit(value) {
    return Math.abs(value - 1) < 1e-6 ? "cup" : "cups";
  }

  function formatFractionHint(value) {
    const whole = Math.floor(value + 1e-6);
    const frac = value - whole;
    const fractions = [
      { v: 0.25, label: "¼" },
      { v: 0.333, label: "⅓" },
      { v: 0.5, label: "½" },
      { v: 0.667, label: "⅔" },
      { v: 0.75, label: "¾" }
    ];
    for (const f of fractions) {
      if (Math.abs(frac - f.v) < 0.025) {
        return whole > 0 ? `(${whole}${f.label})` : `(${f.label})`;
      }
    }
    return "";
  }

  function formatShortMinutes(minutes) {
    if (minutes <= 0) return "0 min";
    if (minutes >= 60) {
      const hrs = Math.floor(minutes / 60);
      const mins = minutes % 60;
      return mins === 0 ? `${hrs} hr` : `${hrs} hr ${mins} min`;
    }
    return `${minutes} min`;
  }

  function formatClock(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (n) => String(n).padStart(2, "0");
    if (hours > 0) {
      return `${hours}:${pad(minutes)}:${pad(seconds)}`;
    }
    return `${pad(minutes)}:${pad(seconds)}`;
  }

  /* -------------------- Timer Logic -------------------- */

  function isTimerEngaged() {
    const t = state.timer;
    if (t.running || t.awaitingNext || t.allDone) return true;
    if (t.completedStages.some(Boolean)) return true;
    if (t.stageIndex > 0) return true;
    if (t.durationMs > 0 && t.remainingMs < t.durationMs) return true;
    return false;
  }

  function syncTimerToSelection(force = false) {
    const grain = getGrainById(state.grainId);
    if (!grain) return;

    if (!force && isTimerEngaged()) {
      return;
    }

    stopTimerLoop();
    const durations = getStageDurationsMs(grain, state.vessel);
    state.timer = {
      grainId: grain.id,
      vessel: state.vessel,
      stageIndex: 0,
      remainingMs: durations[0],
      durationMs: durations[0],
      running: false,
      endTimeMs: null,
      completedStages: [false, false, false],
      awaitingNext: false,
      allDone: false
    };
    saveState();
  }

  function startTimerLoop() {
    stopTimerLoop();
    timerIntervalId = window.setInterval(tickTimer, 200);
  }

  function stopTimerLoop() {
    if (timerIntervalId !== null) {
      window.clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
  }

  function tickTimer() {
    const t = state.timer;
    if (!t.running || t.endTimeMs === null) {
      stopTimerLoop();
      return;
    }

    const remaining = t.endTimeMs - Date.now();
    if (remaining <= 0) {
      handleStageComplete(true);
    } else {
      t.remainingMs = remaining;
      updateTimerDisplay();
    }
  }

  function handleStageComplete(withChime = false) {
    stopTimerLoop();
    const t = state.timer;
    t.running = false;
    t.endTimeMs = null;
    t.remainingMs = 0;
    t.completedStages[t.stageIndex] = true;

    if (t.stageIndex < 2) {
      // Pause between stages so user can drain/seal the pot before starting next stage
      t.awaitingNext = true;
      t.allDone = false;
    } else {
      t.awaitingNext = false;
      t.allDone = true;
    }

    if (withChime) playChime();
    saveState();
    renderTimer();
  }

  function handleTimerPrimaryAction() {
    unlockAudio();
    const t = state.timer;
    const grain = getGrainById(t.grainId || state.grainId);
    if (!grain) return;
    const vesselId = t.vessel || state.vessel;
    const durations = getStageDurationsMs(grain, vesselId);

    if (t.allDone) {
      syncTimerToSelection(true);
      renderTimer();
      return;
    }

    if (t.awaitingNext) {
      const nextIndex = Math.min(2, t.stageIndex + 1);
      t.stageIndex = nextIndex;
      t.durationMs = durations[nextIndex];
      t.remainingMs = durations[nextIndex];
      t.awaitingNext = false;
      t.running = true;
      t.endTimeMs = Date.now() + t.remainingMs;
      saveState();
      startTimerLoop();
      renderTimer();
      return;
    }

    if (t.running) {
      t.remainingMs = Math.max(0, t.endTimeMs - Date.now());
      t.running = false;
      t.endTimeMs = null;
      stopTimerLoop();
    } else {
      if (t.remainingMs <= 0) {
        t.durationMs = durations[t.stageIndex];
        t.remainingMs = durations[t.stageIndex];
      }
      t.running = true;
      t.endTimeMs = Date.now() + t.remainingMs;
      startTimerLoop();
    }

    saveState();
    renderTimer();
  }

  function jumpToStage(index) {
    const t = state.timer;
    const grain = getGrainById(t.grainId || state.grainId);
    if (!grain) return;
    const vesselId = t.vessel || state.vessel;
    const durations = getStageDurationsMs(grain, vesselId);

    stopTimerLoop();
    t.running = false;
    t.endTimeMs = null;
    t.awaitingNext = false;
    t.allDone = false;
    t.stageIndex = index;
    t.durationMs = durations[index];
    t.remainingMs = durations[index];

    // Mark earlier stages completed only when skipping forward from reset/active
    t.completedStages = [index > 0, index > 1, false];

    saveState();
    renderTimer();
  }

  function handleSkipStage() {
    const t = state.timer;
    if (t.allDone) return;
    const target = t.awaitingNext ? Math.min(2, t.stageIndex + 1) : t.stageIndex + 1;
    if (target <= 2) {
      jumpToStage(target);
    } else {
      handleStageComplete(false);
    }
  }

  function handleResetTimer() {
    syncTimerToSelection(true);
    renderTimer();
  }

  function restoreActiveTimerAfterLoad() {
    const t = state.timer;
    if (!t.grainId || !getGrainById(t.grainId)) {
      syncTimerToSelection(true);
      return;
    }
    if (!t.vessel || !getVesselMeta(t.vessel)) {
      t.vessel = state.vessel;
    }
    if (t.running && t.endTimeMs !== null) {
      const remaining = t.endTimeMs - Date.now();
      if (remaining <= 0) {
        handleStageComplete(false);
      } else {
        t.remainingMs = remaining;
        startTimerLoop();
      }
    }
  }

  /* -------------------- Rendering -------------------- */

  function renderFilterChips() {
    // Region chips
    el.regionFilters.innerHTML = "";
    state.data.meta.regions.forEach((region) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn";
      btn.textContent = region.label;
      btn.setAttribute("aria-pressed", String(state.region === region.id));
      btn.addEventListener("click", () => {
        state.region = region.id;
        ensureValidSelectedGrain();
        syncTimerToSelection(false);
        saveState();
        renderAll();
      });
      el.regionFilters.appendChild(btn);
    });

    // Category chips
    el.categoryFilters.innerHTML = "";
    state.data.meta.categories.forEach((category) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn";
      btn.textContent = category.label;
      btn.setAttribute("aria-pressed", String(state.category === category.id));
      btn.addEventListener("click", () => {
        state.category = category.id;
        ensureValidSelectedGrain();
        syncTimerToSelection(false);
        saveState();
        renderAll();
      });
      el.categoryFilters.appendChild(btn);
    });

    // Vessel selector
    el.vesselFilters.innerHTML = "";
    state.data.meta.vessels.forEach((vessel) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vessel-btn";
      btn.textContent = vessel.label;
      btn.title = vessel.fullLabel;
      btn.setAttribute("aria-pressed", String(state.vessel === vessel.id));
      btn.addEventListener("click", () => {
        state.vessel = vessel.id;
        syncTimerToSelection(false);
        saveState();
        renderAll();
      });
      el.vesselFilters.appendChild(btn);
    });
  }

  function ensureValidSelectedGrain() {
    const filtered = getFilteredGrains();
    if (filtered.length === 0) return;
    const stillVisible = filtered.some((g) => g.id === state.grainId);
    if (!stillVisible) {
      state.grainId = filtered[0].id;
    }
  }

  function renderGrainList() {
    const filtered = getFilteredGrains();
    el.varietyCount.textContent = `${filtered.length} ${
      filtered.length === 1 ? "variety" : "varieties"
    }`;

    el.grainList.innerHTML = "";

    if (filtered.length === 0) {
      el.grainList.hidden = true;
      el.emptyState.hidden = false;
      el.scalerSection.hidden = true;
      return;
    }

    el.grainList.hidden = false;
    el.emptyState.hidden = true;
    el.scalerSection.hidden = false;

    filtered.forEach((grain) => {
      const vesselData = grain.vessels[state.vessel];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "grain-option";
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", String(grain.id === state.grainId));

      const name = document.createElement("span");
      name.className = "grain-option-name";
      name.textContent = grain.name;

      const meta = document.createElement("span");
      meta.className = "grain-option-meta";

      const regionSpan = document.createElement("span");
      regionSpan.textContent = `${grain.region} · ${formatShortMinutes(grain.soakMinutes)}`;

      const ratioSpan = document.createElement("span");
      ratioSpan.className = "grain-option-ratio";
      ratioSpan.textContent = `1:${formatNumber(vesselData.waterRatio)}`;

      meta.append(regionSpan, ratioSpan);
      btn.append(name, meta);

      btn.addEventListener("click", () => {
        state.grainId = grain.id;
        syncTimerToSelection(false);
        saveState();
        renderAll();
      });

      el.grainList.appendChild(btn);
    });
  }

  function renderCupControls() {
    const presetIndex = CUP_PRESETS.indexOf(state.cups);
    el.cupMinusBtn.disabled = presetIndex <= 0;
    el.cupPlusBtn.disabled = presetIndex >= CUP_PRESETS.length - 1;

    el.cupPresets.innerHTML = "";
    CUP_PRESETS.forEach((amount) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cup-preset-btn";
      btn.textContent = String(amount);
      btn.setAttribute("aria-pressed", String(state.cups === amount));
      btn.addEventListener("click", () => {
        state.cups = amount;
        saveState();
        renderCupControls();
        renderScaler();
      });
      el.cupPresets.appendChild(btn);
    });

    el.cupStandardSwitcher.innerHTML = "";
    state.data.meta.cupStandards.forEach((std) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "segment-btn";
      btn.textContent = std.label;
      btn.title = std.fullLabel;
      btn.setAttribute("aria-pressed", String(state.cupStandardId === std.id));
      btn.addEventListener("click", () => {
        state.cupStandardId = std.id;
        saveState();
        renderCupControls();
        renderScaler();
      });
      el.cupStandardSwitcher.appendChild(btn);
    });
  }

  function renderScaler() {
    const grain = getGrainById(state.grainId);
    if (!grain) return;
    const vesselMeta = getVesselMeta(state.vessel);
    const vesselData = grain.vessels[state.vessel];
    const cupStandard = getCupStandard(state.cupStandardId);

    el.selectedRegionTag.textContent = grain.region;
    el.selectedCategoryTag.textContent = getCategoryLabel(grain.category);
    el.selectedGrainName.textContent = grain.name;
    el.selectedGrainSubtitle.textContent = grain.subtitle;
    el.ratioDisplay.textContent = `1 : ${formatNumber(vesselData.waterRatio)}`;

    const waterCups = state.cups * vesselData.waterRatio;
    const waterMl = Math.round(state.cups * cupStandard.ml * vesselData.waterRatio);
    const grainGrams = Math.round(
      state.cups * (cupStandard.ml / 240) * grain.gramsPer240mlCup
    );

    el.waterCupsValue.textContent = formatNumber(waterCups);
    el.waterUnitLabel.textContent = formatCupUnit(waterCups);
    el.waterFractionHint.textContent = formatFractionHint(waterCups);
    el.waterMlValue.textContent = waterMl.toLocaleString();
    el.grainCupsValue.textContent = formatNumber(state.cups);
    el.grainUnitLabel.textContent = formatCupUnit(state.cups);
    el.grainGramsValue.textContent = grainGrams.toLocaleString();
    el.cupStandardNote.textContent = `${cupStandard.label} cup`;

    el.soakTimeValue.textContent = formatShortMinutes(grain.soakMinutes);
    el.cookSpecLabel.textContent = vesselMeta.stageLabels[1];
    el.cookEstimateValue.textContent = vesselData.whistles
      ? `${vesselData.whistles} · ~${vesselData.cookMinutes} min`
      : `~${vesselData.cookMinutes} min`;

    el.releaseSpecLabel.textContent = vesselMeta.stageLabels[2];
    el.releaseTimeValue.textContent = formatShortMinutes(vesselData.naturalReleaseMinutes);

    el.soakNoteText.textContent = grain.soakNote;
    el.vesselTipLabel.textContent = `${vesselMeta.label} tip:`;
    el.vesselTipText.textContent = vesselData.tip;
    el.textureNoteText.textContent = grain.textureNote;
  }

  function renderTimer() {
    const t = state.timer;
    const timerGrain = getGrainById(t.grainId || state.grainId);
    if (!timerGrain) return;
    const timerVesselId = t.vessel || state.vessel;
    const timerVessel = getVesselMeta(timerVesselId);
    const durations = getStageDurationsMs(timerGrain, timerVesselId);
    const selectedGrain = getGrainById(state.grainId);

    // Mute button
    el.muteToggleBtn.setAttribute("aria-pressed", String(state.muted));
    el.muteLabel.textContent = state.muted ? "Muted" : "Chime on";

    // Context line
    el.timerContextText.textContent = `${timerGrain.name} · ${timerVessel.fullLabel}`;

    // Lock banner when browsing a different grain/vessel while timer is active
    const mismatch =
      selectedGrain &&
      (timerGrain.id !== selectedGrain.id || timerVesselId !== state.vessel);
    if (mismatch && isTimerEngaged()) {
      const statusWord = t.running ? "running" : "active";
      el.timerLockNotice.hidden = false;
      el.timerLockText.textContent = `Timer ${statusWord} for ${timerGrain.name} (${timerVessel.label}).`;
      el.syncTimerBtn.textContent = `Load ${selectedGrain.name}`;
    } else {
      el.timerLockNotice.hidden = true;
    }

    // 3-stage pipeline tabs
    el.stageStepper.innerHTML = "";
    timerVessel.stageLabels.forEach((label, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "stage-tab";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(!t.allDone && idx === t.stageIndex));
      if (t.completedStages[idx]) {
        btn.dataset.status = "completed";
      }

      const stepEl = document.createElement("span");
      stepEl.className = "stage-tab-step";
      stepEl.textContent = t.completedStages[idx] ? `Step ${idx + 1} · Done` : `Step ${idx + 1}`;

      const nameEl = document.createElement("span");
      nameEl.className = "stage-tab-name";
      nameEl.textContent = label;

      const timeEl = document.createElement("span");
      timeEl.className = "stage-tab-time";
      timeEl.textContent = formatShortMinutes(Math.round(durations[idx] / 60000));

      btn.append(stepEl, nameEl, timeEl);
      btn.addEventListener("click", () => {
        jumpToStage(idx);
      });
      el.stageStepper.appendChild(btn);
    });

    updateTimerDisplay();

    // Primary button, skip button & hint message
    const currentLabel = timerVessel.stageLabels[t.stageIndex];
    const nextLabel = t.stageIndex < 2 ? timerVessel.stageLabels[t.stageIndex + 1] : null;

    el.timerPrimaryBtn.removeAttribute("data-state");
    el.stageHintText.removeAttribute("data-highlight");
    el.timerSkipBtn.disabled = false;

    if (t.allDone) {
      el.timerPrimaryBtn.textContent = "Start Over";
      el.timerPrimaryBtn.dataset.state = "ready-next";
      el.timerSkipBtn.disabled = true;
      el.stageHintText.textContent = `All 3 stages complete for ${timerGrain.name}. Fluff gently and serve.`;
      el.stageHintText.dataset.highlight = "true";
    } else if (t.awaitingNext && nextLabel) {
      el.timerPrimaryBtn.textContent = `Start ${nextLabel}`;
      el.timerPrimaryBtn.dataset.state = "ready-next";
      el.stageHintText.textContent = `${currentLabel} complete — ${
        t.stageIndex === 0
          ? "drain & seal the pot"
          : "turn off heat / prepare to rest"
      }, then tap Start ${nextLabel}.`;
      el.stageHintText.dataset.highlight = "true";
    } else if (t.running) {
      el.timerPrimaryBtn.textContent = "Pause";
      el.stageHintText.textContent = timerVessel.stageHints[t.stageIndex];
    } else {
      const isFresh = t.remainingMs === t.durationMs || t.remainingMs === 0;
      el.timerPrimaryBtn.textContent = isFresh
        ? `Start ${currentLabel}`
        : `Resume ${currentLabel}`;
      el.stageHintText.textContent = timerVessel.stageHints[t.stageIndex];
    }
  }

  function updateTimerDisplay() {
    const t = state.timer;
    const timerGrain = getGrainById(t.grainId || state.grainId);
    if (!timerGrain) return;
    const timerVessel = getVesselMeta(t.vessel || state.vessel);

    el.progressRingFill.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    const ratio =
      t.durationMs > 0 ? Math.min(1, Math.max(0, t.remainingMs / t.durationMs)) : 0;
    const dashOffset = t.allDone || t.awaitingNext ? 0 : RING_CIRCUMFERENCE * (1 - ratio);
    el.progressRingFill.style.strokeDashoffset = String(dashOffset);

    const isCompleteState = t.allDone || t.awaitingNext;
    el.progressRingFill.dataset.complete = String(isCompleteState);
    el.activeStageLabel.dataset.complete = String(isCompleteState);

    if (t.allDone) {
      el.activeStageLabel.textContent = "Complete";
      el.timerDigits.textContent = "00:00";
      el.timerSubStatus.textContent = "Ready to fluff & serve";
    } else if (t.awaitingNext) {
      el.activeStageLabel.textContent = `${timerVessel.stageLabels[t.stageIndex]} Done`;
      el.timerDigits.textContent = "00:00";
      el.timerSubStatus.textContent = `Paused · tap to start ${
        timerVessel.stageLabels[t.stageIndex + 1]
      }`;
    } else {
      el.activeStageLabel.textContent = `Stage ${t.stageIndex + 1} · ${
        timerVessel.stageLabels[t.stageIndex]
      }`;
      el.timerDigits.textContent = formatClock(t.remainingMs);
      if (t.running) {
        el.timerSubStatus.textContent = "Counting down…";
      } else if (t.remainingMs < t.durationMs) {
        el.timerSubStatus.textContent = "Paused";
      } else {
        el.timerSubStatus.textContent = "Pauses between stages";
      }
    }
  }

  function renderAll() {
    renderFilterChips();
    renderGrainList();
    renderCupControls();
    renderScaler();
    renderTimer();
  }

  /* -------------------- Events -------------------- */

  function bindEvents() {
    el.themeToggle.addEventListener("click", toggleTheme);

    el.resetFiltersBtn.addEventListener("click", () => {
      state.region = "all";
      state.category = "all";
      ensureValidSelectedGrain();
      syncTimerToSelection(false);
      saveState();
      renderAll();
    });

    el.cupMinusBtn.addEventListener("click", () => {
      const idx = CUP_PRESETS.indexOf(state.cups);
      if (idx > 0) {
        state.cups = CUP_PRESETS[idx - 1];
        saveState();
        renderCupControls();
        renderScaler();
      }
    });

    el.cupPlusBtn.addEventListener("click", () => {
      const idx = CUP_PRESETS.indexOf(state.cups);
      if (idx >= 0 && idx < CUP_PRESETS.length - 1) {
        state.cups = CUP_PRESETS[idx + 1];
        saveState();
        renderCupControls();
        renderScaler();
      }
    });

    el.muteToggleBtn.addEventListener("click", () => {
      state.muted = !state.muted;
      saveState();
      renderTimer();
    });

    el.syncTimerBtn.addEventListener("click", () => {
      syncTimerToSelection(true);
      renderTimer();
    });

    el.timerPrimaryBtn.addEventListener("click", handleTimerPrimaryAction);
    el.timerSkipBtn.addEventListener("click", handleSkipStage);
    el.timerResetBtn.addEventListener("click", handleResetTimer);

    // Ensure accurate sync when returning to the tab on mobile
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && state.timer.running) {
        tickTimer();
      }
    });
  }

  /* -------------------- Boot -------------------- */

  async function init() {
    cacheElements();
    loadPersistedState();
    applyTheme();
    bindEvents();

    try {
      const response = await fetch("./data/grains.json", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while loading data/grains.json`);
      }
      state.data = await response.json();

      // Validate saved selections against loaded dataset
      if (!state.data.meta.vessels.some((v) => v.id === state.vessel)) {
        state.vessel = state.data.meta.vessels[0].id;
      }
      if (!state.data.meta.cupStandards.some((c) => c.id === state.cupStandardId)) {
        state.cupStandardId = state.data.meta.cupStandards[0].id;
      }
      if (!getGrainById(state.grainId)) {
        state.grainId = state.data.grains[0].id;
      }
      ensureValidSelectedGrain();
      restoreActiveTimerAfterLoad();
      renderAll();
    } catch (err) {
      el.loadError.hidden = false;
      el.scalerSection.hidden = true;
      el.timerSection.hidden = true;
      if (window.location.protocol === "file:") {
        el.loadErrorMessage.innerHTML =
          "Browsers block <code>fetch('./data/grains.json')</code> when opened directly via <code>file://</code>. Run a quick local server inside the repo folder, such as <code>python3 -m http.server 8000</code>, then open <code>http://localhost:8000</code>.";
      } else {
        el.loadErrorMessage.textContent = err.message || "Unexpected error loading grain data.";
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
