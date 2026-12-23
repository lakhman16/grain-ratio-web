package com.lakhman16.grainratio.livetimer;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

public class LiveTimerAlarmReceiver extends BroadcastReceiver {
    private static final String TAG = "LiveTimer";
    private static final long WAKELOCK_TIMEOUT_MS = 10_000L;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }

        String action = intent.getAction();
        if (LiveTimerPlugin.ACTION_STOP_ALARM.equals(action)) {
            Log.d(TAG, "STOP_ALARM received; dismissing alarm notification and pending alarm.");
            LiveTimerPlugin.cancelAlarm(context);
            LiveTimerPlugin.cancelAlarmNotification(context);
            LiveTimerPlugin.cancelLiveNotification(context);
            return;
        }

        if (!LiveTimerPlugin.ACTION_FIRE_ALARM.equals(action)) {
            return;
        }

        PowerManager.WakeLock wakeLock = null;
        try {
            PowerManager powerManager = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (powerManager != null) {
                wakeLock = powerManager.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "grainratio:LiveTimerAlarm"
                );
                wakeLock.acquire(WAKELOCK_TIMEOUT_MS);
            }

            LiveTimerPlugin.ensureAlarmChannel(context);

            if (!LiveTimerPlugin.hasNotificationPermission(context)) {
                Log.w(TAG, "Notification permission not granted; cannot post completion alarm.");
                return;
            }

            String alarmTitle = intent.getStringExtra(LiveTimerPlugin.EXTRA_ALARM_TITLE);
            if (alarmTitle == null || alarmTitle.trim().isEmpty()) {
                alarmTitle = "GrainRatio · Stage complete";
            }

            String alarmBody = intent.getStringExtra(LiveTimerPlugin.EXTRA_ALARM_BODY);
            if (alarmBody == null || alarmBody.trim().isEmpty()) {
                alarmBody = "Tap to return to timer";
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

            PendingIntent dismissIntent = LiveTimerPlugin.createStopAlarmPendingIntent(
                    context,
                    LiveTimerPlugin.REQ_ALARM_STOP
            );
            builder.addAction(0, "Dismiss", dismissIntent);

            PendingIntent deleteIntent = LiveTimerPlugin.createStopAlarmPendingIntent(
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
            if (wakeLock != null && wakeLock.isHeld()) {
                try {
                    wakeLock.release();
                } catch (Exception ignored) {
                    // Ignore release error if lock already timed out
                }
            }
        }
    }
}
