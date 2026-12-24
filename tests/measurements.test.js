"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  matchCleanFraction,
  formatPracticalBreakdown,
  formatWaterMeasurement,
  formatCupUnit,
  formatDryGrainCups,
  formatCupTbspEquivalent,
  computeDryGrainFillRatio,
  computeWaterJarFillRatio
} = require("../measurements.js");

test("matchCleanFraction accepts whole numbers and standard kitchen fractions within 0.005 cups", () => {
  assert.equal(matchCleanFraction(0).display, "0");
  assert.equal(matchCleanFraction(0.25).display, "¼");
  assert.equal(matchCleanFraction(1 / 3).display, "⅓");
  assert.equal(matchCleanFraction(0.333).display, "⅓");
  assert.equal(matchCleanFraction(0.5).display, "½");
  assert.equal(matchCleanFraction(2 / 3).display, "⅔");
  assert.equal(matchCleanFraction(0.665).display, "⅔");
  assert.equal(matchCleanFraction(0.75).display, "¾");
  assert.equal(matchCleanFraction(1).display, "1");
  assert.equal(matchCleanFraction(1.5).display, "1½");
  assert.equal(matchCleanFraction(2.25).display, "2¼");
  assert.equal(matchCleanFraction(3.75).display, "3¾");
  assert.equal(matchCleanFraction(1.997).display, "2");
});

test("matchCleanFraction rejects non-clean fractions like 0.63, 0.625, and 1.65", () => {
  assert.equal(matchCleanFraction(0.63), null);
  assert.equal(matchCleanFraction(0.625), null);
  assert.equal(matchCleanFraction(1.65), null);
  assert.equal(matchCleanFraction(0.35), null);
  assert.equal(matchCleanFraction(1.2), null);
  assert.equal(matchCleanFraction(0.661), null);
  assert.equal(matchCleanFraction(0.673), null);
});

test("formatWaterMeasurement displays clean fractions as hero with ml below across cup standards", () => {
  for (const cupMl of [240, 200, 180]) {
    const half = formatWaterMeasurement(0.5, cupMl);
    assert.equal(half.mode, "fraction");
    assert.equal(half.heroValue, "½");
    assert.equal(half.heroUnit, "cup");
    assert.equal(half.secondaryText, `${Math.round(0.5 * cupMl)} ml`);

    const multi = formatWaterMeasurement(2.75, cupMl);
    assert.equal(multi.mode, "fraction");
    assert.equal(multi.heroValue, "2¾");
    assert.equal(multi.heroUnit, "cups");
    assert.equal(multi.secondaryText, `${Math.round(2.75 * cupMl)} ml`);
  }
});

test("formatWaterMeasurement switches non-clean values (0.625 / 0.63) to ml hero with practical breakdown", () => {
  // 240 ml US cup: 0.625 cups = 150 ml -> ½ cup + 2 tbsp
  const us = formatWaterMeasurement(0.625, 240);
  assert.equal(us.mode, "ml");
  assert.equal(us.heroValue, "150");
  assert.equal(us.heroUnit, "ml");
  assert.equal(us.secondaryText, "½ cup + 2 tbsp");

  const us063 = formatWaterMeasurement(0.63, 240);
  assert.equal(us063.mode, "ml");
  assert.equal(us063.heroValue, "151");
  assert.equal(us063.heroUnit, "ml");
  assert.equal(us063.secondaryText, "½ cup + 2 tbsp");

  // 200 ml Tea cup: 0.625 cups = 125 ml -> ½ cup + 2 tbsp
  const tea = formatWaterMeasurement(0.625, 200);
  assert.equal(tea.mode, "ml");
  assert.equal(tea.heroValue, "125");
  assert.equal(tea.heroUnit, "ml");
  assert.equal(tea.secondaryText, "½ cup + 2 tbsp");

  // 180 ml Gō cup: 0.625 cups = 113 ml -> ½ cup + 2 tbsp
  const go = formatWaterMeasurement(0.625, 180);
  assert.equal(go.mode, "ml");
  assert.equal(go.heroValue, "113");
  assert.equal(go.heroUnit, "ml");
  assert.equal(go.secondaryText, "½ cup + 2 tbsp");
});

test("formatPracticalBreakdown handles multi-cup values cleanly across 240, 200, and 180 ml standards", () => {
  // 1.5 * 1.1 = 1.65 cups -> 396 ml on 240 ml -> 1½ cups + 2 tbsp (360 + 30 = 390 < 420)
  const m240 = formatWaterMeasurement(1.65, 240);
  assert.equal(m240.mode, "ml");
  assert.equal(m240.heroValue, "396");
  assert.equal(m240.secondaryText, "1½ cups + 2 tbsp");

  // 2.625 cups on 200 ml = 525 ml -> 2½ cups + 2 tbsp (500 + 30 = 530 < 550)
  const m200 = formatWaterMeasurement(2.625, 200);
  assert.equal(m200.mode, "ml");
  assert.equal(m200.heroValue, "525");
  assert.equal(m200.secondaryText, "2½ cups + 2 tbsp");

  // 8 * 1.2 = 9.6 cups on 180 ml = 1,728 ml -> 9½ cups + 1 tbsp (1710 + 15 = 1725 < 1755)
  const m180 = formatWaterMeasurement(9.6, 180);
  assert.equal(m180.mode, "ml");
  assert.equal(m180.heroValue, "1,728");
  assert.equal(m180.secondaryText, "9½ cups + 1 tbsp");
});

