package com.lakhman16.grainratio.livetimer;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "LiveTimer")
public class LiveTimerPlugin extends Plugin {
    private static final String TAG = "LiveTimer";
    private static final String LEGACY_LIVE_CHANNEL_ID = "grainratio-live-timer";
    static final String LIVE_CHANNEL_ID = "grainratio-live-timer-v2";
    private static final String LIVE_CHANNEL_NAME = "Live Stage Countdown";
    private static final String LIVE_CHANNEL_DESCRIPTION =
            "Silent live countdown timer shown in the status bar while a GrainCue stage is running.";

    private static final String LEGACY_ALARM_CHANNEL_ID = "grainratio-alarm-v4";
    static final String ALARM_CHANNEL_ID = "grainratio-alarm-v5";
    private static final String ALARM_CHANNEL_NAME = "Stage Complete Alarm";
    private static final String ALARM_CHANNEL_DESCRIPTION =
            "High-priority repeating alarm that rings when a GrainCue stage finishes.";

    static final int LIVE_NOTIFICATION_ID = 1001;
    static final int ALARM_NOTIFICATION_ID = 1002;

    static final int REQ_LIVE_CONTENT = 1001;
    static final int REQ_ALARM_CONTENT = 1002;
    static final int REQ_ALARM_STOP = 1003;
    static final int REQ_ALARM_DELETE = 1004;
    static final int REQ_ALARM_SHOW = 1005;
    static final int REQ_ALARM_FIRE = 1006;
    static final int REQ_ALARM_START_NEXT = 1007;
    static final int REQ_ALARM_FULL_SCREEN = 1008;

    static final String ACTION_FIRE_ALARM = "com.lakhman16.grainratio.livetimer.ACTION_FIRE_ALARM";
    static final String ACTION_STOP_ALARM = "STOP_ALARM";
    static final String ACTION_DELETE_ALARM = "DELETE_ALARM";
    static final String ACTION_START_NEXT_STAGE = "START_NEXT_STAGE";

    static final String EXTRA_ALARM_TITLE = "alarmTitle";
    static final String EXTRA_ALARM_BODY = "alarmBody";
    static final String EXTRA_NEXT_ACTION_LABEL = "nextActionLabel";

    static final String PREFS_NAME = "grainratio_live_timer_state";
    static final String KEY_STATE = "state";
    static final String KEY_STAGE_INDEX = "stageIndex";
    static final String KEY_END_TIME_MS = "endTimeMs";
    static final String KEY_ENABLE_ALARM = "enableAlarm";
    static final String KEY_REMAINING_STAGES_JSON = "remainingStagesJson";
    static final String KEY_NEXT_ACTION_LABEL = "nextActionLabel";
    static final String KEY_DISMISS_LABEL = "dismissLabel";
    static final String KEY_NEXT_READY_PREFIX = "nextReadyPrefix";
    static final String KEY_NEXT_READY_BODY = "nextReadyBody";
    static final String KEY_UPDATED_AT_MS = "updatedAtMs";
    static final String KEY_PENDING_SYNC = "pendingSync";

    static final String STATE_RUNNING = "RUNNING";
    static final String STATE_RINGING = "RINGING";
    static final String STATE_NEXT_READY = "NEXT_READY";
    static final String STATE_IDLE = "IDLE";

    static final long[] ALARM_VIBRATION_PATTERN = new long[]{0, 500, 250, 500};

    @Override
    public void load() {
        Context context = getContext();
        ensureLiveChannel(context);
        ensureAlarmChannel(context);
    }

    @PluginMethod
    public void start(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.reject("LiveTimer error: Android context is unavailable.");
                return;
            }

            String title = call.getString("title", "GrainCue Timer");
            String body = call.getString("body", "Tap to return to timer");
            String alarmTitle = call.getString("alarmTitle");
            if (alarmTitle == null || alarmTitle.trim().isEmpty()) {
                alarmTitle = title + " complete";
            }
            String alarmBody = call.getString("alarmBody");
            if (alarmBody == null || alarmBody.trim().isEmpty()) {
                alarmBody = body;
            }
            String nextActionLabel = call.getString("nextActionLabel", "");
            if (nextActionLabel == null) {
                nextActionLabel = "";
            } else {
                nextActionLabel = nextActionLabel.trim();
            }
            String dismissLabel = call.getString("dismissLabel", "");
            String nextReadyPrefix = call.getString("nextReadyPrefix", "");
            String nextReadyBody = call.getString("nextReadyBody", "");

