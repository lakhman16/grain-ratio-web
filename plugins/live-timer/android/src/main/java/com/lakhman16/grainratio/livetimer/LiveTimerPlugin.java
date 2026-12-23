package com.lakhman16.grainratio.livetimer;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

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
    private static final String LEGACY_CHANNEL_ID = "grainratio-live-timer";
    private static final String CHANNEL_ID = "grainratio-live-timer-v2";
    private static final String CHANNEL_NAME = "Live Stage Countdown";
    private static final String CHANNEL_DESCRIPTION =
            "Silent live countdown timer shown in the status bar while a GrainRatio stage is running.";
    // Uses ID 2001 so it never collides with @capacitor/local-notifications completion alarms (1001, 1002).
    private static final int NOTIFICATION_ID = 2001;

    @Override
    public void load() {
        ensureChannel(getContext());
    }

    @PluginMethod
    public void start(PluginCall call) {
        Context context = getContext();
        String title = call.getString("title", "GrainRatio Timer");
        String body = call.getString("body", "Tap to return to timer");
        Double endTimeDouble = call.getDouble("endTimeMs");

        if (endTimeDouble == null || Double.isNaN(endTimeDouble) || Double.isInfinite(endTimeDouble)) {
            call.reject("endTimeMs is required and must be a finite epoch timestamp in milliseconds.");
            return;
        }

        long endTimeMs = Math.round(endTimeDouble);
        if (endTimeMs <= System.currentTimeMillis()) {
            cancelNotification(context);
            JSObject result = new JSObject();
            result.put("started", false);
            result.put("reason", "expired");
            call.resolve(result);
            return;
        }

        ensureChannel(context);

        if (!hasNotificationPermission(context)) {
            JSObject result = new JSObject();
            result.put("started", false);
            result.put("reason", "permission_denied");
            call.resolve(result);
            return;
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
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

        PendingIntent contentIntent = createLaunchIntent(context);
        if (contentIntent != null) {
            builder.setContentIntent(contentIntent);
        }

        try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, builder.build());
            JSObject result = new JSObject();
            result.put("started", true);
            result.put("notificationId", NOTIFICATION_ID);
            call.resolve(result);
        } catch (SecurityException ex) {
            JSObject result = new JSObject();
            result.put("started", false);
            result.put("reason", "security_exception");
            call.resolve(result);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        cancelNotification(getContext());
        call.resolve();
    }

    private void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) {
            return;
        }
        manager.deleteNotificationChannel(LEGACY_CHANNEL_ID);
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setDescription(CHANNEL_DESCRIPTION);
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.enableLights(false);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private boolean hasNotificationPermission(Context context) {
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

    private PendingIntent createLaunchIntent(Context context) {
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
                NOTIFICATION_ID,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void cancelNotification(Context context) {
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID);
    }
}
