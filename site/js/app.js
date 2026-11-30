// Interfaz: formulario, resultados, historial y prompts.

import { compileDict } from './keywords.js';
import { analyze, computeScores, needsContext, WEIGHTS } from './scoring.js';
import { compareReports } from './compare.js';
import { buildPrompts } from './prompts.js';
import { extractFile } from './extract.js';
import * as store from './storage.js';

const $ = (id) => document.getElementById(id);
const els = {
  form: $('form'), offerField: $('offer-field'), offerSelect: $('offer-select'), offerHint: $('offer-hint'),
  title: $('title'), jd: $('jd'), drop: $('drop'), file: $('file'), dropText: $('drop-text'),
  error: $('form-error'), analyze: $('analyze'), results: $('results'),
  exportBtn: $('export'), importBtn: $('import'), importFile: $('import-file'), wipe: $('wipe'),
};

let state = store.loadState();
let dictPromise = null;
let selectedFile = null;
let view = { offerId: null, versionId: null };
/** Texto del último CV analizado. Solo vive en memoria mientras la pestaña está abierta. */
let session = { versionId: null, cvText: null };
let includeText = true;
let saved = true;
let currentPrompts = [];

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tone = (score) => (score >= 75 ? 'ok' : score >= 50 ? 'warn' : 'fail');
const fmtDate = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function loadDict() {
  if (!dictPromise) {
    dictPromise = fetch(new URL('../data/skills.json', import.meta.url))
      .then((r) => {
        if (!r.ok) throw new Error('No se ha podido cargar el diccionario de habilidades.');
        return r.json();
      })
      .then(compileDict);
    dictPromise.catch(() => { dictPromise = null; });
  }
  return dictPromise;
}

function persist() {
  saved = store.saveState(state);
}

function currentOffer() {
  return state.offers.find((o) => o.id === view.offerId) || null;
}

// ---------------------------------------------------------------------------
// Formulario
// ---------------------------------------------------------------------------

function renderOfferSelect() {
  els.offerField.hidden = state.offers.length === 0;
  const options = ['<option value="">Nueva oferta</option>'].concat(
    state.offers.map((o) => `<option value="${esc(o.id)}">${esc(o.title)} · ${o.versions.length} ${o.versions.length === 1 ? 'versión' : 'versiones'}</option>`)
  );
  els.offerSelect.innerHTML = options.join('');
  els.offerSelect.value = view.offerId || '';
  syncOfferFields();
}

function syncOfferFields() {
  const offer = currentOffer();
  els.title.readOnly = Boolean(offer);
  els.jd.readOnly = Boolean(offer);
  if (offer) {
    els.title.value = offer.title;
    els.jd.value = offer.jdText;
    els.offerHint.textContent = 'Sube una nueva versión de tu CV para compararla con las anteriores. La oferta no se puede cambiar: para otra distinta elige «Nueva oferta».';
  } else {
    els.offerHint.textContent = 'Elige una oferta guardada para añadirle una nueva versión de tu CV.';
  }
}

function setFile(file) {
  selectedFile = file || null;
  els.drop.classList.toggle('has-file', Boolean(file));
  els.dropText.innerHTML = file
    ? `<strong>${esc(file.name)}</strong> · ${(file.size / 1024).toFixed(0)} KB · pulsa para cambiarlo`
    : '<strong>Elige un archivo</strong> o arrástralo aquí · PDF o DOCX';
}

function showError(message) {
  els.error.hidden = !message;
  els.error.textContent = message || '';
}

async function onSubmit(event) {
  event.preventDefault();
  showError('');
  const title = els.title.value.trim();
  const jdText = els.jd.value.trim();
  if (!title) return showError('Escribe el puesto al que te presentas.');
  if (jdText.length < 80) return showError('Pega el texto completo de la oferta: sin ella no se puede medir el encaje.');
  if (!selectedFile) return showError('Elige el archivo de tu CV.');

  els.analyze.disabled = true;
  els.analyze.textContent = 'Analizando…';
  try {
    const [dict, extracted] = await Promise.all([loadDict(), extractFile(selectedFile)]);
    const report = analyze({ lines: extracted.lines, meta: extracted.meta, jdText, title, dict });
    const offer = currentOffer() || store.findOffer(state, title, jdText) || store.createOffer(state, { title, jdText });
    const version = store.addVersion(offer, report);
    // La versión en pantalla conserva los ejemplos de frases; la guardada, no.
    session = { versionId: version.id, cvText: extracted.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), report: { ...report, id: version.id } };
    persist();
    view = { offerId: offer.id, versionId: version.id };
    setFile(null);
    els.file.value = '';
    renderOfferSelect();
    renderResults();
    els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    console.error(err);
    showError(err && err.message ? err.message : 'Ha ocurrido un error al analizar el archivo.');
  } finally {
    els.analyze.disabled = false;
    els.analyze.textContent = 'Analizar CV';
  }
}