test("formatPracticalBreakdown never outputs 0 cups + X tbsp, X cups + 0 tbsp, or tbsp overflow", () => {
  // Zero cups prefix avoided
  assert.equal(formatPracticalBreakdown(30, 240), "2 tbsp");
  assert.equal(formatPracticalBreakdown(15, 180), "1 tbsp");
  assert.equal(formatPracticalBreakdown(20, 200), "1 tbsp");

  // Zero tbsp suffix avoided
  assert.equal(formatPracticalBreakdown(124, 240), "½ cup");
  assert.equal(formatPracticalBreakdown(245, 240), "1 cup");
  assert.equal(formatPracticalBreakdown(92, 180), "½ cup");

  // Overflow promoted cleanly on 180 ml Gō (quarter cup = 45 ml = exactly 3 tbsp)
  assert.equal(formatPracticalBreakdown(42, 180), "¼ cup");
  assert.equal(formatPracticalBreakdown(86, 180), "½ cup");
  assert.equal(formatPracticalBreakdown(132, 180), "¾ cup");
  assert.equal(formatPracticalBreakdown(175, 180), "1 cup");
  assert.equal(formatPracticalBreakdown(220, 180), "1¼ cups");

  // Overflow promoted cleanly on 240 ml US (quarter cup = 60 ml = exactly 4 tbsp)
  assert.equal(formatPracticalBreakdown(55, 240), "¼ cup");
  assert.equal(formatPracticalBreakdown(115, 240), "½ cup");
  assert.equal(formatPracticalBreakdown(176, 240), "¾ cup");
  assert.equal(formatPracticalBreakdown(235, 240), "1 cup");

  // Overflow promoted cleanly on 200 ml Tea (quarter cup = 50 ml)
  assert.equal(formatPracticalBreakdown(48, 200), "¼ cup");
  assert.equal(formatPracticalBreakdown(98, 200), "½ cup");
  assert.equal(formatPracticalBreakdown(148, 200), "¾ cup"); // 100 + 45 = 145 < 150 -> let's check sweep below!
});

test("exhaustive sweep guarantees no malformed cup+tbsp strings across all cup standards", () => {
  for (const cupMl of [240, 200, 180]) {
    const quarterMl = cupMl / 4;
    for (let ml = 1; ml <= cupMl * 10; ml += 1) {
      const out = formatPracticalBreakdown(ml, cupMl);
      assert.ok(out.length > 0, `empty output for ${ml}ml on ${cupMl}ml cup`);
      assert.ok(!/^0\s+cups?\b/i.test(out), `got leading zero cups: "${out}" (${ml}ml/${cupMl}ml)`);
      assert.ok(!/\+\s*0\s+tbsp\b/i.test(out), `got trailing 0 tbsp: "${out}" (${ml}ml/${cupMl}ml)`);
      const match = out.match(/\+\s*(\d+)\s+tbsp$/);
      if (match) {
        const tbsp = Number(match[1]);
        assert.ok(tbsp >= 1, `tbsp < 1 in "${out}"`);
        assert.ok(
          tbsp * 15 < quarterMl,
          `tbsp overflow (${tbsp} tbsp = ${tbsp * 15}ml >= quarter ${quarterMl}ml) in "${out}" (${ml}ml/${cupMl}ml)`
        );
      }
    }
  }
});

test("formatCupUnit uses singular cup for positive amounts up to 1 and plural otherwise", () => {
  assert.equal(formatCupUnit(0), "cups");
  assert.equal(formatCupUnit(0.5), "cup");
  assert.equal(formatCupUnit(1), "cup");
  assert.equal(formatCupUnit(1.5), "cups");
  assert.equal(formatCupUnit(2), "cups");
  assert.equal(formatCupUnit(8), "cups");
});

test("formatDryGrainCups formats half-cups with Unicode fractions matching Water Needed", () => {
  assert.deepEqual(formatDryGrainCups(0.5), { value: "½", unit: "cup", text: "½ cup" });
  assert.deepEqual(formatDryGrainCups(1), { value: "1", unit: "cup", text: "1 cup" });
  assert.deepEqual(formatDryGrainCups(1.5), { value: "1½", unit: "cups", text: "1½ cups" });
  assert.deepEqual(formatDryGrainCups(2), { value: "2", unit: "cups", text: "2 cups" });
  assert.deepEqual(formatDryGrainCups(2.5), { value: "2½", unit: "cups", text: "2½ cups" });
  assert.deepEqual(formatDryGrainCups(3.5), { value: "3½", unit: "cups", text: "3½ cups" });
  assert.deepEqual(formatDryGrainCups(4.5), { value: "4½", unit: "cups", text: "4½ cups" });
  assert.deepEqual(formatDryGrainCups(8), { value: "8", unit: "cups", text: "8 cups" });
});

