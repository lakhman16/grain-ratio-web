const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const defaultAndroidDir = path.join(rootDir, "android");

const MIN_TEXT_ZOOM = 90;
const MAX_TEXT_ZOOM = 120;

const JAVA_IMPORTS = [
  "import android.content.res.Configuration;",
  "import android.os.Bundle;",
  "import android.webkit.WebView;",
  "import com.getcapacitor.Bridge;",
];

const KT_IMPORTS = [
  "import android.content.res.Configuration",
  "import android.os.Bundle",
];

function patchAndroidManifest(xml) {
  const activityRegex = /<activity\b([\s\S]*?)(?:\/>|>)/g;
  let match;
  let targetMatch = null;
  let fallbackMatch = null;

  while ((match = activityRegex.exec(xml)) !== null) {
    if (!fallbackMatch) fallbackMatch = match;
    if (/android:name\s*=\s*["'][^"']*MainActivity["']/.test(match[1])) {
      targetMatch = match;
      break;
    }
  }

  const chosen = targetMatch || fallbackMatch;
  if (!chosen) {
    throw new Error(
      "Could not locate main <activity> element in android/app/src/main/AndroidManifest.xml."
    );
  }

  const fullTag = chosen[0];
  const attrs = chosen[1];
  const configAttrPattern = /(android:configChanges\s*=\s*["'])([^"']*)(["'])/;

  let updatedTag;
  if (configAttrPattern.test(attrs)) {
    updatedTag = fullTag.replace(
      configAttrPattern,
      (_m, prefix, existingValue, suffix) => {
        const flags = existingValue
          .split("|")
          .map((flag) => flag.trim())
          .filter(Boolean);
        if (!flags.includes("fontScale")) {
          flags.push("fontScale");
        }
        return `${prefix}${flags.join("|")}${suffix}`;
      }
    );
  } else {
    const defaultFlags =
      "orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation|density|fontScale";
    const insertAttr = ` android:configChanges="${defaultFlags}"`;
    if (fullTag.endsWith("/>")) {
      updatedTag = `${fullTag.slice(0, -2)}${insertAttr} />`;
    } else {
      updatedTag = `${fullTag.slice(0, -1)}${insertAttr}>`;
    }
  }

  if (updatedTag === fullTag) {
    return xml;
  }

  return (
    xml.slice(0, chosen.index) +
    updatedTag +
    xml.slice(chosen.index + fullTag.length)
  );
}

function ensureImports(source, imports) {
  const missing = imports.filter((line) => !source.includes(line));
  if (missing.length === 0) return source;

  const importBlockPattern = /^(import\s+[^\r\n]+[\r\n]+)+/m;
  if (importBlockPattern.test(source)) {
    return source.replace(importBlockPattern, (block) => `${block}${missing.join("\n")}\n`);
  }

  const packagePattern = /^(package\s+[^\r\n]+[\r\n]+)/m;
  if (packagePattern.test(source)) {
    return source.replace(packagePattern, (pkg) => `${pkg}\n${missing.join("\n")}\n`);
  }

  return `${missing.join("\n")}\n\n${source}`;
}

