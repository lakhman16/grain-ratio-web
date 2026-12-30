package com.lakhman16.grainratio.whistleaudio;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.Arrays;

/**
 * Offline, in-memory Android AudioRecord fallback for hands-free pressure cooker
 * whistle detection when WebView getUserMedia() returns NotReadableError or when
 * explicitly preferred on Android native builds. Never records or saves audio.
 */
@CapacitorPlugin(
    name = "WhistleAudio",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class WhistleAudioPlugin extends Plugin {
    private static final String TAG = "WhistleAudio";
    private static final long FRAME_EMIT_INTERVAL_MS = 65L; // ~15 Hz

    private static final double LOW_BAND_MIN_HZ = 100.0;
    private static final double LOW_BAND_MAX_HZ = 900.0;
    private static final double WHISTLE_BAND_MIN_HZ = 2000.0;
    private static final double WHISTLE_BAND_MAX_HZ = 7500.0;

    private static final long CALIBRATION_MS = 1500L;
    private static final long SUSTAINED_MS = 1200L;
    private static final long DIP_TOLERANCE_MS = 200L;
    private static final long COOLDOWN_MS = 15000L;
    private static final double NOISE_EMA_ALPHA = 0.04;
    private static final double MAX_CALIBRATED_FLOOR = 140.0;

    private final Object stateLock = new Object();
    private volatile boolean running = false;
    private volatile String sensitivity = "medium";
    private volatile int sessionGen = 0;
    private Thread captureThread = null;
    private AudioRecord activeRecord = null;

    @PluginMethod
    public void start(PluginCall call) {
        String requestedSensitivity = normalizeSensitivity(call.getString("sensitivity", "medium"));
        sensitivity = requestedSensitivity;

        Context ctx = getContext();
        if (ctx == null) {
            call.reject("WhistleAudio error: Android context unavailable.", "unsupported");
            return;
        }

        boolean hasPermission =
            getPermissionState("microphone") == PermissionState.GRANTED ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;

        if (!hasPermission) {
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }

        startCaptureInternal(call, requestedSensitivity);
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        Context ctx = getContext();
        boolean granted =
            getPermissionState("microphone") == PermissionState.GRANTED ||
            (ctx != null &&
                ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED);
        if (!granted) {
            JSObject data = new JSObject();
            data.put("errorName", "NotAllowedError");
            call.reject("Microphone permission denied.", "permission-denied", null, data);
            return;
        }
        String requestedSensitivity = normalizeSensitivity(call.getString("sensitivity", sensitivity));
        startCaptureInternal(call, requestedSensitivity);
    }

    @PluginMethod
    public void setSensitivity(PluginCall call) {
        sensitivity = normalizeSensitivity(call.getString("sensitivity", "medium"));
        JSObject ret = new JSObject();
        ret.put("sensitivity", sensitivity);
        call.resolve(ret);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopCaptureInternal();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        stopCaptureInternal();
        super.handleOnDestroy();
    }

    private void startCaptureInternal(PluginCall call, String initialSensitivity) {
        stopCaptureInternal();
        sensitivity = initialSensitivity;

        final AudioConfig config = openAudioRecord();
        if (config == null || config.record == null) {
            JSObject data = new JSObject();
            data.put("errorName", "NotReadableError");
            call.reject("Could not initialize native AudioRecord.", "mic-busy", null, data);
            return;
        }

        final int gen;
        synchronized (stateLock) {
            gen = ++sessionGen;
            activeRecord = config.record;
            running = true;
        }

        try {
            config.record.startRecording();
        } catch (IllegalStateException | SecurityException err) {
            Log.w(TAG, "AudioRecord.startRecording() failed: " + err.getMessage());
            stopCaptureInternal();
            JSObject data = new JSObject();
            data.put(
                "errorName",
                err instanceof SecurityException ? "NotAllowedError" : "NotReadableError"
            );
            call.reject(
                "AudioRecord start failed: " + err.getMessage(),
                err instanceof SecurityException ? "permission-denied" : "mic-busy",
                err,
                data
            );
            return;
        }

        // Emit immediate initial frame so UI shows calibrating right away.
        emitFrame("calibrating", 0.0, 0.0, false, 0L, config.sourceName, config.sampleRate);

        final Thread worker = new Thread(() -> runCaptureLoop(config, gen), "GrainCueWhistleAudio");
        worker.setDaemon(true);
        synchronized (stateLock) {
            captureThread = worker;
        }
        worker.start();

        JSObject ret = new JSObject();
        ret.put("started", true);
        ret.put("backend", "native");
        ret.put("source", config.sourceName);
        ret.put("sampleRate", config.sampleRate);
        ret.put("fftSize", config.fftSize);
        call.resolve(ret);
    }

    private void stopCaptureInternal() {
        final Thread threadToJoin;
        final AudioRecord recordToRelease;
        synchronized (stateLock) {
            sessionGen += 1;
            running = false;
            recordToRelease = activeRecord;
            activeRecord = null;
            threadToJoin = captureThread;
            captureThread = null;
        }

        if (recordToRelease != null) {
            try {
                if (recordToRelease.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                    recordToRelease.stop();
                }
            } catch (IllegalStateException ignored) {
                // Already stopped.
            }
            try {
                recordToRelease.release();
            } catch (RuntimeException ignored) {
                // Already released.
            }
        }

        if (threadToJoin != null && threadToJoin != Thread.currentThread()) {
            threadToJoin.interrupt();
            try {
                threadToJoin.join(250L);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
        }
    }

    private AudioConfig openAudioRecord() {
        int[] sampleRates = new int[] { 48000, 44100, 16000 };
        int[] sources = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
            ? new int[] { MediaRecorder.AudioSource.UNPROCESSED, MediaRecorder.AudioSource.MIC }
            : new int[] { MediaRecorder.AudioSource.MIC };

        for (int source : sources) {
            String sourceName =
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N &&
                    source == MediaRecorder.AudioSource.UNPROCESSED)
                    ? "UNPROCESSED"
                    : "MIC";
            for (int sampleRate : sampleRates) {
                int minBuf = AudioRecord.getMinBufferSize(
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
                );
                if (minBuf <= 0) {
                    continue;
                }
                int fftSize = sampleRate >= 32000 ? 2048 : 1024;
                int bufferBytes = Math.max(minBuf * 2, fftSize * 4);
                AudioRecord candidate = null;
                try {
                    candidate = new AudioRecord(
                        source,
                        sampleRate,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT,
                        bufferBytes
                    );
                    if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                        return new AudioConfig(candidate, sampleRate, fftSize, sourceName);
                    }
                    candidate.release();
                } catch (IllegalArgumentException | SecurityException err) {
                    Log.w(TAG, "AudioRecord init failed (" + sourceName + "@" + sampleRate + "): " + err.getMessage());
                    if (candidate != null) {
                        try {
                            candidate.release();
                        } catch (RuntimeException ignored) {
                            // Ignore release errors.
                        }
                    }
                    if (err instanceof SecurityException) {
                        return null;
                    }
                }
            }
        }
        return null;
    }

    private void runCaptureLoop(AudioConfig config, int gen) {
        final int fftSize = config.fftSize;
        final int halfBins = fftSize / 2;
        final short[] pcm = new short[fftSize];
        final double[] window = buildHannWindow(fftSize);
        final double[] real = new double[fftSize];
        final double[] imag = new double[fftSize];
        final int[] byteBins = new int[halfBins];
        final WhistleDetectorState detector = new WhistleDetectorState();
        final double whistleMaxHz = Math.min(WHISTLE_BAND_MAX_HZ, config.sampleRate * 0.48);

        long lastEmitMs = 0L;
        int filled = 0;

        while (isSessionActive(gen)) {
            int read = config.record.read(pcm, filled, fftSize - filled);
            if (read < 0) {
                if (isSessionActive(gen)) {
                    emitError("mic-busy", "NotReadableError", "AudioRecord read error " + read);
                }
                break;
            }
            if (read == 0) {
                continue;
            }
            filled += read;
            if (filled < fftSize) {
                continue;
            }
            filled = 0;

            for (int i = 0; i < fftSize; i += 1) {
                real[i] = (pcm[i] / 32768.0) * window[i];
                imag[i] = 0.0;
            }
            computeFft(real, imag);

            // Convert linear FFT magnitude to Web Audio AnalyserNode-equivalent byte scale [-100 dB, -30 dB].
            final double norm = 2.0 / fftSize;
            for (int i = 0; i < halfBins; i += 1) {
                double mag = Math.hypot(real[i], imag[i]) * norm;
                double db = mag > 1e-9 ? 20.0 * Math.log10(mag) : -120.0;
                double scaled = ((db - (-100.0)) / 70.0) * 255.0;
                byteBins[i] = Math.max(0, Math.min(255, (int) Math.round(scaled)));
            }

            long nowMs = SystemClock.elapsedRealtime();
            FrameResult res = detector.processFrame(
                byteBins,
                config.sampleRate,
                fftSize,
                whistleMaxHz,
                nowMs,
                sensitivity
            );

            if (res.triggered || nowMs - lastEmitMs >= FRAME_EMIT_INTERVAL_MS) {
                lastEmitMs = nowMs;
                emitFrame(
                    res.state,
                    res.level,
                    res.progress,
                    res.triggered,
                    res.cooldownRemainingMs,
                    config.sourceName,
                    config.sampleRate
                );
            }
        }
    }

    private boolean isSessionActive(int gen) {
        synchronized (stateLock) {
            return running && sessionGen == gen && activeRecord != null;
        }
    }

    private void emitFrame(
        String state,
        double level,
        double progress,
        boolean triggered,
        long cooldownRemainingMs,
        String source,
        int sampleRate
    ) {
        JSObject payload = new JSObject();
        payload.put("state", state);
        payload.put("level", level);
        payload.put("progress", progress);
        payload.put("triggered", triggered);
        payload.put("cooldownRemainingMs", cooldownRemainingMs);
        payload.put("backend", "native");
        payload.put("source", source);
        payload.put("sampleRate", sampleRate);
        notifyListeners("whistleFrame", payload);
        if (triggered) {
            notifyListeners("whistleDetected", payload);
        }
    }

    private void emitError(String code, String errorName, String message) {
        JSObject payload = new JSObject();
        payload.put("code", code);
        payload.put("errorName", errorName);
        payload.put("message", message);
        payload.put("backend", "native");
        notifyListeners("whistleError", payload);
    }

    private static String normalizeSensitivity(String value) {
        if ("low".equals(value) || "high".equals(value) || "medium".equals(value)) {
            return value;
        }
        return "medium";
    }

    private static double[] buildHannWindow(int n) {
        double[] w = new double[n];
        double factor = (2.0 * Math.PI) / (n - 1);
        for (int i = 0; i < n; i += 1) {
            w[i] = 0.5 * (1.0 - Math.cos(factor * i));
        }
        return w;
    }

    // In-place iterative radix-2 Cooley-Tukey FFT.
    private static void computeFft(double[] real, double[] imag) {
        int n = real.length;
        int j = 0;
        for (int i = 0; i < n; i += 1) {
            if (i < j) {
                double tr = real[i];
                real[i] = real[j];
                real[j] = tr;
                double ti = imag[i];
                imag[i] = imag[j];
                imag[j] = ti;
            }
            int bit = n >> 1;
            while (bit > 0 && (j & bit) != 0) {
                j ^= bit;
                bit >>= 1;
            }
            j |= bit;
        }

        for (int len = 2; len <= n; len <<= 1) {
            double ang = -2.0 * Math.PI / len;
            double wlenR = Math.cos(ang);
            double wlenI = Math.sin(ang);
            for (int i = 0; i < n; i += len) {
                double wR = 1.0;
                double wI = 0.0;
                int half = len >> 1;
                for (int k = 0; k < half; k += 1) {
                    int idxA = i + k;
                    int idxB = idxA + half;
                    double uR = real[idxA];
                    double uI = imag[idxA];
                    double vR = real[idxB] * wR - imag[idxB] * wI;
                    double vI = real[idxB] * wI + imag[idxB] * wR;
                    real[idxA] = uR + vR;
                    imag[idxA] = uI + vI;
                    real[idxB] = uR - vR;
                    imag[idxB] = uI - vI;
                    double nextWR = wR * wlenR - wI * wlenI;
                    wI = wR * wlenI + wI * wlenR;
                    wR = nextWR;
                }
            }
        }
    }

    private static double computeBandEnergy(
        int[] bins,
        int sampleRate,
        int fftSize,
        double minHz,
        double maxHz,
        boolean harmonicBlend
    ) {
        double hzPerBin = (double) sampleRate / fftSize;
        int start = Math.max(0, (int) Math.ceil(minHz / hzPerBin));
        int end = Math.min(bins.length - 1, (int) Math.floor(maxHz / hzPerBin));
        if (end < start) {
            return 0.0;
        }
        int count = end - start + 1;
        int[] slice = new int[count];
        double sum = 0.0;
        for (int i = start; i <= end; i += 1) {
            int v = bins[i];
            slice[i - start] = v;
            sum += v;
        }
        double mean = sum / count;
        if (!harmonicBlend) {
            return mean;
        }
        Arrays.sort(slice);
        int topCount = Math.max(1, (int) Math.ceil(count * 0.25));
        double topSum = 0.0;
        for (int i = count - topCount; i < count; i += 1) {
            topSum += slice[i];
        }
        double topMean = topSum / topCount;
        return mean * 0.4 + topMean * 0.6;
    }

    private static double clamp01(double value) {
        if (value <= 0.0) return 0.0;
        if (value >= 1.0) return 1.0;
        return value;
    }

    private static final class AudioConfig {
        final AudioRecord record;
        final int sampleRate;
        final int fftSize;
        final String sourceName;

        AudioConfig(AudioRecord record, int sampleRate, int fftSize, String sourceName) {
            this.record = record;
            this.sampleRate = sampleRate;
            this.fftSize = fftSize;
            this.sourceName = sourceName;
        }
    }

    private static final class FrameResult {
        final String state;
        final double level;
        final double progress;
        final boolean triggered;
        final long cooldownRemainingMs;

        FrameResult(String state, double level, double progress, boolean triggered, long cooldownRemainingMs) {
            this.state = state;
            this.level = level;
            this.progress = progress;
            this.triggered = triggered;
            this.cooldownRemainingMs = cooldownRemainingMs;
        }
    }

    private static final class WhistleDetectorState {
        private Long startedAtMs = null;
        private boolean calibrated = false;
        private double calibSum = 0.0;
        private int calibCount = 0;
        private double noiseFloor = 12.0;
        private Long detectStartMs = null;
        private Long lastAboveMs = null;
        private Long cooldownUntilMs = null;

        private double computeLevel(double highEnergy, double threshold) {
            if (highEnergy <= 0.0) return 0.0;
            if (highEnergy <= noiseFloor) {
                return clamp01((highEnergy / Math.max(1.0, noiseFloor)) * 0.08);
            }
            double span = Math.max(12.0, threshold - noiseFloor);
            if (highEnergy <= threshold) {
                return clamp01(0.08 + ((highEnergy - noiseFloor) / span) * 0.6);
            }
            return clamp01(0.68 + ((highEnergy - threshold) / 55.0) * 0.32);
        }

        FrameResult processFrame(
            int[] bins,
            int sampleRate,
            int fftSize,
            double whistleMaxHz,
            long timestampMs,
            String sensitivity
        ) {
            final double margin;
            final double minRatio;
            final double minAbsHigh;
            if ("low".equals(sensitivity)) {
                margin = 48.0;
                minRatio = 1.55;
                minAbsHigh = 72.0;
            } else if ("high".equals(sensitivity)) {
                margin = 22.0;
                minRatio = 1.12;
                minAbsHigh = 36.0;
            } else {
                margin = 34.0;
                minRatio = 1.3;
                minAbsHigh = 52.0;
            }

            if (startedAtMs == null) {
                startedAtMs = timestampMs;
            }

            double lowEnergy = computeBandEnergy(bins, sampleRate, fftSize, LOW_BAND_MIN_HZ, LOW_BAND_MAX_HZ, false);
            double highEnergy = computeBandEnergy(bins, sampleRate, fftSize, WHISTLE_BAND_MIN_HZ, whistleMaxHz, true);
            double highToLowRatio = highEnergy / Math.max(8.0, lowEnergy);

            if (!calibrated) {
                long elapsedCalib = Math.max(0L, timestampMs - startedAtMs);
                calibSum += highEnergy;
                calibCount += 1;
                noiseFloor = Math.min(MAX_CALIBRATED_FLOOR, calibSum / calibCount);
                if (elapsedCalib >= CALIBRATION_MS) {
                    calibrated = true;
                } else {
                    double threshold = Math.max(minAbsHigh, noiseFloor + margin);
                    return new FrameResult(
                        "calibrating",
                        computeLevel(highEnergy, threshold),
                        clamp01((double) elapsedCalib / CALIBRATION_MS),
                        false,
                        0L
                    );
                }
            }

            double threshold = Math.max(minAbsHigh, noiseFloor + margin);
            boolean isCandidate = highEnergy >= threshold && highToLowRatio >= minRatio;
            double level = computeLevel(highEnergy, threshold);

            if (cooldownUntilMs != null) {
                long remaining = cooldownUntilMs - timestampMs;
                if (remaining > 0L) {
                    if (!isCandidate && highEnergy < noiseFloor + margin * 0.5) {
                        noiseFloor = noiseFloor * (1.0 - NOISE_EMA_ALPHA)
                            + Math.min(MAX_CALIBRATED_FLOOR, highEnergy) * NOISE_EMA_ALPHA;
                    }
                    return new FrameResult("cooldown", level, 0.0, false, remaining);
                }
                cooldownUntilMs = null;
            }

            if (isCandidate) {
                if (detectStartMs == null) {
                    detectStartMs = timestampMs;
                }
                lastAboveMs = timestampMs;
                long holdElapsed = Math.max(0L, timestampMs - detectStartMs);
                double progress = clamp01((double) holdElapsed / SUSTAINED_MS);
                if (holdElapsed >= SUSTAINED_MS) {
                    detectStartMs = null;
                    lastAboveMs = null;
                    cooldownUntilMs = timestampMs + COOLDOWN_MS;
                    return new FrameResult("cooldown", level, 1.0, true, COOLDOWN_MS);
                }
                return new FrameResult("detecting", level, progress, false, 0L);
            }

            if (detectStartMs != null && lastAboveMs != null) {
                long dipMs = Math.max(0L, timestampMs - lastAboveMs);
                if (dipMs <= DIP_TOLERANCE_MS) {
                    long holdElapsed = Math.max(0L, timestampMs - detectStartMs);
                    return new FrameResult(
                        "detecting",
                        level,
                        clamp01((double) holdElapsed / SUSTAINED_MS),
                        false,
                        0L
                    );
                }
                detectStartMs = null;
                lastAboveMs = null;
            }

            noiseFloor = noiseFloor * (1.0 - NOISE_EMA_ALPHA)
                + Math.min(MAX_CALIBRATED_FLOOR, highEnergy) * NOISE_EMA_ALPHA;
            return new FrameResult("listening", level, 0.0, false, 0L);
        }
    }
}
