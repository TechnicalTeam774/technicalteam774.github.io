/* Applies the suite's saved theme before the page paints (shared key "kfo.ui", same as the other tools). */
(function () {
  try {
    var s = JSON.parse(localStorage.getItem('kfo.ui') || '{}');
    if (s.theme === 'dark' || s.theme === 'light') document.documentElement.setAttribute('data-theme', s.theme);
  } catch (e) { /* private mode */ }
})();
