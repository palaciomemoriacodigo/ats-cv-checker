// Interfaz: formulario, resultados, historial y prompts.

import { compileDict } from './keywords.js';
import { SKILL_FILES, parseSkills } from './dictionary.js';
import { analyze, computeScores, needsContext, nextSteps, WEIGHTS } from './scoring.js';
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
  dataStatus: $('data-status'), dataMessage: $('data-message'),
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
let activeTab = 'kw';
/** Las barras solo se animan al llegar un análisis nuevo, no en cada repintado. */
let fresh = false;

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tone = (score) => (score >= 75 ? 'ok' : score >= 50 ? 'warn' : 'fail');
const fmtDate = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function loadDict() {
  if (!dictPromise) {
    dictPromise = Promise.all(
      SKILL_FILES.map(async (name) => {
        const response = await fetch(new URL(`../data/skills/${name}.txt`, import.meta.url));
        if (!response.ok) throw new Error('No se ha podido cargar el diccionario de habilidades.');
        return parseSkills(await response.text(), name);
      })
    ).then((parts) => compileDict(parts.flat()));
    dictPromise.catch(() => { dictPromise = null; });
  }
  return dictPromise;
}

function persist() {
  saved = store.saveState(state);
  renderDataStatus();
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
    state.offers.map((o) => `<option value="${esc(o.id)}">${esc(o.title)} (${o.versions.length} ${o.versions.length === 1 ? 'versión' : 'versiones'})</option>`)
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
    els.offerHint.textContent = 'Sube otra versión de tu CV para compararla con las anteriores. Para una oferta distinta elige «Nueva oferta».';
  } else {
    els.offerHint.textContent = 'Elige una oferta guardada para añadirle una nueva versión de tu CV.';
  }
}

