// Idioma de la página: español o inglés. Se carga en la cabecera, antes de pintar.
// Sale en español salvo que se pida inglés: manda la dirección (?lang=en o ?lang=es) y después
// lo elegido con el botón de la cabecera (se guarda solo la palabra «es» o «en» en este
// navegador). El idioma del navegador no se mira. El HTML está escrito en español; en inglés se
// oculta un instante hasta que page-en.js cambia los textos, para que no parpadee.
(function () {
  var KEY = 'atscv.lang';
  var root = document.documentElement;

  function pick(search, stored) {
    var fromUrl = (search.match(/[?&]lang=(en|es)\b/) || [])[1];
    if (fromUrl) return fromUrl;
    return stored === 'en' ? 'en' : 'es';
  }

  var stored = null;
  try { stored = localStorage.getItem(KEY); } catch (e) { /* sin almacenamiento */ }
  var lang = pick(location.search, stored);
  root.lang = lang;
  if (lang === 'en') {
    root.classList.add('lang-pending');
    // Si el módulo que traduce no llegara a cargarse, la página se enseña igualmente.
    setTimeout(function () { root.classList.remove('lang-pending'); }, 2500);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var button = document.getElementById('lang-toggle');
    if (!button) return;
    var next = lang === 'en' ? 'es' : 'en';
    var label = next === 'en' ? 'EN: switch to English' : 'ES: cambiar a español';
    button.textContent = next.toUpperCase();
    button.lang = next;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.addEventListener('click', function () {
      try { localStorage.setItem(KEY, next); } catch (e) { /* se pasa en la dirección */ }
      // La dirección manda sobre lo guardado: se deja con el idioma nuevo.
      var url = new URL(location.href);
      url.searchParams.set('lang', next);
      location.replace(url.pathname + url.search);
    });
  });
})();
