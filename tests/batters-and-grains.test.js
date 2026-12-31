const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const rootDir = path.resolve(__dirname, "..");
const grainsData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/grains.json"), "utf8"));
const battersData = JSON.parse(fs.readFileSync(path.join(rootDir, "data/batters.json"), "utf8"));
const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
const swSource = fs.readFileSync(path.join(rootDir, "sw.js"), "utf8");
const measurements = require(path.join(rootDir, "measurements.js"));

test("data/grains.json has 26 unique varieties passing schema, density, nutrition, and 4-vessel checks", () => {
  assert.equal(grainsData.grains.length, 26);

  const vesselIds = ["pressure_cooker", "rice_cooker", "instant_pot", "open_pot"];
  const seenIds = new Set();

  for (const grain of grainsData.grains) {
    assert.ok(grain.id && typeof grain.id === "string", "Missing grain.id");
    assert.equal(seenIds.has(grain.id), false, `Duplicate grain id: ${grain.id}`);
    seenIds.add(grain.id);

    assert.ok(grain.name && grain.region && grain.category, `${grain.id} missing core metadata`);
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

  const requiredNewIds = [
    "sona-masoori-rice",
    "ponni-boiled-rice",
    "kerala-red-matta-rice",
    "foxtail-millet",
    "little-millet",
    "quinoa",
    "rolled-oats",
    "whole-green-moong-sabut",
    "kala-chana",
    "lobia"
  ];
  for (const id of requiredNewIds) {
    assert.ok(seenIds.has(id), `Expected new variety id ${id} in data/grains.json`);
  }

  // Verify safety/caution notes on specific varieties
  assert.match(grainsData.grains.find((g) => g.id === "kerala-red-matta-rice").safetyNote, /50%/);
  assert.match(grainsData.grains.find((g) => g.id === "quinoa").safetyNote, /saponins/i);
  assert.match(grainsData.grains.find((g) => g.id === "kala-chana").safetyNote, /overnight soak/i);
});

test("data/batters.json has 5 profiles scaling accurately across cups, standards, grinder toggles, and room temps", () => {
  assert.equal(battersData.batters.length, 5);
  assert.ok(Array.isArray(battersData.meta.fermentationTips) && battersData.meta.fermentationTips.length >= 3);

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

  // Room temperature bands for Crispy Dosa & Ragi Dosa
  const dosa = battersData.batters.find((b) => b.id === "crispy-dosa");
  assert.equal(measurements.computeBatterBatch({ batter: dosa, roomTemp: "warm" }).fermentHours, 7);
  assert.equal(measurements.computeBatterBatch({ batter: dosa, roomTemp: "mild" }).fermentHours, 11);
  assert.equal(measurements.computeBatterBatch({ batter: dosa, roomTemp: "cool" }).fermentHours, 16);

  const ragi = battersData.batters.find((b) => b.id === "ragi-millet-dosa");
  assert.equal(measurements.computeBatterBatch({ batter: ragi, roomTemp: "warm" }).fermentHours, 9);
  assert.equal(measurements.computeBatterBatch({ batter: ragi, roomTemp: "mild" }).fermentHours, 13);
  assert.equal(measurements.computeBatterBatch({ batter: ragi, roomTemp: "cool" }).fermentHours, 18);

  // Unfermented batters use Rest / Fresh
  const adai = battersData.batters.find((b) => b.id === "adai");
  const adaiBatch = measurements.computeBatterBatch({ batter: adai, totalCups: 2.5, cupMl: 200 });
  assert.equal(adaiBatch.fermented, false);
  assert.equal(adaiBatch.finalStageMinutes, 30);
  assert.deepEqual(adaiBatch.stageLabels, ["Soak", "Grind", "Rest"]);

  const pesarattu = battersData.batters.find((b) => b.id === "pesarattu");
  const pesarattuBatch = measurements.computeBatterBatch({ batter: pesarattu, totalCups: 2, cupMl: 180 });
  assert.equal(pesarattuBatch.fermented, false);
  assert.equal(pesarattuBatch.finalStageMinutes, 0);
  assert.equal(pesarattuBatch.soakMinutes, 270);
});

test("Offline SW precache and Cook/Batter toggle wiring are in place", () => {
  assert.match(swSource, /"\.\/data\/batters\.json"/);
  assert.match(indexHtml, /id="appModeToggle"/);
  assert.match(indexHtml, /id="appModeCookBtn"/);
  assert.match(indexHtml, /id="appModeBatterBtn"/);
  assert.match(indexHtml, /id="batterSelectorCard"/);
  assert.match(indexHtml, /id="batterResultsPanel"/);
});
