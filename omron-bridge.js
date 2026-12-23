/**
 * omron-bridge.js — ES module bridge mounting Omron BP panel inside CardioLocal.
 */
import { mountOmronPanel } from './omron-ui.js?v=5';
import { correlateBpToEcg } from './omron-ble.js?v=5';

function bootOmronBridge() {
  const mount = document.getElementById('omronMount');
  if (!mount) return;

  const panelApi = mountOmronPanel(mount, {
    onRecordsLoaded: (records, selectRecord) => {
      if (window.KardiaAppBp && typeof window.KardiaAppBp.onRecordsLoaded === 'function') {
        window.KardiaAppBp.onRecordsLoaded(records, selectRecord, correlateBpToEcg);
      }
    },
    onRecordSelected: (rec) => {
      if (window.KardiaAppBp && typeof window.KardiaAppBp.onRecordSelected === 'function') {
        window.KardiaAppBp.onRecordSelected(rec);
      }
    },
  });

  if (window.KardiaAppBp && panelApi && typeof panelApi.synthesize === 'function') {
    window.KardiaAppBp.synthesize = panelApi.synthesize;
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootOmronBridge);
} else {
  bootOmronBridge();
}