// ---------------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------------

function deltaChip(value) {
  if (value > 0) return `<span class="delta up">+${value}</span>`;
  if (value < 0) return `<span class="delta down">−${Math.abs(value)}</span>`;
  return '<span class="delta flat">=</span>';
}

function scoreCard(offer, version, index, scores, cmp) {
  const circumference = 2 * Math.PI * 64;
  const bar = (key, name, weight) => `
    <div class="bar-row">
      <span class="bar-name">${name} <small>· ${Math.round(weight * 100)} % de la nota</small></span>
      <span class="bar-val tone-${tone(scores[key])}">${scores[key]}${cmp ? deltaChip(cmp.delta[key]) : ''}</span>
      <div class="bar"><span class="fill-${tone(scores[key])}" style="width:${scores[key]}%"></span></div>
    </div>`;
  const notices = [...version.notices];
  if (!saved) notices.push('No se ha podido guardar el historial en este navegador (modo privado o almacenamiento lleno). El resultado se perderá al cerrar la pestaña.');
  return `
  <section class="card" aria-labelledby="score-title">
    <div class="card-head">
      <h2 id="score-title">Resultado · versión ${index + 1}</h2>
      <p class="meta">${esc(version.fileName)} · ${esc(fmtDate(version.date))}</p>
    </div>
    <div class="score">
      <div class="ring" role="img" aria-label="Puntuación total: ${scores.total} sobre 100">
        <svg viewBox="0 0 150 150"><circle class="track" cx="75" cy="75" r="64"/><circle class="value stroke-${tone(scores.total)}" cx="75" cy="75" r="64" stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${(circumference * (1 - scores.total / 100)).toFixed(1)}"/></svg>
        <div class="ring-label"><span class="ring-num">${scores.total}</span><span class="ring-sub">sobre 100${cmp ? ' ' + deltaChip(cmp.delta.total) : ''}</span></div>
      </div>
      <div class="bars">
        ${bar('leg', 'Legibilidad', WEIGHTS.leg)}
        ${bar('match', 'Encaje con la oferta', WEIGHTS.match)}
        ${bar('qual', 'Contenido', WEIGHTS.qual)}
      </div>
    </div>
    ${notices.map((n) => `<p class="notice">${esc(n)}</p>`).join('')}
  </section>`;
}

function changesCard(cmp, index) {
  const verdicts = {
    better: `Has mejorado ${cmp.delta.total} puntos respecto a la versión ${index}.`,
    worse: `Has bajado ${Math.abs(cmp.delta.total)} puntos respecto a la versión ${index}.`,
    same: `Sin cambios relevantes respecto a la versión ${index}.`,
  };
  const block = (title, items, cls) => (items.length ? `<div><h3 class="${cls}">${title}</h3><ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>` : '');
  const body =
    block('Palabras clave que has ganado', cmp.gained, 'tone-ok') +
    block('Palabras clave que has perdido', cmp.lost, 'tone-fail') +
    block('Problemas resueltos', cmp.fixed.map((c) => c.title), 'tone-ok') +
    block('Problemas nuevos', cmp.broken.map((c) => `${c.title}. ${c.detail}`), 'tone-fail');
  const toneClass = cmp.verdict === 'better' ? 'tone-ok' : cmp.verdict === 'worse' ? 'tone-fail' : '';
  return `
  <section class="card" aria-labelledby="changes-title">
    <h2 id="changes-title">Qué ha cambiado</h2>
    <p class="verdict ${toneClass}">${verdicts[cmp.verdict]}</p>
    ${body ? `<div class="changes">${body}</div>` : '<p class="meta">Las palabras clave y las comprobaciones son las mismas que en la versión anterior.</p>'}
    ${cmp.sameEngine ? '' : '<p class="notice">La versión anterior se analizó con una versión distinta del motor, así que la comparación es orientativa.</p>'}
  </section>`;
}

