"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  CALIBRATION_MS,
  SUSTAINED_MS,
  COOLDOWN_MS,
  createWhistleDetector,
  createWhistleMicController,
} = require("../whistle-detector.js");

const SAMPLE_RATE = 48000;
const FFT_SIZE = 2048;
const BIN_COUNT = FFT_SIZE / 2;
const HZ_PER_BIN = SAMPLE_RATE / FFT_SIZE;

function makeSpectrum({ lowMag = 8, midMag = 8, highMag = 8, whistleRange = null, whistleMag = 0 } = {}) {
  const bins = new Uint8Array(BIN_COUNT);
  for (let i = 0; i < BIN_COUNT; i += 1) {
    const hz = i * HZ_PER_BIN;
    let val = midMag;
    if (hz >= 100 && hz <= 900) {
      val = lowMag;
    } else if (hz >= 2000 && hz <= 7500) {
      val = highMag;
    }
    if (whistleRange && hz >= whistleRange[0] && hz <= whistleRange[1]) {
      val = whistleMag;
    }
    bins[i] = Math.max(0, Math.min(255, Math.round(val)));
  }
  return bins;
}

function calibrate(detector, { startMs = 0, stepMs = 60, lowMag = 10, highMag = 10 } = {}) {
  const ambient = makeSpectrum({ lowMag, highMag });
  let t = startMs;
  while (t - startMs <= CALIBRATION_MS) {
    detector.processFrame({ bins: ambient, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE, timestampMs: t });
    t += stepMs;
  }
  return t;
}

test("steady low-frequency speech/fan noise yields 0 triggers", () => {
  const detector = createWhistleDetector({ sensitivity: "medium" });
  let t = calibrate(detector, { lowMag: 30, highMag: 12 });

  const fanNoise = makeSpectrum({ lowMag: 165, midMag: 55, highMag: 28 });
  let triggers = 0;
  for (let i = 0; i < 150; i += 1) {
    const res = detector.processFrame({ bins: fanNoise, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE, timestampMs: t });
    if (res.triggered) triggers += 1;
    assert.notEqual(res.state, "detecting");
    t += 60;
  }
  assert.equal(triggers, 0);
});

test("short 300 ms high-frequency spoon clank / clap yields 0 triggers", () => {
  const detector = createWhistleDetector({ sensitivity: "medium" });
  let t = calibrate(detector, { lowMag: 10, highMag: 10 });

  const clank = makeSpectrum({ lowMag: 25, highMag: 20, whistleRange: [2500, 6500], whistleMag: 195 });
  const quiet = makeSpectrum({ lowMag: 10, highMag: 10 });

  let triggers = 0;
  let sawDetecting = false;
  for (let elapsed = 0; elapsed <= 300; elapsed += 60) {
    const res = detector.processFrame({ bins: clank, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE, timestampMs: t });
    if (res.triggered) triggers += 1;
    if (res.state === "detecting") sawDetecting = true;
    t += 60;
  }
  assert.equal(sawDetecting, true, "expected brief spike to enter detecting without triggering");

  for (let i = 0; i < 20; i += 1) {
    const res = detector.processFrame({ bins: quiet, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE, timestampMs: t });
    if (res.triggered) triggers += 1;
    t += 60;
  }
  assert.equal(triggers, 0);
});

test("sustained 1.8 s pressure-cooker whistle triggers exactly once and tolerates <= 200 ms dip", () => {
  const detector = createWhistleDetector({ sensitivity: "medium" });
  let t = calibrate(detector, { lowMag: 10, highMag: 10 });

  const whistle = makeSpectrum({ lowMag: 35, highMag: 30, whistleRange: [2500, 6500], whistleMag: 155 });
  const dip = makeSpectrum({ lowMag: 20, highMag: 15 });

  let triggers = 0;
  const endMs = t + 1800;
  const dipStart = t + 480;
  const dipEnd = dipStart + 120; // <= 200 ms natural flutter

  while (t <= endMs) {
    const isDip = t >= dipStart && t <= dipEnd;
    const res = detector.processFrame({
      bins: isDip ? dip : whistle,
      sampleRate: SAMPLE_RATE,
      fftSize: FFT_SIZE,
      timestampMs: t,
    });
    if (res.triggered) {
      triggers += 1;
      assert.equal(res.state, "cooldown");
      assert.equal(res.cooldownRemainingMs, COOLDOWN_MS);
    }
    t += 60;
  }

  assert.equal(triggers, 1);
});

