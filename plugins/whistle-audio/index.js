"use strict";

// GrainCue accesses the native bridge directly via window.Capacitor.Plugins.WhistleAudio.
// On non-Android/web platforms this module safely exports no-op methods.
module.exports = {
  WhistleAudio: {
    async start(_options) {
      return { started: false, reason: "web" };
    },
    async stop() {
      return;
    },
    async setSensitivity(_options) {
      return;
    },
    async addListener(_eventName, _listener) {
      return {
        async remove() {}
      };
    }
  }
};
