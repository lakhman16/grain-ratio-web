const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "www");

const assets = [
  "index.html",
  "styles.css",
  "measurements.js",
  "whistle-detector.js",
  "app.js",
  "manifest.json",
  "sw.js",
  "data",
  "icons",
  "assets",
];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const entry of assets) {
  const src = path.join(rootDir, entry);
  const dest = path.join(outDir, entry);

  if (!fs.existsSync(src)) {
    console.warn(`Skipping missing asset: ${entry}`);
    continue;
  }

  fs.cpSync(src, dest, { recursive: true });
}

console.log(`Copied ${assets.length} web assets to ${path.relative(rootDir, outDir)}/`);