            JSObject data = call.getData();
            boolean enableAlarm = data == null || data.optBoolean("enableAlarm", true);
            int currentStageIndex = data != null ? data.optInt("currentStageIndex", -1) : -1;
            JSONArray rawRemainingStages = data != null ? data.optJSONArray("remainingStages") : null;
            JSONArray remainingStages = sanitizeRemainingStages(rawRemainingStages);

            double rawEndTime = data != null ? data.optDouble("endTimeMs", 0) : 0;
            if (Double.isNaN(rawEndTime) || Double.isInfinite(rawEndTime) || rawEndTime <= 0) {
                String msg = "endTimeMs is required and must be a positive epoch timestamp in milliseconds.";
                Log.e(TAG, msg + " Received: " + rawEndTime);
                call.reject("LiveTimer error: " + msg);
                return;
            }

            long endTimeMs = Math.round(rawEndTime);
            if (endTimeMs <= 0) {
                String msg = "endTimeMs must be greater than 0.";
                Log.e(TAG, msg + " Received: " + endTimeMs);
                call.reject("LiveTimer error: " + msg);
                return;
            }

            long now = System.currentTimeMillis();
            if (endTimeMs <= now) {
                cancelLiveNotification(context);
                cancelAlarm(context);
                LiveTimerAlarmActivity.finishIfOpen();
                saveIdleState(context, false);
                JSObject result = new JSObject();
                result.put("started", false);
                result.put("alarmScheduled", false);
                result.put("reason", "expired");
                call.resolve(result);
                return;
            }

            ensureLiveChannel(context);
            ensureAlarmChannel(context);

            // Any stale completion notification from an earlier stage should be cleared when starting.
            cancelAlarmNotification(context);
            LiveTimerAlarmActivity.finishIfOpen();

            if (!hasNotificationPermission(context)) {
                Log.w(TAG, "Notification permission not granted; skipping live timer notification and alarm.");
                saveIdleState(context, false);
                JSObject result = new JSObject();
                result.put("started", false);
                result.put("alarmScheduled", false);
                result.put("reason", "permission_denied");
                call.resolve(result);
                return;
            }

            postLiveCountdownNotification(context, title, body, endTimeMs);

            boolean alarmScheduled = false;
            boolean exactAlarm = false;
            if (enableAlarm) {
                AlarmScheduleResult scheduleResult =
                        scheduleAlarm(context, endTimeMs, alarmTitle, alarmBody, nextActionLabel);
                alarmScheduled = scheduleResult.scheduled;
                exactAlarm = scheduleResult.exact;
            } else {
                cancelAlarm(context);
            }

            saveTimerState(
                    context,
                    STATE_RUNNING,
                    currentStageIndex,
                    endTimeMs,
                    enableAlarm,
                    remainingStages.toString(),
                    nextActionLabel,
                    false
            );
            getTimerPrefs(context).edit()
                    .putString(KEY_DISMISS_LABEL, dismissLabel != null ? dismissLabel.trim() : "")
                    .putString(KEY_NEXT_READY_PREFIX, nextReadyPrefix != null ? nextReadyPrefix : "")
                    .putString(KEY_NEXT_READY_BODY, nextReadyBody != null ? nextReadyBody.trim() : "")
                    .apply();

