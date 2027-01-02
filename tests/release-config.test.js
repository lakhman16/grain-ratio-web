const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  patchAppBuildGradle,
  verifyAppStringsXml,
  configureAndroidRelease,
} = require("../scripts/configure-android-release.js");

const rootDir = path.resolve(__dirname, "..");

const CAPACITOR_TEMPLATE_GRADLE = `apply plugin: 'com.android.application'

android {
    namespace = "com.lakhman16.grainratio"
    compileSdk = rootProject.ext.compileSdkVersion
    defaultConfig {
        applicationId "com.lakhman16.grainratio"
        minSdkVersion rootProject.ext.minSdkVersion
        targetSdkVersion rootProject.ext.targetSdkVersion
        versionCode 1
        versionName "1.0"
        testInstrumentationRunner "androidx.test.runner.AndroidJUnitRunner"
        aaptOptions {
            ignoreAssetsPattern = '!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~'
        }
    }
    buildTypes {
        release {
            minifyEnabled false
            proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'
        }
    }
}

apply from: 'capacitor.build.gradle'
`;

test("patchAppBuildGradle configures env-var release signing idempotently", () => {
  const once = patchAppBuildGradle(CAPACITOR_TEMPLATE_GRADLE, {
    versionName: "v1.0.0",
  });

  assert.match(once, /signingConfigs\s*\{/);
  assert.match(once, /System\.getenv\('KEYSTORE_PATH'\)/);
  assert.match(once, /System\.getenv\('KEYSTORE_PASSWORD'\)/);
  assert.match(once, /System\.getenv\('KEY_ALIAS'\)/);
  assert.match(once, /System\.getenv\('KEY_PASSWORD'\)/);
  assert.match(once, /signingConfig signingConfigs\.release/);
  assert.match(once, /minifyEnabled false/);
  assert.match(once, /shrinkResources false/);
  assert.match(once, /versionName "1\.0\.0"/);
  assert.match(once, /versionCode 1/);

  // Guarded so local debug builds work without keystore env vars
  assert.match(once, /if\s*\(\s*signingConfigs\.release\.storeFile\s*!=\s*null\s*\)/);

  // Idempotent on repeated runs
  const twice = patchAppBuildGradle(once, { versionName: "v1.0.0" });
  assert.equal(twice, once);
});

test("patchAppBuildGradle disables minifyEnabled/shrinkResources if enabled and supports versionCode", () => {
  const minified = CAPACITOR_TEMPLATE_GRADLE.replace(
    "minifyEnabled false",
    "minifyEnabled true\n            shrinkResources true"
  );
  const patched = patchAppBuildGradle(minified, {
    versionName: "1.2.3",
    versionCode: "5",
  });

  assert.doesNotMatch(patched, /minifyEnabled true/);
  assert.doesNotMatch(patched, /shrinkResources true/);
  assert.match(patched, /minifyEnabled false/);
  assert.match(patched, /shrinkResources false/);
  assert.match(patched, /versionName "1\.2\.3"/);
  assert.match(patched, /versionCode 5/);
});

test("verifyAppStringsXml accepts GrainCue and rejects mismatched names", () => {
  const valid = `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">GrainCue</string>
    <string name="title_activity_main">GrainCue</string>
</resources>`;
  assert.doesNotThrow(() => verifyAppStringsXml(valid));

  const wrongName = valid.replace(">GrainCue<", ">GrainRatio<");
  assert.throws(() => verifyAppStringsXml(wrongName), /Expected app_name/);
});

test("configureAndroidRelease patches project dir and refuses google-services.json", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "graincue-android-"));
  try {
    const appDir = path.join(tmp, "app");
    const valuesDir = path.join(appDir, "src/main/res/values");
    fs.mkdirSync(valuesDir, { recursive: true });
    fs.writeFileSync(
      path.join(appDir, "build.gradle"),
      CAPACITOR_TEMPLATE_GRADLE,
      "utf8"
    );
    fs.writeFileSync(
      path.join(valuesDir, "strings.xml"),
      `<resources><string name="app_name">GrainCue</string><string name="title_activity_main">GrainCue</string></resources>`,
      "utf8"
    );

    configureAndroidRelease(tmp, { versionName: "v1.0.0" });
    const afterFirst = fs.readFileSync(path.join(appDir, "build.gradle"), "utf8");
    configureAndroidRelease(tmp, { versionName: "v1.0.0" });
    const afterSecond = fs.readFileSync(path.join(appDir, "build.gradle"), "utf8");
    assert.equal(afterSecond, afterFirst);

    fs.writeFileSync(path.join(appDir, "google-services.json"), "{}", "utf8");
    assert.throws(
      () => configureAndroidRelease(tmp),
      /google-services\.json/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("IzzyOnDroid metadata, license, and release workflow files are valid", () => {
  assert.ok(fs.existsSync(path.join(rootDir, "LICENSE")));
  const license = fs.readFileSync(path.join(rootDir, "LICENSE"), "utf8");
  assert.match(license, /MIT License/);

  const metaDir = path.join(rootDir, "fastlane/metadata/android/en-US");
  assert.equal(
    fs.readFileSync(path.join(metaDir, "title.txt"), "utf8").trim(),
    "GrainCue"
  );

  const shortDesc = fs
    .readFileSync(path.join(metaDir, "short_description.txt"), "utf8")
    .trim();
  assert.ok(shortDesc.length > 0 && shortDesc.length <= 80, `short_description length=${shortDesc.length}`);

  const fullDesc = fs
    .readFileSync(path.join(metaDir, "full_description.txt"), "utf8")
    .trim();
  assert.ok(fullDesc.length > 0);

  const changelog = fs
    .readFileSync(path.join(metaDir, "changelogs/1.txt"), "utf8")
    .trim();
  assert.ok(changelog.length > 0);

  const iconPath = path.join(metaDir, "images/icon.png");
  const iconBuf = fs.readFileSync(iconPath);
  assert.equal(iconBuf.readUInt32BE(0), 0x89504e47);
  assert.equal(iconBuf.readUInt32BE(16), 512);
  assert.equal(iconBuf.readUInt32BE(20), 512);

  assert.ok(
    fs.existsSync(path.join(metaDir, "images/phoneScreenshots/.gitkeep"))
  );

  const workflow = fs.readFileSync(
    path.join(rootDir, ".github/workflows/release-android.yml"),
    "utf8"
  );
  assert.match(workflow, /tags:\s*\n\s*-\s*'v\*'/);
  assert.match(workflow, /permissions:\s*\n\s*contents:\s*write/);
  assert.match(workflow, /KEYSTORE_BASE64/);
  assert.match(workflow, /KEYSTORE_PASSWORD/);
  assert.match(workflow, /KEY_ALIAS/);
  assert.match(workflow, /KEY_PASSWORD/);
  assert.match(workflow, /assembleRelease/);
  assert.match(workflow, /GrainCue-\$\{GITHUB_REF_NAME\}\.apk/);
  assert.match(workflow, /APP_VERSION_CODE/);
  assert.match(workflow, /sha256sum/);
  assert.match(workflow, /softprops\/action-gh-release@[0-9a-f]{40}\b/);
});

test("configure-android-release patches AndroidManifest (RECORD_AUDIO, strip INTERNET) and MainActivity idempotently", () => {
  const {
    patchAndroidManifest,
    patchMainActivityJava,
  } = require("../scripts/configure-android-release.js");

  const templateManifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:label="@string/app_name">
    </application>
    <uses-permission android:name="android.permission.INTERNET" />
</manifest>
`;

  const patchedManifest = patchAndroidManifest(templateManifest);
  assert.match(patchedManifest, /xmlns:tools="http:\/\/schemas\.android\.com\/tools"/);
  assert.match(
    patchedManifest,
    /<uses-permission android:name="android\.permission\.RECORD_AUDIO" \/>/
  );
  assert.match(
    patchedManifest,
    /<uses-permission android:name="android\.permission\.INTERNET" tools:node="remove" \/>/
  );
  // Ensure no unremoved INTERNET declaration remains
  const internetLines = patchedManifest
    .split(/\r?\n/)
    .filter((l) => l.includes("android.permission.INTERNET"));
  assert.equal(internetLines.length, 1);
  assert.match(internetLines[0], /tools:node="remove"/);
  // Idempotent on second run
  assert.equal(patchAndroidManifest(patchedManifest), patchedManifest);

  const activityManifest = templateManifest.replace(
    "<application android:label=\"@string/app_name\">",
    `<application android:label="@string/app_name">\n        <activity android:name=".MainActivity" android:exported="true">\n        </activity>`
  );
  const patchedWithResize = patchAndroidManifest(activityManifest);
  assert.match(patchedWithResize, /android:windowSoftInputMode="adjustResize"/);
  assert.equal(patchAndroidManifest(patchedWithResize), patchedWithResize);

  const adjustPanManifest = activityManifest.replace(
    'android:name=".MainActivity"',
    'android:name=".MainActivity" android:windowSoftInputMode="adjustPan"'
  );
  const patchedFromPan = patchAndroidManifest(adjustPanManifest);
  assert.match(patchedFromPan, /android:windowSoftInputMode="adjustResize"/);
  assert.doesNotMatch(patchedFromPan, /adjustPan/);

  const templateActivity = `package com.lakhman16.grainratio;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {}
`;

  const patchedActivity = patchMainActivityJava(templateActivity);
  assert.match(patchedActivity, /package com\.lakhman16\.grainratio;/);
  assert.match(patchedActivity, /extends BridgeActivity/);
  assert.match(patchedActivity, /new BridgeWebChromeClient\(getBridge\(\)\)/);
  assert.match(patchedActivity, /onPermissionRequest[\s\S]*?runOnUiThread\(/);
  assert.match(patchedActivity, /private static final int REQUEST_RECORD_AUDIO_PERMISSION = (\d+);/);
  assert.match(patchedActivity, /ActivityCompat\.requestPermissions\([\s\S]*?REQUEST_RECORD_AUDIO_PERMISSION/);
  assert.match(patchedActivity, /onRequestPermissionsResult[\s\S]*?requestCode != REQUEST_RECORD_AUDIO_PERMISSION/);
  assert.match(patchedActivity, /public void onStart\(\)/);
  assert.match(patchedActivity, /installAudioPermissionBridge\(\)/);
  assert.match(patchedActivity, /PermissionRequest\.RESOURCE_AUDIO_CAPTURE/);
  assert.match(patchedActivity, /Manifest\.permission\.RECORD_AUDIO/);
  assert.match(patchedActivity, /onPermissionRequestCanceled/);
  // Idempotent on second run
  assert.equal(patchMainActivityJava(patchedActivity), patchedActivity);

  // Full directory configureAndroidRelease patches gradle + manifest + MainActivity idempotently
  const {
    findAllMainActivities,
    extractJavaPackage,
    verifyPatchedAudioFiles,
  } = require("../scripts/configure-android-release.js");
  assert.equal(extractJavaPackage(patchedActivity), "com.lakhman16.grainratio");
  assert.throws(
    () =>
      verifyPatchedAudioFiles({
        manifestXml: patchedManifest,
        activityJava: "class MainActivity extends BridgeActivity {}",
        activityPath: "MainActivity.java",
      }),
    /RESOURCE_AUDIO_CAPTURE/
  );

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "graincue-android-mic-"));
  try {
    const appDir = path.join(tmp, "app");
    const javaDir = path.join(appDir, "src/main/java/com/lakhman16/grainratio");
    const valuesDir = path.join(appDir, "src/main/res/values");
    fs.mkdirSync(javaDir, { recursive: true });
    fs.mkdirSync(valuesDir, { recursive: true });
    fs.writeFileSync(path.join(appDir, "build.gradle"), CAPACITOR_TEMPLATE_GRADLE, "utf8");
    fs.writeFileSync(
      path.join(valuesDir, "strings.xml"),
      `<resources><string name="app_name">GrainCue</string><string name="title_activity_main">GrainCue</string></resources>`,
      "utf8"
    );
    fs.writeFileSync(path.join(appDir, "src/main/AndroidManifest.xml"), templateManifest, "utf8");
    fs.writeFileSync(path.join(javaDir, "MainActivity.java"), templateActivity, "utf8");

    assert.equal(findAllMainActivities(appDir).length, 1);
    const firstResult = configureAndroidRelease(tmp, { requireAudioBridge: true });
    assert.equal(firstResult.patchedAudioFiles, 2);
    assert.equal(firstResult.verifiedAudioFiles, 2);
    const m1 = fs.readFileSync(path.join(appDir, "src/main/AndroidManifest.xml"), "utf8");
    const a1 = fs.readFileSync(path.join(javaDir, "MainActivity.java"), "utf8");
    const secondResult = configureAndroidRelease(tmp, { requireAudioBridge: true });
    assert.equal(secondResult.patchedAudioFiles, 0);
    assert.equal(secondResult.verifiedAudioFiles, 2);
    assert.equal(fs.readFileSync(path.join(appDir, "src/main/AndroidManifest.xml"), "utf8"), m1);
    assert.equal(fs.readFileSync(path.join(javaDir, "MainActivity.java"), "utf8"), a1);

    // Fails loudly when requireAudioBridge is true and MainActivity is missing
    fs.rmSync(path.join(javaDir, "MainActivity.java"));
    assert.throws(
      () => configureAndroidRelease(tmp, { requireAudioBridge: true }),
      /Required MainActivity\.java not found/
    );
    // Rejects Kotlin MainActivity instead of silently skipping
    fs.writeFileSync(path.join(javaDir, "MainActivity.kt"), "package com.lakhman16.grainratio\n", "utf8");
    assert.throws(
      () => configureAndroidRelease(tmp, { requireAudioBridge: true }),
      /Unsupported MainActivity language/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // Both Debug and Release workflows run configure-android-release.js and assert RESOURCE_AUDIO_CAPTURE + manifest removal
  for (const wfName of ["build-android.yml", "release-android.yml"]) {
    const wf = fs.readFileSync(path.join(rootDir, ".github/workflows", wfName), "utf8");
    assert.match(wf, /node scripts\/configure-android-release\.js/);
    assert.match(wf, /grep -q "RESOURCE_AUDIO_CAPTURE"/);
    assert.match(wf, /android\.permission\.RECORD_AUDIO/);
    assert.match(wf, /tools:node="remove"/);
  }
  const debugWorkflow = fs.readFileSync(
    path.join(rootDir, ".github/workflows/build-android.yml"),
    "utf8"
  );
  assert.match(debugWorkflow, /merged_manifests/);
});

test("whistle-audio native Capacitor plugin declares RECORD_AUDIO with zero INTERNET permission", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  assert.equal(pkg.dependencies["graincue-whistle-audio"], "file:./plugins/whistle-audio");

  const pluginPkg = JSON.parse(
    fs.readFileSync(path.join(rootDir, "plugins/whistle-audio/package.json"), "utf8")
  );
  assert.equal(pluginPkg.name, "graincue-whistle-audio");
  assert.equal(pluginPkg.capacitor.android.src, "android");

  const pluginManifest = fs.readFileSync(
    path.join(rootDir, "plugins/whistle-audio/android/src/main/AndroidManifest.xml"),
    "utf8"
  );
  assert.match(pluginManifest, /android\.permission\.RECORD_AUDIO/);
  assert.match(pluginManifest, /android\.permission\.MODIFY_AUDIO_SETTINGS/);
  assert.doesNotMatch(pluginManifest, /android\.permission\.INTERNET/);

  const { patchAndroidManifest } = require("../scripts/configure-android-release.js");
  const mergedWithModify = patchAndroidManifest(`<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
</manifest>`);
  assert.match(mergedWithModify, /android\.permission\.MODIFY_AUDIO_SETTINGS/);
  assert.match(mergedWithModify, /android\.permission\.RECORD_AUDIO/);
  assert.match(
    mergedWithModify,
    /<uses-permission android:name="android\.permission\.INTERNET" tools:node="remove" \/>/
  );

  const pluginJava = fs.readFileSync(
    path.join(
      rootDir,
      "plugins/whistle-audio/android/src/main/java/com/lakhman16/grainratio/whistleaudio/WhistleAudioPlugin.java"
    ),
    "utf8"
  );
  assert.match(pluginJava, /@CapacitorPlugin\([\s\S]*?name\s*=\s*"WhistleAudio"/);
  assert.match(pluginJava, /new AudioRecord\(/);
  assert.match(pluginJava, /handleOnDestroy\(\)/);
  assert.doesNotMatch(pluginJava, /java\.net\.|HttpURLConnection|OkHttp|Socket/);
});