test("continued steam hiss during 15 s cooldown yields 0 extra triggers, then triggers again after expiry", () => {
  const detector = createWhistleDetector({ sensitivity: "medium" });
  let t = calibrate(detector, { lowMag: 10, highMag: 10 });
  const whistle = makeSpectrum({ lowMag: 30, highMag: 25, whistleRange: [2500, 6500], whistleMag: 160 });

  let firstTriggerAt = null;
  let triggers = 0;
  for (let i = 0; i < 40; i += 1) {
    const res = detector.processFrame({ bins: whistle, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE, timestampMs: t });
    if (res.triggered) {
      triggers += 1;
      firstTriggerAt = t;
    }
    t += 60;
  }
  assert.equal(triggers, 1);
  assert.ok(firstTriggerAt !== null);

  // Stay in continuous whistle throughout the entire 15s cooldown (up to 14.94s)
  let cooldownTriggers = 0;
  while (t < firstTriggerAt + COOLDOWN_MS) {
    const res = detector.processFrame({ bins: whistle, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE, timestampMs: t });
    assert.equal(res.state, "cooldown");
    assert.ok(res.cooldownRemainingMs > 0);
    if (res.triggered) cooldownTriggers += 1;
    t += 60;
  }
  assert.equal(cooldownTriggers, 0);

  // After cooldown expires, another sustained whistle triggers again cleanly
  let postCooldownTriggers = 0;
  const maxAfter = t + SUSTAINED_MS + 600;
  while (t <= maxAfter) {
    const res = detector.processFrame({ bins: whistle, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE, timestampMs: t });
    if (res.triggered) postCooldownTriggers += 1;
    t += 60;
  }
  assert.equal(postCooldownTriggers, 1);
});

test("sensitivity (low / medium / high) adjusts required energy margin predictably", () => {
  // Moderate whistle signal that clears high, clears medium? Let's pick values in between tiers.
  // Ambient noise floor = 10 -> thresholds: high=36, med=52, low=72.
  const quietRoom = { lowMag: 10, highMag: 10 };
  const softSteam = makeSpectrum({ lowMag: 14, highMag: 12, whistleRange: [2500, 6500], whistleMag: 50 }); // blend ~43
  const mediumSteam = makeSpectrum({ lowMag: 18, highMag: 16, whistleRange: [2500, 6500], whistleMag: 72 }); // blend ~62
  const loudSteam = makeSpectrum({ lowMag: 22, highMag: 20, whistleRange: [2500, 6500], whistleMag: 110 }); // blend ~94

  const runSignal = (sensitivity, bins) => {
    const det = createWhistleDetector({ sensitivity });
    let t = calibrate(det, quietRoom);
    let triggers = 0;
    for (let i = 0; i < 35; i += 1) {
      if (det.processFrame({ bins, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE, timestampMs: t }).triggered) {
        triggers += 1;
      }
      t += 60;
    }
    return triggers;
  };

  assert.equal(runSignal("high", softSteam), 1);
  assert.equal(runSignal("medium", softSteam), 0);
  assert.equal(runSignal("low", softSteam), 0);

  assert.equal(runSignal("high", mediumSteam), 1);
  assert.equal(runSignal("medium", mediumSteam), 1);
  assert.equal(runSignal("low", mediumSteam), 0);

  assert.equal(runSignal("low", loudSteam), 1);
});

