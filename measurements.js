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

  function formatCupUnit(cupsValue) {
    if (!Number.isFinite(cupsValue) || cupsValue <= 0) return "cups";
    return cupsValue <= 1 + 1e-6 ? "cup" : "cups";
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

  function formatQuarterCupLabel(totalQuarters) {
    const whole = Math.floor(totalQuarters / 4);
    const rem = totalQuarters % 4;
    const step = QUARTER_STEPS[rem];
    const value = totalQuarters / 4;
    const qty = formatCupQuantity(whole, step.symbol);
    // Singular "cup" for <= 1 cup (e.g., "¼ cup", "½ cup", "¾ cup", "1 cup"); plural above 1.
    const unit = value <= 1 + 1e-6 ? "cup" : "cups";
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
  function formatPracticalBreakdown(waterMl, cupMl) {
    if (!Number.isFinite(waterMl) || waterMl <= 0 || !Number.isFinite(cupMl) || cupMl <= 0) {
      return "";
    }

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
        return "< 1 tbsp";
      }
      return `${tbsp} tbsp`;
    }

    const cupPart = formatQuarterCupLabel(baseQuarters);
    if (tbsp <= 0) {
      return cupPart;
    }

    return `${cupPart} + ${tbsp} tbsp`;
  }

  /**
   * Formats scaled water volume for hero + secondary display:
   * - Clean kitchen fraction (within 0.005 cups): hero Unicode fraction + ml below.
   * - Non-clean value: hero ml + practical normalized "cup + tbsp" breakdown below.
   */
  function formatWaterMeasurement(waterCups, cupMl) {
    const safeCups = Number.isFinite(waterCups) && waterCups >= 0 ? waterCups : 0;
    const safeCupMl = Number.isFinite(cupMl) && cupMl > 0 ? cupMl : 240;
    const waterMl = Math.round(safeCups * safeCupMl);
    const clean = matchCleanFraction(safeCups);

    if (clean) {
      const unit = clean.value === 0 || clean.value > 1 + 1e-6 ? "cups" : "cup";
      return {
        mode: "fraction",
        isCleanFraction: true,
        waterMl,
        heroValue: clean.display,
        heroUnit: clean.value === 0 ? "cups" : unit,
        secondaryText: `${waterMl.toLocaleString("en-US")} ml`,
        copyText: `${clean.display} ${clean.value === 0 ? "cups" : unit} (${waterMl.toLocaleString("en-US")} ml)`
      };
    }

    const breakdown = formatPracticalBreakdown(waterMl, safeCupMl);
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
  function formatDryGrainCups(cups) {
    const safeCups = Number.isFinite(cups) && cups >= 0 ? cups : 0;
    const clean = matchCleanFraction(safeCups);
    if (clean) {
      const unit = formatCupUnit(clean.value);
      return {
        value: clean.display,
        unit,
        text: `${clean.display} ${unit}`
      };
    }
    const rounded = String(Math.round((safeCups + Number.EPSILON) * 100) / 100);
    const unit = formatCupUnit(safeCups);
    return {
      value: rounded,
      unit,
      text: `${rounded} ${unit}`
    };
  }

  /**
   * Formats the standard tablespoon (15 ml) equivalent of a cup volume.
   * Examples: 240 -> "16 tbsp", 200 -> "≈ 13⅓ tbsp", 180 -> "12 tbsp".
   */
  function formatCupTbspEquivalent(cupMl) {
    if (!Number.isFinite(cupMl) || cupMl <= 0) return "";
    const exactTbsp = cupMl / TBSP_ML;
    const roundedInt = Math.round(exactTbsp);
    if (Math.abs(exactTbsp - roundedInt) < 1e-6) {
      return `${roundedInt} tbsp`;
    }
    const whole = Math.floor(exactTbsp);
    const frac = exactTbsp - whole;
    for (const candidate of CLEAN_FRACTIONS) {
      if (Math.abs(frac - candidate.value) <= 0.01) {
        return `≈ ${formatCupQuantity(whole, candidate.symbol)} tbsp`;
      }
    }
    return `≈ ${Math.round(exactTbsp * 10) / 10} tbsp`;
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

  return {
    CLEAN_FRACTION_TOLERANCE,
    TBSP_ML,
    matchCleanFraction,
    formatPracticalBreakdown,
    formatWaterMeasurement,
    formatCupUnit,
    formatDryGrainCups,
    formatCupTbspEquivalent,
    computeDryGrainFillRatio,
    computeWaterJarFillRatio,
    calculateBatchNutrition
  };
});