function setFile(file) {
  selectedFile = file || null;
  els.drop.classList.toggle('has-file', Boolean(file));
  els.dropText.innerHTML = file
    ? `<strong>${esc(file.name)}</strong> (${(file.size / 1024).toFixed(0)} KB). Pulsa para cambiarlo`
    : '<strong>Elige tu CV</strong> o arrástralo aquí';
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
    activeTab = report.readable ? 'kw' : 'review';
    fresh = true;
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

const verdictWord = (total) => (total >= 75 ? 'Bien encaminado' : total >= 50 ? 'Mejorable' : 'Necesita trabajo');

function changesBlock(cmp, index) {
  const verdicts = {
    better: `Has mejorado ${cmp.delta.total} puntos frente a la versión ${index}`,
    worse: `Has bajado ${Math.abs(cmp.delta.total)} puntos frente a la versión ${index}`,
    same: `Sin cambios relevantes frente a la versión ${index}`,
  };
  const marks = (items, cls) => `<ul class="kws">${items.map((i) => `<li class="kw ${cls}"><span class="kw-label">${esc(i)}</span></li>`).join('')}</ul>`;
  const lines = (items) => `<ul class="plain">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
  const groups = [
    cmp.gained.length ? `<div><h4>Palabras clave que ganas</h4>${marks(cmp.gained, 'has')}</div>` : '',
    cmp.lost.length ? `<div><h4>Palabras clave que pierdes</h4>${marks(cmp.lost, 'miss')}</div>` : '',
    cmp.fixed.length ? `<div><h4>Resuelto</h4>${lines(cmp.fixed.map((c) => c.title))}</div>` : '',
    cmp.broken.length ? `<div><h4>Problemas nuevos</h4>${lines(cmp.broken.map((c) => `${c.title}. ${c.detail}`))}</div>` : '',
  ].join('');
  return `
    <div class="changes verdict-${cmp.verdict}">
      <h3>${verdicts[cmp.verdict]}</h3>
      ${groups ? `<div class="changes-grid">${groups}</div>` : '<p class="meta">Las palabras clave y las comprobaciones son las mismas que en la versión anterior.</p>'}
      ${cmp.sameEngine ? '' : '<p class="notice">La versión anterior se analizó con otra versión del motor, así que la comparación es orientativa.</p>'}
    </div>`;
}

function nextStepsBlock(version, ignored) {
  const { steps, facts } = nextSteps(version, ignored);
  if (!steps.length && !facts.length) return '<div class="next"><h3>Por dónde empezar</h3><p class="meta">No queda nada importante por corregir para esta oferta.</p></div>';
  return `
    <div class="next">
      <h3>Por dónde empezar</h3>
      ${steps.length ? `<ol class="next-list">${steps.map((s) => `
        <li><span class="gain">${s.gain ? `+${s.gain}` : '!'}</span>
          <div><p class="next-title">${esc(s.title)}</p><p class="next-detail">${esc(s.detail)}</p></div>
          <button class="btn small" type="button" data-action="tab" data-tab="${s.tab}">Ver</button></li>`).join('')}</ol>
        <p class="hint">Los puntos son lo máximo que subiría la nota total con cada acción.</p>` : ''}
      ${facts.length ? `<p class="next-facts"><strong>No depende de cómo redactes:</strong> ${facts.map((k) => esc(k.label)).join(', ')}. ${facts.length === 1 ? 'Es un requisito' : 'Son requisitos'} de la oferta que tu CV no cumple hoy; valóralo antes de inscribirte.</p>` : ''}
    </div>`;
}

function scoreBlock(version, index, scores, cmp, ignored) {
  const sub = (key, name, weight) => `
    <div class="sub">
      <span class="sub-name">${name}</span>
      <span class="sub-val">${scores[key]}${cmp ? deltaChip(cmp.delta[key]) : ''}</span>
      <div class="stroke"><span class="ink-${tone(scores[key])}" style="width:${Math.max(scores[key], 2)}%"></span></div>
      <span class="sub-weight">${Math.round(weight * 100)} % de la nota</span>
    </div>`;
  const notices = [...version.notices];
  if (!saved) notices.push('No se ha podido guardar el historial en este navegador (modo privado o almacenamiento lleno). El resultado se perderá al cerrar la pestaña.');
  return `
  <section class="panel report${fresh ? ' fresh' : ''}" aria-labelledby="score-title">
    <header class="report-head">
      <h2 id="score-title">Versión ${index + 1} de tu CV</h2>
      <p class="meta">${esc(version.fileName)}, ${esc(fmtDate(version.date))}</p>
    </header>
    <div class="score">
      <div class="score-main">
        <p class="score-figure" role="img" aria-label="Puntuación total: ${scores.total} sobre 100"><span class="score-num ink-${tone(scores.total)}">${scores.total}</span><span class="score-of">de 100</span></p>
        <p class="score-word">${verdictWord(scores.total)}${cmp ? deltaChip(cmp.delta.total) : ''}</p>
      </div>
      <div class="subs">
        ${sub('leg', 'Legibilidad', WEIGHTS.leg)}
        ${sub('match', 'Encaje con la oferta', WEIGHTS.match)}
        ${sub('qual', 'Contenido', WEIGHTS.qual)}
      </div>
    </div>
    ${notices.map((n) => `<p class="notice">${esc(n)}</p>`).join('')}
    ${cmp ? changesBlock(cmp, index) : ''}
    ${nextStepsBlock(version, ignored)}
  </section>`;
}

function splitKeywords(offer, version) {
  const ignored = new Set(offer.ignored);
  const byWeight = (a, b) => b.weight - a.weight;
  const all = version.match.keywords;
  const active = all.filter((k) => !ignored.has(k.id));
  return {
    all,
    byId: new Map(active.map((k) => [k.id, k])),
    missing: active.filter((k) => !k.found && !k.neutral).sort(byWeight),
    found: active.filter((k) => k.found).sort(byWeight),
    skipped: all.filter((k) => ignored.has(k.id)),
  };
}

const REQ_LABEL = { ok: 'Lo cubres', part: 'En parte', gap: 'No lo cubres', manual: 'Compruébalo tú' };

function requirementStatus(items) {
  const scored = items.filter((k) => !k.neutral);
  if (!scored.length) return 'manual';
  const have = scored.filter((k) => k.found).length;
  return have === scored.length ? 'ok' : have === 0 ? 'gap' : 'part';
}

function keywordChip(k, extra = '') {
  const cls = k.neutral ? 'maybe' : k.found ? 'has' : 'miss';
  return `
    <li class="kw ${cls}"><span class="kw-label">${esc(k.label)}</span>${extra}
      <button class="kw-x" type="button" data-action="ignore" data-id="${esc(k.id)}" aria-label="No es relevante: ${esc(k.label)}" title="No es relevante para este puesto">×</button></li>`;
}

function keywordsPanel(offer, version, scores) {
  const { all, byId, missing, found, skipped } = splitKeywords(offer, version);
  const requirements = version.match.requirements || [];
  const inRequirement = new Set(requirements.flatMap((r) => r.kw));
  const modeTag = (k) => (k.mode === 'must' ? '<span class="kw-tag must">requisito</span>' : k.mode === 'nice' ? '<span class="kw-tag">valorable</span>' : '');
  const listOnly = (k) => (!k.inContext && needsContext(k) ? '<span class="kw-tag">solo en lista</span>' : '');
  if (all.length === 0 && requirements.length === 0) {
    return '<p class="meta">No he encontrado requisitos ni palabras clave en la oferta. Comprueba que has pegado el texto completo.</p>';
  }

  const reqItems = requirements.map((r) => {
    const items = r.kw.map((id) => byId.get(id)).filter(Boolean);
    const status = requirementStatus(items);
    const notes = items.filter((k) => k.note).map((k) => `<p class="req-note">${esc(k.note)}</p>`).join('');
    return `
      <li class="req req-${status}">
        <p class="req-head"><span class="req-flag">${REQ_LABEL[status]}</span>${r.mode === 'nice' ? '<span class="kw-tag">valorable</span>' : ''}</p>
        <p class="req-text">${esc(r.text)}</p>
        ${items.length ? `<ul class="kws">${items.map((k) => keywordChip(k, k.found ? listOnly(k) : '')).join('')}</ul>` : ''}
        ${notes}
        ${status === 'manual' ? '<p class="req-note">No he reconocido aquí ninguna habilidad concreta. Compáralo tú con tu CV; el primer prompt le pide a tu IA que lo revise.</p>' : ''}
      </li>`;
  });

  const otherMissing = missing.filter((k) => !inRequirement.has(k.id));
  const otherFound = found.filter((k) => !inRequirement.has(k.id));
  const counts = { ok: 0, part: 0, gap: 0, manual: 0 };
  requirements.forEach((r) => { counts[requirementStatus(r.kw.map((id) => byId.get(id)).filter(Boolean))]++; });

  return `
    <p class="panel-intro">${requirements.length
      ? `La oferta tiene <strong>${requirements.length} ${requirements.length === 1 ? 'requisito' : 'requisitos'}</strong>: cubres ${counts.ok} del todo, ${counts.part} en parte y ${counts.gap} no${counts.manual ? `; ${counts.manual} ${counts.manual === 1 ? 'lo tienes' : 'los tienes'} que comprobar tú` : ''}. `
      : ''}En total, tu CV contiene ${scores.found} de las ${scores.keywords} cosas concretas que pide (cobertura ponderada del ${scores.coverage} %).</p>
    ${requirements.length ? `<div class="kw-group"><h3>Requisitos de la oferta</h3>
      <p class="hint">Si algo marcado no es un requisito real, pulsa × y dejará de contar.</p>
      <ul class="reqs">${reqItems.join('')}</ul></div>` : ''}
    ${otherMissing.length || otherFound.length ? `<div class="kw-group"><h3>${requirements.length ? 'Otras palabras clave de la oferta' : 'Palabras clave de la oferta'}</h3>
      <p class="hint">Salen de la descripción del puesto y sus funciones.${otherFound.some((k) => !k.inContext && needsContext(k)) ? ' «Solo en lista» significa que la mencionas, pero no dentro de una frase que explique dónde la usaste.' : ''}</p>
      <ul class="kws">${otherMissing.map((k) => keywordChip(k, modeTag(k))).join('')}${otherFound.map((k) => keywordChip(k, listOnly(k))).join('')}</ul></div>` : ''}
    ${skipped.length ? `<div class="kw-group"><h3>Descartadas</h3>
      <ul class="kws">${skipped.map((k) => `<li class="kw off"><span class="kw-label">${esc(k.label)}</span>
        <button class="kw-x" type="button" data-action="restore" data-id="${esc(k.id)}" aria-label="Volver a contar: ${esc(k.label)}" title="Volver a contar">↺</button></li>`).join('')}</ul></div>` : ''}`;
}

function checksColumn(title, score, checks) {
  const label = { warn: 'Mejorable', fail: 'Problema' };
  const order = { fail: 0, warn: 1 };
  const issues = checks.filter((c) => c.status !== 'ok').sort((a, b) => order[a.status] - order[b.status]);
  const passed = checks.filter((c) => c.status === 'ok');
  return `
    <div class="review-col">
      <h3>${title} <span class="review-score ink-${tone(score)}">${score}</span></h3>
      ${issues.length ? `<ul class="checks">${issues.map((c) => `
        <li class="check ${c.status}">
          <p class="check-title"><span class="check-flag">${label[c.status]}</span> ${esc(c.title)}</p>
          <p class="check-detail">${esc(c.detail)}</p>
          ${c.max ? `<p class="check-points">${c.points} de ${c.max} puntos</p>` : `<p class="check-points">${c.points} puntos</p>`}
        </li>`).join('')}</ul>` : '<p class="meta">Nada que corregir aquí.</p>'}
      ${passed.length ? `<details class="passed"><summary>${passed.length} ${passed.length === 1 ? 'comprobación correcta' : 'comprobaciones correctas'}</summary>
        <ul>${passed.map((c) => `<li>${esc(c.title)}</li>`).join('')}</ul></details>` : ''}
    </div>`;
}

function reviewPanel(version, scores) {
  return `<div class="review">
    ${checksColumn('Legibilidad', scores.leg, version.leg.checks)}
    ${version.readable ? checksColumn('Contenido', scores.qual, version.qual.checks) : ''}
  </div>`;
}

function getPrompts(offer, version) {
  const hasText = session.versionId === version.id && Boolean(session.cvText);
  const report = hasText ? session.report : version;
  const built = buildPrompts(report, offer.ignored, {
    title: offer.title,
    jdText: includeText ? offer.jdText : null,
    cvText: includeText && hasText ? session.cvText : null,
  });
  return { ...built, hasText };
}

function promptsPanel({ prompts, manual, hasText }) {
  currentPrompts = prompts;
  return `
    <p class="panel-intro">Copia un prompt y pégalo en ChatGPT, Claude, Gemini o la IA que uses. Están escritos con lo que se ha detectado en tu CV y le piden que te pregunte antes de inventar nada.</p>
    <label class="toggle"><input type="checkbox" id="include-text" ${includeText ? 'checked' : ''}>
      <span>Incluir el texto de la oferta y de mi CV dentro del prompt</span></label>
    ${includeText && !hasText ? '<p class="hint">El texto de tu CV no se guarda, así que en esta versión los prompts llevan un hueco para que lo pegues tú.</p>' : ''}
    ${prompts.map((p, i) => `
      <details class="prompt"${i === 0 ? ' open' : ''}>
        <summary><span class="prompt-title">${esc(p.title)}</span><span class="prompt-why">${esc(p.why)}</span>
          <button class="btn small" type="button" data-action="copy" data-index="${i}">Copiar</button></summary>
        <pre>${esc(p.text)}</pre>
      </details>`).join('')}
    ${manual.length ? `<div class="manual"><h3>Lo que tienes que arreglar tú en el archivo</h3>
      <p class="hint">Son problemas de formato: una IA de chat no puede corregirlos por ti.</p>
      <ul>${manual.map((m) => `<li><strong>${esc(m.title)}.</strong> ${esc(m.detail)}</li>`).join('')}</ul></div>` : ''}`;
}

function chart(totals) {
  const w = 600, h = 130, padX = 26, padTop = 22, padBottom = 22;
  const x = (i) => padX + (i * (w - 2 * padX)) / (totals.length - 1);
  const y = (v) => padTop + ((100 - v) * (h - padTop - padBottom)) / 100;
  const points = totals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `
  <div class="chart" role="img" aria-label="Evolución de la puntuación total: ${totals.join(', ')}">
    <svg viewBox="0 0 ${w} ${h}">
      ${[0, 50, 100].map((v) => `<line class="grid" x1="${padX}" x2="${w - padX}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}
      <polyline class="line" points="${points}"/>
      ${totals.map((v, i) => `<circle class="dot" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="5"/><text class="val" x="${x(i).toFixed(1)}" y="${(y(v) - 11).toFixed(1)}" text-anchor="middle">${v}</text><text x="${x(i).toFixed(1)}" y="${h - 4}" text-anchor="middle">v${i + 1}</text>`).join('')}
    </svg>
  </div>`;
}

function historyPanel(offer, version) {
  const scores = offer.versions.map((v) => computeScores(v, offer.ignored));
  const rows = offer.versions.map((v, i) => {
    const s = scores[i];
    const d = i > 0 ? deltaChip(s.total - scores[i - 1].total) : '';
    const isCurrent = v.id === version.id;
    return `<tr class="${isCurrent ? 'current' : ''}">
      <td>v${i + 1}</td><td class="file">${esc(v.fileName)}<span class="when">${esc(fmtDate(v.date))}</span></td>
      <td class="num"><strong>${s.total}</strong>${d}</td><td class="num opt">${s.leg}</td><td class="num opt">${s.match}</td><td class="num opt">${s.qual}</td>
      <td class="actions">${isCurrent ? '<span class="meta">En pantalla</span>' : `<button class="btn small" type="button" data-action="view" data-id="${esc(v.id)}">Ver</button>`}
        <button class="btn small quiet" type="button" data-action="delete-version" data-id="${esc(v.id)}" aria-label="Eliminar versión ${i + 1}" title="Eliminar versión ${i + 1}">×</button></td></tr>`;
  });
  return `
    <p class="panel-intro">Versiones de tu CV analizadas contra la oferta «${esc(offer.title)}».</p>
    ${offer.versions.length > 1 ? chart(scores.map((s) => s.total)) : '<p class="hint">Cuando mejores tu CV, vuelve a subirlo con esta misma oferta seleccionada y verás aquí la evolución.</p>'}
    <div class="table-scroll"><table>
      <thead><tr><th>Versión</th><th>Archivo</th><th class="num">Total</th><th class="num opt">Legibilidad</th><th class="num opt">Encaje</th><th class="num opt">Contenido</th><th></th></tr></thead>
      <tbody>${rows.reverse().join('')}</tbody>
    </table></div>
    <p class="hint">Este historial vive solo en este navegador. Para conservarlo o verlo en otro dispositivo, <a href="#datos">guarda una copia</a>.</p>
    <p class="panel-foot"><button class="btn link danger" type="button" data-action="delete-offer">Eliminar esta oferta y su historial</button></p>`;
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
  const built = getPrompts(offer, version);
  const issues = [...version.leg.checks, ...(version.readable ? version.qual.checks : [])].filter((c) => c.status !== 'ok').length;
  const missing = splitKeywords(offer, version).missing.length;

  const tabs = [
    version.readable ? ['kw', 'Requisitos', missing ? `faltan ${missing}` : 'todo cubierto'] : null,
    ['review', 'Revisión', issues ? `${issues} ${issues === 1 ? 'aviso' : 'avisos'}` : 'sin avisos'],
    ['prompts', 'Prompts para tu IA', `${built.prompts.length} para copiar`],
    ['history', 'Historial', `${offer.versions.length} ${offer.versions.length === 1 ? 'versión' : 'versiones'}`],
  ].filter(Boolean);
  if (!tabs.some(([id]) => id === activeTab)) activeTab = tabs[0][0];
  const body = {
    kw: () => keywordsPanel(offer, version, scores),
    review: () => reviewPanel(version, scores),
    prompts: () => promptsPanel(built),
    history: () => historyPanel(offer, version),
  }[activeTab]();

  els.results.innerHTML =
    scoreBlock(version, index, scores, cmp, offer.ignored) +
    `<div class="tabs" role="tablist" aria-label="Detalle del análisis">${tabs.map(([id, name, count]) => `
      <button class="tab" type="button" role="tab" id="tab-${id}" aria-selected="${id === activeTab}" aria-controls="tabpanel" data-action="tab" data-tab="${id}">
        <span class="tab-name">${name}</span><span class="tab-count">${count}</span></button>`).join('')}</div>
    <section class="panel tabpanel" role="tabpanel" id="tabpanel" aria-labelledby="tab-${activeTab}">${body}</section>`;
  fresh = false;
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
  if (action === 'tab') {
    activeTab = target.dataset.tab;
    renderResults();
    const tab = document.getElementById('tab-' + activeTab);
    if (tab) {
      tab.focus({ preventScroll: true });
      if (!target.classList.contains('tab')) tab.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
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
  if (action === 'view') {
    activeTab = 'kw';
    renderResults();
    els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// ---------------------------------------------------------------------------
// Datos: exportar, importar y borrar
// ---------------------------------------------------------------------------

/** Dice en lenguaje llano cuánto hay guardado y activa o no la descarga. */
function renderDataStatus() {
  const offers = state.offers.length;
  const versions = state.offers.reduce((acc, o) => acc + o.versions.length, 0);
  els.dataStatus.textContent = offers
    ? `Ahora mismo tienes ${offers === 1 ? 'guardada 1 oferta' : `guardadas ${offers} ofertas`} y ${versions} ${versions === 1 ? 'versión' : 'versiones'} de tu CV en este navegador.`
    : 'Ahora mismo no tienes nada guardado en este navegador. Cuando analices tu primer CV, aparecerá aquí.';
  els.exportBtn.disabled = offers === 0;
}

function showDataMessage(text, isError = false) {
  els.dataMessage.hidden = !text;
  els.dataMessage.textContent = text || '';
  els.dataMessage.classList.toggle('is-error', isError);
}

function exportData() {
  const fileName = `ats-cv-checker-copia-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([store.exportState(state)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  showDataMessage(`Copia descargada. Búscala en tu carpeta de Descargas con el nombre «${fileName}» y guárdala en un sitio seguro.`);
}

async function importData() {
  const file = els.importFile.files[0];
  els.importFile.value = '';
  if (!file) return;
  try {
    const before = new Set(state.offers.map((o) => o.id));
    const count = store.importState(state, await file.text());
    const replaced = state.offers.slice(0, count).filter((o) => before.has(o.id)).length;
    persist();
    renderOfferSelect();
    renderResults();
    renderDataStatus();
    showDataMessage(
      `Copia recuperada: ${count} ${count === 1 ? 'oferta' : 'ofertas'}` +
        (replaced ? ` (${replaced} ya ${replaced === 1 ? 'estaba' : 'estaban'} aquí y se ${replaced === 1 ? 'ha' : 'han'} actualizado)` : '') +
        `. ${count === 1 ? 'La tienes' : 'Las tienes'} en «Oferta guardada», al principio de la página.` +
        (saved ? '' : ' Aviso: este navegador no permite guardar, así que se perderán al cerrar la pestaña.')
    );
  } catch {
    showDataMessage('Ese archivo no es una copia de tu historial. Elige el que descargaste aquí con «Descargar copia»: su nombre empieza por «ats-cv-checker-copia» y termina en «.json».', true);
  }
}

function wipeData() {
  if (!confirm('Vas a borrar todas las ofertas y resultados guardados en este navegador. No se puede deshacer. Si quieres conservarlos, descarga antes una copia.\n\n¿Borrar todo?')) return;
  state = store.emptyState();
  view = { offerId: null, versionId: null };
  session = { versionId: null, cvText: null };
  persist();
  els.title.value = '';
  els.jd.value = '';
  renderOfferSelect();
  renderResults();
  renderDataStatus();
  showDataMessage('Historial borrado de este navegador.');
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
renderDataStatus();