            JSObject result = new JSObject();
            result.put("started", true);
            result.put("notificationId", LIVE_NOTIFICATION_ID);
            result.put("alarmScheduled", alarmScheduled);
            result.put("exactAlarm", exactAlarm);
            call.resolve(result);
        } catch (Exception e) {
            Log.e(TAG, "Failed to start live timer notification / alarm", e);
            call.reject("LiveTimer error: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try {
            JSObject data = call.getData();
            boolean clearAlarm = data == null || data.optBoolean("clearAlarm", true);
            Context context = getContext();
            cancelLiveNotification(context);
            cancelAlarm(context);
            if (clearAlarm) {
                cancelAlarmNotification(context);
                LiveTimerAlarmActivity.finishIfOpen();
                saveIdleState(context, false);
            } else {
                markRingingWithoutClobberingQueue(context);
            }
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Failed to stop live timer notification / alarm", e);
            call.reject("LiveTimer error: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void getNativeState(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.reject("LiveTimer error: Android context is unavailable.");
                return;
            }
            call.resolve(readAndConsumeNativeState(context));
        } catch (Exception e) {
            Log.e(TAG, "Failed to read native live timer state", e);
            call.reject("LiveTimer error: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void checkExactAlarmPermission(PluginCall call) {
        try {
            Context context = getContext();
            JSObject result = new JSObject();
            result.put("granted", canScheduleExactAlarms(context));
            call.resolve(result);
        } catch (Exception e) {
            Log.e(TAG, "Failed to check exact alarm permission", e);
            call.reject("LiveTimer error: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Context context = getActivity() != null ? getActivity() : getContext();
                if (context == null) {
                    call.reject("LiveTimer error: Android context is unavailable.");
                    return;
                }
                Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
                if (getActivity() == null) {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                }
                context.startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            Log.w(TAG, "Failed to open exact alarm settings", e);
            call.reject("LiveTimer error: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void checkFullScreenIntentPermission(PluginCall call) {
        try {
            Context context = getContext();
            JSObject result = new JSObject();
            result.put("granted", canUseFullScreenIntent(context));
            call.resolve(result);
        } catch (Exception e) {
            Log.e(TAG, "Failed to check full-screen intent permission", e);
            call.reject("LiveTimer error: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void openFullScreenIntentSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                Context context = getActivity() != null ? getActivity() : getContext();
                if (context == null) {
                    call.reject("LiveTimer error: Android context is unavailable.");
                    return;
                }
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
                if (getActivity() == null) {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                }
                context.startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            Log.w(TAG, "Failed to open full-screen intent settings", e);
            call.reject("LiveTimer error: " + e.getMessage(), e);
        }
    }

    static final class AlarmScheduleResult {
        final boolean scheduled;
        final boolean exact;

        AlarmScheduleResult(boolean scheduled, boolean exact) {
            this.scheduled = scheduled;
            this.exact = exact;
        }
    }

    static boolean canScheduleExactAlarms(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        if (context == null) {
            return false;
        }
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        return alarmManager != null && alarmManager.canScheduleExactAlarms();
    }

    static boolean canUseFullScreenIntent(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            return true;
        }
        if (context == null) {
            return false;
        }
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        return manager != null && manager.canUseFullScreenIntent();
    }

    static AlarmScheduleResult scheduleAlarm(
            Context context,
            long endTimeMs,
            String alarmTitle,
            String alarmBody,
            String nextActionLabel
    ) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            Log.w(TAG, "AlarmManager unavailable; skipping native alarm scheduling.");
            return new AlarmScheduleResult(false, false);
        }

        PendingIntent alarmPendingIntent =
                createAlarmPendingIntent(context, alarmTitle, alarmBody, nextActionLabel);

        boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager.canScheduleExactAlarms();
        if (canExact) {
            try {
                PendingIntent showIntent = createLaunchIntent(context, REQ_ALARM_SHOW);
                AlarmManager.AlarmClockInfo alarmClockInfo =
                        new AlarmManager.AlarmClockInfo(endTimeMs, showIntent);
                alarmManager.setAlarmClock(alarmClockInfo, alarmPendingIntent);
                return new AlarmScheduleResult(true, true);
            } catch (SecurityException se) {
                Log.w(TAG, "Exact alarm denied; falling back to setAndAllowWhileIdle.", se);
            }
        }

        alarmManager.setAndAllowWhileIdle(
                AlarmManager.RTC_WAKEUP,
                endTimeMs,
                alarmPendingIntent
        );
        return new AlarmScheduleResult(true, false);
    }

    static void postLiveCountdownNotification(Context context, String title, String body, long endTimeMs) {
        if (context == null) {
            return;
        }
        // Intentionally no deleteIntent on notification 1001 so clearing the countdown pill never cancels the alarm.
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, LIVE_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(title)
                .setContentText(body)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setAutoCancel(false)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setWhen(endTimeMs)
                .setShowWhen(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        PendingIntent contentIntent = createLaunchIntent(context, REQ_LIVE_CONTENT);
        if (contentIntent != null) {
            builder.setContentIntent(contentIntent);
        }

        NotificationManagerCompat.from(context).notify(LIVE_NOTIFICATION_ID, builder.build());
    }

    static void postNextReadyNotification(Context context, String nextStageTitle) {
        if (context == null) {
            return;
        }
        ensureLiveChannel(context);
        if (!hasNotificationPermission(context)) {
            return;
        }
        String cleanTitle = (nextStageTitle != null && !nextStageTitle.trim().isEmpty())
                ? nextStageTitle.trim()
                : "Next stage";
        SharedPreferences prefs = getTimerPrefs(context);
        String savedPrefix = prefs.getString(KEY_NEXT_READY_PREFIX, "");
        String savedBody = prefs.getString(KEY_NEXT_READY_BODY, "");
        String prefix = (savedPrefix != null && !savedPrefix.isEmpty()) ? savedPrefix : "Next: ";
        String bodyText = (savedBody != null && !savedBody.trim().isEmpty()) ? savedBody.trim() : "Tap to open & continue";
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, LIVE_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(prefix + cleanTitle)
                .setContentText(bodyText)
                .setOngoing(false)
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setUsesChronometer(false)
                .setShowWhen(false)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        PendingIntent contentIntent = createLaunchIntent(context, REQ_LIVE_CONTENT);
        if (contentIntent != null) {
            builder.setContentIntent(contentIntent);
        }

        NotificationManagerCompat.from(context).notify(LIVE_NOTIFICATION_ID, builder.build());
    }

    static PendingIntent createAlarmPendingIntent(
            Context context,
            String alarmTitle,
            String alarmBody,
            String nextActionLabel
    ) {
        Intent intent = new Intent(context, LiveTimerAlarmReceiver.class);
        intent.setAction(ACTION_FIRE_ALARM);
        if (alarmTitle != null) {
            intent.putExtra(EXTRA_ALARM_TITLE, alarmTitle);
        }
        if (alarmBody != null) {
            intent.putExtra(EXTRA_ALARM_BODY, alarmBody);
        }
        if (nextActionLabel != null) {
            intent.putExtra(EXTRA_NEXT_ACTION_LABEL, nextActionLabel);
        }
        return PendingIntent.getBroadcast(
                context,
                REQ_ALARM_FIRE,
                intent,
                getImmutableUpdateFlags()
        );
    }

    static void cancelAlarm(Context context) {
        if (context == null) {
            return;
        }
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            return;
        }
        PendingIntent pendingIntent = createAlarmPendingIntent(context, null, null, null);
        alarmManager.cancel(pendingIntent);
        pendingIntent.cancel();
    }

    static SharedPreferences getTimerPrefs(Context context) {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    static JSONArray sanitizeRemainingStages(JSONArray raw) {
        JSONArray clean = new JSONArray();
        if (raw == null) {
            return clean;
        }
        for (int i = 0; i < raw.length(); i++) {
            JSONObject item = raw.optJSONObject(i);
            if (item == null) {
                continue;
            }
            int stageIndex = item.optInt("stageIndex", -1);
            long durationMs = Math.round(item.optDouble("durationMs", 0));
            if (stageIndex < 0 || durationMs <= 0) {
                continue;
            }
            JSONObject normalized = new JSONObject();
            try {
                normalized.put("stageIndex", stageIndex);
                normalized.put("title", item.optString("title", "GrainCue Timer"));
                normalized.put("body", item.optString("body", "Tap to return to timer"));
                normalized.put("durationMs", durationMs);
                normalized.put("alarmTitle", item.optString("alarmTitle", ""));
                normalized.put("alarmBody", item.optString("alarmBody", ""));
                normalized.put("nextActionLabel", item.optString("nextActionLabel", ""));
                normalized.put("completionHint", item.optString("completionHint", ""));
                clean.put(normalized);
            } catch (Exception e) {
                Log.w(TAG, "Skipping malformed remaining stage at index " + i, e);
            }
        }
        return clean;
    }

    static JSONArray parseRemainingStages(String json) {
        if (json == null || json.trim().isEmpty()) {
            return new JSONArray();
        }
        try {
            return sanitizeRemainingStages(new JSONArray(json));
        } catch (Exception e) {
            Log.w(TAG, "Failed to parse remainingStagesJson; treating as empty.", e);
            return new JSONArray();
        }
    }

    static void saveTimerState(
            Context context,
            String state,
            int stageIndex,
            long endTimeMs,
            boolean enableAlarm,
            String remainingStagesJson,
            String nextActionLabel,
            boolean pendingSync
    ) {
        if (context == null) {
            return;
        }
        getTimerPrefs(context)
                .edit()
                .putString(KEY_STATE, state != null ? state : STATE_IDLE)
                .putInt(KEY_STAGE_INDEX, stageIndex)
                .putLong(KEY_END_TIME_MS, Math.max(0L, endTimeMs))
                .putBoolean(KEY_ENABLE_ALARM, enableAlarm)
                .putString(KEY_REMAINING_STAGES_JSON, remainingStagesJson != null ? remainingStagesJson : "[]")
                .putString(KEY_NEXT_ACTION_LABEL, nextActionLabel != null ? nextActionLabel : "")
                .putLong(KEY_UPDATED_AT_MS, System.currentTimeMillis())
                .putBoolean(KEY_PENDING_SYNC, pendingSync)
                .commit();
    }

    static void saveIdleState(Context context, boolean pendingSync) {
        if (context == null) {
            return;
        }
        boolean enableAlarm = getTimerPrefs(context).getBoolean(KEY_ENABLE_ALARM, true);
        saveTimerState(context, STATE_IDLE, -1, 0L, enableAlarm, "[]", "", pendingSync);
    }

    static void markRingingWithoutClobberingQueue(Context context) {
        if (context == null) {
            return;
        }
        SharedPreferences prefs = getTimerPrefs(context);
        String currentState = prefs.getString(KEY_STATE, STATE_IDLE);
        if (!STATE_RUNNING.equals(currentState) && !STATE_RINGING.equals(currentState)) {
            return;
        }
        prefs.edit()
                .putString(KEY_STATE, STATE_RINGING)
                .putLong(KEY_END_TIME_MS, 0L)
                .putLong(KEY_UPDATED_AT_MS, System.currentTimeMillis())
                .putBoolean(KEY_PENDING_SYNC, false)
                .commit();
    }

    static void updateStatePreservingQueue(
            Context context,
            String newState,
            long endTimeMs,
            boolean pendingSync
    ) {
        if (context == null) {
            return;
        }
        getTimerPrefs(context)
                .edit()
                .putString(KEY_STATE, newState)
                .putLong(KEY_END_TIME_MS, Math.max(0L, endTimeMs))
                .putLong(KEY_UPDATED_AT_MS, System.currentTimeMillis())
                .putBoolean(KEY_PENDING_SYNC, pendingSync)
                .commit();
    }

    static JSObject readAndConsumeNativeState(Context context) {
        SharedPreferences prefs = getTimerPrefs(context);
        String state = prefs.getString(KEY_STATE, STATE_IDLE);
        int stageIndex = prefs.getInt(KEY_STAGE_INDEX, -1);
        long endTimeMs = prefs.getLong(KEY_END_TIME_MS, 0L);
        boolean enableAlarm = prefs.getBoolean(KEY_ENABLE_ALARM, true);
        String remainingStagesJson = prefs.getString(KEY_REMAINING_STAGES_JSON, "[]");
        String nextActionLabel = prefs.getString(KEY_NEXT_ACTION_LABEL, "");
        long updatedAtMs = prefs.getLong(KEY_UPDATED_AT_MS, 0L);
        boolean pendingSync = prefs.getBoolean(KEY_PENDING_SYNC, false);

        if (pendingSync) {
            prefs.edit().putBoolean(KEY_PENDING_SYNC, false).apply();
        }

        JSArray remainingStagesArray;
        try {
            remainingStagesArray = new JSArray(remainingStagesJson);
        } catch (Exception e) {
            remainingStagesArray = new JSArray();
        }

        JSObject result = new JSObject();
        result.put("state", state != null ? state : STATE_IDLE);
        result.put("stageIndex", stageIndex);
        result.put("endTimeMs", endTimeMs);
        result.put("enableAlarm", enableAlarm);
        result.put("remainingStages", remainingStagesArray);
        result.put("remainingStagesJson", remainingStagesJson != null ? remainingStagesJson : "[]");
        result.put("nextActionLabel", nextActionLabel != null ? nextActionLabel : "");
        result.put("updatedAtMs", updatedAtMs);
        result.put("pendingSync", pendingSync);
        return result;
    }

    static void ensureLiveChannel(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) {
            return;
        }
        manager.deleteNotificationChannel(LEGACY_LIVE_CHANNEL_ID);
        NotificationChannel channel = new NotificationChannel(
                LIVE_CHANNEL_ID,
                LIVE_CHANNEL_NAME,
                NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setDescription(LIVE_CHANNEL_DESCRIPTION);
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.enableLights(false);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    static void ensureAlarmChannel(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) {
            return;
        }
        manager.deleteNotificationChannel(LEGACY_ALARM_CHANNEL_ID);
        NotificationChannel channel = new NotificationChannel(
                ALARM_CHANNEL_ID,
                ALARM_CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(ALARM_CHANNEL_DESCRIPTION);
        Uri soundUri = getAlarmSoundUri();
        if (soundUri != null) {
            AudioAttributes audioAttributes = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            channel.setSound(soundUri, audioAttributes);
        }
        channel.enableVibration(true);
        channel.setVibrationPattern(ALARM_VIBRATION_PATTERN);
        channel.enableLights(true);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setBypassDnd(true);
        manager.createNotificationChannel(channel);
    }

    static Uri getAlarmSoundUri() {
        Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (alarmUri != null) {
            return alarmUri;
        }
        return RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
    }

    static boolean hasNotificationPermission(Context context) {
        if (context == null) {
            return false;
        }
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    static PendingIntent createLaunchIntent(Context context, int requestCode) {
        Intent launchIntent = context.getPackageManager()
                .getLaunchIntentForPackage(context.getPackageName());
        if (launchIntent == null) {
            return null;
        }
        launchIntent.addFlags(
                Intent.FLAG_ACTIVITY_SINGLE_TOP
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_NEW_TASK
        );
        return PendingIntent.getActivity(
                context,
                requestCode,
                launchIntent,
                getImmutableUpdateFlags()
        );
    }

    static PendingIntent createFullScreenAlarmPendingIntent(
            Context context,
            String alarmTitle,
            String alarmBody,
            String nextActionLabel
    ) {
        Intent fullScreenIntent = new Intent(context, LiveTimerAlarmActivity.class);
        fullScreenIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_NO_USER_ACTION
        );
        if (alarmTitle != null) {
            fullScreenIntent.putExtra(EXTRA_ALARM_TITLE, alarmTitle);
        }
        if (alarmBody != null) {
            fullScreenIntent.putExtra(EXTRA_ALARM_BODY, alarmBody);
        }
        if (nextActionLabel != null) {
            fullScreenIntent.putExtra(EXTRA_NEXT_ACTION_LABEL, nextActionLabel);
        }
        return PendingIntent.getActivity(
                context,
                REQ_ALARM_FULL_SCREEN,
                fullScreenIntent,
                getImmutableUpdateFlags()
        );
    }

    static PendingIntent createStopAlarmPendingIntent(Context context, int requestCode) {
        Intent stopIntent = new Intent(context, LiveTimerAlarmReceiver.class);
        stopIntent.setAction(ACTION_STOP_ALARM);
        return PendingIntent.getBroadcast(
                context,
                requestCode,
                stopIntent,
                getImmutableUpdateFlags()
        );
    }

    static PendingIntent createDeleteAlarmPendingIntent(Context context, int requestCode) {
        Intent deleteIntent = new Intent(context, LiveTimerAlarmReceiver.class);
        deleteIntent.setAction(ACTION_DELETE_ALARM);
        return PendingIntent.getBroadcast(
                context,
                requestCode,
                deleteIntent,
                getImmutableUpdateFlags()
        );
    }

    static PendingIntent createStartNextStagePendingIntent(Context context, int requestCode) {
        Intent nextIntent = new Intent(context, LiveTimerAlarmReceiver.class);
        nextIntent.setAction(ACTION_START_NEXT_STAGE);
        return PendingIntent.getBroadcast(
                context,
                requestCode,
                nextIntent,
                getImmutableUpdateFlags()
        );
    }

    static int getImmutableUpdateFlags() {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return flags;
    }

    static void cancelLiveNotification(Context context) {
        if (context == null) {
            return;
        }
        NotificationManagerCompat.from(context).cancel(LIVE_NOTIFICATION_ID);
    }

    static void cancelAlarmNotification(Context context) {
        if (context == null) {
            return;
        }
        NotificationManagerCompat.from(context).cancel(ALARM_NOTIFICATION_ID);
    }
}
