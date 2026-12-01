/* main.js — boot. */
'use strict';
(function (S) {
  window.addEventListener('DOMContentLoaded', () => {
    try {
      S.Sprites.build();
      S.UI.init();
      S.Engine.init();
      S.UI.showMenu();
      document.getElementById('btn-continue').focus();
    } catch (err) {
      console.error(err);
      S.UI.fatal(err);
    }
  });
  window.addEventListener('error', (e) => console.error('Unhandled error:', e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => console.error('Unhandled promise rejection:', e.reason));
})(window.SOD);
