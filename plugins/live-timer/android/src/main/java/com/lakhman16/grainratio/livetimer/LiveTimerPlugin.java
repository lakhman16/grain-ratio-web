package com.lakhman16.grainratio.livetimer;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "LiveTimer")
public class LiveTimerPlugin extends Plugin {
    private static final String TAG = "LiveTimer";
    private static final String LEGACY_LIVE_CHANNEL_ID = "grainratio-live-timer";
    static final String LIVE_CHANNEL_ID = "grainratio-live-timer-v2";
    private static final String LIVE_CHANNEL_NAME = "Live Stage Countdown";
    private static final String LIVE_CHANNEL_DESCRIPTION =
            "Silent live countdown timer shown in the status bar while a GrainRatio stage is running.";

    static final String ALARM_CHANNEL_ID = "grainratio-alarm-v4";
    private static final String ALARM_CHANNEL_NAME = "Stage Complete Alarm";
    private static final String ALARM_CHANNEL_DESCRIPTION =
            "High-priority repeating alarm that rings when a GrainRatio stage finishes.";

    static final int LIVE_NOTIFICATION_ID = 1001;
    static final int ALARM_NOTIFICATION_ID = 1002;

    static final int REQ_LIVE_CONTENT = 1001;
    static final int REQ_ALARM_CONTENT = 1002;
    static final int REQ_ALARM_STOP = 1003;
    static final int REQ_ALARM_DELETE = 1004;
    static final int REQ_ALARM_FIRE = 1005;

    static final String ACTION_FIRE_ALARM = "com.lakhman16.grainratio.livetimer.ACTION_FIRE_ALARM";
    static final String ACTION_STOP_ALARM = "STOP_ALARM";
    static final String EXTRA_ALARM_TITLE = "alarmTitle";
    static final String EXTRA_ALARM_BODY = "alarmBody";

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

            String title = call.getString("title", "GrainRatio Timer");
            String body = call.getString("body", "Tap to return to timer");
            String alarmTitle = call.getString("alarmTitle");
            if (alarmTitle == null || alarmTitle.trim().isEmpty()) {
                alarmTitle = title + " complete";
            }
            String alarmBody = call.getString("alarmBody");
            if (alarmBody == null || alarmBody.trim().isEmpty()) {
                alarmBody = body;
            }

            JSObject data = call.getData();
            boolean enableAlarm = data == null || data.optBoolean("enableAlarm", true);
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

            if (!hasNotificationPermission(context)) {
                Log.w(TAG, "Notification permission not granted; skipping live timer notification and alarm.");
                JSObject result = new JSObject();
                result.put("started", false);
                result.put("alarmScheduled", false);
                result.put("reason", "permission_denied");
                call.resolve(result);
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

            boolean alarmScheduled = false;
            if (enableAlarm) {
                alarmScheduled = scheduleAlarm(context, endTimeMs, alarmTitle, alarmBody);
            } else {
                cancelAlarm(context);
            }

            JSObject result = new JSObject();
            result.put("started", true);
            result.put("notificationId", LIVE_NOTIFICATION_ID);
            result.put("alarmScheduled", alarmScheduled);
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
            }
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Failed to stop live timer notification / alarm", e);
            call.reject("LiveTimer error: " + e.getMessage(), e);
        }
    }

    private boolean scheduleAlarm(Context context, long endTimeMs, String alarmTitle, String alarmBody) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            Log.w(TAG, "AlarmManager unavailable; skipping native alarm scheduling.");
            return false;
        }

        Intent intent = new Intent(context, LiveTimerAlarmReceiver.class);
        intent.setAction(ACTION_FIRE_ALARM);
        intent.putExtra(EXTRA_ALARM_TITLE, alarmTitle);
        intent.putExtra(EXTRA_ALARM_BODY, alarmBody);

        PendingIntent pendingIntent = PendingIntent.getBroadcast(
                context,
                REQ_ALARM_FIRE,
                intent,
                getImmutableUpdateFlags()
        );

        boolean canExact = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            canExact = alarmManager.canScheduleExactAlarms();
        }

        if (canExact) {
            try {
                alarmManager.setExactAndAllowWhileIdle(
                        AlarmManager.RTC_WAKEUP,
                        endTimeMs,
                        pendingIntent
                );
                return true;
            } catch (SecurityException se) {
                Log.w(TAG, "Exact alarm denied; falling back to setAndAllowWhileIdle.", se);
            }
        }

        alarmManager.setAndAllowWhileIdle(
                AlarmManager.RTC_WAKEUP,
                endTimeMs,
                pendingIntent
        );
        return true;
    }

    static void cancelAlarm(Context context) {
        if (context == null) {
            return;
        }
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            return;
        }
        Intent intent = new Intent(context, LiveTimerAlarmReceiver.class);
        intent.setAction(ACTION_FIRE_ALARM);
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
                context,
                REQ_ALARM_FIRE,
                intent,
                getImmutableUpdateFlags()
        );
        alarmManager.cancel(pendingIntent);
        pendingIntent.cancel();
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
        channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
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