test("formatCupTbspEquivalent converts 240, 200, and 180 ml cup standards to 15 ml tablespoons", () => {
  assert.equal(formatCupTbspEquivalent(240), "16 tbsp");
  assert.equal(formatCupTbspEquivalent(200), "≈ 13⅓ tbsp");
  assert.equal(formatCupTbspEquivalent(180), "12 tbsp");
  assert.equal(formatCupTbspEquivalent(0), "");
});

test("200 ml and 180 ml non-clean ratios produce accurate cup + tbsp readings", () => {
  // 200 ml Tea cup: 1.5 * 1.1 = 1.65 cups = 330 ml -> 1½ cups (300 ml) + 2 tbsp (30 ml)
  const tea = formatWaterMeasurement(1.65, 200);
  assert.equal(tea.mode, "ml");
  assert.equal(tea.heroValue, "330");
  assert.equal(tea.secondaryText, "1½ cups + 2 tbsp");
  assert.equal(tea.copyText, "330 ml (1½ cups + 2 tbsp)");

  // 180 ml Gō cup: 1.5 * 1.1 = 1.65 cups = 297 ml -> 1½ cups (270 ml) + 2 tbsp (30 ml)
  const go = formatWaterMeasurement(1.65, 180);
  assert.equal(go.mode, "ml");
  assert.equal(go.heroValue, "297");
  assert.equal(go.secondaryText, "1½ cups + 2 tbsp");
  assert.equal(go.copyText, "297 ml (1½ cups + 2 tbsp)");

  // 180 ml Gō cup: 1.2 cups = 216 ml -> 1¼ cups (225 ml is closer than 180 + 30 = 210? |216-225|=9, |216-210|=6 -> 1 cup + 2 tbsp)
  const go12 = formatWaterMeasurement(1.2, 180);
  assert.equal(go12.mode, "ml");
  assert.equal(go12.heroValue, "216");
  assert.equal(go12.secondaryText, "1 cup + 2 tbsp");
});

test("computeDryGrainFillRatio increases monotonically from 0.5 to 8 cups and clamps bounds", () => {
  const steps = [0.5, 1, 2, 4, 6, 8];
  const values = steps.map((c) => computeDryGrainFillRatio(c));

  assert.ok(Math.abs(values[0] - 0.18) < 1e-6);
  assert.ok(Math.abs(values[values.length - 1] - 1) < 1e-6);
  for (let i = 1; i < values.length; i += 1) {
    assert.ok(
      values[i] - values[i - 1] > 0.08,
      `expected visible step between ${steps[i - 1]} (${values[i - 1]}) and ${steps[i]} (${values[i]})`
    );
  }
  assert.equal(computeDryGrainFillRatio(0.1), values[0]);
  assert.equal(computeDryGrainFillRatio(12), values[values.length - 1]);
  assert.ok(Math.abs(computeDryGrainFillRatio(NaN) - computeDryGrainFillRatio(1)) < 1e-6);
});

test("computeWaterJarFillRatio increases monotonically across 0.5..24 cups and clamps below rim", () => {
  const grainSteps = [0.5, 1, 2, 4, 6, 8];
  const grainWaterValues = grainSteps.map((c) => computeWaterJarFillRatio(c * 2));
  for (let i = 1; i < grainWaterValues.length; i += 1) {
    assert.ok(
      grainWaterValues[i] > grainWaterValues[i - 1],
      `expected monotonic rise for ${grainSteps[i - 1] * 2} -> ${grainSteps[i] * 2} cups water`
    );
  }

  const jarSteps = [0.5, 1, 2, 4, 6, 8, 12, 16, 20, 24];
  const values = jarSteps.map((c) => computeWaterJarFillRatio(c));
  assert.ok(Math.abs(values[0] - 0.15) < 1e-6);
  assert.ok(Math.abs(values[values.length - 1] - 0.96) < 1e-6);
  for (let i = 1; i < values.length; i += 1) {
    assert.ok(values[i] > values[i - 1], `expected ${jarSteps[i]} > ${jarSteps[i - 1]}`);
  }
  // 8, 12, and 16 cups of water must be clearly distinct
  assert.ok(computeWaterJarFillRatio(12) - computeWaterJarFillRatio(8) > 0.1);
  assert.ok(computeWaterJarFillRatio(16) - computeWaterJarFillRatio(12) > 0.08);
  // Clamping below rim for > 24 cups and lower bound for < 0.5
  assert.equal(computeWaterJarFillRatio(0.1), values[0]);
  assert.equal(computeWaterJarFillRatio(32), values[values.length - 1]);
  assert.ok(Math.abs(computeWaterJarFillRatio(NaN) - computeWaterJarFillRatio(2)) < 1e-6);
});