test("mic controller requests raw audio, stops tracks and closes AudioContext on stop, and handles errors", async () => {
  let receivedConstraints = null;
  let trackStops = 0;
  let ctxClosed = 0;
  let sourceDisconnected = 0;

  const fakeStream = {
    getTracks: () => [{ stop: () => { trackStops += 1; } }],
  };
  class FakeAudioContext {
    constructor() {
      this.state = "running";
      this.sampleRate = 48000;
    }
    createMediaStreamSource() {
      return {
        connect() {},
        disconnect() { sourceDisconnected += 1; },
      };
    }
    createAnalyser() {
      return {
        fftSize: 0,
        smoothingTimeConstant: 0,
        frequencyBinCount: 1024,
        getByteFrequencyData(arr) { arr.fill(10); },
      };
    }
    close() {
      ctxClosed += 1;
      return Promise.resolve();
    }
  }

  let intervalCb = null;
  const ctrl = createWhistleMicController({
    mediaDevices: {
      async getUserMedia(constraints) {
        receivedConstraints = constraints;
        return fakeStream;
      },
    },
    AudioContextCtor: FakeAudioContext,
    setIntervalFn(fn) { intervalCb = fn; return 77; },
    clearIntervalFn() { intervalCb = null; },
    nowFn: () => 1000,
  });

  const ok = await ctrl.start();
  assert.equal(ok.ok, true);
  assert.deepEqual(receivedConstraints, {
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  assert.equal(ctrl.isActive(), true);
  assert.equal(typeof intervalCb, "function");

  ctrl.stop();
  assert.equal(ctrl.isActive(), false);
  assert.equal(trackStops, 1);
  assert.equal(ctxClosed, 1);
  assert.equal(sourceDisconnected, 1);

  // Permission denied error mapping
  const deniedErrors = [];
  const deniedCtrl = createWhistleMicController({
    mediaDevices: {
      async getUserMedia() {
        const err = new Error("denied");
        err.name = "NotAllowedError";
        throw err;
      },
    },
    AudioContextCtor: FakeAudioContext,
    onError: (e) => deniedErrors.push(e),
  });
  const deniedRes = await deniedCtrl.start();
  assert.equal(deniedRes.ok, false);
  assert.equal(deniedRes.code, "permission-denied");
  assert.equal(deniedRes.errorName, "NotAllowedError");
  assert.equal(deniedErrors[0].code, "permission-denied");
  assert.equal(deniedErrors[0].errorName, "NotAllowedError");

  // Missing mediaDevices error mapping
  const unsupportedCtrl = createWhistleMicController({
    mediaDevices: {},
    AudioContextCtor: FakeAudioContext,
  });
  const unsupportedRes = await unsupportedCtrl.start();
  assert.equal(unsupportedRes.ok, false);
  assert.equal(unsupportedRes.code, "unsupported");
  assert.equal(unsupportedRes.errorName, "");
});

test("mic controller retries once with { audio: true } after 250ms on NotReadableError/OverconstrainedError/AbortError and propagates errorName", async () => {
  for (const errName of ["NotReadableError", "OverconstrainedError", "AbortError"]) {
    const calls = [];
    const sleeps = [];
    const events = [];
    let attempt = 0;

    const makeStream = (label) => ({
      getTracks: () => [{ stop: () => { events.push(`stop:${label}`); } }],
    });
    class FakeAudioContext {
      constructor() {
        this.state = "running";
        this.sampleRate = 48000;
        this.id = ++attempt;
      }
      createMediaStreamSource() {
        if (this.id === 1 && errName === "NotReadableError") {
          // Simulate partial stream + AudioContext acquired before failing
          const err = new Error("hal busy");
          err.name = errName;
          throw err;
        }
        return {
          connect() {},
          disconnect() { events.push(`disconnect:${this.id}`); },
        };
      }
      createAnalyser() {
        return {
          fftSize: 0,
          smoothingTimeConstant: 0,
          frequencyBinCount: 1024,
          getByteFrequencyData(arr) { arr.fill(10); },
        };
      }
      close() {
        events.push(`close:${this.id}`);
        return Promise.resolve();
      }
    }

    const ctrl = createWhistleMicController({
      mediaDevices: {
        async getUserMedia(constraints) {
          calls.push(constraints);
          if (calls.length === 1) {
            if (errName === "NotReadableError") {
              events.push("acquire:1");
              return makeStream("1");
            }
            const err = new Error(errName);
            err.name = errName;
            throw err;
          }
          events.push("acquire:2");
          return makeStream("2");
        },
      },
      AudioContextCtor: FakeAudioContext,
      setIntervalFn: () => 1,
      clearIntervalFn: () => {},
      sleepFn: async (ms) => {
        sleeps.push(ms);
        events.push(`sleep:${ms}`);
      },
    });

    const res = await ctrl.start();
    assert.equal(res.ok, true, `expected fallback success for ${errName}`);
    assert.equal(res.usedFallback, true);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], {
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    assert.deepEqual(calls[1], { audio: true });
    assert.deepEqual(sleeps, [250]);

    if (errName === "NotReadableError") {
      // Partial stream + AudioContext from attempt 1 must be stopped/closed BEFORE retry sleep
      const stop1 = events.indexOf("stop:1");
      const close1 = events.indexOf("close:1");
      const sleepIdx = events.indexOf("sleep:250");
      const acq2 = events.indexOf("acquire:2");
      assert.ok(stop1 > -1 && stop1 < sleepIdx, `expected stop:1 before sleep (${events})`);
      assert.ok(close1 > -1 && close1 < sleepIdx, `expected close:1 before sleep (${events})`);
      assert.ok(sleepIdx < acq2, `expected sleep before retry acquire (${events})`);
    }
    ctrl.stop();
  }

  // If both raw and fallback fail, propagate final errorName and code cleanly
  const reported = [];
  const calls = [];
  const failingCtrl = createWhistleMicController({
    mediaDevices: {
      async getUserMedia(constraints) {
        calls.push(constraints);
        const err = new Error("still locked");
        err.name = "NotReadableError";
        throw err;
      },
    },
    AudioContextCtor: class {},
    sleepFn: async () => {},
    onError: (info) => reported.push(info),
  });
  const failRes = await failingCtrl.start();
  assert.equal(calls.length, 2);
  assert.equal(failRes.ok, false);
  assert.equal(failRes.code, "mic-busy");
  assert.equal(failRes.errorName, "NotReadableError");
  assert.equal(reported.length, 1);
  assert.equal(reported[0].code, "mic-busy");
  assert.equal(reported[0].errorName, "NotReadableError");

  // NotAllowedError must NOT retry with fallback
  let deniedCalls = 0;
  const noRetryCtrl = createWhistleMicController({
    mediaDevices: {
      async getUserMedia() {
        deniedCalls += 1;
        const err = new Error("denied");
        err.name = "NotAllowedError";
        throw err;
      },
    },
    AudioContextCtor: class {},
    sleepFn: async () => { throw new Error("should not sleep on NotAllowedError"); },
  });
  const noRetryRes = await noRetryCtrl.start();
  assert.equal(deniedCalls, 1);
  assert.equal(noRetryRes.code, "permission-denied");
  assert.equal(noRetryRes.errorName, "NotAllowedError");
  assert.equal(noRetryRes.attempt, "raw");
  assert.ok(noRetryRes.diagnostic);
  assert.equal(noRetryRes.diagnostic.diagCode, "diag:perm-denied");
});

test("diagnoseAudioCapture reports audio-input count, permissions state, AudioContext probe, and never throws when APIs are restricted", async () => {
  const { diagnoseAudioCapture } = require("../whistle-detector.js");

  // Case 1: 0 audio inputs after raw+fallback NotReadableError
  let probeClosed = 0;
  class ProbeAudioCtx {
    constructor() {
      this.state = "suspended";
    }
    async resume() {
      this.state = "running";
    }
    async close() {
      probeClosed += 1;
    }
  }
  const d0 = await diagnoseAudioCapture({
    mediaDevices: {
      getUserMedia: async () => {},
      enumerateDevices: async () => [{ kind: "audiooutput" }],
    },
    permissions: {
      query: async () => ({ state: "granted" }),
    },
    AudioContextCtor: ProbeAudioCtx,
    attempt: "raw+fallback",
    error: Object.assign(new Error("Could not start audio source"), { name: "NotReadableError" }),
  });
  assert.equal(d0.hasMediaDevices, true);
  assert.equal(d0.audioInputCount, 0);
  assert.equal(d0.permissionState, "granted");
  assert.equal(d0.audioContextStatus, "ok");
  assert.equal(probeClosed, 1);
  assert.equal(d0.attempt, "raw+fallback");
  assert.equal(d0.errorName, "NotReadableError");
  assert.equal(d0.errorMessage, "Could not start audio source");
  assert.equal(d0.diagCode, "diag:no-input");
  assert.match(d0.summary, /NotReadableError · raw\+fallback · 0 inputs · perm:granted/);

  // Case 2: 1 input + healthy AudioContext + NotReadableError -> diag:audio-hal
  const dHal = await diagnoseAudioCapture({
    mediaDevices: {
      getUserMedia: async () => {},
      enumerateDevices: async () => [{ kind: "audioinput" }],
    },
    permissions: {
      query: async () => ({ state: "granted" }),
    },
    AudioContextCtor: ProbeAudioCtx,
    attempt: "raw+fallback",
    error: Object.assign(new Error("HAL busy"), { name: "NotReadableError" }),
  });
  assert.equal(dHal.audioInputCount, 1);
  assert.equal(dHal.diagCode, "diag:audio-hal");
  assert.match(dHal.summary, /NotReadableError · raw\+fallback · 1 input · perm:granted/);

  // Case 3: enumerateDevices and permissions.query throw, AudioContext missing -> never throws
  const dRestricted = await diagnoseAudioCapture({
    mediaDevices: {
      getUserMedia: async () => {},
      enumerateDevices: async () => {
        throw Object.assign(new Error("blocked"), { name: "SecurityError" });
      },
    },
    permissions: {
      query: async () => {
        throw new TypeError("unsupported");
      },
    },
    AudioContextCtor: null,
    attempt: "raw",
    error: Object.assign(new Error("boom"), { name: "AbortError" }),
  });
  assert.equal(dRestricted.audioInputCount, null);
  assert.match(dRestricted.enumerateStatus, /^error:SecurityError/);
  assert.equal(dRestricted.permissionState, "unsupported");
  assert.equal(dRestricted.audioContextStatus, "missing");
  assert.equal(dRestricted.diagCode, "diag:audio-ctx");
  assert.match(dRestricted.summary, /AbortError · raw · enum:err · ctx:missing/);

  // Case 4: mic controller surfaces raw+fallback diagnostic when both attempts fail
  const failCtrl = createWhistleMicController({
    mediaDevices: {
      getUserMedia: async () => {
        throw Object.assign(new Error("locked"), { name: "NotReadableError" });
      },
      enumerateDevices: async () => [],
    },
    permissions: { query: async () => ({ state: "granted" }) },
    AudioContextCtor: ProbeAudioCtx,
    sleepFn: async () => {},
  });
  const res = await failCtrl.start();
  assert.equal(res.ok, false);
  assert.equal(res.attempt, "raw+fallback");
  assert.equal(res.diagnostic.diagCode, "diag:no-input");
  assert.match(res.diagnostic.summary, /NotReadableError · raw\+fallback · 0 inputs/);
});

test("getNativeWhistleAudioPlugin strictly gates Android native builds with WhistleAudio plugin", () => {
  const { getNativeWhistleAudioPlugin } = require("../whistle-detector.js");
  const fakePlugin = { start: async () => {}, stop: async () => {} };

  assert.equal(getNativeWhistleAudioPlugin({}), null);
  assert.equal(
    getNativeWhistleAudioPlugin({
      Capacitor: { isNativePlatform: () => false, getPlatform: () => "android", Plugins: { WhistleAudio: fakePlugin } },
    }),
    null
  );
  assert.equal(
    getNativeWhistleAudioPlugin({
      Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: { WhistleAudio: fakePlugin } },
    }),
    null
  );
  assert.equal(
    getNativeWhistleAudioPlugin({
      Capacitor: { isNativePlatform: () => true, getPlatform: () => "android", Plugins: {} },
    }),
    null
  );
  assert.equal(
    getNativeWhistleAudioPlugin({
      Capacitor: { isNativePlatform: () => true, getPlatform: () => "android", Plugins: { WhistleAudio: fakePlugin } },
    }),
    fakePlugin
  );
});

test("createAutoWhistleController routes web/iOS to WebView and falls back to Android AudioRecord on NotReadableError", async () => {
  const { createAutoWhistleController } = require("../whistle-detector.js");

  function makeFakeNativePlugin({ rejectStart = null } = {}) {
    const listeners = new Map();
    const calls = { start: [], stop: 0, setSensitivity: [], removed: [] };
    return {
      calls,
      listeners,
      async addListener(event, cb) {
        listeners.set(event, cb);
        return {
          async remove() {
            calls.removed.push(event);
            listeners.delete(event);
          },
        };
      },
      async start(opts) {
        calls.start.push(opts);
        if (rejectStart) throw rejectStart;
        return { started: true, backend: "native", source: "UNPROCESSED", sampleRate: 48000 };
      },
      async stop() {
        calls.stop += 1;
      },
      async setSensitivity(opts) {
        calls.setSensitivity.push(opts);
      },
    };
  }

  function makeFakeWebFactory({ result, fireError = null }) {
    let active = false;
    const calls = { start: 0, stop: 0, setSensitivity: [] };
    return {
      calls,
      factory(opts) {
        return {
          async start() {
            calls.start += 1;
            if (result.ok) {
              active = true;
            } else if (fireError) {
              opts.onError(fireError);
            }
            return result;
          },
          stop() {
            active = false;
            calls.stop += 1;
          },
          setSensitivity(level) {
            calls.setSensitivity.push(level);
          },
          isActive: () => active,
        };
      },
    };
  }

  // 1. Non-Android web build (nativePlugin = null): uses WebView only
  const webOnly = makeFakeWebFactory({ result: { ok: true } });
  const webAuto = createAutoWhistleController({
    nativePlugin: null,
    createWebController: webOnly.factory,
  });
  const webRes = await webAuto.start();
  assert.equal(webRes.ok, true);
  assert.equal(webRes.backend, "web");
  assert.equal(webAuto.getActiveBackend(), "web");
  assert.equal(webOnly.calls.start, 1);
  webAuto.stop();
  assert.equal(webOnly.calls.stop, 1);

  // 2. Android native build + WebView NotReadableError -> automatic fallback to native AudioRecord
  const plugin = makeFakeNativePlugin();
  const webBusy = makeFakeWebFactory({
    result: { ok: false, code: "mic-busy", errorName: "NotReadableError" },
    fireError: { code: "mic-busy", errorName: "NotReadableError" },
  });
  const frames = [];
  const whistles = [];
  const errors = [];
  const backendChanges = [];

  const fallbackAuto = createAutoWhistleController({
    nativePlugin: plugin,
    sensitivity: "high",
    createWebController: webBusy.factory,
    onFrame: (f) => frames.push(f),
    onWhistle: (w) => whistles.push(w),
    onError: (e) => errors.push(e),
    onBackendChange: (b) => backendChanges.push(b),
  });

  const fbRes = await fallbackAuto.start();
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.backend, "native");
  assert.equal(fbRes.usedFallback, true);
  assert.equal(fallbackAuto.getActiveBackend(), "native");
  assert.equal(errors.length, 0, "intermediate WebView NotReadableError must be suppressed on fallback");
  assert.equal(webBusy.calls.stop, 1);
  assert.deepEqual(plugin.calls.start, [{ sensitivity: "high" }]);
  assert.deepEqual(backendChanges, [{ backend: "native", reason: "NotReadableError" }]);

  // Live frames and whistle triggers flow through from native plugin
  plugin.listeners.get("whistleFrame")({ state: "detecting", level: 0.9, progress: 0.6, triggered: false });
  plugin.listeners.get("whistleFrame")({ state: "cooldown", level: 0.95, progress: 1, triggered: true });
  assert.equal(frames.length, 2);
  assert.equal(whistles.length, 1);

  // Sensitivity updates forward to active native backend
  fallbackAuto.setSensitivity("low");
  assert.deepEqual(plugin.calls.setSensitivity, [{ sensitivity: "low" }]);

  // Teardown stops native plugin and removes listeners
  fallbackAuto.stop();
  assert.equal(fallbackAuto.getActiveBackend(), null);
  assert.equal(plugin.calls.stop, 1);
  assert.deepEqual(plugin.calls.removed.sort(), ["whistleError", "whistleFrame"]);

  // 3. preferNative: true on Android skips WebView completely
  const prefPlugin = makeFakeNativePlugin();
  const unusedWeb = makeFakeWebFactory({ result: { ok: true } });
  const prefAuto = createAutoWhistleController({
    nativePlugin: prefPlugin,
    preferNative: true,
    createWebController: unusedWeb.factory,
  });
  const prefRes = await prefAuto.start();
  assert.equal(prefRes.ok, true);
  assert.equal(prefRes.backend, "native");
  assert.equal(prefRes.usedFallback, false);
  assert.equal(unusedWeb.calls.start, 0);
  prefAuto.stop();
  assert.equal(prefPlugin.calls.stop, 1);

  // 4. NotAllowedError must NOT fall back to native
  const deniedPlugin = makeFakeNativePlugin();
  const webDenied = makeFakeWebFactory({
    result: { ok: false, code: "permission-denied", errorName: "NotAllowedError" },
    fireError: { code: "permission-denied", errorName: "NotAllowedError" },
  });
  const deniedErrors = [];
  const deniedAuto = createAutoWhistleController({
    nativePlugin: deniedPlugin,
    createWebController: webDenied.factory,
    onError: (e) => deniedErrors.push(e),
  });
  const deniedRes = await deniedAuto.start();
  assert.equal(deniedRes.ok, false);
  assert.equal(deniedRes.code, "permission-denied");
  assert.equal(deniedPlugin.calls.start.length, 0);
  assert.equal(deniedErrors.length, 1);

  // 5. If native fallback also rejects, surfaces diagnostic error cleanly
  const failingPlugin = makeFakeNativePlugin({
    rejectStart: Object.assign(new Error("AudioRecord busy"), {
      code: "mic-busy",
      data: { errorName: "NotReadableError" },
    }),
  });
  const webBusy2 = makeFakeWebFactory({
    result: { ok: false, code: "mic-busy", errorName: "NotReadableError" },
    fireError: { code: "mic-busy", errorName: "NotReadableError" },
  });
  const bothErrors = [];
  const bothAuto = createAutoWhistleController({
    nativePlugin: failingPlugin,
    createWebController: webBusy2.factory,
    onError: (e) => bothErrors.push(e),
  });
  const bothRes = await bothAuto.start();
  assert.equal(bothRes.ok, false);
  assert.equal(bothRes.code, "mic-busy");
  assert.equal(bothErrors.length, 1);
  assert.match(bothErrors[0].diagnostic.summary, /NotReadableError · web\+native:AudioRecord/);
});