function patchMainActivityJava(source) {
  if (/void\s+applySafeTextZoom\s*\(/.test(source)) {
    return source;
  }

  let updated = ensureImports(source, JAVA_IMPORTS);

  const classOpenMatch = updated.match(
    /public\s+class\s+MainActivity\s+extends\s+[^{]+\{/
  );
  if (!classOpenMatch) {
    throw new Error(
      "Could not locate `public class MainActivity extends ... {` in MainActivity.java."
    );
  }

  const hasOnCreate = /\bvoid\s+onCreate\s*\(\s*Bundle\b/.test(updated);
  const hasOnResume = /\bvoid\s+onResume\s*\(\s*\)/.test(updated);
  const hasOnConfigChanged = /\bvoid\s+onConfigurationChanged\s*\(\s*Configuration\b/.test(
    updated
  );

  const snippets = [];

  if (!hasOnCreate) {
    snippets.push(
      [
        "    @Override",
        "    public void onCreate(Bundle savedInstanceState) {",
        "        super.onCreate(savedInstanceState);",
        "        applySafeTextZoom();",
        "    }",
      ].join("\n")
    );
  }

  if (!hasOnResume) {
    snippets.push(
      [
        "    @Override",
        "    public void onResume() {",
        "        super.onResume();",
        "        applySafeTextZoom();",
        "    }",
      ].join("\n")
    );
  }

  if (!hasOnConfigChanged) {
    snippets.push(
      [
        "    @Override",
        "    public void onConfigurationChanged(Configuration newConfig) {",
        "        super.onConfigurationChanged(newConfig);",
        "        applySafeTextZoom();",
        "    }",
      ].join("\n")
    );
  }

  snippets.push(
    [
      "    private void applySafeTextZoom() {",
      "        Bridge bridge = getBridge();",
      "        if (bridge == null) {",
      "            return;",
      "        }",
      "        WebView webView = bridge.getWebView();",
      "        if (webView == null) {",
      "            return;",
      "        }",
      "        int rawZoom = Math.round(getResources().getConfiguration().fontScale * 100f);",
      `        int clampedZoom = Math.max(${MIN_TEXT_ZOOM}, Math.min(${MAX_TEXT_ZOOM}, rawZoom));`,
      "        webView.post(() -> webView.getSettings().setTextZoom(clampedZoom));",
      "    }",
    ].join("\n")
  );

  // If lifecycle methods already existed, inject applySafeTextZoom(); right after super.<method>(...);
  if (hasOnCreate) {
    updated = updated.replace(
      /(super\.onCreate\s*\([^)]*\)\s*;)/,
      "$1\n        applySafeTextZoom();"
    );
  }
  if (hasOnResume) {
    updated = updated.replace(
      /(super\.onResume\s*\(\s*\)\s*;)/,
      "$1\n        applySafeTextZoom();"
    );
  }
  if (hasOnConfigChanged) {
    updated = updated.replace(
      /(super\.onConfigurationChanged\s*\([^)]*\)\s*;)/,
      "$1\n        applySafeTextZoom();"
    );
  }

  const lastCloseBrace = updated.lastIndexOf("}");
  if (lastCloseBrace === -1) {
    throw new Error("Could not locate closing brace of MainActivity.java.");
  }

  const before = updated.slice(0, lastCloseBrace).replace(/\s*$/, "");
  return `${before}\n\n${snippets.join("\n\n")}\n}\n`;
}

function patchMainActivityKotlin(source) {
  if (/fun\s+applySafeTextZoom\s*\(/.test(source)) {
    return source;
  }

  let updated = ensureImports(source, KT_IMPORTS);

  const classMatch = updated.match(/(class\s+MainActivity\b[^\r\n{]*)(\{)?/);
  if (!classMatch) {
    throw new Error(
      "Could not locate `class MainActivity ...` in MainActivity.kt."
    );
  }
  const hasBraces = Boolean(classMatch[2]);

  const hasOnCreate = /\bfun\s+onCreate\s*\(\s*savedInstanceState\s*:\s*Bundle\?/.test(
    updated
  );
  const hasOnResume = /\bfun\s+onResume\s*\(\s*\)/.test(updated);
  const hasOnConfigChanged = /\bfun\s+onConfigurationChanged\s*\(\s*\w+\s*:\s*Configuration/.test(
    updated
  );

  const snippets = [];

  if (!hasOnCreate) {
    snippets.push(
      [
        "    override fun onCreate(savedInstanceState: Bundle?) {",
        "        super.onCreate(savedInstanceState)",
        "        applySafeTextZoom()",
        "    }",
      ].join("\n")
    );
  }

  if (!hasOnResume) {
    snippets.push(
      [
        "    override fun onResume() {",
        "        super.onResume()",
        "        applySafeTextZoom()",
        "    }",
      ].join("\n")
    );
  }

  if (!hasOnConfigChanged) {
    snippets.push(
      [
        "    override fun onConfigurationChanged(newConfig: Configuration) {",
        "        super.onConfigurationChanged(newConfig)",
        "        applySafeTextZoom()",
        "    }",
      ].join("\n")
    );
  }

  snippets.push(
    [
      "    private fun applySafeTextZoom() {",
      "        val currentBridge = bridge ?: return",
      "        val webView = currentBridge.webView ?: return",
      "        val rawZoom = Math.round(resources.configuration.fontScale * 100f)",
      `        val clampedZoom = rawZoom.coerceIn(${MIN_TEXT_ZOOM}, ${MAX_TEXT_ZOOM})`,
      "        webView.post { webView.settings.textZoom = clampedZoom }",
      "    }",
    ].join("\n")
  );

  if (hasOnCreate) {
    updated = updated.replace(
      /(super\.onCreate\s*\([^)]*\))/,
      "$1\n        applySafeTextZoom()"
    );
  }
  if (hasOnResume) {
    updated = updated.replace(
      /(super\.onResume\s*\(\s*\))/,
      "$1\n        applySafeTextZoom()"
    );
  }
  if (hasOnConfigChanged) {
    updated = updated.replace(
      /(super\.onConfigurationChanged\s*\([^)]*\))/,
      "$1\n        applySafeTextZoom()"
    );
  }

  if (!hasBraces) {
    const start = classMatch.index;
    const end = start + classMatch[0].length;
    const header = classMatch[1].trimEnd();
    return `${updated.slice(0, start)}${header} {\n${snippets.join("\n\n")}\n}${updated.slice(end)}`;
  }

  const lastCloseBrace = updated.lastIndexOf("}");
  if (lastCloseBrace === -1) {
    throw new Error("Could not locate closing brace of MainActivity.kt.");
  }

  const before = updated.slice(0, lastCloseBrace).replace(/\s*$/, "");
  return `${before}\n\n${snippets.join("\n\n")}\n}\n`;
}

function findMainActivityFile(appSrcMainDir) {
  for (const langDir of ["java", "kotlin"]) {
    const baseDir = path.join(appSrcMainDir, langDir);
    if (!fs.existsSync(baseDir)) continue;

    const stack = [baseDir];
    while (stack.length > 0) {
      const current = stack.pop();
      const entries = fs.readdirSync(current, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(fullPath);
        } else if (
          entry.name === "MainActivity.java" ||
          entry.name === "MainActivity.kt"
        ) {
          return fullPath;
        }
      }
    }
  }
  return null;
}

function configureAndroidWebView(androidDir = defaultAndroidDir) {
  const appSrcMainDir = path.join(androidDir, "app/src/main");
  const manifestPath = path.join(appSrcMainDir, "AndroidManifest.xml");

  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `Missing ${manifestPath}. Run \`npx cap add android && npx cap sync android\` first.`
    );
  }

  const currentManifest = fs.readFileSync(manifestPath, "utf8");
  const updatedManifest = patchAndroidManifest(currentManifest);
  if (updatedManifest !== currentManifest) {
    fs.writeFileSync(manifestPath, updatedManifest, "utf8");
    console.log("Added fontScale to android:configChanges in AndroidManifest.xml.");
  } else {
    console.log("AndroidManifest.xml already includes fontScale in android:configChanges.");
  }

  const mainActivityPath = findMainActivityFile(appSrcMainDir);
  if (!mainActivityPath) {
    throw new Error(
      `Could not locate MainActivity.java or MainActivity.kt under ${appSrcMainDir}.`
    );
  }

  const currentActivity = fs.readFileSync(mainActivityPath, "utf8");
  const updatedActivity = mainActivityPath.endsWith(".kt")
    ? patchMainActivityKotlin(currentActivity)
    : patchMainActivityJava(currentActivity);

  if (updatedActivity !== currentActivity) {
    fs.writeFileSync(mainActivityPath, updatedActivity, "utf8");
    console.log(
      `Configured applySafeTextZoom() (${MIN_TEXT_ZOOM}-${MAX_TEXT_ZOOM}%) in ${path.relative(
        androidDir,
        mainActivityPath
      )}.`
    );
  } else {
    console.log(
      `${path.relative(androidDir, mainActivityPath)} already applies safe WebView textZoom.`
    );
  }
}

if (require.main === module) {
  configureAndroidWebView(defaultAndroidDir);
}

module.exports = {
  MIN_TEXT_ZOOM,
  MAX_TEXT_ZOOM,
  patchAndroidManifest,
  patchMainActivityJava,
  patchMainActivityKotlin,
  configureAndroidWebView,
};
