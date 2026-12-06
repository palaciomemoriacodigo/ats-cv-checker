// Tema claro u oscuro. Se carga en la cabecera, antes de pintar, para que la página no parpadee.
// Sin elección guardada sigue al sistema; el botón de la cabecera guarda la preferencia en este
// navegador (solo la palabra «light» o «dark»).
(function () {
  var KEY = 'atscv.theme';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function saved() {
    try {
      var value = localStorage.getItem(KEY);
      return value === 'dark' || value === 'light' ? value : null;
    } catch (e) {
      return null;
    }
  }

  function apply(theme) {
    root.dataset.theme = theme;
    var button = document.getElementById('theme-toggle');
    if (!button) return;
    var english = root.lang === 'en';
    var label = theme === 'dark' ? (english ? 'Switch to light mode' : 'Cambiar a modo claro') : (english ? 'Switch to dark mode' : 'Cambiar a modo oscuro');
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  var system = function () { return media && media.matches ? 'dark' : 'light'; };
  apply(saved() || system());

  if (media && media.addEventListener) media.addEventListener('change', function () { if (!saved()) apply(system()); });

  document.addEventListener('DOMContentLoaded', function () {
    apply(root.dataset.theme);
    var button = document.getElementById('theme-toggle');
    if (!button) return;
    button.addEventListener('click', function () {
      var next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      // Si coincide con el sistema no hace falta recordarlo: así vuelve a seguirlo.
      try {
        if (next === system()) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, next);
      } catch (e) { /* sin almacenamiento, vale para esta visita */ }
      apply(next);
    });
  });
})();
