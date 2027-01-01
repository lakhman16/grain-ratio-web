const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const defaultAndroidDir = path.join(rootDir, "android");
const EXPECTED_APP_NAME = "GrainCue";

function findMatchingBrace(source, openIndex) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "\\") i++;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === "\\") i++;
      else if (ch === '"') inDouble = false;
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
    } else if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findBlock(source, name, searchFrom = 0) {
  const pattern = new RegExp(`\\b${name}\\s*\\{`, "g");
  pattern.lastIndex = searchFrom;
  const match = pattern.exec(source);
  if (!match) return null;
  const openIndex = match.index + match[0].length - 1;
  const closeIndex = findMatchingBrace(source, openIndex);
  if (closeIndex === -1) return null;
  return { openIndex, closeIndex };
}

function patchAppBuildGradle(source, options = {}) {
  let updated = source;

  const signingBlock = [
    "    signingConfigs {",
    "        release {",
    "            def keystorePath = System.getenv('KEYSTORE_PATH')",
    "            def keystorePassword = System.getenv('KEYSTORE_PASSWORD')",
    "            def keyAliasEnv = System.getenv('KEY_ALIAS')",
    "            def keyPasswordEnv = System.getenv('KEY_PASSWORD')",
    "            if (keystorePath && keystorePassword && keyAliasEnv && keyPasswordEnv) {",
    "                storeFile file(keystorePath)",
    "                storePassword keystorePassword",
    "                keyAlias keyAliasEnv",
    "                keyPassword keyPasswordEnv",
    "            }",
    "        }",
    "    }",
  ].join("\n");

  const hasReleaseSigningConfig =
    /signingConfigs\s*\{[\s\S]*?release\s*\{[\s\S]*?KEYSTORE_PATH[\s\S]*?\}/.test(
      updated
    );

  if (!hasReleaseSigningConfig) {
    const buildTypesPattern = /^([ \t]*)buildTypes\s*\{/m;
    if (!buildTypesPattern.test(updated)) {
      throw new Error(
        "Could not locate `buildTypes {` block in android/app/build.gradle."
      );
    }
    updated = updated.replace(
      buildTypesPattern,
      `${signingBlock}\n$1buildTypes {`
    );
  }

  // Ensure release buildType attaches signingConfig only when keystore env vars are provided
  // and keeps minification/resource shrinking disabled for Capacitor WebView safety.
  const buildTypesBlock = findBlock(updated, "buildTypes");
  if (!buildTypesBlock) {
    throw new Error(
      "Could not locate `buildTypes { ... }` block in android/app/build.gradle."
    );
  }
  const releaseBlock = findBlock(updated, "release", buildTypesBlock.openIndex + 1);
  if (!releaseBlock || releaseBlock.closeIndex > buildTypesBlock.closeIndex) {
    throw new Error(
      "Could not locate `buildTypes { release { ... } }` block in android/app/build.gradle."
    );
  }

  const beforeBody = updated.slice(0, releaseBlock.openIndex + 1);
  let nextBody = updated.slice(releaseBlock.openIndex + 1, releaseBlock.closeIndex);
  const afterBody = updated.slice(releaseBlock.closeIndex);

  if (!/signingConfig\s+signingConfigs\.release/.test(nextBody)) {
    nextBody =
      `\n            if (signingConfigs.release.storeFile != null) {\n` +
      `                signingConfig signingConfigs.release\n` +
      `            }` +
      nextBody;
  }

  if (/minifyEnabled\s+true/.test(nextBody)) {
    nextBody = nextBody.replace(/minifyEnabled\s+true/, "minifyEnabled false");
  } else if (!/minifyEnabled\s+false/.test(nextBody)) {
    nextBody += "    minifyEnabled false\n        ";
  }

  if (/shrinkResources\s+true/.test(nextBody)) {
    nextBody = nextBody.replace(
      /shrinkResources\s+true/,
      "shrinkResources false"
    );
  } else if (!/shrinkResources\s+false/.test(nextBody)) {
    nextBody = nextBody.replace(
      /(minifyEnabled\s+false)/,
      "$1\n            shrinkResources false"
    );
  }

  updated = beforeBody + nextBody + afterBody;

  if (options.versionName) {
    const cleanVersionName = String(options.versionName)
      .trim()
      .replace(/^v(?=\d)/, "");
    if (!cleanVersionName) {
      throw new Error("APP_VERSION_NAME must not be empty when set.");
    }
    if (!/versionName\s+["'][^"']*["']/.test(updated)) {
      throw new Error(
        "Could not locate `versionName` in android/app/build.gradle."
      );
    }
    updated = updated.replace(
      /versionName\s+["'][^"']*["']/,
      `versionName "${cleanVersionName}"`
    );
  }

  if (options.versionCode !== undefined && options.versionCode !== "") {
    const code = Number.parseInt(String(options.versionCode), 10);
    if (!Number.isInteger(code) || code <= 0) {
      throw new Error(
        `APP_VERSION_CODE must be a positive integer, got: ${options.versionCode}`
      );
    }
    if (!/versionCode\s+\d+/.test(updated)) {
      throw new Error(
        "Could not locate `versionCode` in android/app/build.gradle."
      );
    }
    updated = updated.replace(/versionCode\s+\d+/, `versionCode ${code}`);
  }

  return updated;
}

function verifyAppStringsXml(xml, expectedName = EXPECTED_APP_NAME) {
  const appNameMatch = xml.match(
    /<string\s+name=["']app_name["']\s*>([^<]*)<\/string>/
  );
  if (!appNameMatch) {
    throw new Error("Missing `<string name=\"app_name\">` in strings.xml.");
  }
  if (appNameMatch[1].trim() !== expectedName) {
    throw new Error(
      `Expected app_name to be "${expectedName}", found "${appNameMatch[1].trim()}".`
    );
  }

  const titleMatch = xml.match(
    /<string\s+name=["']title_activity_main["']\s*>([^<]*)<\/string>/
  );
  if (titleMatch && titleMatch[1].trim() !== expectedName) {
    throw new Error(
      `Expected title_activity_main to be "${expectedName}", found "${titleMatch[1].trim()}".`
    );
  }
}

function patchAndroidManifest(xml) {
  let updated = xml;

  if (!/<manifest\b/.test(updated)) {
    throw new Error("Could not locate `<manifest>` element in AndroidManifest.xml.");
  }

  // Ensure xmlns:tools is declared on <manifest> so tools:node="remove" is valid.
  if (!/xmlns:tools\s*=/.test(updated)) {
    updated = updated.replace(
      /<manifest\b/,
      '<manifest xmlns:tools="http://schemas.android.com/tools"'
    );
  }

  // Remove any plain INTERNET permission declaration (without tools:node="remove").
  updated = updated.replace(
    /^[ \t]*<uses-permission\b(?![^>]*tools:node\s*=\s*["']remove["'])[^>]*android:name\s*=\s*["']android\.permission\.INTERNET["'][^>]*\/>\s*\r?\n?/gm,
    ""
  );

  const permissionsToAdd = [];
  if (
    !/<uses-permission\b[^>]*android:name\s*=\s*["']android\.permission\.RECORD_AUDIO["'][^>]*\/>/.test(
      updated
    )
  ) {
    permissionsToAdd.push(
      '    <uses-permission android:name="android.permission.RECORD_AUDIO" />'
    );
  }
  if (
    !/<uses-permission\b[^>]*android:name\s*=\s*["']android\.permission\.INTERNET["'][^>]*tools:node\s*=\s*["']remove["'][^>]*\/>/.test(
      updated
    ) &&
    !/<uses-permission\b[^>]*tools:node\s*=\s*["']remove["'][^>]*android:name\s*=\s*["']android\.permission\.INTERNET["'][^>]*\/>/.test(
      updated
    )
  ) {
    permissionsToAdd.push(
      '    <uses-permission android:name="android.permission.INTERNET" tools:node="remove" />'
    );
  }

  if (permissionsToAdd.length > 0) {
    if (!/<\/manifest>/.test(updated)) {
      throw new Error("Could not locate closing `</manifest>` tag in AndroidManifest.xml.");
    }
    const block = `\n${permissionsToAdd.join("\n")}\n`;
    updated = updated.replace(/<\/manifest>/, `${block}</manifest>`);
  }

  // Ensure MainActivity uses adjustResize so bottom-sheet inputs stay above the Android keyboard.
  updated = updated.replace(
    /<activity\b[^>]*android:name\s*=\s*["'][^"']*MainActivity["'][^>]*>/,
    (activityTag) => {
      if (/android:windowSoftInputMode\s*=\s*["'][^"']*["']/.test(activityTag)) {
        return activityTag.replace(
          /android:windowSoftInputMode\s*=\s*["'][^"']*["']/,
          'android:windowSoftInputMode="adjustResize"'
        );
      }
      return activityTag.replace(
        />$/,
        '\n            android:windowSoftInputMode="adjustResize">'
      );
    }
  );

  return updated;
}

const MAIN_ACTIVITY_MARKER = "GrainCue: audio capture WebView permission bridge";

function patchMainActivityJava(source) {
  if (source.includes(MAIN_ACTIVITY_MARKER)) {
    return source;
  }

  const pkgMatch = source.match(/^\s*package\s+([a-zA-Z0-9_.]+)\s*;/m);
  if (!pkgMatch) {
    throw new Error("Could not locate `package ...;` declaration in MainActivity.java.");
  }
  const packageName = pkgMatch[1];

  return `package ${packageName};

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    // ${MAIN_ACTIVITY_MARKER}
    private static final int REQUEST_RECORD_AUDIO_PERMISSION = 4101;
    private PermissionRequest pendingAudioPermissionRequest = null;
    private boolean audioBridgeInstalled = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installAudioPermissionBridge();
    }

    @Override
    public void onStart() {
        super.onStart();
        installAudioPermissionBridge();
    }

    private void installAudioPermissionBridge() {
        if (audioBridgeInstalled || getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        audioBridgeInstalled = true;
        getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!handleAudioPermissionRequest(request)) {
                        super.onPermissionRequest(request);
                    }
                });
            }

            @Override
            public void onPermissionRequestCanceled(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (pendingAudioPermissionRequest == request) {
                        pendingAudioPermissionRequest = null;
                    }
                    super.onPermissionRequestCanceled(request);
                });
            }
        });
    }

    private boolean handleAudioPermissionRequest(final PermissionRequest request) {
        boolean wantsAudio = false;
        String[] resources = request.getResources();
        if (resources != null) {
            for (String res : resources) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                    wantsAudio = true;
                    break;
                }
            }
        }
        if (!wantsAudio) {
            return false;
        }

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
            try {
                request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            } catch (IllegalStateException ignored) {
                // Request was already settled or cancelled by WebView.
            }
            return true;
        }

        if (pendingAudioPermissionRequest != null && pendingAudioPermissionRequest != request) {
            try {
                pendingAudioPermissionRequest.deny();
            } catch (IllegalStateException ignored) {
                // Ignore stale WebView request.
            }
        }
        pendingAudioPermissionRequest = request;
        ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.RECORD_AUDIO },
                REQUEST_RECORD_AUDIO_PERMISSION
        );
        return true;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_RECORD_AUDIO_PERMISSION) {
            return;
        }
        final PermissionRequest pending = pendingAudioPermissionRequest;
        pendingAudioPermissionRequest = null;
        if (pending == null) {
            return;
        }
        boolean granted = grantResults != null
                && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        try {
            if (granted) {
                pending.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            } else {
                pending.deny();
            }
        } catch (IllegalStateException ignored) {
            // Request was already settled or cancelled by WebView.
        }
    }
}
`;
}

function findAllMainActivities(appDir) {
  const srcRoot = path.join(appDir, "src");
  if (!fs.existsSync(srcRoot)) return [];
  const results = [];
  const stack = [srcRoot];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (
        entry.isFile() &&
        (entry.name === "MainActivity.java" || entry.name === "MainActivity.kt")
      ) {
        results.push(full);
      }
    }
  }
  return results.sort();
}

function findMainActivityPath(appDir) {
  const all = findAllMainActivities(appDir);
  if (all.length === 0) return null;
  const preferred = path.join(appDir, "src/main/java/com/lakhman16/grainratio/MainActivity.java");
  if (all.includes(preferred)) return preferred;
  const mainJava = all.find(
    (p) => p.includes(`${path.sep}src${path.sep}main${path.sep}`) && p.endsWith(".java")
  );
  if (mainJava) return mainJava;
  return all[0];
}

function extractJavaPackage(source) {
  const m = source.match(/^\s*package\s+([a-zA-Z0-9_.]+)\s*;/m);
  return m ? m[1] : "(unknown)";
}

function verifyPatchedAudioFiles({ manifestXml, activityJava, activityPath }) {
  if (!/<uses-permission\b[^>]*android:name\s*=\s*["']android\.permission\.RECORD_AUDIO["'][^>]*\/>/.test(manifestXml)) {
    throw new Error("Verification failed: AndroidManifest.xml is missing RECORD_AUDIO permission.");
  }
  if (
    !/<uses-permission\b[^>]*android:name\s*=\s*["']android\.permission\.INTERNET["'][^>]*tools:node\s*=\s*["']remove["'][^>]*\/>/.test(
      manifestXml
    ) &&
    !/<uses-permission\b[^>]*tools:node\s*=\s*["']remove["'][^>]*android:name\s*=\s*["']android\.permission\.INTERNET["'][^>]*\/>/.test(
      manifestXml
    )
  ) {
    throw new Error('Verification failed: AndroidManifest.xml is missing INTERNET tools:node="remove".');
  }
  if (!activityJava.includes("RESOURCE_AUDIO_CAPTURE")) {
    throw new Error(`Verification failed: ${activityPath} is missing RESOURCE_AUDIO_CAPTURE handler.`);
  }
  if (!activityJava.includes("BridgeWebChromeClient")) {
    throw new Error(`Verification failed: ${activityPath} is missing BridgeWebChromeClient override.`);
  }
  if (!activityJava.includes("onRequestPermissionsResult")) {
    throw new Error(`Verification failed: ${activityPath} is missing onRequestPermissionsResult handler.`);
  }
}

function configureAndroidRelease(androidDir = defaultAndroidDir, options = {}) {
  const appDir = path.join(androidDir, "app");
  const gradlePath = path.join(appDir, "build.gradle");
  const stringsPath = path.join(appDir, "src/main/res/values/strings.xml");
  const manifestPath = path.join(appDir, "src/main/AndroidManifest.xml");
  const allActivities = findAllMainActivities(appDir);
  const mainActivityPath = findMainActivityPath(appDir);
  const googleServicesPath = path.join(appDir, "google-services.json");
  const requireAudioBridge = Boolean(options.requireAudioBridge);

  if (!fs.existsSync(gradlePath)) {
    throw new Error(
      `Missing ${gradlePath}. Run \`npx cap add android && npx cap sync android\` first.`
    );
  }

  if (fs.existsSync(googleServicesPath)) {
    throw new Error(
      "Unexpected android/app/google-services.json found; refusing to build with Google Play Services."
    );
  }

  if (fs.existsSync(stringsPath)) {
    verifyAppStringsXml(fs.readFileSync(stringsPath, "utf8"));
  }

  const currentGradle = fs.readFileSync(gradlePath, "utf8");
  const updatedGradle = patchAppBuildGradle(currentGradle, options);

  if (updatedGradle !== currentGradle) {
    fs.writeFileSync(gradlePath, updatedGradle, "utf8");
    console.log("Configured release signing and build settings in android/app/build.gradle.");
  } else {
    console.log("android/app/build.gradle is already configured for release signing.");
  }

  let patchedAudioFiles = 0;
  let verifiedAudioFiles = 0;
  let finalManifest = null;
  let finalActivity = null;

  console.log(`Resolved AndroidManifest.xml path: ${path.relative(androidDir, manifestPath)} (exists=${fs.existsSync(manifestPath)})`);
  console.log(
    `Discovered MainActivity files (${allActivities.length}): ${
      allActivities.length > 0
        ? allActivities.map((p) => path.relative(androidDir, p)).join(", ")
        : "(none)"
    }`
  );
  if (allActivities.length > 1) {
    console.warn(`::warning::Multiple MainActivity files detected: ${allActivities.map((p) => path.relative(androidDir, p)).join(", ")}`);
  }

  if (fs.existsSync(manifestPath)) {
    const currentManifest = fs.readFileSync(manifestPath, "utf8");
    const updatedManifest = patchAndroidManifest(currentManifest);
    finalManifest = updatedManifest;
    verifiedAudioFiles += 1;
    if (updatedManifest !== currentManifest) {
      fs.writeFileSync(manifestPath, updatedManifest, "utf8");
      patchedAudioFiles += 1;
      console.log(`Patched ${path.relative(androidDir, manifestPath)} (added RECORD_AUDIO, stripped INTERNET with tools:node="remove").`);
    } else {
      console.log(`${path.relative(androidDir, manifestPath)} is already configured for offline audio detection.`);
    }
  } else if (requireAudioBridge) {
    throw new Error(`Required AndroidManifest.xml not found at ${manifestPath}.`);
  }

  if (mainActivityPath && fs.existsSync(mainActivityPath)) {
    if (!mainActivityPath.endsWith(".java")) {
      throw new Error(
        `Unsupported MainActivity language (${path.relative(androidDir, mainActivityPath)}); expected Java for BridgeWebChromeClient patch.`
      );
    }
    const currentActivity = fs.readFileSync(mainActivityPath, "utf8");
    const pkg = extractJavaPackage(currentActivity);
    console.log(`Target MainActivity: ${path.relative(androidDir, mainActivityPath)} (package=${pkg})`);
    const updatedActivity = patchMainActivityJava(currentActivity);
    finalActivity = updatedActivity;
    verifiedAudioFiles += 1;
    if (updatedActivity !== currentActivity) {
      fs.writeFileSync(mainActivityPath, updatedActivity, "utf8");
      patchedAudioFiles += 1;
      console.log(`Patched ${path.relative(androidDir, mainActivityPath)} with WebView audio capture permission bridge.`);
    } else {
      console.log(`${path.relative(androidDir, mainActivityPath)} already includes WebView audio capture permission bridge.`);
    }
  } else if (requireAudioBridge) {
    throw new Error(`Required MainActivity.java not found under ${path.join(appDir, "src")}.`);
  }

  if (finalManifest !== null && finalActivity !== null) {
    verifyPatchedAudioFiles({
      manifestXml: finalManifest,
      activityJava: finalActivity,
      activityPath: path.relative(androidDir, mainActivityPath),
    });
  }
  if (requireAudioBridge && verifiedAudioFiles < 2) {
    throw new Error(`Expected both AndroidManifest.xml and MainActivity.java to be verified/patched, got ${verifiedAudioFiles}.`);
  }

  console.log(`Audio bridge summary: patched=${patchedAudioFiles}, verified=${verifiedAudioFiles}`);
  return {
    manifestPath: fs.existsSync(manifestPath) ? manifestPath : null,
    mainActivityPath,
    allActivities,
    patchedAudioFiles,
    verifiedAudioFiles,
  };
}

if (require.main === module) {
  configureAndroidRelease(defaultAndroidDir, {
    versionName: process.env.APP_VERSION_NAME,
    versionCode: process.env.APP_VERSION_CODE,
    requireAudioBridge: true,
  });
}

module.exports = {
  EXPECTED_APP_NAME,
  patchAppBuildGradle,
  patchAndroidManifest,
  patchMainActivityJava,
  findAllMainActivities,
  findMainActivityPath,
  extractJavaPackage,
  verifyPatchedAudioFiles,
  verifyAppStringsXml,
  configureAndroidRelease,
};
