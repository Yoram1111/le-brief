// Appliqué avant l'affichage pour éviter le flash de thème.
(function () {
  var t = null;
  try { t = localStorage.getItem('lb-theme-v2'); } catch (e) { /* stockage indisponible */ }
  if (!t) t = 'dark';
  document.documentElement.dataset.theme = t;
})();
