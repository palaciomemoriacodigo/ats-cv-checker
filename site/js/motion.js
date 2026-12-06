// Movimiento al entrar en pantalla: las tarjetas de «Así funciona» y sus miniaturas, el reparto
// de la nota, las garantías y las cifras de la portada. Sin esto la página se ve igual, ya quieta:
// solo se activa si el navegador puede observar el desplazamiento y la persona no ha pedido
// reducir el movimiento.

const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (!calm && 'IntersectionObserver' in window) {
  const root = document.documentElement;
  const targets = [...document.querySelectorAll('.flow-card, .how-part, .promise-grid li, .hero-stats')];
  const reveal = (el) => {
    el.classList.add('is-in');
    if (el.classList.contains('hero-stats')) el.querySelectorAll('dd').forEach(countUp);
  };
  const watcher = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      reveal(entry.target);
      watcher.unobserve(entry.target);
    }
  }, { threshold: 0.25 });
  targets.forEach((el, i) => {
    // Los hermanos entran uno detrás de otro.
    el.style.setProperty('--delay', `${(i % 3) * 110}ms`);
    watcher.observe(el);
  });
  root.classList.add('motion');
  // Si algo impide observar (pestaña en segundo plano, impresión), no se queda nada oculto.
  setTimeout(() => targets.forEach(reveal), 4000);
}

/** Cuenta desde cero hasta la cifra, con su mismo formato («1.273»). */
function countUp(node) {
  const holder = node.querySelector('span') || node;
  if (holder.dataset.counted) return;
  holder.dataset.counted = '1';
  const final = holder.textContent.trim();
  const target = Number(final.replace(/[.,]/g, ''));
  if (!Number.isFinite(target) || target === 0) return;
  const start = performance.now();
  const duration = 900;
  const tick = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    holder.textContent = t === 1 ? final : Math.round(target * eased).toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'es-ES', { useGrouping: 'always' });
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
