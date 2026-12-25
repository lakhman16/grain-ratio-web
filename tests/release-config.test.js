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
  assert.match(workflow, /softprops\/action-gh-release@v2/);
});
