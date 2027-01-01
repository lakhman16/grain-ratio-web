(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GrainRatioMeasurements = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CLEAN_FRACTION_TOLERANCE = 0.005;
  const TBSP_ML = 15;

  const CLEAN_FRACTIONS = [
    { value: 0.25, symbol: "¼" },
    { value: 1 / 3, symbol: "⅓" },
    { value: 0.5, symbol: "½" },
    { value: 2 / 3, symbol: "⅔" },
    { value: 0.75, symbol: "¾" }
  ];

  const QUARTER_STEPS = [
    { value: 0, symbol: "" },
    { value: 0.25, symbol: "¼" },
    { value: 0.5, symbol: "½" },
    { value: 0.75, symbol: "¾" }
  ];

  function formatCupQuantity(whole, fracSymbol) {
    if (whole > 0 && fracSymbol) {
      return `${whole}${fracSymbol}`;
    }
    if (fracSymbol) {
      return fracSymbol;
    }
    return String(whole);
  }

  function formatCupUnit(cupsValue, units) {
    const singular = (units && units.cup) || "cup";
    const plural = (units && units.cups) || "cups";
    if (!Number.isFinite(cupsValue) || cupsValue <= 0) return plural;
    return cupsValue <= 1 + 1e-6 ? singular : plural;
  }

  /**
   * Matches a cup amount to a clean kitchen fraction (whole, ¼, ⅓, ½, ⅔, ¾)
   * only when strictly within CLEAN_FRACTION_TOLERANCE (0.005 cups).
   */
  function matchCleanFraction(cups) {
    if (!Number.isFinite(cups) || cups < 0) return null;
    if (cups < CLEAN_FRACTION_TOLERANCE) {
      return { whole: 0, fracValue: 0, symbol: "", value: 0, display: "0" };
    }

    let whole = Math.floor(cups);
    const frac = cups - whole;

    if (frac <= CLEAN_FRACTION_TOLERANCE) {
      return { whole, fracValue: 0, symbol: "", value: whole, display: String(whole) };
    }
    if (1 - frac <= CLEAN_FRACTION_TOLERANCE) {
      whole += 1;
      return { whole, fracValue: 0, symbol: "", value: whole, display: String(whole) };
    }

    for (const candidate of CLEAN_FRACTIONS) {
      if (Math.abs(frac - candidate.value) <= CLEAN_FRACTION_TOLERANCE) {
        return {
          whole,
          fracValue: candidate.value,
          symbol: candidate.symbol,
          value: whole + candidate.value,
          display: formatCupQuantity(whole, candidate.symbol)
        };
      }
    }

    return null;
  }

  function formatQuarterCupLabel(totalQuarters, units) {
    const whole = Math.floor(totalQuarters / 4);
    const rem = totalQuarters % 4;
    const step = QUARTER_STEPS[rem];
    const value = totalQuarters / 4;
    const qty = formatCupQuantity(whole, step.symbol);
    // Singular "cup" for <= 1 cup (e.g., "¼ cup", "½ cup", "¾ cup", "1 cup"); plural above 1.
    const unit = formatCupUnit(value, units);
    return `${qty} ${unit}`;
  }

  /**
   * Converts a volume in ml into a normalized practical kitchen breakdown
   * using quarter-cup steps of the active cup size and 15 ml tablespoons.
   *
   * Guarantees:
   * - Never emits "0 cups + X tbsp"
   * - Never emits "X cups + 0 tbsp"
   * - Never emits a tbsp remainder whose rounded volume reaches or exceeds
   *   the next clean quarter-cup step (promotes cleanly instead).
   */
  function formatPracticalBreakdown(waterMl, cupMl, units) {
    if (!Number.isFinite(waterMl) || waterMl <= 0 || !Number.isFinite(cupMl) || cupMl <= 0) {
      return "";
    }

    const tbspUnit = (units && units.tbsp) || "tbsp";
    const quarterMl = cupMl / 4;
    let baseQuarters = Math.floor((waterMl + 1e-6) / quarterMl);
    const baseMl = baseQuarters * quarterMl;
    const remainderMl = Math.max(0, waterMl - baseMl);
    let tbsp = Math.round(remainderMl / TBSP_ML);

    const nextQuarterMl = (baseQuarters + 1) * quarterMl;
    const roundedMl = baseMl + tbsp * TBSP_ML;
    if (
      tbsp > 0 &&
      (roundedMl >= nextQuarterMl - 1e-6 ||
        Math.abs(waterMl - nextQuarterMl) < Math.abs(waterMl - roundedMl))
    ) {
      baseQuarters += 1;
      tbsp = 0;
    }

    if (baseQuarters === 0) {
      if (tbsp <= 0) {
        return `< 1 ${tbspUnit}`;
      }
      return `${tbsp} ${tbspUnit}`;
    }

    const cupPart = formatQuarterCupLabel(baseQuarters, units);
    if (tbsp <= 0) {
      return cupPart;
    }

    return `${cupPart} + ${tbsp} ${tbspUnit}`;
  }

  /**
   * Formats scaled water volume for hero + secondary display:
   * - Clean kitchen fraction (within 0.005 cups): hero Unicode fraction + ml below.
   * - Non-clean value: hero ml + practical normalized "cup + tbsp" breakdown below.
   */
  function formatWaterMeasurement(waterCups, cupMl, units) {
    const safeCups = Number.isFinite(waterCups) && waterCups >= 0 ? waterCups : 0;
    const safeCupMl = Number.isFinite(cupMl) && cupMl > 0 ? cupMl : 240;
    const waterMl = Math.round(safeCups * safeCupMl);
    const clean = matchCleanFraction(safeCups);

    if (clean) {
      const unit = clean.value === 0 ? formatCupUnit(0, units) : formatCupUnit(clean.value, units);
      return {
        mode: "fraction",
        isCleanFraction: true,
        waterMl,
        heroValue: clean.display,
        heroUnit: unit,
        secondaryText: `${waterMl.toLocaleString("en-US")} ml`,
        copyText: `${clean.display} ${unit} (${waterMl.toLocaleString("en-US")} ml)`
      };
    }

    const breakdown = formatPracticalBreakdown(waterMl, safeCupMl, units);
    const mlText = waterMl.toLocaleString("en-US");
    return {
      mode: "ml",
      isCleanFraction: false,
      waterMl,
      heroValue: mlText,
      heroUnit: "ml",
      secondaryText: breakdown,
      copyText: breakdown ? `${mlText} ml (${breakdown})` : `${mlText} ml`
    };
  }

  /**
   * Formats a dry-grain cup count with Unicode kitchen fractions (e.g., 0.5 -> "½ cup", 1.5 -> "1½ cups").
   */
  function formatDryGrainCups(cups, units) {
    const safeCups = Number.isFinite(cups) && cups >= 0 ? cups : 0;
    const clean = matchCleanFraction(safeCups);
    if (clean) {
      const unit = formatCupUnit(clean.value, units);
      return {
        value: clean.display,
        unit,
        text: `${clean.display} ${unit}`
      };
    }
    const rounded = String(Math.round((safeCups + Number.EPSILON) * 100) / 100);
    const unit = formatCupUnit(safeCups, units);
    return {
      value: rounded,
      unit,
      text: `${rounded} ${unit}`
    };
  }

  /**
   * Formats a dry-grain cup count using kitchen-friendly quarter-cup fractions
   * plus whole tablespoons (never raw decimal cups like "1.07 cups").
   */
  function formatDryGrainPractical(cups, cupMl, units) {
    const safeCups = Number.isFinite(cups) && cups >= 0 ? cups : 0;
    const safeCupMl = Number.isFinite(cupMl) && cupMl > 0 ? cupMl : 240;
    const clean = matchCleanFraction(safeCups);
    if (clean) {
      const unit = formatCupUnit(clean.value, units);
      return `${clean.display} ${unit}`;
    }
    const mlEquiv = safeCups * safeCupMl;
    return formatPracticalBreakdown(mlEquiv, safeCupMl, units);
  }

  /**
   * Formats the standard tablespoon (15 ml) equivalent of a cup volume.
   * Examples: 240 -> "16 tbsp", 200 -> "≈ 13⅓ tbsp", 180 -> "12 tbsp".
   */
  function formatCupTbspEquivalent(cupMl, units) {
    if (!Number.isFinite(cupMl) || cupMl <= 0) return "";
    const tbspUnit = (units && units.tbsp) || "tbsp";
    const exactTbsp = cupMl / TBSP_ML;
    const roundedInt = Math.round(exactTbsp);
    if (Math.abs(exactTbsp - roundedInt) < 1e-6) {
      return `${roundedInt} ${tbspUnit}`;
    }
    const whole = Math.floor(exactTbsp);
    const frac = exactTbsp - whole;
    for (const candidate of CLEAN_FRACTIONS) {
      if (Math.abs(frac - candidate.value) <= 0.01) {
        return `≈ ${formatCupQuantity(whole, candidate.symbol)} ${tbspUnit}`;
      }
    }
    return `≈ ${Math.round(exactTbsp * 10) / 10} ${tbspUnit}`;
  }

  /**
   * Maps dry grain cups (0.5..8) using a smooth square-root curve onto 0.18..1.00
   * so small batches stay visible and every step up to 8 cups remains distinct.
   */
  function computeDryGrainFillRatio(cups) {
    const safeCups = Number.isFinite(cups) ? cups : 1;
    const clamped = Math.max(0.5, Math.min(8, safeCups));
    const sqrtMin = Math.sqrt(0.5);
    const sqrtMax = Math.sqrt(8);
    const normalized = (Math.sqrt(clamped) - sqrtMin) / (sqrtMax - sqrtMin);
    return 0.18 + 0.82 * normalized;
  }

  /**
   * Maps water volume in cups (0.5..24) using a smooth square-root curve onto 0.15..0.96
   * so 8, 12, and 16 cups are clearly distinct while clamping cleanly below the rim above 24 cups.
   */
  function computeWaterJarFillRatio(waterCups) {
    const safeCups = Number.isFinite(waterCups) ? waterCups : 2;
    const clamped = Math.max(0.5, Math.min(24, safeCups));
    const sqrtMin = Math.sqrt(0.5);
    const sqrtMax = Math.sqrt(24);
    const normalized = (Math.sqrt(clamped) - sqrtMin) / (sqrtMax - sqrtMin);
    return 0.15 + 0.81 * normalized;
  }

  /**
   * Formats an approximate servings count or narrow integer range (e.g., "~3 servings", "~3–4 servings").
   */
  function formatServingsEstimate(rawServings) {
    if (!Number.isFinite(rawServings) || rawServings <= 0) {
      return "~— servings";
    }
    if (rawServings < 1.25) {
      return "~1 serving";
    }
    const nearest = Math.round(rawServings);
    if (Math.abs(rawServings - nearest) < 0.25) {
      return `~${nearest} ${nearest === 1 ? "serving" : "servings"}`;
    }
    const low = Math.max(1, Math.floor(rawServings));
    return `~${low}–${low + 1} servings`;
  }

  /**
   * Calculates approximate per-batch servings, kcal, and protein from dry grain weight in grams
   * and a grain's per-100g dry nutrition object.
   */
  function calculateBatchNutrition(grainGrams, nutrition) {
    if (
      !Number.isFinite(grainGrams) ||
      grainGrams <= 0 ||
      !nutrition ||
      typeof nutrition !== "object"
    ) {
      return null;
    }
    const kcalPer100g = Number(nutrition.kcalPer100g);
    const proteinPer100g = Number(nutrition.proteinPer100g);
    const servingGramsDry = Number(nutrition.servingGramsDry);
    if (
      !Number.isFinite(kcalPer100g) ||
      kcalPer100g <= 0 ||
      !Number.isFinite(proteinPer100g) ||
      proteinPer100g < 0 ||
      !Number.isFinite(servingGramsDry) ||
      servingGramsDry <= 0
    ) {
      return null;
    }

    const servingsRaw = grainGrams / servingGramsDry;
    const kcal = Math.round((grainGrams * kcalPer100g) / 100);
    const proteinGrams = Math.round((grainGrams * proteinPer100g) / 100);
    const yieldMult = Number(nutrition.cookedYieldMultiplier);
    const cookedGrams =
      Number.isFinite(yieldMult) && yieldMult > 0 ? Math.round(grainGrams * yieldMult) : null;

    return {
      servingsRaw,
      servingsText: formatServingsEstimate(servingsRaw),
      kcal,
      kcalText: `~${kcal.toLocaleString("en-US")} kcal`,
      proteinGrams,
      proteinText: `~${proteinGrams.toLocaleString("en-US")} g protein`,
      cookedGrams
    };
  }

  const MIN_CUPS = 0.5;
  const MAX_CUPS = 8;
  const CUP_STEP = 0.5;
  const MIN_GRAMS = 25;
  const MAX_GRAMS = 1000;
  const GRAMS_STEP = 25;
  const MIN_PEOPLE = 1;
  const MAX_PEOPLE = 12;
  const PEOPLE_STEP = 1;
  const MIN_WATER_PCT = -15;
  const MAX_WATER_PCT = 15;
  const WATER_PCT_STEP = 5;
  const MIN_COOK_MIN_DELTA = -5;
  const MAX_COOK_MIN_DELTA = 10;
  const MIN_COOK_WHISTLE_DELTA = -2;
  const MAX_COOK_WHISTLE_DELTA = 3;

  function clampAndSnap(value, min, max, step) {
    if (!Number.isFinite(value)) return min;
    const snapped = Math.round(value / step) * step;
    return Math.max(min, Math.min(max, Math.round(snapped * 1000) / 1000));
  }

  function roundToNearest5Ml(ml) {
    if (!Number.isFinite(ml) || ml <= 0) return 0;
    return Math.round(ml / 5) * 5;
  }

  function clampWaterPct(pct) {
    if (!Number.isFinite(pct)) return 0;
    return clampAndSnap(pct, MIN_WATER_PCT, MAX_WATER_PCT, WATER_PCT_STEP);
  }

  function clampCookDelta(delta, baseValue, { isWhistle = false } = {}) {
    const safeBase = Number.isFinite(baseValue) && baseValue >= 1 ? Math.round(baseValue) : 1;
    const minDelta = isWhistle ? MIN_COOK_WHISTLE_DELTA : MIN_COOK_MIN_DELTA;
    const maxDelta = isWhistle ? MAX_COOK_WHISTLE_DELTA : MAX_COOK_MIN_DELTA;
    const raw = Number.isFinite(delta) ? Math.round(delta) : 0;
    const bounded = Math.max(minDelta, Math.min(maxDelta, raw));
    const effectiveMin = 1 - safeBase;
    return Math.max(effectiveMin, bounded);
  }

  /**
   * Parses a numeric whistle target from strings like "2–3 whistles (medium)",
   * "1 whistle (low-medium)", or "5–6 whistles". For consecutive ranges (e.g., 2–3),
   * returns the upper value (3) so cooking completes safely. Returns null for
   * non-numeric strings (e.g., "High Pressure") or empty/null values.
   */
  function parseWhistleTarget(whistlesStr) {
    if (typeof whistlesStr !== "string") return null;
    const trimmed = whistlesStr.trim();
    if (!trimmed || !/whistle/i.test(trimmed)) return null;
    const rangeMatch = trimmed.match(/(\d+)\s*[–—-]\s*(\d+)\s*whistle/i);
    if (rangeMatch) {
      const high = Number(rangeMatch[2]);
      return Number.isFinite(high) && high >= 1 ? high : null;
    }
    const singleMatch = trimmed.match(/(\d+)\s*whistle/i);
    if (singleMatch) {
      const num = Number(singleMatch[1]);
      return Number.isFinite(num) && num >= 1 ? num : null;
    }
    return null;
  }

  function computeGramsPerCup(gramsPer240mlCup, cupMl) {
    const safeG240 = Number.isFinite(gramsPer240mlCup) && gramsPer240mlCup > 0 ? gramsPer240mlCup : 190;
    const safeCupMl = Number.isFinite(cupMl) && cupMl > 0 ? cupMl : 240;
    return (safeCupMl / 240) * safeG240;
  }

  /**
   * Computes scaled dry grain, water volume, and rounded ml across all three
   * input modes ("cups", "g", "people") with optional waterPct tweak (-15..+15%).
   * In "cups" mode with 0% tweak, keeps exact Math.round(waterCups * cupMl) for
   * full backward compatibility; in "g", "people", or tweaked water modes, rounds
   * waterMl cleanly to the nearest 5 ml.
   */
  function computeScaledBatch({
    inputMode = "cups",
    cups = 1,
    grams = 200,
    people = 2,
    gramsPer240mlCup = 190,
    cupMl = 240,
    waterRatio = 2,
    servingGramsDry = 60,
    waterPct = 0
  } = {}) {
    const safeCupMl = Number.isFinite(cupMl) && cupMl > 0 ? cupMl : 240;
    const safeRatio = Number.isFinite(waterRatio) && waterRatio >= 0 ? waterRatio : 2;
    const safeServingG = Number.isFinite(servingGramsDry) && servingGramsDry > 0 ? servingGramsDry : 60;
    const gramsPerCup = computeGramsPerCup(gramsPer240mlCup, safeCupMl);
    const safeWaterPct = clampWaterPct(waterPct);
    const mode = inputMode === "g" || inputMode === "people" ? inputMode : "cups";

    let dryCups;
    let grainGrams;
    let activeInputValue;

    if (mode === "g") {
      const snappedG = clampAndSnap(grams, MIN_GRAMS, MAX_GRAMS, GRAMS_STEP);
      grainGrams = snappedG;
      dryCups = snappedG / gramsPerCup;
      activeInputValue = snappedG;
    } else if (mode === "people") {
      const snappedP = clampAndSnap(people, MIN_PEOPLE, MAX_PEOPLE, PEOPLE_STEP);
      grainGrams = Math.round(snappedP * safeServingG);
      dryCups = grainGrams / gramsPerCup;
      activeInputValue = snappedP;
    } else {
      const snappedC = clampAndSnap(cups, MIN_CUPS, MAX_CUPS, CUP_STEP);
      dryCups = snappedC;
      grainGrams = Math.round(snappedC * gramsPerCup);
      activeInputValue = snappedC;
    }

    const baseWaterCups = dryCups * safeRatio;
    const baseWaterMl = baseWaterCups * safeCupMl;
    const multiplier = 1 + safeWaterPct / 100;
    const shouldRound5 = mode !== "cups" || safeWaterPct !== 0;
    const waterMl = shouldRound5
      ? roundToNearest5Ml(baseWaterMl * multiplier)
      : Math.round(baseWaterMl);
    const waterCups = shouldRound5 ? waterMl / safeCupMl : baseWaterCups;

    return {
      inputMode: mode,
      activeInputValue,
      dryCups,
      grainGrams,
      waterCups,
      waterMl,
      waterPct: safeWaterPct,
      gramsPerCup
    };
  }

  /**
   * Converts the current batch size smoothly when switching between input modes
   * ("cups", "g", "people"), snapping to the closest valid step in the target mode.
   */
  function convertInputModeValue({
    fromMode = "cups",
    toMode = "cups",
    cups = 1,
    grams = 200,
    people = 2,
    gramsPer240mlCup = 190,
    cupMl = 240,
    servingGramsDry = 60
  } = {}) {
    const safeCupMl = Number.isFinite(cupMl) && cupMl > 0 ? cupMl : 240;
    const safeServingG = Number.isFinite(servingGramsDry) && servingGramsDry > 0 ? servingGramsDry : 60;
    const gramsPerCup = computeGramsPerCup(gramsPer240mlCup, safeCupMl);

    let currentGrams;
    if (fromMode === "g") {
      currentGrams = clampAndSnap(grams, MIN_GRAMS, MAX_GRAMS, GRAMS_STEP);
    } else if (fromMode === "people") {
      currentGrams = clampAndSnap(people, MIN_PEOPLE, MAX_PEOPLE, PEOPLE_STEP) * safeServingG;
    } else {
      currentGrams = clampAndSnap(cups, MIN_CUPS, MAX_CUPS, CUP_STEP) * gramsPerCup;
    }

    if (toMode === "g") {
      return clampAndSnap(currentGrams, MIN_GRAMS, MAX_GRAMS, GRAMS_STEP);
    }
    if (toMode === "people") {
      return clampAndSnap(currentGrams / safeServingG, MIN_PEOPLE, MAX_PEOPLE, PEOPLE_STEP);
    }
    return clampAndSnap(currentGrams / gramsPerCup, MIN_CUPS, MAX_CUPS, CUP_STEP);
  }

  const MIN_BATTER_GRAMS = 200;
  const MAX_BATTER_GRAMS = 1000;
  const BATTER_GRAMS_STEP = 100;

  function computeBatterBatch({
    batter,
    inputMode = "cups",
    totalCups = 2,
    totalGrams = 500,
    cupMl = 240,
    grinder = "wet_grinder",
    roomTemp = "mild"
  } = {}) {
    if (!batter || typeof batter !== "object") return null;
    const safeCupMl = Number.isFinite(cupMl) && cupMl > 0 ? cupMl : 240;
    const mode = inputMode === "g" ? "g" : "cups";

    const hasProfiles = Boolean(batter.supportsGrinderToggle && batter.profiles);
    const activeGrinder = hasProfiles
      ? (batter.profiles[grinder] ? grinder : (batter.defaultGrinder || "wet_grinder"))
      : null;
    const profile = hasProfiles ? batter.profiles[activeGrinder] : batter;
    const rawIngredients = Array.isArray(profile.ingredients) ? profile.ingredients : [];

    // Major ingredients (ratio >= 0.1) define the total dry cup basis on the 0.5–8 dial.
    const majorRatioSum = rawIngredients
      .filter((ing) => ing.ratio >= 0.1)
      .reduce((acc, ing) => acc + ing.ratio, 0);
    const basis = majorRatioSum > 0 ? majorRatioSum : 1;

    let safeCups;
    let activeInputValue;
    if (mode === "g") {
      const snappedGrams = clampAndSnap(totalGrams, MIN_BATTER_GRAMS, MAX_BATTER_GRAMS, BATTER_GRAMS_STEP);
      const totalGramsAtBasis240 = rawIngredients.reduce(
        (acc, ing) => acc + ing.ratio * (Number(ing.gramsPer240mlCup) || 190),
        0
      );
      const unitScale = totalGramsAtBasis240 > 0 ? snappedGrams / totalGramsAtBasis240 : 1;
      safeCups = unitScale * basis * (240 / safeCupMl);
      activeInputValue = snappedGrams;
    } else {
      safeCups = clampAndSnap(totalCups, MIN_CUPS, MAX_CUPS, CUP_STEP);
      activeInputValue = safeCups;
    }

    const ingredients = rawIngredients.map((ing) => {
      const cups = (ing.ratio / basis) * safeCups;
      const ml = cups > 0 ? Math.max(1, Math.round(cups * safeCupMl)) : 0;
      const grams = cups > 0 ? Math.max(1, Math.round(cups * (Number(ing.gramsPer240mlCup) || 190) * (safeCupMl / 240))) : 0;
      return {
        id: ing.id,
        name: ing.name,
        ratio: ing.ratio,
        cups,
        ml,
        grams,
        note: ing.note || ""
      };
    });

    const totalDryGrams = ingredients.reduce((acc, ing) => acc + ing.grams, 0);
    const waterRatio = Number(profile.waterRatioPerTotalCup) || 0.5;
    const waterCups = safeCups * waterRatio;
    const waterMl = roundToNearest5Ml(waterCups * safeCupMl);

    const fermentHoursMap = batter.fermented && batter.fermentHours ? batter.fermentHours : null;
    const activeRoomTemp = fermentHoursMap
      ? (fermentHoursMap[roomTemp] != null ? roomTemp : "mild")
      : null;
    const fermentHours = fermentHoursMap ? fermentHoursMap[activeRoomTemp] : 0;
    const finalStageMinutes = batter.fermented
      ? Math.round(fermentHours * 60)
      : Math.max(0, Number(batter.restMinutes) || 0);

    return {
      batterId: batter.id,
      inputMode: mode,
      activeInputValue,
      totalCups: safeCups,
      totalGrams: mode === "g" ? activeInputValue : totalDryGrams,
      cupMl: safeCupMl,
      grinder: activeGrinder,
      roomTemp: activeRoomTemp,
      ingredients,
      totalDryGrams,
      waterCups,
      waterMl,
      soakMinutes: Math.max(0, Number(batter.soakMinutes) || 0),
      grindMinutes: Math.max(0, Number(profile.grindMinutes != null ? profile.grindMinutes : batter.grindMinutes) || 0),
      fermentHours,
      finalStageMinutes,
      fermented: Boolean(batter.fermented),
      stageLabels: Array.isArray(batter.stageLabels) && batter.stageLabels.length === 3
        ? batter.stageLabels.slice()
        : (batter.fermented ? ["Soak", "Grind", "Ferment"] : ["Soak", "Grind", "Rest"])
    };
  }

  /**
   * Scales per-100g dry batter nutrition and estimated piece yield by totalDryGrams.
   */
  function calculateBatterNutrition(totalDryGrams, nutrition) {
    if (!Number.isFinite(totalDryGrams) || totalDryGrams <= 0 || !nutrition || typeof nutrition !== "object") {
      return null;
    }
    const factor = totalDryGrams / 100;
    const kcal = Math.round((Number(nutrition.kcalPer100g) || 0) * factor);
    const proteinGrams = Math.round((Number(nutrition.proteinPer100g) || 0) * factor * 10) / 10;
    const carbsGrams = Math.round((Number(nutrition.carbsPer100g) || 0) * factor * 10) / 10;
    const fiberGrams = Math.round((Number(nutrition.fiberPer100g) || 0) * factor * 10) / 10;
    const yieldPer100g = Number(nutrition.yieldPer100g) || 0;
    const yieldRaw = yieldPer100g * factor;
    const yieldCount = Math.max(1, Math.round(yieldRaw));
    const yieldUnit = yieldCount === 1
      ? (nutrition.yieldUnitSingular || nutrition.yieldUnit || "pieces")
      : (nutrition.yieldUnit || "pieces");
    return {
      totalDryGrams: Math.round(totalDryGrams),
      kcal,
      proteinGrams,
      carbsGrams,
      fiberGrams,
      yieldRaw,
      yieldCount,
      yieldUnit
    };
  }

  /**
   * Calculates local finish timestamp & day offset ("today" | "tomorrow" | "days")
   * rounded up to the nearest 5 minutes for kitchen readability.
   */
  function computeBatterReadyEstimate(nowMs, totalMinutes) {
    const baseMs = Number.isFinite(nowMs) ? nowMs : Date.now();
    const mins = Math.max(0, Number(totalMinutes) || 0);
    const rawTarget = new Date(baseMs + mins * 60000);
    const roundedMs = Math.ceil(rawTarget.getTime() / (5 * 60000)) * (5 * 60000);
    const readyDate = new Date(roundedMs);
    const nowDate = new Date(baseMs);
    const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
    const startOfReady = new Date(readyDate.getFullYear(), readyDate.getMonth(), readyDate.getDate()).getTime();
    const dayDiff = Math.round((startOfReady - startOfToday) / (24 * 60 * 60 * 1000));
    const dayKey = dayDiff <= 0 ? "today" : dayDiff === 1 ? "tomorrow" : "later";
    const hours24 = readyDate.getHours();
    const minutes = readyDate.getMinutes();
    const ampm = hours24 >= 12 ? "PM" : "AM";
    const hours12 = hours24 % 12 || 12;
    const timeText = `${hours12}:${String(minutes).padStart(2, "0")} ${ampm}`;
    return {
      readyMs: roundedMs,
      dayDiff,
      dayKey,
      timeText
    };
  }

  /**
   * Formats batter ingredient and water cup measurements with:
   * - exact quarter-cup decimals (0.25, 0.5, 0.75) so e.g. 0.5 + 0.25 + 0.25 = 1.0 cup
   * - automatic tsp -> tbsp conversion when rounded tsp >= 3 (e.g., 3 tsp -> 1 tbsp)
   */
  function formatBatterCupAmount(cups, units) {
    if (!Number.isFinite(cups) || cups <= 0) return "0";
    const cupSingular = (units && units.cup) || "cup";
    const cupPlural = (units && units.cups) || "cups";
    const tspUnit = (units && units.tsp) || "tsp";
    const tbspUnit = (units && units.tbsp) || "tbsp";

    if (cups < 0.1) {
      const tsp = Math.max(0.5, Math.round(cups * 48 * 2) / 2);
      if (tsp >= 3) {
        const tbsp = Math.round((tsp / 3) * 2) / 2;
        const tbspLabel = tbsp % 1 === 0 ? tbsp.toFixed(0) : tbsp.toFixed(1);
        return `${tbspLabel} ${tbspUnit}`;
      }
      const tspLabel = tsp % 1 === 0 ? tsp.toFixed(0) : tsp.toFixed(1);
      return `${tspLabel} ${tspUnit}`;
    }

    const whole = Math.floor(cups);
    const frac = cups - whole;
    const QUARTER_TOL = 0.015;
    let displayNum;
    let label;

    if (frac <= QUARTER_TOL) {
      displayNum = whole;
      label = String(whole);
    } else if (1 - frac <= QUARTER_TOL) {
      displayNum = whole + 1;
      label = String(whole + 1);
    } else if (Math.abs(frac - 0.25) <= QUARTER_TOL) {
      displayNum = whole + 0.25;
      label = `${whole}.25`;
    } else if (Math.abs(frac - 0.5) <= QUARTER_TOL) {
      displayNum = whole + 0.5;
      label = `${whole}.5`;
    } else if (Math.abs(frac - 0.75) <= QUARTER_TOL) {
      displayNum = whole + 0.75;
      label = `${whole}.75`;
    } else {
      displayNum = Math.round(cups * 10) / 10;
      label = displayNum % 1 === 0 ? displayNum.toFixed(0) : displayNum.toFixed(1);
    }

    const unit = displayNum <= 1 + 1e-6 ? cupSingular : cupPlural;
    return `${label} ${unit}`;
  }

  const TEXTURE_MODES = ["firm", "standard", "soft"];
  const TEXTURE_OFFSETS = {
    rice: {
      firm: { waterDelta: -0.25, whistleDelta: -1, cookPct: -0.1 },
      standard: { waterDelta: 0, whistleDelta: 0, cookPct: 0 },
      soft: { waterDelta: 0.5, whistleDelta: 1, cookPct: 0.15 }
    },
    split_dal: {
      firm: { waterDelta: -0.25, whistleDelta: -1, cookPct: -0.1 },
      standard: { waterDelta: 0, whistleDelta: 0, cookPct: 0 },
      soft: { waterDelta: 0.5, whistleDelta: 1, cookPct: 0.15 }
    },
    millet: {
      firm: { waterDelta: -0.15, whistleDelta: null, cookPct: -0.1 },
      standard: { waterDelta: 0, whistleDelta: 0, cookPct: 0 },
      soft: { waterDelta: 0.25, whistleDelta: null, cookPct: 0.15 }
    },
    grain: {
      firm: { waterDelta: -0.15, whistleDelta: null, cookPct: -0.1 },
      standard: { waterDelta: 0, whistleDelta: 0, cookPct: 0 },
      soft: { waterDelta: 0.25, whistleDelta: null, cookPct: 0.15 }
    },
    whole_legumes: {
      firm: { waterDelta: 0, whistleDelta: -1, cookPct: -0.1 },
      standard: { waterDelta: 0, whistleDelta: 0, cookPct: 0 },
      soft: { waterDelta: 0.25, whistleDelta: 2, cookPct: 0.2 }
    }
  };

  function isValidTexture(value) {
    return value === "firm" || value === "standard" || value === "soft";
  }

  function normalizeTexture(value) {
    return isValidTexture(value) ? value : "standard";
  }

  /**
   * Applies category-aware Firm / Standard / Soft offsets to a vessel's base
   * water ratio (floor 1 : 1.0 when modified) and cook timing (whistles or minutes).
   */
  function computeTextureAdjustedProfile({
    category = "rice",
    baseWaterRatio = 2,
    baseCookMinutes = 1,
    baseWhistles = null,
    texture = "standard"
  } = {}) {
    const mode = normalizeTexture(texture);
    const safeRatio = Number.isFinite(baseWaterRatio) && baseWaterRatio > 0 ? baseWaterRatio : 2;
    const safeCookMin = Number.isFinite(baseCookMinutes) && baseCookMinutes >= 1 ? Math.round(baseCookMinutes) : 1;
    const hasWhistles = Number.isFinite(baseWhistles) && baseWhistles >= 1;
    const safeWhistles = hasWhistles ? Math.round(baseWhistles) : null;

    if (mode === "standard") {
      return {
        texture: "standard",
        waterDelta: 0,
        waterRatio: safeRatio,
        whistleTarget: safeWhistles,
        cookMinutes: safeCookMin,
        whistleDelta: 0,
        cookPct: 0
      };
    }

    const table = TEXTURE_OFFSETS[category] || TEXTURE_OFFSETS.rice;
    const offset = table[mode] || { waterDelta: 0, whistleDelta: 0, cookPct: 0 };
    const waterRatio = Math.max(1.0, Math.round((safeRatio + offset.waterDelta) * 100) / 100);
    const cookMinutes = Math.max(1, Math.round(safeCookMin * (1 + offset.cookPct)));
    let whistleTarget = safeWhistles;
    if (hasWhistles) {
      if (offset.whistleDelta !== null && offset.whistleDelta !== undefined) {
        whistleTarget = Math.max(1, safeWhistles + offset.whistleDelta);
      } else {
        whistleTarget = Math.max(1, Math.round(safeWhistles * (1 + offset.cookPct)));
      }
    }

    return {
      texture: mode,
      waterDelta: offset.waterDelta,
      waterRatio,
      whistleTarget,
      cookMinutes,
      whistleDelta: hasWhistles ? whistleTarget - safeWhistles : 0,
      cookPct: offset.cookPct
    };
  }

  const CUSTOM_GRAIN_CATEGORIES = ["rice", "millet", "grain", "split_dal", "whole_legumes"];
  const CUSTOM_GRAIN_CATEGORY_DEFAULTS = {
    rice: {
      gramsPer240mlCup: 190,
      nutrition: { kcalPer100g: 356, proteinPer100g: 7.1, servingGramsDry: 60, cookedYieldMultiplier: 2.8 },
      soakMinutes: 20,
      vessels: {
        pressure_cooker: { waterRatio: 2, whistles: "2 whistles", cookMinutes: 7, naturalReleaseMinutes: 10, tip: "" },
        rice_cooker: { waterRatio: 2, whistles: null, cookMinutes: 22, naturalReleaseMinutes: 10, tip: "" },
        instant_pot: { waterRatio: 1.5, whistles: "High Pressure", cookMinutes: 6, naturalReleaseMinutes: 10, tip: "" },
        open_pot: { waterRatio: 2.5, whistles: null, cookMinutes: 16, naturalReleaseMinutes: 8, tip: "" }
      }
    },
    millet: {
      gramsPer240mlCup: 185,
      nutrition: { kcalPer100g: 378, proteinPer100g: 11.0, servingGramsDry: 60, cookedYieldMultiplier: 2.8 },
      soakMinutes: 20,
      vessels: {
        pressure_cooker: { waterRatio: 1.75, whistles: "2 whistles", cookMinutes: 6, naturalReleaseMinutes: 10, tip: "" },
        rice_cooker: { waterRatio: 2, whistles: null, cookMinutes: 20, naturalReleaseMinutes: 10, tip: "" },
        instant_pot: { waterRatio: 1.5, whistles: "High Pressure", cookMinutes: 6, naturalReleaseMinutes: 10, tip: "" },
        open_pot: { waterRatio: 2.25, whistles: null, cookMinutes: 15, naturalReleaseMinutes: 5, tip: "" }
      }
    },
    grain: {
      gramsPer240mlCup: 170,
      nutrition: { kcalPer100g: 368, proteinPer100g: 12.0, servingGramsDry: 60, cookedYieldMultiplier: 2.8 },
      soakMinutes: 0,
      vessels: {
        pressure_cooker: { waterRatio: 1.5, whistles: "1 whistle", cookMinutes: 4, naturalReleaseMinutes: 10, tip: "" },
        rice_cooker: { waterRatio: 2, whistles: null, cookMinutes: 20, naturalReleaseMinutes: 10, tip: "" },
        instant_pot: { waterRatio: 1.5, whistles: "High Pressure", cookMinutes: 4, naturalReleaseMinutes: 10, tip: "" },
        open_pot: { waterRatio: 2, whistles: null, cookMinutes: 15, naturalReleaseMinutes: 5, tip: "" }
      }
    },
    split_dal: {
      gramsPer240mlCup: 200,
      nutrition: { kcalPer100g: 343, proteinPer100g: 22.0, servingGramsDry: 50, cookedYieldMultiplier: 3.0 },
      soakMinutes: 20,
      vessels: {
        pressure_cooker: { waterRatio: 2.5, whistles: "3 whistles", cookMinutes: 10, naturalReleaseMinutes: 10, tip: "" },
        rice_cooker: { waterRatio: 3, whistles: null, cookMinutes: 35, naturalReleaseMinutes: 10, tip: "" },
        instant_pot: { waterRatio: 2.5, whistles: "High Pressure", cookMinutes: 10, naturalReleaseMinutes: 10, tip: "" },
        open_pot: { waterRatio: 3.5, whistles: null, cookMinutes: 30, naturalReleaseMinutes: 5, tip: "" }
      }
    },
    whole_legumes: {
      gramsPer240mlCup: 190,
      nutrition: { kcalPer100g: 340, proteinPer100g: 21.0, servingGramsDry: 50, cookedYieldMultiplier: 2.6 },
      soakMinutes: 480,
      vessels: {
        pressure_cooker: { waterRatio: 3.5, whistles: "5 whistles", cookMinutes: 18, naturalReleaseMinutes: 15, tip: "" },
        rice_cooker: { waterRatio: 4, whistles: null, cookMinutes: 50, naturalReleaseMinutes: 10, tip: "" },
        instant_pot: { waterRatio: 3, whistles: "High Pressure", cookMinutes: 20, naturalReleaseMinutes: 15, tip: "" },
        open_pot: { waterRatio: 4.5, whistles: null, cookMinutes: 60, naturalReleaseMinutes: 10, tip: "" }
      }
    }
  };

  function isValidCustomCategory(cat) {
    return CUSTOM_GRAIN_CATEGORIES.includes(cat);
  }

  function sanitizeCustomGrainRecord(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : "";
    const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 40) : "";
    if (!id || !name) return null;
    const category = isValidCustomCategory(raw.category) ? raw.category : "rice";
    const defaults = CUSTOM_GRAIN_CATEGORY_DEFAULTS[category];
    const soakMinutes = Number.isFinite(Number(raw.soakMinutes))
      ? Math.max(0, Math.min(1440, Math.round(Number(raw.soakMinutes))))
      : 0;
    const gramsPer240mlCup = Number.isFinite(Number(raw.gramsPer240mlCup)) && Number(raw.gramsPer240mlCup) > 0
      ? Number(raw.gramsPer240mlCup)
      : defaults.gramsPer240mlCup;
    const nutrition =
      raw.nutrition && typeof raw.nutrition === "object"
        ? {
            kcalPer100g: Number(raw.nutrition.kcalPer100g) > 0 ? Number(raw.nutrition.kcalPer100g) : defaults.nutrition.kcalPer100g,
            proteinPer100g: Number(raw.nutrition.proteinPer100g) >= 0 ? Number(raw.nutrition.proteinPer100g) : defaults.nutrition.proteinPer100g,
            servingGramsDry: Number(raw.nutrition.servingGramsDry) > 0 ? Number(raw.nutrition.servingGramsDry) : defaults.nutrition.servingGramsDry,
            cookedYieldMultiplier: Number(raw.nutrition.cookedYieldMultiplier) > 0 ? Number(raw.nutrition.cookedYieldMultiplier) : defaults.nutrition.cookedYieldMultiplier
          }
        : { ...defaults.nutrition };

    const rawVessels = raw.vessels && typeof raw.vessels === "object" ? raw.vessels : {};
    const vessels = {};
    for (const vKey of ["pressure_cooker", "rice_cooker", "instant_pot", "open_pot"]) {
      const baseV = defaults.vessels[vKey];
      const srcV = rawVessels[vKey] && typeof rawVessels[vKey] === "object" ? rawVessels[vKey] : {};
      const waterRatio = Number(srcV.waterRatio);
      const cookMinutes = Number(srcV.cookMinutes);
      const naturalReleaseMinutes = Number(srcV.naturalReleaseMinutes);
      vessels[vKey] = {
        waterRatio: Number.isFinite(waterRatio) && waterRatio >= 1 && waterRatio <= 10
          ? Math.round(waterRatio * 100) / 100
          : baseV.waterRatio,
        whistles:
          srcV.whistles === null
            ? null
            : typeof srcV.whistles === "string" && srcV.whistles.trim()
              ? srcV.whistles.trim()
              : baseV.whistles,
        cookMinutes: Number.isFinite(cookMinutes) && cookMinutes >= 1 && cookMinutes <= 180
          ? Math.round(cookMinutes)
          : baseV.cookMinutes,
        naturalReleaseMinutes: Number.isFinite(naturalReleaseMinutes) && naturalReleaseMinutes >= 0 && naturalReleaseMinutes <= 60
          ? Math.round(naturalReleaseMinutes)
          : baseV.naturalReleaseMinutes,
        tip: typeof srcV.tip === "string" ? srcV.tip : baseV.tip
      };
    }

    return {
      id,
      isCustom: true,
      baseGrainId: typeof raw.baseGrainId === "string" && raw.baseGrainId.trim() ? raw.baseGrainId.trim() : null,
      name,
      subtitle: typeof raw.subtitle === "string" ? raw.subtitle.trim() : "",
      region: "Custom",
      countries: ["Custom"],
      category,
      image: typeof raw.image === "string" ? raw.image : "",
      gramsPer240mlCup,
      nutrition,
      soakMinutes,
      soakOptional: Boolean(raw.soakOptional && soakMinutes > 0),
      soakNote: typeof raw.soakNote === "string" ? raw.soakNote : "",
      textureNote: typeof raw.textureNote === "string" ? raw.textureNote : "",
      safetyNote: typeof raw.safetyNote === "string" ? raw.safetyNote : "",
      vessels,
      createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : 0,
      updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0
    };
  }

  return {
    CLEAN_FRACTION_TOLERANCE,
    TBSP_ML,
    MIN_CUPS,
    MAX_CUPS,
    CUP_STEP,
    MIN_GRAMS,
    MAX_GRAMS,
    GRAMS_STEP,
    MIN_BATTER_GRAMS,
    MAX_BATTER_GRAMS,
    BATTER_GRAMS_STEP,
    MIN_PEOPLE,
    MAX_PEOPLE,
    PEOPLE_STEP,
    MIN_WATER_PCT,
    MAX_WATER_PCT,
    WATER_PCT_STEP,
    MIN_COOK_MIN_DELTA,
    MAX_COOK_MIN_DELTA,
    MIN_COOK_WHISTLE_DELTA,
    MAX_COOK_WHISTLE_DELTA,
    TEXTURE_MODES,
    TEXTURE_OFFSETS,
    CUSTOM_GRAIN_CATEGORIES,
    CUSTOM_GRAIN_CATEGORY_DEFAULTS,
    matchCleanFraction,
    formatPracticalBreakdown,
    formatWaterMeasurement,
    formatCupUnit,
    formatDryGrainCups,
    formatDryGrainPractical,
    formatCupTbspEquivalent,
    computeDryGrainFillRatio,
    computeWaterJarFillRatio,
    calculateBatchNutrition,
    roundToNearest5Ml,
    clampWaterPct,
    clampCookDelta,
    parseWhistleTarget,
    computeGramsPerCup,
    computeScaledBatch,
    convertInputModeValue,
    computeBatterBatch,
    calculateBatterNutrition,
    computeBatterReadyEstimate,
    formatBatterCupAmount,
    isValidTexture,
    normalizeTexture,
    computeTextureAdjustedProfile,
    isValidCustomCategory,
    sanitizeCustomGrainRecord
  };
});
