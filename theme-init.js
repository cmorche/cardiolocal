(function () {
  'use strict';
  try {
    const stored = window.localStorage.getItem('16bit-theme-mode');
    if (stored === 'light' || stored === 'dark') {
      document.documentElement.dataset.theme = stored;
    }
  } catch (_) {}
})();