function keywordsCard(offer, version, scores) {
  const ignored = new Set(offer.ignored);
  const all = version.match.keywords;
  const byWeight = (a, b) => b.weight - a.weight;
  const missing = all.filter((k) => !k.found && !ignored.has(k.id)).sort(byWeight);
  const found = all.filter((k) => k.found && !ignored.has(k.id)).sort(byWeight);
  const skipped = all.filter((k) => ignored.has(k.id));
  const modeTag = (k) => (k.mode === 'must' ? '<span class="tag alta">requisito</span>' : k.mode === 'nice' ? '<span class="tag">valorable</span>' : '');
  const chip = (k, cls, extra = '') => `
    <li class="chip ${cls}"><span>${esc(k.label)}</span>${extra}
      <button class="chip-x" type="button" data-action="ignore" data-id="${esc(k.id)}" aria-label="No es relevante: ${esc(k.label)}" title="No es relevante para este puesto">×</button></li>`;
  const listOnly = (k) => (!k.inContext && needsContext(k) ? '<span class="tag">solo en lista</span>' : '');
  return `
  <section class="card" aria-labelledby="kw-title">
    <div class="card-head">
      <h2 id="kw-title">Palabras clave de la oferta</h2>
      <p class="meta">${scores.found} de ${scores.keywords} en tu CV · cobertura ponderada ${scores.coverage} %</p>
    </div>
    ${all.length === 0 ? '<p class="meta">No he encontrado palabras clave en la oferta.</p>' : ''}
    ${missing.length ? `<div class="kw-group"><h3>Faltan en tu CV (${missing.length})</h3>
      <p class="hint">Ordenadas por importancia. Si alguna no es una habilidad real (el nombre de la empresa, una ciudad…), pulsa × y dejará de contar.</p>
      <ul class="chips">${missing.map((k) => chip(k, 'missing', modeTag(k))).join('')}</ul></div>` : ''}
    ${found.length ? `<div class="kw-group"><h3>Ya están en tu CV (${found.length})</h3>
      <p class="hint">«Solo en lista» significa que la mencionas, pero no dentro de una frase que explique dónde la usaste.</p>
      <ul class="chips">${found.map((k) => chip(k, 'found', listOnly(k))).join('')}</ul></div>` : ''}
    ${skipped.length ? `<div class="kw-group"><h3>Descartadas (${skipped.length})</h3>
      <ul class="chips">${skipped.map((k) => `<li class="chip ignored"><span>${esc(k.label)}</span>
        <button class="chip-x" type="button" data-action="restore" data-id="${esc(k.id)}" aria-label="Volver a contar: ${esc(k.label)}" title="Volver a contar">↺</button></li>`).join('')}</ul></div>` : ''}
  </section>`;
}

function checksCard(id, title, score, checks) {
  const icon = { ok: '✓', warn: '!', fail: '✕' };
  const label = { ok: 'Correcto', warn: 'Mejorable', fail: 'Problema' };
  return `
  <section class="card" aria-labelledby="${id}">
    <div class="card-head"><h2 id="${id}">${title}</h2><p class="meta tone-${tone(score)}"><strong>${score}</strong> / 100</p></div>
    <ul class="checks">${checks.map((c) => `
      <li><span class="check-icon ${c.status}" title="${label[c.status]}" aria-label="${label[c.status]}">${icon[c.status]}</span>
        <span class="check-title">${esc(c.title)}</span>
        <span class="check-points">${c.max ? `${c.points} / ${c.max}` : c.points ? c.points : ''}</span>
        <span class="check-detail">${esc(c.detail)}</span></li>`).join('')}
    </ul>
  </section>`;
}

