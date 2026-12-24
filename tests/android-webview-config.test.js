"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  patchAndroidManifest,
  patchMainActivityJava,
  patchMainActivityKotlin,
  configureAndroidWebView,
} = require("../scripts/configure-android-webview.js");

const rootDir = path.resolve(__dirname, "..");

const SAMPLE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:allowBackup="true"
        android:label="@string/app_name">
        <activity
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation|density"
            android:name=".MainActivity"
            android:label="@string/title_activity_main"
            android:launchMode="singleTask"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;

const SAMPLE_JAVA = `package com.lakhman16.grainratio;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {}
`;

const SAMPLE_KT = `package com.lakhman16.grainratio

import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity()
`;

test("patchAndroidManifest appends fontScale preserving existing flags and is idempotent", () => {
  const once = patchAndroidManifest(SAMPLE_MANIFEST);
  assert.match(
    once,
    /android:configChanges="orientation\|keyboardHidden\|keyboard\|screenSize\|locale\|smallestScreenSize\|screenLayout\|uiMode\|navigation\|density\|fontScale"/
  );
  assert.equal(patchAndroidManifest(once), once);

  const withoutAttr = SAMPLE_MANIFEST.replace(/\s*android:configChanges="[^"]*"/, "");
  const added = patchAndroidManifest(withoutAttr);
  assert.match(added, /android:configChanges="[^"]*fontScale[^"]*"/);
});

test("patchMainActivityJava adds applySafeTextZoom (90-120%) across lifecycle hooks idempotently", () => {
  const once = patchMainActivityJava(SAMPLE_JAVA);
  assert.match(once, /import android\.content\.res\.Configuration;/);
  assert.match(once, /import android\.os\.Bundle;/);
  assert.match(once, /import android\.webkit\.WebView;/);
  assert.match(once, /import com\.getcapacitor\.Bridge;/);
  assert.match(once, /public void onCreate\(Bundle savedInstanceState\)/);
  assert.match(once, /public void onResume\(\)/);
  assert.match(once, /public void onConfigurationChanged\(Configuration newConfig\)/);
  assert.match(once, /Bridge bridge = getBridge\(\);/);
  assert.match(once, /if \(bridge == null\)/);
  assert.match(once, /WebView webView = bridge\.getWebView\(\);/);
  assert.match(once, /if \(webView == null\)/);
  assert.match(once, /Math\.round\(getResources\(\)\.getConfiguration\(\)\.fontScale \* 100f\)/);
  assert.match(once, /Math\.max\(90, Math\.min\(120, rawZoom\)\)/);
  assert.match(once, /webView\.post\(\(\) -> webView\.getSettings\(\)\.setTextZoom\(clampedZoom\)\);/);

  const callCount = (once.match(/applySafeTextZoom\(\);/g) || []).length;
  assert.equal(callCount, 3, "expected applySafeTextZoom() in onCreate, onResume, and onConfigurationChanged");
  assert.equal(patchMainActivityJava(once), once);
});

test("patchMainActivityJava preserves existing lifecycle methods without duplication", () => {
  const existing = `package com.lakhman16.grainratio;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // existing setup
    }
}
`;
  const patched = patchMainActivityJava(existing);
  assert.equal((patched.match(/void onCreate\(/g) || []).length, 1);
  assert.match(patched, /super\.onCreate\(savedInstanceState\);\s*applySafeTextZoom\(\);\s*\/\/ existing setup/);
  assert.equal((patched.match(/applySafeTextZoom\(\);/g) || []).length, 3);
});

test("patchMainActivityKotlin adds applySafeTextZoom (90-120%) idempotently", () => {
  const once = patchMainActivityKotlin(SAMPLE_KT);
  assert.match(once, /override fun onCreate\(savedInstanceState: Bundle\?\)/);
  assert.match(once, /override fun onResume\(\)/);
  assert.match(once, /override fun onConfigurationChanged\(newConfig: Configuration\)/);
  assert.match(once, /rawZoom\.coerceIn\(90, 120\)/);
  assert.match(once, /webView\.post \{ webView\.settings\.textZoom = clampedZoom \}/);
  assert.equal(patchMainActivityKotlin(once), once);
});

test("configureAndroidWebView patches project directory and CI workflows invoke it", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "graincue-webview-"));
  try {
    const srcMain = path.join(tmp, "app/src/main");
    const javaDir = path.join(srcMain, "java/com/lakhman16/grainratio");
    fs.mkdirSync(javaDir, { recursive: true });
    fs.writeFileSync(path.join(srcMain, "AndroidManifest.xml"), SAMPLE_MANIFEST, "utf8");
    fs.writeFileSync(path.join(javaDir, "MainActivity.java"), SAMPLE_JAVA, "utf8");

    configureAndroidWebView(tmp);
    const manifestOnce = fs.readFileSync(path.join(srcMain, "AndroidManifest.xml"), "utf8");
    const activityOnce = fs.readFileSync(path.join(javaDir, "MainActivity.java"), "utf8");
    assert.match(manifestOnce, /fontScale/);
    assert.match(activityOnce, /applySafeTextZoom/);

    configureAndroidWebView(tmp);
    assert.equal(fs.readFileSync(path.join(srcMain, "AndroidManifest.xml"), "utf8"), manifestOnce);
    assert.equal(fs.readFileSync(path.join(javaDir, "MainActivity.java"), "utf8"), activityOnce);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const buildWf = fs.readFileSync(
    path.join(rootDir, ".github/workflows/build-android.yml"),
    "utf8"
  );
  const releaseWf = fs.readFileSync(
    path.join(rootDir, ".github/workflows/release-android.yml"),
    "utf8"
  );
  assert.match(buildWf, /node scripts\/configure-android-webview\.js/);
  assert.match(releaseWf, /node scripts\/configure-android-webview\.js/);
});
