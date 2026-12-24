package com.lakhman16.grainratio.livetimer;

import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONArray;

import java.lang.ref.WeakReference;

/**
 * Lightweight lock-screen alarm overlay shown via fullScreenIntent on notification 1002.
 * Displays the grain & completed stage, an optional Next-Stage action, and Dismiss without
 * requiring the user to unlock the device.
 */
public class LiveTimerAlarmActivity extends AppCompatActivity {
    private static volatile WeakReference<LiveTimerAlarmActivity> activeInstance = new WeakReference<>(null);

    private TextView titleView;
    private TextView bodyView;
    private Button nextStageButton;

    static void finishIfOpen() {
        LiveTimerAlarmActivity activity = activeInstance.get();
        if (activity == null || activity.isFinishing()) {
            return;
        }
        activity.runOnUiThread(() -> {
            if (!activity.isFinishing()) {
                activity.finish();
            }
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        enableLockScreenDisplay();
        super.onCreate(savedInstanceState);
        activeInstance = new WeakReference<>(this);

        buildUi();
        bindAlarmContent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        bindAlarmContent(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        SharedPreferences prefs = LiveTimerPlugin.getTimerPrefs(this);
        String currentState = prefs.getString(LiveTimerPlugin.KEY_STATE, LiveTimerPlugin.STATE_IDLE);
        if (!LiveTimerPlugin.STATE_RINGING.equals(currentState)) {
            finish();
        }
    }

    @Override
    protected void onDestroy() {
        LiveTimerAlarmActivity current = activeInstance.get();
        if (current == this) {
            activeInstance = new WeakReference<>(null);
        }
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    private void enableLockScreenDisplay() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            );
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#111613"));
        int padH = dp(24);
        int padV = dp(32);
        root.setPadding(padH, padV, padH, padV);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#19211C"));
        cardBg.setCornerRadius(dp(24));
        cardBg.setStroke(dp(1), Color.parseColor("#2C3931"));
        card.setBackground(cardBg);
        int cardPad = dp(24);
        card.setPadding(cardPad, dp(28), cardPad, dp(24));
        LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        root.addView(card, cardParams);

        TextView brandLabel = new TextView(this);
        brandLabel.setText("GRAINRATIO ALARM");
        brandLabel.setTextColor(Color.parseColor("#6BBF82"));
        brandLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        brandLabel.setTypeface(Typeface.DEFAULT_BOLD);
        brandLabel.setLetterSpacing(0.08f);
        brandLabel.setGravity(Gravity.CENTER);
        card.addView(brandLabel);

        titleView = new TextView(this);
        titleView.setTextColor(Color.parseColor("#EDF2EE"));
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleParams.topMargin = dp(12);
        card.addView(titleView, titleParams);

        bodyView = new TextView(this);
        bodyView.setTextColor(Color.parseColor("#A9B8AD"));
        bodyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        bodyView.setGravity(Gravity.CENTER);
        bodyView.setLineSpacing(dp(2), 1.0f);
        LinearLayout.LayoutParams bodyParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        bodyParams.topMargin = dp(10);
        card.addView(bodyView, bodyParams);

        nextStageButton = new Button(this);
        nextStageButton.setAllCaps(false);
        nextStageButton.setTextColor(Color.parseColor("#0E1A12"));
        nextStageButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        nextStageButton.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable primaryBg = new GradientDrawable();
        primaryBg.setColor(Color.parseColor("#6BBF82"));
        primaryBg.setCornerRadius(dp(14));
        nextStageButton.setBackground(primaryBg);
        nextStageButton.setMinHeight(dp(56));
        LinearLayout.LayoutParams primaryParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        primaryParams.topMargin = dp(28);
        nextStageButton.setOnClickListener(v -> {
            LiveTimerAlarmReceiver.performStartNextStage(getApplicationContext());
            finish();
        });
        card.addView(nextStageButton, primaryParams);

        Button dismissButton = new Button(this);
        dismissButton.setAllCaps(false);
        dismissButton.setText("Dismiss");
        dismissButton.setTextColor(Color.parseColor("#EDF2EE"));
        dismissButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        dismissButton.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable secondaryBg = new GradientDrawable();
        secondaryBg.setColor(Color.parseColor("#212B25"));
        secondaryBg.setCornerRadius(dp(14));
        secondaryBg.setStroke(dp(1), Color.parseColor("#3E4F45"));
        dismissButton.setBackground(secondaryBg);
        dismissButton.setMinHeight(dp(52));
        LinearLayout.LayoutParams dismissParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        dismissParams.topMargin = dp(12);
        dismissButton.setOnClickListener(v -> {
            LiveTimerAlarmReceiver.performStopAlarm(getApplicationContext(), true);
            finish();
        });
        card.addView(dismissButton, dismissParams);

        setContentView(root);
    }

    private void bindAlarmContent(Intent intent) {
        SharedPreferences prefs = LiveTimerPlugin.getTimerPrefs(this);
        JSONArray remaining = LiveTimerPlugin.parseRemainingStages(
                prefs.getString(LiveTimerPlugin.KEY_REMAINING_STAGES_JSON, "[]")
        );
        String savedNextLabel = prefs.getString(LiveTimerPlugin.KEY_NEXT_ACTION_LABEL, "");

        String alarmTitle = intent != null ? intent.getStringExtra(LiveTimerPlugin.EXTRA_ALARM_TITLE) : null;
        if (alarmTitle == null || alarmTitle.trim().isEmpty()) {
            alarmTitle = "GrainRatio · Stage complete";
        }
        String alarmBody = intent != null ? intent.getStringExtra(LiveTimerPlugin.EXTRA_ALARM_BODY) : null;
        if (alarmBody == null || alarmBody.trim().isEmpty()) {
            alarmBody = "Tap below to continue or dismiss.";
        }
        String nextActionLabel = intent != null
                ? intent.getStringExtra(LiveTimerPlugin.EXTRA_NEXT_ACTION_LABEL)
                : null;
        if (nextActionLabel == null || nextActionLabel.trim().isEmpty()) {
            nextActionLabel = savedNextLabel != null ? savedNextLabel.trim() : "";
        } else {
            nextActionLabel = nextActionLabel.trim();
        }

        titleView.setText(alarmTitle);
        bodyView.setText(alarmBody);

        if (remaining.length() > 0) {
            nextStageButton.setText(nextActionLabel.isEmpty() ? "Start next" : nextActionLabel);
            nextStageButton.setVisibility(View.VISIBLE);
        } else {
            nextStageButton.setVisibility(View.GONE);
        }
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        ));
    }
}
