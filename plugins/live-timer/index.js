"use strict";

// GrainRatio accesses the native bridge directly via window.Capacitor.Plugins.LiveTimer.
// On web/PWA platforms this module safely exports no-op methods.
module.exports = {
  LiveTimer: {
    async start() {
      return { started: false, alarmScheduled: false, reason: "web" };
    },
    async stop(_options) {
      return;
    },
    async getNativeState() {
      return {
        state: "IDLE",
        stageIndex: -1,
        endTimeMs: 0,
        enableAlarm: true,
        remainingStages: [],
        remainingStagesJson: "[]",
        nextActionLabel: "",
        updatedAtMs: 0,
        pendingSync: false
      };
    },
    async checkExactAlarmPermission() {
      return { granted: true };
    },
    async openExactAlarmSettings() {
      return;
    },
    async checkFullScreenIntentPermission() {
      return { granted: true };
    },
    async openFullScreenIntentSettings() {
      return;
    }
  }
};