function promptsCard(offer, version) {
  const hasText = session.versionId === version.id && Boolean(session.cvText);
  const report = hasText ? session.report : version;
  const { prompts, manual } = buildPrompts(report, offer.ignored, {
    title: offer.title,
    jdText: includeText ? offer.jdText : null,
    cvText: includeText && hasText ? session.cvText : null,
  });
  currentPrompts = prompts;
  return `
  <section class="card" aria-labelledby="prompts-title">
    <h2 id="prompts-title">Qué pedirle a tu IA</h2>
    <label class="toggle"><input type="checkbox" id="include-text" ${includeText ? 'checked' : ''}>
      <span>Incluir en los prompts el texto de la oferta y de mi CV, para pegarlos directamente en ChatGPT, Claude, Gemini o la IA que uses.</span></label>
    ${includeText && !hasText ? '<p class="hint" style="margin:-6px 0 14px">El texto de tu CV no se guarda, así que en esta versión los prompts llevan un hueco para que lo pegues tú.</p>' : ''}
    ${prompts.map((p, i) => `
      <details class="prompt"${i === 0 ? ' open' : ''}>
        <summary><span class="prompt-title">${esc(p.title)}</span><span class="prompt-why">${esc(p.why)}</span>
          <button class="btn small" type="button" data-action="copy" data-index="${i}">Copiar</button></summary>
        <pre>${esc(p.text)}</pre>
      </details>`).join('')}
    ${manual.length ? `<div class="manual"><h3>Lo que tienes que arreglar tú en el archivo</h3>
      <p class="hint">Son problemas de formato: una IA de chat no puede corregirlos por ti.</p>
      <ul>${manual.map((m) => `<li><strong>${esc(m.title)}.</strong> <span>${esc(m.detail)}</span></li>`).join('')}</ul></div>` : ''}
  </section>`;
}

