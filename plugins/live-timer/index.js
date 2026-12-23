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
    async checkExactAlarmPermission() {
      return { granted: true };
    },
    async openExactAlarmSettings() {
      return;
    }
  }
};
