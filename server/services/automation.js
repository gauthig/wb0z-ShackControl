/**
 * automation.js - Centralized cross-device automation subscriber.
 *
 * Keeps individual hardware services decoupled by listening on state.onChange:
 *   - Feeds FlexRadio active-slice frequency changes to HF-Auto tuner & LA-1K amp.
 *   - Exposes onAmpModeChange() so the amp route can apply RF-power presets.
 */
const state = require('./state');
const tuner = require('./tuner');
const serial = require('./serial');
const flex = require('./flexradio');

let cfg = null;
let unsub = null;

function start(config) {
  stop();
  cfg = (config && config.automation) || {};
  unsub = state.onChange(({ section, partial }) => {
    if (section === 'flexradio' && (partial.slices || partial.activeSlice)) {
      const fr = state.get().flexradio;
      const activeKey = fr.activeSlice;
      const sl = fr.slices && fr.slices[activeKey];
      if (sl && sl.freq) {
        tuner.notifyFrequencyMHz(sl.freq);
        serial.notifyFrequencyMHz(sl.freq);
      }
    }
  });
  console.log('[automation] cross-device automation active');
}

function isAmpRfLimitingEnabled() {
  const rule = cfg && cfg.amp_rf_power_limiting;
  return !rule || rule.enabled !== false;
}

/**
 * Apply the FlexRadio drive preset for an amp operate/standby switch.
 * Called by the POST /amp/mode route only: a mode change made on the amp front
 * panel updates state but does not run this rule.
 */
function onAmpModeChange(mode) {
  if (!isAmpRfLimitingEnabled()) return null;
  return flex.applyAmpRfRule(mode);
}

function stop() {
  if (unsub) { unsub(); unsub = null; }
}

module.exports = { start, stop, onAmpModeChange, isAmpRfLimitingEnabled };