function chart(totals) {
  const w = 600, h = 120, padX = 28, padTop = 18, padBottom = 20;
  const x = (i) => padX + (i * (w - 2 * padX)) / (totals.length - 1);
  const y = (v) => padTop + ((100 - v) * (h - padTop - padBottom)) / 100;
  const points = totals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `
  <div class="chart" role="img" aria-label="Evolución de la puntuación total: ${totals.join(', ')}">
    <svg viewBox="0 0 ${w} ${h}">
      ${[0, 50, 100].map((v) => `<line class="grid" x1="${padX}" x2="${w - padX}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}
      <polyline class="line" points="${points}"/>
      ${totals.map((v, i) => `<circle class="dot" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4"/><text x="${x(i).toFixed(1)}" y="${(y(v) - 9).toFixed(1)}" text-anchor="middle">${v}</text><text x="${x(i).toFixed(1)}" y="${h - 4}" text-anchor="middle">v${i + 1}</text>`).join('')}
    </svg>
  </div>`;
}

function historyCard(offer, version) {
  const scores = offer.versions.map((v) => computeScores(v, offer.ignored));
  const rows = offer.versions.map((v, i) => {
    const s = scores[i];
    const d = i > 0 ? deltaChip(s.total - scores[i - 1].total) : '';
    const isCurrent = v.id === version.id;
    return `<tr class="${isCurrent ? 'current' : ''}">
      <td>v${i + 1}</td><td>${esc(fmtDate(v.date))}</td><td class="file">${esc(v.fileName)}</td>
      <td class="num"><strong>${s.total}</strong>${d}</td><td class="num">${s.leg}</td><td class="num">${s.match}</td><td class="num">${s.qual}</td>
      <td>${isCurrent ? '<span class="meta">En pantalla</span>' : `<button class="btn small" type="button" data-action="view" data-id="${esc(v.id)}">Ver</button>`}
        <button class="btn small danger" type="button" data-action="delete-version" data-id="${esc(v.id)}" aria-label="Eliminar versión ${i + 1}" title="Eliminar versión ${i + 1}">×</button></td></tr>`;
  });
  return `
  <section class="card" aria-labelledby="history-title">
    <div class="card-head"><h2 id="history-title">Historial para esta oferta</h2><p class="meta">${esc(offer.title)}</p></div>
    ${offer.versions.length > 1 ? chart(scores.map((s) => s.total)) : '<p class="hint" style="margin-bottom:12px">Cuando mejores tu CV, vuelve a subirlo con esta misma oferta seleccionada y verás aquí la evolución.</p>'}
    <div class="table-scroll"><table>
      <thead><tr><th>Versión</th><th>Fecha</th><th>Archivo</th><th class="num">Total</th><th class="num">Legibilidad</th><th class="num">Encaje</th><th class="num">Contenido</th><th></th></tr></thead>
      <tbody>${rows.reverse().join('')}</tbody>
    </table></div>
    <div class="card-foot"><button class="btn link danger" type="button" data-action="delete-offer">Eliminar esta oferta y su historial</button></div>
  </section>`;
}

function renderResults() {
  const offer = currentOffer();
  if (!offer || offer.versions.length === 0) {
    els.results.innerHTML = '';
    return;
  }
  let index = offer.versions.findIndex((v) => v.id === view.versionId);
  if (index < 0) index = offer.versions.length - 1;
  const version = offer.versions[index];
  view.versionId = version.id;
  const scores = computeScores(version, offer.ignored);
  const cmp = index > 0 ? compareReports(offer.versions[index - 1], version, offer.ignored) : null;

  els.results.innerHTML =
    scoreCard(offer, version, index, scores, cmp) +
    (cmp ? changesCard(cmp, index) : '') +
    (version.readable ? keywordsCard(offer, version, scores) : '') +
    `<div class="cols">${checksCard('leg-title', 'Legibilidad', scores.leg, version.leg.checks)}${version.readable ? checksCard('qual-title', 'Contenido', scores.qual, version.qual.checks) : ''}</div>` +
    promptsCard(offer, version) +
    historyCard(offer, version);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

async function onResultsClick(event) {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const offer = currentOffer();
  if (!offer) return;
  const { action, id } = target.dataset;

  if (action === 'copy') {
    event.preventDefault();
    const ok = await copyText(currentPrompts[Number(target.dataset.index)].text);
    target.textContent = ok ? 'Copiado ✓' : 'No se pudo copiar';
    setTimeout(() => { target.textContent = 'Copiar'; }, 1800);
    return;
  }
  if (action === 'ignore' && !offer.ignored.includes(id)) offer.ignored.push(id);
  else if (action === 'restore') offer.ignored = offer.ignored.filter((x) => x !== id);
  else if (action === 'view') view.versionId = id;
  else if (action === 'delete-version') {
    if (!confirm('¿Eliminar esta versión del historial?')) return;
    store.removeVersion(offer, id);
    if (offer.versions.length === 0) store.removeOffer(state, offer.id);
    if (view.versionId === id) view.versionId = null;
  } else if (action === 'delete-offer') {
    if (!confirm(`¿Eliminar la oferta «${offer.title}» y todas sus versiones?`)) return;
    store.removeOffer(state, offer.id);
  } else return;

  if (!currentOffer()) {
    view = { offerId: null, versionId: null };
    els.title.value = '';
    els.jd.value = '';
  }
  persist();
  renderOfferSelect();
  renderResults();
  if (action === 'view') els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------------------------------------------------------------------------
// Datos: exportar, importar y borrar
// ---------------------------------------------------------------------------

function exportData() {
  const blob = new Blob([store.exportState(state)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'ats-cv-checker-historial.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function importData() {
  const file = els.importFile.files[0];
  els.importFile.value = '';
  if (!file) return;
  try {
    const count = store.importState(state, await file.text());
    persist();
    renderOfferSelect();
    renderResults();
    alert(`Se han importado ${count} oferta(s).`);
  } catch (err) {
    alert(err.message);
  }
}

function wipeData() {
  if (!confirm('¿Borrar todas las ofertas y versiones guardadas en este navegador? No se puede deshacer.')) return;
  state = store.emptyState();
  view = { offerId: null, versionId: null };
  session = { versionId: null, cvText: null };
  persist();
  els.title.value = '';
  els.jd.value = '';
  renderOfferSelect();
  renderResults();
}

// ---------------------------------------------------------------------------
// Inicio
// ---------------------------------------------------------------------------

els.form.addEventListener('submit', onSubmit);
els.file.addEventListener('change', () => setFile(els.file.files[0]));
['dragenter', 'dragover'].forEach((type) => els.drop.addEventListener(type, (e) => { e.preventDefault(); els.drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((type) => els.drop.addEventListener(type, () => els.drop.classList.remove('over')));
els.drop.addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.dataTransfer && e.dataTransfer.files.length) setFile(e.dataTransfer.files[0]);
});
els.offerSelect.addEventListener('change', () => {
  const offer = state.offers.find((o) => o.id === els.offerSelect.value);
  view = { offerId: offer ? offer.id : null, versionId: null };
  if (!offer) {
    els.title.value = '';
    els.jd.value = '';
  }
  showError('');
  syncOfferFields();
  renderResults();
});
els.results.addEventListener('click', onResultsClick);
els.results.addEventListener('change', (event) => {
  if (event.target.id === 'include-text') {
    includeText = event.target.checked;
    renderResults();
  }
});
els.exportBtn.addEventListener('click', exportData);
els.importBtn.addEventListener('click', () => els.importFile.click());
els.importFile.addEventListener('change', importData);
els.wipe.addEventListener('click', wipeData);

renderOfferSelect();
