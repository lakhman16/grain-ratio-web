(() => {
  "use strict";

  const STORAGE_KEY = "grainratio_state_v1";
  const NOTES_PREF_KEY = "grainratio_notes_v1";
  const NOTES_MIGRATED_KEY = "grainratio_notes_migrated_v1";
  const CUP_STANDARD_PREF_KEY = "grainratio_cup_standard_v1";
  const CUPS_PREF_KEY = "grainratio_cups_v1";
  const RECENT_GRAINS_PREF_KEY = "grainratio_recent_grains_v1";
  const RECENT_GRAINS_LIMIT = 4;
  const SAVED_SETUPS_KEY = "graincue_saved_setups_v1";
  const SAVED_SETUPS_SCHEMA_VERSION = 1;
  const CUSTOM_GRAINS_KEY = "graincue_custom_grains_v1";
  const CUSTOM_GRAINS_SCHEMA_VERSION = 1;
  const MAX_CUSTOM_GRAINS = 50;
  const MAX_SAVED_SETUPS = 20;
  const MAX_SETUP_NAME_LENGTH = 40;
  const NOTE_HELPER_TEXT = "Saved on this device · note is reminder only";
  const MIN_CUPS = 0.5;
  const MAX_CUPS = 8;
  const CUP_STEP = 0.5;
  const MIN_GRAMS = 25;
  const MAX_GRAMS = 1000;
  const GRAMS_STEP = 25;
  const MIN_BATTER_GRAMS = 200;
  const MAX_BATTER_GRAMS = 1000;
  const BATTER_GRAMS_STEP = 100;
  const MIN_PEOPLE = 1;
  const MAX_PEOPLE = 12;
  const PEOPLE_STEP = 1;
  const MIN_WATER_PCT = -15;
  const MAX_WATER_PCT = 15;
  const WATER_PCT_STEP = 5;
  const INPUT_MODE_PREF_KEY = "graincue_input_mode_v1";
  const TWEAKS_PREF_KEY = "graincue_tweaks_v1";
  const CUP_DIAL_VALUES = (() => {
    const values = [];
    for (let v = MIN_CUPS; v <= MAX_CUPS + 1e-6; v += CUP_STEP) {
      values.push(Math.round(v / CUP_STEP) * CUP_STEP);
    }
    return values;
  })();
  const GRAMS_DIAL_VALUES = (() => {
    const values = [];
    for (let v = MIN_GRAMS; v <= MAX_GRAMS; v += GRAMS_STEP) {
      values.push(v);
    }
    return values;
  })();
  const BATTER_GRAMS_DIAL_VALUES = (() => {
    const values = [];
    for (let v = MIN_BATTER_GRAMS; v <= MAX_BATTER_GRAMS; v += BATTER_GRAMS_STEP) {
      values.push(v);
    }
    return values;
  })();
  const PEOPLE_DIAL_VALUES = (() => {
    const values = [];
    for (let v = MIN_PEOPLE; v <= MAX_PEOPLE; v += PEOPLE_STEP) {
      values.push(v);
    }
    return values;
  })();
  const DIAL_DRAG_THRESHOLD_PX = 8;
  const DIAL_SCROLL_DRAG_PX = 4;
  const RING_RADIUS = 98;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const NOTIF_CHANNEL_ID = "grainratio-timer-v3";
  const TIMER_NOTIF_ID = 1001;
  const ALARM_REPEAT_MS = 2000;
  const MINDFUL_QUOTES = [
    { text: "To those who are hungry, bread is the face of God.", author: "Mahatma Gandhi" },
    { text: "If you cannot feed a hundred people, then feed just one.", author: "Mother Teresa" },
    { text: "Respect the grain, cook with care. What we spare, millions cherish." },
    { text: "Cook mindfully, eat gratefully, waste nothing." },
    { text: "Every grain tells a story of sun, soil, and toil. Honor it." },
    { text: "Take only what you need; leave none to waste." },
    { text: "The most valuable recipe is one that wastes nothing." },
    { text: "Food is a blessing to be shared, not an excess to be discarded." }
  ];

  // Minimal zero-dependency i18n registry (7 languages: en, ta, ml, hi, kn, te, ja).
  const LANG_STORAGE_KEY = "graincue_lang_v1";
  const SUPPORTED_LOCALES = [
    { code: "en", nativeName: "English", shortLabel: "EN" },
    { code: "ta", nativeName: "தமிழ்", shortLabel: "அ" },
    { code: "ml", nativeName: "മലയാളം", shortLabel: "അ" },
    { code: "hi", nativeName: "हिन्दी", shortLabel: "अ" },
    { code: "kn", nativeName: "ಕನ್ನಡ", shortLabel: "ಕ" },
    { code: "te", nativeName: "తెలుగు", shortLabel: "తె" },
    { code: "ja", nativeName: "日本語", shortLabel: "あ" }
  ];
  const i18nCache = new Map();
  let currentLocale = "en";
  let lastQuoteIndex = -1;
  let activeInfoTopic = null;

  const state = {
    data: null,
    battersData: null,
    appMode: "cook", // "cook" | "batter"
    batterId: "classic-idli",
    batterInputMode: "cups", // "cups" | "g"
    batterGrams: 500,
    batterGrinder: "wet_grinder", // "wet_grinder" | "mixer"
    batterRoomTemp: "mild", // "warm" | "mild" | "cool"
    region: "all",
    category: "all",
    searchQuery: "",
    vessel: "pressure_cooker",
    texture: "standard", // "firm" | "standard" | "soft"
    grainId: "sona-masoori-ponni",
    inputMode: "cups", // "cups" | "g" | "people"
    cups: 1,
    grams: 200,
    people: 3,
    cupStandardId: "standard_240",
    theme: "auto",
    lang: "en",
    muted: false,
    keepAwake: true,
    favorites: [],
    recentGrains: [],
    favoritesOnly: false,
    notes: {},
    tweaks: {}, // keyed by `${grainId}:${vesselId}` -> { waterPct, cookDelta }
    customGrains: [],
    savedSetups: [],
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
      allDone: false,
      alarmRinging: false, // True while continuous repeating alarm is active
      whistleConfirmed: false, // True once user anchors Stovetop Cooker cook stage at first whistle
      cookMode: "whistle", // "whistle" | "timer"
      whistleCount: 0,
      whistleStartedAtMs: null,
      texture: "standard"
    }
  };

  const WHISTLE_EXPLAINER_KEY = "graincue_whistle_explainer_seen_v1";
  const WHISTLE_SENS_KEY = "graincue_whistle_sensitivity_v1";
  const WHISTLE_PREFER_NATIVE_KEY = "graincue_whistle_prefer_native_v1";

  let timerIntervalId = null;
  let whistleElapsedIntervalId = null;
  let autoListenController = null;
  let autoListenActive = false;
  let autoListenStarting = false;
  let autoListenState = "idle"; // "idle" | "calibrating" | "listening" | "detecting" | "cooldown" | "error"
  let autoListenErrorCode = "";
  let autoListenErrorName = "";
  let autoListenDiagSummary = "";
  let autoListenLevel = 0;
  let autoListenProgress = 0;
  let autoListenSensitivity = "medium";
  let lastWhistlePrivacyTrigger = null;
  let builtDialMode = null;
  let alarmIntervalId = null;
  let pendingConfirmAction = null; // null | "skip" | "reset"
  let audioCtx = null;
  let wakeLockSentinel = null;
  let wakeLockSeq = 0;
  let notifChannelReady = false;
  let notifScheduleSeq = 0;
  let notifPermissionDenied = false;
  let exactAlarmDenied = false;
  let exactAlarmNoticeDismissed = false;
  let fullScreenIntentDenied = false;
  let fullScreenIntentNoticeDismissed = false;
  let nativeSyncInFlight = null;
  let alarmStatusTimeoutId = null;
  let copyFeedbackTimeoutId = null;
  let noteStatusTimeoutId = null;
  let noteAnnounceTimeoutId = null;
  let scalerAnnounceTimeoutId = null;
  let announceTimerId = null;
  let assertiveAnnounceTimerId = null;
  let lastGrainPickerTrigger = null;
  let lastInfoTrigger = null;
  let lastNotesSheetTrigger = null;
  let lastCookingModeTrigger = null;
  let lastConfirmTrigger = null;
  let lastSetupsTrigger = null;
  let lastSetupsInlineTrigger = null;
  let lastCustomGrainTrigger = null;
  let customGrainEditorMode = null; // null | { type: "create" } | { type: "duplicate", sourceId } | { type: "edit", id }
  let customGrainDeleteArmed = false;
  let setupsLoaded = false;
  let setupsReadOnly = false;
  let setupsStorageError = "";
  let setupsWriteQueue = Promise.resolve();
  let setupsUiMode = null; // null | { type: "save" } | { type: "rename", id } | { type: "delete", id } | { type: "finish-session" }
  let setupsSaveError = "";
  let setupsInlineError = "";
  let setupsTimerError = "";
  let dialogStack = [];
  let dialogHistoryDepths = new Map();
  let dialogHistorySeq = 0;
  let pendingHistoryBackCount = 0;
  let dialInitialized = false;
  let dialDragPointerId = null;
  let dialDragStartX = 0;
  let dialDragStartY = 0;
  let dialDragStartScrollLeft = 0;
  let dialDragMoved = false;
  let dialSuppressClick = false;
  let dialSuppressClickTimerId = null;
  let dialResizeObserver = null;
  let lastDialWidth = 0;
  let lastDialScrollWidth = 0;
  let vesselStripBound = false;
  let vesselResizeObserver = null;
  let layoutResizeObserver = null;
  let layoutUpdateRafId = null;
  let lastRootFontPx = 0;

  const el = {};

  function cacheElements() {
    const ids = [
      "appShell",
      "appModeToggle",
      "appModeCookBtn",
      "appModeBatterBtn",
      "batterSelectorCard",
      "batterHeaderRow",
      "openBatterPickerBtn",
      "batterPickerModal",
      "batterPickerBackdrop",
      "closeBatterPickerBtn",
      "batterPickerCount",
      "batterPickerList",
      "selectedBatterName",
      "selectedBatterSubtitle",
      "batterGrinderWrap",
      "batterGrinderToggle",
      "batterTempWrap",
      "batterTempToggle",
      "batterResultsPanel",
      "batterRatioInfoBtn",
      "copyBatterBtn",
      "copyBatterLabel",
      "batterIngredientsList",
      "batterWaterValue",
      "batterReadyEstimate",
      "batterStage0Label",
      "batterStage0Value",
      "batterStage1Label",
      "batterStage1Value",
      "batterStage2Label",
      "batterStage2Value",
      "notesDockTitle",
      "notesSheetTitle",
      "cookNotesGuide",
      "batterNotesGuide",
      "batterNotesSoakText",
      "batterNotesGrindText",
      "batterNotesFermentSummary",
      "batterNotesTipsList",
      "batterNotesSafetyLine",
      "batterNotesSafetyText",
      "tweakControlsBlock",
      "setupQuoteBanner",
      "srAnnouncer",
      "srAssertiveAnnouncer",
      "themeToggle",
      "loadError",
      "loadErrorMessage",
      "selectorCard",
      "selectedGrainThumb",
      "selectedGrainName",
      "selectedFavBtn",
      "selectedGrainMeta",
      "openGrainPickerBtn",
      "vesselFilters",
      "grainPickerModal",
      "grainPickerBackdrop",
      "closeGrainPickerBtn",
      "grainSearchInput",
      "regionFilters",
      "categoryFilters",
      "favoritesFilterBtn",
      "favoritesFilterLabel",
      "varietyCount",
      "grainList",
      "emptyState",
      "emptyStateMessage",
      "resetFiltersBtn",
      "infoModal",
      "infoModalBackdrop",
      "infoModalTitle",
      "infoModalBody",
      "closeInfoModalBtn",
      "scalerSection",
      "selectedGrainSubtitle",
      "cupMinusBtn",
      "cupPlusBtn",
      "cupDialWrap",
      "cupDial",
      "cupStandardSwitcher",
      "copyRatioBtn",
      "copyRatioLabel",
      "waterCupsValue",
      "waterUnitLabel",
      "waterFractionHint",
      "waterSecondaryValue",
      "waterMlValue",
      "waterJarFill",
      "waterJarSurface",
      "grainMoundLevel",
      "grainMoundSpecks",
      "grainCupsValue",
      "grainUnitLabel",
      "grainGramsValue",
      "grainSecondaryValue",
      "soakTimeValue",
      "soakInfoBtn",
      "cookSpecLabel",
      "cookEstimateValue",
      "releaseSpecLabel",
      "releaseTimeValue",
      "mindfulQuoteBanner",
      "mindfulQuoteText",
      "mindfulQuoteAuthor",
      "setupQuoteBanner",
      "setupQuoteText",
      "setupQuoteAuthor",
      "setupSessionStatus",
      "setupSessionDot",
      "setupSessionText",
      "bottomDock",
      "openNotesSheetBtn",
      "miniBarNotesBtn",
      "notesSheetModal",
      "notesSheetBackdrop",
      "closeNotesSheetBtn",
      "soakNoteText",
      "vesselTipLabel",
      "vesselTipText",
      "textureNoteLine",
      "textureNoteText",
      "safetyNoteLine",
      "safetyNoteText",
      "personalNoteInput",
      "personalNoteStatus",
      "alarmStatusNote",
      "exactAlarmNotice",
      "openExactAlarmSettingsBtn",
      "dismissExactAlarmNoticeBtn",
      "fullScreenIntentNotice",
      "openFullScreenIntentSettingsBtn",
      "dismissFullScreenIntentNoticeBtn",
      "timerLockNotice",
      "timerLockText",
      "syncTimerBtn",
      "preCookSafetyCard",
      "preCookSafetyIcon",
      "preCookSafetyBadge",
      "preCookSafetyText",
      "openCookingModeBtn",
      "openCookingModeLabel",
      "timerMiniBar",
      "timerMiniDot",
      "timerMiniStage",
      "timerMiniDigits",
      "timerMiniOpenBtn",
      "cookingModeOverlay",
      "cmGrainName",
      "cmMethodMeta",
      "closeCookingModeBtn",
      "cmWakeLockBtn",
      "cmWakeLockLabel",
      "cmMuteBtn",
      "cmMuteLabel",
      "cmStageStepper",
      "cmAlarmBanner",
      "cmAlarmBannerTitle",
      "cmAlarmBannerSubtitle",
      "cmAlarmPrimaryBtn",
      "cmAlarmDismissOnlyBtn",
      "cmProgressRingFill",
      "cmDotRing",
      "cmAccentDot",
      "cmActiveStageLabel",
      "cmDotMatrixDigits",
      "cmTimerDigits",
      "cmTimerSubStatus",
      "cmStageHintText",
      "cmWhistleControlBox",
      "cmWhistleStatusText",
      "cmFirstWhistleBtn",
      "cmConfirmBar",
      "cmConfirmText",
      "cmConfirmCancelBtn",
      "cmConfirmProceedBtn",
      "cmPrimaryBtn",
      "cmAddMinuteBtn",
      "cmSkipBtn",
      "cmResetBtn",
      "openSetupsBtn",
      "setupsModal",
      "setupsModalBackdrop",
      "closeSetupsModalBtn",
      "setupsCountLabel",
      "setupsStorageNotice",
      "setupsTimerNotice",
      "setupsTimerNoticeText",
      "setupsTimerError",
      "setupsTimerActions",
      "setupsFinishSessionBtn",
      "setupsViewTimerBtn",
      "setupsFinishConfirmBox",
      "setupsFinishCancelBtn",
      "setupsFinishConfirmBtn",
      "setupsCurrentSummary",
      "setupsCurrentSafetyNote",
      "setupsShowSaveBtn",
      "setupsSaveForm",
      "setupNameInput",
      "setupSaveFeedback",
      "setupSaveCancelBtn",
      "setupSaveSubmitBtn",
      "setupsLimitNote",
      "setupsList",
      "setupsEmptyState",
      "cookTextureWrap",
      "cookTextureToggle",
      "cookTextureLabel",
      "openAddCustomGrainBtn",
      "customGrainModal",
      "customGrainBackdrop",
      "customGrainModalTitle",
      "closeCustomGrainBtn",
      "customGrainForm",
      "customGrainNameInput",
      "customGrainCategorySelect",
      "customWaterRatioInput",
      "customGrainSoakInput",
      "customGrainSoakUnitSelect",
      "customGrainTimingLabel",
      "customGrainTimingInput",
      "customGrainReleaseInput",
      "customGrainError",
      "customGrainDeleteConfirm",
      "customGrainDeleteConfirmText",
      "customGrainDeleteCancelBtn",
      "customGrainDeleteConfirmBtn",
      "deleteCustomGrainBtn",
      "cancelCustomGrainBtn",
      "saveCustomGrainBtn",
      "cupsLabel",
      "inputModeToggle",
      "tweakedPillBtn",
      "cmCookModeToggle",
      "cmModeWhistlesBtn",
      "cmModeTimerBtn",
      "cmWhistleElapsed",
      "cmWhistleMinusBtn",
      "tweakControlsBlock",
      "tweakResetBtn",
      "tweakWaterMinusBtn",
      "tweakWaterValue",
      "tweakWaterPlusBtn",
      "tweakWaterSummary",
      "tweakCookLabel",
      "tweakCookMinusBtn",
      "tweakCookValue",
      "tweakCookPlusBtn",
      "tweakCookSummary",
      "langToggleBtn",
      "langToggleLabel",
      "langModal",
      "langModalBackdrop",
      "closeLangModalBtn",
      "langList",
      "cmAutoListenBtn",
      "cmAutoListenLabel",
      "cmAutoListenStrip",
      "cmAutoListenBarFill",
      "cmAutoListenDotMeter",
      "cmAutoListenHoldFill",
      "cmAutoListenSensGroup",
      "cmAutoListenStatusText",
      "whistlePrivacyModal",
      "whistlePrivacyBackdrop",
      "closeWhistlePrivacyBtn",
      "whistlePrivacyAllowBtn",
      "whistlePrivacyCancelBtn"
    ];
    ids.forEach((id) => {
      el[id] = document.getElementById(id);
    });
  }

  /* -------------------- Persistence -------------------- */

  function sanitizeNotesObject(raw) {
    const clean = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return clean;
    }
    Object.entries(raw).forEach(([k, v]) => {
      if (typeof k === "string" && typeof v === "string" && v.trim().length > 0) {
        clean[k] = v.slice(0, 300);
      }
    });
    return clean;
  }

  function isValidCupAmount(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return false;
    if (value < MIN_CUPS || value > MAX_CUPS) return false;
    return Math.abs(Math.round(value / CUP_STEP) * CUP_STEP - value) < 1e-6;
  }

  function sanitizeRecentGrains(raw) {
    if (!Array.isArray(raw)) return [];
    return [...new Set(raw.filter((id) => typeof id === "string" && id.trim().length > 0))].slice(
      0,
      RECENT_GRAINS_LIMIT
    );
  }

  function isValidInputMode(mode) {
    return mode === "cups" || mode === "g" || mode === "people";
  }

  function isValidGramsAmount(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return false;
    if (value < MIN_GRAMS || value > MAX_GRAMS) return false;
    return Math.abs(Math.round(value / GRAMS_STEP) * GRAMS_STEP - value) < 1e-6;
  }

  function isValidPeopleAmount(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return false;
    if (value < MIN_PEOPLE || value > MAX_PEOPLE) return false;
    return Math.abs(Math.round(value) - value) < 1e-6;
  }

  function sanitizeTweakEntry(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { waterPct: 0, cookDelta: 0 };
    }
    const wp = Number(raw.waterPct);
    const waterPct = Number.isFinite(wp)
      ? Math.max(MIN_WATER_PCT, Math.min(MAX_WATER_PCT, Math.round(wp / WATER_PCT_STEP) * WATER_PCT_STEP))
      : 0;
    const cd = Number(raw.cookDelta);
    const cookDelta = Number.isFinite(cd) ? Math.max(-5, Math.min(10, Math.round(cd))) : 0;
    return { waterPct, cookDelta };
  }

  function sanitizeTweaksObject(raw) {
    const clean = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return clean;
    }
    Object.entries(raw).forEach(([k, v]) => {
      if (typeof k === "string" && k.includes(":")) {
        const entry = sanitizeTweakEntry(v);
        if (entry.waterPct !== 0 || entry.cookDelta !== 0) {
          clean[k] = entry;
        }
      }
    });
    return clean;
  }

  function getTweakKey(grainId, vesselId) {
    return `${grainId}:${vesselId}`;
  }

  function getTweakForSelection(grainId = state.grainId, vesselId = state.vessel) {
    const key = getTweakKey(grainId, vesselId);
    const existing = state.tweaks && state.tweaks[key];
    return existing ? sanitizeTweakEntry(existing) : { waterPct: 0, cookDelta: 0 };
  }

  function persistTweaksToStorage() {
    try {
      localStorage.setItem(TWEAKS_PREF_KEY, JSON.stringify(state.tweaks));
    } catch {
      // Ignore quota / privacy mode failures
    }
  }

  function persistInputModeToStorage() {
    try {
      localStorage.setItem(INPUT_MODE_PREF_KEY, state.inputMode);
    } catch {
      // Ignore quota / privacy mode failures
    }
  }

  function loadPersistedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && typeof saved === "object") {
          if (typeof saved.region === "string") state.region = saved.region;
          if (typeof saved.category === "string") state.category = saved.category;
          if (typeof saved.vessel === "string") state.vessel = saved.vessel;
          if (saved.texture === "firm" || saved.texture === "standard" || saved.texture === "soft") {
            state.texture = saved.texture;
          }
          if (typeof saved.grainId === "string") state.grainId = saved.grainId;
          if (isValidInputMode(saved.inputMode)) state.inputMode = saved.inputMode;
          if (isValidCupAmount(saved.cups)) state.cups = Math.round(saved.cups / CUP_STEP) * CUP_STEP;
          if (isValidGramsAmount(saved.grams)) state.grams = Math.round(saved.grams / GRAMS_STEP) * GRAMS_STEP;
          if (isValidPeopleAmount(saved.people)) state.people = Math.round(saved.people);
          if (typeof saved.cupStandardId === "string") state.cupStandardId = saved.cupStandardId;
          if (["auto", "light", "dark", "matrix"].includes(saved.theme)) state.theme = saved.theme;
          if (typeof saved.muted === "boolean") state.muted = saved.muted;
          if (typeof saved.keepAwake === "boolean") state.keepAwake = saved.keepAwake;
          if (Array.isArray(saved.favorites)) {
            state.favorites = [...new Set(saved.favorites.filter((id) => typeof id === "string"))];
          }
          state.recentGrains = sanitizeRecentGrains(saved.recentGrains);
          if (typeof saved.favoritesOnly === "boolean") state.favoritesOnly = saved.favoritesOnly;
          state.notes = sanitizeNotesObject(saved.notes);
          state.tweaks = sanitizeTweaksObject(saved.tweaks);

          if (saved.timer && typeof saved.timer === "object") {
            state.timer = {
              ...state.timer,
              ...saved.timer,
              completedStages: Array.isArray(saved.timer.completedStages)
                ? saved.timer.completedStages.slice(0, 3)
                : [false, false, false],
              alarmRinging: Boolean(saved.timer.alarmRinging),
              whistleConfirmed: Boolean(saved.timer.whistleConfirmed),
              cookMode:
                saved.timer.cookMode === "timer"
                  ? "timer"
                  : saved.timer.cookMode === "whistle"
                    ? "whistle"
                    : saved.timer.running
                      ? "timer"
                      : "whistle",
              whistleCount:
                typeof saved.timer.whistleCount === "number" && Number.isFinite(saved.timer.whistleCount)
                  ? Math.max(0, Math.round(saved.timer.whistleCount))
                  : 0,
              whistleStartedAtMs:
                typeof saved.timer.whistleStartedAtMs === "number" &&
                Number.isFinite(saved.timer.whistleStartedAtMs)
                  ? saved.timer.whistleStartedAtMs
                  : null,
              texture:
                saved.timer.texture === "firm" || saved.timer.texture === "soft"
                  ? saved.timer.texture
                  : "standard"
            };
          }
        }
      }
      const modePref = localStorage.getItem(INPUT_MODE_PREF_KEY);
      if (isValidInputMode(modePref)) {
        state.inputMode = modePref;
      }
      const tweaksPref = localStorage.getItem(TWEAKS_PREF_KEY);
      if (tweaksPref) {
        state.tweaks = {
          ...state.tweaks,
          ...sanitizeTweaksObject(JSON.parse(tweaksPref))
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
          texture: state.texture,
          grainId: state.grainId,
          inputMode: state.inputMode,
          cups: state.cups,
          grams: state.grams,
          people: state.people,
          cupStandardId: state.cupStandardId,
          theme: state.theme,
          muted: state.muted,
          keepAwake: state.keepAwake,
          favorites: state.favorites,
          recentGrains: state.recentGrains,
          favoritesOnly: state.favoritesOnly,
          notes: state.notes,
          tweaks: state.tweaks,
          timer: state.timer
        })
      );
    } catch {
      // Ignore quota / privacy mode failures
    }
  }

  /* -------------------- Localization (i18n) -------------------- */

  function isSupportedLocale(code) {
    return SUPPORTED_LOCALES.some((l) => l.code === code);
  }

  function getLocaleMeta(code) {
    return SUPPORTED_LOCALES.find((l) => l.code === code) || SUPPORTED_LOCALES[0];
  }

  function detectInitialLocale() {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved && isSupportedLocale(saved)) return saved;
    } catch {
      // Ignore storage access errors
    }
    try {
      const navLang =
        (typeof navigator !== "undefined" &&
          (navigator.language || (Array.isArray(navigator.languages) && navigator.languages[0]))) ||
        "";
      const prefix = String(navLang).toLowerCase().split(/[-_]/)[0];
      if (prefix && isSupportedLocale(prefix)) return prefix;
    } catch {
      // Ignore navigator errors
    }
    return "en";
  }

  function formatI18nTemplate(template, vars) {
    if (!vars || typeof template !== "string") return template;
    return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key) =>
      Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : `{${key}}`
    );
  }

  function tOpt(key, fallback, vars = null) {
    const active = i18nCache.get(currentLocale);
    const en = i18nCache.get("en");
    let raw = null;
    if (active && Object.prototype.hasOwnProperty.call(active, key) && active[key] !== "") {
      raw = active[key];
    } else if (en && Object.prototype.hasOwnProperty.call(en, key) && en[key] !== "") {
      raw = en[key];
    } else {
      raw = fallback;
    }
    return vars ? formatI18nTemplate(String(raw), vars) : String(raw);
  }

  function t(key, vars = null) {
    return tOpt(key, key, vars);
  }

  function isValidLocaleDict(json) {
    return Boolean(
      json &&
        typeof json === "object" &&
        !Array.isArray(json) &&
        typeof json["meta.locale"] === "string" &&
        typeof json["header.tagline"] === "string"
    );
  }

  async function loadLocaleDict(code) {
    if (!isSupportedLocale(code)) return null;
    if (i18nCache.has(code)) return i18nCache.get(code);
    if (typeof fetch !== "function") return null;
    try {
      const res = await fetch(`./data/i18n/${code}.json`);
      if (!res || !res.ok || typeof res.json !== "function") return null;
      const dict = await res.json();
      if (!isValidLocaleDict(dict)) return null;
      i18nCache.set(code, dict);
      return dict;
    } catch {
      return null;
    }
  }

  function applyStaticTranslations() {
    if (document && document.documentElement) {
      document.documentElement.lang = currentLocale;
      if (typeof document.documentElement.setAttribute === "function") {
        document.documentElement.setAttribute("lang", currentLocale);
      }
    }
    const meta = getLocaleMeta(currentLocale);
    if (el.langToggleLabel) el.langToggleLabel.textContent = meta.shortLabel;
    if (el.langToggleBtn) {
      const langAria = tOpt("header.langAria", "Change language");
      el.langToggleBtn.setAttribute("aria-label", langAria);
      el.langToggleBtn.title = langAria;
    }
    if (document && typeof document.querySelectorAll === "function") {
      document.querySelectorAll("[data-i18n]").forEach((node) => {
        const key = node.getAttribute("data-i18n");
        if (!key) return;
        const val = tOpt(key, node.textContent);
        if (val !== null) node.textContent = val;
      });
      document.querySelectorAll("[data-i18n-aria-label]").forEach((node) => {
        const key = node.getAttribute("data-i18n-aria-label");
        if (!key) return;
        node.setAttribute("aria-label", tOpt(key, node.getAttribute("aria-label") || ""));
      });
      document.querySelectorAll("[data-i18n-title]").forEach((node) => {
        const key = node.getAttribute("data-i18n-title");
        if (!key) return;
        node.setAttribute("title", tOpt(key, node.getAttribute("title") || ""));
      });
      document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
        const key = node.getAttribute("data-i18n-placeholder");
        if (!key) return;
        node.setAttribute("placeholder", tOpt(key, node.getAttribute("placeholder") || ""));
      });
    }
    updateThemeToggleLabel();
  }

  async function setLocale(code, { persist = true, reRender = true } = {}) {
    const target = isSupportedLocale(code) ? code : "en";
    if (target !== "en") {
      await loadLocaleDict("en");
    }
    const loaded = await loadLocaleDict(target);
    currentLocale = loaded || target === "en" ? target : "en";
    state.lang = currentLocale;
    if (persist) {
      try {
        localStorage.setItem(LANG_STORAGE_KEY, currentLocale);
      } catch {
        // Ignore quota / privacy mode errors
      }
    }
    applyStaticTranslations();
    if (reRender) {
      renderMindfulQuote(lastQuoteIndex >= 0 ? lastQuoteIndex : undefined);
      if (state.data) {
        renderAll();
        if (isSetupsModalOpen()) {
          renderSetupsModal();
        }
        if (el.infoModal && !el.infoModal.hidden && activeInfoTopic) {
          renderInfoModalContent(activeInfoTopic);
        }
      }
      renderLangPicker();
      notifChannelReady = false;
      resyncActiveNotificationsForLocale();
    }
  }

  // Domain translation helpers (fall back cleanly to data/grains.json English values)
  function isValidTexture(value) {
    return value === "firm" || value === "standard" || value === "soft";
  }
  function normalizeTexture(value) {
    return isValidTexture(value) ? value : "standard";
  }
  function trTextureLabel(texture) {
    const mode = normalizeTexture(texture);
    if (mode === "firm") return tOpt("texture.firm", "Firm");
    if (mode === "soft") return tOpt("texture.soft", "Soft");
    return tOpt("texture.standard", "Standard");
  }
  function trGrainName(grain) {
    if (!grain) return "";
    if (grain.isCustom) return grain.name || "";
    if (grain.isBatter && typeof grain.id === "string" && grain.id.startsWith("batter:")) {
      return tOpt(`batter.${grain.id.slice("batter:".length)}.name`, grain.name);
    }
    return tOpt(`grain.${grain.id}.name`, grain.name);
  }
  function trGrainSubtitle(grain) {
    if (!grain) return "";
    if (grain.isCustom) return grain.subtitle || tOpt("custom.subtitle", "Custom variety");
    if (grain.isBatter && typeof grain.id === "string" && grain.id.startsWith("batter:")) {
      return tOpt(`batter.${grain.id.slice("batter:".length)}.subtitle`, grain.subtitle || "");
    }
    return tOpt(`grain.${grain.id}.subtitle`, grain.subtitle);
  }
  function trGrainSoakNote(grain) {
    if (!grain) return "";
    if (grain.isCustom) return grain.soakNote || "";
    return tOpt(`grain.${grain.id}.soakNote`, grain.soakNote);
  }
  function trGrainTextureNote(grain) {
    if (!grain) return "";
    if (grain.isCustom) return grain.textureNote || "";
    return tOpt(`grain.${grain.id}.textureNote`, grain.textureNote);
  }
  function getBuiltInRajmaGrain() {
    if (!state.data || !Array.isArray(state.data.grains)) return null;
    return state.data.grains.find((g) => g && g.id === RAJMA_ID) || null;
  }
  function trGrainSafetyNote(grain) {
    if (!grain) return "";
    if (grain.isCustom) {
      if (isRajmaGrain(grain)) {
        const builtIn = getBuiltInRajmaGrain();
        const fallback = grain.safetyNote || (builtIn && builtIn.safetyNote) || "";
        return tOpt(`grain.${RAJMA_ID}.safetyNote`, fallback);
      }
      return grain.safetyNote || "";
    }
    if (!grain.safetyNote) return "";
    return tOpt(`grain.${grain.id}.safetyNote`, grain.safetyNote);
  }
  function trGrainWhistles(grain, vesselId, fallback) {
    if (!grain || !fallback) return fallback;
    if (grain.isCustom) return fallback;
    return tOpt(`grain.${grain.id}.whistles.${vesselId}`, fallback);
  }
  function trGrainTip(grain, vesselId, fallback) {
    if (!grain || !fallback) return fallback;
    if (grain.isCustom) return fallback;
    return tOpt(`grain.${grain.id}.tip.${vesselId}`, fallback);
  }
  function trVesselLabel(vessel) {
    return vessel ? tOpt(`vessel.${vessel.id}.label`, vessel.label) : "";
  }
  function trVesselFullLabel(vessel) {
    return vessel ? tOpt(`vessel.${vessel.id}.fullLabel`, vessel.fullLabel) : "";
  }
  function trVesselStage(vessel, idx) {
    if (!vessel || !Array.isArray(vessel.stageLabels)) return "";
    return tOpt(`vessel.${vessel.id}.stage${idx}`, vessel.stageLabels[idx] || "");
  }
  function trVesselHint(vessel, idx) {
    if (!vessel || !Array.isArray(vessel.stageHints)) return "";
    return tOpt(`vessel.${vessel.id}.hint${idx}`, vessel.stageHints[idx] || "");
  }
  function trVesselSafetyNote(vessel) {
    return vessel && vessel.safetyNote
      ? tOpt(`vessel.${vessel.id}.safetyNote`, vessel.safetyNote)
      : "";
  }
  function trCupLabel(std) {
    return std ? tOpt(`cup.${std.id}.label`, std.pillLabel || std.label) : "";
  }
  function trCupSublabel(std) {
    return std ? tOpt(`cup.${std.id}.sublabel`, std.sublabel || "") : "";
  }
  function trCupFullLabel(std) {
    return std ? tOpt(`cup.${std.id}.fullLabel`, std.fullLabel || std.label) : "";
  }
  function trRegionLabel(region) {
    if (!region) return "";
    if (region === "Custom") return tOpt("custom.badge", "Custom");
    return typeof region === "string"
      ? tOpt(`region.${region}`, region)
      : tOpt(`region.${region.id}`, region.label);
  }
  function trCategoryLabel(cat) {
    if (!cat) return "";
    if (cat === "custom") return tOpt("custom.badge", "Custom");
    return typeof cat === "string"
      ? tOpt(`category.${cat}`, getCategoryLabel(cat))
      : tOpt(`category.${cat.id}`, cat.label);
  }
  function trBatterName(batter) {
    return batter ? tOpt(`batter.${batter.id}.name`, batter.name) : "";
  }
  function trBatterSubtitle(batter) {
    return batter ? tOpt(`batter.${batter.id}.subtitle`, batter.subtitle || "") : "";
  }
  function trBatterGrindCue(batter) {
    return batter ? tOpt(`batter.${batter.id}.grindCue`, batter.grindCue || "") : "";
  }
  function trBatterSafetyNote(batter) {
    return batter ? tOpt(`batter.${batter.id}.safetyNote`, batter.safetyNote || "") : "";
  }
  function trBatterRatioLabel(batter, grinder) {
    if (!batter) return "";
    if (batter.supportsGrinderToggle && batter.ratioLabels) {
      const g = grinder && batter.ratioLabels[grinder] ? grinder : (batter.defaultGrinder || "wet_grinder");
      return tOpt(`batter.${batter.id}.ratioLabel.${g}`, batter.ratioLabels[g] || "");
    }
    return tOpt(`batter.${batter.id}.ratioLabel`, batter.ratioLabel || "");
  }
  function trBatterStageHint(batter, idx) {
    if (!batter) return "";
    const fallback = (Array.isArray(batter.stageHints) && batter.stageHints[idx]) || "";
    return tOpt(`batter.${batter.id}.stageHint.${idx}`, fallback);
  }
  function trBatterIngredientName(ing) {
    if (!ing) return "";
    return tOpt(`batter.ing.${ing.id}`, ing.name);
  }
  function trBatterIngredientNote(batter, ing, grinder) {
    if (!batter || !ing || !ing.note) return "";
    if (batter.supportsGrinderToggle && grinder) {
      const profileKey = `batter.${batter.id}.ingNote.${ing.id}.${grinder}`;
      const dict = i18nCache.get(currentLocale);
      if (dict && typeof dict[profileKey] === "string" && dict[profileKey].trim()) {
        return dict[profileKey];
      }
      return ing.note;
    }
    return tOpt(`batter.${batter.id}.ingNote.${ing.id}`, ing.note);
  }
  function trBatterTip(idx, fallback) {
    return tOpt(`batter.tip.${idx}`, fallback);
  }
  function trBatterYieldUnit(batter, count) {
    if (!batter || !batter.nutrition) return tOpt("batter.yieldPieces", "pieces");
    if (count === 1) {
      return tOpt(
        `batter.${batter.id}.yieldUnitSingular`,
        batter.nutrition.yieldUnitSingular || batter.nutrition.yieldUnit || "piece"
      );
    }
    return tOpt(`batter.${batter.id}.yieldUnit`, batter.nutrition.yieldUnit || "pieces");
  }
  function trBatterStageLabel(batter, idx) {
    if (idx === 0) return tOpt("batter.stageSoak", "Soak");
    if (idx === 1) return tOpt("batter.stageGrind", "Grind");
    return batter && batter.fermented
      ? tOpt("batter.stageFerment", "Ferment")
      : tOpt("batter.stageRest", "Rest");
  }
  function trBatterGrinderLabel(grinder) {
    return grinder === "mixer"
      ? tOpt("batter.mixer", "Mixer")
      : tOpt("batter.wetGrinder", "Wet Grinder");
  }
  function trBatterRoomTempLabel(temp) {
    if (temp === "warm") return `${tOpt("batter.tempWarm", "Warm")} ~30°C`;
    if (temp === "cool") return `${tOpt("batter.tempCool", "Cool")} ~20°C`;
    return `${tOpt("batter.tempMild", "Mild")} ~25°C`;
  }

  /* -------------------- Theme & Audio -------------------- */

  function isMatrixTheme() {
    return state.theme === "matrix";
  }

  function getResolvedIsDark() {
    const prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    return state.theme === "dark" || (state.theme === "auto" && prefersDark);
  }

  function getNextTheme() {
    if (state.theme === "matrix") return "light";
    if (state.theme === "dark") return "matrix";
    if (state.theme === "light") return "dark";
    return getResolvedIsDark() ? "matrix" : "dark";
  }

  function updateThemeToggleLabel() {
    if (!el.themeToggle) return;
    const next = getNextTheme();
    const label =
      next === "matrix"
        ? tOpt("theme.toMatrix", "Switch to AMOLED Dot theme")
        : next === "dark"
          ? tOpt("theme.toDark", "Switch to dark theme")
          : tOpt("theme.toLight", "Switch to light theme");
    el.themeToggle.setAttribute("aria-label", label);
    el.themeToggle.title = label;
  }

  function updateThemeColorMeta() {
    if (!document || typeof document.querySelectorAll !== "function") return;
    const metas = document.querySelectorAll('meta[name="theme-color"]');
    if (!metas || !metas.length) return;
    const explicitColor =
      state.theme === "matrix"
        ? "#000000"
        : state.theme === "dark"
          ? "#111613"
          : state.theme === "light"
            ? "#F7F9F6"
            : null;
    metas.forEach((meta) => {
      if (explicitColor) {
        meta.setAttribute("content", explicitColor);
      } else {
        const media = meta.getAttribute("media") || "";
        meta.setAttribute("content", media.includes("dark") ? "#111613" : "#F7F9F6");
      }
    });
  }

  function applyTheme() {
    if (state.theme === "light" || state.theme === "dark" || state.theme === "matrix") {
      document.documentElement.setAttribute("data-theme", state.theme);
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    updateThemeColorMeta();
    updateThemeToggleLabel();
  }

  function toggleTheme() {
    state.theme = getNextTheme();
    applyTheme();
    if (state.data) {
      updateTimerDisplay();
    }
    saveState();
  }

  function announce(message, { assertive = false } = {}) {
    if (!message) return;
    const text = String(message).trim();
    if (!text) return;
    const region = assertive ? el.srAssertiveAnnouncer : el.srAnnouncer;
    if (!region) return;
    if (assertive) {
      window.clearTimeout(assertiveAnnounceTimerId);
      region.textContent = "";
      assertiveAnnounceTimerId = window.setTimeout(() => {
        region.textContent = text;
      }, 20);
    } else {
      window.clearTimeout(announceTimerId);
      region.textContent = "";
      announceTimerId = window.setTimeout(() => {
        region.textContent = text;
      }, 20);
    }
  }

  function buildScalerAnnouncementText(limitNote = "") {
    const grain = getGrainById(state.grainId);
    if (!grain) return limitNote;
    const vesselMeta = getVesselMeta(state.vessel);
    const vesselData = grain.vessels[state.vessel];
    const cupStandard = getCupStandard(state.cupStandardId);
    const grainName = trGrainName(grain);
    const vesselLabel = trVesselLabel(vesselMeta);
    const dryDisplay = formatDryGrainCups(state.cups);
    const dryUnit =
      dryDisplay.unit === "cup"
        ? tOpt("setup.cupSingular", "cup")
        : tOpt("setup.cupPlural", "cups");
    const dryText = `${dryDisplay.value} ${dryUnit}`;
    const waterCups = state.cups * vesselData.waterRatio;
    const waterDisplay = formatWaterMeasurement(waterCups, cupStandard.ml);
    const waterUnit =
      waterDisplay.heroUnit === "cup"
        ? tOpt("setup.cupSingular", "cup")
        : waterDisplay.heroUnit === "cups"
          ? tOpt("setup.cupPlural", "cups")
          : waterDisplay.heroUnit;
    const parts = [];
    if (limitNote) parts.push(limitNote);
    parts.push(
      tOpt("scaler.announceMain", `${dryText} of ${grainName}, ${vesselLabel}.`, {
        dry: dryText,
        grain: grainName,
        vessel: vesselLabel
      })
    );
    parts.push(
      tOpt(
        "scaler.announceWater",
        `Water needed: ${waterDisplay.heroValue} ${waterUnit} (${waterDisplay.secondaryText}).`,
        {
          value: waterDisplay.heroValue,
          unit: waterUnit,
          secondary: waterDisplay.secondaryText
        }
      )
    );
    if (!isTimerEngaged() && isUnvalidatedRajmaPreset(grain, state.vessel)) {
      parts.push(tOpt("scaler.announceRajma", "Not validated for dried Rajma. Use Open Pot."));
    }
    return parts.join(" ");
  }

  function scheduleScalerAnnouncement(limitNote = "") {
    window.clearTimeout(scalerAnnounceTimeoutId);
    const delay = limitNote ? 40 : 220;
    scalerAnnounceTimeoutId = window.setTimeout(() => {
      announce(buildScalerAnnouncementText(limitNote));
    }, delay);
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

  /* -------------------- Native Alarms, Wake Lock & Haptics -------------------- */

  function isNativePlatform() {
    return Boolean(
      window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === "function" &&
        window.Capacitor.isNativePlatform()
    );
  }

  function getLocalNotificationsPlugin() {
    if (!isNativePlatform()) return null;
    return (window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications) || null;
  }

  function getLiveTimerPlugin() {
    if (!isNativePlatform()) return null;
    return (window.Capacitor.Plugins && window.Capacitor.Plugins.LiveTimer) || null;
  }

  function hasLiveTimerPlugin() {
    const plugin = getLiveTimerPlugin();
    return Boolean(plugin && typeof plugin.start === "function");
  }

  function getAppPlugin() {
    if (!isNativePlatform()) return null;
    return (window.Capacitor.Plugins && window.Capacitor.Plugins.App) || null;
  }

  const RAJMA_ID = "rajma-kidney-beans";
  // English + localized Rajma / kidney bean names from data/i18n/*.json
  const RAJMA_NAME_PATTERNS = [
    "rajma",
    "rajmah",
    "kidney bean",
    "राजमा",
    "किडनी बीन्स",
    "किडनी बीन",
    "ラジマ",
    "赤いんげん豆",
    "キドニービーンズ",
    "キドニービーン",
    "ರಾಜ್ಮಾ",
    "ಕಿಡ್ನಿ ಬೀನ್ಸ್",
    "ಕಿಡ್ನಿ ಬೀನ್",
    "രാജ്മ",
    "കിഡ്നി ബീൻസ്",
    "കിഡ്നി ബീൻ",
    "ராஜ்மா",
    "கிட்னி பீன்ஸ்",
    "கிட்னி பீன்",
    "రాజ్మా",
    "కిడ్నీ బీన్స్",
    "కిడ్నీ బీన్"
  ];
  const PRESSURE_RELEASE_DONE_MSG =
    "Release timer ended. Do not open until pressure has fully dropped, as indicated by your cooker.";

  function normalizeRajmaSearchText(value) {
    return String(value || "")
      .normalize("NFC")
      .toLowerCase()
      .replace(/[\s\u00a0]+/g, " ")
      .trim();
  }

  function isRajmaGrain(grain) {
    if (!grain) return false;
    if (grain.id === RAJMA_ID) return true;
    if (!grain.isCustom) return false;
    const normalized = normalizeRajmaSearchText(grain.name);
    if (!normalized) return false;
    return RAJMA_NAME_PATTERNS.some((pattern) =>
      normalized.includes(normalizeRajmaSearchText(pattern))
    );
  }

  function isPressureVessel(vesselId) {
    return vesselId === "pressure_cooker" || vesselId === "instant_pot";
  }

  function isUnvalidatedRajmaPreset(grain, vesselId) {
    return Boolean(isRajmaGrain(grain) && vesselId !== "open_pot");
  }

  function getFormattedQuoteLine(forcedIndex) {
    if (!MINDFUL_QUOTES || MINDFUL_QUOTES.length === 0) return "";
    const index =
      typeof forcedIndex === "number" && forcedIndex >= 0 && forcedIndex < MINDFUL_QUOTES.length
        ? forcedIndex
        : lastQuoteIndex >= 0 && lastQuoteIndex < MINDFUL_QUOTES.length
          ? lastQuoteIndex
          : Math.floor(Math.random() * MINDFUL_QUOTES.length);
    const quote = MINDFUL_QUOTES[index] || MINDFUL_QUOTES[0];
    const text = `“${tOpt(`quote.${index}`, quote.text)}”`;
    return quote.author ? `${text} — ${tOpt(`quote.${index}.author`, quote.author)}` : text;
  }

  function getStageCompletionCopy(grain, vessel, stageIndex) {
    const vesselId = vessel && vessel.id ? vessel.id : "pressure_cooker";
    const grainName = grain ? trGrainName(grain) : "Timer";
    if (grain && grain.isBatter) {
      const doneQuote = getFormattedQuoteLine();
      const dismissLbl = tOpt("cm.dismissAlarm", "Dismiss Alarm");
      if (stageIndex === 0) {
        const headline = tOpt("batter.soakCompleteHeadline", "Soak complete — ready to grind");
        const startNext = tOpt("batter.startGrind", "Start Grind");
        return {
          headline,
          alarmTitle: `${grainName} · ${headline}`,
          alarmBody: tOpt("batter.soakAlarmBody", "Drain and transfer to your grinder, then tap Start Grind."),
          bannerSubtitleMuted: tOpt("batter.soakBannerMuted", "Sound muted — drain and get ready to grind."),
          bannerSubtitleRinging: tOpt("batter.soakBannerRinging", "Alarm ringing — drain and tap Start Grind."),
          hintText: `${headline}. ${startNext}.`,
          primaryActionLabel: startNext,
          alarmPrimaryLabel: startNext
        };
      }
      if (stageIndex === 1 && !grain.skipFinalStage) {
        const headline = grain.fermented
          ? tOpt("batter.grindCompleteFerment", "Grind complete — ready to ferment")
          : tOpt("batter.grindCompleteRest", "Grind complete — ready to rest");
        const startNext = grain.fermented
          ? tOpt("batter.startFerment", "Start Ferment")
          : tOpt("batter.startRest", "Start Rest");
        return {
          headline,
          alarmTitle: `${grainName} · ${headline}`,
          alarmBody: grain.fermented
            ? tOpt("batter.grindAlarmFerment", "Cover batter with ample headroom, then tap Start Ferment.")
            : tOpt("batter.grindAlarmRest", "Cover batter and tap Start Rest."),
          bannerSubtitleMuted: grain.fermented
            ? tOpt("batter.grindMutedFerment", "Sound muted — cover batter and start fermenting.")
            : tOpt("batter.grindMutedRest", "Sound muted — cover batter and start resting."),
          bannerSubtitleRinging: grain.fermented
            ? tOpt("batter.grindRingingFerment", "Alarm ringing — tap Start Ferment.")
            : tOpt("batter.grindRingingRest", "Alarm ringing — tap Start Rest."),
          hintText: `${headline}. ${startNext}.`,
          primaryActionLabel: startNext,
          alarmPrimaryLabel: startNext
        };
      }
      const readyPrefix = tOpt("batter.readyPrefix", "Batter ready");
      const readyHeadline = `${readyPrefix} — ${grainName}`;
      return {
        headline: readyHeadline,
        alarmTitle: readyHeadline,
        alarmBody: doneQuote ? `${readyHeadline}\n${doneQuote}` : readyHeadline,
        bannerSubtitleMuted: readyHeadline,
        bannerSubtitleRinging: readyHeadline,
        hintText: readyHeadline,
        primaryActionLabel: dismissLbl,
        alarmPrimaryLabel: dismissLbl
      };
    }
    const nextLabel = stageIndex < 2 && vessel ? trVesselStage(vessel, stageIndex + 1) : null;
    const releaseDoneMsg = tOpt("cm.pressureReleaseDone", PRESSURE_RELEASE_DONE_MSG);
    if (stageIndex === 0) {
      const headline = tOpt("cm.soakCompleteHeadline", "Soak complete — ready to cook");
      const startNext = nextLabel ? tOpt("cm.startStage", `Start ${nextLabel}`, { stage: nextLabel }) : "Start Next";
      return {
        headline,
        alarmTitle: tOpt("notif.alarmTitleTemplate", `${grainName} · ${headline}`, {
          grain: grainName,
          headline
        }),
        alarmBody: nextLabel
          ? tOpt("notif.soakAlarmBody", `Drain and transfer to pot, then tap to start ${nextLabel}.`, { next: nextLabel })
          : tOpt("notif.soakAlarmBodyNoNext", "Drain and get ready to cook."),
        bannerSubtitleMuted: nextLabel
          ? tOpt("notif.soakBannerMuted", `Sound muted — drain and get ready for ${nextLabel}.`, { next: nextLabel })
          : tOpt("notif.soakAlarmBodyNoNext", "Sound muted — ready to cook."),
        bannerSubtitleRinging: nextLabel
          ? tOpt("notif.soakBannerRinging", `Alarm ringing — drain and get ready, then start ${nextLabel}.`, { next: nextLabel })
          : tOpt("notif.soakAlarmBodyNoNext", "Alarm ringing — ready to cook."),
        hintText: nextLabel
          ? tOpt("notif.soakHint", `${headline}. Tap ${startNext}.`, { headline, action: startNext })
          : headline,
        primaryActionLabel: startNext,
        alarmPrimaryLabel: nextLabel ? startNext : tOpt("cm.dismissAlarm", "Dismiss Alarm")
      };
    }
    if (stageIndex === 1) {
      if (vesselId === "rice_cooker") {
        const headline = tOpt("cm.cookCompleteSteam", "Cook complete — let it steam & rest");
        const startRest = tOpt("cm.startSteamRest", "Start steam & rest");
        return {
          headline,
          alarmTitle: tOpt("notif.alarmTitleTemplate", `${grainName} · ${headline}`, {
            grain: grainName,
            headline
          }),
          alarmBody: tOpt("notif.riceAlarmBody", "Keep lid closed on Warm, then tap to start Steam & Rest."),
          bannerSubtitleMuted: tOpt("notif.riceBannerMuted", "Sound muted — keep lid closed and let it steam & rest."),
          bannerSubtitleRinging: tOpt("notif.riceBannerRinging", "Alarm ringing — keep lid closed, then start Steam & Rest."),
          hintText: headline,
          primaryActionLabel: startRest,
          alarmPrimaryLabel: startRest
        };
      }
      if (vesselId === "open_pot") {
        const headline = tOpt("cm.simmerDoneRest", "Simmer done — turn off heat and rest covered");
        const startRest = tOpt("cm.startSteamRest", "Start steam & rest");
        return {
          headline,
          alarmTitle: tOpt("notif.alarmTitleTemplate", `${grainName} · ${headline}`, {
            grain: grainName,
            headline
          }),
          alarmBody: tOpt("notif.openPotAlarmBody", "Turn off heat, keep the pot covered, and tap to start Steam & Rest."),
          bannerSubtitleMuted: tOpt("notif.openPotBannerMuted", "Sound muted — turn off heat and rest covered."),
          bannerSubtitleRinging: tOpt("notif.openPotBannerRinging", "Alarm ringing — turn off heat, keep covered, and start Steam & Rest."),
          hintText: tOpt(
            "notif.openPotHint",
            "Simmer done — turn off heat, keep covered, and tap Start steam & rest."
          ),
          primaryActionLabel: startRest,
          alarmPrimaryLabel: startRest
        };
      }
      if (vesselId === "instant_pot") {
        const headline = tOpt("cm.pressureCookDone", "Pressure cook done — start release");
        const startRel = tOpt("cm.startRelease", "Start release");
        return {
          headline,
          alarmTitle: tOpt("notif.alarmTitleTemplate", `${grainName} · ${headline}`, {
            grain: grainName,
            headline
          }),
          alarmBody: tOpt("notif.instantPotAlarmBody", "Let pressure release using your model’s approved method before opening."),
          bannerSubtitleMuted: tOpt("notif.instantPotBannerMuted", "Sound muted — keep valve sealed and let pressure release."),
          bannerSubtitleRinging: tOpt("notif.instantPotBannerRinging", "Alarm ringing — start natural release countdown."),
          hintText: headline,
          primaryActionLabel: startRel,
          alarmPrimaryLabel: startRel
        };
      }
      const releaseAction = nextLabel
        ? tOpt("cm.heatOffStartRelease", "Heat is off · Start release")
        : tOpt("notif.heatOff", "Heat is off");
      const headline = tOpt("cm.timesUpHeatOff", "Time’s up — turn off heat");
      return {
        headline,
        alarmTitle: tOpt("notif.alarmTitleTemplate", `${grainName} · ${headline}`, {
          grain: grainName,
          headline
        }),
        alarmBody: nextLabel
          ? tOpt("notif.pressureAlarmBody", `Turn off heat and tap to start ${nextLabel}.`, { next: nextLabel })
          : tOpt("notif.pressureAlarmBodyNoNext", "Turn off heat immediately."),
        bannerSubtitleMuted: tOpt("notif.pressureBannerMuted", "Sound muted — turn off heat before starting release."),
        bannerSubtitleRinging: tOpt("notif.pressureBannerRinging", "Alarm ringing — turn off heat, then tap below."),
        hintText: nextLabel
          ? `${headline} · ${releaseAction}`
          : headline,
        primaryActionLabel: releaseAction,
        alarmPrimaryLabel: releaseAction
      };
    }
    const doneQuote = getFormattedQuoteLine();
    if (isPressureVessel(vesselId)) {
      const dismissLbl = tOpt("cm.dismissAlarm", "Dismiss Alarm");
      const releaseEnded = tOpt("cm.releaseEnded", "Release timer ended");
      return {
        headline: releaseDoneMsg,
        alarmTitle: tOpt("notif.alarmTitleTemplate", `${grainName} · ${releaseEnded}`, {
          grain: grainName,
          headline: releaseEnded
        }),
        alarmBody: doneQuote ? `${releaseDoneMsg}\n${doneQuote}` : releaseDoneMsg,
        bannerSubtitleMuted: tOpt("notif.releaseBannerMuted", `Sound muted. ${releaseDoneMsg}`, { msg: releaseDoneMsg }),
        bannerSubtitleRinging: releaseDoneMsg,
        hintText: releaseDoneMsg,
        primaryActionLabel: dismissLbl,
        alarmPrimaryLabel: dismissLbl
      };
    }
    const readyLbl = tOpt("cm.readyToServe", "Ready to serve");
    const dismissLbl = tOpt("cm.dismissAlarm", "Dismiss Alarm");
    const readyBodyBase = tOpt("notif.readyAlarmBody", "All stages done — tap to dismiss & fluff gently.");
    return {
      headline: readyLbl,
      alarmTitle: tOpt("notif.alarmTitleTemplate", `${grainName} · ${readyLbl}`, {
        grain: grainName,
        headline: readyLbl
      }),
      alarmBody: doneQuote ? `${readyBodyBase}\n${doneQuote}` : readyBodyBase,
      bannerSubtitleMuted: tOpt("notif.readyBannerMuted", "All stages complete (sound muted). Ready to serve."),
      bannerSubtitleRinging: tOpt("notif.readyBannerRinging", "Alarm ringing — fluff gently and serve."),
      hintText: `${readyLbl} — ${grainName}`,
      primaryActionLabel: dismissLbl,
      alarmPrimaryLabel: dismissLbl
    };
  }

  function buildLocalizedNotifPayload(grain, vessel, stageIndex) {
    const grainName = trGrainName(grain);
    const vesselLabel = trVesselLabel(vessel);
    const stageLabel =
      stageIndex === 0 && grain.soakOptional
        ? tOpt("cm.stageOptSoak", "Optional Soak")
        : trVesselStage(vessel, stageIndex) || tOpt("cm.stageNum", `Stage ${stageIndex + 1}`, { num: stageIndex + 1 });
    return {
      title: tOpt("notif.titleTemplate", `${grainName} · ${stageLabel}`, {
        grain: grainName,
        stage: stageLabel
      }),
      body: tOpt("notif.tapToReturn", `${vesselLabel} · Tap to return to timer`, {
        vessel: vesselLabel
      })
    };
  }

  function buildRemainingStages(grain, vessel, currentStageIndex) {
    if (!grain || !vessel || !vessel.id) return [];
    const durations = getStageDurationsMs(grain, vessel.id);
    const stages = [];
    for (let idx = currentStageIndex + 1; idx < durations.length; idx++) {
      const durationMs = Math.round(durations[idx] || 0);
      if (!Number.isFinite(durationMs) || durationMs <= 0) continue;
      const meta = buildLocalizedNotifPayload(grain, vessel, idx);
      const copy = getStageCompletionCopy(grain, vessel, idx);
      stages.push({
        stageIndex: idx,
        title: meta.title,
        body: meta.body,
        durationMs,
        alarmTitle: copy.alarmTitle,
        alarmBody: copy.alarmBody,
        nextActionLabel: idx < durations.length - 1 ? copy.alarmPrimaryLabel : "",
        completionHint: copy.hintText
      });
    }
    return stages;
  }

  function startLiveTimerNotification(
    endTimeMs,
    grain,
    vessel,
    stageIndex,
    { enableAlarm = !state.muted } = {}
  ) {
    const plugin = getLiveTimerPlugin();
    if (!plugin || typeof plugin.start !== "function" || !grain || !vessel) return;
    const roundedEndTimeMs = Math.round(endTimeMs);
    if (!roundedEndTimeMs || !Number.isFinite(roundedEndTimeMs) || roundedEndTimeMs <= Date.now()) {
      return;
    }
    const meta = buildLocalizedNotifPayload(grain, vessel, stageIndex);
    const copy = getStageCompletionCopy(grain, vessel, stageIndex);
    const remainingStages = buildRemainingStages(grain, vessel, stageIndex);
    const nextActionLabel = remainingStages.length > 0 ? copy.alarmPrimaryLabel : "";
    try {
      Promise.resolve(
        plugin.start({
          title: meta.title,
          body: meta.body,
          endTimeMs: roundedEndTimeMs,
          alarmTitle: copy.alarmTitle,
          alarmBody: copy.alarmBody,
          enableAlarm: Boolean(enableAlarm),
          currentStageIndex: stageIndex,
          nextActionLabel,
          dismissLabel: tOpt("notif.dismissAction", "Dismiss"),
          nextReadyPrefix: tOpt("notif.nextPrefix", "Next: "),
          nextReadyBody: tOpt("notif.tapToContinue", "Tap to open & continue"),
          remainingStages
        })
      )
        .then((res) => {
          if (res && typeof res.exactAlarm === "boolean") {
            exactAlarmDenied = Boolean(enableAlarm) && !res.exactAlarm;
            if (!exactAlarmDenied) exactAlarmNoticeDismissed = false;
            renderExactAlarmNotice();
          }
        })
        .catch((err) => {
          console.error("LiveTimer start failed:", err);
        });
    } catch (err) {
      console.error("LiveTimer start failed:", err);
    }
  }

  function resyncActiveNotificationsForLocale() {
    if (!state.data) return;
    const t = state.timer;
    if (!t || !t.grainId) return;
    const grain = getGrainById(t.grainId);
    const vessel = getVesselMeta(t.vessel || state.vessel);
    if (!grain || !vessel) return;

    if (t.running && t.endTimeMs && t.endTimeMs > Date.now()) {
      scheduleStageAlarm(t.endTimeMs, grain, vessel, t.stageIndex, { allowPrompt: false });
    } else if (!t.running && !hasLiveTimerPlugin()) {
      cancelTimerNotification();
    }
  }

  async function reconcileNativeTimerState({ allowStartLoop = true } = {}) {
    if (!state.data) return { synced: false, state: null };
    const plugin = getLiveTimerPlugin();
    if (!plugin || typeof plugin.getNativeState !== "function") {
      return { synced: false, state: null };
    }
    if (nativeSyncInFlight) {
      return nativeSyncInFlight;
    }

    const run = async () => {
      try {
        const native = await plugin.getNativeState();
        if (!native || typeof native !== "object" || typeof native.state !== "string") {
          return { synced: false, state: null };
        }

        const nativeState = native.state;
        const wasPendingSync = Boolean(native.pendingSync);
        const rawStageIndex = Number(native.stageIndex);
        const hasValidStageIndex =
          Number.isInteger(rawStageIndex) && rawStageIndex >= 0 && rawStageIndex <= 2;
        const nativeEndTimeMs = Number(native.endTimeMs) || 0;

        const t = state.timer;
        const grain = getGrainById(t.grainId || state.grainId);
        if (!grain) {
          return { synced: false, state: nativeState };
        }
        const vesselId =
          t.vessel && state.data.meta.vessels.some((v) => v.id === t.vessel)
            ? t.vessel
            : state.vessel;
        const durations = getStageDurationsMs(grain, vesselId);

        if (nativeState === "RUNNING") {
          if (!hasValidStageIndex || nativeEndTimeMs <= 0) {
            return { synced: false, state: nativeState };
          }
          const differs =
            rawStageIndex !== t.stageIndex ||
            !t.running ||
            !t.endTimeMs ||
            Math.abs(nativeEndTimeMs - t.endTimeMs) > 1500;
          if (!differs) {
            return { synced: false, state: nativeState, matchedRunning: true };
          }

          stopAlarmLoop();
          clearSkipConfirmation();
          cancelTimerNotification();

          t.grainId = grain.id;
          t.vessel = vesselId;
          t.stageIndex = rawStageIndex;
          t.durationMs = durations[rawStageIndex] || t.durationMs;
          t.completedStages = [rawStageIndex > 0, rawStageIndex > 1, false];
          t.allDone = false;
          t.alarmRinging = false;
          if (rawStageIndex !== 1 || vesselId !== "pressure_cooker") {
            t.whistleConfirmed = false;
          }

          const remaining = nativeEndTimeMs - Date.now();
          if (remaining > 0) {
            t.running = true;
            t.awaitingNext = false;
            t.endTimeMs = nativeEndTimeMs;
            t.remainingMs = remaining;
            if (allowStartLoop) {
              startTimerLoop();
            }
          } else {
            stopTimerLoop();
            t.running = false;
            t.endTimeMs = null;
            t.remainingMs = 0;
            t.completedStages[rawStageIndex] = true;
            t.awaitingNext = rawStageIndex < 2;
            t.allDone = rawStageIndex >= 2;
            t.alarmRinging = true;
            t.whistleConfirmed = false;
            if (!document.hidden && !state.muted) {
              startAlarmLoop();
            }
          }

          saveState();
          syncWakeLock();
          renderTimer();
          return { synced: true, state: nativeState };
        }

        if (nativeState === "RINGING") {
          if (!hasValidStageIndex) {
            return { synced: false, state: nativeState };
          }
          const needsSync =
            wasPendingSync ||
            rawStageIndex !== t.stageIndex ||
            t.running ||
            !t.alarmRinging;
          if (!needsSync) {
            return { synced: false, state: nativeState };
          }

          stopTimerLoop();
          clearSkipConfirmation();
          cancelTimerNotification();

          t.grainId = grain.id;
          t.vessel = vesselId;
          t.stageIndex = rawStageIndex;
          t.durationMs = durations[rawStageIndex] || t.durationMs;
          t.completedStages = [rawStageIndex >= 0, rawStageIndex >= 1, rawStageIndex >= 2];
          t.running = false;
          t.endTimeMs = null;
          t.remainingMs = 0;
          t.awaitingNext = rawStageIndex < 2;
          t.allDone = rawStageIndex >= 2;
          t.alarmRinging = true;
          t.whistleConfirmed = false;
          if (!document.hidden && !state.muted) {
            startAlarmLoop();
          }

          saveState();
          syncWakeLock();
          renderTimer();
          return { synced: true, state: nativeState };
        }

        if (nativeState === "NEXT_READY") {
          const targetIdx = hasValidStageIndex ? rawStageIndex : t.stageIndex;
          if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx > 2) {
            return { synced: false, state: nativeState };
          }
          const expectedAwaitingNext = targetIdx < 2;
          const needsSync =
            wasPendingSync ||
            t.alarmRinging ||
            t.running ||
            targetIdx !== t.stageIndex ||
            t.awaitingNext !== expectedAwaitingNext ||
            t.allDone !== !expectedAwaitingNext;
          if (!needsSync) {
            return { synced: false, state: nativeState };
          }

          stopTimerLoop();
          stopAlarmLoop();
          clearSkipConfirmation();
          cancelTimerNotification();

          t.grainId = grain.id;
          t.vessel = vesselId;
          t.stageIndex = targetIdx;
          t.durationMs = durations[targetIdx] || t.durationMs;
          t.completedStages = [targetIdx >= 0, targetIdx >= 1, targetIdx >= 2];
          t.running = false;
          t.endTimeMs = null;
          t.remainingMs = 0;
          t.awaitingNext = expectedAwaitingNext;
          t.allDone = !expectedAwaitingNext;
          t.alarmRinging = false;
          t.whistleConfirmed = false;

          saveState();
          syncWakeLock();
          renderTimer();
          return { synced: true, state: nativeState };
        }

        if (nativeState === "IDLE") {
          const shouldClear =
            t.alarmRinging ||
            (wasPendingSync && (t.running || t.awaitingNext || t.allDone));
          if (!shouldClear) {
            return { synced: false, state: nativeState };
          }

          stopTimerLoop();
          stopAlarmLoop();
          clearSkipConfirmation();
          cancelTimerNotification();

          t.alarmRinging = false;
          t.running = false;
          t.endTimeMs = null;
          t.whistleConfirmed = false;
          if (t.stageIndex >= 2 || t.allDone) {
            t.completedStages = [true, true, true];
            t.allDone = true;
            t.awaitingNext = false;
            t.remainingMs = 0;
          } else if (t.remainingMs <= 0) {
            t.remainingMs = durations[t.stageIndex] || 0;
          }

          saveState();
          syncWakeLock();
          renderTimer();
          return { synced: true, state: nativeState };
        }

        return { synced: false, state: nativeState };
      } catch (err) {
        console.warn("reconcileNativeTimerState failed:", err);
        return { synced: false, state: null };
      } finally {
        nativeSyncInFlight = null;
      }
    };

    nativeSyncInFlight = run();
    return nativeSyncInFlight;
  }

  function renderExactAlarmNotice() {
    if (!el.exactAlarmNotice) return;
    const show = hasLiveTimerPlugin() && exactAlarmDenied && !exactAlarmNoticeDismissed;
    el.exactAlarmNotice.hidden = !show;
  }

  async function refreshExactAlarmPermission() {
    const plugin = getLiveTimerPlugin();
    if (!plugin || typeof plugin.checkExactAlarmPermission !== "function") {
      exactAlarmDenied = false;
      renderExactAlarmNotice();
      return true;
    }
    try {
      const res = await plugin.checkExactAlarmPermission();
      const granted = !res || res.granted !== false;
      exactAlarmDenied = !granted;
      if (granted) {
        exactAlarmNoticeDismissed = false;
      }
      renderExactAlarmNotice();
      return granted;
    } catch (err) {
      console.warn("checkExactAlarmPermission failed:", err);
      return true;
    }
  }

  function openExactAlarmSettings() {
    const plugin = getLiveTimerPlugin();
    if (!plugin || typeof plugin.openExactAlarmSettings !== "function") return;
    try {
      Promise.resolve(plugin.openExactAlarmSettings()).catch((err) => {
        console.warn("openExactAlarmSettings failed:", err);
      });
    } catch (err) {
      console.warn("openExactAlarmSettings failed:", err);
    }
  }

  function renderFullScreenIntentNotice() {
    if (!el.fullScreenIntentNotice) return;
    const show =
      hasLiveTimerPlugin() &&
      !state.muted &&
      fullScreenIntentDenied &&
      !fullScreenIntentNoticeDismissed;
    el.fullScreenIntentNotice.hidden = !show;
  }

  async function refreshFullScreenIntentPermission() {
    const plugin = getLiveTimerPlugin();
    if (!plugin || typeof plugin.checkFullScreenIntentPermission !== "function") {
      fullScreenIntentDenied = false;
      renderFullScreenIntentNotice();
      return true;
    }
    try {
      const res = await plugin.checkFullScreenIntentPermission();
      const granted = !res || res.granted !== false;
      fullScreenIntentDenied = !granted;
      if (granted) {
        fullScreenIntentNoticeDismissed = false;
      }
      renderFullScreenIntentNotice();
      return granted;
    } catch (err) {
      console.warn("checkFullScreenIntentPermission failed:", err);
      return true;
    }
  }

  function openFullScreenIntentSettings() {
    const plugin = getLiveTimerPlugin();
    if (!plugin || typeof plugin.openFullScreenIntentSettings !== "function") return;
    try {
      Promise.resolve(plugin.openFullScreenIntentSettings()).catch((err) => {
        console.warn("openFullScreenIntentSettings failed:", err);
      });
    } catch (err) {
      console.warn("openFullScreenIntentSettings failed:", err);
    }
  }

  function getPreferencesPlugin() {
    if (!isNativePlatform()) return null;
    const plugin = window.Capacitor.Plugins && window.Capacitor.Plugins.Preferences;
    if (!plugin || typeof plugin.get !== "function" || typeof plugin.set !== "function") {
      return null;
    }
    return plugin;
  }

  async function loadNotesFromDurableStorage() {
    const prefs = getPreferencesPlugin();
    if (!prefs) return;
    try {
      const [notesRes, migratedRes] = await Promise.all([
        prefs.get({ key: NOTES_PREF_KEY }),
        prefs.get({ key: NOTES_MIGRATED_KEY })
      ]);

      let prefsNotes = {};
      if (notesRes && typeof notesRes.value === "string" && notesRes.value.trim()) {
        try {
          prefsNotes = sanitizeNotesObject(JSON.parse(notesRes.value));
        } catch {
          prefsNotes = {};
        }
      }

      const alreadyMigrated = Boolean(migratedRes && migratedRes.value === "true");
      const localNotes = sanitizeNotesObject(state.notes);

      if (!alreadyMigrated) {
        const merged = { ...prefsNotes, ...localNotes };
        state.notes = merged;
        await prefs.set({ key: NOTES_PREF_KEY, value: JSON.stringify(merged) });
        await prefs.set({ key: NOTES_MIGRATED_KEY, value: "true" });
        saveState();
      } else {
        state.notes = prefsNotes;
        saveState();
      }
    } catch (err) {
      console.error("Failed to load cooking tweaks from Preferences:", err);
    }
  }

  function persistNotesToDurableStorage(notesObj) {
    const prefs = getPreferencesPlugin();
    if (!prefs) return;
    const clean = sanitizeNotesObject(notesObj);
    try {
      Promise.resolve(
        prefs.set({ key: NOTES_PREF_KEY, value: JSON.stringify(clean) })
      ).catch((err) => {
        console.error("Failed to save cooking tweaks to Preferences:", err);
      });
    } catch (err) {
      console.error("Failed to save cooking tweaks to Preferences:", err);
    }
  }

  async function loadCupStandardFromDurableStorage() {
    const prefs = getPreferencesPlugin();
    if (!prefs) return;
    try {
      const res = await prefs.get({ key: CUP_STANDARD_PREF_KEY });
      if (res && typeof res.value === "string" && res.value.trim()) {
        state.cupStandardId = res.value.trim();
        saveState();
      } else if (state.cupStandardId) {
        await prefs.set({ key: CUP_STANDARD_PREF_KEY, value: state.cupStandardId });
      }
    } catch (err) {
      console.error("Failed to load cup standard from Preferences:", err);
    }
  }

  function persistCupStandardToDurableStorage(cupStandardId) {
    const prefs = getPreferencesPlugin();
    if (!prefs || typeof cupStandardId !== "string" || !cupStandardId.trim()) return;
    try {
      Promise.resolve(
        prefs.set({ key: CUP_STANDARD_PREF_KEY, value: cupStandardId.trim() })
      ).catch((err) => {
        console.error("Failed to save cup standard to Preferences:", err);
      });
    } catch (err) {
      console.error("Failed to save cup standard to Preferences:", err);
    }
  }

  async function loadCupsFromDurableStorage() {
    const prefs = getPreferencesPlugin();
    if (!prefs) return;
    try {
      const res = await prefs.get({ key: CUPS_PREF_KEY });
      if (res && typeof res.value === "string" && res.value.trim()) {
        const parsed = Number(res.value.trim());
        if (isValidCupAmount(parsed)) {
          state.cups = Math.round(parsed / CUP_STEP) * CUP_STEP;
          saveState();
        }
      } else if (isValidCupAmount(state.cups)) {
        await prefs.set({ key: CUPS_PREF_KEY, value: String(state.cups) });
      }
    } catch (err) {
      console.error("Failed to load cup amount from Preferences:", err);
    }
  }

  function persistCupsToDurableStorage(cups) {
    const prefs = getPreferencesPlugin();
    if (!prefs || !isValidCupAmount(cups)) return;
    try {
      Promise.resolve(
        prefs.set({ key: CUPS_PREF_KEY, value: String(cups) })
      ).catch((err) => {
        console.error("Failed to save cup amount to Preferences:", err);
      });
    } catch (err) {
      console.error("Failed to save cup amount to Preferences:", err);
    }
  }

  async function loadRecentGrainsFromDurableStorage() {
    const prefs = getPreferencesPlugin();
    if (!prefs) return;
    try {
      const res = await prefs.get({ key: RECENT_GRAINS_PREF_KEY });
      if (res && typeof res.value === "string" && res.value.trim()) {
        const parsed = sanitizeRecentGrains(JSON.parse(res.value));
        if (parsed.length > 0) {
          state.recentGrains = parsed;
          saveState();
        }
      } else if (state.recentGrains.length > 0) {
        await prefs.set({
          key: RECENT_GRAINS_PREF_KEY,
          value: JSON.stringify(state.recentGrains)
        });
      }
    } catch (err) {
      console.error("Failed to load recent grains from Preferences:", err);
    }
  }

  function persistRecentGrainsToDurableStorage(recentIds) {
    const prefs = getPreferencesPlugin();
    if (!prefs) return;
    const clean = sanitizeRecentGrains(recentIds);
    try {
      Promise.resolve(
        prefs.set({ key: RECENT_GRAINS_PREF_KEY, value: JSON.stringify(clean) })
      ).catch((err) => {
        console.error("Failed to save recent grains to Preferences:", err);
      });
    } catch (err) {
      console.error("Failed to save recent grains to Preferences:", err);
    }
  }

  function recordRecentGrain(grainId) {
    if (!grainId) return;
    state.recentGrains = sanitizeRecentGrains([grainId, ...state.recentGrains]);
    persistRecentGrainsToDurableStorage(state.recentGrains);
  }

  /* -------------------- My Cooking Setups -------------------- */

  function getTimerSessionState() {
    const t = state.timer;
    if (!t) return "idle";
    if (t.alarmRinging) return "alarm_ringing";
    if (t.running) return "running";
    if (t.awaitingNext) return "awaiting_next";
    if (t.allDone) return "completed_dismissed";
    if (t.durationMs > 0 && t.remainingMs < t.durationMs) return "paused";
    if (
      t.stageIndex > 0 ||
      (Array.isArray(t.completedStages) && t.completedStages.some(Boolean))
    ) {
      return "stage_skipped";
    }
    return "idle";
  }

  function isSetupRestoreBlockedByTimer() {
    return getTimerSessionState() !== "idle";
  }

  async function cleanupCompletedNativeTimerState() {
    const plugin = getLiveTimerPlugin();
    if (plugin && typeof plugin.getNativeState === "function") {
      let native;
      try {
        native = await plugin.getNativeState();
      } catch (err) {
        console.error("Failed to verify native timer state before finishing session:", err);
        return {
          ok: false,
          reason: "native-check-failed",
          message: "Could not verify native timer state. Try again."
        };
      }
      if (native && typeof native === "object" && typeof native.state === "string") {
        const nativeState = native.state;
        const rawStageIndex = Number(native.stageIndex);
        const isActiveNative =
          nativeState === "RUNNING" ||
          nativeState === "RINGING" ||
          (nativeState === "NEXT_READY" && Number.isInteger(rawStageIndex) && rawStageIndex < 2);
        if (isActiveNative) {
          await reconcileNativeTimerState({ allowStartLoop: true });
          return {
            ok: false,
            reason: "native-active",
            message: "An active timer or alarm was detected. Finish or dismiss it first."
          };
        }
      }
    }

    await cancelTimerNotification();
    const stopRes = await stopLiveTimerNotificationAsync({ clearAlarm: true });
    if (!stopRes.ok) {
      return {
        ok: false,
        reason: "native-cleanup-failed",
        message: "Could not clear the completed session notification. Try again."
      };
    }

    return { ok: true };
  }

  async function finishCompletedSession() {
    setupsTimerError = "";
    const sessionState = getTimerSessionState();
    if (sessionState !== "completed_dismissed") {
      setupsUiMode = null;
      lastSetupsInlineTrigger = null;
      renderSetupsModal();
      return { ok: false, reason: "not-completed" };
    }

    const cleanup = await cleanupCompletedNativeTimerState();
    if (!cleanup.ok) {
      if (cleanup.reason === "native-active") {
        setupsUiMode = null;
        lastSetupsInlineTrigger = null;
      }
      setupsTimerError = cleanup.message;
      renderSetupsModal();
      announce(setupsTimerError);
      return cleanup;
    }

    // Reuse existing safe Reset / Start Over path (preserves all saved setups, notes, favorites).
    syncTimerToSelection(true, { skipNativeStop: true });
    setupsUiMode = null;
    setupsTimerError = "";
    lastSetupsInlineTrigger = null;
    renderTimer();
    renderSetupsModal();
    announce(tOpt("setups.sessionFinished", "Session finished. Saved setups are ready to restore."));

    if (el.setupsList && typeof el.setupsList.querySelector === "function") {
      const firstRestore = el.setupsList.querySelector('button[data-setup-action="restore"]');
      if (firstRestore && !firstRestore.disabled && typeof firstRestore.focus === "function") {
        firstRestore.focus();
        return { ok: true };
      }
    }
    restoreTriggerFocus(el.setupsShowSaveBtn, el.closeSetupsModalBtn);
    return { ok: true };
  }

  async function finishCookingFromOverlay({ closeOverlay = true } = {}) {
    if (getTimerSessionState() !== "completed_dismissed") {
      renderTimer();
      return { ok: false, reason: "not-completed" };
    }

    const cleanup = await cleanupCompletedNativeTimerState();
    if (!cleanup.ok) {
      renderTimer();
      if (el.alarmStatusNote) {
        el.alarmStatusNote.textContent = cleanup.message;
        el.alarmStatusNote.hidden = false;
      }
      announce(cleanup.message);
      return cleanup;
    }

    syncTimerToSelection(true, { skipNativeStop: true });
    if (setupsUiMode && setupsUiMode.type === "finish-session") setupsUiMode = null;
    setupsTimerError = "";
    if (el.alarmStatusNote && el.alarmStatusNote.textContent === cleanup.message) {
      el.alarmStatusNote.hidden = true;
    }
    renderTimer();
    if (isSetupsModalOpen()) {
      renderSetupsModal();
    }
    if (closeOverlay && isCookingModeOpen()) {
      closeCookingMode({ restoreFocus: true });
    }
    announce(
      closeOverlay
        ? tOpt("cm.cookingFinished", "Cooking session finished.")
        : tOpt("cm.timerResetStage1", "Timer reset to Stage 1.")
    );
    return { ok: true };
  }

  function generateSetupId() {
    const existingIds = new Set(state.savedSetups.map((s) => s.id));
    let candidate = "";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        candidate = `setup_${crypto.randomUUID()}`;
      } else {
        const rand = Math.random().toString(36).slice(2, 10);
        candidate = `setup_${Date.now()}_${rand}`;
      }
      if (!existingIds.has(candidate)) return candidate;
    }
    return `setup_${Date.now()}_${state.savedSetups.length + 1}`;
  }

  function validateSetupName(rawName) {
    const clean = typeof rawName === "string" ? rawName.trim() : "";
    if (!clean) {
      return { ok: false, name: "", error: tOpt("setups.nameEmpty", "Enter a name for this setup.") };
    }
    if (clean.length > MAX_SETUP_NAME_LENGTH) {
      return {
        ok: false,
        name: clean,
        error: tOpt("setups.nameTooLong", `Use ${MAX_SETUP_NAME_LENGTH} characters or fewer.`, {
          max: MAX_SETUP_NAME_LENGTH
        })
      };
    }
    return { ok: true, name: clean, error: "" };
  }

  function hasDuplicateSetupName(name, excludeId = null) {
    const needle = (name || "").trim().toLowerCase();
    if (!needle) return false;
    return state.savedSetups.some(
      (s) => s.id !== excludeId && String(s.name || "").trim().toLowerCase() === needle
    );
  }

  function isPlainObject(value) {
    return Boolean(value && typeof value === "object" && !Array.isArray(value));
  }

  function parseSavedSetupsPayload(raw) {
    if (typeof raw !== "string" || !raw.trim()) {
      return { ok: true, setups: [], readOnly: false, error: "" };
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {
        ok: false,
        setups: [],
        readOnly: true,
        error: "Saved setups could not be read. Existing raw data was left untouched."
      };
    }
    if (!isPlainObject(parsed)) {
      return {
        ok: false,
        setups: [],
        readOnly: true,
        error: "Saved setups format is unrecognized. Existing raw data was left untouched."
      };
    }
    if (typeof parsed.version !== "number" || !Number.isFinite(parsed.version)) {
      return {
        ok: false,
        setups: [],
        readOnly: true,
        error: "Saved setups format is unrecognized. Existing raw data was left untouched."
      };
    }
    if (parsed.version > SAVED_SETUPS_SCHEMA_VERSION) {
      return {
        ok: false,
        setups: [],
        readOnly: true,
        error:
          "Saved setups were created by a newer version of GrainCue. Update the app to view or edit them safely."
      };
    }
    if (parsed.version !== SAVED_SETUPS_SCHEMA_VERSION || !Array.isArray(parsed.setups)) {
      return {
        ok: false,
        setups: [],
        readOnly: true,
        error: "Saved setups format is unrecognized. Existing raw data was left untouched."
      };
    }

    const seenIds = new Set();
    const clean = [];
    for (const item of parsed.setups) {
      if (
        !isPlainObject(item) ||
        typeof item.id !== "string" ||
        !item.id.trim() ||
        typeof item.name !== "string" ||
        !item.name.trim() ||
        seenIds.has(item.id)
      ) {
        return {
          ok: false,
          setups: [],
          readOnly: true,
          error: "Saved setups contain unreadable entries. Existing raw data was left untouched."
        };
      }
      seenIds.add(item.id);
      const savedMode = isValidInputMode(item.inputMode) ? item.inputMode : "cups";
      const savedGrams = isValidGramsAmount(item.grams) ? item.grams : undefined;
      const savedPeople = isValidPeopleAmount(item.people) ? item.people : undefined;
      const savedTweak =
        item.tweak && typeof item.tweak === "object" && !Array.isArray(item.tweak)
          ? sanitizeTweakEntry(item.tweak)
          : undefined;
      const rec = {
        id: item.id,
        name: item.name.trim().slice(0, MAX_SETUP_NAME_LENGTH),
        grainId: typeof item.grainId === "string" ? item.grainId : "",
        vesselId: typeof item.vesselId === "string" ? item.vesselId : "",
        cupStandardId: typeof item.cupStandardId === "string" ? item.cupStandardId : "",
        cups: item.cups,
        inputMode: savedMode,
        createdAt: typeof item.createdAt === "number" && Number.isFinite(item.createdAt) ? item.createdAt : 0,
        updatedAt: typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt) ? item.updatedAt : 0
      };
      if (item.kind === "batter") {
        rec.kind = "batter";
        rec.batterId = typeof item.batterId === "string" ? item.batterId : "";
        rec.batterGrinder = item.batterGrinder === "mixer" ? "mixer" : "wet_grinder";
        rec.batterRoomTemp =
          item.batterRoomTemp === "warm" || item.batterRoomTemp === "cool" ? item.batterRoomTemp : "mild";
        rec.batterInputMode = item.batterInputMode === "g" ? "g" : "cups";
        if (typeof item.batterGrams === "number" && Number.isFinite(item.batterGrams)) {
          rec.batterGrams = Math.max(
            MIN_BATTER_GRAMS,
            Math.min(MAX_BATTER_GRAMS, Math.round(item.batterGrams / BATTER_GRAMS_STEP) * BATTER_GRAMS_STEP)
          );
        }
      }
      if (savedGrams !== undefined) rec.grams = savedGrams;
      if (savedPeople !== undefined) rec.people = savedPeople;
      if (savedTweak && (savedTweak.waterPct !== 0 || savedTweak.cookDelta !== 0)) {
        rec.tweak = savedTweak;
      }
      if (item.texture === "firm" || item.texture === "soft") {
        rec.texture = item.texture;
      }
      clean.push(rec);
    }
    return { ok: true, setups: clean, readOnly: false, error: "" };
  }

  function validateSavedSetupRecord(record) {
    if (!record || !state.data) {
      return { ok: false, reason: tOpt("setups.reasonRefMissing", "Reference data not loaded."), grain: null, vessel: null, cupStandard: null, restricted: false };
    }
    if (record.kind === "batter") {
      const batter = state.battersData && Array.isArray(state.battersData.batters)
        ? state.battersData.batters.find((b) => b.id === record.batterId) || null
        : null;
      if (!batter) {
        return { ok: false, reason: tOpt("setups.reasonBatterMissing", "Batter profile unavailable in current data."), grain: null, vessel: null, cupStandard: null, restricted: false };
      }
      const cupStandard = state.data.meta.cupStandards.find((c) => c.id === record.cupStandardId) || null;
      if (!cupStandard) {
        return { ok: false, reason: tOpt("setups.reasonCupMissing", "Cup standard unavailable in current data."), grain: null, vessel: null, cupStandard: null, restricted: false };
      }
      const isGrams = record.batterInputMode === "g";
      const validQty = isGrams
        ? Number.isFinite(record.batterGrams) && record.batterGrams >= MIN_BATTER_GRAMS && record.batterGrams <= MAX_BATTER_GRAMS
        : isValidCupAmount(record.cups);
      if (!validQty) {
        return { ok: false, reason: tOpt("setups.reasonQtyInvalid", "Saved quantity is unsupported."), grain: null, vessel: null, cupStandard, restricted: false };
      }
      return { ok: true, reason: "", grain: null, vessel: null, cupStandard, batter, restricted: false };
    }
    const grain = getGrainById(record.grainId);
    if (!grain) {
      return { ok: false, reason: tOpt("setups.reasonGrainMissing", "Grain unavailable in current data."), grain: null, vessel: null, cupStandard: null, restricted: false };
    }
    const vessel = state.data.meta.vessels.find((v) => v.id === record.vesselId) || null;
    if (!vessel || !grain.vessels || !grain.vessels[record.vesselId]) {
      return { ok: false, reason: tOpt("setups.reasonVesselMissing", "Cooking vessel unavailable in current data."), grain, vessel: null, cupStandard: null, restricted: false };
    }
    const cupStandard = state.data.meta.cupStandards.find((c) => c.id === record.cupStandardId) || null;
    if (!cupStandard) {
      return { ok: false, reason: tOpt("setups.reasonCupMissing", "Cup standard unavailable in current data."), grain, vessel, cupStandard: null, restricted: false };
    }
    if (!isValidCupAmount(record.cups)) {
      return { ok: false, reason: tOpt("setups.reasonQtyInvalid", "Saved quantity is unsupported."), grain, vessel, cupStandard, restricted: false };
    }
    const restricted = isUnvalidatedRajmaPreset(grain, record.vesselId);
    return { ok: true, reason: "", grain, vessel, cupStandard, restricted };
  }

  function formatBatterSetupSummary(batterId, grinder, roomTemp, inputMode, cups, batterGrams, cupStandardId) {
    const batter = state.battersData && Array.isArray(state.battersData.batters)
      ? state.battersData.batters.find((b) => b.id === batterId) || null
      : null;
    const batterText = batter
      ? trBatterName(batter)
      : tOpt("setups.unknownBatter", `Unknown batter (${batterId || "none"})`, { id: batterId || "none" });
    const parts = [batterText];
    if (batter && batter.supportsGrinderToggle) {
      parts.push(trBatterGrinderLabel(grinder));
    }
    if (inputMode === "g") {
      parts.push(`${Math.round(Number(batterGrams) || 500)} g`);
    } else if (isValidCupAmount(cups)) {
      const d = formatDryGrainCups(cups);
      const unit = d.unit === "cup" ? tOpt("setup.cupSingular", "cup") : tOpt("setup.cupPlural", "cups");
      parts.push(`${d.value} ${unit}`);
      const cupStd = state.data ? state.data.meta.cupStandards.find((c) => c.id === cupStandardId) : null;
      if (cupStd) parts.push(`${cupStd.ml} ml`);
    }
    if (batter && batter.fermented) {
      parts.push(trBatterRoomTempLabel(roomTemp));
    }
    return parts.join(" · ");
  }

  function formatSetupMetaSummary(grainId, vesselId, cups, cupStandardId, texture = "standard") {
    const grain = state.data ? getGrainById(grainId) : null;
    const vessel = state.data ? state.data.meta.vessels.find((v) => v.id === vesselId) : null;
    const cupStd = state.data ? state.data.meta.cupStandards.find((c) => c.id === cupStandardId) : null;
    const grainText = grain
      ? trGrainName(grain)
      : tOpt("setups.unknownGrain", `Unknown grain (${grainId || "none"})`, { id: grainId || "none" });
    const vesselText = vessel
      ? trVesselLabel(vessel)
      : tOpt("setups.unknownVessel", `Unknown vessel (${vesselId || "none"})`, { id: vesselId || "none" });
    let qtyText;
    if (isValidCupAmount(cups)) {
      const d = formatDryGrainCups(cups);
      const unit = d.unit === "cup" ? tOpt("setup.cupSingular", "cup") : tOpt("setup.cupPlural", "cups");
      qtyText = `${d.value} ${unit}`;
    } else {
      qtyText = tOpt("setups.invalidQty", `Invalid qty (${String(cups)})`, { qty: String(cups) });
    }
    const cupText = cupStd
      ? `${cupStd.ml} ml`
      : tOpt("setups.unknownCup", `Unknown cup (${cupStandardId || "none"})`, { id: cupStandardId || "none" });
    const parts = [grainText, vesselText, qtyText, cupText];
    if (texture === "firm" || texture === "soft") {
      parts.push(trTextureLabel(texture));
    }
    return parts.join(" · ");
  }

  function enqueueSetupsMutation(mutatorFn) {
    const task = setupsWriteQueue.then(mutatorFn, mutatorFn);
    setupsWriteQueue = task.catch(() => {});
    return task;
  }

  async function loadSavedSetupsFromStorage() {
    setupsLoaded = false;
    setupsReadOnly = false;
    setupsStorageError = "";
    const prefs = getPreferencesPlugin();

    if (prefs) {
      try {
        const res = await prefs.get({ key: SAVED_SETUPS_KEY });
        const prefRaw = res && typeof res.value === "string" ? res.value : "";
        if (prefRaw.trim()) {
          const parsed = parseSavedSetupsPayload(prefRaw);
          state.savedSetups = parsed.setups;
          setupsReadOnly = parsed.readOnly;
          setupsStorageError = parsed.error;
          if (parsed.ok) {
            try {
              localStorage.setItem(SAVED_SETUPS_KEY, JSON.stringify({ version: SAVED_SETUPS_SCHEMA_VERSION, setups: parsed.setups }));
            } catch {
              // Best-effort mirror only; Preferences remains authoritative.
            }
          }
          setupsLoaded = true;
          return;
        }
      } catch (err) {
        console.error("Failed to load saved setups from Preferences:", err);
        state.savedSetups = [];
        setupsReadOnly = true;
        setupsStorageError = "Could not load saved setups from device storage.";
        setupsLoaded = true;
        return;
      }

      // Preferences empty: migrate valid v1 setups from localStorage once, without touching invalid/future raw data.
      let localRaw = "";
      try {
        localRaw = localStorage.getItem(SAVED_SETUPS_KEY) || "";
      } catch {
        localRaw = "";
      }
      if (localRaw.trim()) {
        const parsedLocal = parseSavedSetupsPayload(localRaw);
        if (parsedLocal.ok) {
          try {
            const payload = JSON.stringify({
              version: SAVED_SETUPS_SCHEMA_VERSION,
              setups: parsedLocal.setups
            });
            await prefs.set({ key: SAVED_SETUPS_KEY, value: payload });
            state.savedSetups = parsedLocal.setups;
          } catch (err) {
            console.error("Failed to migrate saved setups to Preferences:", err);
            state.savedSetups = parsedLocal.setups;
            setupsReadOnly = true;
            setupsStorageError = "Could not sync saved setups to device storage. Editing is disabled.";
          }
        } else {
          state.savedSetups = [];
          setupsReadOnly = true;
          setupsStorageError = parsedLocal.error;
        }
      } else {
        state.savedSetups = [];
      }
      setupsLoaded = true;
      return;
    }

    // Web platform: localStorage is authoritative.
    let raw = "";
    try {
      raw = localStorage.getItem(SAVED_SETUPS_KEY) || "";
    } catch {
      state.savedSetups = [];
      setupsReadOnly = true;
      setupsStorageError = "Browser storage is unavailable. Saved setups cannot be loaded or edited.";
      setupsLoaded = true;
      return;
    }
    const parsed = parseSavedSetupsPayload(raw);
    state.savedSetups = parsed.setups;
    setupsReadOnly = parsed.readOnly;
    setupsStorageError = parsed.error;
    setupsLoaded = true;
  }

  async function writeSavedSetupsAuthoritative(nextSetups) {
    if (!setupsLoaded) {
      throw new Error("Saved setups are still loading.");
    }
    if (setupsReadOnly) {
      throw new Error(setupsStorageError || "Saved setups are read-only.");
    }
    const serialized = JSON.stringify({
      version: SAVED_SETUPS_SCHEMA_VERSION,
      setups: nextSetups
    });
    const prefs = getPreferencesPlugin();
    if (prefs) {
      await prefs.set({ key: SAVED_SETUPS_KEY, value: serialized });
      try {
        localStorage.setItem(SAVED_SETUPS_KEY, serialized);
      } catch {
        // Mirror write is best-effort; Preferences already succeeded.
      }
      return;
    }
    localStorage.setItem(SAVED_SETUPS_KEY, serialized);
  }

  async function saveCurrentSetup(rawName) {
    const isBatter = state.appMode === "batter";
    const activeTweak = getTweakForSelection(state.grainId, state.vessel);
    const snapshot = isBatter
      ? {
          kind: "batter",
          grainId: state.grainId,
          vesselId: state.vessel,
          cupStandardId: state.cupStandardId,
          inputMode: state.inputMode,
          cups: state.cups,
          grams: state.grams,
          people: state.people,
          batterId: state.batterId,
          batterGrinder: state.batterGrinder,
          batterRoomTemp: state.batterRoomTemp,
          batterInputMode: state.batterInputMode,
          batterGrams: state.batterGrams,
          tweak: null
        }
      : {
          kind: "cook",
          grainId: state.grainId,
          vesselId: state.vessel,
          cupStandardId: state.cupStandardId,
          inputMode: state.inputMode,
          cups: state.cups,
          grams: state.grams,
          people: state.people,
          texture: state.texture === "firm" || state.texture === "soft" ? state.texture : null,
          tweak: activeTweak.waterPct !== 0 || activeTweak.cookDelta !== 0 ? activeTweak : null
        };
    return enqueueSetupsMutation(async () => {
      if (!setupsLoaded) {
        return { ok: false, error: tOpt("setups.stillLoading", "Saved setups are still loading. Try again.") };
      }
      if (setupsReadOnly) {
        return { ok: false, error: setupsStorageError || tOpt("setups.readOnly", "Saved setups are read-only.") };
      }
      if (state.savedSetups.length >= MAX_SAVED_SETUPS) {
        return {
          ok: false,
          error: tOpt(
            "setups.limitError",
            `Limit reached (${MAX_SAVED_SETUPS} setups). Delete an existing setup to save a new one.`,
            { max: MAX_SAVED_SETUPS }
          )
        };
      }
      const nameCheck = validateSetupName(rawName);
      if (!nameCheck.ok) {
        return { ok: false, error: nameCheck.error };
      }
      const currentRecord = {
        id: generateSetupId(),
        name: nameCheck.name,
        grainId: snapshot.grainId,
        vesselId: snapshot.vesselId,
        cupStandardId: snapshot.cupStandardId,
        inputMode: snapshot.inputMode,
        cups: snapshot.cups,
        grams: snapshot.grams,
        people: snapshot.people,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      if (snapshot.kind === "batter") {
        currentRecord.kind = "batter";
        currentRecord.batterId = snapshot.batterId;
        currentRecord.batterGrinder = snapshot.batterGrinder;
        currentRecord.batterRoomTemp = snapshot.batterRoomTemp;
        currentRecord.batterInputMode = snapshot.batterInputMode;
        currentRecord.batterGrams = snapshot.batterGrams;
      }
      if (snapshot.texture) {
        currentRecord.texture = snapshot.texture;
      }
      if (snapshot.tweak) {
        currentRecord.tweak = snapshot.tweak;
      }
      const check = validateSavedSetupRecord(currentRecord);
      if (!check.ok) {
        return { ok: false, error: check.reason };
      }
      const nextSetups = [...state.savedSetups, currentRecord];
      try {
        await writeSavedSetupsAuthoritative(nextSetups);
      } catch (err) {
        console.error("Failed to save setup:", err);
        return { ok: false, error: tOpt("setups.saveFailed", "Could not save setup on this device.") };
      }
      state.savedSetups = nextSetups;
      return { ok: true, setup: currentRecord };
    });
  }

  async function renameSavedSetup(id, rawName) {
    return enqueueSetupsMutation(async () => {
      if (!setupsLoaded || setupsReadOnly) {
        return { ok: false, error: setupsStorageError || tOpt("setups.readOnly", "Saved setups are read-only.") };
      }
      const idx = state.savedSetups.findIndex((s) => s.id === id);
      if (idx === -1) {
        return { ok: false, error: tOpt("setups.notFound", "Setup not found.") };
      }
      const nameCheck = validateSetupName(rawName);
      if (!nameCheck.ok) {
        return { ok: false, error: nameCheck.error };
      }
      const updated = {
        ...state.savedSetups[idx],
        name: nameCheck.name,
        updatedAt: Date.now()
      };
      const nextSetups = state.savedSetups.map((s, i) => (i === idx ? updated : s));
      try {
        await writeSavedSetupsAuthoritative(nextSetups);
      } catch (err) {
        console.error("Failed to rename setup:", err);
        return { ok: false, error: tOpt("setups.renameFailed", "Could not rename setup on this device.") };
      }
      state.savedSetups = nextSetups;
      return { ok: true, setup: updated };
    });
  }

  async function deleteSavedSetup(id) {
    return enqueueSetupsMutation(async () => {
      if (!setupsLoaded || setupsReadOnly) {
        return { ok: false, error: setupsStorageError || tOpt("setups.readOnly", "Saved setups are read-only.") };
      }
      const target = state.savedSetups.find((s) => s.id === id);
      if (!target) {
        return { ok: false, error: tOpt("setups.notFound", "Setup not found.") };
      }
      const nextSetups = state.savedSetups.filter((s) => s.id !== id);
      try {
        await writeSavedSetupsAuthoritative(nextSetups);
      } catch (err) {
        console.error("Failed to delete setup:", err);
        return { ok: false, error: tOpt("setups.deleteFailed", "Could not delete setup on this device.") };
      }
      state.savedSetups = nextSetups;
      return { ok: true, setup: target };
    });
  }

  function restoreSavedSetup(id) {
    if (!setupsLoaded) {
      announce(tOpt("setups.stillLoading", "Saved setups are still loading."));
      return { ok: false, reason: "loading" };
    }
    if (isSetupRestoreBlockedByTimer()) {
      renderSetupsModal();
      announce(
        tOpt(
          "setups.timerBlockedAnnounce",
          "Finish or reset the active cooking session before restoring a setup."
        )
      );
      return { ok: false, reason: "timer-active" };
    }
    const record = state.savedSetups.find((s) => s.id === id);
    if (!record) {
      renderSetupsModal();
      return { ok: false, reason: "not-found" };
    }
    const check = validateSavedSetupRecord(record);
    if (!check.ok) {
      renderSetupsModal();
      announce(
        tOpt("setups.cannotRestore", `${record.name} cannot be restored: ${check.reason}`, {
          name: record.name,
          reason: check.reason
        })
      );
      return { ok: false, reason: "invalid" };
    }

    if (record.kind === "batter") {
      state.appMode = "batter";
      state.batterId = record.batterId;
      state.batterGrinder = record.batterGrinder === "mixer" ? "mixer" : "wet_grinder";
      state.batterRoomTemp =
        record.batterRoomTemp === "warm" || record.batterRoomTemp === "cool" ? record.batterRoomTemp : "mild";
      state.batterInputMode = record.batterInputMode === "g" ? "g" : "cups";
      state.cupStandardId = record.cupStandardId;
      if (isValidCupAmount(record.cups)) state.cups = record.cups;
      if (Number.isFinite(record.batterGrams)) {
        state.batterGrams = Math.max(
          MIN_BATTER_GRAMS,
          Math.min(MAX_BATTER_GRAMS, Math.round(record.batterGrams / BATTER_GRAMS_STEP) * BATTER_GRAMS_STEP)
        );
      }
      state.batterCheckedIngredients = {};
      state.batterCheckedKey = "";
      builtDialMode = null;
      dialInitialized = false;
      syncTimerToSelection(false);
      saveState();
      persistCupStandardToDurableStorage(record.cupStandardId);
      renderAll();
      closeSetupsModal({ restoreFocus: false });
      scrollCupDialTo(getActiveModeConfig().value, { smooth: false });
      const summary = formatBatterSetupSummary(
        state.batterId,
        state.batterGrinder,
        state.batterRoomTemp,
        state.batterInputMode,
        state.cups,
        state.batterGrams,
        state.cupStandardId
      );
      restoreTriggerFocus(el.openCookingModeBtn || el.openSetupsBtn, el.openSetupsBtn);
      announce(
        tOpt("setups.restoredAnnounce", `Restored ${record.name}. ${summary}`, {
          name: record.name,
          summary
        })
      );
      return { ok: true, setup: record, restricted: false };
    }

    state.appMode = "cook";
    builtDialMode = null;
    dialInitialized = false;
    state.grainId = record.grainId;
    state.vessel = record.vesselId;
    state.texture = normalizeTexture(record.texture);
    state.cupStandardId = record.cupStandardId;
    state.cups = record.cups;
    state.inputMode = isValidInputMode(record.inputMode) ? record.inputMode : "cups";
    if (isValidGramsAmount(record.grams)) state.grams = record.grams;
    if (isValidPeopleAmount(record.people)) state.people = record.people;
    if (record.tweak && typeof record.tweak === "object") {
      const cleanTweak = sanitizeTweakEntry(record.tweak);
      const tKey = getTweakKey(record.grainId, record.vesselId);
      if (cleanTweak.waterPct !== 0 || cleanTweak.cookDelta !== 0) {
        state.tweaks[tKey] = cleanTweak;
      } else {
        delete state.tweaks[tKey];
      }
      persistTweaksToStorage();
    }
    recordRecentGrain(record.grainId);
    // Never pass force=true: timer must remain untouched if engaged.
    syncTimerToSelection(false);
    saveState();
    persistInputModeToStorage();
    persistCupStandardToDurableStorage(record.cupStandardId);
    persistCupsToDurableStorage(record.cups);
    renderAll();
    closeSetupsModal({ restoreFocus: false });
    scrollSelectedVesselIntoView();
    scrollCupDialTo(state.cups, { smooth: false });

    const focusTarget =
      el.openCookingModeBtn && !el.openCookingModeBtn.disabled
        ? el.openCookingModeBtn
        : el.openSetupsBtn;
    restoreTriggerFocus(focusTarget, el.openSetupsBtn);

    const summary = buildScalerAnnouncementText();
    announce(
      tOpt("setups.restoredAnnounce", `Restored ${record.name}. ${summary}`, {
        name: record.name,
        summary
      })
    );
    return { ok: true, setup: record, restricted: check.restricted };
  }

  function getSoakStageLabel(grain, fallbackLabel = "Soak") {
    if (grain && typeof grain.soakLabel === "string" && grain.soakLabel.trim()) {
      return grain.soakLabel.trim();
    }
    if (grain && grain.soakOptional) {
      return `Rinse · optional ${formatShortMinutes(grain.soakMinutes)} soak`;
    }
    return fallbackLabel;
  }

  async function stopLiveTimerNotificationAsync({ clearAlarm = true } = {}) {
    const plugin = getLiveTimerPlugin();
    if (!plugin || typeof plugin.stop !== "function") {
      return { ok: true };
    }
    try {
      await plugin.stop({ clearAlarm: Boolean(clearAlarm) });
      return { ok: true };
    } catch (err) {
      console.error("LiveTimer stop failed:", err);
      return { ok: false, error: err };
    }
  }

  function stopLiveTimerNotification({ clearAlarm = true } = {}) {
    stopLiveTimerNotificationAsync({ clearAlarm });
  }

  function scheduleStageAlarm(endTimeMs, grain, vessel, stageIndex, { allowPrompt = true } = {}) {
    if (hasLiveTimerPlugin()) {
      // Native LiveTimer owns both the ongoing countdown (ID 1001) and AlarmManager completion alarm (ID 1002).
      startLiveTimerNotification(endTimeMs, grain, vessel, stageIndex, {
        enableAlarm: !state.muted
      });
      if (allowPrompt) {
        ensureNotificationPermission({ allowPrompt: true }).then((granted) => {
          if (granted && state.timer.running && state.timer.endTimeMs === endTimeMs) {
            startLiveTimerNotification(endTimeMs, grain, vessel, stageIndex, {
              enableAlarm: !state.muted
            });
          }
        });
      }
      return;
    }

    // Fallback to @capacitor/local-notifications only when the native LiveTimer plugin is unavailable.
    scheduleTimerNotification(endTimeMs, grain, vessel, stageIndex, { allowPrompt });
  }

  function triggerHaptic() {
    try {
      const hapticsPlugin =
        isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
      if (hapticsPlugin && typeof hapticsPlugin.impact === "function") {
        hapticsPlugin.impact({ style: "LIGHT" }).catch(() => {});
        return;
      }
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.vibrate === "function" &&
        (!navigator.userActivation || navigator.userActivation.hasBeenActive)
      ) {
        navigator.vibrate(10);
      }
    } catch {
      // Haptics are optional
    }
  }

  function showAlarmStatus(message, autoHideMs = 4500) {
    if (!el.alarmStatusNote) return;
    window.clearTimeout(alarmStatusTimeoutId);
    if (!message) {
      el.alarmStatusNote.hidden = true;
      el.alarmStatusNote.textContent = "";
      return;
    }
    el.alarmStatusNote.textContent = message;
    el.alarmStatusNote.hidden = false;
    if (autoHideMs > 0) {
      alarmStatusTimeoutId = window.setTimeout(() => {
        el.alarmStatusNote.hidden = true;
      }, autoHideMs);
    }
  }

  async function ensureNotificationChannel() {
    const plugin = getLocalNotificationsPlugin();
    if (!plugin || notifChannelReady) return Boolean(plugin);
    if (typeof plugin.createChannel !== "function") {
      notifChannelReady = true;
      return true;
    }
    try {
      await plugin.createChannel({
        id: NOTIF_CHANNEL_ID,
        name: tOpt("notif.channelName", "GrainCue Timer Alarms"),
        description: tOpt("notif.channelDesc", "Alerts when a soak, cook, or rest stage completes."),
        importance: 5,
        visibility: 1,
        sound: "default",
        vibration: true,
        lights: true
      });
      notifChannelReady = true;
      return true;
    } catch {
      return false;
    }
  }

  async function ensureNotificationPermission({ allowPrompt = true } = {}) {
    const plugin = getLocalNotificationsPlugin();
    if (!plugin) return false;
    try {
      let status = await plugin.checkPermissions();
      if (
        (status.display === "prompt" || status.display === "prompt-with-rationale") &&
        allowPrompt
      ) {
        status = await plugin.requestPermissions();
      }
      const granted = status.display === "granted";
      notifPermissionDenied = !granted;
      if (!granted && allowPrompt) {
        showAlarmStatus(
          tOpt(
            "notif.permissionDenied",
            "Notification permission denied — timer will use in-app repeating alarm while open."
          ),
          5500
        );
      }
      return granted;
    } catch {
      return false;
    }
  }

  async function cancelTimerNotification() {
    notifScheduleSeq += 1;
    const plugin = getLocalNotificationsPlugin();
    if (!plugin) return;
    try {
      await plugin.cancel({ notifications: [{ id: TIMER_NOTIF_ID }] });
    } catch {
      // Ignore if no notification is pending
    }
  }

  async function scheduleTimerNotification(
    endTimeMs,
    grain,
    vessel,
    stageIndex,
    { allowPrompt = true } = {}
  ) {
    const plugin = getLocalNotificationsPlugin();
    if (!plugin || state.muted || !grain || !vessel) return false;
    if (!endTimeMs || endTimeMs <= Date.now()) return false;

    const seq = ++notifScheduleSeq;
    await ensureNotificationChannel();
    const granted = await ensureNotificationPermission({ allowPrompt });
    if (!granted || seq !== notifScheduleSeq || !state.timer.running || state.muted) {
      return false;
    }

    const copy = getStageCompletionCopy(grain, vessel, stageIndex);
    const title = copy.alarmTitle;
    const body = copy.alarmBody;

    try {
      await plugin.cancel({ notifications: [{ id: TIMER_NOTIF_ID }] }).catch(() => {});
      if (seq !== notifScheduleSeq || !state.timer.running || state.muted) return false;
      await plugin.schedule({
        notifications: [
          {
            id: TIMER_NOTIF_ID,
            title,
            body,
            channelId: NOTIF_CHANNEL_ID,
            sound: "default",
            schedule: {
              at: new Date(endTimeMs),
              allowWhileIdle: true
            }
          }
        ]
      });
      return true;
    } catch {
      return false;
    }
  }

  function isWakeLockSupported() {
    return (
      typeof navigator !== "undefined" &&
      "wakeLock" in navigator &&
      navigator.wakeLock &&
      typeof navigator.wakeLock.request === "function"
    );
  }

  async function syncWakeLock() {
    const supported = isWakeLockSupported();
    const shouldHold =
      supported &&
      state.keepAwake &&
      (state.timer.running || isAutoListenActive()) &&
      !document.hidden &&
      isCookingModeOpen();
    const seq = ++wakeLockSeq;

    if (!shouldHold) {
      if (wakeLockSentinel) {
        const sentinel = wakeLockSentinel;
        wakeLockSentinel = null;
        try {
          await sentinel.release();
        } catch {
          // Already released
        }
      }
      renderWakeLockButton();
      return;
    }

    if (wakeLockSentinel) {
      renderWakeLockButton();
      return;
    }

    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (
        seq !== wakeLockSeq ||
        !state.keepAwake ||
        (!state.timer.running && !isAutoListenActive()) ||
        document.hidden ||
        !isCookingModeOpen()
      ) {
        await sentinel.release().catch(() => {});
        return;
      }
      wakeLockSentinel = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeLockSentinel === sentinel) {
          wakeLockSentinel = null;
          renderWakeLockButton();
        }
      });
    } catch {
      wakeLockSentinel = null;
    }
    renderWakeLockButton();
  }

  function renderWakeLockButton() {
    const btn = el.cmWakeLockBtn;
    const labelNode = el.cmWakeLockLabel;
    if (!btn) return;
    if (!isWakeLockSupported()) {
      const unsupported = tOpt("cm.wakeLockUnsupported", "Screen Wake Lock not supported");
      btn.disabled = true;
      btn.setAttribute("aria-pressed", "false");
      btn.setAttribute("aria-label", unsupported);
      btn.title = unsupported;
      if (labelNode) labelNode.textContent = tOpt("cm.screenOff", "Screen off");
      return;
    }
    const label = state.keepAwake
      ? wakeLockSentinel
        ? tOpt("cm.wakeLockStayingOn", "Screen is staying on while the timer runs")
        : tOpt("cm.wakeLockKeepOn", "Keep screen on while timer runs")
      : tOpt("cm.wakeLockAllowSleep", "Allow screen to sleep while timer runs");
    const pillText = state.keepAwake ? "Screen on" : "Screen off";
    const localizedPillText = state.keepAwake
      ? tOpt("cm.screenOn", pillText)
      : tOpt("cm.screenOff", pillText);
    btn.disabled = false;
    btn.setAttribute("aria-pressed", String(state.keepAwake));
    btn.setAttribute("aria-label", label);
    btn.title = label;
    if (labelNode) labelNode.textContent = localizedPillText;
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to execCommand fallback
      }
    }
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.top = "-9999px";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }

  /* -------------------- Data & Thumbnail Helpers -------------------- */

  const FALLBACK_COLORS = [
    "#E4ECE5",
    "#DAE8DD",
    "#E8EFEA",
    "#DCE6DF",
    "#E3E9E6",
    "#D4E3D7"
  ];

  const GRAIN_THUMB_LIGHT_BG = {
    "1121-sella": "#F2E2BD",
    "aged-basmati": "#EDE3CF",
    "chana-dal": "#F3E0B8",
    "genmai-brown-rice": "#E6DAC6",
    "idli-rice": "#ECE6DA",
    "jasmine-rice": "#E6E9E6",
    "kerala-palakkadan-matta": "#ECD8CE",
    "rajma-kidney-beans": "#EBD9D4",
    "red-masoor-dal": "#F6DDD2",
    "seeraga-samba": "#ECE4D6",
    "short-grain-japonica": "#E3E6E3",
    "sona-masoori-ponni": "#E8DFD1",
    "toor-dal": "#F6E8BE",
    "whole-black-urad": "#DFDDD8",
    "whole-green-moong": "#DCE6D5",
    "yellow-moong-dal": "#F9F0C7"
  };

  function getThumbFallbackColor(grain) {
    if (grain && grain.id && GRAIN_THUMB_LIGHT_BG[grain.id]) {
      return GRAIN_THUMB_LIGHT_BG[grain.id];
    }
    const key = (grain && (grain.id || grain.name)) || "";
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) {
      hash = (hash * 31 + key.charCodeAt(i)) | 0;
    }
    return FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length];
  }

  function populateGrainThumb(container, grain, { lazy = false } = {}) {
    container.innerHTML = "";
    const initial = (grain.name || "?").trim().charAt(0).toUpperCase();
    container.style.setProperty("--thumb-light-bg", getThumbFallbackColor(grain));

    const showFallback = () => {
      container.innerHTML = "";
      container.textContent = initial;
    };

    if (!grain.image) {
      showFallback();
      return;
    }

    const img = document.createElement("img");
    img.src = grain.image;
    img.alt = "";
    img.decoding = "async";
    if (lazy) {
      img.loading = "lazy";
    }
    img.addEventListener("error", showFallback, { once: true });
    container.appendChild(img);
  }

  function isFavorite(grainId) {
    return state.favorites.includes(grainId);
  }

  function syncFavoriteStarButton(btn, grainName, starred) {
    if (!btn) return;
    btn.setAttribute("aria-pressed", String(starred));
    const label = starred
      ? tOpt("setup.removeFavAria", `Remove ${grainName} from favorites`, { grain: grainName })
      : tOpt("setup.addFavAria", `Add ${grainName} to favorites`, { grain: grainName });
    btn.setAttribute("aria-label", label);
    btn.title = label;
  }

  function restoreFavoriteFocusInPicker(prevSection, prevGrainId, prevIndex) {
    if (!el.grainList || typeof el.grainList.querySelector !== "function") return;
    const sameExact = prevSection
      ? el.grainList.querySelector(
          `button[data-role="grain-fav"][data-section="${prevSection}"][data-grain-id="${prevGrainId}"]`
        )
      : null;
    if (sameExact && typeof sameExact.focus === "function") {
      sameExact.focus();
      return;
    }
    const anySameGrain = el.grainList.querySelector(
      `button[data-role="grain-fav"][data-grain-id="${prevGrainId}"]`
    );
    if (anySameGrain && typeof anySameGrain.focus === "function") {
      anySameGrain.focus();
      return;
    }
    const stars =
      typeof el.grainList.querySelectorAll === "function"
        ? Array.from(el.grainList.querySelectorAll('button[data-role="grain-fav"]'))
        : [];
    if (stars.length > 0) {
      const targetIdx = Math.max(0, Math.min(stars.length - 1, prevIndex >= 0 ? prevIndex : 0));
      if (stars[targetIdx] && typeof stars[targetIdx].focus === "function") {
        stars[targetIdx].focus();
        return;
      }
    }
    if (el.emptyState && !el.emptyState.hidden && el.resetFiltersBtn) {
      if (typeof el.resetFiltersBtn.focus === "function") el.resetFiltersBtn.focus();
      return;
    }
    if (el.favoritesFilterBtn && typeof el.favoritesFilterBtn.focus === "function") {
      el.favoritesFilterBtn.focus();
    }
  }

  function toggleFavorite(grainId, sourceEl = null) {
    if (!grainId) return;
    const grain = getGrainById(grainId);
    const grainName = grain ? trGrainName(grain) : "variety";
    const wasStarred = isFavorite(grainId);
    const nowStarred = !wasStarred;

    if (wasStarred) {
      state.favorites = state.favorites.filter((id) => id !== grainId);
    } else {
      state.favorites = [...state.favorites, grainId];
    }

    const activeEl = sourceEl || (document && document.activeElement);
    const fromPickerStar = Boolean(
      activeEl && activeEl.dataset && activeEl.dataset.role === "grain-fav"
    );
    const prevSection = fromPickerStar ? activeEl.dataset.section || "" : "";
    let prevIndex = -1;
    if (
      fromPickerStar &&
      el.grainList &&
      typeof el.grainList.querySelectorAll === "function"
    ) {
      const allStars = Array.from(el.grainList.querySelectorAll('button[data-role="grain-fav"]'));
      prevIndex = allStars.indexOf(activeEl);
    }

    triggerHaptic("light");
    saveState();

    const pickerOpen = Boolean(el.grainPickerModal && !el.grainPickerModal.hidden);
    if (pickerOpen && !state.favoritesOnly && el.grainList && typeof el.grainList.querySelectorAll === "function") {
      renderFavoritesFilterPill();
      const matchingStars = el.grainList.querySelectorAll(
        `button[data-role="grain-fav"][data-grain-id="${grainId}"]`
      );
      if (matchingStars.length > 0) {
        matchingStars.forEach((btn) => syncFavoriteStarButton(btn, grainName, nowStarred));
      } else {
        renderGrainList();
      }
    } else {
      renderGrainList();
      if (fromPickerStar && pickerOpen) {
        restoreFavoriteFocusInPicker(prevSection, grainId, prevIndex);
      }
    }

    renderScaler();
    announce(nowStarred ? tOpt("setup.addFavAria", `Added ${grainName} to favorites.`, { grain: grainName }) : tOpt("setup.removeFavAria", `Removed ${grainName} from favorites.`, { grain: grainName }));
  }

  function getAllGrains() {
    const builtIn = state.data && Array.isArray(state.data.grains) ? state.data.grains : [];
    const custom = Array.isArray(state.customGrains) ? state.customGrains : [];
    return custom.length > 0 ? [...custom, ...builtIn] : builtIn;
  }

  function parseCustomGrainsPayload(raw) {
    if (typeof raw !== "string" || !raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray(parsed.grains)
          ? parsed.grains
          : [];
      const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
      const seen = new Set();
      const out = [];
      for (const item of list) {
        const clean =
          m && typeof m.sanitizeCustomGrainRecord === "function"
            ? m.sanitizeCustomGrainRecord(item)
            : item && typeof item === "object" && typeof item.id === "string" && typeof item.name === "string"
              ? { ...item, isCustom: true, region: "Custom", countries: ["Custom"] }
              : null;
        if (!clean || seen.has(clean.id)) continue;
        seen.add(clean.id);
        out.push(clean);
        if (out.length >= MAX_CUSTOM_GRAINS) break;
      }
      return out;
    } catch {
      return [];
    }
  }

  async function loadCustomGrainsFromDurableStorage() {
    const prefs = getPreferencesPlugin();
    if (prefs) {
      try {
        const res = await prefs.get({ key: CUSTOM_GRAINS_KEY });
        const prefRaw = res && typeof res.value === "string" ? res.value : "";
        if (prefRaw.trim()) {
          state.customGrains = parseCustomGrainsPayload(prefRaw);
          try {
            localStorage.setItem(
              CUSTOM_GRAINS_KEY,
              JSON.stringify({ version: CUSTOM_GRAINS_SCHEMA_VERSION, grains: state.customGrains })
            );
          } catch {
            // Best-effort mirror
          }
          return;
        }
      } catch {
        // Fall through to localStorage
      }
    }
    try {
      const localRaw = localStorage.getItem(CUSTOM_GRAINS_KEY) || "";
      state.customGrains = parseCustomGrainsPayload(localRaw);
      if (prefs && state.customGrains.length > 0) {
        try {
          await prefs.set({
            key: CUSTOM_GRAINS_KEY,
            value: JSON.stringify({ version: CUSTOM_GRAINS_SCHEMA_VERSION, grains: state.customGrains })
          });
        } catch {
          // Best-effort migration
        }
      }
    } catch {
      state.customGrains = [];
    }
  }

  async function persistCustomGrainsToStorage() {
    const serialized = JSON.stringify({
      version: CUSTOM_GRAINS_SCHEMA_VERSION,
      grains: state.customGrains
    });
    try {
      localStorage.setItem(CUSTOM_GRAINS_KEY, serialized);
    } catch {
      // Ignore quota / privacy mode failures
    }
    const prefs = getPreferencesPlugin();
    if (prefs) {
      try {
        await prefs.set({ key: CUSTOM_GRAINS_KEY, value: serialized });
      } catch {
        // Ignore Preferences write failures
      }
    }
  }

  function generateCustomGrainId() {
    const existingIds = new Set(state.customGrains.map((g) => g.id));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const rand =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().slice(0, 12)
          : `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const candidate = `custom_${rand}`;
      if (!existingIds.has(candidate)) return candidate;
    }
    return `custom_${Date.now()}_${state.customGrains.length + 1}`;
  }

  function getFilteredGrains({ ignoreSearch = false } = {}) {
    const query = ignoreSearch ? "" : state.searchQuery.trim().toLowerCase();
    const filtered = getAllGrains().filter((grain) => {
      const isCustomFilter = state.category === "custom";
      const matchRegion =
        isCustomFilter || state.region === "all" || grain.region === state.region;
      const matchCategory = isCustomFilter
        ? Boolean(grain.isCustom)
        : state.category === "all" || grain.category === state.category;
      const matchFavorite = !state.favoritesOnly || isFavorite(grain.id);
      if (!matchRegion || !matchCategory || !matchFavorite) return false;
      if (!query) return true;
      const haystack = `${grain.name} ${grain.subtitle || ""} ${grain.region} ${getCategoryLabel(
        grain.category
      )}`.toLowerCase();
      return haystack.includes(query);
    });

    // Pin favorites at the top while preserving original order within each group
    return filtered.sort((a, b) => {
      const aFav = isFavorite(a.id) ? 0 : 1;
      const bFav = isFavorite(b.id) ? 0 : 1;
      return aFav - bFav;
    });
  }

  function getBatterById(id) {
    if (!state.battersData || !Array.isArray(state.battersData.batters)) return null;
    return state.battersData.batters.find((b) => b.id === id) || state.battersData.batters[0] || null;
  }

  function getBatterBatchForState(batter) {
    const target = batter || getBatterById(state.batterId);
    if (!target) return null;
    const cupStandard = getCupStandard(state.cupStandardId);
    const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
    if (!m || typeof m.computeBatterBatch !== "function") return null;
    return m.computeBatterBatch({
      batter: target,
      inputMode: state.batterInputMode,
      totalCups: state.cups,
      totalGrams: state.batterGrams,
      cupMl: cupStandard ? cupStandard.ml : 240,
      grinder: state.batterGrinder,
      roomTemp: state.batterRoomTemp
    });
  }

  function getActiveNoteKey() {
    if (state.appMode === "batter") {
      const batter = getBatterById(state.batterId);
      return batter ? `batter:${batter.id}` : `batter:${state.batterId || "classic-idli"}`;
    }
    return state.grainId;
  }

  function buildVirtualBatterGrain(batter) {
    if (!batter) return null;
    const batch = getBatterBatchForState(batter);
    const soakMinutes = batch ? batch.soakMinutes : Math.max(0, Number(batter.soakMinutes) || 0);
    const grindMinutes = batch ? batch.grindMinutes : Math.max(0, Number(batter.grindMinutes) || 0);
    const finalStageMinutes = batch
      ? batch.finalStageMinutes
      : batter.fermented
        ? Math.round(((batter.fermentHours && batter.fermentHours[state.batterRoomTemp]) || 12) * 60)
        : Math.max(0, Number(batter.restMinutes) || 0);
    const waterMl = batch ? batch.waterMl : 0;
    const waterCups = batch ? batch.waterCups : 0;
    return {
      id: `batter:${batter.id}`,
      isBatter: true,
      fermented: Boolean(batter.fermented),
      skipFinalStage: !batter.fermented && finalStageMinutes <= 0,
      grindWaterMl: waterMl,
      grindWaterCups: waterCups,
      name: batter.name,
      subtitle: batter.subtitle,
      region: "India",
      countries: ["India"],
      category: "batter",
      gramsPer240mlCup: 195,
      soakMinutes,
      soakNote: (batter.stageHints && batter.stageHints[0]) || batter.grindCue || "",
      textureNote: batter.grindCue || "",
      safetyNote: batter.safetyNote || "",
      vessels: {
        batter_mode: {
          waterRatio: Number(batter.waterRatioPerTotalCup) || 0.5,
          whistles: null,
          cookMinutes: grindMinutes,
          naturalReleaseMinutes: finalStageMinutes,
          tip: batter.grindCue || ""
        }
      }
    };
  }

  function buildVirtualBatterVessel(batterId) {
    const cleanId = batterId ? String(batterId).replace(/^batter:/, "") : state.batterId;
    const batter = getBatterById(cleanId);
    const batch = batter ? getBatterBatchForState(batter) : null;
    const stageLabels = batter
      ? [trBatterStageLabel(batter, 0), trBatterStageLabel(batter, 1), trBatterStageLabel(batter, 2)]
      : [tOpt("batter.stageSoak", "Soak"), tOpt("batter.stageGrind", "Grind"), tOpt("batter.stageFerment", "Ferment")];
    const baseHints = batter
      ? [trBatterStageHint(batter, 0), trBatterStageHint(batter, 1), trBatterStageHint(batter, 2)]
      : ["Soak ingredients thoroughly.", "Grind to the target texture.", "Ferment or rest covered."];
    const grindCue = batter ? trBatterGrindCue(batter) : "";
    if (batter && batch && batch.waterMl > 0) {
      baseHints[1] = `${tOpt("batter.grindingWater", "Grinding water")}: ~${batch.waterMl} ml. ${grindCue || baseHints[1]}`;
    } else if (batter && grindCue) {
      baseHints[1] = grindCue;
    }
    return {
      id: "batter_mode",
      label: tOpt("app.modeBatter", "Batter"),
      fullLabel: batter && batter.fermented ? "Batter Prep & Ferment" : "Batter Prep & Rest",
      stageLabels,
      stageHints: baseHints,
      safetyNote: batter ? trBatterSafetyNote(batter) : ""
    };
  }

  function getGrainById(id) {
    if (typeof id === "string" && id.startsWith("batter:")) {
      const batter = getBatterById(id.slice("batter:".length));
      return batter ? buildVirtualBatterGrain(batter) : null;
    }
    return getAllGrains().find((g) => g.id === id) || null;
  }

  function getVesselMeta(id) {
    if (id === "batter_mode") {
      const activeTimerId = state.timer && state.timer.grainId;
      return buildVirtualBatterVessel(
        activeTimerId && String(activeTimerId).startsWith("batter:")
          ? activeTimerId
          : state.batterId
      );
    }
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
    if (id === "custom") return tOpt("custom.badge", "Custom");
    const found = state.data.meta.categories.find((c) => c.id === id);
    return found ? found.label : id;
  }

  function getActiveTextureForGrain(grain, vesselId) {
    if (!grain || grain.isBatter || vesselId === "batter_mode") return "standard";
    if (
      isTimerEngaged() &&
      state.timer.grainId === grain.id &&
      state.timer.vessel === vesselId
    ) {
      return normalizeTexture(state.timer.texture);
    }
    return normalizeTexture(state.texture);
  }

  function getEffectiveCookTarget(grain, vesselId, textureOverride = null) {
    const vesselData = grain && grain.vessels && grain.vessels[vesselId];
    const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
    const rawWhistles =
      vesselId === "pressure_cooker" &&
      vesselData &&
      typeof vesselData.whistles === "string" &&
      vesselData.whistles.trim()
        ? vesselData.whistles.trim()
        : "";
    const parsedBaseWhistles =
      m && typeof m.parseWhistleTarget === "function"
        ? m.parseWhistleTarget(rawWhistles)
        : (() => {
            if (!rawWhistles || !/whistle/i.test(rawWhistles)) return null;
            const r = rawWhistles.match(/(\d+)\s*[–—-]\s*(\d+)\s*whistle/i);
            if (r) return Number(r[2]);
            const s = rawWhistles.match(/(\d+)\s*whistle/i);
            return s ? Number(s[1]) : null;
          })();
    const isWhistle = vesselId === "pressure_cooker" && Number.isFinite(parsedBaseWhistles) && parsedBaseWhistles >= 1;
    const baseWaterRatio = vesselData && Number.isFinite(vesselData.waterRatio) ? vesselData.waterRatio : 2;
    const rawBaseCookMinutes = vesselData && Number.isFinite(vesselData.cookMinutes) ? vesselData.cookMinutes : 1;
    const activeTexture = textureOverride
      ? normalizeTexture(textureOverride)
      : grain && grain.isBatter
        ? "standard"
        : normalizeTexture(state.texture);

    const textured =
      m && typeof m.computeTextureAdjustedProfile === "function" && grain && !grain.isBatter && vesselId !== "batter_mode"
        ? m.computeTextureAdjustedProfile({
            category: grain.category,
            baseWaterRatio,
            baseCookMinutes: rawBaseCookMinutes,
            baseWhistles: isWhistle ? parsedBaseWhistles : null,
            texture: activeTexture
          })
        : {
            texture: activeTexture,
            waterDelta: 0,
            waterRatio: baseWaterRatio,
            whistleTarget: isWhistle ? parsedBaseWhistles : null,
            cookMinutes: rawBaseCookMinutes,
            whistleDelta: 0,
            cookPct: 0
          };

    const textureBaseWhistles = isWhistle ? textured.whistleTarget : null;
    const textureBaseCookMinutes = textured.cookMinutes;

    const tweak = grain ? getTweakForSelection(grain.id, vesselId) : { waterPct: 0, cookDelta: 0 };
    const waterPct =
      m && typeof m.clampWaterPct === "function"
        ? m.clampWaterPct(tweak.waterPct)
        : Math.max(MIN_WATER_PCT, Math.min(MAX_WATER_PCT, Math.round(tweak.waterPct / WATER_PCT_STEP) * WATER_PCT_STEP));
    const baseTarget = isWhistle ? textureBaseWhistles : textureBaseCookMinutes;
    const cookDelta =
      m && typeof m.clampCookDelta === "function"
        ? m.clampCookDelta(tweak.cookDelta, baseTarget, { isWhistle })
        : Math.max(
            1 - baseTarget,
            Math.max(isWhistle ? -2 : -5, Math.min(isWhistle ? 3 : 10, Math.round(tweak.cookDelta)))
          );
    return {
      isWhistle,
      texture: textured.texture,
      baseWaterRatio,
      effectiveWaterRatio: textured.waterRatio,
      waterPct,
      cookDelta,
      rawBaseWhistles: isWhistle ? parsedBaseWhistles : null,
      rawBaseCookMinutes,
      baseWhistles: isWhistle ? textureBaseWhistles : null,
      whistleTarget: isWhistle ? Math.max(1, textureBaseWhistles + cookDelta) : null,
      baseCookMinutes: textureBaseCookMinutes,
      cookMinutes: isWhistle ? textureBaseCookMinutes : Math.max(1, textureBaseCookMinutes + cookDelta),
      isTweaked: waterPct !== 0 || cookDelta !== 0
    };
  }

  function getScaledBatchForState(grain, vesselData, cupStandard, textureOverride = null) {
    const eff = grain && vesselData ? getEffectiveCookTarget(grain, state.vessel, textureOverride) : null;
    const waterPct = eff ? eff.waterPct : 0;
    const servingGramsDry =
      grain && grain.nutrition && Number(grain.nutrition.servingGramsDry) > 0
        ? Number(grain.nutrition.servingGramsDry)
        : 60;
    const gramsPer240mlCup = grain ? grain.gramsPer240mlCup : 190;
    const cupMl = cupStandard ? cupStandard.ml : 240;
    const waterRatio = eff ? eff.effectiveWaterRatio : (vesselData ? vesselData.waterRatio : 2);
    const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
    if (m && typeof m.computeScaledBatch === "function") {
      return m.computeScaledBatch({
        inputMode: state.inputMode,
        cups: state.cups,
        grams: state.grams,
        people: state.people,
        gramsPer240mlCup,
        cupMl,
        waterRatio,
        servingGramsDry,
        waterPct
      });
    }
    const gramsPerCup = (cupMl / 240) * gramsPer240mlCup;
    let dryCups = state.cups;
    let grainGrams = Math.round(state.cups * gramsPerCup);
    let activeInputValue = state.cups;
    if (state.inputMode === "g") {
      grainGrams = state.grams;
      dryCups = state.grams / gramsPerCup;
      activeInputValue = state.grams;
    } else if (state.inputMode === "people") {
      grainGrams = Math.round(state.people * servingGramsDry);
      dryCups = grainGrams / gramsPerCup;
      activeInputValue = state.people;
    }
    const baseWaterMl = dryCups * waterRatio * cupMl;
    const waterMl =
      state.inputMode !== "cups" || waterPct !== 0
        ? Math.round((baseWaterMl * (1 + waterPct / 100)) / 5) * 5
        : Math.round(baseWaterMl);
    const waterCups =
      state.inputMode !== "cups" || waterPct !== 0 ? waterMl / cupMl : dryCups * waterRatio;
    return {
      inputMode: state.inputMode,
      activeInputValue,
      dryCups,
      grainGrams,
      waterCups,
      waterMl,
      waterPct,
      gramsPerCup
    };
  }

  function getStageDurationsMs(grain, vesselId, textureOverride = null) {
    const vesselData = grain.vessels[vesselId];
    const effective = getEffectiveCookTarget(grain, vesselId, textureOverride);
    return [
      grain.soakMinutes * 60 * 1000,
      effective.cookMinutes * 60 * 1000,
      vesselData.naturalReleaseMinutes * 60 * 1000
    ];
  }

  /* -------------------- Formatting Helpers -------------------- */

  function formatNumber(value, maxDecimals = 2) {
    const factor = 10 ** maxDecimals;
    return String(Math.round((value + Number.EPSILON) * factor) / factor);
  }

  function getLocalizedUnits() {
    return {
      cup: tOpt("setup.cupSingular", "cup"),
      cups: tOpt("setup.cupPlural", "cups"),
      tbsp: tOpt("info.cupSize.tbspUnit", "tbsp")
    };
  }

  function formatPracticalLocalized(ml, cupMl) {
    const units = getLocalizedUnits();
    if (
      typeof window !== "undefined" &&
      window.GrainRatioMeasurements &&
      typeof window.GrainRatioMeasurements.formatPracticalBreakdown === "function"
    ) {
      return window.GrainRatioMeasurements.formatPracticalBreakdown(ml, cupMl, units);
    }
    return "";
  }

  function formatDryGrainRoundedLocalized(cups, cupMl) {
    const units = getLocalizedUnits();
    if (
      typeof window !== "undefined" &&
      window.GrainRatioMeasurements &&
      typeof window.GrainRatioMeasurements.formatDryGrainPractical === "function"
    ) {
      return window.GrainRatioMeasurements.formatDryGrainPractical(cups, cupMl, units);
    }
    const clean = formatDryGrainCups(cups);
    return clean.text;
  }

  function formatCupUnit(value) {
    const units = getLocalizedUnits();
    if (
      typeof window !== "undefined" &&
      window.GrainRatioMeasurements &&
      typeof window.GrainRatioMeasurements.formatCupUnit === "function"
    ) {
      return window.GrainRatioMeasurements.formatCupUnit(value, units);
    }
    if (!Number.isFinite(value) || value <= 0) return units.cups;
    return value <= 1 + 1e-6 ? units.cup : units.cups;
  }

  function formatDryGrainCups(cups) {
    const units = getLocalizedUnits();
    if (
      typeof window !== "undefined" &&
      window.GrainRatioMeasurements &&
      typeof window.GrainRatioMeasurements.formatDryGrainCups === "function"
    ) {
      return window.GrainRatioMeasurements.formatDryGrainCups(cups, units);
    }
    const unit = formatCupUnit(cups);
    const val = formatNumber(cups);
    return { value: val, unit, text: `${val} ${unit}` };
  }

  function formatCupTbspEquivalent(cupMl) {
    const units = getLocalizedUnits();
    if (
      typeof window !== "undefined" &&
      window.GrainRatioMeasurements &&
      typeof window.GrainRatioMeasurements.formatCupTbspEquivalent === "function"
    ) {
      return window.GrainRatioMeasurements.formatCupTbspEquivalent(cupMl, units);
    }
    return "";
  }

  function formatCupStandardLabel(cupStandard) {
    if (!cupStandard || !cupStandard.label) return "240 ml cup";
    return `${cupStandard.label} cup`;
  }

  function formatCookEstimate(minutes) {
    return `~${formatShortMinutes(minutes)}`;
  }

  function formatWaterMeasurement(waterCups, cupMl) {
    const units = getLocalizedUnits();
    if (
      typeof window !== "undefined" &&
      window.GrainRatioMeasurements &&
      typeof window.GrainRatioMeasurements.formatWaterMeasurement === "function"
    ) {
      return window.GrainRatioMeasurements.formatWaterMeasurement(waterCups, cupMl, units);
    }
    const waterMl = Math.round(waterCups * cupMl);
    const mlText = waterMl.toLocaleString("en-US");
    return {
      mode: "ml",
      isCleanFraction: false,
      waterMl,
      heroValue: mlText,
      heroUnit: "ml",
      secondaryText: `${formatNumber(waterCups)} ${formatCupUnit(waterCups)}`,
      copyText: `${mlText} ml (${formatNumber(waterCups)} ${formatCupUnit(waterCups)})`
    };
  }

  function formatShortMinutes(minutes) {
    const hrUnit = tOpt("batter.unitHr", "hr");
    const minUnit = tOpt("tweaks.minUnit", "min");
    if (minutes <= 0) return `0 ${minUnit}`;
    if (minutes >= 60) {
      const hrs = Math.floor(minutes / 60);
      const mins = minutes % 60;
      return mins === 0 ? `${hrs} ${hrUnit}` : `${hrs} ${hrUnit} ${mins} ${minUnit}`;
    }
    return `${minutes} ${minUnit}`;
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

  function playAlarmPulse() {
    if (state.muted) return;
    playChime();
    triggerHaptic("light");
  }

  function startAlarmLoop() {
    stopAlarmLoop();
    if (!state.timer.alarmRinging) return;
    if (!state.muted) {
      playAlarmPulse();
    }
    alarmIntervalId = window.setInterval(() => {
      if (!state.timer.alarmRinging) {
        stopAlarmLoop();
        return;
      }
      if (!state.muted) {
        playAlarmPulse();
      }
    }, ALARM_REPEAT_MS);
  }

  function stopAlarmLoop() {
    if (alarmIntervalId !== null) {
      window.clearInterval(alarmIntervalId);
      alarmIntervalId = null;
    }
  }

  function isStageMidCountdown() {
    const t = state.timer;
    if (t.allDone || t.awaitingNext) return false;
    if (t.running) return true;
    return t.durationMs > 0 && t.remainingMs > 0 && t.remainingMs < t.durationMs;
  }

  function isUnfinishedSession() {
    const t = state.timer;
    return Boolean(t.alarmRinging || (!t.allDone && isTimerEngaged()));
  }

  function isUnstartedOptionalSoak(grain) {
    const t = state.timer;
    return Boolean(
      t.stageIndex === 0 &&
        !t.running &&
        !t.awaitingNext &&
        !t.allDone &&
        t.remainingMs === t.durationMs &&
        grain &&
        grain.soakOptional
    );
  }

  function renderPendingConfirm() {
    if (!el.cmConfirmBar || !el.cmConfirmText || !el.cmConfirmProceedBtn) return;

    if (!pendingConfirmAction) {
      el.cmConfirmBar.hidden = true;
      if (el.cmSkipBtn) delete el.cmSkipBtn.dataset.confirming;
      if (el.cmResetBtn) delete el.cmResetBtn.dataset.confirming;
      return;
    }

    const wasHidden = el.cmConfirmBar.hidden;
    const t = state.timer;
    const timerVessel = getVesselMeta(t.vessel || state.vessel);
    const stageLabel = timerVessel ? trVesselStage(timerVessel, t.stageIndex) : "";
    const statusWord = t.running
      ? tOpt("cm.statusRunning", "running")
      : tOpt("cm.statusPaused", "paused");

    let message = "";
    if (pendingConfirmAction === "skip") {
      message = tOpt("cm.confirmSkipStage", `${stageLabel} is ${statusWord}. Skip to next stage?`, {
        stage: stageLabel,
        status: statusWord
      });
    } else if (t.alarmRinging) {
      message = tOpt(
        "cm.confirmResetRinging",
        "Alarm is ringing. Reset the timer and silence the alarm?"
      );
    } else if (t.awaitingNext) {
      message = tOpt(
        "cm.confirmResetAwaiting",
        `${stageLabel} is complete and your session is in progress. Reset the timer?`,
        { stage: stageLabel }
      );
    } else if (isStageMidCountdown()) {
      message = tOpt("cm.confirmResetMid", `${stageLabel} is ${statusWord}. Reset the timer?`, {
        stage: stageLabel,
        status: statusWord
      });
    } else {
      message = tOpt(
        "cm.confirmResetProgress",
        `Cooking session is in progress (${stageLabel}). Reset the timer?`,
        { stage: stageLabel }
      );
    }
    const proceedLabel =
      pendingConfirmAction === "skip"
        ? tOpt("cm.confirmSkipBtn", "Skip Stage")
        : tOpt("cm.confirmResetBtn", "Reset timer");

    el.cmConfirmText.textContent = message;
    el.cmConfirmProceedBtn.textContent = proceedLabel;
    if (pendingConfirmAction === "skip") {
      if (el.cmSkipBtn) el.cmSkipBtn.dataset.confirming = "true";
      if (el.cmResetBtn) delete el.cmResetBtn.dataset.confirming;
    } else {
      if (el.cmResetBtn) el.cmResetBtn.dataset.confirming = "true";
      if (el.cmSkipBtn) delete el.cmSkipBtn.dataset.confirming;
    }
    el.cmConfirmBar.hidden = false;
    if (wasHidden && el.cmConfirmCancelBtn && typeof el.cmConfirmCancelBtn.focus === "function") {
      el.cmConfirmCancelBtn.focus();
    }
  }

  function clearSkipConfirmation({ restoreFocus = false } = {}) {
    const hadConfirm = pendingConfirmAction !== null;
    if (hadConfirm) {
      pendingConfirmAction = null;
    }
    renderPendingConfirm();
    if (
      hadConfirm &&
      restoreFocus &&
      lastConfirmTrigger &&
      !lastConfirmTrigger.disabled &&
      !lastConfirmTrigger.hidden &&
      typeof lastConfirmTrigger.focus === "function"
    ) {
      const target = lastConfirmTrigger;
      lastConfirmTrigger = null;
      target.focus();
    } else if (!hadConfirm && restoreFocus) {
      lastConfirmTrigger = null;
    }
  }

  function dismissAlarm({ startNext = false } = {}) {
    unlockAudio();
    triggerHaptic("light");
    stopAlarmLoop();
    cancelTimerNotification();
    clearSkipConfirmation({ restoreFocus: false });

    const t = state.timer;
    const wasRinging = Boolean(t.alarmRinging);
    t.alarmRinging = false;

    if (startNext && t.awaitingNext && t.stageIndex < 2) {
      const grain = getGrainById(t.grainId || state.grainId);
      if (!grain) return;
      const vesselId = t.vessel || state.vessel;
      const vessel = getVesselMeta(vesselId);
      const durations = getStageDurationsMs(grain, vesselId);
      const nextIndex = Math.min(2, t.stageIndex + 1);
      t.stageIndex = nextIndex;
      t.durationMs = durations[nextIndex];
      t.remainingMs = durations[nextIndex];
      t.awaitingNext = false;
      t.whistleConfirmed = false;
      t.running = true;
      t.endTimeMs = Date.now() + t.remainingMs;
      saveState();
      startTimerLoop();
      syncWakeLock();
      const endTimeMs = t.endTimeMs;
      scheduleStageAlarm(endTimeMs, grain, vessel, nextIndex, {
        allowPrompt: !notifPermissionDenied
      });
      renderTimer();
      announce(tOpt("cm.stageStarted", `Stage ${nextIndex + 1} started: ${trVesselStage(vessel, nextIndex)}.`, { num: nextIndex + 1, stage: trVesselStage(vessel, nextIndex) }));
      return;
    }

    stopLiveTimerNotification();
    saveState();
    renderTimer();
    if (wasRinging) {
      announce(tOpt("cm.alarmDismissed", "Alarm dismissed."));
    }
  }

  function syncTimerToSelection(force = false, { skipNativeStop = false } = {}) {
    const useBatter = state.appMode === "batter" && Boolean(getBatterById(state.batterId));
    const targetGrainId = useBatter ? `batter:${state.batterId}` : state.grainId;
    const targetVesselId = useBatter ? "batter_mode" : state.vessel;
    const grain = getGrainById(targetGrainId);
    if (!grain) return;

    if (!force && isTimerEngaged()) {
      return;
    }

    stopTimerLoop();
    stopAlarmLoop();
    clearSkipConfirmation();
    if (!skipNativeStop) {
      cancelTimerNotification();
      stopLiveTimerNotification();
    }
    stopWhistleElapsedLoop();
    stopAutoListen({ skipWakeLockSync: true });
    const activeTexture = useBatter ? "standard" : normalizeTexture(state.texture);
    const durations = getStageDurationsMs(grain, targetVesselId, activeTexture);
    state.timer = {
      grainId: grain.id,
      vessel: targetVesselId,
      stageIndex: 0,
      remainingMs: durations[0],
      durationMs: durations[0],
      running: false,
      endTimeMs: null,
      completedStages: [false, false, false],
      awaitingNext: false,
      allDone: false,
      alarmRinging: false,
      whistleConfirmed: false,
      cookMode: "whistle",
      whistleCount: 0,
      whistleStartedAtMs: null,
      texture: activeTexture
    };
    saveState();
    syncWakeLock();
  }

  function isWhistleCounterEligible(timer, grain, vesselId) {
    if (!timer || !grain) return false;
    if (
      vesselId !== "pressure_cooker" ||
      timer.stageIndex !== 1 ||
      timer.awaitingNext ||
      timer.allDone ||
      timer.alarmRinging
    ) {
      return false;
    }
    return getEffectiveCookTarget(grain, vesselId).isWhistle;
  }

  function isWhistleCounterActive(timer = state.timer, grain = getGrainById(timer.grainId || state.grainId), vesselId = timer.vessel || state.vessel) {
    if (!isWhistleCounterEligible(timer, grain, vesselId)) return false;
    if (timer.running) return false;
    return timer.cookMode !== "timer";
  }

  function formatElapsedClock(ms) {
    const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function stopWhistleElapsedLoop() {
    if (whistleElapsedIntervalId !== null) {
      window.clearInterval(whistleElapsedIntervalId);
      whistleElapsedIntervalId = null;
    }
  }

  /* -------------------- Hands-Free Auto-Listen Whistle Detection -------------------- */

  function isAutoListenActive() {
    return Boolean(autoListenActive || autoListenStarting);
  }

  function loadWhistleSensitivity() {
    try {
      const saved = localStorage.getItem(WHISTLE_SENS_KEY);
      if (saved === "low" || saved === "medium" || saved === "high") {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return "medium";
  }

  function saveWhistleSensitivity(next) {
    try {
      localStorage.setItem(WHISTLE_SENS_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  }

  function hasSeenWhistleExplainer() {
    try {
      return localStorage.getItem(WHISTLE_EXPLAINER_KEY) === "1";
    } catch {
      return false;
    }
  }

  function markWhistleExplainerSeen() {
    try {
      localStorage.setItem(WHISTLE_EXPLAINER_KEY, "1");
    } catch {
      // Ignore storage access errors
    }
  }

  function getAutoListenStatusText() {
    if (autoListenState === "error") {
      if (autoListenErrorCode === "permission-denied") {
        return tOpt("cm.alErrPermission", "Microphone access needed — manual +1 stays ready");
      }
      if (autoListenErrorCode === "no-mic") {
        return tOpt("cm.alErrNoMic", "No microphone found — manual +1 stays ready");
      }
      if (autoListenErrorCode === "mic-busy") {
        return tOpt("cm.alErrBusy", "Microphone busy — manual +1 stays ready");
      }
      if (autoListenErrorCode === "unsupported") {
        return tOpt("cm.alErrUnsupported", "Audio detection unavailable — use manual +1");
      }
      return tOpt("cm.alErrGeneric", "Could not start microphone — manual +1 stays ready");
    }
    if (autoListenState === "calibrating") {
      return tOpt("cm.alCalibrating", "Calibrating room noise…");
    }
    if (autoListenState === "detecting") {
      return tOpt("cm.alDetecting", "Whistle detected… holding");
    }
    if (autoListenState === "cooldown") {
      return tOpt("cm.alCooldown", "Whistle heard · cooldown");
    }
    return tOpt("cm.alListening", "Listening · keep phone near stove");
  }

  function renderAutoListenUI(options = {}) {
    const whistleCounterMode =
      options.whistleCounterMode !== undefined
        ? Boolean(options.whistleCounterMode)
        : isWhistleCounterActive();
    const showPill = whistleCounterMode;
    const isListening = isAutoListenActive();
    const showError = autoListenState === "error" && Boolean(autoListenErrorCode);
    const showStrip = whistleCounterMode && (isListening || showError);

    if (el.cookingModeOverlay && el.cookingModeOverlay.dataset) {
      if (showStrip) {
        el.cookingModeOverlay.dataset.autoListen = "true";
      } else {
        delete el.cookingModeOverlay.dataset.autoListen;
      }
    }

    if (el.cmAutoListenBtn) {
      el.cmAutoListenBtn.hidden = !showPill;
      el.cmAutoListenBtn.setAttribute("aria-pressed", String(isListening));
      if (el.cmAutoListenBtn.dataset) {
        if (isListening) {
          el.cmAutoListenBtn.dataset.active = "true";
        } else {
          delete el.cmAutoListenBtn.dataset.active;
        }
      }
      if (!isListening && autoListenState === "error" && document.activeElement === el.cmAutoListenBtn && typeof el.cmAutoListenBtn.blur === "function") {
        el.cmAutoListenBtn.blur();
      }
    }
    if (el.cmAutoListenLabel) {
      el.cmAutoListenLabel.textContent = isListening
        ? tOpt("cm.autoListenOn", "Listening")
        : tOpt("cm.autoListen", "Auto-listen");
    }

    if (el.cmAutoListenStrip) {
      el.cmAutoListenStrip.hidden = !showStrip;
      if (el.cmAutoListenStrip.dataset) {
        el.cmAutoListenStrip.dataset.state = showStrip ? autoListenState : "idle";
      }
    }
    if (el.cmAutoListenStatusText && showStrip) {
      const statusText = getAutoListenStatusText();
      el.cmAutoListenStatusText.textContent = statusText;
      const diagDetail = autoListenDiagSummary || autoListenErrorName;
      if (
        autoListenState === "error" &&
        diagDetail &&
        typeof document.createElement === "function" &&
        typeof el.cmAutoListenStatusText.appendChild === "function"
      ) {
        const tag = document.createElement("span");
        tag.className = "cm-al-error-tag";
        tag.textContent = ` (${diagDetail})`;
        el.cmAutoListenStatusText.appendChild(tag);
      }
    }
    if (el.cmAutoListenBarFill) {
      const pct = Math.max(0, Math.min(100, Math.round(autoListenLevel * 100)));
      el.cmAutoListenBarFill.style.width = `${pct}%`;
    }
    if (el.cmAutoListenHoldFill) {
      const holdPct =
        autoListenState === "detecting" || autoListenState === "calibrating"
          ? Math.max(0, Math.min(100, Math.round(autoListenProgress * 100)))
          : 0;
      el.cmAutoListenHoldFill.style.width = `${holdPct}%`;
    }
    if (el.cmAutoListenDotMeter && el.cmAutoListenDotMeter.children) {
      const segs = Array.from(el.cmAutoListenDotMeter.children);
      const litCount = Math.max(0, Math.min(segs.length, Math.round(autoListenLevel * segs.length)));
      segs.forEach((seg, idx) => {
        if (!seg || !seg.dataset) return;
        if (idx < litCount) {
          seg.dataset.lit =
            autoListenState === "detecting" || idx >= segs.length - 3 ? "hot" : "true";
        } else {
          delete seg.dataset.lit;
        }
      });
    }
    if (el.cmAutoListenSensGroup && typeof el.cmAutoListenSensGroup.querySelectorAll === "function") {
      const btns = el.cmAutoListenSensGroup.querySelectorAll("[data-sensitivity]");
      btns.forEach((btn) => {
        if (!btn || !btn.dataset) return;
        btn.setAttribute("aria-pressed", String(btn.dataset.sensitivity === autoListenSensitivity));
      });
    }
  }

  function stopAutoListen({ clearError = true, skipWakeLockSync = false } = {}) {
    const hadActivity = Boolean(autoListenController || autoListenActive || autoListenStarting);
    autoListenActive = false;
    autoListenStarting = false;
    autoListenLevel = 0;
    autoListenProgress = 0;
    if (autoListenController) {
      const ctrl = autoListenController;
      autoListenController = null;
      ctrl.stop();
    }
    if (clearError) {
      autoListenState = "idle";
      autoListenErrorCode = "";
      autoListenErrorName = "";
      autoListenDiagSummary = "";
    }
    renderAutoListenUI();
    if (hadActivity && !skipWakeLockSync) {
      syncWakeLock();
    }
  }

  function shouldPreferNativeWhistleAudio() {
    try {
      return localStorage.getItem(WHISTLE_PREFER_NATIVE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function ensureAutoListenController() {
    if (autoListenController) return autoListenController;
    const api = typeof window !== "undefined" ? window.GrainCueWhistleDetector : null;
    const factory =
      api && typeof api.createAutoWhistleController === "function"
        ? api.createAutoWhistleController
        : api && typeof api.createWhistleMicController === "function"
          ? api.createWhistleMicController
          : null;
    if (!factory) {
      return null;
    }
    autoListenController = factory({
      sensitivity: autoListenSensitivity,
      preferNative: shouldPreferNativeWhistleAudio(),
      onFrame: (frame) => {
        if (!autoListenActive) return;
        autoListenState = frame.state || "listening";
        autoListenLevel = Number.isFinite(frame.level) ? frame.level : 0;
        autoListenProgress = Number.isFinite(frame.progress) ? frame.progress : 0;
        renderAutoListenUI({ whistleCounterMode: isWhistleCounterActive() });
      },
      onWhistle: () => {
        if (!autoListenActive) return;
        // Invoke exact same increment handler as manual +1 Whistle
        handleWhistleIncrement();
      },
      onError: (info) => {
        autoListenActive = false;
        autoListenStarting = false;
        autoListenLevel = 0;
        autoListenProgress = 0;
        autoListenState = "error";
        autoListenErrorCode = (info && info.code) || "error";
        autoListenErrorName =
          (info && typeof info.errorName === "string" && info.errorName) ||
          (info && info.error && typeof info.error.name === "string" ? info.error.name : "");
        autoListenDiagSummary =
          info && info.diagnostic && typeof info.diagnostic.summary === "string"
            ? info.diagnostic.summary
            : "";
        if (autoListenController) {
          const ctrl = autoListenController;
          autoListenController = null;
          ctrl.stop();
        }
        renderAutoListenUI();
        syncWakeLock();
      }
    });
    return autoListenController;
  }

  async function startAutoListen() {
    if (isAutoListenActive()) return;
    if (!isWhistleCounterActive() || !isCookingModeOpen()) return;

    autoListenSensitivity = loadWhistleSensitivity();
    autoListenErrorCode = "";
    autoListenErrorName = "";
    autoListenDiagSummary = "";
    autoListenState = "calibrating";
    autoListenLevel = 0;
    autoListenProgress = 0;
    autoListenStarting = true;

    // Wake Lock Synergy: turn Screen on automatically when Auto-listen turns ON
    if (!state.keepAwake) {
      state.keepAwake = true;
      saveState();
    }
    renderAutoListenUI({ whistleCounterMode: true });
    syncWakeLock();

    const ctrl = ensureAutoListenController();
    if (!ctrl) {
      autoListenStarting = false;
      autoListenActive = false;
      autoListenState = "error";
      autoListenErrorCode = "unsupported";
      autoListenErrorName = "";
      autoListenDiagSummary = "diag:no-detector";
      renderAutoListenUI({ whistleCounterMode: true });
      syncWakeLock();
      return;
    }

    ctrl.setSensitivity(autoListenSensitivity);
    autoListenActive = true;
    const res = await ctrl.start();
    if (!res || !res.ok) {
      if (res && res.code === "cancelled") {
        return;
      }
      if (autoListenController === ctrl) {
        autoListenController = null;
        ctrl.stop();
      }
      autoListenStarting = false;
      autoListenActive = false;
      if (autoListenState !== "error") {
        autoListenState = "error";
        autoListenErrorCode = (res && res.code) || "error";
        autoListenErrorName = (res && typeof res.errorName === "string") ? res.errorName : "";
        autoListenDiagSummary =
          res && res.diagnostic && typeof res.diagnostic.summary === "string"
            ? res.diagnostic.summary
            : "";
      }
      renderAutoListenUI();
      syncWakeLock();
      return;
    }

    autoListenStarting = false;
    if (!isWhistleCounterActive() || !isCookingModeOpen()) {
      stopAutoListen();
      return;
    }
    renderAutoListenUI({ whistleCounterMode: true });
    syncWakeLock();
  }

  function setAutoListenSensitivity(next) {
    if (next !== "low" && next !== "medium" && next !== "high") return;
    triggerHaptic("light");
    autoListenSensitivity = next;
    saveWhistleSensitivity(next);
    if (autoListenController && typeof autoListenController.setSensitivity === "function") {
      autoListenController.setSensitivity(next);
    }
    renderAutoListenUI();
  }

  function openWhistlePrivacyModal(triggerEl = null) {
    if (!el.whistlePrivacyModal) return;
    lastWhistlePrivacyTrigger = triggerEl || el.cmAutoListenBtn || document.activeElement;
    triggerHaptic("light");
    el.whistlePrivacyModal.hidden = false;
    pushDialogLayer("whistlePrivacyModal");
    if (el.whistlePrivacyAllowBtn && typeof el.whistlePrivacyAllowBtn.focus === "function") {
      el.whistlePrivacyAllowBtn.focus();
    }
  }

  function closeWhistlePrivacyModal({ fromPopstate = false, restoreFocus = true } = {}) {
    if (!el.whistlePrivacyModal || el.whistlePrivacyModal.hidden) return;
    el.whistlePrivacyModal.hidden = true;
    popDialogLayer("whistlePrivacyModal", { fromPopstate });
    if (restoreFocus) {
      restoreTriggerFocus(lastWhistlePrivacyTrigger, el.cmAutoListenBtn);
      lastWhistlePrivacyTrigger = null;
    }
  }

  function handleAutoListenToggle() {
    if (!isWhistleCounterActive()) return;
    triggerHaptic("light");
    if (isAutoListenActive()) {
      stopAutoListen();
      return;
    }
    if (!hasSeenWhistleExplainer()) {
      openWhistlePrivacyModal(el.cmAutoListenBtn);
      return;
    }
    startAutoListen();
  }

  function updateWhistleElapsedDisplay() {
    if (!el.cmWhistleElapsed) return;
    const t = state.timer;
    const elapsedMs = t.whistleStartedAtMs ? Math.max(0, Date.now() - t.whistleStartedAtMs) : 0;
    el.cmWhistleElapsed.textContent = formatElapsedClock(elapsedMs);
  }

  function startWhistleElapsedLoop() {
    stopWhistleElapsedLoop();
    updateWhistleElapsedDisplay();
    if (typeof window !== "undefined" && typeof window.setInterval === "function") {
      whistleElapsedIntervalId = window.setInterval(updateWhistleElapsedDisplay, 1000);
    }
  }

  function setCookMode(nextMode) {
    const mode = nextMode === "timer" ? "timer" : "whistle";
    const t = state.timer;
    const grain = getGrainById(t.grainId || state.grainId);
    const vesselId = t.vessel || state.vessel;
    if (!isWhistleCounterEligible(t, grain, vesselId)) return;
    if (t.cookMode === mode) return;
    triggerHaptic("light");
    if (mode === "whistle" && t.running) {
      // Pause countdown cleanly when switching to whistle counter
      t.remainingMs = Math.max(0, (t.endTimeMs || Date.now()) - Date.now());
      t.running = false;
      t.endTimeMs = null;
      stopTimerLoop();
      cancelTimerNotification();
      stopLiveTimerNotification();
    } else if (mode === "timer") {
      stopWhistleElapsedLoop();
      stopAutoListen({ skipWakeLockSync: true });
    }
    t.cookMode = mode;
    saveState();
    syncWakeLock();
    renderTimer();
  }

  function handleWhistleIncrement() {
    const t = state.timer;
    const grain = getGrainById(t.grainId || state.grainId);
    const vesselId = t.vessel || state.vessel;
    if (!isWhistleCounterActive(t, grain, vesselId)) return;
    const effective = getEffectiveCookTarget(grain, vesselId, getActiveTextureForGrain(grain, vesselId));
    const target = Math.max(1, effective.whistleTarget || 1);

    unlockAudio();
    triggerHaptic("light");
    clearSkipConfirmation({ restoreFocus: false });

    if (!t.whistleStartedAtMs) {
      t.whistleStartedAtMs = Date.now();
    }
    const nextCount = Math.min(target, (Number(t.whistleCount) || 0) + 1);
    t.whistleCount = nextCount;

    if (nextCount >= target) {
      // Stage complete: shut off mic immediately, play chime + haptic, auto-advance to Pressure Release
      stopAutoListen({ skipWakeLockSync: true });
      stopWhistleElapsedLoop();
      stopTimerLoop();
      cancelTimerNotification();
      stopLiveTimerNotification({ clearAlarm: true });
      if (!state.muted && typeof playChime === "function") {
        playChime();
      }
      const durations = getStageDurationsMs(grain, vesselId);
      t.completedStages[0] = true;
      t.completedStages[1] = true;
      t.stageIndex = 2;
      t.durationMs = durations[2];
      t.remainingMs = durations[2];
      t.running = false;
      t.endTimeMs = null;
      t.awaitingNext = false;
      t.allDone = false;
      t.alarmRinging = false;
      t.whistleConfirmed = false;
      t.whistleCount = 0;
      t.whistleStartedAtMs = null;
      saveState();
      syncWakeLock();
      renderTimer();
      announce(
        tOpt(
          "cm.whistleCompleteAnnounce",
          `All ${target} whistles counted. Turn off heat and start release.`,
          { target }
        )
      );
      return;
    }

    startWhistleElapsedLoop();
    saveState();
    renderTimer();
    announce(
      tOpt("cm.whistleCountedAnnounce", `${nextCount} of ${target} whistles`, {
        count: nextCount,
        target
      })
    );
  }

  function handleWhistleDecrement() {
    const t = state.timer;
    const grain = getGrainById(t.grainId || state.grainId);
    const vesselId = t.vessel || state.vessel;
    if (!isWhistleCounterActive(t, grain, vesselId)) return;
    const current = Number(t.whistleCount) || 0;
    if (current <= 0) return;

    triggerHaptic("light");
    const nextCount = Math.max(0, current - 1);
    t.whistleCount = nextCount;
    if (nextCount === 0) {
      t.whistleStartedAtMs = null;
      stopWhistleElapsedLoop();
    }
    const target = Math.max(1, getEffectiveCookTarget(grain, vesselId, getActiveTextureForGrain(grain, vesselId)).whistleTarget || 1);
    saveState();
    renderTimer();
    announce(
      tOpt("cm.whistleCountedAnnounce", `${nextCount} of ${target} whistles`, {
        count: nextCount,
        target
      })
    );
  }

  function handleWhistleReset() {
    const t = state.timer;
    const grain = getGrainById(t.grainId || state.grainId);
    const vesselId = t.vessel || state.vessel;
    if (!isWhistleCounterActive(t, grain, vesselId)) return;
    triggerHaptic("light");
    stopAutoListen();
    t.whistleCount = 0;
    t.whistleStartedAtMs = null;
    stopWhistleElapsedLoop();
    saveState();
    renderTimer();
    announce(tOpt("cm.whistleResetAnnounce", "Whistle count reset."));
  }

  function shouldShowFirstWhistleControl(timer, grain, vesselId) {
    if (!timer || !grain) return false;
    if (isWhistleCounterActive(timer, grain, vesselId)) return false;
    return Boolean(
      vesselId === "pressure_cooker" &&
        timer.stageIndex === 1 &&
        !timer.awaitingNext &&
        !timer.allDone &&
        !timer.alarmRinging
    );
  }

  function getWhistleCueState(timer, grain, vesselId) {
    if (!shouldShowFirstWhistleControl(timer, grain, vesselId)) return null;
    const vesselData = grain.vessels && grain.vessels.pressure_cooker;
    const cookMins =
      vesselData && Number.isFinite(vesselData.cookMinutes)
        ? vesselData.cookMinutes
        : Math.max(1, Math.round((timer.durationMs || 0) / 60000));
    const rawWhistles =
      vesselData && typeof vesselData.whistles === "string" && vesselData.whistles.trim()
        ? vesselData.whistles.trim()
        : "";
    const whistlesText = rawWhistles ? trGrainWhistles(grain, "pressure_cooker", rawWhistles) : "";
    const whistlesInline = formatInlineWhistles(whistlesText);
    const isFresh =
      !timer.running &&
      !timer.whistleConfirmed &&
      timer.durationMs > 0 &&
      timer.remainingMs >= timer.durationMs;

    if (timer.whistleConfirmed) {
      if (timer.running) {
        return {
          phase: "anchored_running",
          anchored: true,
          buttonLabel: tOpt("cm.whistleRestartBtn", "Restart from first whistle"),
          statusText: tOpt("cm.whistleStatusAnchoredRun", "First whistle logged · follow model manual"),
          hintText: whistlesInline
            ? tOpt(
                "cm.whistleHintAnchored",
                `Whistle counts are estimates: ${whistlesInline}, not a doneness test. Follow your model manual.`,
                { whistles: whistlesInline }
              )
            : tOpt("cm.whistleHintLowerHeat", "Lower heat slightly as directed by your model manual."),
          subStatusText: tOpt("cm.whistleSubRun", "Cooking · lower heat")
        };
      }
      return {
        phase: "anchored_paused",
        anchored: true,
        buttonLabel: tOpt("cm.whistleRestartBtn", "Restart from first whistle"),
        statusText: tOpt("cm.whistleStatusAnchoredPause", "Paused after first whistle"),
        hintText: tOpt("cm.whistleHintPaused", "Timer paused after first whistle."),
        subStatusText: tOpt("cm.paused", "Paused")
      };
    }

    if (timer.running) {
      return {
        phase: "running_unanchored",
        anchored: false,
        buttonLabel: tOpt("cm.firstWhistle", "First whistle heard"),
        statusText: tOpt("cm.whistleStatusRun", `Hear the first whistle? Tap to restart ${cookMins} min`, { mins: cookMins }),
        hintText: tOpt("cm.whistleHintPressure", "Pressure cooking"),
        subStatusText: tOpt("cm.whistleSubCounting", "Counting down…")
      };
    }

    if (isFresh) {
      return {
        phase: "waiting",
        anchored: false,
        buttonLabel: tOpt("cm.firstWhistle", "First whistle heard"),
        statusText: tOpt("cm.whistleStatusWait", "Waiting for first whistle"),
        hintText: tOpt(
          "cm.whistleHintWait",
          "Follow your model manual for when timing starts. Whistles are estimates, not a universal pressure signal."
        ),
        subStatusText: tOpt("cm.whistleSubWait", "Waiting for first whistle")
      };
    }

    return {
      phase: "paused_unanchored",
      anchored: false,
      buttonLabel: tOpt("cm.firstWhistle", "First whistle heard"),
      statusText: tOpt("cm.whistleStatusPause", `Paused · tap to start ${cookMins} min from first whistle`, { mins: cookMins }),
      hintText: tOpt("cm.paused", "Paused"),
      subStatusText: tOpt("cm.paused", "Paused")
    };
  }

  function formatInlineWhistles(text, style = "comma") {
    const raw = String(text || "").trim();
    if (!raw) return "";
    // Match ASCII (...) or fullwidth （...） trailing heat modifier
    const m = raw.match(/^(.+?)\s*(?:\(([^()]+)\)|（([^（）]+)）)\s*$/);
    if (!m) return raw;
    const base = m[1].trim();
    const heat = (m[2] || m[3] || "").trim();
    if (!heat) return base;
    if (style === "on" && state.lang === "en") {
      return `${base} on ${heat}`;
    }
    return `${base}, ${heat}`;
  }

  function handleFirstWhistleHeard() {
    const t = state.timer;
    const grain = getGrainById(t.grainId || state.grainId);
    const vesselId = t.vessel || state.vessel;
    if (!t.running && !isTimerEngaged() && isUnvalidatedRajmaPreset(grain, vesselId)) {
      return;
    }
    if (!shouldShowFirstWhistleControl(t, grain, vesselId)) return;

    const vessel = getVesselMeta(vesselId);
    const durations = getStageDurationsMs(grain, vesselId);
    const cookDurationMs = durations[1];

    unlockAudio();
    triggerHaptic("light");
    clearSkipConfirmation();
    stopAlarmLoop();
    cancelTimerNotification();

    t.grainId = grain.id;
    t.vessel = vesselId;
    t.stageIndex = 1;
    t.durationMs = cookDurationMs;
    t.remainingMs = cookDurationMs;
    t.running = true;
    t.awaitingNext = false;
    t.allDone = false;
    t.alarmRinging = false;
    t.whistleConfirmed = true;
    t.endTimeMs = Date.now() + cookDurationMs;

    startTimerLoop();
    syncWakeLock();
    scheduleStageAlarm(t.endTimeMs, grain, vessel, 1, { allowPrompt: true });
    saveState();
    renderTimer();
    announce(
      tOpt("cm.whistleConfirmed", "First whistle confirmed. Stage 2 cook countdown started.")
    );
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

  function handleStageComplete(withAlarm = false) {
    stopTimerLoop();
    stopAutoListen({ skipWakeLockSync: true });
    clearSkipConfirmation({ restoreFocus: false });
    cancelTimerNotification();
    // Only clear notification 1002 on explicit skip (withAlarm === false); natural completion keeps 1002 intact.
    stopLiveTimerNotification({ clearAlarm: !withAlarm });
    const t = state.timer;
    t.running = false;
    t.endTimeMs = null;
    t.remainingMs = 0;
    t.whistleConfirmed = false;
    t.completedStages[t.stageIndex] = true;

    const completedGrain = getGrainById(t.grainId || state.grainId);
    const shouldFinishNow =
      t.stageIndex >= 2 ||
      (t.stageIndex === 1 && completedGrain && completedGrain.skipFinalStage);
    if (!shouldFinishNow) {
      // Pause between stages so user can drain/seal the pot before starting next stage
      t.awaitingNext = true;
      t.allDone = false;
    } else {
      t.awaitingNext = false;
      t.allDone = true;
      renderMindfulQuote();
    }

    if (withAlarm) {
      t.alarmRinging = true;
      if (!document.hidden) {
        startAlarmLoop();
      }
    } else {
      t.alarmRinging = false;
      stopAlarmLoop();
    }
    saveState();
    syncWakeLock();
    renderTimer();
    if (withAlarm) {
      // When Cooking Mode is open, #cmAlarmBanner (role="alert") already announces assertively.
      if (!isCookingModeOpen()) {
        const timerGrain = getGrainById(t.grainId || state.grainId);
        const timerVessel = getVesselMeta(t.vessel || state.vessel);
        if (timerGrain && timerVessel) {
          const copy = getStageCompletionCopy(timerGrain, timerVessel, t.stageIndex);
          announce(copy.headline, { assertive: true });
        }
      }
    } else {
      announce(tOpt("cm.allStagesComplete", "All stages complete."));
    }
  }

  function handleTimerPrimaryAction() {
    unlockAudio();
    triggerHaptic("light");
    clearSkipConfirmation({ restoreFocus: false });
    const t = state.timer;
    const grain = getGrainById(t.grainId || state.grainId);
    if (!grain) return;
    const vesselId = t.vessel || state.vessel;
    if (!t.running && !isTimerEngaged() && isUnvalidatedRajmaPreset(grain, vesselId)) {
      return;
    }
    const vessel = getVesselMeta(vesselId);
    const durations = getStageDurationsMs(grain, vesselId);

    if (t.allDone) {
      if (t.alarmRinging) {
        dismissAlarm({ startNext: false });
        return;
      }
      finishCookingFromOverlay({ closeOverlay: true });
      return;
    }

    if (t.awaitingNext) {
      dismissAlarm({ startNext: true });
      return;
    }

    if (isWhistleCounterActive(t, grain, vesselId)) {
      handleWhistleIncrement();
      return;
    }

    const stageLabel =
      t.stageIndex === 0 && grain.soakOptional
        ? "Optional Soak"
        : vessel.stageLabels[t.stageIndex];
    let transitionMessage = "";

    if (t.running) {
      t.remainingMs = Math.max(0, t.endTimeMs - Date.now());
      t.running = false;
      t.endTimeMs = null;
      stopTimerLoop();
      cancelTimerNotification();
      stopLiveTimerNotification();
      transitionMessage = tOpt("cm.stagePaused", `Stage ${t.stageIndex + 1} paused: ${trVesselStage(vessel, t.stageIndex)}.`, { num: t.stageIndex + 1, stage: trVesselStage(vessel, t.stageIndex) });
    } else {
      const isFresh = t.remainingMs <= 0 || t.remainingMs === t.durationMs;
      if (t.remainingMs <= 0) {
        t.durationMs = durations[t.stageIndex];
        t.remainingMs = durations[t.stageIndex];
      }
      t.running = true;
      t.endTimeMs = Date.now() + t.remainingMs;
      startTimerLoop();
      const endTimeMs = t.endTimeMs;
      const stageIndex = t.stageIndex;
      scheduleStageAlarm(endTimeMs, grain, vessel, stageIndex, {
        allowPrompt: true
      });
      transitionMessage = isFresh
        ? tOpt("cm.stageStarted", `Stage ${t.stageIndex + 1} started: ${trVesselStage(vessel, t.stageIndex)}.`, { num: t.stageIndex + 1, stage: trVesselStage(vessel, t.stageIndex) })
        : tOpt("cm.stageResumed", `Stage ${t.stageIndex + 1} resumed: ${trVesselStage(vessel, t.stageIndex)}.`, { num: t.stageIndex + 1, stage: trVesselStage(vessel, t.stageIndex) });
    }

    saveState();
    syncWakeLock();
    renderTimer();
    announce(transitionMessage);
  }

  function handleAddMinute() {
    const t = state.timer;
    if (t.allDone || t.awaitingNext) return;
    const grain = getGrainById(t.grainId || state.grainId);
    if (!grain) return;
    const vesselId = t.vessel || state.vessel;
    if (!t.running && !isTimerEngaged() && isUnvalidatedRajmaPreset(grain, vesselId)) {
      return;
    }
    const vessel = getVesselMeta(vesselId);
    const ONE_MIN_MS = 60000;

    triggerHaptic("light");
    clearSkipConfirmation({ restoreFocus: false });

    const baseRemaining =
      t.running && t.endTimeMs !== null ? Math.max(0, t.endTimeMs - Date.now()) : t.remainingMs;
    t.remainingMs = baseRemaining + ONE_MIN_MS;
    t.durationMs = Math.max(t.durationMs + ONE_MIN_MS, t.remainingMs);

    if (t.running) {
      t.endTimeMs = Date.now() + t.remainingMs;
      scheduleStageAlarm(t.endTimeMs, grain, vessel, t.stageIndex, {
        allowPrompt: false
      });
    }

    saveState();
    renderTimer();
    announce(tOpt("cm.addedMinute", "Added 1 minute."));
  }

  function jumpToStage(index, { silent = false } = {}) {
    triggerHaptic("light");
    const t = state.timer;
    const grain = getGrainById(t.grainId || state.grainId);
    if (!grain) return;
    const vesselId = t.vessel || state.vessel;
    const vessel = getVesselMeta(vesselId);
    const durations = getStageDurationsMs(grain, vesselId);

    stopTimerLoop();
    stopWhistleElapsedLoop();
    stopAutoListen({ skipWakeLockSync: true });
    stopAlarmLoop();
    clearSkipConfirmation({ restoreFocus: false });
    cancelTimerNotification();
    stopLiveTimerNotification();
    t.running = false;
    t.endTimeMs = null;
    t.awaitingNext = false;
    t.allDone = false;
    t.alarmRinging = false;
    t.whistleConfirmed = false;
    t.whistleCount = 0;
    t.whistleStartedAtMs = null;
    t.cookMode = "whistle";
    t.stageIndex = index;
    t.durationMs = durations[index];
    t.remainingMs = durations[index];

    // Mark earlier stages completed only when skipping forward from reset/active
    t.completedStages = [index > 0, index > 1, false];

    saveState();
    syncWakeLock();
    renderTimer();
    if (!silent && vessel && vessel.stageLabels[index]) {
      announce(tOpt("cm.stageMoved", `Moved to Stage ${index + 1}: ${trVesselStage(vessel, index)}.`, { num: index + 1, stage: trVesselStage(vessel, index) }));
    }
  }

  function executeSkipStage() {
    clearSkipConfirmation({ restoreFocus: false });
    const t = state.timer;
    const timerGrain = getGrainById(t.grainId || state.grainId);
    const target = t.awaitingNext ? Math.min(2, t.stageIndex + 1) : t.stageIndex + 1;
    if (timerGrain && timerGrain.isBatter && timerGrain.skipFinalStage && t.stageIndex === 1) {
      t.completedStages[1] = true;
      t.completedStages[2] = true;
      handleStageComplete(false);
    } else if (target <= 2) {
      jumpToStage(target);
    } else {
      handleStageComplete(false);
    }
    if (el.cmPrimaryBtn && typeof el.cmPrimaryBtn.focus === "function") {
      el.cmPrimaryBtn.focus();
    }
  }

  function executeResetTimer() {
    clearSkipConfirmation({ restoreFocus: false });
    stopAutoListen();
    triggerHaptic("light");
    syncTimerToSelection(true);
    renderTimer();
    if (isSetupsModalOpen()) {
      if (setupsUiMode && setupsUiMode.type === "finish-session") setupsUiMode = null;
      setupsTimerError = "";
      renderSetupsModal();
    }
    announce(tOpt("cm.timerReset", "Timer reset."));
    if (el.cmPrimaryBtn && typeof el.cmPrimaryBtn.focus === "function") {
      el.cmPrimaryBtn.focus();
    }
  }

  function handleSkipStage() {
    const t = state.timer;
    if (t.allDone) return;
    const timerGrain = getGrainById(t.grainId || state.grainId);

    // An unstarted optional soak can always be skipped in a single tap with no confirmation dialog.
    if (isUnstartedOptionalSoak(timerGrain)) {
      executeSkipStage();
      return;
    }

    if (isStageMidCountdown()) {
      triggerHaptic("light");
      if (pendingConfirmAction === "skip") {
        clearSkipConfirmation({ restoreFocus: true });
      } else {
        lastConfirmTrigger = el.cmSkipBtn || document.activeElement;
        pendingConfirmAction = "skip";
        renderPendingConfirm();
      }
      return;
    }

    executeSkipStage();
  }

  function handleResetTimer() {
    if (isWhistleCounterActive(state.timer)) {
      handleWhistleReset();
      return;
    }

    if (isUnfinishedSession()) {
      triggerHaptic("light");
      if (pendingConfirmAction === "reset") {
        clearSkipConfirmation({ restoreFocus: true });
      } else {
        lastConfirmTrigger = el.cmResetBtn || document.activeElement;
        pendingConfirmAction = "reset";
        renderPendingConfirm();
      }
      return;
    }

    if (getTimerSessionState() === "completed_dismissed") {
      triggerHaptic("light");
      finishCookingFromOverlay({ closeOverlay: false });
      return;
    }

    executeResetTimer();
  }

  function restoreActiveTimerAfterLoad({ skipNativeStart = false } = {}) {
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
        handleStageComplete(true);
      } else {
        t.remainingMs = remaining;
        startTimerLoop();
        syncWakeLock();
        if (!skipNativeStart) {
          const grain = getGrainById(t.grainId);
          const vessel = getVesselMeta(t.vessel);
          const endTimeMs = t.endTimeMs;
          const stageIndex = t.stageIndex;
          scheduleStageAlarm(endTimeMs, grain, vessel, stageIndex, {
            allowPrompt: false
          });
        }
      }
    } else {
      if (t.alarmRinging && !document.hidden) {
        startAlarmLoop();
      }
    }
  }

  /* -------------------- Unified Dialog Manager -------------------- */

  const DIALOG_IDS = [
    "cookingModeOverlay",
    "grainPickerModal",
    "batterPickerModal",
    "notesSheetModal",
    "infoModal",
    "setupsModal",
    "langModal",
    "whistlePrivacyModal",
    "customGrainModal"
  ];

  function getModalElement(id) {
    return el[id] || null;
  }

  function isModalOpen(id) {
    const node = getModalElement(id);
    return Boolean(node && !node.hidden);
  }

  function setContainerInert(node, isInert) {
    if (!node) return;
    if ("inert" in node || isInert) {
      node.inert = Boolean(isInert);
    }
    if (isInert) {
      node.setAttribute("aria-hidden", "true");
    } else if (typeof node.removeAttribute === "function") {
      node.removeAttribute("aria-hidden");
    }
  }

  function syncModalLayers() {
    // Keep dialogStack aligned with actual hidden states in case a test toggled .hidden directly.
    dialogStack = dialogStack.filter((id) => isModalOpen(id));
    const topId = dialogStack.length > 0 ? dialogStack[dialogStack.length - 1] : null;

    if (document.body && document.body.classList) {
      const anyDrawerOpen =
        isModalOpen("grainPickerModal") ||
        isModalOpen("batterPickerModal") ||
        isModalOpen("infoModal") ||
        isModalOpen("notesSheetModal") ||
        isModalOpen("setupsModal") ||
        isModalOpen("langModal") ||
        isModalOpen("whistlePrivacyModal") ||
        isModalOpen("customGrainModal");
      if (anyDrawerOpen) {
        document.body.classList.add("drawer-open");
      } else {
        document.body.classList.remove("drawer-open");
      }
      if (isModalOpen("cookingModeOverlay")) {
        document.body.classList.add("cooking-mode-open");
      } else {
        document.body.classList.remove("cooking-mode-open");
      }
    }

    // Never mark #srAnnouncer or #srAssertiveAnnouncer inert or aria-hidden.
    if (topId) {
      setContainerInert(el.appShell, true);
      DIALOG_IDS.forEach((id) => {
        const node = getModalElement(id);
        if (!node) return;
        setContainerInert(node, id !== topId);
      });
    } else {
      setContainerInert(el.appShell, false);
      DIALOG_IDS.forEach((id) => {
        const node = getModalElement(id);
        if (!node) return;
        setContainerInert(node, false);
      });
    }
  }

  function getFocusableElements(container) {
    if (!container || typeof container.querySelectorAll !== "function") return [];
    const selector =
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const raw = Array.from(container.querySelectorAll(selector));
    return raw.filter((node) => {
      if (!node || node.disabled || node.hidden) return false;
      if (typeof node.closest === "function" && node.closest("[hidden]")) return false;
      if (node.getAttribute && node.getAttribute("aria-hidden") === "true") return false;
      return true;
    });
  }

  function trapDialogFocus(event) {
    if (!event || event.key !== "Tab") return;
    let activeContainer = null;
    if (pendingConfirmAction && isCookingModeOpen() && el.cmConfirmBar && !el.cmConfirmBar.hidden) {
      activeContainer = el.cmConfirmBar;
    } else if (
      setupsUiMode &&
      setupsUiMode.type === "finish-session" &&
      isSetupsModalOpen() &&
      el.setupsFinishConfirmBox &&
      !el.setupsFinishConfirmBox.hidden
    ) {
      activeContainer = el.setupsFinishConfirmBox;
    } else if (
      setupsUiMode &&
      setupsUiMode.type === "delete" &&
      isSetupsModalOpen() &&
      el.setupsList &&
      typeof el.setupsList.querySelector === "function"
    ) {
      activeContainer = el.setupsList.querySelector(".setups-delete-confirm") || el.setupsModal;
    } else if (dialogStack.length > 0) {
      activeContainer = getModalElement(dialogStack[dialogStack.length - 1]);
    }
    if (!activeContainer) return;

    const focusables = getFocusableElements(activeContainer);
    if (focusables.length === 0) {
      if (typeof event.preventDefault === "function") event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const current = document.activeElement;
    const inside =
      typeof activeContainer.contains === "function"
        ? activeContainer.contains(current)
        : focusables.includes(current);

    if (!inside) {
      if (typeof event.preventDefault === "function") event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && current === first) {
      if (typeof event.preventDefault === "function") event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && current === last) {
      if (typeof event.preventDefault === "function") event.preventDefault();
      first.focus();
    }
  }

  function pushDialogLayer(id) {
    dialogStack = dialogStack.filter((item) => item !== id);
    dialogStack.push(id);
    if (
      typeof window !== "undefined" &&
      window.history &&
      typeof window.history.pushState === "function"
    ) {
      try {
        dialogHistorySeq += 1;
        const depth = dialogHistorySeq;
        window.history.pushState({ grainCueDialog: id, grainCueDepth: depth }, "");
        dialogHistoryDepths.set(id, depth);
      } catch {
        dialogHistoryDepths.delete(id);
      }
    }
    syncModalLayers();
  }

  function popDialogLayer(id, { fromPopstate = false } = {}) {
    dialogStack = dialogStack.filter((item) => item !== id);
    syncModalLayers();

    if (!fromPopstate && dialogHistoryDepths.has(id)) {
      dialogHistoryDepths.delete(id);
      if (
        typeof window !== "undefined" &&
        window.history &&
        typeof window.history.back === "function"
      ) {
        try {
          window.history.back();
        } catch {
          // Ignore history errors in restricted WebViews
        }
      }
    } else if (fromPopstate) {
      dialogHistoryDepths.delete(id);
    }
  }

  function restoreTriggerFocus(triggerEl, fallbackEl = null) {
    const candidates = [triggerEl, fallbackEl];
    for (const target of candidates) {
      if (!target || typeof target.focus !== "function") continue;
      if (target.disabled || target.hidden) continue;
      if (typeof target.closest === "function" && target.closest("[hidden]")) continue;
      target.focus();
      return;
    }
  }

  function handleDialogPopstate(event) {
    // Sync stack against actual DOM visibility
    dialogStack = dialogStack.filter((id) => isModalOpen(id));
    if (dialogStack.length === 0) return;

    const topId = dialogStack[dialogStack.length - 1];
    const topDepth = dialogHistoryDepths.get(topId) || 0;
    const nextState = event && event.state;

    // Ignore forward navigation whose history depth is >= the currently open topmost modal.
    if (nextState && typeof nextState.grainCueDepth === "number" && nextState.grainCueDepth >= topDepth) {
      return;
    }

    if (topId === "infoModal") {
      closeInfoModal({ fromPopstate: true });
    } else if (topId === "notesSheetModal") {
      closeNotesSheet({ fromPopstate: true });
    } else if (topId === "grainPickerModal") {
      closeGrainPicker({ fromPopstate: true });
    } else if (topId === "batterPickerModal") {
      closeBatterPicker({ fromPopstate: true });
    } else if (topId === "setupsModal") {
      closeSetupsModal({ fromPopstate: true });
    } else if (topId === "langModal") {
      closeLangModal({ fromPopstate: true });
    } else if (topId === "whistlePrivacyModal") {
      closeWhistlePrivacyModal({ fromPopstate: true });
    } else if (topId === "customGrainModal") {
      closeCustomGrainModal({ fromPopstate: true });
    } else if (topId === "cookingModeOverlay") {
      if (pendingConfirmAction) {
        clearSkipConfirmation({ restoreFocus: false });
      }
      closeCookingMode({ fromPopstate: true });
    }
  }

  function syncDrawerOpenClass() {
    syncModalLayers();
  }

  /* -------------------- Language Picker Modal -------------------- */

  let lastLangTrigger = null;

  function renderLangPicker() {
    if (!el.langList) return;
    el.langList.innerHTML = "";
    SUPPORTED_LOCALES.forEach((loc) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lang-option-btn";
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(currentLocale === loc.code));
      btn.setAttribute("lang", loc.code);

      const codeBadge = document.createElement("span");
      codeBadge.className = "lang-option-badge";
      codeBadge.setAttribute("aria-hidden", "true");
      codeBadge.textContent = loc.shortLabel;

      const nameSpan = document.createElement("span");
      nameSpan.className = "lang-option-name";
      nameSpan.textContent = loc.nativeName;

      btn.append(codeBadge, nameSpan);
      btn.addEventListener("click", async () => {
        triggerHaptic("light");
        await setLocale(loc.code, { persist: true, reRender: true });
        closeLangModal();
        announce(loc.nativeName);
      });
      el.langList.appendChild(btn);
    });
  }

  function openLangModal(triggerEl = null) {
    if (!el.langModal || isModalOpen("langModal")) return;
    lastLangTrigger = triggerEl || document.activeElement;
    triggerHaptic("light");
    renderLangPicker();
    el.langModal.hidden = false;
    if (el.langToggleBtn) el.langToggleBtn.setAttribute("aria-expanded", "true");
    pushDialogLayer("langModal");
    if (el.closeLangModalBtn && typeof el.closeLangModalBtn.focus === "function") {
      el.closeLangModalBtn.focus();
    }
  }

  function closeLangModal({ fromPopstate = false, restoreFocus = true } = {}) {
    if (!el.langModal || el.langModal.hidden) return;
    el.langModal.hidden = true;
    if (el.langToggleBtn) el.langToggleBtn.setAttribute("aria-expanded", "false");
    popDialogLayer("langModal", { fromPopstate });
    if (restoreFocus) {
      restoreTriggerFocus(lastLangTrigger, el.langToggleBtn);
      lastLangTrigger = null;
    }
  }

  /* -------------------- My Cooking Setups Modal -------------------- */

  function isSetupsModalOpen() {
    return isModalOpen("setupsModal");
  }

  function closeSetupsInlineMode({ restoreFocus = true } = {}) {
    if (!setupsUiMode) return;
    const prevTrigger = lastSetupsInlineTrigger;
    setupsUiMode = null;
    setupsSaveError = "";
    setupsInlineError = "";
    setupsTimerError = "";
    lastSetupsInlineTrigger = null;
    renderSetupsModal();
    if (restoreFocus) {
      restoreTriggerFocus(prevTrigger, el.setupsShowSaveBtn || el.closeSetupsModalBtn);
    }
  }

  function openSetupsModal(triggerEl = null) {
    if (!el.setupsModal || isSetupsModalOpen()) return;
    lastSetupsTrigger = triggerEl || el.openSetupsBtn || document.activeElement;
    setupsUiMode = null;
    setupsSaveError = "";
    setupsInlineError = "";
    setupsTimerError = "";
    lastSetupsInlineTrigger = null;
    triggerHaptic("light");
    el.setupsModal.hidden = false;
    if (el.openSetupsBtn) el.openSetupsBtn.setAttribute("aria-expanded", "true");
    pushDialogLayer("setupsModal");
    renderSetupsModal();
    if (el.closeSetupsModalBtn && typeof el.closeSetupsModalBtn.focus === "function") {
      el.closeSetupsModalBtn.focus();
    }
  }

  function closeSetupsModal({ fromPopstate = false, restoreFocus = true } = {}) {
    if (!el.setupsModal || el.setupsModal.hidden) return;
    setupsUiMode = null;
    setupsSaveError = "";
    setupsInlineError = "";
    setupsTimerError = "";
    lastSetupsInlineTrigger = null;
    el.setupsModal.hidden = true;
    if (el.openSetupsBtn) el.openSetupsBtn.setAttribute("aria-expanded", "false");
    popDialogLayer("setupsModal", { fromPopstate });
    if (restoreFocus) {
      restoreTriggerFocus(lastSetupsTrigger, el.openSetupsBtn);
      lastSetupsTrigger = null;
    }
  }

  function buildSetupCardElement(record, { timerBlocked, atLimit, restoreTargetId }) {
    const check = validateSavedSetupRecord(record);
    const metaText =
      record.kind === "batter"
        ? formatBatterSetupSummary(
            record.batterId,
            record.batterGrinder,
            record.batterRoomTemp,
            record.batterInputMode,
            record.cups,
            record.batterGrams,
            record.cupStandardId
          )
        : formatSetupMetaSummary(
            record.grainId,
            record.vesselId,
            record.cups,
            record.cupStandardId,
            record.texture
          );

    const card = document.createElement("div");
    card.className = "setup-card";
    card.setAttribute("role", "listitem");
    card.dataset.setupId = record.id;
    if (!check.ok) {
      card.dataset.status = "unavailable";
    } else if (check.restricted) {
      card.dataset.status = "restricted";
    }

    const header = document.createElement("div");
    header.className = "setup-card-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "setup-card-title-wrap";

    const title = document.createElement("h4");
    title.className = "setup-card-name";
    title.textContent = record.name;

    const meta = document.createElement("p");
    meta.className = "setup-card-meta";
    meta.textContent = metaText;

    titleWrap.append(title, meta);
    header.appendChild(titleWrap);

    if (!check.ok) {
      const badge = document.createElement("span");
      badge.className = "setup-badge setup-badge-unavailable";
      badge.textContent = tOpt("setups.badgeUnavailable", "Unavailable");
      header.appendChild(badge);
    } else if (check.restricted) {
      const badge = document.createElement("span");
      badge.className = "setup-badge setup-badge-safety";
      badge.textContent = tOpt("setups.badgeSafety", "Safety check");
      header.appendChild(badge);
    }

    card.appendChild(header);

    if (!check.ok) {
      const reason = document.createElement("p");
      reason.className = "setup-card-note";
      reason.textContent = check.reason;
      card.appendChild(reason);
    } else if (check.restricted) {
      const note = document.createElement("p");
      note.className = "setup-card-note setup-card-note-warn";
      note.textContent = tOpt(
        "setups.rajmaNote",
        "Not validated for dried Rajma on this vessel. Restoring keeps Start Cooking disabled and shows Open Pot guidance."
      );
      card.appendChild(note);
    }

    const isRenaming = setupsUiMode && setupsUiMode.type === "rename" && setupsUiMode.id === record.id;
    const isDeleting = setupsUiMode && setupsUiMode.type === "delete" && setupsUiMode.id === record.id;

    if (isRenaming) {
      const form = document.createElement("form");
      form.className = "setups-inline-form setups-card-form";
      form.noValidate = true;

      const label = document.createElement("label");
      label.className = "field-label field-label-friendly";
      const inputId = `setupRenameInput_${record.id}`;
      label.htmlFor = inputId;
      label.textContent = tOpt("setups.renameHeading", `Rename ${record.name}`, { name: record.name });

      const input = document.createElement("input");
      input.id = inputId;
      input.className = "picker-search setups-name-input";
      input.type = "text";
      input.maxLength = MAX_SETUP_NAME_LENGTH;
      input.autocomplete = "off";
      input.value = record.name;
      input.dataset.setupRenameInput = record.id;

      const feedback = document.createElement("p");
      feedback.className = "setups-form-feedback";
      if (setupsInlineError) {
        feedback.dataset.severity = "error";
        feedback.textContent = setupsInlineError;
        feedback.hidden = false;
      } else if (hasDuplicateSetupName(record.name, record.id)) {
        feedback.dataset.severity = "info";
        feedback.textContent = tOpt("setups.duplicateName", "Another setup already uses this name.");
        feedback.hidden = false;
      } else {
        feedback.hidden = true;
      }

      input.addEventListener("input", () => {
        setupsInlineError = "";
        const val = input.value.trim();
        if (val && hasDuplicateSetupName(val, record.id)) {
          feedback.dataset.severity = "info";
          feedback.textContent = tOpt("setups.duplicateName", "Another setup already uses this name.");
          feedback.hidden = false;
        } else {
          feedback.textContent = "";
          feedback.hidden = true;
        }
      });

      const actions = document.createElement("div");
      actions.className = "setups-form-actions";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-secondary btn-sm";
      cancelBtn.textContent = tOpt("setups.cancel", "Cancel");
      cancelBtn.addEventListener("click", () => {
        closeSetupsInlineMode({ restoreFocus: true });
      });

      const saveBtn = document.createElement("button");
      saveBtn.type = "submit";
      saveBtn.className = "btn btn-primary btn-sm";
      saveBtn.textContent = tOpt("setups.saveNameBtn", "Save name");

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        const result = await renameSavedSetup(record.id, input.value);
        if (!result.ok) {
          saveBtn.disabled = false;
          setupsInlineError = result.error;
          feedback.dataset.severity = "error";
          feedback.textContent = result.error;
          feedback.hidden = false;
          announce(result.error);
          if (typeof input.focus === "function") input.focus();
          return;
        }
        setupsUiMode = null;
        setupsInlineError = "";
        lastSetupsInlineTrigger = null;
        renderSetupsModal();
        announce(
          tOpt("setups.renamedAnnounce", `Renamed setup to ${result.setup.name}.`, {
            name: result.setup.name
          })
        );
        if (el.setupsList && typeof el.setupsList.querySelector === "function") {
          const btn = el.setupsList.querySelector(
            `button[data-setup-action="rename"][data-setup-id="${record.id}"]`
          );
          if (btn && typeof btn.focus === "function") btn.focus();
        }
      });

      actions.append(cancelBtn, saveBtn);
      form.append(label, input, feedback, actions);
      card.appendChild(form);
    } else if (isDeleting) {
      const confirmBox = document.createElement("div");
      confirmBox.className = "setups-delete-confirm";
      confirmBox.setAttribute("role", "alertdialog");
      confirmBox.setAttribute(
        "aria-label",
        tOpt("setups.deleteAria", `Delete ${record.name}`, { name: record.name })
      );

      const msg = document.createElement("p");
      msg.className = "setups-delete-text";
      msg.textContent = tOpt(
        "setups.deleteConfirm",
        `Delete “${record.name}”? Favorites, notes, and other setups stay saved.`,
        { name: record.name }
      );

      const errNote = document.createElement("p");
      errNote.className = "setups-form-feedback";
      if (setupsInlineError) {
        errNote.dataset.severity = "error";
        errNote.textContent = setupsInlineError;
        errNote.hidden = false;
      } else {
        errNote.hidden = true;
      }

      const actions = document.createElement("div");
      actions.className = "setups-form-actions";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-secondary btn-sm";
      cancelBtn.textContent = tOpt("setups.cancel", "Cancel");
      cancelBtn.dataset.setupDeleteCancel = record.id;
      cancelBtn.addEventListener("click", () => {
        closeSetupsInlineMode({ restoreFocus: true });
      });

      const confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "btn btn-danger btn-sm";
      confirmBtn.textContent = tOpt("setups.deleteBtn", "Delete");
      confirmBtn.addEventListener("click", async () => {
        confirmBtn.disabled = true;
        const prevIdx = state.savedSetups.findIndex((s) => s.id === record.id);
        const result = await deleteSavedSetup(record.id);
        if (!result.ok) {
          confirmBtn.disabled = false;
          setupsInlineError = result.error;
          errNote.dataset.severity = "error";
          errNote.textContent = result.error;
          errNote.hidden = false;
          announce(result.error);
          return;
        }
        setupsUiMode = null;
        setupsInlineError = "";
        lastSetupsInlineTrigger = null;
        renderSetupsModal();
        announce(
          tOpt("setups.deletedAnnounce", `Deleted setup ${result.setup.name}.`, {
            name: result.setup.name
          })
        );
        if (state.savedSetups.length > 0 && el.setupsList && typeof el.setupsList.querySelectorAll === "function") {
          const cards = Array.from(el.setupsList.querySelectorAll('button[data-setup-action="delete"]'));
          if (cards.length > 0) {
            const idx = Math.max(0, Math.min(cards.length - 1, prevIdx >= 0 ? prevIdx : 0));
            if (cards[idx] && typeof cards[idx].focus === "function") {
              cards[idx].focus();
              return;
            }
          }
        }
        restoreTriggerFocus(el.setupsShowSaveBtn, el.closeSetupsModalBtn);
      });

      actions.append(cancelBtn, confirmBtn);
      confirmBox.append(msg, errNote, actions);
      card.appendChild(confirmBox);
    } else {
      const actions = document.createElement("div");
      actions.className = "setup-card-actions";

      const restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "btn btn-primary btn-sm setup-action-restore";
      restoreBtn.textContent = tOpt("setups.restoreBtn", "Restore");
      restoreBtn.dataset.setupAction = "restore";
      restoreBtn.dataset.setupId = record.id;
      restoreBtn.disabled = !setupsLoaded || !check.ok || timerBlocked;
      restoreBtn.setAttribute(
        "aria-label",
        tOpt("setups.restoreAria", `Restore ${record.name}: ${metaText}`, {
          name: record.name,
          meta: metaText
        })
      );
      restoreBtn.addEventListener("click", () => {
        restoreSavedSetup(record.id);
      });

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "btn btn-secondary btn-sm setup-action-btn";
      renameBtn.textContent = tOpt("setups.renameBtn", "Rename");
      renameBtn.dataset.setupAction = "rename";
      renameBtn.dataset.setupId = record.id;
      renameBtn.disabled = !setupsLoaded || setupsReadOnly;
      renameBtn.setAttribute(
        "aria-label",
        tOpt("setups.renameAria", `Rename ${record.name}`, { name: record.name })
      );
      renameBtn.addEventListener("click", () => {
        lastSetupsInlineTrigger = renameBtn;
        setupsInlineError = "";
        setupsUiMode = { type: "rename", id: record.id };
        renderSetupsModal();
        if (el.setupsList && typeof el.setupsList.querySelector === "function") {
          const input = el.setupsList.querySelector(`input[data-setup-rename-input="${record.id}"]`);
          if (input) {
            if (typeof input.scrollIntoView === "function") {
              input.scrollIntoView({ block: "nearest" });
            }
            if (typeof input.focus === "function") input.focus();
          }
        }
      });

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "btn btn-ghost btn-sm setup-action-delete";
      deleteBtn.textContent = tOpt("setups.deleteBtn", "Delete");
      deleteBtn.dataset.setupAction = "delete";
      deleteBtn.dataset.setupId = record.id;
      deleteBtn.disabled = !setupsLoaded || setupsReadOnly;
      deleteBtn.setAttribute(
        "aria-label",
        tOpt("setups.deleteAria", `Delete ${record.name}`, { name: record.name })
      );
      deleteBtn.addEventListener("click", () => {
        lastSetupsInlineTrigger = deleteBtn;
        setupsInlineError = "";
        setupsUiMode = { type: "delete", id: record.id };
        renderSetupsModal();
        if (el.setupsList && typeof el.setupsList.querySelector === "function") {
          const cancelBtn = el.setupsList.querySelector(
            `button[data-setup-delete-cancel="${record.id}"]`
          );
          if (cancelBtn) {
            if (typeof cancelBtn.scrollIntoView === "function") {
              cancelBtn.scrollIntoView({ block: "nearest" });
            }
            if (typeof cancelBtn.focus === "function") cancelBtn.focus();
          }
        }
      });

      actions.append(restoreBtn, renameBtn, deleteBtn);
      card.appendChild(actions);
    }

    return card;
  }

  function renderSetupsModal() {
    if (!el.setupsModal) return;

    const sessionState = getTimerSessionState();
    const timerBlocked = sessionState !== "idle";
    const isCompletedDismissed = sessionState === "completed_dismissed";
    const isConfirmingFinish = Boolean(
      isCompletedDismissed && setupsUiMode && setupsUiMode.type === "finish-session"
    );
    const atLimit = state.savedSetups.length >= MAX_SAVED_SETUPS;
    const isBatterMode = state.appMode === "batter";
    const currentSummary = isBatterMode
      ? formatBatterSetupSummary(
          state.batterId,
          state.batterGrinder,
          state.batterRoomTemp,
          state.batterInputMode,
          state.cups,
          state.batterGrams,
          state.cupStandardId
        )
      : formatSetupMetaSummary(
          state.grainId,
          state.vessel,
          state.cups,
          state.cupStandardId,
          state.texture
        );
    const currentGrain = !isBatterMode && state.data ? getGrainById(state.grainId) : null;
    const currentRestricted = Boolean(
      currentGrain && isUnvalidatedRajmaPreset(currentGrain, state.vessel)
    );

    if (el.setupsCountLabel) {
      el.setupsCountLabel.textContent = `${state.savedSetups.length} / ${MAX_SAVED_SETUPS}`;
    }

    if (el.setupsStorageNotice) {
      if (!setupsLoaded) {
        el.setupsStorageNotice.hidden = false;
        el.setupsStorageNotice.textContent = tOpt("setups.loading", "Loading saved setups…");
      } else if (setupsStorageError) {
        el.setupsStorageNotice.hidden = false;
        el.setupsStorageNotice.textContent = setupsStorageError;
      } else {
        el.setupsStorageNotice.hidden = true;
        el.setupsStorageNotice.textContent = "";
      }
    }

    if (el.setupsTimerNotice && el.setupsTimerNoticeText) {
      if (timerBlocked) {
        const timerGrain = getGrainById(state.timer.grainId || state.grainId);
        const timerVessel = getVesselMeta(state.timer.vessel || state.vessel);
        const label =
          timerGrain && timerVessel
            ? `${trGrainName(timerGrain)} (${trVesselLabel(timerVessel)})`
            : tOpt("setups.activeSessionFallback", "your active cooking session");
        el.setupsTimerNotice.hidden = false;
        el.setupsTimerNotice.dataset.sessionState = sessionState;
        if (isCompletedDismissed) {
          el.setupsTimerNoticeText.textContent = tOpt(
            "setups.timerCompleted",
            "Cooking session completed. Finish this session to restore a saved setup."
          );
        } else if (sessionState === "alarm_ringing") {
          el.setupsTimerNoticeText.textContent = tOpt(
            "setups.timerRinging",
            `Alarm ringing for ${label}. Dismiss it and finish or reset the session before restoring a setup.`,
            { label }
          );
        } else if (sessionState === "stage_skipped") {
          el.setupsTimerNoticeText.textContent = tOpt(
            "setups.timerSkipped",
            `Cooking session in progress for ${label} (stage skipped). Finish or reset it before restoring a setup. Saving below captures the current calculator selection.`,
            { label }
          );
        } else {
          el.setupsTimerNoticeText.textContent = tOpt(
            "setups.timerActive",
            `Timer session engaged for ${label}. Finish or reset it before restoring a setup. Saving below captures the current calculator selection.`,
            { label }
          );
        }
      } else {
        el.setupsTimerNotice.hidden = true;
        el.setupsTimerNotice.removeAttribute("data-session-state");
        el.setupsTimerNoticeText.textContent = "";
      }
    }
    if (el.setupsTimerError) {
      if (timerBlocked && setupsTimerError) {
        el.setupsTimerError.hidden = false;
        el.setupsTimerError.textContent = setupsTimerError;
      } else {
        el.setupsTimerError.hidden = true;
        el.setupsTimerError.textContent = "";
      }
    }
    if (el.setupsFinishSessionBtn) {
      el.setupsFinishSessionBtn.hidden = !isCompletedDismissed || isConfirmingFinish;
    }
    if (el.setupsTimerActions) {
      el.setupsTimerActions.hidden = !timerBlocked || isConfirmingFinish;
    }
    if (el.setupsFinishConfirmBox) {
      el.setupsFinishConfirmBox.hidden = !isConfirmingFinish;
    }

    if (el.setupsCurrentSummary) {
      el.setupsCurrentSummary.textContent = currentSummary;
    }

    if (el.setupsCurrentSafetyNote) {
      if (currentRestricted) {
        el.setupsCurrentSafetyNote.hidden = false;
        el.setupsCurrentSafetyNote.textContent = tOpt(
          "setups.rajmaSaveNote",
          "Not validated for dried Rajma on this vessel. Saving preserves this reference with Open Pot safety warnings active."
        );
      } else {
        el.setupsCurrentSafetyNote.hidden = true;
        el.setupsCurrentSafetyNote.textContent = "";
      }
    }

    const isSaving = Boolean(setupsUiMode && setupsUiMode.type === "save");
    if (el.setupsShowSaveBtn) {
      el.setupsShowSaveBtn.hidden = isSaving;
      el.setupsShowSaveBtn.disabled = !setupsLoaded || setupsReadOnly || atLimit;
    }
    if (el.setupsSaveForm) {
      el.setupsSaveForm.hidden = !isSaving;
    }
    if (el.setupSaveFeedback && isSaving) {
      if (setupsSaveError) {
        el.setupSaveFeedback.hidden = false;
        el.setupSaveFeedback.dataset.severity = "error";
        el.setupSaveFeedback.textContent = setupsSaveError;
      } else if (el.setupNameInput && hasDuplicateSetupName(el.setupNameInput.value)) {
        el.setupSaveFeedback.hidden = false;
        el.setupSaveFeedback.dataset.severity = "info";
        el.setupSaveFeedback.textContent = tOpt(
          "setups.duplicateName",
          "Another setup already uses this name."
        );
      } else {
        el.setupSaveFeedback.hidden = true;
        el.setupSaveFeedback.textContent = "";
      }
    }
    if (el.setupsLimitNote) {
      if (atLimit && !setupsReadOnly) {
        el.setupsLimitNote.hidden = false;
        el.setupsLimitNote.dataset.severity = "info";
        el.setupsLimitNote.textContent = tOpt(
          "setups.limitNote",
          `Saved setup limit reached (${MAX_SAVED_SETUPS}). Delete an existing setup to save a new one.`,
          { max: MAX_SAVED_SETUPS }
        );
      } else {
        el.setupsLimitNote.hidden = true;
        el.setupsLimitNote.textContent = "";
      }
    }

    if (el.setupsList && el.setupsEmptyState) {
      el.setupsList.innerHTML = "";
      if (state.savedSetups.length === 0) {
        el.setupsList.hidden = true;
        el.setupsEmptyState.hidden = false;
      } else {
        el.setupsList.hidden = false;
        el.setupsEmptyState.hidden = true;
        state.savedSetups.forEach((record) => {
          el.setupsList.appendChild(
            buildSetupCardElement(record, { timerBlocked, atLimit })
          );
        });
      }
    }
  }

  /* -------------------- Grain Picker Drawer -------------------- */

  function openGrainPicker(triggerEl = null) {
    if (!el.grainPickerModal || isModalOpen("grainPickerModal")) return;
    lastGrainPickerTrigger = triggerEl || el.openGrainPickerBtn || document.activeElement;
    triggerHaptic("light");
    el.grainPickerModal.hidden = false;
    el.openGrainPickerBtn.setAttribute("aria-expanded", "true");
    pushDialogLayer("grainPickerModal");
    renderFilterChips();
    renderGrainList();
    // Slight delay lets the sheet render before focusing on desktop
    if (window.matchMedia && window.matchMedia("(min-width: 600px)").matches) {
      el.grainSearchInput.focus();
    } else {
      el.closeGrainPickerBtn.focus();
    }
  }

  function isNotesSheetOpen() {
    return isModalOpen("notesSheetModal");
  }

  function closeGrainPicker({ fromPopstate = false, restoreFocus = true } = {}) {
    if (!el.grainPickerModal || el.grainPickerModal.hidden) return;
    el.grainPickerModal.hidden = true;
    el.openGrainPickerBtn.setAttribute("aria-expanded", "false");
    popDialogLayer("grainPickerModal", { fromPopstate });
    if (restoreFocus) {
      restoreTriggerFocus(lastGrainPickerTrigger, el.openGrainPickerBtn);
      lastGrainPickerTrigger = null;
    }
  }

  let lastBatterPickerTrigger = null;

  function renderBatterPickerList() {
    if (!el.batterPickerList) return;
    const batters =
      state.battersData && Array.isArray(state.battersData.batters)
        ? state.battersData.batters
        : [];
    if (el.batterPickerCount) {
      el.batterPickerCount.textContent = `${batters.length} ${batters.length === 1 ? "batter" : "batters"}`;
    }
    el.batterPickerList.innerHTML = "";
    for (const b of batters) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "batter-picker-item";
      btn.setAttribute("role", "listitem");
      btn.dataset.batterPickerId = b.id;
      btn.setAttribute("aria-pressed", String(b.id === state.batterId));

      const main = document.createElement("div");
      main.className = "batter-picker-item-main";
      const nameEl = document.createElement("span");
      nameEl.className = "batter-picker-item-name";
      nameEl.textContent = trBatterName(b);
      const subEl = document.createElement("span");
      subEl.className = "batter-picker-item-sub";
      subEl.textContent = trBatterSubtitle(b);
      main.appendChild(nameEl);
      main.appendChild(subEl);

      const metaEl = document.createElement("span");
      metaEl.className = "batter-picker-item-meta";
      if (b.fermented) {
        const hrs = b.fermentHours && b.fermentHours[state.batterRoomTemp] ? b.fermentHours[state.batterRoomTemp] : 12;
        metaEl.textContent = tOpt("batter.pickerTagFerment", `Fermented · ${hrs} hr`, { hours: hrs });
      } else if (b.restMinutes > 0) {
        metaEl.textContent = tOpt("batter.pickerTagRest", `No ferment · ${b.restMinutes} min rest`, { min: b.restMinutes });
      } else {
        metaEl.textContent = tOpt("batter.pickerTagInstant", "No ferment · Instant");
      }

      btn.appendChild(main);
      btn.appendChild(metaEl);
      el.batterPickerList.appendChild(btn);
    }
  }

  function openBatterPicker(triggerEl = null) {
    if (!el.batterPickerModal || !el.batterPickerModal.hidden) return;
    lastBatterPickerTrigger = triggerEl || el.openBatterPickerBtn || document.activeElement;
    renderBatterPickerList();
    triggerHaptic("light");
    el.batterPickerModal.hidden = false;
    if (el.openBatterPickerBtn) el.openBatterPickerBtn.setAttribute("aria-expanded", "true");
    pushDialogLayer("batterPickerModal");
    if (el.closeBatterPickerBtn && typeof el.closeBatterPickerBtn.focus === "function") {
      el.closeBatterPickerBtn.focus();
    }
  }

  function closeBatterPicker({ fromPopstate = false, restoreFocus = true } = {}) {
    if (!el.batterPickerModal || el.batterPickerModal.hidden) return;
    el.batterPickerModal.hidden = true;
    if (el.openBatterPickerBtn) el.openBatterPickerBtn.setAttribute("aria-expanded", "false");
    popDialogLayer("batterPickerModal", { fromPopstate });
    if (restoreFocus) {
      restoreTriggerFocus(lastBatterPickerTrigger, el.openBatterPickerBtn);
      lastBatterPickerTrigger = null;
    }
  }

  function syncNotesSheetExpanded(expanded) {
    const val = String(Boolean(expanded));
    if (el.openNotesSheetBtn) el.openNotesSheetBtn.setAttribute("aria-expanded", val);
    if (el.miniBarNotesBtn) el.miniBarNotesBtn.setAttribute("aria-expanded", val);
  }

  function openNotesSheet(triggerEl = null) {
    if (!el.notesSheetModal || isNotesSheetOpen()) return;
    lastNotesSheetTrigger = triggerEl || document.activeElement;
    triggerHaptic("light");
    if (state.appMode === "batter") {
      renderNotesSheetForMode();
    }
    el.notesSheetModal.hidden = false;
    syncNotesSheetExpanded(true);
    pushDialogLayer("notesSheetModal");
    if (el.closeNotesSheetBtn && typeof el.closeNotesSheetBtn.focus === "function") {
      el.closeNotesSheetBtn.focus();
    }
  }

  function closeNotesSheet({ fromPopstate = false, restoreFocus = true } = {}) {
    if (!isNotesSheetOpen()) return;
    el.notesSheetModal.hidden = true;
    syncNotesSheetExpanded(false);
    popDialogLayer("notesSheetModal", { fromPopstate });

    if (restoreFocus) {
      const fallback =
        el.timerMiniBar && !el.timerMiniBar.hidden ? el.miniBarNotesBtn : el.openNotesSheetBtn;
      restoreTriggerFocus(lastNotesSheetTrigger, fallback);
      lastNotesSheetTrigger = null;
    }
  }

  /* -------------------- Custom Grain Modal (5 fields max) -------------------- */

  function isCustomGrainModalOpen() {
    return isModalOpen("customGrainModal");
  }

  function syncCustomGrainTimingField() {
    if (!el.customGrainTimingLabel || !el.customGrainTimingInput) return;
    const vesselMeta = getVesselMeta(state.vessel);
    const vesselLabel = vesselMeta ? trVesselLabel(vesselMeta) : state.vessel;
    const isPC = state.vessel === "pressure_cooker";
    if (isPC) {
      el.customGrainTimingLabel.textContent = tOpt(
        "custom.fieldTimingWhistles",
        `Whistles (${vesselLabel})`,
        { vessel: vesselLabel }
      );
      el.customGrainTimingInput.min = "1";
      el.customGrainTimingInput.max = "30";
    } else {
      el.customGrainTimingLabel.textContent = tOpt(
        "custom.fieldTimingMinutes",
        `Cook minutes (${vesselLabel})`,
        { vessel: vesselLabel }
      );
      el.customGrainTimingInput.min = "1";
      el.customGrainTimingInput.max = "180";
    }
  }

  function clearCustomGrainError() {
    if (!el.customGrainError) return;
    el.customGrainError.textContent = "";
    el.customGrainError.hidden = true;
  }

  function showCustomGrainError(msg) {
    if (!el.customGrainError) return;
    el.customGrainError.textContent = msg;
    el.customGrainError.hidden = false;
  }

  function hideCustomGrainDeleteConfirm() {
    customGrainDeleteArmed = false;
    if (el.customGrainDeleteConfirm) el.customGrainDeleteConfirm.hidden = true;
  }

  function openCustomGrainModal(mode = { type: "create" }, triggerEl = null) {
    if (!el.customGrainModal || !el.customGrainForm) return;
    if (isNotesSheetOpen()) {
      closeNotesSheet({ restoreFocus: false });
    }
    customGrainEditorMode = mode;
    customGrainDeleteArmed = false;
    lastCustomGrainTrigger = triggerEl || document.activeElement;
    clearCustomGrainError();
    hideCustomGrainDeleteConfirm();
    syncCustomGrainTimingField();

    const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
    const activeVesselId = state.vessel || "pressure_cooker";
    const isPC = activeVesselId === "pressure_cooker";
    const catDefaults =
      m && m.CUSTOM_GRAIN_CATEGORY_DEFAULTS ? m.CUSTOM_GRAIN_CATEGORY_DEFAULTS : null;

    let name = "";
    let category = "rice";
    let waterRatio = 2;
    let soakMinutes = 20;
    let timingVal = isPC ? 3 : 16;
    let releaseMinutes = 10;
    let showDelete = false;
    let titleText = tOpt("custom.modalCreateTitle", "Add Custom Variety");

    if (mode.type === "duplicate" && mode.sourceId) {
      const src = getGrainById(mode.sourceId);
      if (src && !src.isBatter) {
        const vData = src.vessels && src.vessels[activeVesselId];
        name = `${src.name} (${tOpt("custom.badge", "Custom")})`.slice(0, 40);
        category =
          m && typeof m.isValidCustomCategory === "function" && m.isValidCustomCategory(src.category)
            ? src.category
            : "rice";
        waterRatio = vData && Number.isFinite(vData.waterRatio) ? vData.waterRatio : 2;
        soakMinutes = Number.isFinite(src.soakMinutes) ? src.soakMinutes : 0;
        const parsedW =
          isPC && vData && m && typeof m.parseWhistleTarget === "function"
            ? m.parseWhistleTarget(vData.whistles)
            : null;
        timingVal = isPC
          ? (parsedW || (vData ? Math.max(1, Math.round((vData.cookMinutes || 6) / 2.5)) : 2))
          : (vData && Number.isFinite(vData.cookMinutes) ? vData.cookMinutes : 15);
        releaseMinutes = vData && Number.isFinite(vData.naturalReleaseMinutes) ? vData.naturalReleaseMinutes : 10;
      }
    } else if (mode.type === "edit" && mode.id) {
      const existing = state.customGrains.find((g) => g.id === mode.id);
      if (!existing) return;
      const vData = existing.vessels && existing.vessels[activeVesselId];
      name = existing.name;
      category = existing.category;
      waterRatio = vData && Number.isFinite(vData.waterRatio) ? vData.waterRatio : 2;
      soakMinutes = Number.isFinite(existing.soakMinutes) ? existing.soakMinutes : 0;
      const parsedW =
        isPC && vData && m && typeof m.parseWhistleTarget === "function"
          ? m.parseWhistleTarget(vData.whistles)
          : null;
      timingVal = isPC
        ? (parsedW || (vData ? Math.max(1, Math.round((vData.cookMinutes || 6) / 2.5)) : 2))
        : (vData && Number.isFinite(vData.cookMinutes) ? vData.cookMinutes : 15);
      releaseMinutes = vData && Number.isFinite(vData.naturalReleaseMinutes) ? vData.naturalReleaseMinutes : 10;
      showDelete = true;
      titleText = tOpt("custom.modalEditTitle", "Edit Custom Variety");
    } else {
      const def = catDefaults && catDefaults[category];
      if (def && def.vessels && def.vessels[activeVesselId]) {
        const dv = def.vessels[activeVesselId];
        waterRatio = dv.waterRatio;
        soakMinutes = def.soakMinutes;
        const parsedW =
          isPC && m && typeof m.parseWhistleTarget === "function"
            ? m.parseWhistleTarget(dv.whistles)
            : null;
        timingVal = isPC ? (parsedW || 2) : dv.cookMinutes;
        releaseMinutes = dv.naturalReleaseMinutes;
      }
    }

    if (el.customGrainModalTitle) el.customGrainModalTitle.textContent = titleText;
    if (el.customGrainNameInput) el.customGrainNameInput.value = name;
    if (el.customGrainCategorySelect) el.customGrainCategorySelect.value = category;
    if (el.customWaterRatioInput) el.customWaterRatioInput.value = String(waterRatio);
    if (el.customGrainSoakInput && el.customGrainSoakUnitSelect) {
      if (soakMinutes >= 60 && soakMinutes % 60 === 0) {
        el.customGrainSoakUnitSelect.value = "hr";
        el.customGrainSoakInput.value = String(soakMinutes / 60);
      } else {
        el.customGrainSoakUnitSelect.value = "min";
        el.customGrainSoakInput.value = String(soakMinutes);
      }
    }
    if (el.customGrainTimingInput) el.customGrainTimingInput.value = String(timingVal);
    if (el.customGrainReleaseInput) el.customGrainReleaseInput.value = String(releaseMinutes);
    if (el.deleteCustomGrainBtn) el.deleteCustomGrainBtn.hidden = !showDelete;

    triggerHaptic("light");
    el.customGrainModal.hidden = false;
    pushDialogLayer("customGrainModal");
    if (el.customGrainNameInput && typeof el.customGrainNameInput.focus === "function") {
      el.customGrainNameInput.focus();
    }
  }

  function closeCustomGrainModal({ fromPopstate = false, restoreFocus = true } = {}) {
    if (!isCustomGrainModalOpen()) return;
    hideCustomGrainDeleteConfirm();
    clearCustomGrainError();
    customGrainEditorMode = null;
    el.customGrainModal.hidden = true;
    popDialogLayer("customGrainModal", { fromPopstate });
    if (restoreFocus) {
      restoreTriggerFocus(lastCustomGrainTrigger, el.openGrainPickerBtn);
      lastCustomGrainTrigger = null;
    }
  }

  function saveCustomGrainFromModal() {
    if (!customGrainEditorMode) return { ok: false };
    clearCustomGrainError();
    hideCustomGrainDeleteConfirm();

    const name = el.customGrainNameInput ? String(el.customGrainNameInput.value || "").trim().slice(0, 40) : "";
    if (!name) {
      const msg = tOpt("custom.errorNameRequired", "Enter a name for this variety.");
      showCustomGrainError(msg);
      return { ok: false, error: msg };
    }
    const category = el.customGrainCategorySelect ? String(el.customGrainCategorySelect.value || "rice") : "rice";
    const ratioRaw = el.customWaterRatioInput ? Number(el.customWaterRatioInput.value) : NaN;
    if (!Number.isFinite(ratioRaw) || ratioRaw < 1 || ratioRaw > 10) {
      const msg = tOpt("custom.errorRatioInvalid", "Enter a water ratio between 1.0 and 10.0.");
      showCustomGrainError(msg);
      return { ok: false, error: msg };
    }
    const soakValRaw = el.customGrainSoakInput && String(el.customGrainSoakInput.value).trim() !== ""
      ? Number(el.customGrainSoakInput.value)
      : 0;
    if (!Number.isFinite(soakValRaw) || soakValRaw < 0) {
      const msg = tOpt("custom.errorSoakInvalid", "Enter a soak time of 0 or more.");
      showCustomGrainError(msg);
      return { ok: false, error: msg };
    }
    const soakUnit = el.customGrainSoakUnitSelect ? el.customGrainSoakUnitSelect.value : "min";
    const soakMinutes = Math.min(1440, Math.round(soakUnit === "hr" ? soakValRaw * 60 : soakValRaw));

    const timingRaw = el.customGrainTimingInput ? Number(el.customGrainTimingInput.value) : NaN;
    if (!Number.isFinite(timingRaw) || timingRaw < 1) {
      const msg = tOpt("custom.errorTimingInvalid", "Enter a cook value of at least 1.");
      showCustomGrainError(msg);
      return { ok: false, error: msg };
    }
    const releaseRaw = el.customGrainReleaseInput && String(el.customGrainReleaseInput.value).trim() !== ""
      ? Number(el.customGrainReleaseInput.value)
      : 0;
    if (!Number.isFinite(releaseRaw) || releaseRaw < 0 || releaseRaw > 60) {
      const msg = tOpt("custom.errorReleaseInvalid", "Enter a release time of 0 or more.");
      showCustomGrainError(msg);
      return { ok: false, error: msg };
    }

    const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
    const activeVesselId = state.vessel || "pressure_cooker";
    const isPC = activeVesselId === "pressure_cooker";
    const catDefaults =
      (m && m.CUSTOM_GRAIN_CATEGORY_DEFAULTS && m.CUSTOM_GRAIN_CATEGORY_DEFAULTS[category]) ||
      (m && m.CUSTOM_GRAIN_CATEGORY_DEFAULTS && m.CUSTOM_GRAIN_CATEGORY_DEFAULTS.rice);
    const waterRatio = Math.round(ratioRaw * 100) / 100;
    const timingInt = Math.round(timingRaw);
    const releaseInt = Math.round(releaseRaw);

    let baseObj = null;
    const isEdit = customGrainEditorMode.type === "edit" && customGrainEditorMode.id;
    if (isEdit) {
      baseObj = state.customGrains.find((g) => g.id === customGrainEditorMode.id) || null;
    } else if (customGrainEditorMode.type === "duplicate" && customGrainEditorMode.sourceId) {
      baseObj = getGrainById(customGrainEditorMode.sourceId) || null;
    }

    const baseVessels = baseObj && baseObj.vessels
      ? JSON.parse(JSON.stringify(baseObj.vessels))
      : catDefaults
        ? JSON.parse(JSON.stringify(catDefaults.vessels))
        : {
            pressure_cooker: { waterRatio: 2, whistles: "2 whistles", cookMinutes: 7, naturalReleaseMinutes: 10, tip: "" },
            rice_cooker: { waterRatio: 2, whistles: null, cookMinutes: 22, naturalReleaseMinutes: 10, tip: "" },
            instant_pot: { waterRatio: 1.5, whistles: "High Pressure", cookMinutes: 6, naturalReleaseMinutes: 10, tip: "" },
            open_pot: { waterRatio: 2.5, whistles: null, cookMinutes: 16, naturalReleaseMinutes: 8, tip: "" }
          };

    const existingVessel = baseVessels[activeVesselId] || {};
    baseVessels[activeVesselId] = {
      ...existingVessel,
      waterRatio,
      whistles: isPC ? `${timingInt} ${timingInt === 1 ? "whistle" : "whistles"}` : existingVessel.whistles ?? null,
      cookMinutes: isPC
        ? Math.max(1, Math.min(180, Math.round(timingInt * 2.5)))
        : Math.max(1, Math.min(180, timingInt)),
      naturalReleaseMinutes: releaseInt,
      tip: existingVessel.tip || ""
    };

    const now = Date.now();
    const rawRecord = {
      id: isEdit && baseObj ? baseObj.id : generateCustomGrainId(),
      isCustom: true,
      baseGrainId:
        isEdit && baseObj
          ? baseObj.baseGrainId || null
          : customGrainEditorMode.type === "duplicate" && baseObj
            ? baseObj.id
            : null,
      name,
      subtitle:
        baseObj && !isEdit
          ? baseObj.subtitle || tOpt("custom.subtitle", "Custom variety")
          : baseObj
            ? baseObj.subtitle || ""
            : tOpt("custom.subtitle", "Custom variety"),
      region: "Custom",
      countries: ["Custom"],
      category,
      image: baseObj && baseObj.image ? baseObj.image : "",
      gramsPer240mlCup: baseObj && baseObj.gramsPer240mlCup ? baseObj.gramsPer240mlCup : (catDefaults ? catDefaults.gramsPer240mlCup : 190),
      nutrition: baseObj && baseObj.nutrition ? { ...baseObj.nutrition } : (catDefaults ? { ...catDefaults.nutrition } : { kcalPer100g: 356, proteinPer100g: 7.1, servingGramsDry: 60, cookedYieldMultiplier: 2.8 }),
      soakMinutes,
      soakOptional: false,
      soakNote: baseObj && baseObj.soakNote ? baseObj.soakNote : "",
      textureNote: baseObj && baseObj.textureNote ? baseObj.textureNote : "",
      safetyNote: baseObj && baseObj.safetyNote ? baseObj.safetyNote : "",
      vessels: baseVessels,
      createdAt: isEdit && baseObj && baseObj.createdAt ? baseObj.createdAt : now,
      updatedAt: now
    };

    const record =
      m && typeof m.sanitizeCustomGrainRecord === "function"
        ? m.sanitizeCustomGrainRecord(rawRecord)
        : rawRecord;

    if (isEdit) {
      state.customGrains = state.customGrains.map((g) => (g.id === record.id ? record : g));
    } else {
      state.customGrains = [record, ...state.customGrains].slice(0, MAX_CUSTOM_GRAINS);
    }

    state.grainId = record.id;
    recordRecentGrain(record.id);
    if (!isTimerEngaged()) {
      syncTimerToSelection(false);
    }
    saveState();
    persistCustomGrainsToStorage();
    closeCustomGrainModal({ restoreFocus: false });
    if (isModalOpen("grainPickerModal")) closeGrainPicker({ restoreFocus: false });
    if (isNotesSheetOpen()) closeNotesSheet({ restoreFocus: false });
    renderAll();
    announce(tOpt("custom.savedAnnounce", `Saved custom variety ${record.name}.`, { grain: record.name }));
    return { ok: true, grain: record };
  }

  function promptDeleteCustomGrain() {
    if (!customGrainEditorMode || customGrainEditorMode.type !== "edit" || !customGrainEditorMode.id) return;
    const target = state.customGrains.find((g) => g.id === customGrainEditorMode.id);
    if (!target) return;
    if (isTimerEngaged() && state.timer.grainId === target.id) {
      showCustomGrainError(
        tOpt(
          "custom.errorDeleteActiveTimer",
          "Finish or reset the active cooking session before deleting this variety."
        )
      );
      return;
    }
    clearCustomGrainError();
    customGrainDeleteArmed = true;
    if (el.customGrainDeleteConfirmText) {
      el.customGrainDeleteConfirmText.textContent = tOpt(
        "custom.deleteConfirm",
        `Delete "${target.name}"?`,
        { grain: target.name }
      );
    }
    if (el.customGrainDeleteConfirm) el.customGrainDeleteConfirm.hidden = false;
  }

  function confirmDeleteCustomGrain() {
    if (!customGrainDeleteArmed || !customGrainEditorMode || customGrainEditorMode.type !== "edit") {
      return { ok: false };
    }
    const id = customGrainEditorMode.id;
    const target = state.customGrains.find((g) => g.id === id);
    if (!target) return { ok: false };
    if (isTimerEngaged() && state.timer.grainId === id) {
      showCustomGrainError(
        tOpt(
          "custom.errorDeleteActiveTimer",
          "Finish or reset the active cooking session before deleting this variety."
        )
      );
      return { ok: false };
    }
    state.customGrains = state.customGrains.filter((g) => g.id !== id);
    state.favorites = state.favorites.filter((fid) => fid !== id);
    state.recentGrains = state.recentGrains.filter((rid) => rid !== id);
    if (state.category === "custom" && state.customGrains.length === 0) {
      state.category = "all";
    }
    if (state.grainId === id) {
      state.grainId = state.data && state.data.grains.length > 0 ? state.data.grains[0].id : "";
    }
    if (!isTimerEngaged()) {
      syncTimerToSelection(false);
    }
    saveState();
    persistCustomGrainsToStorage();
    closeCustomGrainModal({ restoreFocus: false });
    if (isNotesSheetOpen()) closeNotesSheet({ restoreFocus: false });
    renderAll();
    announce(tOpt("custom.deletedAnnounce", `Deleted custom variety ${target.name}.`, { grain: target.name }));
    return { ok: true, deleted: target };
  }

  /* -------------------- Reusable Info Sheet -------------------- */

  function createInfoParagraph(segments) {
    const p = document.createElement("p");
    p.className = "info-text";
    segments.forEach((seg) => {
      if (typeof seg === "string") {
        p.appendChild(document.createTextNode(seg));
      } else if (seg && seg.strong) {
        const strong = document.createElement("strong");
        strong.textContent = seg.strong;
        p.appendChild(strong);
      }
    });
    return p;
  }

  function createInfoList(items) {
    const ul = document.createElement("ul");
    ul.className = "info-list";
    items.forEach(({ label, detail }) => {
      const li = document.createElement("li");
      const strong = document.createElement("strong");
      strong.textContent = label;
      li.append(strong, document.createTextNode(` — ${detail}`));
      ul.appendChild(li);
    });
    return ul;
  }

  function createInfoNote(text) {
    const p = document.createElement("p");
    p.className = "info-note";
    p.textContent = text;
    return p;
  }

  function parseBoldSegments(text) {
    const segments = [];
    const str = String(text || "");
    const re = /\[\[([^\]]+)\]\]/g;
    let lastIndex = 0;
    let match;
    while ((match = re.exec(str)) !== null) {
      if (match.index > lastIndex) {
        segments.push(str.slice(lastIndex, match.index));
      }
      segments.push({ strong: match[1] });
      lastIndex = re.lastIndex;
    }
    if (lastIndex < str.length) {
      segments.push(str.slice(lastIndex));
    }
    return segments;
  }

  function formatLocalizedCupTbsp(ml) {
    const raw = formatCupTbspEquivalent(ml);
    if (!raw) return "";
    const unit = tOpt("info.cupSize.tbspUnit", "tbsp");
    return unit === "tbsp" ? raw : raw.replace(/tbsp/g, unit);
  }

  function renderInfoModalContent(topic) {
    if (!el.infoModalTitle || !el.infoModalBody) return false;
    const grain = getGrainById(state.grainId);
    const vesselMeta = getVesselMeta(state.vessel);
    const vesselData = grain && vesselMeta ? grain.vessels[state.vessel] : null;

    let title = tOpt("info.fallbackTitle", "Info");
    el.infoModalBody.innerHTML = "";

    if (topic === "cup-size") {
      title = tOpt("info.cupSize.title", "Size of your cup");
      const tbsp240 = formatLocalizedCupTbsp(240) || `16 ${tOpt("info.cupSize.tbspUnit", "tbsp")}`;
      const tbsp200 = formatLocalizedCupTbsp(200) || `≈ 13⅓ ${tOpt("info.cupSize.tbspUnit", "tbsp")}`;
      const tbsp180 = formatLocalizedCupTbsp(180) || `12 ${tOpt("info.cupSize.tbspUnit", "tbsp")}`;
      el.infoModalBody.append(
        createInfoParagraph(
          parseBoldSegments(
            tOpt(
              "info.cupSize.intro",
              "Match the cup you actually scoop with so ml and grams stay accurate."
            )
          )
        ),
        createInfoList([
          {
            label: `240 ml (${tbsp240})`,
            detail: tOpt("info.cupSize.bullet240", "US / baking measuring cup.")
          },
          {
            label: `200 ml (${tbsp200})`,
            detail: tOpt("info.cupSize.bullet200", "Indian / tea cup or everyday steel tumbler.")
          },
          {
            label: `180 ml ${tOpt("cup.go_180.sublabel", "Gō")} (${tbsp180})`,
            detail: tOpt("info.cupSize.bullet180", "Japanese / Asian rice cooker cup.")
          }
        ]),
        createInfoNote(
          tOpt(
            "info.cupSize.note",
            "1 tbsp = 15 ml (standard measuring spoon, not a dinner spoon). Mixed cup + tbsp amounts are rounded to the nearest whole tbsp."
          )
        )
      );
    } else if (topic === "ratio") {
      title = tOpt("info.ratio.title", "Batch & nutrition");
      if (state.appMode === "batter") {
        const batter = getBatterById(state.batterId);
        const batch = batter ? getBatterBatchForState(batter) : null;
        if (batter && batch) {
          const batterName = trBatterName(batter);
          const grinderSuffix = batter.supportsGrinderToggle
            ? ` (${trBatterGrinderLabel(batch.grinder)})`
            : "";
          const ratioText = trBatterRatioLabel(batter, batch.grinder);
          el.infoModalBody.append(
            createInfoParagraph(
              parseBoldSegments(
                `[[${batterName}${grinderSuffix}:]] ${ratioText}`
              )
            )
          );
          const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
          const bNut =
            m && typeof m.calculateBatterNutrition === "function"
              ? m.calculateBatterNutrition(batch.totalDryGrams, batter.nutrition)
              : null;
          if (bNut) {
            const box = document.createElement("div");
            box.className = "batch-nutrition-box";
            box.id = "batchNutritionBox";

            const heading = document.createElement("p");
            heading.className = "batch-nutrition-heading";
            heading.textContent = tOpt("info.ratio.batchHeading", "Batch estimate");

            const grid = document.createElement("div");
            grid.className = "batch-nutrition-grid";

            const yieldUnit = trBatterYieldUnit(batter, bNut.yieldCount);
            const items = [
              {
                id: "batterYieldValue",
                label: tOpt("batter.estYieldLabel", "Est. Yield"),
                value: `~${bNut.yieldCount} ${yieldUnit}`
              },
              {
                id: "batchCaloriesValue",
                label: tOpt("info.ratio.caloriesLabel", "Calories"),
                value: `~${bNut.kcal.toLocaleString("en-US")} kcal`
              },
              {
                id: "batchProteinValue",
                label: tOpt("info.ratio.proteinLabel", "Protein"),
                value: `~${bNut.proteinGrams} g`
              },
              {
                id: "batchDryWeightValue",
                label: tOpt("info.ratio.dryWeightLabel", "Dry weight"),
                value: `${bNut.totalDryGrams.toLocaleString("en-US")} g`
              }
            ];

            items.forEach((item) => {
              const cell = document.createElement("div");
              cell.className = "batch-nutrition-cell";
              const valEl = document.createElement("strong");
              valEl.className = "batch-nutrition-value";
              valEl.id = item.id;
              valEl.textContent = item.value;
              const lblEl = document.createElement("span");
              lblEl.className = "batch-nutrition-label";
              lblEl.textContent = item.label;
              cell.append(valEl, lblEl);
              grid.appendChild(cell);
            });

            box.append(heading, grid);
            el.infoModalBody.append(box);
            el.infoModalBody.append(
              createInfoNote(
                tOpt(
                  "batter.carbsFiberNote",
                  `Approx. ${bNut.carbsGrams} g carbs · ${bNut.fiberGrams} g fiber per batch (dry mix basis).`,
                  { carbs: bNut.carbsGrams, fiber: bNut.fiberGrams }
                )
              )
            );
          }
        }
      } else if (grain && vesselMeta && vesselData) {
        const eff = getEffectiveCookTarget(grain, state.vessel);
        const ratioStr = formatNumber(eff.effectiveWaterRatio);
        const baseRatioStr = formatNumber(eff.baseWaterRatio);
        const waterWord =
          eff.effectiveWaterRatio === 1
            ? tOpt("setup.cupSingular", "cup")
            : tOpt("setup.cupPlural", "cups");
        const grainName = trGrainName(grain);
        const vesselLabel = trVesselLabel(vesselMeta);
        const vesselForEn =
          currentLocale === "en"
            ? `${/^[aeiou]/i.test(vesselLabel) ? "an" : "a"} ${vesselLabel}`
            : vesselLabel;
        el.infoModalBody.append(
          createInfoParagraph(
            parseBoldSegments(
              tOpt(
                "info.ratio.body",
                `For ${grainName} in ${vesselForEn}, [[1 : ${ratioStr}]] means [[1 cup dry grain]] needs [[${ratioStr} ${waterWord} water]].`,
                { grain: grainName, vessel: vesselForEn, ratio: ratioStr, unit: waterWord }
              )
            )
          )
        );
        if (eff.texture !== "standard") {
          const texBadge = document.createElement("p");
          texBadge.className = "texture-ratio-badge";
          texBadge.id = "infoTextureBadge";
          texBadge.textContent = tOpt(
            "texture.ratioNote",
            `Adjusted for ${trTextureLabel(eff.texture)} texture (base 1 : ${baseRatioStr}).`,
            { texture: trTextureLabel(eff.texture), baseRatio: baseRatioStr }
          );
          el.infoModalBody.append(texBadge);
        }
        el.infoModalBody.append(
          createInfoParagraph([
            tOpt(
              "info.ratio.switchHint",
              "Switching cooking methods above automatically updates this ratio for you."
            )
          ])
        );

        const cupStandard = getCupStandard(state.cupStandardId);
        const batch = getScaledBatchForState(grain, vesselData, cupStandard);
        const batchGrams = batch.grainGrams;
        const batchNutrition =
          typeof window !== "undefined" &&
          window.GrainRatioMeasurements &&
          typeof window.GrainRatioMeasurements.calculateBatchNutrition === "function"
            ? window.GrainRatioMeasurements.calculateBatchNutrition(batchGrams, grain.nutrition)
            : null;
        if (batchNutrition) {
          const box = document.createElement("div");
          box.className = "batch-nutrition-box";
          box.id = "batchNutritionBox";

          const heading = document.createElement("p");
          heading.className = "batch-nutrition-heading";
          heading.textContent = tOpt("info.ratio.batchHeading", "Batch estimate");

          const grid = document.createElement("div");
          grid.className = "batch-nutrition-grid";

          const isCustomGrain = Boolean(grain.isCustom);
          const roundedServings = Math.max(1, Math.round(batchNutrition.servingsRaw));
          const servingsVal =
            currentLocale === "en"
              ? batchNutrition.servingsText.replace(/\s+servings?$/i, "")
              : `~${roundedServings}`;
          const kcalVal = isCustomGrain ? "—" : `~${batchNutrition.kcal.toLocaleString("en-US")} kcal`;
          const proteinVal = isCustomGrain ? "—" : `~${Math.round(batchNutrition.proteinGrams)} g`;
          const dryWeightVal = tOpt(
            "info.ratio.dryWeightValue",
            `${batchGrams.toLocaleString("en-US")} g`,
            { g: batchGrams.toLocaleString("en-US") }
          );

          const items = [
            {
              id: "batchServingsValue",
              label: tOpt("info.ratio.servingsLabel", "Servings"),
              value: servingsVal
            },
            {
              id: "batchCaloriesValue",
              label: tOpt("info.ratio.caloriesLabel", "Calories"),
              value: kcalVal
            },
            {
              id: "batchProteinValue",
              label: tOpt("info.ratio.proteinLabel", "Protein"),
              value: proteinVal
            },
            {
              id: "batchDryWeightValue",
              label: tOpt("info.ratio.dryWeightLabel", "Dry weight"),
              value: dryWeightVal
            }
          ];

          items.forEach((item) => {
            const cell = document.createElement("div");
            cell.className = "batch-nutrition-cell";
            const valEl = document.createElement("strong");
            valEl.className = "batch-nutrition-value";
            valEl.id = item.id;
            valEl.textContent = item.value;
            const lblEl = document.createElement("span");
            lblEl.className = "batch-nutrition-label";
            lblEl.textContent = item.label;
            cell.append(valEl, lblEl);
            grid.appendChild(cell);
          });

          box.append(heading, grid);
          if (isCustomGrain) {
            const noteEl = document.createElement("p");
            noteEl.className = "batch-nutrition-note";
            noteEl.id = "customNutritionNote";
            noteEl.textContent = tOpt(
              "info.ratio.customNutritionNote",
              "Custom variety — nutrition not estimated."
            );
            box.appendChild(noteEl);
          }
          el.infoModalBody.append(box);
        }
      } else {
        el.infoModalBody.append(
          createInfoParagraph(
            parseBoldSegments(
              tOpt(
                "info.ratio.generic",
                "A ratio like [[1 : 2]] means 1 cup dry grain needs 2 cups water."
              )
            )
          )
        );
      }
    } else if (topic === "soak") {
      title = tOpt("info.soak.title", "Why soak before cooking?");
      el.infoModalBody.append(
        createInfoParagraph([
          tOpt(
            "info.soak.intro",
            "Soaking softens the outer husk, helps grains absorb water evenly so they don’t split, speeds up cooking, and makes lentils and beans easier to digest."
          )
        ])
      );
      if (grain) {
        const grainName = trGrainName(grain);
        const soakStr = formatShortMinutes(grain.soakMinutes);
        const soakNote = trGrainSoakNote(grain);
        if (grain.soakOptional) {
          el.infoModalBody.append(
            createInfoParagraph([
              {
                strong: tOpt("info.soak.labelOptional", `${grainName} (${soakStr}, optional): `, {
                  grain: grainName,
                  duration: soakStr
                })
              },
              soakNote
            ]),
            createInfoNote(
              tOpt(
                "info.soak.optionalNote",
                "Soaking is optional here — a quick rinse is enough to jump straight to cooking. You can skip Stage 1 in one tap."
              )
            )
          );
        } else {
          el.infoModalBody.append(
            createInfoParagraph([
              {
                strong: tOpt("info.soak.label", `${grainName} (${soakStr}): `, {
                  grain: grainName,
                  duration: soakStr
                })
              },
              soakNote
            ])
          );
          if (isRajmaGrain(grain)) {
            const rajmaSafetyNote = trGrainSafetyNote(grain);
            if (rajmaSafetyNote) el.infoModalBody.append(createInfoNote(rajmaSafetyNote));
          } else if (grain.soakMinutes >= 120) {
            el.infoModalBody.append(
              createInfoParagraph([
                tOpt(
                  "info.soak.longNote",
                  "Long overnight soaks are strongly recommended for whole legumes to turn creamy and tender. In a rush? Use hot water to shorten soaking slightly and add a couple of extra minutes or whistles."
                )
              ])
            );
          }
        }
      }
    } else {
      return false;
    }

    el.infoModalTitle.textContent = title;
    return true;
  }

  function openInfoModal(topic, triggerEl = null) {
    if (!el.infoModal || !el.infoModalTitle || !el.infoModalBody) return;
    if (!renderInfoModalContent(topic)) return;

    activeInfoTopic = topic;
    lastInfoTrigger = triggerEl || document.activeElement;
    triggerHaptic("light");
    el.infoModal.hidden = false;
    pushDialogLayer("infoModal");
    if (el.closeInfoModalBtn) {
      el.closeInfoModalBtn.focus();
    }
  }

  function closeInfoModal({ fromPopstate = false, restoreFocus = true } = {}) {
    if (!el.infoModal || el.infoModal.hidden) return;
    activeInfoTopic = null;
    el.infoModal.hidden = true;
    popDialogLayer("infoModal", { fromPopstate });
    if (restoreFocus) {
      restoreTriggerFocus(lastInfoTrigger);
      lastInfoTrigger = null;
    }
  }

  /* -------------------- Full-Screen Cooking Mode -------------------- */

  function isCookingModeOpen() {
    return Boolean(el.cookingModeOverlay && !el.cookingModeOverlay.hidden);
  }

  function switchUnvalidatedRajmaToOpenPot() {
    triggerHaptic("light");
    state.vessel = "open_pot";
    syncTimerToSelection(false);
    saveState();
    renderAll();
    scheduleScalerAnnouncement();
    if (
      el.openCookingModeBtn &&
      !el.openCookingModeBtn.disabled &&
      typeof el.openCookingModeBtn.focus === "function"
    ) {
      el.openCookingModeBtn.focus();
    }
  }

  function syncCookingLaunchers() {
    const t = state.timer;
    const cmOpen = isCookingModeOpen();
    const engaged = isTimerEngaged();
    const isBatterMode = state.appMode === "batter";
    const activeBatter = isBatterMode ? getBatterById(state.batterId) : null;
    const activeTargetGrainId = isBatterMode && activeBatter ? `batter:${activeBatter.id}` : state.grainId;
    const activeTargetVesselId = isBatterMode && activeBatter ? "batter_mode" : state.vessel;
    const activeGrain = getGrainById(activeTargetGrainId);
    const blockedRajma = !engaged && !isBatterMode && isUnvalidatedRajmaPreset(activeGrain, state.vessel);

    const isMiniBarActive = Boolean(
      !cmOpen &&
        !t.allDone &&
        (t.running ||
          t.awaitingNext ||
          t.alarmRinging ||
          (t.durationMs > 0 && t.remainingMs < t.durationMs))
    );

    if (el.openCookingModeBtn) {
      el.openCookingModeBtn.disabled = false;
      el.openCookingModeBtn.removeAttribute("aria-disabled");
      if (blockedRajma) {
        el.openCookingModeBtn.dataset.action = "use-open-pot";
      } else {
        delete el.openCookingModeBtn.dataset.action;
      }
    }
    const timerGrainForCta = engaged ? getGrainById(t.grainId || activeTargetGrainId) : null;
    const timerVesselIdForCta = t.vessel || activeTargetVesselId;
    const timerMismatch = Boolean(
      engaged &&
        timerGrainForCta &&
        activeGrain &&
        (timerGrainForCta.id !== activeGrain.id || timerVesselIdForCta !== activeTargetVesselId)
    );

    if (el.setupSessionStatus && el.setupSessionText) {
      if (engaged && timerGrainForCta && !isMiniBarActive) {
        const timerVesselMeta = getVesselMeta(timerVesselIdForCta);
        const parts = [];
        if (timerMismatch) parts.push(trGrainName(timerGrainForCta));
        let statusState = "paused";
        if (t.allDone) {
          if (timerGrainForCta.isBatter) {
            parts.push(`${tOpt("cm.complete", "Done")} · ${tOpt("batter.readyPrefix", "Batter ready")} — ${trGrainName(timerGrainForCta)}`);
          } else {
            parts.push(
              tOpt(
                "setup.sessionDone",
                `${tOpt("cm.complete", "Done")} · ${tOpt("cm.readyToServe", "Ready to serve")}`
              )
            );
          }
          statusState = "ready";
        } else {
          const stageLabel =
            t.stageIndex === 0 && timerGrainForCta.soakOptional
              ? tOpt("cm.stageOptSoak", "Optional Soak")
              : trVesselStage(timerVesselMeta, t.stageIndex);
          const whistleActive = isWhistleCounterActive(t, timerGrainForCta, timerVesselIdForCta);
          let timeLabel = "";
          if (t.alarmRinging || t.awaitingNext) {
            timeLabel = tOpt("setup.sessionReady", "Ready");
            statusState = "ready";
          } else if (whistleActive) {
            const effW = getEffectiveCookTarget(
              timerGrainForCta,
              timerVesselIdForCta,
              getActiveTextureForGrain(timerGrainForCta, timerVesselIdForCta)
            );
            const targetW = Math.max(1, effW.whistleTarget || 1);
            const countW = Math.max(0, Math.min(targetW, Number(t.whistleCount) || 0));
            timeLabel = `${countW} / ${targetW} ${formatWhistleUnit(targetW)}`;
            statusState = t.whistleStartedAtMs ? "running" : "paused";
          } else if (t.running) {
            timeLabel = formatClock(t.remainingMs);
            statusState = "running";
          } else {
            const pausedWord = tOpt("setup.sessionPaused", "Paused");
            timeLabel = `${formatClock(t.remainingMs)} · ${pausedWord}`;
            statusState = "paused";
          }
          if (stageLabel) parts.push(stageLabel);
          if (timeLabel) parts.push(timeLabel);
        }
        el.setupSessionText.textContent = parts.join(" · ");
        el.setupSessionStatus.dataset.state = statusState;
        el.setupSessionStatus.hidden = false;
      } else {
        el.setupSessionStatus.hidden = true;
        el.setupSessionStatus.removeAttribute("data-state");
        el.setupSessionText.textContent = "";
      }
    }

    if (el.openCookingModeLabel) {
      el.openCookingModeLabel.textContent = engaged
        ? timerMismatch
          ? tOpt("setup.openActiveGrain", `Open ${trGrainName(timerGrainForCta)}`, {
              grain: trGrainName(timerGrainForCta)
            })
          : t.allDone || t.awaitingNext
            ? tOpt("setup.openTimer", "Open Timer")
            : isBatterMode
              ? tOpt("batter.resumeTimer", "Resume Batter Timer")
              : tOpt("setup.resumeCooking", "Resume Cooking")
        : isBatterMode
          ? tOpt("batter.startTimer", "Start Batter Timer")
          : blockedRajma
            ? tOpt("setup.useOpenPot", "Not validated — use Open Pot")
            : tOpt("setup.startCooking", "Start Cooking");
    }
    [el.openCookingModeBtn, el.timerMiniOpenBtn]
      .filter(Boolean)
      .forEach((btn) => {
        btn.setAttribute("aria-expanded", String(cmOpen));
      });

    if (el.timerMiniBar) {
      el.timerMiniBar.hidden = !isMiniBarActive;
    }
    if (el.openNotesSheetBtn) {
      el.openNotesSheetBtn.hidden = isMiniBarActive;
    }
    if (document.body && document.body.classList) {
      if (isMiniBarActive) {
        document.body.classList.add("mini-bar-visible");
      } else {
        document.body.classList.remove("mini-bar-visible");
      }
    }

    if (isMiniBarActive) {
      const timerGrain = getGrainById(t.grainId || state.grainId);
      const timerVessel = getVesselMeta(t.vessel || state.vessel);
      if (el.timerMiniStage && timerVessel && timerVessel.stageLabels) {
        const rawLabel =
          t.stageIndex === 0 && timerGrain && timerGrain.soakOptional
            ? tOpt("cm.stageOptSoak", "Optional Soak")
            : trVesselStage(timerVessel, t.stageIndex) ||
              tOpt("cm.stageNum", `Stage ${t.stageIndex + 1}`, { num: t.stageIndex + 1 });
        el.timerMiniStage.textContent = t.awaitingNext
          ? tOpt("cm.stageDoneSuffix", `${rawLabel} Done`, { stage: rawLabel })
          : rawLabel;
      }
      if (el.timerMiniDigits) {
        el.timerMiniDigits.textContent = t.awaitingNext ? "00:00" : formatClock(t.remainingMs);
      }
      if (el.timerMiniDot) {
        el.timerMiniDot.dataset.running = String(Boolean(t.running));
        el.timerMiniDot.dataset.alarm = String(Boolean(t.alarmRinging));
      }
    }
  }

  function openCookingMode(triggerEl = null) {
    if (!el.cookingModeOverlay || isCookingModeOpen()) return;
    if (state.appMode === "batter") {
      if (!isTimerEngaged()) {
        syncTimerToSelection(false);
      }
    } else {
      const activeGrain = getGrainById(state.grainId);
      if (!isTimerEngaged() && isUnvalidatedRajmaPreset(activeGrain, state.vessel)) {
        switchUnvalidatedRajmaToOpenPot();
        return;
      }
    }
    lastCookingModeTrigger = triggerEl || el.openCookingModeBtn || document.activeElement;
    triggerHaptic("light");
    el.cookingModeOverlay.hidden = false;
    pushDialogLayer("cookingModeOverlay");
    updateAdaptiveLayoutModes();
    syncWakeLock();
    renderTimer();
    if (el.closeCookingModeBtn && typeof el.closeCookingModeBtn.focus === "function") {
      el.closeCookingModeBtn.focus();
    }
  }

  function closeCookingMode({ fromPopstate = false, restoreFocus = true } = {}) {
    if (!el.cookingModeOverlay || !isCookingModeOpen()) return;
    if (isModalOpen("whistlePrivacyModal")) {
      closeWhistlePrivacyModal({ fromPopstate: true, restoreFocus: false });
    }
    stopAutoListen({ skipWakeLockSync: true });
    if (pendingConfirmAction) {
      clearSkipConfirmation({ restoreFocus: false });
    }
    el.cookingModeOverlay.hidden = true;
    popDialogLayer("cookingModeOverlay", { fromPopstate });
    syncWakeLock();
    syncCookingLaunchers();

    if (restoreFocus) {
      const fallback =
        el.timerMiniBar && !el.timerMiniBar.hidden ? el.timerMiniOpenBtn : el.openCookingModeBtn;
      restoreTriggerFocus(lastCookingModeTrigger, fallback);
      lastCookingModeTrigger = null;
    }
  }

  /* -------------------- Rendering -------------------- */

  function hasMatchingChildIds(container, attrName, items) {
    if (!container || !container.children || container.children.length !== items.length) {
      return false;
    }
    for (let i = 0; i < items.length; i += 1) {
      const child = container.children[i];
      if (!child || !child.dataset || child.dataset[attrName] !== String(items[i].id)) {
        return false;
      }
    }
    return true;
  }

  function renderFilterChips() {
    // Region chips (update aria-pressed and text in place to preserve focus across locale changes)
    const regions = state.data.meta.regions;
    if (hasMatchingChildIds(el.regionFilters, "regionId", regions)) {
      regions.forEach((region, idx) => {
        const btn = el.regionFilters.children[idx];
        btn.textContent = trRegionLabel(region);
        btn.setAttribute("aria-pressed", String(state.region === region.id));
      });
    } else {
      el.regionFilters.innerHTML = "";
      regions.forEach((region) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn";
        btn.dataset.regionId = region.id;
        btn.textContent = trRegionLabel(region);
        btn.setAttribute("aria-pressed", String(state.region === region.id));
        btn.addEventListener("click", () => {
          triggerHaptic("light");
          state.region = region.id;
          saveState();
          renderFilterChips();
          renderGrainList();
        });
        el.regionFilters.appendChild(btn);
      });
    }

    // Category chips (update aria-pressed and text in place to preserve focus)
    if (state.category === "custom" && state.customGrains.length === 0) {
      state.category = "all";
    }
    const baseCategories = state.data.meta.categories;
    const categories =
      state.customGrains.length > 0
        ? [...baseCategories, { id: "custom", label: tOpt("custom.badge", "Custom") }]
        : baseCategories;
    const regionScopedGrains = getAllGrains().filter(
      (g) => state.region === "all" || g.region === state.region
    );
    const getCategoryCount = (catId) =>
      catId === "custom"
        ? state.customGrains.length
        : catId === "all"
          ? regionScopedGrains.length
          : regionScopedGrains.filter((g) => g.category === catId).length;
    const formatCategoryChip = (btn, category) => {
      const label = trCategoryLabel(category).replace(/^All types$/i, "All").replace(/^Whole Legumes$/i, "Legumes");
      const count = getCategoryCount(category.id);
      btn.innerHTML = "";
      const labelSpan = document.createElement("span");
      labelSpan.className = "chip-label";
      labelSpan.textContent = label;
      const countSpan = document.createElement("span");
      countSpan.className = "chip-count";
      countSpan.textContent = String(count);
      btn.appendChild(labelSpan);
      btn.appendChild(countSpan);
      btn.setAttribute("aria-label", `${label} (${count})`);
      btn.setAttribute("aria-pressed", String(state.category === category.id));
    };

    if (hasMatchingChildIds(el.categoryFilters, "categoryId", categories)) {
      categories.forEach((category, idx) => {
        const btn = el.categoryFilters.children[idx];
        formatCategoryChip(btn, category);
      });
    } else {
      el.categoryFilters.innerHTML = "";
      categories.forEach((category) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn";
        btn.dataset.categoryId = category.id;
        formatCategoryChip(btn, category);
        btn.addEventListener("click", () => {
          triggerHaptic("light");
          state.category = category.id;
          saveState();
          renderFilterChips();
          renderGrainList();
        });
        el.categoryFilters.appendChild(btn);
      });
    }

    // Vessel selector (slim horizontal swipeable strip; update in place to preserve focus)
    const vessels = state.data.meta.vessels;
    if (hasMatchingChildIds(el.vesselFilters, "vesselId", vessels)) {
      vessels.forEach((vessel, idx) => {
        const btn = el.vesselFilters.children[idx];
        btn.textContent = trVesselLabel(vessel);
        btn.title = trVesselFullLabel(vessel);
        btn.setAttribute("aria-pressed", String(state.vessel === vessel.id));
      });
    } else {
      el.vesselFilters.innerHTML = "";
      vessels.forEach((vessel) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "vessel-btn";
        btn.dataset.vesselId = vessel.id;
        btn.textContent = trVesselLabel(vessel);
        btn.title = trVesselFullLabel(vessel);
        btn.setAttribute("aria-pressed", String(state.vessel === vessel.id));
        btn.addEventListener("click", () => {
          triggerHaptic("light");
          state.vessel = vessel.id;
          syncTimerToSelection(false);
          saveState();
          renderAll();
          scheduleScalerAnnouncement();
        });
        el.vesselFilters.appendChild(btn);
      });
    }
    ensureVesselStripObservers();
    scrollSelectedVesselIntoView();
  }

  function updateVesselStripFades() {
    if (!el.vesselFilters || !el.vesselFilters.dataset) return;
    const maxScroll = Math.max(0, el.vesselFilters.scrollWidth - el.vesselFilters.clientWidth);
    const hasOverflow = maxScroll > 1;
    const showLeft = hasOverflow && el.vesselFilters.scrollLeft > 1;
    const showRight = hasOverflow && el.vesselFilters.scrollLeft < maxScroll - 1;
    const leftStr = String(showLeft);
    const rightStr = String(showRight);
    if (el.vesselFilters.dataset.fadeLeft !== leftStr) {
      el.vesselFilters.dataset.fadeLeft = leftStr;
    }
    if (el.vesselFilters.dataset.fadeRight !== rightStr) {
      el.vesselFilters.dataset.fadeRight = rightStr;
    }
  }

  function scrollSelectedVesselIntoView() {
    if (!el.vesselFilters || el.vesselFilters.clientWidth === 0) return;
    const buttons = el.vesselFilters.querySelectorAll(".vessel-btn");
    let activeBtn = null;
    for (let i = 0; i < buttons.length; i += 1) {
      if (buttons[i].getAttribute("aria-pressed") === "true") {
        activeBtn = buttons[i];
        break;
      }
    }
    if (activeBtn) {
      const viewWidth = el.vesselFilters.clientWidth;
      const viewLeft = el.vesselFilters.scrollLeft;
      const viewRight = viewLeft + viewWidth;
      const maxScroll = Math.max(0, el.vesselFilters.scrollWidth - viewWidth);
      const clearance = 28;
      const btnLeft = activeBtn.offsetLeft - clearance;
      const btnRight = activeBtn.offsetLeft + activeBtn.offsetWidth + clearance;
      let nextLeft = viewLeft;
      if (btnLeft < viewLeft) {
        nextLeft = btnLeft;
      } else if (btnRight > viewRight) {
        nextLeft = btnRight - viewWidth;
      }
      el.vesselFilters.scrollLeft = Math.max(0, Math.min(maxScroll, nextLeft));
    }
    updateVesselStripFades();
  }

  function ensureVesselStripObservers() {
    if (!el.vesselFilters) return;
    if (!vesselStripBound) {
      vesselStripBound = true;
      el.vesselFilters.addEventListener(
        "scroll",
        () => {
          updateVesselStripFades();
        },
        { passive: true }
      );
      if (typeof ResizeObserver === "function") {
        vesselResizeObserver = new ResizeObserver(() => {
          scrollSelectedVesselIntoView();
          scheduleAdaptiveLayoutUpdate();
        });
        vesselResizeObserver.observe(el.vesselFilters);
      }
    }
    if (vesselResizeObserver) {
      const buttons = el.vesselFilters.querySelectorAll(".vessel-btn");
      for (let i = 0; i < buttons.length; i += 1) {
        vesselResizeObserver.observe(buttons[i]);
      }
    }
  }

  function getRootFontSizePx() {
    if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
      return 16;
    }
    const root = document.documentElement;
    if (!root) return 16;
    const raw = window.getComputedStyle(root).fontSize;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 16;
  }

  function updateAdaptiveLayoutModes() {
    const rootPx = getRootFontSizePx();
    const fontChanged = Math.abs(rootPx - lastRootFontPx) > 0.25;
    lastRootFontPx = rootPx;

    // Main screen mode: based strictly on container width / root font size (zero oscillation).
    if (document.body && document.body.classList && typeof document.body.classList.toggle === "function") {
      const scalerW =
        (el.scalerSection && el.scalerSection.clientWidth > 0 ? el.scalerSection.clientWidth : 0) ||
        (typeof window !== "undefined" && window.innerWidth ? window.innerWidth - 28 : 360);
      const readoutHalfEm = ((scalerW - 28) / 2) / rootPx;
      const needsMainA11y = readoutHalfEm < 7.8;
      document.body.classList.toggle("a11y-layout", needsMainA11y);
    }

    // Re-reveal active vessel / cup when root font size changes (even if container width is unchanged).
    if (fontChanged) {
      scrollSelectedVesselIntoView();
      if (dialInitialized && el.cupDial && el.cupDial.clientWidth > 0) {
        scrollCupDialTo(state.cups, { smooth: false });
      }
    }

    // Cooking Mode: based on ring inner chord vs scaled readout & 3-column stage width.
    if (
      el.cookingModeOverlay &&
      !el.cookingModeOverlay.hidden &&
      el.cookingModeOverlay.classList &&
      typeof el.cookingModeOverlay.classList.toggle === "function"
    ) {
      const shellW =
        el.cookingModeOverlay.clientWidth > 0
          ? el.cookingModeOverlay.clientWidth
          : typeof window !== "undefined" && window.innerWidth
            ? window.innerWidth
            : 360;
      const vh = typeof window !== "undefined" && window.innerHeight ? window.innerHeight : 740;
      const ringDia = vh <= 700 ? Math.min(210, shellW * 0.6) : Math.min(286, shellW * 0.72);
      const innerChordPx = ringDia * 0.64;
      const ringNeededPx = 9.4 * rootPx;
      const needsLinearTimer = innerChordPx < ringNeededPx;

      const stageColW = (Math.min(shellW, 560) - 52) / 3;
      const needsStackedStages = stageColW / rootPx < 5.8;

      el.cookingModeOverlay.classList.toggle("cm-a11y-mode", needsLinearTimer);
      el.cookingModeOverlay.classList.toggle("cm-stages-stacked", needsStackedStages);
    }
  }

  function scheduleAdaptiveLayoutUpdate() {
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      updateAdaptiveLayoutModes();
      return;
    }
    if (layoutUpdateRafId !== null) return;
    layoutUpdateRafId = window.requestAnimationFrame(() => {
      layoutUpdateRafId = null;
      updateAdaptiveLayoutModes();
    });
  }

  function initAdaptiveLayoutObservers() {
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("resize", scheduleAdaptiveLayoutUpdate, { passive: true });
    }
    if (typeof ResizeObserver === "function" && !layoutResizeObserver) {
      layoutResizeObserver = new ResizeObserver(() => {
        scheduleAdaptiveLayoutUpdate();
      });
      if (document.documentElement) layoutResizeObserver.observe(document.documentElement);
      if (el.scalerSection) layoutResizeObserver.observe(el.scalerSection);
      if (el.cookingModeOverlay) layoutResizeObserver.observe(el.cookingModeOverlay);
    }
    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
      document.fonts.ready.then(() => {
        scheduleAdaptiveLayoutUpdate();
      });
    }
  }

  function renderFavoritesFilterPill() {
    if (!el.favoritesFilterBtn || !el.favoritesFilterLabel) return;
    const validFavCount = state.favorites.filter((id) => Boolean(getGrainById(id))).length;
    el.favoritesFilterBtn.setAttribute("aria-pressed", String(state.favoritesOnly));
    const favLabel = tOpt("picker.favorites", "Favorites");
    el.favoritesFilterLabel.textContent =
      validFavCount > 0 ? `${favLabel} (${validFavCount})` : favLabel;
  }

  function ensureValidSelectedGrain() {
    if (getGrainById(state.grainId)) return;
    const filtered = getFilteredGrains({ ignoreSearch: true });
    if (filtered.length > 0) {
      state.grainId = filtered[0].id;
    } else if (state.data.grains.length > 0) {
      state.grainId = state.data.grains[0].id;
    }
  }

  function createStarSvg(size = 15) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    poly.setAttribute(
      "points",
      "12 2.5 14.9 8.6 21.6 9.5 16.7 14.2 17.9 20.9 12 17.7 6.1 20.9 7.3 14.2 2.4 9.5 9.1 8.6 12 2.5"
    );
    svg.appendChild(poly);
    return svg;
  }

  function createCheckSvg(size = 15) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2.4");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const polyline = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    polyline.setAttribute("points", "20 6 9 17 4 12");
    svg.appendChild(polyline);
    return svg;
  }

  function createGrainOptionElement(grain, section = "all") {
    const starred = isFavorite(grain.id);
    const isSelected = grain.id === state.grainId;
    const card = document.createElement("div");
    card.className = "grain-option";
    card.setAttribute("role", "listitem");
    card.dataset.selected = String(isSelected);
    card.dataset.grainId = grain.id;
    card.dataset.section = section;

    const selectBtn = document.createElement("button");
    selectBtn.type = "button";
    selectBtn.className = "grain-option-select";
    selectBtn.dataset.role = "grain-select";
    selectBtn.dataset.grainId = grain.id;
    selectBtn.dataset.section = section;
    if (isSelected) {
      selectBtn.setAttribute("aria-current", "true");
    }

    const thumb = document.createElement("div");
    thumb.className = "grain-thumb grain-thumb-md";
    thumb.setAttribute("aria-hidden", "true");
    populateGrainThumb(thumb, grain, { lazy: true });

    const textWrap = document.createElement("div");
    textWrap.className = "grain-option-text";

    const name = document.createElement("span");
    name.className = "grain-option-name";
    name.textContent = trGrainName(grain);
    if (grain.isCustom) {
      const badge = document.createElement("span");
      badge.className = "grain-custom-badge";
      badge.textContent = tOpt("custom.badge", "Custom");
      name.appendChild(badge);
    }

    const soakMeta = grain.soakOptional
      ? tOpt("setup.optSoak", getSoakStageLabel(grain))
      : `${formatShortMinutes(grain.soakMinutes)} ${tOpt("setup.soak", "soak")}`;
    const meta = document.createElement("span");
    meta.className = "grain-option-meta";
    meta.textContent = `${trRegionLabel(grain.region)} · ${trCategoryLabel(grain.category)} · ${soakMeta}`;

    textWrap.append(name, meta);
    selectBtn.append(thumb, textWrap);

    selectBtn.addEventListener("click", () => {
      triggerHaptic("light");
      state.grainId = grain.id;
      recordRecentGrain(grain.id);
      syncTimerToSelection(false);
      saveState();
      renderAll();
      closeGrainPicker();
      scheduleScalerAnnouncement();
    });

    const trailingWrap = document.createElement("div");
    trailingWrap.className = "grain-option-actions";

    if (grain.isCustom) {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "grain-option-edit-btn";
      editBtn.dataset.role = "grain-edit";
      editBtn.dataset.grainId = grain.id;
      const editLabel = tOpt("custom.editAria", `Edit ${grain.name}`, { grain: grain.name });
      editBtn.setAttribute("aria-label", editLabel);
      editBtn.title = editLabel;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "15");
      svg.setAttribute("height", "15");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "1.9");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      const pathEl = document.createElementNS("http://www.w3.org/2000/svg", "path");
      pathEl.setAttribute("d", "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z");
      svg.appendChild(pathEl);
      editBtn.appendChild(svg);
      editBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openCustomGrainModal({ type: "edit", id: grain.id }, editBtn);
      });
      trailingWrap.appendChild(editBtn);
    }

    if (isSelected) {
      const checkWrap = document.createElement("span");
      checkWrap.className = "grain-option-check";
      checkWrap.setAttribute("aria-hidden", "true");
      checkWrap.appendChild(createCheckSvg(15));
      trailingWrap.appendChild(checkWrap);
    }

    const starBtn = document.createElement("button");
    starBtn.type = "button";
    starBtn.className = "fav-star-btn";
    starBtn.dataset.role = "grain-fav";
    starBtn.dataset.grainId = grain.id;
    starBtn.dataset.section = section;
    syncFavoriteStarButton(starBtn, trGrainName(grain), starred);
    starBtn.appendChild(createStarSvg(16));
    starBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFavorite(grain.id, starBtn);
    });

    trailingWrap.appendChild(starBtn);
    card.append(selectBtn, trailingWrap);
    return card;
  }

  function createGrainGroupSection(headingId, headingText, grains, sectionKey) {
    const group = document.createElement("div");
    group.className = "picker-group";
    const heading = document.createElement("h3");
    heading.id = headingId;
    heading.className = "picker-group-label";
    heading.textContent = headingText;
    const list = document.createElement("div");
    list.className = "picker-grain-group-list";
    list.setAttribute("role", "list");
    list.setAttribute("aria-labelledby", headingId);
    grains.forEach((grain) => {
      list.appendChild(createGrainOptionElement(grain, sectionKey));
    });
    group.append(heading, list);
    return group;
  }

  function renderGrainList() {
    renderFavoritesFilterPill();
    const filtered = getFilteredGrains();
    el.varietyCount.textContent =
      filtered.length === 1
        ? tOpt("picker.varietyCountOne", "1 variety")
        : tOpt("picker.varietyCount", `${filtered.length} varieties`, { count: filtered.length });

    el.grainList.innerHTML = "";

    if (filtered.length === 0) {
      el.grainList.hidden = true;
      el.emptyState.hidden = false;
      if (state.favoritesOnly && !state.searchQuery.trim()) {
        el.emptyStateMessage.textContent = tOpt(
          "picker.emptyFavorites",
          "No favorite varieties match this filter yet. Tap the star on any variety to pin it here."
        );
      } else {
        el.emptyStateMessage.textContent = tOpt(
          "picker.empty",
          "No varieties match your search or filter."
        );
      }
      return;
    }

    el.grainList.hidden = false;
    el.emptyState.hidden = true;

    const showRecent =
      !state.searchQuery.trim() &&
      state.region === "all" &&
      state.category === "all" &&
      !state.favoritesOnly;

    if (showRecent) {
      const recentList = state.recentGrains
        .map((id) => getGrainById(id))
        .filter(Boolean)
        .slice(0, RECENT_GRAINS_LIMIT);
      if (recentList.length > 0) {
        if (typeof el.grainList.removeAttribute === "function") {
          el.grainList.removeAttribute("role");
        }
        el.grainList.appendChild(
          createGrainGroupSection(
            "pickerRecentHeading",
            tOpt("picker.recent", "Recent"),
            recentList,
            "recent"
          )
        );
        const divider = document.createElement("div");
        divider.className = "picker-group-divider";
        divider.setAttribute("aria-hidden", "true");
        el.grainList.appendChild(divider);
        el.grainList.appendChild(
          createGrainGroupSection(
            "pickerAllHeading",
            tOpt("picker.allVarieties", "All varieties"),
            filtered,
            "all"
          )
        );
        return;
      }
    }

    el.grainList.setAttribute("role", "list");
    filtered.forEach((grain) => {
      el.grainList.appendChild(createGrainOptionElement(grain, "all"));
    });
  }

  function getDialPillByValue(value) {
    if (!el.cupDial) return null;
    const pills = el.cupDial.querySelectorAll(".cup-dial-pill");
    for (let i = 0; i < pills.length; i += 1) {
      if (Math.abs(Number(pills[i].dataset.cups) - value) < 1e-6) {
        return pills[i];
      }
    }
    return null;
  }

  function updateCupDialFades() {
    if (!el.cupDial || !el.cupDialWrap) return;
    const maxScroll = Math.max(0, el.cupDial.scrollWidth - el.cupDial.clientWidth);
    const hasOverflow = maxScroll > 1;
    const showLeft = hasOverflow && el.cupDial.scrollLeft > 1;
    const showRight = hasOverflow && el.cupDial.scrollLeft < maxScroll - 1;
    const leftStr = String(showLeft);
    const rightStr = String(showRight);
    if (el.cupDialWrap.dataset.fadeLeft !== leftStr) {
      el.cupDialWrap.dataset.fadeLeft = leftStr;
    }
    if (el.cupDialWrap.dataset.fadeRight !== rightStr) {
      el.cupDialWrap.dataset.fadeRight = rightStr;
    }
  }

  function getDialFadeClearancePx() {
    if (!el.cupDialWrap || typeof window.getComputedStyle !== "function") {
      return 32;
    }
    const styles = window.getComputedStyle(el.cupDialWrap);
    const rootFontPx =
      parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
    const toPx = (raw, fallbackPx) => {
      const s = String(raw || "").trim();
      const val = parseFloat(s);
      if (!Number.isFinite(val)) return fallbackPx;
      return s.endsWith("rem") ? val * rootFontPx : val;
    };
    const fadeW = toPx(styles.getPropertyValue("--dial-fade-w"), 24);
    const padX = toPx(styles.getPropertyValue("--dial-pad-x"), 16);
    return fadeW + padX;
  }

  function scrollCupDialTo(value, { smooth = true } = {}) {
    if (!el.cupDial || el.cupDial.clientWidth === 0) return false;
    const pill = getDialPillByValue(value);
    if (!pill) return false;

    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const useSmooth = smooth && !prefersReduced;

    if (useSmooth && typeof pill.scrollIntoView === "function") {
      pill.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest"
      });
      updateCupDialFades();
      return true;
    }

    const clearance = getDialFadeClearancePx();
    const viewWidth = el.cupDial.clientWidth;
    const viewLeft = el.cupDial.scrollLeft;
    const viewRight = viewLeft + viewWidth;
    const maxScroll = Math.max(0, el.cupDial.scrollWidth - viewWidth);
    const pillLeft = pill.offsetLeft - clearance;
    const pillRight = pill.offsetLeft + pill.offsetWidth + clearance;

    let nextLeft = viewLeft;
    if (pillLeft < viewLeft) {
      nextLeft = pillLeft;
    } else if (pillRight > viewRight) {
      nextLeft = pillRight - viewWidth;
    }
    const clampedLeft = Math.max(0, Math.min(maxScroll, nextLeft));
    if (useSmooth && typeof el.cupDial.scrollTo === "function") {
      el.cupDial.scrollTo({ left: clampedLeft, behavior: "smooth" });
    } else {
      el.cupDial.scrollLeft = clampedLeft;
    }
    updateCupDialFades();
    return true;
  }

  let dialListenersBound = false;

  function getActiveModeConfig() {
    if (state.appMode === "batter") {
      if (state.batterInputMode === "g") {
        return {
          mode: "g",
          dialKey: "batter:g",
          min: MIN_BATTER_GRAMS,
          max: MAX_BATTER_GRAMS,
          step: BATTER_GRAMS_STEP,
          values: BATTER_GRAMS_DIAL_VALUES,
          value: state.batterGrams,
          promptKey: "batter.dryMixWeight",
          promptFallback: "Dry mix weight",
          decKey: "setup.decreaseGrams",
          decFallback: "Decrease grams",
          incKey: "setup.increaseGrams",
          incFallback: "Increase grams"
        };
      }
      return {
        mode: "cups",
        dialKey: "batter:cups",
        min: MIN_CUPS,
        max: MAX_CUPS,
        step: CUP_STEP,
        values: CUP_DIAL_VALUES,
        value: state.cups,
        promptKey: "setup.howManyCups",
        promptFallback: "How many cups?",
        decKey: "setup.decreaseCups",
        decFallback: "Decrease cups",
        incKey: "setup.increaseCups",
        incFallback: "Increase cups"
      };
    }
    if (state.inputMode === "g") {
      return {
        mode: "g",
        dialKey: "cook:g",
        min: MIN_GRAMS,
        max: MAX_GRAMS,
        step: GRAMS_STEP,
        values: GRAMS_DIAL_VALUES,
        value: state.grams,
        promptKey: "setup.howManyGrams",
        promptFallback: "How many grams?",
        decKey: "setup.decreaseGrams",
        decFallback: "Decrease grams",
        incKey: "setup.increaseGrams",
        incFallback: "Increase grams"
      };
    }
    if (state.inputMode === "people") {
      return {
        mode: "people",
        dialKey: "cook:people",
        min: MIN_PEOPLE,
        max: MAX_PEOPLE,
        step: PEOPLE_STEP,
        values: PEOPLE_DIAL_VALUES,
        value: state.people,
        promptKey: "setup.howManyPeople",
        promptFallback: "How many people?",
        decKey: "setup.decreasePeople",
        decFallback: "Decrease people",
        incKey: "setup.increasePeople",
        incFallback: "Increase people"
      };
    }
    return {
      mode: "cups",
      dialKey: "cook:cups",
      min: MIN_CUPS,
      max: MAX_CUPS,
      step: CUP_STEP,
      values: CUP_DIAL_VALUES,
      value: state.cups,
      promptKey: "setup.howManyCups",
      promptFallback: "How many cups?",
      decKey: "setup.decreaseCups",
      decFallback: "Decrease cups",
      incKey: "setup.increaseCups",
      incFallback: "Increase cups"
    };
  }

  function syncInputModeHeader() {
    const cfg = getActiveModeConfig();
    const isBatter = state.appMode === "batter";
    if (el.cupsLabel) {
      el.cupsLabel.textContent = tOpt(cfg.promptKey, cfg.promptFallback);
    }
    if (el.cupMinusBtn) {
      const decLbl = tOpt(cfg.decKey, cfg.decFallback);
      el.cupMinusBtn.setAttribute("aria-label", decLbl);
    }
    if (el.cupPlusBtn) {
      const incLbl = tOpt(cfg.incKey, cfg.incFallback);
      el.cupPlusBtn.setAttribute("aria-label", incLbl);
    }
    if (el.inputModeToggle) {
      const btns = el.inputModeToggle.querySelectorAll("[data-input-mode]");
      btns.forEach((btn) => {
        const m = btn.dataset.inputMode;
        if (m === "people") {
          btn.hidden = isBatter;
        }
        if (m === "g") {
          btn.textContent = isBatter
            ? tOpt("batter.modeGrams", "Grams")
            : tOpt("setup.modeGrams", "g");
        }
        btn.setAttribute("aria-pressed", String(m === cfg.mode));
      });
    }
  }

  function setInputMode(nextMode) {
    if (!isValidInputMode(nextMode)) return;
    if (state.appMode === "batter") {
      if (nextMode !== "cups" && nextMode !== "g") return;
      if (state.batterInputMode === nextMode) return;
      const batter = getBatterById(state.batterId);
      const currentBatch = batter ? getBatterBatchForState(batter) : null;
      if (nextMode === "g") {
        const approxGrams = currentBatch && Number.isFinite(currentBatch.totalDryGrams)
          ? currentBatch.totalDryGrams
          : state.batterGrams;
        state.batterGrams = Math.max(
          MIN_BATTER_GRAMS,
          Math.min(MAX_BATTER_GRAMS, Math.round(approxGrams / BATTER_GRAMS_STEP) * BATTER_GRAMS_STEP)
        );
      } else {
        const approxCups = currentBatch && Number.isFinite(currentBatch.totalCups)
          ? currentBatch.totalCups
          : state.cups;
        state.cups = Math.max(
          MIN_CUPS,
          Math.min(MAX_CUPS, Math.round(approxCups / CUP_STEP) * CUP_STEP)
        );
      }
      state.batterInputMode = nextMode;
      triggerHaptic("light");
      dialInitialized = false;
      builtDialMode = null;
      renderCupControls();
      renderBatterMode();
      scrollCupDialTo(getActiveModeConfig().value, { smooth: false });
      return;
    }
    if (state.inputMode === nextMode) return;
    const grain = getGrainById(state.grainId);
    const cupStandard = getCupStandard(state.cupStandardId);
    const servingGramsDry =
      grain && grain.nutrition && Number(grain.nutrition.servingGramsDry) > 0
        ? Number(grain.nutrition.servingGramsDry)
        : 60;
    const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
    const fromMode = state.inputMode;
    let converted;
    if (m && typeof m.convertInputModeValue === "function") {
      converted = m.convertInputModeValue({
        fromMode,
        toMode: nextMode,
        cups: state.cups,
        grams: state.grams,
        people: state.people,
        gramsPer240mlCup: grain ? grain.gramsPer240mlCup : 190,
        cupMl: cupStandard ? cupStandard.ml : 240,
        servingGramsDry
      });
    } else {
      const gramsPerCup = ((cupStandard ? cupStandard.ml : 240) / 240) * (grain ? grain.gramsPer240mlCup : 190);
      const currentGrams =
        fromMode === "g" ? state.grams : fromMode === "people" ? state.people * servingGramsDry : state.cups * gramsPerCup;
      if (nextMode === "g") {
        converted = Math.max(MIN_GRAMS, Math.min(MAX_GRAMS, Math.round(currentGrams / GRAMS_STEP) * GRAMS_STEP));
      } else if (nextMode === "people") {
        converted = Math.max(MIN_PEOPLE, Math.min(MAX_PEOPLE, Math.round(currentGrams / servingGramsDry)));
      } else {
        converted = Math.max(MIN_CUPS, Math.min(MAX_CUPS, Math.round(currentGrams / gramsPerCup / CUP_STEP) * CUP_STEP));
      }
    }

    state.inputMode = nextMode;
    if (nextMode === "g") state.grams = converted;
    else if (nextMode === "people") state.people = converted;
    else state.cups = converted;

    triggerHaptic("light");
    saveState();
    persistInputModeToStorage();
    if (nextMode === "cups") persistCupsToDurableStorage(state.cups);
    dialInitialized = false;
    renderCupControls();
    renderScaler();
    scrollCupDialTo(getActiveModeConfig().value, { smooth: false });
    scheduleScalerAnnouncement();
  }

  function updateCupDialSelection() {
    const cfg = getActiveModeConfig();
    if (el.cupMinusBtn) el.cupMinusBtn.disabled = cfg.value <= cfg.min + 1e-6;
    if (el.cupPlusBtn) el.cupPlusBtn.disabled = cfg.value >= cfg.max - 1e-6;
    if (!el.cupDial) return;
    const pills = el.cupDial.querySelectorAll(".cup-dial-pill");
    pills.forEach((btn) => {
      const val = Number(btn.dataset.cups);
      const selected = Math.abs(cfg.value - val) < 1e-6;
      btn.setAttribute("aria-selected", String(selected));
      btn.tabIndex = selected ? 0 : -1;
    });
  }

  function commitCupValue(
    nextValue,
    { persist = true, haptic = false, scroll = false, smooth = true, limitNote = "" } = {}
  ) {
    const cfg = getActiveModeConfig();
    const snapped = Math.max(
      cfg.min,
      Math.min(cfg.max, Math.round(nextValue / cfg.step) * cfg.step)
    );
    const changed = Math.abs(snapped - cfg.value) >= 1e-6;
    if (changed) {
      if (state.appMode === "batter" && cfg.mode === "g") state.batterGrams = snapped;
      else if (cfg.mode === "g") state.grams = snapped;
      else if (cfg.mode === "people") state.people = snapped;
      else state.cups = snapped;
      if (haptic) triggerHaptic("light");
    }
    updateCupDialSelection();
    if (changed) {
      renderScaler();
      scheduleScalerAnnouncement(limitNote);
    }
    if (persist && changed && !(state.appMode === "batter" && cfg.mode === "g")) {
      saveState();
      if (cfg.mode === "cups") persistCupsToDurableStorage(state.cups);
    }
    if (scroll) {
      scrollCupDialTo(snapped, { smooth });
    }
  }

  function scheduleSuppressClickReset() {
    window.clearTimeout(dialSuppressClickTimerId);
    dialSuppressClickTimerId = window.setTimeout(() => {
      dialSuppressClick = false;
      dialSuppressClickTimerId = null;
    }, 120);
  }

  function clearSuppressClick() {
    dialSuppressClick = false;
    window.clearTimeout(dialSuppressClickTimerId);
    dialSuppressClickTimerId = null;
  }

  function buildCupDial() {
    const cfg = getActiveModeConfig();
    if (!el.cupDial) return;
    const dialKey = cfg.dialKey || cfg.mode;
    if (el.cupDial.children.length > 0 && builtDialMode === dialKey) return;

    el.cupDial.innerHTML = "";
    builtDialMode = dialKey;

    cfg.values.forEach((amount) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cup-dial-pill";
      btn.setAttribute("role", "option");
      btn.dataset.cups = String(amount);
      btn.dataset.mode = cfg.mode;
      if (cfg.mode === "g") {
        btn.textContent = String(amount);
        btn.setAttribute("aria-label", `${amount} g`);
      } else if (cfg.mode === "people") {
        btn.textContent = String(amount);
        const unit =
          amount === 1
            ? tOpt("setup.personSingular", "person")
            : tOpt("setup.personPlural", "people");
        btn.setAttribute("aria-label", `${amount} ${unit}`);
      } else {
        btn.textContent = formatNumber(amount);
        btn.setAttribute("aria-label", formatDryGrainCups(amount).text);
      }
      btn.setAttribute("aria-selected", "false");
      btn.tabIndex = -1;
      btn.addEventListener("click", () => {
        if (dialSuppressClick) {
          clearSuppressClick();
          return;
        }
        const activeVal = getActiveModeConfig().value;
        const alreadySelected = Math.abs(activeVal - amount) < 1e-6;
        if (alreadySelected) {
          scrollCupDialTo(amount, { smooth: true });
          return;
        }
        commitCupValue(amount, { persist: true, haptic: true, scroll: true, smooth: true });
      });
      el.cupDial.appendChild(btn);
    });

    if (dialListenersBound) return;
    dialListenersBound = true;

    el.cupDial.addEventListener(
      "pointerdown",
      (e) => {
        clearSuppressClick();
        dialDragPointerId = e.pointerId;
        dialDragStartX = e.clientX;
        dialDragStartY = e.clientY;
        dialDragStartScrollLeft = el.cupDial.scrollLeft;
        dialDragMoved = false;
      },
      { passive: true }
    );

    el.cupDial.addEventListener(
      "pointermove",
      (e) => {
        if (dialDragPointerId === null || e.pointerId !== dialDragPointerId) return;
        const dx = Math.abs(e.clientX - dialDragStartX);
        const dy = Math.abs(e.clientY - dialDragStartY);
        const ds = Math.abs(el.cupDial.scrollLeft - dialDragStartScrollLeft);
        if (dx > DIAL_DRAG_THRESHOLD_PX || dy > DIAL_DRAG_THRESHOLD_PX || ds > DIAL_SCROLL_DRAG_PX) {
          dialDragMoved = true;
        }
      },
      { passive: true }
    );

    el.cupDial.addEventListener(
      "pointerup",
      (e) => {
        if (dialDragPointerId === null || e.pointerId !== dialDragPointerId) return;
        const ds = Math.abs(el.cupDial.scrollLeft - dialDragStartScrollLeft);
        if (dialDragMoved || ds > DIAL_SCROLL_DRAG_PX) {
          dialSuppressClick = true;
          scheduleSuppressClickReset();
        }
        dialDragPointerId = null;
        dialDragMoved = false;
      },
      { passive: true }
    );

    el.cupDial.addEventListener(
      "pointercancel",
      (e) => {
        if (dialDragPointerId === null || e.pointerId !== dialDragPointerId) return;
        dialSuppressClick = true;
        scheduleSuppressClickReset();
        dialDragPointerId = null;
        dialDragMoved = false;
      },
      { passive: true }
    );

    el.cupDial.addEventListener(
      "click",
      (e) => {
        if (!dialSuppressClick) return;
        e.preventDefault();
        e.stopPropagation();
        clearSuppressClick();
      },
      true
    );

    // Pure browse scroll: never changes selected value, math, visuals, or persisted storage.
    el.cupDial.addEventListener(
      "scroll",
      () => {
        if (
          dialDragPointerId !== null &&
          Math.abs(el.cupDial.scrollLeft - dialDragStartScrollLeft) > DIAL_SCROLL_DRAG_PX
        ) {
          dialDragMoved = true;
        }
        updateCupDialFades();
      },
      { passive: true }
    );

    el.cupDial.addEventListener("keydown", (e) => {
      const c = getActiveModeConfig();
      let next = null;
      if (e.key === "ArrowLeft") {
        next = Math.max(c.min, Math.round((c.value - c.step) / c.step) * c.step);
      } else if (e.key === "ArrowRight") {
        next = Math.min(c.max, Math.round((c.value + c.step) / c.step) * c.step);
      } else if (e.key === "Home") {
        next = c.min;
      } else if (e.key === "End") {
        next = c.max;
      }
      if (next === null) return;
      e.preventDefault();
      commitCupValue(next, { persist: true, haptic: true, scroll: true, smooth: true });
      const activePill = getDialPillByValue(getActiveModeConfig().value);
      if (activePill) activePill.focus({ preventScroll: true });
    });

    if (typeof ResizeObserver === "function") {
      dialResizeObserver = new ResizeObserver(() => {
        const nextW = el.cupDial ? el.cupDial.clientWidth : 0;
        const nextSW = el.cupDial ? el.cupDial.scrollWidth : 0;
        const activeVal = getActiveModeConfig().value;
        if (!dialInitialized) {
          if (scrollCupDialTo(activeVal, { smooth: false })) {
            dialInitialized = true;
            lastDialWidth = nextW;
            lastDialScrollWidth = nextSW;
          }
          return;
        }
        if (nextW !== lastDialWidth || nextSW !== lastDialScrollWidth) {
          lastDialWidth = nextW;
          lastDialScrollWidth = nextSW;
          scrollCupDialTo(activeVal, { smooth: false });
          return;
        }
        updateCupDialFades();
      });
      dialResizeObserver.observe(el.cupDial);
      if (el.cupDial.children && el.cupDial.children.length > 0) {
        dialResizeObserver.observe(el.cupDial.children[0]);
      }
    }
  }

  function renderCupControls() {
    syncInputModeHeader();
    buildCupDial();
    updateCupDialSelection();

    const activeVal = getActiveModeConfig().value;
    if (!dialInitialized) {
      const positioned = scrollCupDialTo(activeVal, { smooth: false });
      if (positioned) {
        dialInitialized = true;
        lastDialWidth = el.cupDial ? el.cupDial.clientWidth : 0;
        lastDialScrollWidth = el.cupDial ? el.cupDial.scrollWidth : 0;
      } else if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => {
          if (!dialInitialized && scrollCupDialTo(getActiveModeConfig().value, { smooth: false })) {
            dialInitialized = true;
            lastDialWidth = el.cupDial ? el.cupDial.clientWidth : 0;
            lastDialScrollWidth = el.cupDial ? el.cupDial.scrollWidth : 0;
          }
        });
      }
    }
    updateCupDialFades();

    const cupStandards = state.data.meta.cupStandards;
    if (hasMatchingChildIds(el.cupStandardSwitcher, "cupStandardId", cupStandards)) {
      cupStandards.forEach((std, idx) => {
        const btn = el.cupStandardSwitcher.children[idx];
        btn.title = trCupFullLabel(std);
        btn.setAttribute("aria-pressed", String(state.cupStandardId === std.id));
        const primaryEl = btn.children && btn.children[0];
        if (primaryEl) primaryEl.textContent = trCupLabel(std);
        const subEl = btn.children && btn.children[1];
        if (subEl) subEl.textContent = trCupSublabel(std);
      });
    } else {
      el.cupStandardSwitcher.innerHTML = "";
      cupStandards.forEach((std) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "segment-btn";
        btn.dataset.cupStandardId = std.id;
        btn.title = trCupFullLabel(std);
        btn.setAttribute("aria-pressed", String(state.cupStandardId === std.id));

        const primary = document.createElement("span");
        primary.className = "seg-primary";
        primary.textContent = trCupLabel(std);

        const sub = document.createElement("span");
        sub.className = "seg-sub";
        sub.textContent = trCupSublabel(std);

        btn.append(primary);
        if (sub.textContent) {
          btn.append(sub);
        }

        btn.addEventListener("click", () => {
          triggerHaptic("light");
          state.cupStandardId = std.id;
          saveState();
          persistCupStandardToDurableStorage(std.id);
          renderCupControls();
          renderScaler();
          scheduleScalerAnnouncement();
        });
        el.cupStandardSwitcher.appendChild(btn);
      });
    }
  }

  function computeWaterJarFillRatio(waterCups) {
    if (
      typeof window !== "undefined" &&
      window.GrainRatioMeasurements &&
      typeof window.GrainRatioMeasurements.computeWaterJarFillRatio === "function"
    ) {
      return window.GrainRatioMeasurements.computeWaterJarFillRatio(waterCups);
    }
    const safeCups = Number.isFinite(waterCups) ? waterCups : 2;
    const clamped = Math.max(0.5, Math.min(24, safeCups));
    const sqrtMin = Math.sqrt(0.5);
    const sqrtMax = Math.sqrt(24);
    return 0.15 + 0.81 * ((Math.sqrt(clamped) - sqrtMin) / (sqrtMax - sqrtMin));
  }

  function computeDryGrainFillRatio(cups) {
    if (
      typeof window !== "undefined" &&
      window.GrainRatioMeasurements &&
      typeof window.GrainRatioMeasurements.computeDryGrainFillRatio === "function"
    ) {
      return window.GrainRatioMeasurements.computeDryGrainFillRatio(cups);
    }
    const safeCups = Number.isFinite(cups) ? cups : 1;
    const clamped = Math.max(0.5, Math.min(8, safeCups));
    const sqrtMin = Math.sqrt(0.5);
    const sqrtMax = Math.sqrt(8);
    return 0.18 + 0.82 * ((Math.sqrt(clamped) - sqrtMin) / (sqrtMax - sqrtMin));
  }

  function updateWaterJarVisual(waterCups) {
    if (!el.waterJarFill) return;
    // Bind water fill height to total scaled water volume (cups) using a sqrt curve:
    // 0.5 cups -> 15% fill up to 24+ cups -> 96% fill within the 39-unit cavity (y=10.5..49.5).
    const fillPct = computeWaterJarFillRatio(waterCups);
    const jarBottomY = 49.5;
    const jarHeight = 39;
    const fillHeight = fillPct * jarHeight;
    const topY = jarBottomY - fillHeight;
    const drawnHeight = fillHeight + 1;

    const topYStr = topY.toFixed(1);
    const heightStr = drawnHeight.toFixed(1);
    el.waterJarFill.setAttribute("y", topYStr);
    el.waterJarFill.setAttribute("height", heightStr);
    el.waterJarFill.style.y = `${topYStr}px`;
    el.waterJarFill.style.height = `${heightStr}px`;
    if (el.waterJarSurface) {
      el.waterJarSurface.style.transform = `translateY(${topYStr}px)`;
    }
  }

  function updateGrainBowlVisual(cups) {
    if (!el.grainMoundLevel) return;
    // Scale mound height with a sqrt curve across 0.5..8 dry cups (18%..100%).
    const fillPct = computeDryGrainFillRatio(cups);
    const scaleX = 0.74 + 0.26 * fillPct;
    el.grainMoundLevel.style.transform = `scale(${scaleX.toFixed(3)}, ${fillPct.toFixed(3)})`;
    if (el.grainMoundSpecks) {
      const normalized = Math.max(0, Math.min(1, (fillPct - 0.18) / (1 - 0.18)));
      el.grainMoundSpecks.style.opacity = (0.28 + 0.42 * normalized).toFixed(2);
    }
  }

  function formatSignedPct(pct) {
    if (pct > 0) return `+${pct}%`;
    return `${pct}%`;
  }

  function formatWhistleUnit(count) {
    return Math.abs(Number(count)) === 1
      ? tOpt("tweaks.whistleUnitSingular", "whistle")
      : tOpt("tweaks.whistleUnit", "whistles");
  }

  function formatSignedDelta(delta, unit) {
    if (delta > 0) return `+${delta} ${unit}`;
    return `${delta} ${unit}`;
  }

  function buildTweaksCopySummary(grain, vesselId) {
    const eff = getEffectiveCookTarget(grain, vesselId);
    if (!eff.isTweaked) return "";
    const parts = [];
    if (eff.waterPct !== 0) {
      parts.push(`${tOpt("tweaks.waterLabel", "Water")} ${formatSignedPct(eff.waterPct)}`);
    }
    if (eff.cookDelta !== 0) {
      const unit = eff.isWhistle
        ? formatWhistleUnit(eff.cookDelta)
        : tOpt("tweaks.minUnit", "min");
      parts.push(
        `${eff.isWhistle ? tOpt("tweaks.whistleLabel", "Whistles") : tOpt("tweaks.cookLabel", "Cook time")} ${formatSignedDelta(eff.cookDelta, unit)}`
      );
    }
    return parts.join(", ");
  }

  function renderTweakControls(grain, vesselId) {
    if (!grain) return;
    const eff = getEffectiveCookTarget(grain, vesselId);
    if (el.tweakedPillBtn) {
      el.tweakedPillBtn.hidden = !eff.isTweaked;
    }
    if (el.tweakResetBtn) {
      el.tweakResetBtn.hidden = !eff.isTweaked;
    }
    if (el.tweakWaterValue) {
      el.tweakWaterValue.textContent = formatSignedPct(eff.waterPct);
    }
    if (el.tweakWaterSummary) {
      const cupStandard = getCupStandard(state.cupStandardId);
      const vesselData = grain.vessels[vesselId];
      const batch = getScaledBatchForState(grain, vesselData, cupStandard);
      el.tweakWaterSummary.textContent = `${batch.waterMl.toLocaleString("en-US")} ml`;
    }
    if (el.tweakWaterMinusBtn) {
      el.tweakWaterMinusBtn.disabled = eff.waterPct <= MIN_WATER_PCT;
    }
    if (el.tweakWaterPlusBtn) {
      el.tweakWaterPlusBtn.disabled = eff.waterPct >= MAX_WATER_PCT;
    }

    if (el.tweakCookLabel) {
      el.tweakCookLabel.textContent = eff.isWhistle
        ? tOpt("tweaks.whistleLabel", "Whistles")
        : tOpt("tweaks.cookLabel", "Cook time");
    }
    if (el.tweakCookValue) {
      const unit = eff.isWhistle
        ? formatWhistleUnit(eff.cookDelta)
        : tOpt("tweaks.minUnit", "min");
      el.tweakCookValue.textContent = formatSignedDelta(eff.cookDelta, unit);
    }
    if (el.tweakCookSummary) {
      if (eff.isWhistle) {
        const wUnit = formatWhistleUnit(eff.whistleTarget);
        el.tweakCookSummary.textContent =
          eff.cookDelta !== 0
            ? `${eff.baseWhistles} → ${eff.whistleTarget} ${wUnit}`
            : `${eff.whistleTarget} ${wUnit}`;
      } else {
        el.tweakCookSummary.textContent =
          eff.cookDelta !== 0
            ? `${formatCookEstimate(eff.baseCookMinutes)} → ${formatCookEstimate(eff.cookMinutes)}`
            : formatCookEstimate(eff.cookMinutes);
      }
    }
    if (el.tweakCookMinusBtn) {
      const minAllowed = Math.max(
        eff.isWhistle ? -2 : -5,
        1 - (eff.isWhistle ? eff.baseWhistles : eff.baseCookMinutes)
      );
      el.tweakCookMinusBtn.disabled = eff.cookDelta <= minAllowed;
    }
    if (el.tweakCookPlusBtn) {
      const maxAllowed = eff.isWhistle ? 3 : 10;
      el.tweakCookPlusBtn.disabled = eff.cookDelta >= maxAllowed;
    }
  }

  function setTweakForSelection(patch) {
    const grain = getGrainById(state.grainId);
    if (!grain) return;
    const key = getTweakKey(grain.id, state.vessel);
    const current = getTweakForSelection(grain.id, state.vessel);
    const vesselData = grain.vessels[state.vessel];
    const effBefore = getEffectiveCookTarget(grain, state.vessel);
    const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;

    const nextWaterPct =
      typeof patch.waterPct === "number"
        ? m && typeof m.clampWaterPct === "function"
          ? m.clampWaterPct(patch.waterPct)
          : Math.max(MIN_WATER_PCT, Math.min(MAX_WATER_PCT, Math.round(patch.waterPct / WATER_PCT_STEP) * WATER_PCT_STEP))
        : current.waterPct;
    const baseTarget = effBefore.isWhistle ? effBefore.baseWhistles : effBefore.baseCookMinutes;
    const nextCookDelta =
      typeof patch.cookDelta === "number"
        ? m && typeof m.clampCookDelta === "function"
          ? m.clampCookDelta(patch.cookDelta, baseTarget, { isWhistle: effBefore.isWhistle })
          : Math.max(
              1 - baseTarget,
              Math.max(effBefore.isWhistle ? -2 : -5, Math.min(effBefore.isWhistle ? 3 : 10, Math.round(patch.cookDelta)))
            )
        : current.cookDelta;

    if (nextWaterPct === 0 && nextCookDelta === 0) {
      delete state.tweaks[key];
    } else {
      state.tweaks[key] = { waterPct: nextWaterPct, cookDelta: nextCookDelta };
    }
    triggerHaptic("light");
    saveState();
    persistTweaksToStorage();
    // If timer is idle and matches selection, update its Cook stage duration live
    if (!isTimerEngaged() && vesselData) {
      syncTimerToSelection(true);
    }
    renderScaler();
    renderTimer();
    scheduleScalerAnnouncement();
  }

  function renderScaler() {
    if (state.appMode === "batter") {
      renderBatterMode();
      return;
    }
    const grain = getGrainById(state.grainId);
    if (!grain) return;
    const vesselMeta = getVesselMeta(state.vessel);
    const vesselData = grain.vessels[state.vessel];
    const cupStandard = getCupStandard(state.cupStandardId);
    const starred = isFavorite(grain.id);
    const grainName = trGrainName(grain);
    const vesselLabel = trVesselLabel(vesselMeta);
    const eff = getEffectiveCookTarget(grain, state.vessel);

    populateGrainThumb(el.selectedGrainThumb, grain, { lazy: false });
    el.selectedGrainName.textContent = grainName;
    el.selectedGrainMeta.textContent = `${trRegionLabel(grain.region)} · ${trCategoryLabel(grain.category)}`;
    el.selectedFavBtn.setAttribute("aria-pressed", String(starred));
    el.selectedFavBtn.setAttribute(
      "aria-label",
      starred
        ? tOpt("setup.removeFavAria", `Remove ${grainName} from favorites`, { grain: grainName })
        : tOpt("setup.addFavAria", `Add ${grainName} to favorites`, { grain: grainName })
    );
    el.selectedFavBtn.title = starred
      ? tOpt("setup.removeFavAria", "Remove from favorites", { grain: grainName })
      : tOpt("setup.addFavAria", "Add to favorites", { grain: grainName });
    el.selectedGrainSubtitle.textContent = trGrainSubtitle(grain);

    if (el.cookTextureToggle && typeof el.cookTextureToggle.querySelectorAll === "function") {
      const btns = el.cookTextureToggle.querySelectorAll("[data-texture]");
      const activeTex = normalizeTexture(state.texture);
      btns.forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.texture === activeTex));
      });
    }

    const batch = getScaledBatchForState(grain, vesselData, cupStandard);
    const waterCups = batch.waterCups;
    const rawWaterDisplay = formatWaterMeasurement(waterCups, cupStandard.ml);
    const grainGrams = batch.grainGrams;

    // Ensure displayed ml strictly matches rounded batch.waterMl (nearest 5 ml in g/people/tweaked modes)
    const waterMlText = batch.waterMl.toLocaleString("en-US");
    const useMlHero = state.inputMode !== "cups" || eff.waterPct !== 0 || !rawWaterDisplay.isCleanFraction;

    if (useMlHero) {
      el.waterCupsValue.textContent = waterMlText;
      el.waterUnitLabel.textContent = "ml";
      el.waterFractionHint.textContent = "";
      if (el.waterSecondaryValue) {
        const approxBreakdown = formatPracticalLocalized(batch.waterMl, cupStandard.ml);
        el.waterSecondaryValue.textContent = approxBreakdown || rawWaterDisplay.secondaryText;
      }
    } else {
      el.waterCupsValue.textContent = rawWaterDisplay.heroValue;
      el.waterUnitLabel.textContent = rawWaterDisplay.heroUnit;
      el.waterFractionHint.textContent = "";
      if (el.waterSecondaryValue) {
        el.waterSecondaryValue.textContent = `${waterMlText} ml`;
      } else if (el.waterMlValue) {
        el.waterMlValue.textContent = waterMlText;
      }
    }

    updateWaterJarVisual(waterCups);
    updateGrainBowlVisual(batch.dryCups);

    const dryGrainDisplay = formatDryGrainCups(batch.dryCups);
    if (state.inputMode !== "cups") {
      el.grainCupsValue.textContent = grainGrams.toLocaleString("en-US");
      el.grainUnitLabel.textContent = "g";
      if (el.grainSecondaryValue) {
        const roundedDryText = formatDryGrainRoundedLocalized(batch.dryCups, cupStandard.ml);
        el.grainSecondaryValue.textContent = `≈ ${roundedDryText}`;
      }
    } else {
      el.grainCupsValue.textContent = dryGrainDisplay.value;
      el.grainUnitLabel.textContent = dryGrainDisplay.unit;
      if (el.grainSecondaryValue) {
        el.grainSecondaryValue.textContent = `≈ ${grainGrams.toLocaleString("en-US")} g`;
      } else if (el.grainGramsValue) {
        el.grainGramsValue.textContent = grainGrams.toLocaleString("en-US");
      }
    }

    el.soakTimeValue.textContent = grain.soakOptional
      ? `${formatShortMinutes(grain.soakMinutes)} (${tOpt("setup.optional", "optional")})`
      : formatShortMinutes(grain.soakMinutes);
    if (el.soakInfoBtn) {
      el.soakInfoBtn.hidden = !(grain.soakMinutes > 0);
    }
    el.cookSpecLabel.textContent = tOpt("setup.cook", "Cook");
    if (eff.isWhistle) {
      el.cookEstimateValue.textContent = `${eff.whistleTarget} ${formatWhistleUnit(eff.whistleTarget)}`;
    } else {
      el.cookEstimateValue.textContent = formatCookEstimate(eff.cookMinutes);
    }

    el.releaseSpecLabel.textContent = isPressureVessel(state.vessel)
      ? tOpt("setup.release", "Release")
      : tOpt("setup.rest", "Rest");
    el.releaseTimeValue.textContent = formatShortMinutes(vesselData.naturalReleaseMinutes);

    renderTweakControls(grain, state.vessel);

    const localizedGrainSafety = trGrainSafetyNote(grain);
    const rawSoakNote = trGrainSoakNote(grain);
    const soakLineEl =
      el.soakNoteText && typeof el.soakNoteText.closest === "function"
        ? el.soakNoteText.closest(".note-line")
        : null;
    if (localizedGrainSafety && rawSoakNote) {
      // If safetyNote already begins with the soak+discard opener (e.g., Rajma), drop the duplicated opener sentence
      const safetyLower = localizedGrainSafety.toLowerCase();
      const parts = rawSoakNote.split(/(?<=[.!?।。])\s+/).map((s) => s.trim()).filter(Boolean);
      const uniqueParts = parts.filter((sentence) => {
        const norm = sentence.toLowerCase();
        const probe = norm.slice(0, Math.min(20, norm.length));
        return !(probe.length >= 10 && safetyLower.includes(probe));
      });
      const dedupedSoak = uniqueParts.join(" ").trim();
      el.soakNoteText.textContent = dedupedSoak;
      if (soakLineEl) soakLineEl.hidden = !dedupedSoak;
    } else {
      el.soakNoteText.textContent = rawSoakNote;
      if (soakLineEl) soakLineEl.hidden = !rawSoakNote;
    }
    el.vesselTipLabel.textContent = tOpt("notes.tipLabel", `${vesselLabel} tip:`, {
      vessel: vesselLabel
    });
    const localizedTip = trGrainTip(grain, state.vessel, vesselData.tip);
    const localizedWhistles = vesselData.whistles
      ? trGrainWhistles(grain, state.vessel, vesselData.whistles)
      : null;
    const localizedWhistlesForPressureTip = localizedWhistles
      ? formatInlineWhistles(localizedWhistles, "on")
      : null;
    const localizedVesselSafety = trVesselSafetyNote(vesselMeta);

    // Deduplicate repetitive phrasing between grain safetyNote and vessel tip (e.g., Rajma Open Pot)
    const tipNorm = String(localizedTip || "").trim().toLowerCase();
    const safetyNorm = String(localizedGrainSafety || "").trim().toLowerCase();
    const isTipDuplicateOfSafety =
      Boolean(tipNorm && safetyNorm) &&
      (tipNorm === safetyNorm ||
        (tipNorm.length >= 28 && safetyNorm.includes(tipNorm.slice(0, 28))) ||
        (safetyNorm.length >= 28 && tipNorm.includes(safetyNorm.slice(0, 28))));

    const tipLineEl =
      el.vesselTipText && typeof el.vesselTipText.closest === "function"
        ? el.vesselTipText.closest(".note-line")
        : null;
    if (isTipDuplicateOfSafety && !localizedWhistles) {
      el.vesselTipText.textContent = "";
      if (tipLineEl) tipLineEl.hidden = true;
    } else {
      const tipBody = isTipDuplicateOfSafety ? "" : localizedTip;
      el.vesselTipText.textContent = localizedWhistles
        ? tipBody
          ? isPressureVessel(state.vessel)
            ? tOpt("notes.tipWithWhistlesPressure", `${localizedWhistlesForPressureTip} (estimate). ${tipBody}`, {
                whistles: localizedWhistlesForPressureTip,
                tip: tipBody
              })
            : tOpt("notes.tipWithWhistles", `${localizedWhistles}. ${tipBody}`, {
                whistles: localizedWhistles,
                tip: tipBody
              })
          : localizedWhistles
        : tipBody;
      if (tipLineEl) tipLineEl.hidden = !el.vesselTipText.textContent;
    }
    const localizedTextureNote = String(trGrainTextureNote(grain) || "").trim();
    el.textureNoteText.textContent = localizedTextureNote;
    const textureLineEl =
      el.textureNoteLine ||
      (el.textureNoteText && typeof el.textureNoteText.closest === "function"
        ? el.textureNoteText.closest(".note-line")
        : null);
    if (textureLineEl) {
      textureLineEl.hidden = !localizedTextureNote;
    }

    if (el.safetyNoteLine && el.safetyNoteText) {
      const safetyParts = [];
      if (localizedGrainSafety) safetyParts.push(localizedGrainSafety);
      if (localizedVesselSafety && (!localizedGrainSafety || state.vessel !== "open_pot")) {
        safetyParts.push(localizedVesselSafety);
      }
      const combinedSafety = safetyParts.join(" ");
      el.safetyNoteText.textContent = combinedSafety;
      el.safetyNoteLine.hidden = !combinedSafety;
    }

    // Setup banner: show ONLY for critical grain-level food-safety hazards (e.g., Rajma)
    let showingSafetyCard = false;
    if (el.preCookSafetyCard && el.preCookSafetyText) {
      const blockedRajma = isUnvalidatedRajmaPreset(grain, state.vessel);
      let severity = "info";
      let badgeLabel = tOpt("setup.badgeInfo", "Safety");
      let guidanceText = "";

      if (blockedRajma) {
        severity = "critical";
        badgeLabel = tOpt("setup.badgeCritical", "Critical");
        guidanceText = tOpt(
          "setup.rajmaCriticalPrefix",
          `Not validated for dried Rajma (kidney beans). Use Open Pot: ${localizedGrainSafety || ""}`.trim(),
          { note: localizedGrainSafety || "" }
        ).trim();
      } else if (localizedGrainSafety) {
        severity = "info";
        badgeLabel = tOpt("setup.badgeInfo", "Safety");
        guidanceText = localizedGrainSafety;
      }

      if (guidanceText) {
        showingSafetyCard = true;
        el.preCookSafetyCard.hidden = false;
        el.preCookSafetyCard.dataset.severity = severity;
        if (el.preCookSafetyBadge) el.preCookSafetyBadge.textContent = badgeLabel;
        el.preCookSafetyText.textContent = guidanceText;
      } else {
        el.preCookSafetyCard.hidden = true;
        el.preCookSafetyCard.removeAttribute("data-severity");
        el.preCookSafetyText.textContent = "";
      }
    }
    if (el.setupQuoteBanner) {
      el.setupQuoteBanner.hidden = showingSafetyCard;
    }

    // Personal quick note (avoid clobbering while user is actively typing for the same grain)
    const savedNote = state.notes[grain.id] || "";
    if (el.personalNoteInput.value !== savedNote) {
      el.personalNoteInput.value = savedNote;
    }
    el.personalNoteStatus.textContent = tOpt("notes.helperText", NOTE_HELPER_TEXT);
    syncCookingLaunchers();
  }

  function populateStageStepper(container, t, timerGrain, timerVessel, durations) {
    if (!container) return;
    container.innerHTML = "";
    timerVessel.stageLabels.forEach((label, idx) => {
      const card = document.createElement("div");
      card.className = "stage-tab";
      card.setAttribute("role", "listitem");
      if (t.completedStages[idx]) {
        card.dataset.status = "completed";
      } else if (!t.allDone && idx === t.stageIndex) {
        card.dataset.status = "active";
        card.setAttribute("aria-current", "step");
      }

      const stepEl = document.createElement("span");
      stepEl.className = "stage-tab-step";
      stepEl.textContent = t.completedStages[idx]
        ? tOpt("cm.stageDone", `Stage ${idx + 1} · Done`, { num: idx + 1 })
        : tOpt("cm.stageNum", `Stage ${idx + 1}`, { num: idx + 1 });

      const nameEl = document.createElement("span");
      nameEl.className = "stage-tab-name";
      nameEl.textContent =
        idx === 0 && timerGrain.soakOptional
          ? tOpt("cm.stageOptSoak", "Optional Soak")
          : trVesselStage(timerVessel, idx) || label;

      const timeEl = document.createElement("span");
      timeEl.className = "stage-tab-time";
      const mins = Math.round(durations[idx] / 60000);
      if (timerGrain.isBatter && idx === 1) {
        timeEl.textContent = mins > 0 ? formatShortMinutes(mins) : "Cue";
      } else if (timerGrain.isBatter && idx === 2 && timerGrain.skipFinalStage) {
        timeEl.textContent = tOpt("batter.instant", "Instant");
      } else if (idx === 1) {
        const effCook = getEffectiveCookTarget(timerGrain, timerVessel.id, getActiveTextureForGrain(timerGrain, timerVessel.id));
        const showWhistlesInHeader = effCook.isWhistle && t.cookMode !== "timer";
        timeEl.textContent = showWhistlesInHeader
          ? `${effCook.whistleTarget} ${formatWhistleUnit(effCook.whistleTarget)}`
          : formatCookEstimate(mins);
      } else {
        timeEl.textContent = formatShortMinutes(mins);
      }

      card.append(stepEl, nameEl, timeEl);
      container.appendChild(card);
    });
  }

  function renderTimer() {
    const t = state.timer;
    const isBatterAppMode = state.appMode === "batter";
    const activeBatter = isBatterAppMode ? getBatterById(state.batterId) : null;
    const defaultGrainId = isBatterAppMode && activeBatter ? `batter:${activeBatter.id}` : state.grainId;
    const defaultVesselId = isBatterAppMode && activeBatter ? "batter_mode" : state.vessel;
    const timerGrain = getGrainById(t.grainId || defaultGrainId);
    if (!timerGrain) return;
    const timerVesselId = t.vessel || defaultVesselId;
    const timerVessel = getVesselMeta(timerVesselId);
    const durations = getStageDurationsMs(timerGrain, timerVesselId);
    const selectedGrain = getGrainById(defaultGrainId);

    // Cooking Mode pill toggles
    renderWakeLockButton();
    if (el.cmMuteBtn) {
      el.cmMuteBtn.setAttribute("aria-pressed", String(state.muted));
      el.cmMuteBtn.setAttribute(
        "aria-label",
        state.muted ? tOpt("cm.turnAlarmOn", "Turn alarm on") : tOpt("cm.turnAlarmOff", "Turn alarm off")
      );
      el.cmMuteBtn.title = state.muted
        ? tOpt("cm.alarmOffTitle", "Alarm off — tap to turn on")
        : tOpt("cm.alarmOnTitle", "Alarm on — tap to mute");
    }
    if (el.cmMuteLabel) {
      el.cmMuteLabel.textContent = state.muted
        ? tOpt("cm.alarmOff", "Alarm off")
        : tOpt("cm.alarmOn", "Alarm on");
    }

    // Cooking Mode header
    if (el.cmGrainName) el.cmGrainName.textContent = trGrainName(timerGrain);
    if (el.cmMethodMeta) el.cmMethodMeta.textContent = trVesselLabel(timerVessel);

    // Lock banner when browsing a different grain/vessel while timer is active
    const mismatch =
      selectedGrain &&
      (timerGrain.id !== selectedGrain.id || timerVesselId !== defaultVesselId);
    const sessionState = getTimerSessionState();
    if (el.timerLockNotice) {
      if (mismatch && sessionState !== "idle") {
        const selectedVessel = getVesselMeta(defaultVesselId);
        const activeGrainName = trGrainName(timerGrain);
        const activeVesselName = trVesselLabel(timerVessel);
        const calcGrainName = trGrainName(selectedGrain);
        const calcVesselName = trVesselLabel(selectedVessel);
        const targetLabel =
          timerGrain.id === selectedGrain.id ? calcVesselName : calcGrainName;
        el.timerLockNotice.hidden = false;
        if (sessionState === "completed_dismissed") {
          if (el.timerLockText) {
            el.timerLockText.textContent = tOpt(
              "cm.mismatchCompleted",
              `Completed timer: ${activeGrainName} (${activeVesselName}). Calculator: ${calcGrainName} (${calcVesselName}).`,
              {
                activeGrain: activeGrainName,
                activeVessel: activeVesselName,
                calcGrain: calcGrainName,
                calcVessel: calcVesselName
              }
            );
          }
          if (el.syncTimerBtn) {
            el.syncTimerBtn.hidden = false;
            el.syncTimerBtn.disabled = false;
            el.syncTimerBtn.textContent = tOpt(
              "cm.finishAndLoad",
              `Finish & Load ${targetLabel}`,
              { target: targetLabel }
            );
          }
        } else {
          const statusWord =
            sessionState === "alarm_ringing"
              ? tOpt("cm.statusAlarmRinging", "alarm ringing")
              : sessionState === "running"
                ? tOpt("cm.statusRunning", "running")
                : tOpt("cm.statusInProgress", "in progress");
          if (el.timerLockText) {
            el.timerLockText.textContent = tOpt(
              "cm.mismatchActive",
              `Active timer (${statusWord}): ${activeGrainName} (${activeVesselName}). Calculator: ${calcGrainName} (${calcVesselName}). Finish or reset this session before switching.`,
              {
                status: statusWord,
                activeGrain: activeGrainName,
                activeVessel: activeVesselName,
                calcGrain: calcGrainName,
                calcVessel: calcVesselName
              }
            );
          }
          if (el.syncTimerBtn) {
            el.syncTimerBtn.hidden = true;
            el.syncTimerBtn.disabled = true;
          }
        }
      } else {
        el.timerLockNotice.hidden = true;
        if (el.syncTimerBtn) {
          el.syncTimerBtn.hidden = false;
          el.syncTimerBtn.disabled = false;
        }
      }
    }

    // Continuous alarm banner inside Cooking Mode
    const currentLabel = timerVessel.stageLabels[t.stageIndex];
    const nextLabel = t.stageIndex < 2 ? timerVessel.stageLabels[t.stageIndex + 1] : null;
    const completionCopy = getStageCompletionCopy(timerGrain, timerVessel, t.stageIndex);
    if (el.cmAlarmBanner) {
      if (t.alarmRinging) {
        el.cmAlarmBanner.hidden = false;
        if (el.cmAlarmBannerTitle) el.cmAlarmBannerTitle.textContent = completionCopy.headline;
        if (el.cmAlarmBannerSubtitle) {
          el.cmAlarmBannerSubtitle.textContent = state.muted
            ? completionCopy.bannerSubtitleMuted
            : completionCopy.bannerSubtitleRinging;
        }
        if (el.cmAlarmPrimaryBtn) {
          el.cmAlarmPrimaryBtn.textContent = completionCopy.alarmPrimaryLabel;
        }
        if (el.cmAlarmDismissOnlyBtn) {
          el.cmAlarmDismissOnlyBtn.hidden = Boolean(t.allDone);
        }
      } else {
        el.cmAlarmBanner.hidden = true;
      }
    }

    // 3-stage pipeline progress indicator (read-only)
    populateStageStepper(el.cmStageStepper, t, timerGrain, timerVessel, durations);

    updateTimerDisplay();

    const whistleEligible = isWhistleCounterEligible(t, timerGrain, timerVesselId);
    const whistleCounterMode = isWhistleCounterActive(t, timerGrain, timerVesselId);
    const effCook = getEffectiveCookTarget(timerGrain, timerVesselId, getActiveTextureForGrain(timerGrain, timerVesselId));
    const whistleTarget = Math.max(1, effCook.whistleTarget || 1);
    const whistleCount = Math.max(0, Math.min(whistleTarget, Number(t.whistleCount) || 0));

    if (el.cookingModeOverlay && el.cookingModeOverlay.dataset) {
      if (whistleCounterMode) {
        el.cookingModeOverlay.dataset.whistleMode = "true";
      } else {
        delete el.cookingModeOverlay.dataset.whistleMode;
      }
    }
    if (el.cmCookModeToggle) {
      el.cmCookModeToggle.hidden = !whistleEligible;
    }
    if (el.cmModeWhistlesBtn) {
      el.cmModeWhistlesBtn.setAttribute("aria-pressed", String(whistleCounterMode));
    }
    if (el.cmModeTimerBtn) {
      el.cmModeTimerBtn.setAttribute("aria-pressed", String(!whistleCounterMode));
    }
    if (whistleCounterMode && t.whistleStartedAtMs && whistleElapsedIntervalId === null) {
      startWhistleElapsedLoop();
    } else if (!whistleCounterMode) {
      stopWhistleElapsedLoop();
    }
    if ((!whistleCounterMode || !isCookingModeOpen()) && (isAutoListenActive() || autoListenState === "error")) {
      stopAutoListen({ skipWakeLockSync: true });
    } else {
      renderAutoListenUI({ whistleCounterMode });
    }

    // Primary button, skip button, whistle controls & hint message
    const actionStageLabel =
      t.stageIndex === 0 && timerGrain.soakOptional ? "Optional Soak" : currentLabel;
    const skipLabel =
      t.stageIndex === 0 && timerGrain.soakOptional
        ? tOpt("cm.skipOptionalSoak", "Skip optional soak")
        : tOpt("cm.skip", "Skip Stage");
    const whistleCue = whistleCounterMode ? null : getWhistleCueState(t, timerGrain, timerVesselId);

    if (el.cmWhistleControlBox && el.cmWhistleStatusText && el.cmFirstWhistleBtn) {
      if (whistleCue) {
        el.cmWhistleControlBox.hidden = false;
        el.cmWhistleStatusText.textContent = whistleCue.statusText;
        el.cmFirstWhistleBtn.textContent = whistleCue.buttonLabel;
        if (whistleCue.anchored) {
          el.cmFirstWhistleBtn.dataset.anchored = "true";
        } else {
          delete el.cmFirstWhistleBtn.dataset.anchored;
        }
      } else {
        el.cmWhistleControlBox.hidden = true;
        delete el.cmFirstWhistleBtn.dataset.anchored;
      }
    }

    let primaryLabel = "";
    let primaryReadyNext = false;
    let skipDisabled = false;
    let hintText = "";
    let hintHighlight = false;

    if (t.allDone) {
      primaryLabel = t.alarmRinging
        ? tOpt("cm.dismissAlarm", "Dismiss Alarm")
        : timerGrain.isBatter
          ? tOpt("batter.finish", "Finish")
          : tOpt("cm.finishCooking", "Finish Cooking");
      primaryReadyNext = true;
      skipDisabled = true;
      hintText = completionCopy.hintText;
      hintHighlight = true;
      if (pendingConfirmAction) pendingConfirmAction = null;
    } else if (t.awaitingNext && nextLabel) {
      primaryLabel = completionCopy.primaryActionLabel;
      primaryReadyNext = true;
      hintText = completionCopy.hintText;
      hintHighlight = true;
      if (pendingConfirmAction) pendingConfirmAction = null;
    } else if (whistleCounterMode) {
      primaryLabel = tOpt("cm.whistlePlusOne", "+1 Whistle");
      hintText = tOpt(
        "cm.whistleCounterHint",
        `Tap +1 after each whistle. Moves to release at ${whistleTarget}.`,
        { target: whistleTarget }
      );
      if (pendingConfirmAction) pendingConfirmAction = null;
    } else if (t.running) {
      primaryLabel = tOpt("cm.pause", "Pause");
      hintText = whistleCue
        ? whistleCue.hintText
        : t.stageIndex === 0 && timerGrain.soakOptional
          ? `${tOpt("cm.stageOptSoak", "Optional Soak")} (${formatShortMinutes(timerGrain.soakMinutes)})`
          : t.stageIndex === 1 && isRajmaGrain(timerGrain)
            ? tOpt(
                `grain.${RAJMA_ID}.stage2Hint`,
                "Boil vigorously at 100°C for at least 30 min, then simmer covered until tender."
              )
            : trVesselHint(timerVessel, t.stageIndex);
    } else {
      const isFresh = t.remainingMs === t.durationMs || t.remainingMs === 0;
      const localizedActionStage =
        t.stageIndex === 0 && timerGrain.soakOptional
          ? tOpt("cm.stageOptSoak", "Optional Soak")
          : trVesselStage(timerVessel, t.stageIndex) || actionStageLabel;
      if (timerGrain.isBatter && t.stageIndex === 1) {
        primaryLabel = isFresh
          ? tOpt("batter.startGrind", "Start Grind")
          : tOpt("batter.resumeGrind", "Resume Grind");
      } else if (timerGrain.isBatter && t.stageIndex === 2) {
        primaryLabel = timerGrain.fermented
          ? isFresh
            ? tOpt("batter.startFerment", "Start Ferment")
            : tOpt("batter.resumeFerment", "Resume Ferment")
          : isFresh
            ? tOpt("batter.startRest", "Start Rest")
            : tOpt("batter.resumeRest", "Resume Rest");
      } else if (isFresh) {
        const startKey =
          t.stageIndex === 0
            ? timerGrain.soakOptional
              ? "cm.startOptSoak"
              : "cm.startSoak"
            : t.stageIndex === 1
              ? "cm.startCook"
              : isPressureVessel(timerVesselId)
                ? "cm.startRelease"
                : "cm.startRest";
        primaryLabel = tOpt(
          startKey,
          tOpt("cm.startStage", `Start ${localizedActionStage}`, { stage: localizedActionStage }),
          { stage: localizedActionStage }
        );
      } else {
        const resumeKey =
          t.stageIndex === 0
            ? timerGrain.soakOptional
              ? "cm.resumeOptSoak"
              : "cm.resumeSoak"
            : t.stageIndex === 1
              ? "cm.resumeCook"
              : isPressureVessel(timerVesselId)
                ? "cm.resumeRelease"
                : "cm.resumeRest";
        primaryLabel = tOpt(
          resumeKey,
          tOpt("cm.resumeStage", `Resume ${localizedActionStage}`, { stage: localizedActionStage }),
          { stage: localizedActionStage }
        );
      }
      hintText = whistleCue
        ? whistleCue.hintText
        : t.stageIndex === 0 && timerGrain.soakOptional
          ? `${tOpt("cm.stageOptSoak", "Optional Soak")} (${formatShortMinutes(timerGrain.soakMinutes)})`
          : t.stageIndex === 1 && isRajmaGrain(timerGrain)
            ? tOpt(
                `grain.${RAJMA_ID}.stage2Hint`,
                "Boil vigorously at 100°C for at least 30 min, then simmer covered until tender."
              )
            : trVesselHint(timerVessel, t.stageIndex);
    }

    if (el.cmPrimaryBtn) {
      el.cmPrimaryBtn.textContent = primaryLabel;
      if (primaryReadyNext) {
        el.cmPrimaryBtn.dataset.state = "ready-next";
      } else {
        el.cmPrimaryBtn.removeAttribute("data-state");
      }
    }
    if (el.cmWhistleMinusBtn) {
      el.cmWhistleMinusBtn.hidden = !whistleCounterMode || Boolean(t.allDone);
      el.cmWhistleMinusBtn.disabled = !whistleCounterMode || Boolean(t.allDone) || whistleCount <= 0;
    }
    if (el.cmAddMinuteBtn) {
      el.cmAddMinuteBtn.hidden = whistleCounterMode || Boolean(t.allDone);
      el.cmAddMinuteBtn.disabled = Boolean(t.allDone || t.awaitingNext || whistleCounterMode);
    }
    if (el.cmSkipBtn) {
      el.cmSkipBtn.hidden = Boolean(t.allDone);
      el.cmSkipBtn.disabled = skipDisabled || Boolean(t.allDone);
      el.cmSkipBtn.textContent = skipLabel;
    }
    if (el.cmResetBtn) {
      const isCompletedDismissed = Boolean(t.allDone && !t.alarmRinging);
      el.cmResetBtn.textContent = isCompletedDismissed
        ? tOpt("cm.startOver", "Start Over")
        : tOpt("cm.reset", "Reset");
      el.cmResetBtn.setAttribute(
        "aria-label",
        whistleCounterMode
          ? tOpt("cm.whistleResetAria", "Reset whistle count")
          : isCompletedDismissed
            ? tOpt("cm.startOverAria", "Start over from Stage 1")
            : tOpt("cm.resetAria", "Reset timer and start over")
      );
      const wetHandRow =
        typeof el.cmResetBtn.closest === "function"
          ? el.cmResetBtn.closest(".cm-wet-hand-actions")
          : el.cmResetBtn.parentElement;
      if (wetHandRow && wetHandRow.classList) {
        if (t.allDone) {
          wetHandRow.classList.add("cm-wet-hand-actions-single");
        } else {
          wetHandRow.classList.remove("cm-wet-hand-actions-single");
        }
      }
    }
    if (el.cmStageHintText) {
      el.cmStageHintText.textContent = hintText;
      if (hintHighlight) {
        el.cmStageHintText.dataset.highlight = "true";
      } else {
        el.cmStageHintText.removeAttribute("data-highlight");
      }
    }

    renderPendingConfirm();
  }

  // Ultra-lightweight 5×7 dot-matrix glyphs (numeric + colon/slash/space only, zero external fonts)
  const DOT_MATRIX_GLYPHS = {
    "0": [14, 17, 17, 17, 17, 17, 14],
    "1": [4, 12, 4, 4, 4, 4, 14],
    "2": [14, 17, 1, 6, 8, 16, 31],
    "3": [30, 1, 1, 14, 1, 1, 30],
    "4": [2, 6, 10, 18, 31, 2, 2],
    "5": [31, 16, 30, 1, 1, 17, 14],
    "6": [14, 16, 16, 30, 17, 17, 14],
    "7": [31, 1, 2, 4, 8, 8, 8],
    "8": [14, 17, 17, 14, 17, 17, 14],
    "9": [14, 17, 17, 15, 1, 1, 14],
    ":": [0, 0, 1, 0, 1, 0, 0],
    "/": [1, 2, 2, 4, 8, 8, 16],
    " ": [0, 0, 0, 0, 0, 0, 0]
  };
  const DOT_RING_SEGMENTS = 60;
  let lastDotMatrixText = "";
  let dotRingDots = null;

  function renderDotMatrixDigits(text) {
    const container = el.cmDotMatrixDigits;
    if (!container) return;
    if (!isMatrixTheme()) {
      if (lastDotMatrixText !== "" || (container.children && container.children.length > 0)) {
        lastDotMatrixText = "";
        container.innerHTML = "";
      }
      return;
    }
    if (text === lastDotMatrixText) return;
    if (typeof document.createElementNS !== "function") return;
    lastDotMatrixText = text;

    const svgNs = "http://www.w3.org/2000/svg";
    const pitch = 5;
    const radius = 1.95;
    const charGap = 5;
    const chars = String(text || "00:00").split("");
    let cursorX = 0;
    const positions = chars.map((ch) => {
      const cols = ch === ":" ? 1 : ch === " " ? 2 : 5;
      const x = cursorX;
      cursorX += cols * pitch + charGap;
      return { ch, cols, x };
    });
    const totalW = Math.max(1, cursorX - charGap);
    const totalH = 7 * pitch;

    const svg = document.createElementNS(svgNs, "svg");
    svg.setAttribute("viewBox", `0 0 ${totalW} ${totalH}`);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");

    for (const item of positions) {
      const rows = DOT_MATRIX_GLYPHS[item.ch];
      if (!rows) continue;
      for (let r = 0; r < 7; r += 1) {
        for (let c = 0; c < item.cols; c += 1) {
          const bit = 1 << (item.cols - 1 - c);
          const isOn = Boolean(rows[r] & bit);
          const dot = document.createElementNS(svgNs, "circle");
          dot.setAttribute("cx", (item.x + c * pitch + pitch / 2).toFixed(2));
          dot.setAttribute("cy", (r * pitch + pitch / 2).toFixed(2));
          dot.setAttribute("r", String(isOn ? radius : radius * 0.72));
          dot.setAttribute("class", isOn ? "dm-on" : "dm-off");
          svg.appendChild(dot);
        }
      }
    }

    container.innerHTML = "";
    container.appendChild(svg);
  }

  function ensureDotProgressRing() {
    const group = el.cmDotRing;
    if (!group || typeof document.createElementNS !== "function") return null;
    if (dotRingDots && dotRingDots.length === DOT_RING_SEGMENTS && group.children && group.children.length === DOT_RING_SEGMENTS) {
      return dotRingDots;
    }
    const svgNs = "http://www.w3.org/2000/svg";
    group.innerHTML = "";
    const dots = [];
    for (let i = 0; i < DOT_RING_SEGMENTS; i += 1) {
      const angle = (i / DOT_RING_SEGMENTS) * Math.PI * 2;
      const cx = 110 + Math.cos(angle) * RING_RADIUS;
      const cy = 110 + Math.sin(angle) * RING_RADIUS;
      const isQuarter = i % 15 === 0;
      const dot = document.createElementNS(svgNs, "circle");
      dot.setAttribute("cx", cx.toFixed(2));
      dot.setAttribute("cy", cy.toFixed(2));
      dot.setAttribute("r", isQuarter ? "3.2" : "2.35");
      group.appendChild(dot);
      dots.push(dot);
    }
    dotRingDots = dots;
    return dots;
  }

  function updateDotProgressRing(ratio, { isRunning, isCompleteState, isAlarm }) {
    const group = el.cmDotRing;
    if (!group) return;
    const dots = ensureDotProgressRing();
    if (!dots) return;
    group.dataset.alarm = String(Boolean(isAlarm));
    group.dataset.complete = String(Boolean(isCompleteState));
    const litCount = isCompleteState
      ? DOT_RING_SEGMENTS
      : Math.max(0, Math.min(DOT_RING_SEGMENTS, Math.ceil(ratio * DOT_RING_SEGMENTS)));
    const headIdx = isRunning && litCount > 0 ? litCount - 1 : -1;
    for (let i = 0; i < DOT_RING_SEGMENTS; i += 1) {
      const dot = dots[i];
      if (!dot || !dot.dataset) continue;
      if (i === headIdx) {
        dot.dataset.state = "head";
      } else if (i < litCount) {
        dot.dataset.state = "active";
      } else {
        dot.dataset.state = "elapsed";
      }
    }
  }

  function updateTimerDisplay() {
    const t = state.timer;
    const timerGrain = getGrainById(t.grainId || state.grainId);
    if (!timerGrain) return;
    const timerVesselId = t.vessel || state.vessel;
    const timerVessel = getVesselMeta(timerVesselId);
    const completionCopy = getStageCompletionCopy(timerGrain, timerVessel, t.stageIndex);
    const whistleCounterMode = isWhistleCounterActive(t, timerGrain, timerVesselId);
    const whistleCue = whistleCounterMode ? null : getWhistleCueState(t, timerGrain, timerVesselId);

    let ratio;
    if (whistleCounterMode) {
      const eff = getEffectiveCookTarget(timerGrain, timerVesselId, getActiveTextureForGrain(timerGrain, timerVesselId));
      const target = Math.max(1, eff.whistleTarget || 1);
      const count = Math.max(0, Math.min(target, Number(t.whistleCount) || 0));
      ratio = count / target;
    } else {
      ratio = t.durationMs > 0 ? Math.min(1, Math.max(0, t.remainingMs / t.durationMs)) : 0;
    }
    const dashOffset = t.allDone || t.awaitingNext ? 0 : RING_CIRCUMFERENCE * (1 - ratio);
    const isCompleteState = t.allDone || t.awaitingNext;

    let stageLabelText = "";
    let digitsText = "00:00";
    let subStatusText = "";

    if (t.allDone) {
      stageLabelText = isPressureVessel(timerVesselId)
        ? tOpt("cm.releaseEnded", "Release Ended")
        : tOpt("cm.complete", "Done");
      digitsText = "00:00";
      subStatusText = "";
    } else if (t.awaitingNext) {
      const doneStage = trVesselStage(timerVessel, t.stageIndex);
      stageLabelText = tOpt("cm.stageDoneSuffix", `${doneStage} Done`, { stage: doneStage });
      digitsText = "00:00";
      subStatusText = t.alarmRinging
        ? completionCopy.headline
        : `${tOpt("cm.paused", "Paused")} · ${completionCopy.primaryActionLabel}`;
    } else if (whistleCounterMode) {
      const eff = getEffectiveCookTarget(timerGrain, timerVesselId, getActiveTextureForGrain(timerGrain, timerVesselId));
      const target = Math.max(1, eff.whistleTarget || 1);
      const count = Math.max(0, Math.min(target, Number(t.whistleCount) || 0));
      stageLabelText = trVesselStage(timerVessel, 1) || tOpt("cm.stageCooking", "Cooking");
      digitsText = `${count} / ${target}`;
      subStatusText = tOpt("cm.whistlesSubtitle", "whistles");
    } else {
      if (t.stageIndex === 0) {
        stageLabelText = timerGrain.isBatter
          ? tOpt("batter.stageSoak", "Soak")
          : timerGrain.soakOptional
            ? tOpt("cm.stageOptSoak", "Optional Soak")
            : tOpt("cm.stageSoak", "Soak");
      } else if (t.stageIndex === 1) {
        stageLabelText = timerGrain.isBatter
          ? tOpt("batter.stageGrind", "Grind")
          : trVesselStage(timerVessel, 1) || tOpt("cm.stageCooking", "Cooking");
      } else {
        stageLabelText = timerGrain.isBatter
          ? timerGrain.fermented
            ? tOpt("batter.stageFerment", "Ferment")
            : tOpt("batter.stageRest", "Rest")
          : isPressureVessel(timerVesselId)
            ? tOpt("cm.stageRelease", "Rest / Release")
            : tOpt("cm.stageRest", "Steam & Rest");
      }
      digitsText = formatClock(t.remainingMs);
      if (whistleCue) {
        subStatusText = whistleCue.subStatusText;
      } else if (t.running) {
        subStatusText = tOpt("cm.countingDown", "Counting down");
      } else if (t.remainingMs < t.durationMs) {
        subStatusText = tOpt("cm.paused", "Paused");
      } else {
        subStatusText = tOpt("cm.ready", "Ready");
      }
    }

    if (el.cmProgressRingFill) {
      el.cmProgressRingFill.style.strokeDasharray = String(RING_CIRCUMFERENCE);
      el.cmProgressRingFill.style.strokeDashoffset = String(dashOffset);
      el.cmProgressRingFill.dataset.complete = String(isCompleteState);
      el.cmProgressRingFill.dataset.alarm = String(Boolean(t.alarmRinging));
      const ringWrap =
        typeof el.cmProgressRingFill.closest === "function"
          ? el.cmProgressRingFill.closest(".cm-ring-wrap")
          : null;
      if (ringWrap) {
        const pct = Math.max(0, Math.min(100, (t.allDone || t.awaitingNext ? 1 : ratio) * 100));
        ringWrap.style.setProperty("--cm-progress", `${pct.toFixed(1)}%`);
        ringWrap.dataset.complete = String(isCompleteState);
        ringWrap.dataset.alarm = String(Boolean(t.alarmRinging));
      }
    }
    updateDotProgressRing(ratio, {
      isRunning: Boolean(t.running || (whistleCounterMode && t.whistleStartedAtMs)),
      isCompleteState,
      isAlarm: Boolean(t.alarmRinging)
    });
    if (el.cmAccentDot && el.cmAccentDot.dataset) {
      el.cmAccentDot.dataset.active = String(Boolean(t.running || (whistleCounterMode && t.whistleStartedAtMs)));
      el.cmAccentDot.dataset.alarm = String(Boolean(t.alarmRinging));
    }
    if (el.cmActiveStageLabel) {
      el.cmActiveStageLabel.dataset.complete = String(isCompleteState);
      el.cmActiveStageLabel.textContent = stageLabelText;
    }
    renderDotMatrixDigits(digitsText);
    if (el.cmTimerDigits) {
      el.cmTimerDigits.textContent = digitsText;
    }
    if (el.cmTimerSubStatus) {
      el.cmTimerSubStatus.textContent = subStatusText;
    }
    if (el.cmWhistleElapsed) {
      el.cmWhistleElapsed.hidden = !whistleCounterMode;
      if (whistleCounterMode) {
        updateWhistleElapsedDisplay();
      }
    }
    if (el.mindfulQuoteBanner) {
      el.mindfulQuoteBanner.hidden = !t.allDone;
      if (t.allDone && lastQuoteIndex < 0) {
        renderMindfulQuote();
      }
    }

    syncCookingLaunchers();
  }

  function formatBatterCupValue(cups) {
    const units = {
      cup: tOpt("setup.cupSingular", "cup"),
      cups: tOpt("setup.cupPlural", "cups"),
      tsp: tOpt("batter.unitTsp", "tsp"),
      tbsp: tOpt("info.cupSize.tbspUnit", "tbsp")
    };
    const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
    if (m && typeof m.formatBatterCupAmount === "function") {
      return m.formatBatterCupAmount(cups, units);
    }
    if (!Number.isFinite(cups) || cups <= 0) return "0";
    if (cups < 0.1) {
      const tsp = Math.max(0.5, Math.round(cups * 48 * 2) / 2);
      if (tsp >= 3) {
        const tbsp = Math.round((tsp / 3) * 2) / 2;
        return `${tbsp % 1 === 0 ? tbsp.toFixed(0) : tbsp.toFixed(1)} ${units.tbsp}`;
      }
      return `${tsp % 1 === 0 ? tsp.toFixed(0) : tsp.toFixed(1)} ${units.tsp}`;
    }
    const rounded = Math.round(cups * 10) / 10;
    const label = rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1);
    return `${label} ${rounded <= 1 + 1e-6 ? units.cup : units.cups}`;
  }

  function formatBatterReadyLine(batch, nowMs = Date.now()) {
    if (!batch) return "";
    const totalMinutes = (batch.soakMinutes || 0) + (batch.grindMinutes || 0) + (batch.finalStageMinutes || 0);
    const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
    if (!m || typeof m.computeBatterReadyEstimate !== "function") return "";
    const est = m.computeBatterReadyEstimate(nowMs, totalMinutes);
    const dayLabel =
      est.dayKey === "today"
        ? tOpt("batter.today", "Today")
        : est.dayKey === "tomorrow"
          ? tOpt("batter.tomorrow", "Tomorrow")
          : tOpt("batter.inDays", `In ${est.dayDiff} days`, { days: est.dayDiff });
    return tOpt("batter.readyEstimate", `Start now → Ready ~${dayLabel} ${est.timeText}`, {
      day: dayLabel,
      time: est.timeText
    });
  }

  function handleCopyBatter() {
    const batter = getBatterById(state.batterId);
    if (!batter) return;
    const batch = getBatterBatchForState(batter);
    if (!batch) return;
    const isGramsMode = state.batterInputMode === "g";
    const lines = [
      tOpt("copy.title", `GrainCue — ${trBatterName(batter)}`, { grain: trBatterName(batter) })
    ];
    if (batter.supportsGrinderToggle) {
      lines.push(`${tOpt("batter.grinder", "Grinder")}: ${trBatterGrinderLabel(batch.grinder)}`);
    }
    if (batter.fermented) {
      lines.push(`${tOpt("batter.roomTemp", "Room Temp")}: ${trBatterRoomTempLabel(state.batterRoomTemp)}`);
    }
    lines.push(`${tOpt("batter.scaledIngredients", "Scaled ingredients")}:`);
    for (const ing of batch.ingredients) {
      const ingName = trBatterIngredientName(ing);
      if (isGramsMode) {
        lines.push(`• ${ingName}: ${ing.grams} g (≈ ${formatBatterCupValue(ing.cups)} · ${ing.ml} ml)`);
      } else {
        lines.push(`• ${ingName}: ${formatBatterCupValue(ing.cups)} (${ing.ml} ml · ${ing.grams} g)`);
      }
    }
    const waterCupsText = formatBatterCupValue(batch.waterCups);
    lines.push(
      `${tOpt("batter.grindingWater", "Grinding water")}: ${
        isGramsMode ? `${batch.waterMl} ml · ≈ ${waterCupsText}` : `${waterCupsText} · ${batch.waterMl} ml`
      }`
    );
    const stage2Text = batch.fermented
      ? formatShortMinutes(batch.fermentHours * 60)
      : batch.finalStageMinutes > 0
        ? formatShortMinutes(batch.finalStageMinutes)
        : tOpt("batter.instant", "Instant");
    lines.push(
      `${trBatterStageLabel(batter, 0)} ${formatShortMinutes(batch.soakMinutes)} → ${trBatterStageLabel(batter, 1)} ${formatShortMinutes(batch.grindMinutes)} → ${trBatterStageLabel(batter, 2)} ${stage2Text}`
    );
    const readyLine = formatBatterReadyLine(batch);
    if (readyLine) lines.push(readyLine);
    const personalNote = (state.notes[getActiveNoteKey()] || "").trim();
    if (personalNote) {
      lines.push(tOpt("copy.myTweak", `My cooking tweak: ${personalNote}`, { note: personalNote }));
    }

    triggerHaptic("light");
    copyTextToClipboard(lines.join("\n")).then((ok) => {
      if (el.copyBatterBtn) el.copyBatterBtn.dataset.copied = ok ? "true" : "false";
      if (el.copyBatterLabel) {
        el.copyBatterLabel.textContent = ok
          ? tOpt("setup.copied", "Copied!")
          : tOpt("copy.failed", "Failed");
      }
      announce(
        ok
          ? tOpt("copy.copiedAnnounce", "Recipe summary copied.")
          : tOpt("copy.failedAnnounce", "Could not copy recipe summary.")
      );
      window.setTimeout(() => {
        if (el.copyBatterBtn) delete el.copyBatterBtn.dataset.copied;
        if (el.copyBatterLabel) el.copyBatterLabel.textContent = tOpt("setup.copy", "Copy");
      }, 1800);
    });
  }

  function renderNotesSheetForMode() {
    const isBatter = state.appMode === "batter";
    const dockTitle = isBatter
      ? tOpt("batter.notesTitle", "How to prepare & notes")
      : tOpt("dock.notesTitle", "How to cook & notes");
    if (el.notesDockTitle) el.notesDockTitle.textContent = dockTitle;
    if (el.notesSheetTitle) el.notesSheetTitle.textContent = dockTitle;
    if (el.cookNotesGuide) el.cookNotesGuide.hidden = isBatter;
    if (el.batterNotesGuide) el.batterNotesGuide.hidden = !isBatter;
    if (el.tweakControlsBlock) el.tweakControlsBlock.hidden = isBatter;
    if (el.personalNoteStatus) {
      el.personalNoteStatus.textContent = tOpt("notes.helperText", NOTE_HELPER_TEXT);
    }

    if (el.personalNoteInput) {
      const noteKey = getActiveNoteKey();
      const savedNote = state.notes[noteKey] || "";
      if (el.personalNoteInput.value !== savedNote) {
        el.personalNoteInput.value = savedNote;
      }
      el.personalNoteInput.placeholder = isBatter
        ? tOpt("batter.notePlaceholder", "e.g., extra fenugreek in winter, or chill grinding water")
        : tOpt("notes.placeholder", "e.g., add a pinch of salt, or soak overnight in winter");
    }

    if (!isBatter) return;

    const batter = getBatterById(state.batterId);
    if (!batter) return;
    const batch = getBatterBatchForState(batter);

    if (el.batterNotesSoakText) {
      const soakHint = trBatterStageHint(batter, 0);
      const soakDur = batch ? formatShortMinutes(batch.soakMinutes) : formatShortMinutes(batter.soakMinutes || 0);
      el.batterNotesSoakText.textContent = soakHint ? `${soakDur}. ${soakHint}` : soakDur;
    }

    if (el.batterNotesGrindText) {
      const waterLabel = tOpt("batter.grindingWater", "Grinding water");
      const waterText = batch ? `~${batch.waterMl} ml ${waterLabel.toLowerCase()} (${formatBatterCupValue(batch.waterCups)}). ` : "";
      el.batterNotesGrindText.textContent = `${waterText}${trBatterGrindCue(batter)}`.trim();
    }

    if (el.batterNotesFermentSummary) {
      if (batter.fermented && batch) {
        const tempLabel = trBatterRoomTempLabel(state.batterRoomTemp);
        el.batterNotesFermentSummary.textContent = tOpt(
          "batter.targetFermentSummary",
          `Target ferment: ~${batch.fermentHours} hr at ${tempLabel}.`,
          { hours: batch.fermentHours, temp: tempLabel }
        );
      } else if (batch && batch.finalStageMinutes > 0) {
        el.batterNotesFermentSummary.textContent = tOpt(
          "batter.noFermentRestSummary",
          `No fermentation needed — rest ${formatShortMinutes(batch.finalStageMinutes)} covered before cooking.`,
          { duration: formatShortMinutes(batch.finalStageMinutes) }
        );
      } else {
        el.batterNotesFermentSummary.textContent = tOpt(
          "batter.noFermentInstantSummary",
          "No fermentation needed — grind and cook fresh."
        );
      }
    }

    if (el.batterNotesTipsList) {
      el.batterNotesTipsList.innerHTML = "";
      const rawTips =
        batter.fermented &&
        state.battersData &&
        state.battersData.meta &&
        Array.isArray(state.battersData.meta.fermentationTips)
          ? state.battersData.meta.fermentationTips.map((tip, idx) => trBatterTip(idx, tip))
          : batter.fermented
            ? []
            : [tOpt("batter.noFermentTip", "No fermentation needed; refrigerate any unused batter promptly.")];
      for (const tip of rawTips) {
        const li = document.createElement("li");
        li.textContent = tip;
        el.batterNotesTipsList.appendChild(li);
      }
    }

    if (el.batterNotesSafetyLine && el.batterNotesSafetyText) {
      const safety = trBatterSafetyNote(batter);
      el.batterNotesSafetyText.textContent = safety;
      el.batterNotesSafetyLine.hidden = !safety;
    }
  }

  function setAppMode(nextMode) {
    const mode = nextMode === "batter" ? "batter" : "cook";
    if (state.appMode === mode) return;
    state.appMode = mode;
    builtDialMode = null;
    dialInitialized = false;
    triggerHaptic("light");
    if (!isTimerEngaged()) {
      syncTimerToSelection(false);
    }
    renderAll();
  }

  function renderBatterMode() {
    const isBatter = state.appMode === "batter";
    const hasBatters = Boolean(
      state.battersData && Array.isArray(state.battersData.batters) && state.battersData.batters.length > 0
    );

    if (el.appModeCookBtn) {
      el.appModeCookBtn.setAttribute("aria-pressed", String(!isBatter));
    }
    if (el.appModeBatterBtn) {
      el.appModeBatterBtn.setAttribute("aria-pressed", String(isBatter));
    }

    if (el.batterSelectorCard) el.batterSelectorCard.hidden = !isBatter;
    if (el.batterResultsPanel) el.batterResultsPanel.hidden = !isBatter;
    if (el.selectorCard) el.selectorCard.hidden = isBatter;

    const resultsBlock =
      el.scalerSection && typeof el.scalerSection.querySelector === "function"
        ? el.scalerSection.querySelector(".results-block")
        : null;
    if (resultsBlock) resultsBlock.hidden = isBatter;

    const inputModeToggle =
      typeof document.getElementById === "function"
        ? document.getElementById("inputModeToggle")
        : null;
    if (inputModeToggle) inputModeToggle.hidden = false;

    const cupStandardBlock =
      el.cupStandardSwitcher && typeof el.cupStandardSwitcher.closest === "function"
        ? el.cupStandardSwitcher.closest(".cup-standard-block")
        : typeof document.querySelector === "function"
          ? document.querySelector(".cup-standard-block")
          : null;
    if (cupStandardBlock) {
      cupStandardBlock.hidden = isBatter && state.batterInputMode === "g";
    }

    if (el.setupQuoteBanner) {
      el.setupQuoteBanner.hidden = isBatter;
    }

    renderNotesSheetForMode();
    if (isBatter) {
      syncCookingLaunchers();
    }

    if (!isBatter || !hasBatters) return;

    const batter = getBatterById(state.batterId);
    if (!batter) return;
    if (state.batterId !== batter.id) {
      state.batterId = batter.id;
    }

    if (el.selectedBatterName) el.selectedBatterName.textContent = trBatterName(batter);
    if (el.selectedBatterSubtitle) el.selectedBatterSubtitle.textContent = trBatterSubtitle(batter);

    if (el.batterGrinderWrap) {
      el.batterGrinderWrap.hidden = !batter.supportsGrinderToggle;
    }
    if (el.batterGrinderToggle && batter.supportsGrinderToggle) {
      const btns = el.batterGrinderToggle.querySelectorAll("[data-grinder]");
      for (const btn of btns) {
        btn.setAttribute("aria-pressed", String(btn.dataset.grinder === state.batterGrinder));
      }
    }

    if (el.batterTempWrap) {
      el.batterTempWrap.hidden = !batter.fermented;
    }
    if (el.batterTempToggle && batter.fermented) {
      const btns = el.batterTempToggle.querySelectorAll("[data-room-temp]");
      for (const btn of btns) {
        btn.setAttribute("aria-pressed", String(btn.dataset.roomTemp === state.batterRoomTemp));
      }
    }

    const batch = getBatterBatchForState(batter);
    if (!batch) return;
    const isGramsMode = state.batterInputMode === "g";

    const nextCheckKey = `${batter.id}:${state.batterGrinder}:${state.batterInputMode}:${state.cups}:${state.batterGrams}:${state.cupStandardId}`;
    if (state.batterCheckedKey !== nextCheckKey) {
      state.batterCheckedKey = nextCheckKey;
      state.batterCheckedIngredients = {};
    }

    if (el.batterPickerCount && state.battersData && Array.isArray(state.battersData.batters)) {
      const bCount = state.battersData.batters.length;
      el.batterPickerCount.textContent =
        bCount === 1
          ? tOpt("batter.pickerCountOne", "1 batter")
          : tOpt("batter.pickerCount", `${bCount} batters`, { count: bCount });
    }

    if (el.batterIngredientsList) {
      el.batterIngredientsList.innerHTML = "";
      for (const ing of batch.ingredients) {
        const isChecked = Boolean(state.batterCheckedIngredients[ing.id]);
        const li = document.createElement("li");
        li.className = "batter-ingredient-row";
        li.dataset.ingId = ing.id;
        li.setAttribute("role", "checkbox");
        li.setAttribute("aria-checked", String(isChecked));
        li.tabIndex = 0;

        const left = document.createElement("div");
        left.className = "batter-ingredient-left";

        const check = document.createElement("span");
        check.className = "batter-ingredient-check";
        check.setAttribute("aria-hidden", "true");
        check.appendChild(createCheckSvg(11));

        const main = document.createElement("div");
        main.className = "batter-ingredient-main";
        const nameEl = document.createElement("span");
        nameEl.className = "batter-ingredient-name";
        nameEl.textContent = trBatterIngredientName(ing);
        main.appendChild(nameEl);
        const noteText = trBatterIngredientNote(batter, ing, batch.grinder);
        if (noteText) {
          const noteEl = document.createElement("span");
          noteEl.className = "batter-ingredient-note";
          noteEl.textContent = noteText;
          main.appendChild(noteEl);
        }
        left.appendChild(check);
        left.appendChild(main);

        const amounts = document.createElement("div");
        amounts.className = "batter-ingredient-amounts";
        const primaryEl = document.createElement("span");
        primaryEl.className = "batter-ingredient-primary";
        const secondaryEl = document.createElement("span");
        secondaryEl.className = "batter-ingredient-secondary";
        if (isGramsMode) {
          primaryEl.textContent = `${ing.grams} g`;
          secondaryEl.textContent = `≈ ${formatBatterCupValue(ing.cups)} · ${ing.ml} ml`;
        } else {
          primaryEl.textContent = formatBatterCupValue(ing.cups);
          secondaryEl.textContent = `${ing.ml} ml · ${ing.grams} g`;
        }
        amounts.appendChild(primaryEl);
        amounts.appendChild(secondaryEl);

        const toggleCheck = () => {
          const next = !state.batterCheckedIngredients[ing.id];
          if (next) state.batterCheckedIngredients[ing.id] = true;
          else delete state.batterCheckedIngredients[ing.id];
          li.setAttribute("aria-checked", String(next));
          triggerHaptic("light");
        };
        li.addEventListener("click", toggleCheck);
        li.addEventListener("keydown", (e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            toggleCheck();
          }
        });

        li.appendChild(left);
        li.appendChild(amounts);
        el.batterIngredientsList.appendChild(li);
      }
    }

    if (el.batterWaterValue) {
      const waterCupsText = formatBatterCupValue(batch.waterCups);
      el.batterWaterValue.textContent = isGramsMode
        ? `${batch.waterMl} ml · ≈ ${waterCupsText}`
        : `${waterCupsText} · ${batch.waterMl} ml`;
    }

    if (el.batterStage0Label) el.batterStage0Label.textContent = trBatterStageLabel(batter, 0);
    if (el.batterStage0Value) el.batterStage0Value.textContent = formatShortMinutes(batch.soakMinutes);
    if (el.batterStage1Label) el.batterStage1Label.textContent = trBatterStageLabel(batter, 1);
    if (el.batterStage1Value) el.batterStage1Value.textContent = formatShortMinutes(batch.grindMinutes);
    if (el.batterStage2Label) el.batterStage2Label.textContent = trBatterStageLabel(batter, 2);
    if (el.batterStage2Value) {
      el.batterStage2Value.textContent = batch.fermented
        ? formatShortMinutes(batch.fermentHours * 60)
        : batch.finalStageMinutes > 0
          ? formatShortMinutes(batch.finalStageMinutes)
          : tOpt("batter.instant", "Instant");
    }

    if (el.batterReadyEstimate) {
      el.batterReadyEstimate.textContent = formatBatterReadyLine(batch);
    }
  }

  function renderAll() {
    renderFilterChips();
    renderGrainList();
    renderCupControls();
    renderScaler();
    renderBatterMode();
    renderTimer();
  }

  function handleCopyRatio() {
    const grain = getGrainById(state.grainId);
    if (!grain) return;
    const vesselMeta = getVesselMeta(state.vessel);
    const vesselData = grain.vessels[state.vessel];
    const cupStandard = getCupStandard(state.cupStandardId);
    const eff = getEffectiveCookTarget(grain, state.vessel);
    const batch = getScaledBatchForState(grain, vesselData, cupStandard);

    const grainName = trGrainName(grain);
    const vesselFull = trVesselFullLabel(vesselMeta);
    const cupFull = trCupFullLabel(cupStandard);
    const waterCups = batch.waterCups;
    const waterDisplay = formatWaterMeasurement(waterCups, cupStandard.ml);
    const grainGrams = batch.grainGrams;
    const localizedWhistles = vesselData.whistles
      ? trGrainWhistles(grain, state.vessel, vesselData.whistles)
      : "";
    const cookStageText =
      eff.isWhistle && (eff.cookDelta !== 0 || eff.texture !== "standard")
        ? `${trVesselStage(vesselMeta, 1)} ${eff.whistleTarget} ${formatWhistleUnit(eff.whistleTarget)}`
        : localizedWhistles
          ? `${trVesselStage(vesselMeta, 1)} ${formatCookEstimate(eff.cookMinutes)}${tOpt("copy.whistleEst", ` (estimate: ${localizedWhistles})`, { whistles: localizedWhistles })}`
          : `${trVesselStage(vesselMeta, 1)} ${formatCookEstimate(eff.cookMinutes)}`;

    const soakStageText = grain.soakOptional
      ? `${trVesselStage(vesselMeta, 0)} ${formatShortMinutes(grain.soakMinutes)} (${tOpt("setup.optional", "optional")})`
      : `${trVesselStage(vesselMeta, 0)} ${formatShortMinutes(grain.soakMinutes)}`;
    const releaseStageText = `${trVesselStage(vesselMeta, 2)} ${formatShortMinutes(vesselData.naturalReleaseMinutes)}`;

    const dryGrainDisplay = formatDryGrainCups(batch.dryCups);
    const dryUnit =
      dryGrainDisplay.unit === "cup"
        ? tOpt("setup.cupSingular", "cup")
        : tOpt("setup.cupPlural", "cups");
    const dryQtyText = `${dryGrainDisplay.value} ${dryUnit}`;
    const cupSizeLabel = tOpt("setup.cupNote", formatCupStandardLabel(cupStandard), {
      ml: cupStandard.ml
    });
    const waterMlText = batch.waterMl.toLocaleString("en-US");
    const waterUnit =
      waterDisplay.heroUnit === "cup"
        ? tOpt("setup.cupSingular", "cup")
        : waterDisplay.heroUnit === "cups"
          ? tOpt("setup.cupPlural", "cups")
          : waterDisplay.heroUnit;
    const useMlCopy = state.inputMode !== "cups" || eff.waterPct !== 0 || !waterDisplay.isCleanFraction;
    const approxBreakdown =
      typeof window !== "undefined" &&
      window.GrainRatioMeasurements &&
      typeof window.GrainRatioMeasurements.formatPracticalBreakdown === "function"
        ? window.GrainRatioMeasurements.formatPracticalBreakdown(batch.waterMl, cupStandard.ml)
        : waterDisplay.secondaryText;
    const waterCopyText = useMlCopy
      ? approxBreakdown
        ? `${waterMlText} ml (${approxBreakdown})`
        : `${waterMlText} ml`
      : currentLocale === "en"
        ? waterDisplay.copyText
        : `${waterDisplay.heroValue} ${waterUnit} (${waterMlText} ml)`;
    const grainSafety = trGrainSafetyNote(grain);
    const vesselSafety = trVesselSafetyNote(vesselMeta);
    const soakNote = trGrainSoakNote(grain);

    let lines;
    if (isUnvalidatedRajmaPreset(grain, state.vessel)) {
      lines = [
        tOpt("copy.title", `GrainCue — ${grainName}`, { grain: grainName }),
        tOpt("copy.methodUnvalidated", `Method: ${vesselFull} (NOT validated for dried kidney beans)`, { vessel: vesselFull }),
        tOpt("copy.rajmaDoNotUse", "Do not use this preset timer for dried Rajma."),
        tOpt("copy.openPotGuidance", `Open Pot guidance: ${grainSafety}`, { note: grainSafety }).trim()
      ];
    } else {
      lines = [
        tOpt("copy.title", `GrainCue — ${grainName}`, { grain: grainName }),
        tOpt("copy.method", `Method: ${vesselFull}`, { vessel: vesselFull }),
        tOpt("copy.cupSize", `Cup size: ${cupFull}`, { cup: cupFull }),
        tOpt("copy.dryGrain", `Dry grain: ${dryQtyText} (≈ ${grainGrams.toLocaleString("en-US")} g · ${cupSizeLabel})`, {
          qty: dryQtyText,
          grams: grainGrams.toLocaleString("en-US"),
          cup: cupSizeLabel
        }),
        tOpt("copy.water", `Water: ${waterCopyText} · Ratio 1 : ${formatNumber(eff.effectiveWaterRatio)}`, {
          water: waterCopyText,
          ratio: formatNumber(eff.effectiveWaterRatio)
        }),
        tOpt("copy.stages", `Stages: ${soakStageText} → ${cookStageText} → ${releaseStageText}`, {
          soak: soakStageText,
          cook: cookStageText,
          release: releaseStageText
        })
      ];

      if (eff.texture !== "standard") {
        lines.push(
          tOpt("texture.copyLine", `Texture: ${trTextureLabel(eff.texture)}`, {
            texture: trTextureLabel(eff.texture)
          })
        );
      }

      const tweaksSummary = buildTweaksCopySummary(grain, state.vessel);
      if (tweaksSummary) {
        lines.push(tOpt("copy.tweaks", `Tweaks: ${tweaksSummary}`, { summary: tweaksSummary }));
      }
      if (soakNote) {
        lines.push(tOpt("copy.soakTip", `Soak tip: ${soakNote}`, { note: soakNote }));
      }
      if (grainSafety) {
        lines.push(tOpt("copy.safety", `Safety: ${grainSafety}`, { note: grainSafety }));
      }
      if (isPressureVessel(state.vessel) && vesselSafety) {
        lines.push(tOpt("copy.reminder", `Reminder: ${vesselSafety}`, { note: vesselSafety }));
      } else if (state.vessel === "rice_cooker" && vesselSafety) {
        lines.push(tOpt("copy.note", `Note: ${vesselSafety}`, { note: vesselSafety }));
      }
    }

    const personalNote = (state.notes[grain.id] || "").trim();
    if (personalNote) {
      lines.push(tOpt("copy.myTweak", `My cooking tweak: ${personalNote}`, { note: personalNote }));
    }

    triggerHaptic("light");
    copyTextToClipboard(lines.join("\n")).then((ok) => {
      window.clearTimeout(copyFeedbackTimeoutId);
      el.copyRatioBtn.dataset.copied = ok ? "true" : "false";
      el.copyRatioLabel.textContent = ok
        ? tOpt("setup.copied", "Copied!")
        : tOpt("copy.failed", "Failed");
      announce(
        ok
          ? tOpt("copy.copiedAnnounce", "Recipe summary copied.")
          : tOpt("copy.failedAnnounce", "Could not copy recipe summary.")
      );
      copyFeedbackTimeoutId = window.setTimeout(() => {
        delete el.copyRatioBtn.dataset.copied;
        el.copyRatioLabel.textContent = tOpt("setup.copy", "Copy");
      }, 1800);
    });
  }

  /* -------------------- Events -------------------- */

  function bindEvents() {
    if (el.appModeCookBtn) {
      el.appModeCookBtn.addEventListener("click", () => setAppMode("cook"));
    }
    if (el.appModeBatterBtn) {
      el.appModeBatterBtn.addEventListener("click", () => setAppMode("batter"));
    }
    if (el.openBatterPickerBtn) {
      el.openBatterPickerBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        openBatterPicker(el.openBatterPickerBtn);
      });
    }
    if (el.batterHeaderRow) {
      el.batterHeaderRow.addEventListener("click", () => openBatterPicker(el.openBatterPickerBtn));
    }
    if (el.closeBatterPickerBtn) {
      el.closeBatterPickerBtn.addEventListener("click", () => closeBatterPicker());
    }
    if (el.batterPickerBackdrop) {
      el.batterPickerBackdrop.addEventListener("click", () => closeBatterPicker());
    }
    if (el.batterPickerList) {
      el.batterPickerList.addEventListener("click", (event) => {
        const btn = event.target.closest("[data-batter-picker-id]");
        if (!btn) return;
        state.batterId = btn.dataset.batterPickerId;
        triggerHaptic("light");
        if (!isTimerEngaged()) {
          syncTimerToSelection(false);
        }
        closeBatterPicker();
        renderBatterMode();
        renderTimer();
      });
    }
    if (el.batterGrinderToggle) {
      el.batterGrinderToggle.addEventListener("click", (event) => {
        const btn = event.target.closest("[data-grinder]");
        if (!btn) return;
        state.batterGrinder = btn.dataset.grinder;
        triggerHaptic("light");
        if (!isTimerEngaged()) {
          syncTimerToSelection(false);
        }
        renderBatterMode();
        renderTimer();
      });
    }
    if (el.batterTempToggle) {
      el.batterTempToggle.addEventListener("click", (event) => {
        const btn = event.target.closest("[data-room-temp]");
        if (!btn) return;
        state.batterRoomTemp = btn.dataset.roomTemp;
        triggerHaptic("light");
        if (!isTimerEngaged()) {
          syncTimerToSelection(false);
        }
        renderBatterMode();
        renderTimer();
      });
    }
    if (el.cookTextureToggle) {
      const handleTextureSelect = (tex) => {
        if (!isValidTexture(tex) || tex === state.texture) return;
        state.texture = tex;
        triggerHaptic("light");
        if (!isTimerEngaged()) {
          syncTimerToSelection(false);
        }
        saveState();
        renderAll();
        scheduleScalerAnnouncement();
      };
      el.cookTextureToggle.addEventListener("click", (event) => {
        const btn =
          event.target && typeof event.target.closest === "function"
            ? event.target.closest("[data-texture]")
            : event.target;
        if (!btn || !btn.dataset || !btn.dataset.texture) return;
        handleTextureSelect(btn.dataset.texture);
      });
      if (typeof el.cookTextureToggle.querySelectorAll === "function") {
        el.cookTextureToggle.querySelectorAll("[data-texture]").forEach((btn) => {
          btn.addEventListener("click", (event) => {
            if (event && typeof event.stopPropagation === "function") event.stopPropagation();
            handleTextureSelect(btn.dataset.texture);
          });
        });
      }
    }
    if (el.openAddCustomGrainBtn) {
      el.openAddCustomGrainBtn.addEventListener("click", () => {
        openCustomGrainModal({ type: "create" }, el.openAddCustomGrainBtn);
      });
    }
    const updateKeyboardHeightVar = () => {
      if (!document.documentElement || !document.documentElement.style) return;
      const vv = typeof window !== "undefined" ? window.visualViewport : null;
      if (!vv) {
        document.documentElement.style.setProperty("--keyboard-height", "0px");
        return;
      }
      const kbHeight = Math.max(0, Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0)));
      document.documentElement.style.setProperty("--keyboard-height", `${kbHeight}px`);
    };
    if (typeof window !== "undefined" && window.visualViewport && typeof window.visualViewport.addEventListener === "function") {
      window.visualViewport.addEventListener("resize", updateKeyboardHeightVar);
      window.visualViewport.addEventListener("scroll", updateKeyboardHeightVar);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      let focusScrollTimerId = null;
      document.addEventListener("focusin", (event) => {
        const target = event && event.target;
        if (!target || typeof target.tagName !== "string") return;
        const tag = target.tagName.toUpperCase();
        if (tag !== "INPUT" && tag !== "TEXTAREA") return;
        const inModal =
          typeof target.closest === "function" &&
          Boolean(target.closest(".picker-modal, #notesSheetModal, #customGrainModal, #setupsModal"));
        if (!inModal) return;
        if (focusScrollTimerId) window.clearTimeout(focusScrollTimerId);
        focusScrollTimerId = window.setTimeout(() => {
          updateKeyboardHeightVar();
          if (typeof target.scrollIntoView === "function") {
            target.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }, 250);
      });
    }
    if (el.closeCustomGrainBtn) {
      el.closeCustomGrainBtn.addEventListener("click", () => closeCustomGrainModal());
    }
    if (el.cancelCustomGrainBtn) {
      el.cancelCustomGrainBtn.addEventListener("click", () => closeCustomGrainModal());
    }
    if (el.customGrainBackdrop) {
      el.customGrainBackdrop.addEventListener("click", () => closeCustomGrainModal());
    }
    if (el.customGrainForm) {
      el.customGrainForm.addEventListener("submit", (event) => {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        saveCustomGrainFromModal();
      });
    }
    if (el.customGrainCategorySelect) {
      el.customGrainCategorySelect.addEventListener("change", () => {
        if (!customGrainEditorMode || customGrainEditorMode.type !== "create") return;
        const m = typeof window !== "undefined" ? window.GrainRatioMeasurements : null;
        const def =
          m &&
          m.CUSTOM_GRAIN_CATEGORY_DEFAULTS &&
          m.CUSTOM_GRAIN_CATEGORY_DEFAULTS[el.customGrainCategorySelect.value];
        const vDef = def && def.vessels && def.vessels[state.vessel];
        if (vDef && el.customWaterRatioInput) {
          el.customWaterRatioInput.value = String(vDef.waterRatio);
        }
        if (def && el.customGrainSoakInput && el.customGrainSoakUnitSelect) {
          if (def.soakMinutes >= 60 && def.soakMinutes % 60 === 0) {
            el.customGrainSoakUnitSelect.value = "hr";
            el.customGrainSoakInput.value = String(def.soakMinutes / 60);
          } else {
            el.customGrainSoakUnitSelect.value = "min";
            el.customGrainSoakInput.value = String(def.soakMinutes);
          }
        }
        if (vDef && el.customGrainTimingInput) {
          const isPC = state.vessel === "pressure_cooker";
          const parsedW =
            isPC && m && typeof m.parseWhistleTarget === "function"
              ? m.parseWhistleTarget(vDef.whistles)
              : null;
          el.customGrainTimingInput.value = String(isPC ? (parsedW || 2) : vDef.cookMinutes);
        }
        if (vDef && el.customGrainReleaseInput) {
          el.customGrainReleaseInput.value = String(vDef.naturalReleaseMinutes);
        }
      });
    }
    if (el.deleteCustomGrainBtn) {
      el.deleteCustomGrainBtn.addEventListener("click", () => promptDeleteCustomGrain());
    }
    if (el.customGrainDeleteCancelBtn) {
      el.customGrainDeleteCancelBtn.addEventListener("click", () => hideCustomGrainDeleteConfirm());
    }
    if (el.customGrainDeleteConfirmBtn) {
      el.customGrainDeleteConfirmBtn.addEventListener("click", () => confirmDeleteCustomGrain());
    }
    el.themeToggle.addEventListener("click", () => {
      triggerHaptic("light");
      toggleTheme();
    });
    if (el.langToggleBtn) {
      el.langToggleBtn.addEventListener("click", () => openLangModal(el.langToggleBtn));
    }
    if (el.closeLangModalBtn) {
      el.closeLangModalBtn.addEventListener("click", () => closeLangModal());
    }
    if (el.langModalBackdrop) {
      el.langModalBackdrop.addEventListener("click", () => closeLangModal());
    }

    if (el.openSetupsBtn) {
      el.openSetupsBtn.addEventListener("click", () => openSetupsModal(el.openSetupsBtn));
    }
    if (el.closeSetupsModalBtn) {
      el.closeSetupsModalBtn.addEventListener("click", () => closeSetupsModal());
    }
    if (el.setupsModalBackdrop) {
      el.setupsModalBackdrop.addEventListener("click", () => closeSetupsModal());
    }
    if (el.setupsViewTimerBtn) {
      el.setupsViewTimerBtn.addEventListener("click", () => {
        closeSetupsModal({ restoreFocus: false });
        openCookingMode(el.openCookingModeBtn || el.timerMiniOpenBtn);
      });
    }
    if (el.setupsFinishSessionBtn) {
      el.setupsFinishSessionBtn.addEventListener("click", () => {
        if (getTimerSessionState() !== "completed_dismissed") {
          renderSetupsModal();
          return;
        }
        lastSetupsInlineTrigger = el.setupsFinishSessionBtn;
        setupsTimerError = "";
        setupsUiMode = { type: "finish-session" };
        renderSetupsModal();
        if (el.setupsFinishCancelBtn && typeof el.setupsFinishCancelBtn.focus === "function") {
          el.setupsFinishCancelBtn.focus();
        }
      });
    }
    if (el.setupsFinishCancelBtn) {
      el.setupsFinishCancelBtn.addEventListener("click", () => {
        closeSetupsInlineMode({ restoreFocus: true });
      });
    }
    if (el.setupsFinishConfirmBtn) {
      el.setupsFinishConfirmBtn.addEventListener("click", async () => {
        el.setupsFinishConfirmBtn.disabled = true;
        try {
          await finishCompletedSession();
        } finally {
          el.setupsFinishConfirmBtn.disabled = false;
        }
      });
    }
    if (el.setupsShowSaveBtn) {
      el.setupsShowSaveBtn.addEventListener("click", () => {
        if (!setupsLoaded || setupsReadOnly) return;
        lastSetupsInlineTrigger = el.setupsShowSaveBtn;
        setupsSaveError = "";
        setupsUiMode = { type: "save" };
        if (el.setupNameInput) el.setupNameInput.value = "";
        renderSetupsModal();
        if (el.setupNameInput) {
          if (typeof el.setupNameInput.scrollIntoView === "function") {
            el.setupNameInput.scrollIntoView({ block: "nearest" });
          }
          if (typeof el.setupNameInput.focus === "function") {
            el.setupNameInput.focus();
          }
        }
      });
    }
    if (el.setupSaveCancelBtn) {
      el.setupSaveCancelBtn.addEventListener("click", () => {
        closeSetupsInlineMode({ restoreFocus: true });
      });
    }
    if (el.setupNameInput) {
      el.setupNameInput.addEventListener("input", () => {
        setupsSaveError = "";
        if (!el.setupSaveFeedback) return;
        if (hasDuplicateSetupName(el.setupNameInput.value)) {
          el.setupSaveFeedback.hidden = false;
          el.setupSaveFeedback.dataset.severity = "info";
          el.setupSaveFeedback.textContent = "Another setup already uses this name.";
        } else {
          el.setupSaveFeedback.hidden = true;
          el.setupSaveFeedback.textContent = "";
        }
      });
    }
    if (el.setupsSaveForm) {
      el.setupsSaveForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (el.setupSaveSubmitBtn) el.setupSaveSubmitBtn.disabled = true;
        const rawName = el.setupNameInput ? el.setupNameInput.value : "";
        const result = await saveCurrentSetup(rawName);
        if (el.setupSaveSubmitBtn) el.setupSaveSubmitBtn.disabled = false;
        if (!result.ok) {
          setupsSaveError = result.error;
          renderSetupsModal();
          announce(result.error);
          if (el.setupNameInput && typeof el.setupNameInput.focus === "function") {
            el.setupNameInput.focus();
          }
          return;
        }
        setupsUiMode = null;
        setupsSaveError = "";
        lastSetupsInlineTrigger = null;
        if (el.setupNameInput) el.setupNameInput.value = "";
        renderSetupsModal();
        announce(tOpt("setups.savedAnnounce", `Saved setup ${result.setup.name}.`, { name: result.setup.name }));
        restoreTriggerFocus(
          el.setupsShowSaveBtn && !el.setupsShowSaveBtn.disabled
            ? el.setupsShowSaveBtn
            : el.closeSetupsModalBtn,
          el.closeSetupsModalBtn
        );
      });
    }

    el.openGrainPickerBtn.addEventListener("click", () => openGrainPicker(el.openGrainPickerBtn));
    el.closeGrainPickerBtn.addEventListener("click", () => closeGrainPicker());
    el.grainPickerBackdrop.addEventListener("click", () => closeGrainPicker());

    if (window.matchMedia) {
      const darkMedia = window.matchMedia("(prefers-color-scheme: dark)");
      if (darkMedia && typeof darkMedia.addEventListener === "function") {
        darkMedia.addEventListener("change", () => {
          if (state.theme === "auto") updateThemeToggleLabel();
        });
      }
    }

    if (el.closeInfoModalBtn) {
      el.closeInfoModalBtn.addEventListener("click", () => closeInfoModal());
    }
    if (el.infoModalBackdrop) {
      el.infoModalBackdrop.addEventListener("click", () => closeInfoModal());
    }
    document.querySelectorAll(".info-btn[data-info-topic]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openInfoModal(btn.dataset.infoTopic, btn);
      });
    });

    if (el.openNotesSheetBtn) {
      el.openNotesSheetBtn.addEventListener("click", () => openNotesSheet(el.openNotesSheetBtn));
    }
    if (el.miniBarNotesBtn) {
      el.miniBarNotesBtn.addEventListener("click", (event) => {
        if (event && typeof event.stopPropagation === "function") event.stopPropagation();
        openNotesSheet(el.miniBarNotesBtn);
      });
    }
    if (el.closeNotesSheetBtn) {
      el.closeNotesSheetBtn.addEventListener("click", () => closeNotesSheet());
    }
    if (el.notesSheetBackdrop) {
      el.notesSheetBackdrop.addEventListener("click", () => closeNotesSheet());
    }

    el.grainSearchInput.addEventListener("input", () => {
      state.searchQuery = el.grainSearchInput.value;
      renderGrainList();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        trapDialogFocus(e);
        return;
      }
      if (e.key !== "Escape") return;
      dialogStack = dialogStack.filter((id) => isModalOpen(id));
      const topId = dialogStack.length > 0 ? dialogStack[dialogStack.length - 1] : null;
      if (pendingConfirmAction && topId === "cookingModeOverlay") {
        clearSkipConfirmation({ restoreFocus: true });
      } else if (topId === "setupsModal") {
        if (setupsUiMode) {
          closeSetupsInlineMode({ restoreFocus: true });
        } else {
          closeSetupsModal();
        }
      } else if (topId === "customGrainModal") {
        if (customGrainDeleteArmed) {
          hideCustomGrainDeleteConfirm();
        } else {
          closeCustomGrainModal();
        }
      } else if (topId === "infoModal") {
        closeInfoModal();
      } else if (topId === "whistlePrivacyModal") {
        closeWhistlePrivacyModal();
      } else if (topId === "notesSheetModal") {
        closeNotesSheet();
      } else if (topId === "grainPickerModal") {
        closeGrainPicker();
      } else if (pendingConfirmAction) {
        clearSkipConfirmation({ restoreFocus: true });
      } else if (topId === "cookingModeOverlay") {
        closeCookingMode();
      }
    });

    if (typeof window.addEventListener === "function") {
      window.addEventListener("popstate", handleDialogPopstate);
    }

    el.favoritesFilterBtn.addEventListener("click", () => {
      triggerHaptic("light");
      state.favoritesOnly = !state.favoritesOnly;
      saveState();
      renderGrainList();
    });

    el.selectedFavBtn.addEventListener("click", () => {
      toggleFavorite(state.grainId, el.selectedFavBtn);
    });

    el.resetFiltersBtn.addEventListener("click", () => {
      triggerHaptic("light");
      state.region = "all";
      state.category = "all";
      state.favoritesOnly = false;
      state.searchQuery = "";
      el.grainSearchInput.value = "";
      saveState();
      renderFilterChips();
      renderGrainList();
      if (el.grainSearchInput && typeof el.grainSearchInput.focus === "function") {
        el.grainSearchInput.focus();
      }
    });

    if (el.inputModeToggle) {
      el.inputModeToggle.addEventListener("click", (e) => {
        const btn =
          e.target && typeof e.target.closest === "function"
            ? e.target.closest("[data-input-mode]")
            : null;
        if (!btn) return;
        setInputMode(btn.dataset.inputMode);
      });
    }

    if (el.tweakedPillBtn) {
      el.tweakedPillBtn.addEventListener("click", () => {
        openNotesSheet(el.tweakedPillBtn);
        if (el.tweakControlsBlock && typeof el.tweakControlsBlock.scrollIntoView === "function") {
          el.tweakControlsBlock.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }

    autoListenSensitivity = loadWhistleSensitivity();
    if (el.cmModeWhistlesBtn) {
      el.cmModeWhistlesBtn.addEventListener("click", () => setCookMode("whistle"));
    }
    if (el.cmModeTimerBtn) {
      el.cmModeTimerBtn.addEventListener("click", () => setCookMode("timer"));
    }
    if (el.cmWhistleMinusBtn) {
      el.cmWhistleMinusBtn.addEventListener("click", handleWhistleDecrement);
    }
    if (el.cmAutoListenBtn) {
      el.cmAutoListenBtn.addEventListener("click", handleAutoListenToggle);
    }
    if (el.cmAutoListenSensGroup) {
      el.cmAutoListenSensGroup.addEventListener("click", (e) => {
        const btn =
          e.target && typeof e.target.closest === "function"
            ? e.target.closest("[data-sensitivity]")
            : null;
        if (!btn || !btn.dataset) return;
        setAutoListenSensitivity(btn.dataset.sensitivity);
      });
    }
    if (el.whistlePrivacyBackdrop) {
      el.whistlePrivacyBackdrop.addEventListener("click", () => closeWhistlePrivacyModal());
    }
    if (el.closeWhistlePrivacyBtn) {
      el.closeWhistlePrivacyBtn.addEventListener("click", () => closeWhistlePrivacyModal());
    }
    if (el.whistlePrivacyCancelBtn) {
      el.whistlePrivacyCancelBtn.addEventListener("click", () => closeWhistlePrivacyModal());
    }
    if (el.whistlePrivacyAllowBtn) {
      el.whistlePrivacyAllowBtn.addEventListener("click", () => {
        markWhistleExplainerSeen();
        closeWhistlePrivacyModal({ restoreFocus: false });
        startAutoListen();
      });
    }

    if (el.tweakWaterMinusBtn) {
      el.tweakWaterMinusBtn.addEventListener("click", () => {
        const cur = getTweakForSelection();
        setTweakForSelection({ waterPct: cur.waterPct - WATER_PCT_STEP });
      });
    }
    if (el.tweakWaterPlusBtn) {
      el.tweakWaterPlusBtn.addEventListener("click", () => {
        const cur = getTweakForSelection();
        setTweakForSelection({ waterPct: cur.waterPct + WATER_PCT_STEP });
      });
    }
    if (el.tweakCookMinusBtn) {
      el.tweakCookMinusBtn.addEventListener("click", () => {
        const cur = getTweakForSelection();
        setTweakForSelection({ cookDelta: cur.cookDelta - 1 });
      });
    }
    if (el.tweakCookPlusBtn) {
      el.tweakCookPlusBtn.addEventListener("click", () => {
        const cur = getTweakForSelection();
        setTweakForSelection({ cookDelta: cur.cookDelta + 1 });
      });
    }
    if (el.tweakResetBtn) {
      el.tweakResetBtn.addEventListener("click", () => {
        setTweakForSelection({ waterPct: 0, cookDelta: 0 });
      });
    }

    el.cupMinusBtn.addEventListener("click", () => {
      const cfg = getActiveModeConfig();
      const next = Math.max(cfg.min, Math.round((cfg.value - cfg.step) / cfg.step) * cfg.step);
      if (next < cfg.value - 1e-6) {
        const hitMin = next <= cfg.min + 1e-6;
        commitCupValue(next, {
          persist: true,
          haptic: true,
          scroll: true,
          smooth: true,
          limitNote:
            hitMin && cfg.mode === "cups"
              ? "Minimum ½ cup reached."
              : ""
        });
        if (
          hitMin &&
          document.activeElement === el.cupMinusBtn &&
          el.cupPlusBtn &&
          typeof el.cupPlusBtn.focus === "function"
        ) {
          el.cupPlusBtn.focus();
        }
      }
    });

    el.cupPlusBtn.addEventListener("click", () => {
      const cfg = getActiveModeConfig();
      const next = Math.min(cfg.max, Math.round((cfg.value + cfg.step) / cfg.step) * cfg.step);
      if (next > cfg.value + 1e-6) {
        const hitMax = next >= cfg.max - 1e-6;
        commitCupValue(next, {
          persist: true,
          haptic: true,
          scroll: true,
          smooth: true,
          limitNote:
            hitMax && cfg.mode === "cups"
              ? "Maximum 8 cups reached."
              : ""
        });
        if (
          hitMax &&
          document.activeElement === el.cupPlusBtn &&
          el.cupMinusBtn &&
          typeof el.cupMinusBtn.focus === "function"
        ) {
          el.cupMinusBtn.focus();
        }
      }
    });

    el.copyRatioBtn.addEventListener("click", handleCopyRatio);
    if (el.copyBatterBtn) {
      el.copyBatterBtn.addEventListener("click", handleCopyBatter);
    }

    el.personalNoteInput.addEventListener("input", () => {
      const noteKey = getActiveNoteKey();
      if (!noteKey) return;
      if (state.appMode !== "batter" && !getGrainById(state.grainId)) return;
      const value = el.personalNoteInput.value.slice(0, 300);
      const hasContent = value.trim().length > 0;
      if (hasContent) {
        state.notes[noteKey] = value;
      } else {
        delete state.notes[noteKey];
      }
      saveState();
      persistNotesToDurableStorage(state.notes);
      window.clearTimeout(noteStatusTimeoutId);
      el.personalNoteStatus.textContent = hasContent
        ? tOpt("notes.savedShort", "Saved")
        : tOpt("notes.clearedShort", "Cleared");
      noteStatusTimeoutId = window.setTimeout(() => {
        el.personalNoteStatus.textContent = tOpt("notes.helperText", NOTE_HELPER_TEXT);
      }, 1200);
      window.clearTimeout(noteAnnounceTimeoutId);
      noteAnnounceTimeoutId = window.setTimeout(() => {
        announce(hasContent ? tOpt("notes.savedAnnounce", "Cooking note saved.") : tOpt("notes.clearedAnnounce", "Cooking note cleared."));
      }, 600);
    });

    const handleWakeLockToggle = () => {
      if (!isWakeLockSupported()) return;
      triggerHaptic("light");
      state.keepAwake = !state.keepAwake;
      saveState();
      syncWakeLock();
    };
    if (el.cmWakeLockBtn) {
      el.cmWakeLockBtn.addEventListener("click", handleWakeLockToggle);
    }

    const handleMuteToggle = () => {
      triggerHaptic("light");
      state.muted = !state.muted;
      saveState();
      if (state.muted) {
        stopAlarmLoop();
        cancelTimerNotification();
        if (hasLiveTimerPlugin() && state.timer.running && state.timer.endTimeMs !== null) {
          startLiveTimerNotification(
            state.timer.endTimeMs,
            getGrainById(state.timer.grainId || state.grainId),
            getVesselMeta(state.timer.vessel || state.vessel),
            state.timer.stageIndex,
            { enableAlarm: false }
          );
        }
      } else if (state.timer.alarmRinging) {
        unlockAudio();
        startAlarmLoop();
      } else if (state.timer.running && state.timer.endTimeMs !== null) {
        scheduleStageAlarm(
          state.timer.endTimeMs,
          getGrainById(state.timer.grainId || state.grainId),
          getVesselMeta(state.timer.vessel || state.vessel),
          state.timer.stageIndex,
          { allowPrompt: !notifPermissionDenied }
        );
      }
      renderFullScreenIntentNotice();
      renderTimer();
    };
    if (el.cmMuteBtn) {
      el.cmMuteBtn.addEventListener("click", handleMuteToggle);
    }

    const handleAlarmPrimaryAction = () => {
      const shouldStartNext = Boolean(state.timer.awaitingNext && !state.timer.allDone);
      dismissAlarm({ startNext: shouldStartNext });
    };
    if (el.cmAlarmPrimaryBtn) {
      el.cmAlarmPrimaryBtn.addEventListener("click", handleAlarmPrimaryAction);
    }

    const handleAlarmDismissOnly = () => {
      dismissAlarm({ startNext: false });
    };
    if (el.cmAlarmDismissOnlyBtn) {
      el.cmAlarmDismissOnlyBtn.addEventListener("click", handleAlarmDismissOnly);
    }

    if (el.syncTimerBtn) {
      el.syncTimerBtn.addEventListener("click", () => {
        triggerHaptic("light");
        if (getTimerSessionState() !== "completed_dismissed") {
          renderTimer();
          announce(tOpt("setups.timerBlockedAnnounce", "Finish or reset the current timer session before switching."));
          return;
        }
        finishCookingFromOverlay({ closeOverlay: false });
      });
    }

    if (el.openExactAlarmSettingsBtn) {
      el.openExactAlarmSettingsBtn.addEventListener("click", () => {
        triggerHaptic("light");
        openExactAlarmSettings();
      });
    }

    if (el.dismissExactAlarmNoticeBtn) {
      el.dismissExactAlarmNoticeBtn.addEventListener("click", () => {
        triggerHaptic("light");
        exactAlarmNoticeDismissed = true;
        renderExactAlarmNotice();
      });
    }

    if (el.openFullScreenIntentSettingsBtn) {
      el.openFullScreenIntentSettingsBtn.addEventListener("click", () => {
        triggerHaptic("light");
        openFullScreenIntentSettings();
      });
    }

    if (el.dismissFullScreenIntentNoticeBtn) {
      el.dismissFullScreenIntentNoticeBtn.addEventListener("click", () => {
        triggerHaptic("light");
        fullScreenIntentNoticeDismissed = true;
        renderFullScreenIntentNotice();
      });
    }

    const handleConfirmCancel = () => {
      triggerHaptic("light");
      clearSkipConfirmation({ restoreFocus: true });
    };
    if (el.cmConfirmCancelBtn) {
      el.cmConfirmCancelBtn.addEventListener("click", handleConfirmCancel);
    }

    const handleConfirmProceed = () => {
      const action = pendingConfirmAction;
      if (action === "skip") {
        executeSkipStage();
      } else if (action === "reset") {
        executeResetTimer();
      } else {
        clearSkipConfirmation({ restoreFocus: true });
      }
    };
    if (el.cmConfirmProceedBtn) {
      el.cmConfirmProceedBtn.addEventListener("click", handleConfirmProceed);
    }

    if (el.cmFirstWhistleBtn) {
      el.cmFirstWhistleBtn.addEventListener("click", handleFirstWhistleHeard);
    }

    if (el.openCookingModeBtn) {
      el.openCookingModeBtn.addEventListener("click", () => {
        openCookingMode(el.openCookingModeBtn);
      });
    }
    if (el.timerMiniOpenBtn) {
      el.timerMiniOpenBtn.addEventListener("click", (event) => {
        if (event && typeof event.stopPropagation === "function") event.stopPropagation();
        openCookingMode(el.timerMiniOpenBtn);
      });
    }
    if (el.closeCookingModeBtn) {
      el.closeCookingModeBtn.addEventListener("click", () => {
        closeCookingMode();
      });
    }
    if (el.cmPrimaryBtn) {
      el.cmPrimaryBtn.addEventListener("click", handleTimerPrimaryAction);
    }
    if (el.cmAddMinuteBtn) {
      el.cmAddMinuteBtn.addEventListener("click", handleAddMinute);
    }
    if (el.cmSkipBtn) {
      el.cmSkipBtn.addEventListener("click", handleSkipStage);
    }
    if (el.cmResetBtn) {
      el.cmResetBtn.addEventListener("click", handleResetTimer);
    }

    // Ensure accurate sync, live countdown notification on background, & wake-lock re-acquisition.
    // Never call LiveTimer.stop() on visibilitychange/pagehide/beforeunload/unload so swiping away preserves alarm 1002 & countdown 1001.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (state.timer.running && state.timer.endTimeMs !== null) {
          const liveRemainingMs = state.timer.endTimeMs - Date.now();
          if (state.timer.remainingMs > 0 && liveRemainingMs > 0) {
            startLiveTimerNotification(
              state.timer.endTimeMs,
              getGrainById(state.timer.grainId || state.grainId),
              getVesselMeta(state.timer.vessel || state.vessel),
              state.timer.stageIndex,
              { enableAlarm: !state.muted }
            );
          }
        }
        syncWakeLock();
      } else {
        handleAppForeground();
      }
    });
  }

  async function handleAppForeground() {
    const result = await reconcileNativeTimerState({ allowStartLoop: true });
    if (!result || !result.synced) {
      if (state.timer.running && state.timer.endTimeMs !== null) {
        tickTimer();
      } else if (state.timer.alarmRinging && !state.muted && alarmIntervalId === null) {
        startAlarmLoop();
      }
    }
    refreshExactAlarmPermission();
    refreshFullScreenIntentPermission();
    syncWakeLock();
  }

  function registerAppStateListener() {
    const appPlugin = getAppPlugin();
    if (!appPlugin || typeof appPlugin.addListener !== "function") return;
    try {
      appPlugin.addListener("appStateChange", (info) => {
        if (info && info.isActive) {
          handleAppForeground();
        }
      });
    } catch {
      // Ignore if App listener registration is unsupported
    }
  }

  function registerNotificationListeners() {
    const plugin = getLocalNotificationsPlugin();
    if (!plugin || typeof plugin.addListener !== "function") return;
    try {
      plugin.addListener("localNotificationActionPerformed", (action) => {
        const notifId = action && action.notification && action.notification.id;
        if (notifId === TIMER_NOTIF_ID) {
          if (state.timer.running && state.timer.endTimeMs !== null) {
            tickTimer();
          }
          if (!isCookingModeOpen()) {
            openCookingMode();
          }
        }
      });
    } catch {
      // Ignore if listener registration is unsupported
    }
  }

  function renderMindfulQuote(forcedIndex) {
    if ((!el.mindfulQuoteText && !el.setupQuoteText) || MINDFUL_QUOTES.length === 0) return;
    const index =
      typeof forcedIndex === "number" && forcedIndex >= 0 && forcedIndex < MINDFUL_QUOTES.length
        ? forcedIndex
        : Math.floor(Math.random() * MINDFUL_QUOTES.length);
    lastQuoteIndex = index;
    const quote = MINDFUL_QUOTES[index] || MINDFUL_QUOTES[0];
    const quoteStr = `“${tOpt(`quote.${index}`, quote.text)}”`;
    const authorStr = quote.author ? ` — ${tOpt(`quote.${index}.author`, quote.author)}` : "";
    if (el.mindfulQuoteText) el.mindfulQuoteText.textContent = quoteStr;
    if (el.setupQuoteText) el.setupQuoteText.textContent = quoteStr;
    [el.mindfulQuoteAuthor, el.setupQuoteAuthor].filter(Boolean).forEach((authorEl) => {
      if (authorStr) {
        authorEl.textContent = authorStr;
        authorEl.hidden = false;
      } else {
        authorEl.textContent = "";
        authorEl.hidden = true;
      }
    });
  }

  /* -------------------- Boot -------------------- */

  async function init() {
    cacheElements();
    loadPersistedState();
    await loadNotesFromDurableStorage();
    await loadCupStandardFromDurableStorage();
    await loadCupsFromDurableStorage();
    await loadRecentGrainsFromDurableStorage();
    await loadCustomGrainsFromDurableStorage();
    await loadSavedSetupsFromStorage();
    await setLocale(detectInitialLocale(), { persist: false, reRender: false });
    applyTheme();
    renderMindfulQuote();
    bindEvents();
    renderWakeLockButton();
    ensureNotificationChannel();
    registerNotificationListeners();
    registerAppStateListener();
    refreshExactAlarmPermission();
    refreshFullScreenIntentPermission();

    try {
      const response = await fetch("./data/grains.json", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while loading data/grains.json`);
      }
      state.data = await response.json();

      try {
        const battersResponse = await fetch("./data/batters.json", { cache: "no-store" });
        if (battersResponse && battersResponse.ok) {
          state.battersData = await battersResponse.json();
        }
      } catch (_err) {
        state.battersData = null;
      }

      // Validate saved selections against loaded dataset
      if (!state.data.meta.vessels.some((v) => v.id === state.vessel)) {
        state.vessel = state.data.meta.vessels[0].id;
      }
      if (!state.data.meta.cupStandards.some((c) => c.id === state.cupStandardId)) {
        state.cupStandardId = state.data.meta.cupStandards[0].id;
      }
      state.favorites = state.favorites.filter((id) => Boolean(getGrainById(id)));
      state.recentGrains = sanitizeRecentGrains(
        state.recentGrains.filter((id) => Boolean(getGrainById(id)))
      );
      if (!getGrainById(state.grainId)) {
        state.grainId = state.data.grains[0].id;
      }
      ensureValidSelectedGrain();
      const nativeSync = await reconcileNativeTimerState({ allowStartLoop: true });
      if (!nativeSync || !nativeSync.synced) {
        restoreActiveTimerAfterLoad({
          skipNativeStart: Boolean(nativeSync && nativeSync.matchedRunning)
        });
      }
      renderAll();
      initAdaptiveLayoutObservers();
      updateAdaptiveLayoutModes();
    } catch (err) {
      el.loadError.hidden = false;
      el.selectorCard.hidden = true;
      el.scalerSection.hidden = true;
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
