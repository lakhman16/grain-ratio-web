(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GrainCueWhistleDetector = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LOW_BAND_MIN_HZ = 100;
  const LOW_BAND_MAX_HZ = 900;
  const WHISTLE_BAND_MIN_HZ = 2000;
  const WHISTLE_BAND_MAX_HZ = 7500;

  const CALIBRATION_MS = 1500;
  const SUSTAINED_MS = 1200;
  const DIP_TOLERANCE_MS = 200;
  const COOLDOWN_MS = 15000;
  const NOISE_EMA_ALPHA = 0.04;
  const MAX_CALIBRATED_FLOOR = 140;

  const DEFAULT_FFT_SIZE = 2048;
  const DEFAULT_SMOOTHING = 0.4;
  const DEFAULT_POLL_INTERVAL_MS = 60; // ~16.7 Hz

  const SENSITIVITY_PROFILES = Object.freeze({
    low: Object.freeze({
      margin: 48,
      minRatio: 1.55,
      minAbsoluteHigh: 72
    }),
    medium: Object.freeze({
      margin: 34,
      minRatio: 1.3,
      minAbsoluteHigh: 52
    }),
    high: Object.freeze({
      margin: 22,
      minRatio: 1.12,
      minAbsoluteHigh: 36
    })
  });

  function normalizeSensitivity(value) {
    if (value === "low" || value === "high" || value === "medium") {
      return value;
    }
    return "medium";
  }

  function clamp01(value) {
    if (!Number.isFinite(value)) return 0;
    if (value <= 0) return 0;
    if (value >= 1) return 1;
    return value;
  }

  function computeBandStats(bins, sampleRate, fftSize, minHz, maxHz) {
    if (!bins || !bins.length || !Number.isFinite(sampleRate) || sampleRate <= 0) {
      return { mean: 0, peakQuarterMean: 0, count: 0 };
    }
    const effectiveFftSize = Number.isFinite(fftSize) && fftSize > 0 ? fftSize : bins.length * 2;
    const hzPerBin = sampleRate / effectiveFftSize;
    if (hzPerBin <= 0) {
      return { mean: 0, peakQuarterMean: 0, count: 0 };
    }

    const startBin = Math.max(0, Math.ceil(minHz / hzPerBin));
    const endBin = Math.min(bins.length - 1, Math.floor(maxHz / hzPerBin));
    if (endBin < startBin) {
      return { mean: 0, peakQuarterMean: 0, count: 0 };
    }

    const count = endBin - startBin + 1;
    const values = new Array(count);
    let sum = 0;
    for (let i = startBin; i <= endBin; i += 1) {
      const raw = Number(bins[i]);
      const v = Number.isFinite(raw) ? Math.max(0, Math.min(255, raw)) : 0;
      values[i - startBin] = v;
      sum += v;
    }

    const mean = sum / count;
    // Blend top-quartile mean so narrowband whistle harmonics are captured
    // without letting single-bin glitches trigger false positives.
    values.sort((a, b) => b - a);
    const topCount = Math.max(1, Math.ceil(count * 0.25));
    let topSum = 0;
    for (let i = 0; i < topCount; i += 1) {
      topSum += values[i];
    }
    const peakQuarterMean = topSum / topCount;

    return { mean, peakQuarterMean, count };
  }

  function computeBandEnergy(bins, sampleRate, fftSize, minHz, maxHz, options) {
    const stats = computeBandStats(bins, sampleRate, fftSize, minHz, maxHz);
    if (stats.count === 0) return 0;
    const useHarmonicBlend = Boolean(options && options.harmonicBlend);
    if (useHarmonicBlend) {
      return stats.mean * 0.4 + stats.peakQuarterMean * 0.6;
    }
    return stats.mean;
  }

  function createWhistleDetector(options) {
    const opts = options || {};
    const calibrationMs = Number.isFinite(opts.calibrationMs) ? Math.max(0, opts.calibrationMs) : CALIBRATION_MS;
    const sustainedMs = Number.isFinite(opts.sustainedMs) ? Math.max(100, opts.sustainedMs) : SUSTAINED_MS;
    const dipToleranceMs = Number.isFinite(opts.dipToleranceMs) ? Math.max(0, opts.dipToleranceMs) : DIP_TOLERANCE_MS;
    const cooldownMs = Number.isFinite(opts.cooldownMs) ? Math.max(0, opts.cooldownMs) : COOLDOWN_MS;
    const emaAlpha = Number.isFinite(opts.noiseEmaAlpha) ? opts.noiseEmaAlpha : NOISE_EMA_ALPHA;

    let currentSensitivity = normalizeSensitivity(opts.sensitivity);
    let startedAtMs = null;
    let calibrated = calibrationMs === 0;
    let calibSum = 0;
    let calibCount = 0;
    let noiseFloor = 12;

    let detectStartMs = null;
    let lastAboveMs = null;
    let cooldownUntilMs = null;

    function reset() {
      startedAtMs = null;
      calibrated = calibrationMs === 0;
      calibSum = 0;
      calibCount = 0;
      noiseFloor = 12;
      detectStartMs = null;
      lastAboveMs = null;
      cooldownUntilMs = null;
    }

    function setSensitivity(next) {
      currentSensitivity = normalizeSensitivity(next);
    }

    function getSensitivity() {
      return currentSensitivity;
    }

    function computeLevel(highEnergy, threshold) {
      if (highEnergy <= 0) return 0;
      if (highEnergy <= noiseFloor) {
        return clamp01((highEnergy / Math.max(1, noiseFloor)) * 0.08);
      }
      const span = Math.max(12, threshold - noiseFloor);
      if (highEnergy <= threshold) {
        return clamp01(0.08 + ((highEnergy - noiseFloor) / span) * 0.6);
      }
      return clamp01(0.68 + ((highEnergy - threshold) / 55) * 0.32);
    }

    function processFrame(input) {
      const frame = input || {};
      const bins = frame.bins;
      const sampleRate = Number(frame.sampleRate) || 48000;
      const fftSize = Number(frame.fftSize) || (bins && bins.length ? bins.length * 2 : DEFAULT_FFT_SIZE);
      const timestampMs = Number.isFinite(frame.timestampMs) ? frame.timestampMs : Date.now();
      const sensitivity = frame.sensitivity !== undefined
        ? normalizeSensitivity(frame.sensitivity)
        : currentSensitivity;
      const profile = SENSITIVITY_PROFILES[sensitivity];

      if (startedAtMs === null) {
        startedAtMs = timestampMs;
      }

      const lowEnergy = computeBandEnergy(bins, sampleRate, fftSize, LOW_BAND_MIN_HZ, LOW_BAND_MAX_HZ);
      const highEnergy = computeBandEnergy(
        bins,
        sampleRate,
        fftSize,
        WHISTLE_BAND_MIN_HZ,
        WHISTLE_BAND_MAX_HZ,
        { harmonicBlend: true }
      );
      const highToLowRatio = highEnergy / Math.max(8, lowEnergy);

      // Gate 1: Adaptive baseline calibration window
      if (!calibrated) {
        const elapsedCalib = Math.max(0, timestampMs - startedAtMs);
        calibSum += highEnergy;
        calibCount += 1;
        noiseFloor = Math.min(MAX_CALIBRATED_FLOOR, calibSum / calibCount);
        if (elapsedCalib >= calibrationMs) {
          calibrated = true;
        } else {
          const threshold = Math.max(profile.minAbsoluteHigh, noiseFloor + profile.margin);
          return {
            state: "calibrating",
            level: computeLevel(highEnergy, threshold),
            progress: clamp01(elapsedCalib / Math.max(1, calibrationMs)),
            triggered: false,
            cooldownRemainingMs: 0
          };
        }
      }

      const threshold = Math.max(profile.minAbsoluteHigh, noiseFloor + profile.margin);
      const isWhistleCandidate =
        highEnergy >= threshold && highToLowRatio >= profile.minRatio;
      const level = computeLevel(highEnergy, threshold);

      // Gate 4: Refractory cooldown
      if (cooldownUntilMs !== null) {
        const remaining = cooldownUntilMs - timestampMs;
        if (remaining > 0) {
          // Do not raise noise floor during trailing steam hiss
          if (!isWhistleCandidate && highEnergy < noiseFloor + profile.margin * 0.5) {
            noiseFloor = noiseFloor * (1 - emaAlpha) + Math.min(MAX_CALIBRATED_FLOOR, highEnergy) * emaAlpha;
          }
          return {
            state: "cooldown",
            level,
            progress: 0,
            triggered: false,
            cooldownRemainingMs: Math.ceil(remaining)
          };
        }
        cooldownUntilMs = null;
      }

      // Gate 2 & 3: Sustained whistle-band energy + spectral ratio with brief dip tolerance
      if (isWhistleCandidate) {
        if (detectStartMs === null) {
          detectStartMs = timestampMs;
        }
        lastAboveMs = timestampMs;
        const holdElapsed = Math.max(0, timestampMs - detectStartMs);
        const progress = clamp01(holdElapsed / sustainedMs);

        if (holdElapsed >= sustainedMs) {
          detectStartMs = null;
          lastAboveMs = null;
          cooldownUntilMs = timestampMs + cooldownMs;
          return {
            state: "cooldown",
            level,
            progress: 1,
            triggered: true,
            cooldownRemainingMs: cooldownMs
          };
        }

        return {
          state: "detecting",
          level,
          progress,
          triggered: false,
          cooldownRemainingMs: 0
        };
      }

      // Candidate sputtering dip tolerance (<= 200 ms)
      if (detectStartMs !== null && lastAboveMs !== null) {
        const dipMs = Math.max(0, timestampMs - lastAboveMs);
        if (dipMs <= dipToleranceMs) {
          const holdElapsed = Math.max(0, timestampMs - detectStartMs);
          return {
            state: "detecting",
            level,
            progress: clamp01(holdElapsed / sustainedMs),
            triggered: false,
            cooldownRemainingMs: 0
          };
        }
        detectStartMs = null;
        lastAboveMs = null;
      }

      // Adapt baseline slowly ONLY during non-whistle frames
      noiseFloor = noiseFloor * (1 - emaAlpha) + Math.min(MAX_CALIBRATED_FLOOR, highEnergy) * emaAlpha;

      return {
        state: "listening",
        level,
        progress: 0,
        triggered: false,
        cooldownRemainingMs: 0
      };
    }

    return {
      processFrame,
      setSensitivity,
      getSensitivity,
      getNoiseFloor: () => noiseFloor,
      reset
    };
  }

  const RAW_AUDIO_CONSTRAINTS = Object.freeze({
    audio: Object.freeze({
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    })
  });
  const FALLBACK_AUDIO_CONSTRAINTS = Object.freeze({ audio: true });
  const DEFAULT_RETRY_DELAY_MS = 250;
  const FALLBACK_RETRY_ERROR_NAMES = new Set([
    "NotReadableError",
    "OverconstrainedError",
    "AbortError"
  ]);

  function mapMicError(err) {
    const name = err && typeof err.name === "string" ? err.name : "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
      return { code: "permission-denied", errorName: name, error: err };
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return { code: "no-mic", errorName: name, error: err };
    }
    if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
      return { code: "mic-busy", errorName: name, error: err };
    }
    return { code: "error", errorName: name, error: err };
  }

  async function diagnoseAudioCapture(options) {
    const opts = options || {};
    const mediaDevices =
      opts.mediaDevices !== undefined
        ? opts.mediaDevices
        : typeof navigator !== "undefined"
          ? navigator.mediaDevices
          : null;
    const permissions =
      opts.permissions !== undefined
        ? opts.permissions
        : typeof navigator !== "undefined"
          ? navigator.permissions
          : null;
    const AudioCtx =
      opts.AudioContextCtor !== undefined
        ? opts.AudioContextCtor
        : typeof window !== "undefined"
          ? window.AudioContext || window.webkitAudioContext || null
          : typeof globalThis !== "undefined"
            ? globalThis.AudioContext || globalThis.webkitAudioContext || null
            : null;
    const error = opts.error || null;
    const errorName =
      (typeof opts.errorName === "string" && opts.errorName) ||
      (error && typeof error.name === "string" ? error.name : "");
    const errorMessage =
      (typeof opts.errorMessage === "string" && opts.errorMessage) ||
      (error && typeof error.message === "string" ? error.message : "");
    const attempt = typeof opts.attempt === "string" ? opts.attempt : "";

    // 1. mediaDevices & enumerateDevices audio-input count (never throws if restricted)
    const hasMediaDevices = Boolean(
      mediaDevices && typeof mediaDevices.getUserMedia === "function"
    );
    let audioInputCount = null;
    let enumerateStatus = "unavailable";
    if (mediaDevices && typeof mediaDevices.enumerateDevices === "function") {
      try {
        const devices = await mediaDevices.enumerateDevices();
        if (Array.isArray(devices)) {
          audioInputCount = devices.filter((d) => d && d.kind === "audioinput").length;
          enumerateStatus = "ok";
        } else {
          enumerateStatus = "empty";
        }
      } catch (enumErr) {
        const enumName = enumErr && typeof enumErr.name === "string" ? enumErr.name : "error";
        enumerateStatus = `error:${enumName}`;
      }
    }

    // 2. Permissions API state for microphone (if supported)
    let permissionState = "unavailable";
    if (permissions && typeof permissions.query === "function") {
      try {
        const status = await permissions.query({ name: "microphone" });
        if (status && typeof status.state === "string") {
          permissionState = status.state;
        }
      } catch {
        permissionState = "unsupported";
      }
    }

    // 3. Standalone AudioContext construction/resume probe (always closed immediately)
    let audioContextStatus = "missing";
    if (typeof AudioCtx === "function") {
      let probeCtx = null;
      try {
        probeCtx = new AudioCtx();
        if (probeCtx.state === "suspended" && typeof probeCtx.resume === "function") {
          await probeCtx.resume().catch(() => {});
        }
        audioContextStatus = probeCtx.state === "suspended" ? "suspended" : "ok";
      } catch (ctxErr) {
        const ctxName = ctxErr && typeof ctxErr.name === "string" ? ctxErr.name : "error";
        audioContextStatus = `error:${ctxName}`;
      } finally {
        if (probeCtx && typeof probeCtx.close === "function") {
          try {
            const closed = probeCtx.close();
            if (closed && typeof closed.catch === "function") {
              closed.catch(() => {});
            }
          } catch {
            // Ignore close errors in diagnostic probe
          }
        }
      }
    }

    // 4. Compact classification code & human-scannable summary
    let diagCode = "diag:unknown";
    if (!hasMediaDevices) {
      diagCode = "diag:no-media-devices";
    } else if (
      permissionState === "denied" ||
      errorName === "NotAllowedError" ||
      errorName === "PermissionDeniedError" ||
      errorName === "SecurityError"
    ) {
      diagCode = "diag:perm-denied";
    } else if (audioInputCount === 0) {
      diagCode = "diag:no-input";
    } else if (audioContextStatus !== "ok") {
      diagCode = "diag:audio-ctx";
    } else if (errorName === "OverconstrainedError") {
      diagCode = "diag:constraints";
    } else if (
      errorName === "NotReadableError" ||
      errorName === "AbortError" ||
      errorName === "TrackStartError"
    ) {
      diagCode = "diag:audio-hal";
    }

    const parts = [];
    if (errorName) parts.push(errorName);
    if (attempt) parts.push(attempt);
    if (audioInputCount !== null) {
      parts.push(`${audioInputCount} ${audioInputCount === 1 ? "input" : "inputs"}`);
    } else if (enumerateStatus !== "unavailable") {
      parts.push("enum:err");
    }
    if (
      permissionState === "granted" ||
      permissionState === "denied" ||
      permissionState === "prompt"
    ) {
      parts.push(`perm:${permissionState}`);
    }
    if (audioContextStatus !== "ok") {
      parts.push(`ctx:${audioContextStatus}`);
    }
    if (parts.length === 0) {
      parts.push(diagCode);
    }

    return {
      hasMediaDevices,
      audioInputCount,
      enumerateStatus,
      permissionState,
      audioContextStatus,
      attempt,
      errorName,
      errorMessage,
      diagCode,
      summary: parts.join(" · ")
    };
  }

  function createWhistleMicController(options) {
    const opts = options || {};
    const detector = opts.detector || createWhistleDetector({ sensitivity: opts.sensitivity });
    const pollIntervalMs = Number.isFinite(opts.pollIntervalMs)
      ? Math.max(25, opts.pollIntervalMs)
      : DEFAULT_POLL_INTERVAL_MS;
    const retryDelayMs = Number.isFinite(opts.retryDelayMs)
      ? Math.max(0, opts.retryDelayMs)
      : DEFAULT_RETRY_DELAY_MS;
    const onFrame = typeof opts.onFrame === "function" ? opts.onFrame : () => {};
    const onWhistle = typeof opts.onWhistle === "function" ? opts.onWhistle : () => {};
    const onError = typeof opts.onError === "function" ? opts.onError : () => {};

    const getMediaDevices = () => {
      if (opts.mediaDevices) return opts.mediaDevices;
      if (typeof navigator !== "undefined" && navigator.mediaDevices) {
        return navigator.mediaDevices;
      }
      return null;
    };

    const getPermissions = () => {
      if (opts.permissions !== undefined) return opts.permissions;
      if (typeof navigator !== "undefined" && navigator.permissions) {
        return navigator.permissions;
      }
      return null;
    };

    const getAudioContextCtor = () => {
      if (opts.AudioContextCtor) return opts.AudioContextCtor;
      if (typeof window !== "undefined") {
        return window.AudioContext || window.webkitAudioContext || null;
      }
      if (typeof globalThis !== "undefined") {
        return globalThis.AudioContext || globalThis.webkitAudioContext || null;
      }
      return null;
    };

    const setIntervalFn = opts.setIntervalFn || ((fn, ms) => globalThis.setInterval(fn, ms));
    const clearIntervalFn = opts.clearIntervalFn || ((id) => globalThis.clearInterval(id));
    const sleepFn =
      opts.sleepFn || ((ms) => new Promise((resolve) => globalThis.setTimeout(resolve, ms)));
    const nowFn = opts.nowFn || (() => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now()));

    let active = false;
    let sessionToken = 0;
    let stream = null;
    let audioCtx = null;
    let sourceNode = null;
    let analyserNode = null;
    let pollId = null;
    let bins = null;

    function cleanupNodes(targetStream, targetCtx, targetSource) {
      if (targetSource && typeof targetSource.disconnect === "function") {
        try {
          targetSource.disconnect();
        } catch {
          // Ignore disconnect errors on teardown
        }
      }
      if (targetStream && typeof targetStream.getTracks === "function") {
        try {
          for (const track of targetStream.getTracks()) {
            if (track && typeof track.stop === "function") {
              track.stop();
            }
          }
        } catch {
          // Ignore track stop errors on teardown
        }
      }
      if (targetCtx && typeof targetCtx.close === "function") {
        try {
          const closed = targetCtx.close();
          if (closed && typeof closed.catch === "function") {
            closed.catch(() => {});
          }
        } catch {
          // Ignore close errors on teardown
        }
      }
    }

    function stop() {
      sessionToken += 1;
      active = false;
      if (pollId !== null) {
        clearIntervalFn(pollId);
        pollId = null;
      }
      const prevStream = stream;
      const prevCtx = audioCtx;
      const prevSource = sourceNode;
      stream = null;
      audioCtx = null;
      sourceNode = null;
      analyserNode = null;
      bins = null;
      cleanupNodes(prevStream, prevCtx, prevSource);
    }

    async function attemptOpen(mediaDevices, AudioCtx, constraints, token) {
      let acquiredStream = null;
      let acquiredCtx = null;
      let acquiredSource = null;

      try {
        acquiredStream = await mediaDevices.getUserMedia(constraints);

        // Stopped while waiting for permission dialog: immediately release mic
        if (token !== sessionToken) {
          cleanupNodes(acquiredStream, null, null);
          return { cancelled: true };
        }

        acquiredCtx = new AudioCtx();
        if (acquiredCtx.state === "suspended" && typeof acquiredCtx.resume === "function") {
          await acquiredCtx.resume().catch(() => {});
        }
        if (token !== sessionToken) {
          cleanupNodes(acquiredStream, acquiredCtx, null);
          return { cancelled: true };
        }

        acquiredSource = acquiredCtx.createMediaStreamSource(acquiredStream);
        const analyser = acquiredCtx.createAnalyser();
        analyser.fftSize = DEFAULT_FFT_SIZE;
        analyser.smoothingTimeConstant = DEFAULT_SMOOTHING;
        // Connect source -> analyser only (never to destination to prevent feedback)
        acquiredSource.connect(analyser);

        return {
          ok: true,
          stream: acquiredStream,
          audioCtx: acquiredCtx,
          sourceNode: acquiredSource,
          analyser
        };
      } catch (err) {
        cleanupNodes(acquiredStream, acquiredCtx, acquiredSource);
        if (token !== sessionToken) {
          return { cancelled: true };
        }
        return { ok: false, error: err };
      }
    }

    async function start() {
      if (active) {
        return { ok: true, alreadyActive: true };
      }
      const mediaDevices = getMediaDevices();
      const AudioCtx = getAudioContextCtor();
      if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function" || !AudioCtx) {
        const info = { code: "unsupported", errorName: "", error: null };
        onError(info);
        return { ok: false, code: info.code, errorName: info.errorName };
      }

      const token = ++sessionToken;
      let usedFallback = false;
      let opened = await attemptOpen(mediaDevices, AudioCtx, RAW_AUDIO_CONSTRAINTS, token);

      if (opened.cancelled) {
        return { ok: false, code: "cancelled", errorName: "" };
      }

      if (!opened.ok) {
        const errName = opened.error && typeof opened.error.name === "string" ? opened.error.name : "";
        if (FALLBACK_RETRY_ERROR_NAMES.has(errName)) {
          await sleepFn(retryDelayMs);
          if (token !== sessionToken) {
            return { ok: false, code: "cancelled", errorName: "" };
          }
          usedFallback = true;
          opened = await attemptOpen(mediaDevices, AudioCtx, FALLBACK_AUDIO_CONSTRAINTS, token);
          if (opened.cancelled) {
            return { ok: false, code: "cancelled", errorName: "" };
          }
        }
      }

      if (!opened.ok) {
        const mapped = mapMicError(opened.error);
        const failedAttempt = usedFallback ? "raw+fallback" : "raw";
        let diagnostic = null;
        try {
          diagnostic = await diagnoseAudioCapture({
            mediaDevices,
            permissions: getPermissions(),
            AudioContextCtor: AudioCtx,
            error: opened.error,
            errorName: mapped.errorName,
            attempt: failedAttempt
          });
        } catch {
          diagnostic = null;
        }
        const errorInfo = {
          code: mapped.code,
          errorName: mapped.errorName,
          attempt: failedAttempt,
          diagnostic,
          error: mapped.error
        };
        onError(errorInfo);
        return {
          ok: false,
          code: mapped.code,
          errorName: mapped.errorName,
          attempt: failedAttempt,
          diagnostic
        };
      }

      stream = opened.stream;
      audioCtx = opened.audioCtx;
      sourceNode = opened.sourceNode;
      analyserNode = opened.analyser;
      bins = new Uint8Array(analyserNode.frequencyBinCount);
      detector.reset();
      active = true;

      const tick = () => {
        if (!active || !analyserNode || !audioCtx || !bins) return;
        analyserNode.getByteFrequencyData(bins);
        const result = detector.processFrame({
          bins,
          sampleRate: audioCtx.sampleRate || 48000,
          fftSize: analyserNode.fftSize || DEFAULT_FFT_SIZE,
          timestampMs: nowFn()
        });
        onFrame(result);
        if (result.triggered) {
          onWhistle(result);
        }
      };

      // Emit immediate initial frame so UI shows calibrating right away
      onFrame({
        state: "calibrating",
        level: 0,
        progress: 0,
        triggered: false,
        cooldownRemainingMs: 0
      });
      pollId = setIntervalFn(tick, pollIntervalMs);

      return { ok: true, usedFallback };
    }

    function setSensitivity(level) {
      detector.setSensitivity(level);
    }

    function isActive() {
      return active;
    }

    return {
      start,
      stop,
      setSensitivity,
      isActive,
      detector
    };
  }

  return {
    LOW_BAND_MIN_HZ,
    LOW_BAND_MAX_HZ,
    WHISTLE_BAND_MIN_HZ,
    WHISTLE_BAND_MAX_HZ,
    CALIBRATION_MS,
    SUSTAINED_MS,
    DIP_TOLERANCE_MS,
    COOLDOWN_MS,
    DEFAULT_FFT_SIZE,
    DEFAULT_SMOOTHING,
    DEFAULT_POLL_INTERVAL_MS,
    SENSITIVITY_PROFILES,
    normalizeSensitivity,
    computeBandStats,
    computeBandEnergy,
    createWhistleDetector,
    createWhistleMicController,
    diagnoseAudioCapture,
    mapMicError
  };
});