test("app.js wires createAutoWhistleController and tears down Auto-listen on all exits", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const appSource = fs.readFileSync(path.resolve(__dirname, "..", "app.js"), "utf8");

  // ensureAutoListenController must prefer createAutoWhistleController with safe fallback guard
  const fnMatch = appSource.match(/function ensureAutoListenController\(\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(fnMatch, "expected ensureAutoListenController() in app.js");
  const fnBody = fnMatch[0];
  assert.match(fnBody, /api\.createAutoWhistleController/);
  assert.match(fnBody, /typeof api\.createAutoWhistleController === "function"/);
  assert.match(fnBody, /preferNative:\s*shouldPreferNativeWhistleAudio\(\)/);
  assert.match(fnBody, /autoListenController\s*=\s*null;\s*ctrl\.stop\(\);/);

  // startAutoListen clears controller handle on non-cancelled start failure
  const startMatch = appSource.match(/async function startAutoListen\(\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(startMatch, "expected startAutoListen() in app.js");
  assert.match(
    startMatch[0],
    /if\s*\(\s*autoListenController\s*===\s*ctrl\s*\)\s*\{\s*autoListenController\s*=\s*null;\s*ctrl\.stop\(\);\s*\}/
  );

  // Verify teardown hooks across all required lifecycle paths
  for (const name of [
    "syncTimerToSelection",
    "setCookMode",
    "handleWhistleIncrement",
    "handleWhistleReset",
    "handleStageComplete",
    "jumpToStage",
    "executeResetTimer",
    "closeCookingMode",
  ]) {
    const idx = appSource.indexOf(`function ${name}(`);
    assert.ok(idx !== -1, `expected function ${name} in app.js`);
    const snippet = appSource.slice(idx, idx + 1500);
    assert.match(snippet, /stopAutoListen\(/, `expected ${name}() to call stopAutoListen()`);
  }
});




