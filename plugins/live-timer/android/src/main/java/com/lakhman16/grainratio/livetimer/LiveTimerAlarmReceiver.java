package com.lakhman16.grainratio.livetimer;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

public class LiveTimerAlarmReceiver extends BroadcastReceiver {
    private static final String TAG = "LiveTimer";
    private static final long WAKELOCK_TIMEOUT_MS = 10_000L;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }

        String action = intent.getAction();
        if (LiveTimerPlugin.ACTION_START_NEXT_STAGE.equals(action)) {
            performStartNextStage(context);
            return;
        }

        if (LiveTimerPlugin.ACTION_STOP_ALARM.equals(action)) {
            performStopAlarm(context, true);
            return;
        }

        if (LiveTimerPlugin.ACTION_DELETE_ALARM.equals(action)) {
            performStopAlarm(context, false);
            return;
        }

        if (LiveTimerPlugin.ACTION_FIRE_ALARM.equals(action)) {
            handleFireAlarm(context, intent);
        }
    }

    static void performStartNextStage(Context context) {
        if (context == null) {
            return;
        }
        PowerManager.WakeLock wakeLock = acquireWakeLock(context, "grainratio:LiveTimerNextStage");
        try {
            Log.d(TAG, "START_NEXT_STAGE received; advancing to next queued stage.");
            LiveTimerPlugin.cancelAlarm(context);
            LiveTimerPlugin.cancelAlarmNotification(context);
            LiveTimerAlarmActivity.finishIfOpen();

            SharedPreferences prefs = LiveTimerPlugin.getTimerPrefs(context);
            int currentStageIndex = prefs.getInt(LiveTimerPlugin.KEY_STAGE_INDEX, -1);
            boolean enableAlarm = prefs.getBoolean(LiveTimerPlugin.KEY_ENABLE_ALARM, true);
            JSONArray remaining = LiveTimerPlugin.parseRemainingStages(
                    prefs.getString(LiveTimerPlugin.KEY_REMAINING_STAGES_JSON, "[]")
            );

            if (remaining.length() == 0) {
                LiveTimerPlugin.cancelLiveNotification(context);
                LiveTimerPlugin.saveIdleState(context, true);
                return;
            }

            JSONObject nextStage = remaining.optJSONObject(0);
            if (nextStage == null) {
                LiveTimerPlugin.cancelLiveNotification(context);
                LiveTimerPlugin.saveIdleState(context, true);
                return;
            }

            JSONArray updatedRemaining = new JSONArray();
            for (int i = 1; i < remaining.length(); i++) {
                JSONObject item = remaining.optJSONObject(i);
                if (item != null) {
                    updatedRemaining.put(item);
                }
            }

            int nextStageIndex = nextStage.optInt("stageIndex", currentStageIndex + 1);
            long durationMs = Math.round(nextStage.optDouble("durationMs", 0));
            if (durationMs <= 0) {
                Log.w(TAG, "Next queued stage has invalid durationMs; marking NEXT_READY instead.");
                LiveTimerPlugin.updateStatePreservingQueue(context, LiveTimerPlugin.STATE_NEXT_READY, 0L, true);
                LiveTimerPlugin.postNextReadyNotification(context, nextStage.optString("title", "Next stage"));
                return;
            }

            String title = optNonEmpty(nextStage, "title", "GrainCue Timer");
            String body = optNonEmpty(nextStage, "body", "Tap to return to timer");
            String alarmTitle = optNonEmpty(nextStage, "alarmTitle", title + " complete");
            String alarmBody = optNonEmpty(nextStage, "alarmBody", body);
            String nextActionLabel = nextStage.optString("nextActionLabel", "").trim();

            long nextEndTimeMs = System.currentTimeMillis() + durationMs;

            LiveTimerPlugin.ensureLiveChannel(context);
            LiveTimerPlugin.ensureAlarmChannel(context);

            if (LiveTimerPlugin.hasNotificationPermission(context)) {
                LiveTimerPlugin.postLiveCountdownNotification(context, title, body, nextEndTimeMs);
            }

            if (enableAlarm) {
                LiveTimerPlugin.scheduleAlarm(
                        context,
                        nextEndTimeMs,
                        alarmTitle,
                        alarmBody,
                        nextActionLabel
                );
            } else {
                LiveTimerPlugin.cancelAlarm(context);
            }

            LiveTimerPlugin.saveTimerState(
                    context,
                    LiveTimerPlugin.STATE_RUNNING,
                    nextStageIndex,
                    nextEndTimeMs,
                    enableAlarm,
                    updatedRemaining.toString(),
                    nextActionLabel,
                    true
            );
        } catch (Exception e) {
            Log.e(TAG, "Failed to handle START_NEXT_STAGE broadcast", e);
        } finally {
            releaseWakeLock(wakeLock);
        }
    }

    static void performStopAlarm(Context context, boolean postHandoffCard) {
        if (context == null) {
            return;
        }
        try {
            Log.d(TAG, (postHandoffCard ? "STOP_ALARM" : "DELETE_ALARM") + " received; dismissing alarm.");
            LiveTimerPlugin.cancelAlarm(context);
            LiveTimerPlugin.cancelAlarmNotification(context);
            LiveTimerAlarmActivity.finishIfOpen();

            SharedPreferences prefs = LiveTimerPlugin.getTimerPrefs(context);
            JSONArray remaining = LiveTimerPlugin.parseRemainingStages(
                    prefs.getString(LiveTimerPlugin.KEY_REMAINING_STAGES_JSON, "[]")
            );

            if (remaining.length() > 0) {
                if (postHandoffCard) {
                    JSONObject nextStage = remaining.optJSONObject(0);
                    String nextTitle = optNonEmpty(nextStage, "title", "Next stage");
                    LiveTimerPlugin.postNextReadyNotification(context, nextTitle);
                } else {
                    LiveTimerPlugin.cancelLiveNotification(context);
                }
                LiveTimerPlugin.updateStatePreservingQueue(
                        context,
                        LiveTimerPlugin.STATE_NEXT_READY,
                        0L,
                        true
                );
            } else {
                LiveTimerPlugin.cancelLiveNotification(context);
                LiveTimerPlugin.saveIdleState(context, true);
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to handle alarm dismissal broadcast", e);
        }
    }

    private void handleFireAlarm(Context context, Intent intent) {
        PowerManager.WakeLock wakeLock = acquireWakeLock(context, "grainratio:LiveTimerAlarm");
        try {
            LiveTimerPlugin.ensureAlarmChannel(context);

            SharedPreferences prefs = LiveTimerPlugin.getTimerPrefs(context);
            JSONArray remaining = LiveTimerPlugin.parseRemainingStages(
                    prefs.getString(LiveTimerPlugin.KEY_REMAINING_STAGES_JSON, "[]")
            );
            String savedNextActionLabel = prefs.getString(LiveTimerPlugin.KEY_NEXT_ACTION_LABEL, "");

            LiveTimerPlugin.updateStatePreservingQueue(
                    context,
                    LiveTimerPlugin.STATE_RINGING,
                    0L,
                    true
            );

            if (!LiveTimerPlugin.hasNotificationPermission(context)) {
                Log.w(TAG, "Notification permission not granted; cannot post completion alarm.");
                return;
            }

            String alarmTitle = intent.getStringExtra(LiveTimerPlugin.EXTRA_ALARM_TITLE);
            if (alarmTitle == null || alarmTitle.trim().isEmpty()) {
                alarmTitle = "GrainCue · Stage complete";
            }

            String alarmBody = intent.getStringExtra(LiveTimerPlugin.EXTRA_ALARM_BODY);
            if (alarmBody == null || alarmBody.trim().isEmpty()) {
                alarmBody = "Tap to return to timer";
            }

            String nextActionLabel = intent.getStringExtra(LiveTimerPlugin.EXTRA_NEXT_ACTION_LABEL);
            if (nextActionLabel == null || nextActionLabel.trim().isEmpty()) {
                nextActionLabel = savedNextActionLabel != null ? savedNextActionLabel.trim() : "";
            } else {
                nextActionLabel = nextActionLabel.trim();
            }

            Uri alarmSoundUri = LiveTimerPlugin.getAlarmSoundUri();

            NotificationCompat.Builder builder = new NotificationCompat.Builder(
                    context,
                    LiveTimerPlugin.ALARM_CHANNEL_ID
            )
                    .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                    .setContentTitle(alarmTitle)
                    .setContentText(alarmBody)
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setAutoCancel(true)
                    .setOngoing(true)
                    .setDefaults(NotificationCompat.DEFAULT_LIGHTS);

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                if (alarmSoundUri != null) {
                    builder.setSound(alarmSoundUri);
                }
                builder.setVibrate(LiveTimerPlugin.ALARM_VIBRATION_PATTERN);
            }

            PendingIntent contentIntent = LiveTimerPlugin.createLaunchIntent(
                    context,
                    LiveTimerPlugin.REQ_ALARM_CONTENT
            );
            if (contentIntent != null) {
                builder.setContentIntent(contentIntent);
            }

            PendingIntent fullScreenIntent = LiveTimerPlugin.createFullScreenAlarmPendingIntent(
                    context,
                    alarmTitle,
                    alarmBody,
                    nextActionLabel
            );
            if (fullScreenIntent != null) {
                builder.setFullScreenIntent(fullScreenIntent, true);
            }

            if (remaining.length() > 0) {
                String primaryLabel = nextActionLabel.isEmpty() ? "Start next" : nextActionLabel;
                PendingIntent startNextIntent = LiveTimerPlugin.createStartNextStagePendingIntent(
                        context,
                        LiveTimerPlugin.REQ_ALARM_START_NEXT
                );
                builder.addAction(0, primaryLabel, startNextIntent);
            }

            String savedDismissLabel = prefs.getString(LiveTimerPlugin.KEY_DISMISS_LABEL, "");
            String dismissActionLabel = (savedDismissLabel != null && !savedDismissLabel.trim().isEmpty())
                    ? savedDismissLabel.trim()
                    : "Dismiss";
            PendingIntent dismissIntent = LiveTimerPlugin.createStopAlarmPendingIntent(
                    context,
                    LiveTimerPlugin.REQ_ALARM_STOP
            );
            builder.addAction(0, dismissActionLabel, dismissIntent);

            PendingIntent deleteIntent = LiveTimerPlugin.createDeleteAlarmPendingIntent(
                    context,
                    LiveTimerPlugin.REQ_ALARM_DELETE
            );
            builder.setDeleteIntent(deleteIntent);

            Notification notification = builder.build();
            notification.flags |= Notification.FLAG_INSISTENT;

            // Post 1002 before cancelling 1001 so 1001 is never wiped if building/posting 1002 throws.
            NotificationManagerCompat.from(context).notify(
                    LiveTimerPlugin.ALARM_NOTIFICATION_ID,
                    notification
            );
            LiveTimerPlugin.cancelLiveNotification(context);
        } catch (Exception e) {
            Log.e(TAG, "Failed to handle native timer alarm broadcast", e);
        } finally {
            releaseWakeLock(wakeLock);
        }
    }

    private static String optNonEmpty(JSONObject obj, String key, String fallback) {
        if (obj == null) {
            return fallback;
        }
        String value = obj.optString(key, "");
        return value != null && !value.trim().isEmpty() ? value.trim() : fallback;
    }

    private static PowerManager.WakeLock acquireWakeLock(Context context, String tag) {
        try {
            PowerManager powerManager = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (powerManager == null) {
                return null;
            }
            PowerManager.WakeLock wakeLock =
                    powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, tag);
            wakeLock.acquire(WAKELOCK_TIMEOUT_MS);
            return wakeLock;
        } catch (Exception e) {
            Log.w(TAG, "Unable to acquire wake lock for " + tag, e);
            return null;
        }
    }

    private static void releaseWakeLock(PowerManager.WakeLock wakeLock) {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {
                // Ignore release error if lock already timed out
            }
        }
    }
}
