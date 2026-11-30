// Interfaz: formulario, resultados, historial y prompts.

import { compileDict } from './keywords.js';
import { SKILL_FILES, parseSkills } from './dictionary.js';
import { analyze, annotateCv, computeScores, honestPlan, isFactGap, needsContext, nextSteps, ENGINE_VERSION, WEIGHTS } from './scoring.js';
import { compareReports } from './compare.js';
import { buildPrompts } from './prompts.js';
import { extractFile } from './extract.js';
import { cleanAiText, findBlanks } from './aitext.js';
import { guessTitle } from './title.js';
import { indexCv, findNovelties } from './novelty.js';
import { SAMPLE_TITLE, SAMPLE_OFFER, SAMPLE_CV } from './sample.js';
import { buildCvDocx, DOCX_MIME } from './docx.js';
import { parseRoles, findRole, suggestRoles, rolesBySector, sortedRoles, profileText } from './roles.js';
import * as store from './storage.js';

const $ = (id) => document.getElementById(id);
const els = {
  form: $('form'), offerField: $('offer-field'), offerSelect: $('offer-select'), offerHint: $('offer-hint'),
  title: $('title'), jd: $('jd'), drop: $('drop'), file: $('file'), dropText: $('drop-text'),
  error: $('form-error'), analyze: $('analyze'), results: $('results'),
  exportBtn: $('export'), importBtn: $('import'), importFile: $('import-file'), wipe: $('wipe'),
  dataStatus: $('data-status'), dataMessage: $('data-message'),
  pasteJd: $('paste-jd'), tryExample: $('try-example'), cvPaste: $('cv-paste'),
  role: $('role'), profile: $('profile'), roleHint: $('role-hint'),
};

let state = store.loadState();
let dictPromise = null;
let dictLoaded = null;
/** Texto que se está probando en «Tu CV por dentro», por versión. Solo vive en memoria. */
const drafts = new Map();
let draftTimer = null;
/** Lo que el usuario ha pegado de su IA en la pestaña de prompts, y el aviso al cargarlo en el editor. */
let aiPaste = '';
let cvNotice = '';
/** El nombre del puesto lo ha puesto la página (y puede cambiarlo) o lo ha escrito el usuario. */
let titleIsAuto = false;
/** Tras «Subir el CV nuevo» de la guía, el archivo elegido se analiza sin más clics. */
let autoAnalyze = false;
/** Avance de la guía de cuatro pasos, por versión. Solo en memoria. */
const guides = new Map();
let selectedFile = null;
let view = { offerId: null, versionId: null };
/** Texto del último CV analizado. Solo vive en memoria mientras la pestaña está abierta. */
let session = { versionId: null, cvText: null };
let includeText = true;
/** Si el usuario prefiere que la IA le pregunte antes de escribir. Por defecto devuelve el CV sin preguntar. */
let askFirst = false;
let detailTimer = null;
let saved = true;
let currentPrompts = [];
/** Lo que el usuario ha dicho tener de la oferta en pantalla ('yes', 'some' o 'no' por palabra clave). */
let currentAnswers = {};
let activeTab = 'kw';
/** Las barras solo se animan al llegar un análisis nuevo, no en cada repintado. */
let fresh = false;
/** 'offer': se prepara el CV para una oferta concreta; 'role': para un puesto en general, sin oferta. */
let mode = 'offer';
let rolesPromise = null;
let roleTimer = null;
/** La lista del puesto la ha puesto la página (y puede cambiarla) o la ha tocado el usuario. */
let profileIsAuto = true;
/** Lo que hay en pantalla es de un puesto en general: los textos hablan de «lo que suele pedirse», no de «la oferta». */
let generic = false;
const og = (forOffer, forRole) => (generic ? forRole : forOffer);
/** Las notas de los requisitos se escriben pensando en una oferta. */
const noteText = (note) => (generic
  ? note.replace('La oferta la pide en', 'Suele pedirse en').replace('que pide la oferta', 'que suelen pedirse').replace('la oferta pide', 'suele pedirse').replace('La oferta pide', 'Suele pedirse').replace('La oferta lo pide', 'Suele pedirse')
  : note);

const ROLE_HINT = 'Escríbelo como lo buscarías en un portal de empleo.';

function loadRoles() {
  if (!rolesPromise) {
    rolesPromise = fetch('data/roles.txt')
      .then((res) => {
        if (!res.ok) throw new Error('No se ha podido cargar la lista de puestos.');
        return res.text();
      })
      .then((text) => {
        const roles = parseRoles(text);
        $('role-list').innerHTML = sortedRoles(roles).map((r) => `<option value="${esc(r.name)}"></option>`).join('');
        $('role-browse').querySelector('summary').textContent = `Ver los ${roles.length} puestos por sector`;
        $('role-sectors').innerHTML = rolesBySector(roles).map((group) => `
          <details class="role-sector"><summary>${esc(group.sector)} <span>${group.roles.length}</span></summary>
            <div class="role-chips">${group.roles.map(roleChip).join('')}</div></details>`).join('');
        return roles;
      });
    rolesPromise.catch(() => { rolesPromise = null; });
  }
  return rolesPromise;
}

const roleChip = (role) => `<button class="role-chip" type="button" data-role="${esc(role.name)}">${esc(role.name)}</button>`;

/** Enseña los campos de la oferta o los del puesto en general. */
function setMode(next) {
  mode = next === 'role' ? 'role' : 'offer';
  document.querySelectorAll('input[name="mode"]').forEach((input) => { input.checked = input.value === mode; });
  $('role-fields').hidden = mode !== 'role';
  $('role-browse').hidden = Boolean(currentOffer());
  $('offer-fields').hidden = mode !== 'offer';
  $('step1-name').textContent = mode === 'role' ? 'El puesto' : 'La oferta';
  if (mode === 'role') loadRoles().catch(() => {});
}

/** Rellena lo que suele pedirse para el puesto escrito, mientras el usuario no haya tocado la lista. */
async function fillProfile() {
  if (currentOffer()) return;
  const name = els.role.value.trim();
  let roles = [];
  try {
    roles = await loadRoles();
  } catch {
    roles = [];
  }
  if (name !== els.role.value.trim()) return;
  const role = name ? findRole(roles, name) : null;
  if (role && (profileIsAuto || !els.profile.value.trim())) {
    els.profile.value = profileText(role);
    profileIsAuto = true;
  } else if (!role && profileIsAuto) {
    els.profile.value = '';
  }
  els.roleHint.textContent = !name ? ROLE_HINT
    : role ? `Abajo tienes lo que suele pedirse para «${role.name}». Repásalo antes de analizar.`
      : 'No tengo una lista para ese puesto. Elige uno parecido, o escribe abajo lo que suelen pedir sus ofertas, una cosa por línea.';
  // Puestos parecidos, por si el elegido no es exactamente el que se busca.
  const similar = name ? suggestRoles(roles, name, 6).filter((r) => r !== role).slice(0, 5) : [];
  const box = $('role-suggest');
  const html = similar.length ? `<span>${role ? 'Otros parecidos:' : 'Quizá buscas:'}</span>${similar.map(roleChip).join('')}` : '';
  box.hidden = !similar.length;
  // Solo se repinta si cambia: al tocar una sugerencia, el campo pierde el foco y esto se vuelve a ejecutar.
  if (box.dataset.shown !== html) {
    box.innerHTML = html;
    box.dataset.shown = html;
  }
}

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
    ).then((parts) => {
      dictLoaded = compileDict(parts.flat());
      return dictLoaded;
    });
    dictPromise.catch(() => { dictPromise = null; });
  }
  return dictPromise;
}

/** Lo que de verdad pertenece al usuario: el ejemplo no se guarda ni se exporta. */
const ownOffers = () => state.offers.filter((o) => !o.example);

function persist() {
  saved = store.saveState({ ...state, offers: ownOffers() });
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
  const options = ['<option value="">Nuevo análisis</option>'].concat(
    state.offers.map((o) => `<option value="${esc(o.id)}">${o.example ? 'Ejemplo: ' : ''}${o.generic ? 'Puesto: ' : ''}${esc(o.title)} (${o.versions.length} ${o.versions.length === 1 ? 'versión' : 'versiones'})</option>`)
  );
  els.offerSelect.innerHTML = options.join('');
  els.offerSelect.value = view.offerId || '';
  syncOfferFields();
}

function syncOfferFields() {
  const offer = currentOffer();
  els.title.readOnly = Boolean(offer);
  els.jd.readOnly = Boolean(offer);
  els.role.readOnly = Boolean(offer);
  els.profile.readOnly = Boolean(offer);
  if (offer) {
    setMode(offer.generic ? 'role' : 'offer');
    if (offer.generic) {
      els.role.value = offer.title;
      els.profile.value = offer.jdText;
      els.roleHint.textContent = ROLE_HINT;
      $('role-suggest').hidden = true;
    } else {
      els.title.value = offer.title;
      els.jd.value = offer.jdText;
    }
    els.offerHint.textContent = 'Sube otra versión de tu CV para compararla con las anteriores. Para empezar otra cosa elige «Nuevo análisis».';
    els.pasteJd.hidden = true;
  } else {
    els.offerHint.textContent = 'Elige algo guardado para añadirle una nueva versión de tu CV.';
    els.pasteJd.hidden = !(navigator.clipboard && navigator.clipboard.readText);
  }
}

/** Deja el formulario vacío para empezar un análisis nuevo. */
function clearOfferFields() {
  els.title.value = '';
  els.jd.value = '';
  els.role.value = '';
  els.profile.value = '';
  els.roleHint.textContent = ROLE_HINT;
  $('role-suggest').hidden = true;
  titleIsAuto = false;
  profileIsAuto = true;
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

/** Rellena el nombre del puesto a partir de la oferta mientras el usuario no lo haya escrito a mano. */
function autoTitle() {
  if (currentOffer() || (els.title.value.trim() && !titleIsAuto)) return;
  const guess = guessTitle(els.jd.value);
  els.title.value = guess;
  titleIsAuto = Boolean(guess);
}

async function pasteOffer() {
  if (currentOffer()) return;
  try {
    const text = await navigator.clipboard.readText();
    if (!text.trim()) return showError('No hay nada copiado todavía. Copia primero el texto de la oferta.');
    els.jd.value = text.trim();
    showError('');
    autoTitle();
  } catch {
    showError('Tu navegador no deja pegar con el botón. Toca dentro del recuadro de la oferta y elige «Pegar».');
    els.jd.focus();
  }
}

/** Guarda el análisis como nueva versión de la oferta y lo enseña. */
function showAnalysis(offer, report, lines) {
  const version = store.addVersion(offer, report);
  // La versión en pantalla conserva los ejemplos de frases; la guardada, no.
  session = { versionId: version.id, cvText: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), report: { ...report, id: version.id } };
  persist();
  view = { offerId: offer.id, versionId: version.id };
  activeTab = report.readable ? 'kw' : 'review';
  fresh = true;
  aiPaste = '';
  setFile(null);
  els.file.value = '';
  els.cvPaste.value = '';
  renderOfferSelect();
  renderResults();
  els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function onSubmit(event) {
  event.preventDefault();
  showError('');
  const forRole = mode === 'role';
  let jdText;
  let title;
  if (forRole) {
    title = els.role.value.trim();
    if (!title) return showError('Escribe el puesto que buscas.');
    clearTimeout(roleTimer);
    await fillProfile();
    jdText = els.profile.value.trim();
    if (jdText.length < 3) return showError('Escribe lo que suelen pedir las ofertas de ese puesto, una cosa por línea. Si no lo sabes, pega una o dos ofertas de ejemplo.');
  } else {
    jdText = els.jd.value.trim();
    if (jdText.length < 80) return showError('Pega el texto completo de la oferta: sin ella no se puede medir el encaje.');
    if (!els.title.value.trim()) autoTitle();
    title = els.title.value.trim();
    if (!title) return showError('Escribe el nombre del puesto: no he podido sacarlo de la oferta.');
  }
  const pasted = els.cvPaste.value.trim();
  if (!selectedFile && pasted.length < 150) {
    return showError(pasted ? 'El texto del CV que has pegado es muy corto. Pégalo entero.' : 'Elige el archivo de tu CV, o pega su texto en «No tengo mi CV en PDF ni en Word».');
  }

  els.analyze.disabled = true;
  els.analyze.textContent = 'Analizando…';
  try {
    const fromText = () => ({
      lines: cleanAiText(pasted).text.normalize('NFKC').split('\n'),
      meta: { kind: 'txt', pages: null, columns: false, images: 0, tables: 0, oddChars: 0, pasted: true, fileName: 'Texto pegado' },
    });
    const [dict, extracted] = await Promise.all([loadDict(), selectedFile ? extractFile(selectedFile) : fromText()]);
    const existing = currentOffer() || store.findOffer(state, title, jdText);
    const isGeneric = existing ? Boolean(existing.generic) : forRole;
    const report = analyze({ lines: extracted.lines, meta: extracted.meta, jdText, title, dict, generic: isGeneric });
    const offer = existing || store.createOffer(state, { title, jdText, generic: isGeneric });
    showAnalysis(offer, report, extracted.lines);
  } catch (err) {
    console.error(err);
    showError(err && err.message ? err.message : 'Ha ocurrido un error al analizar el archivo.');
  } finally {
    els.analyze.disabled = false;
    els.analyze.textContent = 'Analizar CV';
  }
}

/** Carga una oferta y un CV inventados para enseñar cómo funciona. No se guarda. */
async function runExample() {
  showError('');
  try {
    const dict = await loadDict();
    state.offers = state.offers.filter((o) => !o.example);
    const offer = store.createOffer(state, { title: SAMPLE_TITLE, jdText: SAMPLE_OFFER });
    offer.example = true;
    const lines = SAMPLE_CV.split('\n');
    const meta = { kind: 'pdf', pages: 1, columns: false, images: 0, tables: 0, oddChars: 0, fileName: 'CV de ejemplo.pdf' };
    showAnalysis(offer, analyze({ lines, meta, jdText: SAMPLE_OFFER, title: SAMPLE_TITLE, dict }), lines);
  } catch (err) {
    showError(err && err.message ? err.message : 'No se ha podido cargar el ejemplo.');
  }
}

function leaveExample() {
  state.offers = state.offers.filter((o) => !o.example);
  view = { offerId: null, versionId: null };
  session = { versionId: null, cvText: null };
  clearOfferFields();
  setMode('offer');
  renderOfferSelect();
  renderResults();
  $('form-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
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

function nextStepsBlock(version, ignored, answers) {
  const { steps, lack } = nextSteps(version, ignored, answers);
  if (!steps.length && !lack.length) return `<div class="next"><h3>Por dónde empezar</h3><p class="meta">No queda nada importante por corregir para ${og('esta oferta', 'este puesto')}.</p></div>`;
  return `
    <div class="next">
      <h3>Por dónde empezar</h3>
      ${steps.length ? `<ol class="next-list">${steps.map((s) => `
        <li><span class="gain${s.upTo ? ' is-maybe' : ''}">${s.gain ? `${s.upTo ? '<small>hasta</small>' : ''}+${s.gain}` : s.upTo ? '?' : '!'}</span>
          <div><p class="next-title">${esc(s.title)}</p><p class="next-detail">${esc(s.detail)}</p></div>
          ${s.tab === 'guide' ? `<button class="btn small" type="button" data-action="goto-ask">${s.upTo ? 'Responder' : 'Ver'}</button>` : `<button class="btn small" type="button" data-action="tab" data-tab="${s.tab}">Ver</button>`}</li>`).join('')}</ol>
        <p class="hint">Los puntos son lo máximo que subiría la nota total con cada acción. Solo cuenta lo que tienes de verdad.</p>` : ''}
      ${lack.length ? `<p class="next-facts"><strong>${og('La oferta lo pide', 'Suele pedirse')} y no lo tienes:</strong> ${lack.map((k) => esc(k.label)).join(', ')}. No lo añadas a tu CV. Si es importante para el puesto, valóralo antes de inscribirte.</p>` : ''}
    </div>`;
}

/** El anillo que rodea la nota: se llena hasta su valor. */
const ring = (value) => `<svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"/><circle class="ring-fill" cx="60" cy="60" r="52" pathLength="100" style="--v:${value}"/></svg>`;

function scoreBlock(version, index, scores, cmp, ignored, isExample, answers) {
  const plan = honestPlan(version, ignored, answers);
  const ceiling = !version.readable ? '' : plan.pending.length && plan.ceilingMax > plan.ceiling
    ? `Techo honesto: entre ${plan.ceiling} y ${plan.ceilingMax}, según lo que tengas de verdad`
    : `Techo honesto: ${plan.ceiling}`;
  const sub = (key, name, weight) => `
    <div class="sub">
      <span class="sub-name">${name}</span>
      <span class="sub-val">${scores[key]}${cmp ? deltaChip(cmp.delta[key]) : ''}</span>
      <div class="stroke"><span class="ink-${tone(scores[key])}" style="width:${Math.max(scores[key], 2)}%"></span></div>
      <span class="sub-weight">${Math.round(weight * 100)} % de la nota</span>
    </div>`;
  const notices = [...version.notices];
  if (!saved && !isExample) notices.push('No se ha podido guardar el historial en este navegador (modo privado o almacenamiento lleno). El resultado se perderá al cerrar la pestaña.');
  return `
  <section class="panel report ink-${tone(scores.total)}${fresh ? ' fresh' : ''}" aria-labelledby="score-title">
    ${isExample ? '<p class="example-banner">Esto es un ejemplo con una oferta y un CV inventados. No se guarda. <button class="btn small" type="button" data-action="leave-example">Analizar mi CV</button></p>' : ''}
    <header class="report-head">
      <h2 id="score-title">Versión ${index + 1} de tu CV</h2>
      <p class="meta">${esc(version.fileName)}, ${esc(fmtDate(version.date))}</p>
    </header>
    <div class="score">
      <div class="score-main">
        <p class="score-figure ink-${tone(scores.total)}" role="img" aria-label="Puntuación total: ${scores.total} sobre 100">${ring(scores.total)}<span class="score-num">${scores.total}</span><span class="score-of">de 100</span></p>
        <p class="score-word"><span class="hl ink-${tone(scores.total)}">${verdictWord(scores.total)}</span>${cmp ? deltaChip(cmp.delta.total) : ''}</p>
        ${ceiling ? `<p class="score-ceiling">${ceiling}</p>` : ''}
      </div>
      <div class="subs">
        ${sub('leg', 'Legibilidad', WEIGHTS.leg)}
        ${sub('match', og('Encaje con la oferta', 'Encaje con el puesto'), WEIGHTS.match)}
        ${sub('qual', 'Contenido', WEIGHTS.qual)}
      </div>
    </div>
    ${notices.map((n) => `<p class="notice">${esc(n)}</p>`).join('')}
    ${cmp ? changesBlock(cmp, index) : ''}
    ${nextStepsBlock(version, ignored, answers)}
  </section>`;
}

function guideFor(versionId) {
  if (!guides.has(versionId)) guides.set(versionId, { copied: false, ai: null, downloaded: '' });
  return guides.get(versionId);
}

const DETAIL_HINT = { lang: 'Ej.: B2, título de la Escuela de Idiomas', exp: 'Ej.: 3 años en dos empresas', edu: 'Ej.: Grado en Química, 2018' };

/** Las tres respuestas posibles a «¿lo tienes?». En idiomas, años y titulación solo cabe sí o no. */
function askItem(k, answer, detail) {
  const fact = k.type === 'lang' || k.type === 'exp' || k.type === 'edu';
  const options = fact
    ? [['yes', 'Sí', ', lo cumplo'], ['no', 'No', '']]
    : [['yes', 'Sí', ', lo he usado'], ['some', 'Algo', ': nivel básico'], ['no', 'No', ' lo tengo']];
  const context = k.note && fact ? noteText(k.note).split('. ')[0] + '.'
    : generic ? (k.mode === 'must' ? 'Lo piden casi todas las ofertas de este puesto.' : k.mode === 'nice' ? 'Lo valoran muchas ofertas de este puesto.' : '')
      : k.where ? `La oferta dice: «${k.where}»` : '';
  return `
    <li class="ask${answer ? ' is-answered' : ''}">
      <div class="ask-what">
        <p><span class="kw-label">${esc(k.label)}</span>${k.mode === 'must' ? '<span class="kw-tag must">requisito</span>' : k.mode === 'nice' ? '<span class="kw-tag">valorable</span>' : ''}</p>
        ${context ? `<p class="ask-where">${esc(context)}</p>` : ''}
      </div>
      <div class="ask-options" role="group" aria-label="¿Tienes de verdad ${esc(k.label)}?">
        ${options.map(([value, label, rest]) => `<button class="ans ans-${value}" type="button" aria-pressed="${answer === value}" data-action="answer" data-id="${esc(k.id)}" data-value="${value}">${label}<span class="ans-rest">${rest}</span></button>`).join('')}
      </div>
      ${answer === 'yes' || answer === 'some' ? `<label class="ask-detail"><span>${fact ? 'Concrétalo si quieres (opcional)' : '¿Dónde o para qué? (opcional)'}</span>
        <input type="text" maxlength="160" autocomplete="off" data-detail="${esc(k.id)}" value="${esc(detail || '')}" placeholder="${fact ? DETAIL_HINT[k.type] : answer === 'some' ? 'Ej.: curso de 40 horas en 2023' : 'Ej.: en mi puesto de 2021 a 2023, para los informes mensuales'}"></label>` : ''}
    </li>`;
}

/**
 * Datos nuevos del texto respecto al CV original. El índice del original se calcula una vez.
 * Devuelve null si no hay original con el que comparar (su texto no se guarda entre visitas).
 */
function noveltiesOf(draft, lines, dict) {
  if (!draft.original.trim() || !dict) return null;
  if (!draft.index) draft.index = indexCv(draft.original.split('\n'), dict);
  return findNovelties(draft.index, indexCv(lines, dict));
}

/**
 * Lista de lo que es nuevo, para que la persona confirme que es verdad.
 * Lo que marcó como «lo tengo» no se cuestiona; lo que marcó como «no lo tengo» ya tiene su propia alerta.
 */
function noveltyBlock(novelty, answers, limit = 12) {
  if (!novelty) return { count: 0, html: '<p class="hint">No puedo comparar este texto con tu CV original porque no se guarda. Si vuelves a subir tu archivo, aquí verás qué datos son nuevos.</p>' };
  const skills = novelty.skills.filter((sk) => !answers[sk.id]);
  const quote = (line) => `<span class="nov-line">«${esc(line.replace(/^\s*[•\-–*]\s+/, ''))}»</span>`;
  const items = [
    ...novelty.headers.map((h) => `<strong>Puesto o empresa distintos:</strong> ${quote(h.text)}`),
    ...novelty.languages.map((l) => `<strong>Idioma:</strong> ${esc(l)}`),
    ...novelty.dates.map((d) => `<strong>Fechas distintas: ${esc(d.text)}</strong> ${quote(d.line)}`),
    ...(novelty.experience ? [`<strong>Experiencia:</strong> ${esc(novelty.experience)}`] : []),
    ...novelty.education.map((e) => `<strong>Titulación nueva: ${esc(e.label)}</strong> ${quote(e.line)}`),
    ...(skills.length ? [`<strong>Habilidades que no estaban:</strong> ${esc(skills.map((sk) => sk.label).join(', '))}`] : []),
    ...novelty.numbers.map((n) => `<strong>Cifra nueva: ${esc(n.text)}</strong> ${quote(n.line)}`),
  ];
  if (!items.length) return { count: 0, html: '<p class="nov-ok">No hay datos nuevos respecto a tu CV original: solo ha cambiado la redacción.</p>' };
  return {
    count: items.length,
    html: `
      <div class="novelty">
        <h4>Nuevo respecto a tu CV original</h4>
        <p class="hint">Todo lo que diga tu CV te lo pueden preguntar en una entrevista. Repasa cada punto y deja solo lo que sea verdad.</p>
        <ul>${items.slice(0, limit).map((i) => `<li>${i}</li>`).join('')}</ul>
        ${items.length > limit ? `<p class="hint">Y ${items.length - limit} más.</p>` : ''}
      </div>`,
  };
}

/** Casilla para volver al modo en que la IA pregunta antes de escribir. */
function askFirstToggle() {
  return `<label class="toggle toggle-soft"><input type="checkbox" data-setting="ask-first" ${askFirst ? 'checked' : ''}>
    <span>Prefiero que la IA me haga preguntas antes de escribir</span></label>`;
}

/** La descarga del CV adaptado, justo debajo de su nota. Se repinta sola cuando cambia el texto del editor. */
function wordStep(version, g, answers, invented = []) {
  if (!g.ai) return '';
  const text = draftFor(version).text;
  const blanks = findBlanks(text);
  const news = noveltyBlock(g.ai.novelty, answers).count;
  const pending = blanks.length || invented.length;
  return `
        <h4>${pending ? 'Casi listo' : og('Tu CV para esta oferta está listo', 'Tu CV para este puesto está listo')}</h4>
        ${invented.length ? `<p class="blank-warn"><strong>Incluye algo que marcaste que no tienes:</strong> ${esc(invented.join(', '))}. Quítalo antes de enviarlo, o corrige tu respuesta en el paso 1.</p>` : ''}
        ${blanks.length ? `<p class="blank-warn"><strong>${blanks.length === 1 ? 'La IA ha dejado 1 texto entre corchetes sin completar' : `La IA ha dejado ${blanks.length} textos entre corchetes sin completar`}</strong> (${esc(blanks.slice(0, 3).map((b) => b.text).join(' · '))}${blanks.length > 3 ? '…' : ''}). Escribe el dato real o borra esa parte: no envíes el CV así.</p>` : ''}
        ${pending ? `<div class="guide-actions"><button class="btn solid" type="button" data-action="guide-edit">Corregirlo ahora</button>
          <button class="btn" type="button" data-action="guide-docx">Descargar igualmente</button></div>`
    : `<p>En Word, con una sola columna y sin tablas, que es lo que mejor leen los sistemas de selección. Es el archivo que puedes enviar a ${og('la oferta', 'las ofertas de este puesto')}.</p>
        <div class="guide-actions"><button class="btn solid big" type="button" data-action="guide-docx" ${text.trim() ? '' : 'disabled'}>Descargar mi CV en Word</button></div>`}
        ${news && !g.downloaded ? `<p class="hint"><strong>Antes de enviarlo,</strong> repasa ${news === 1 ? 'el dato nuevo' : `los ${news} datos nuevos`} de arriba: todo lo que diga tu CV te lo pueden preguntar.</p>` : ''}
        ${g.downloaded ? `<p class="hint">Descargado como «${esc(g.downloaded)}». Lo tienes en tu carpeta de Descargas: ábrelo con Word o Google Docs si quieres darle tu toque.</p>` : ''}
        ${pending ? '' : '<p class="hint">¿Quieres cambiar algo antes? <button class="btn link" type="button" data-action="guide-edit">Ver el texto y retocarlo</button></p>'}`;
}

/** El camino completo, en orden y con un botón por paso, para quien no quiera explorar las pestañas. */
function guidePanel(offer, version, built) {
  const g = guideFor(version.id);
  const answers = offer.answers || {};
  const plan = honestPlan(version, offer.ignored, answers);
  const asked = [...plan.have, ...plan.partial, ...plan.lack, ...plan.pending].sort((x, y) => y.weight - x.weight);
  const details = offer.details || {};
  const chips = (labels, cls) => `<ul class="kws">${labels.map((l) => `<li class="kw ${cls}"><span class="kw-label">${esc(l)}</span></li>`).join('')}</ul>`;
  const names = (list) => list.map((k) => k.label).join(', ');

  const own = plan.have.length + plan.partial.length;
  const verdict = !asked.length
    ? `<p class="ask-summary">Tu CV ya menciona todo lo concreto que ${og('pide la oferta', 'suele pedirse para este puesto')}. No hay nada que responder.</p>`
    : plan.pending.length
      ? `<p class="ask-summary">Te ${plan.pending.length === 1 ? 'queda 1 respuesta' : `quedan ${plan.pending.length} respuestas`}. Responde con sinceridad: nadie más lo ve y es lo que evita que acabes con un CV que no puedas defender.</p>`
      : `<div class="ask-summary">
          ${own ? `<p><strong>Tienes ${own === 1 ? '1 cosa' : `${own} cosas`} que tu CV no dice.</strong> Al reflejarlas pasaría de ${plan.current} a ${plan.reflect}, y con el formato y la redacción bien cuidados puede llegar a ${plan.ceiling}.</p>` : `<p><strong>Tu CV ya dice todo lo que tienes de ${og('esta oferta', 'lo que suele pedirse')}.</strong> Lo que queda por mejorar es la redacción y el formato: puede llegar a ${plan.ceiling}.</p>`}
          ${plan.lack.length ? `<p>${og('La oferta pide', 'Suele pedirse')} y no tienes: <strong>${esc(names(plan.lack))}</strong>. No se va a añadir a tu CV. Si es importante para el puesto, valóralo antes de inscribirte.</p>` : ''}
        </div>`;

  // Lo que devolvió la IA, cruzado con lo que la persona dijo tener.
  let result = '';
  if (g.ai) {
    const skip = new Set(offer.ignored);
    const live = g.ai.keywords.filter((k) => !skip.has(k.id) && !k.neutral);
    const invented = live.filter((k) => k.found && answers[k.id] === 'no');
    // Solo se reclama lo que la persona dijo tener; lo que dejó sin responder no se le pidió a la IA.
    const still = live.filter((k) => !k.found && (answers[k.id] === 'yes' || answers[k.id] === 'some')).slice(0, 8);
    const unanswered = live.filter((k) => !k.found && !answers[k.id] && !isFactGap(k)).length;
    // La nota sin lo que la persona dijo no tener: la que cuenta de verdad.
    const lies = new Set(invented.map((k) => k.id));
    const honest = invented.length
      ? computeScores({ ...g.ai.report, match: { ...g.ai.report.match, keywords: g.ai.report.match.keywords.map((k) => (lies.has(k.id) ? { ...k, found: false, inContext: false } : k)) } }, offer.ignored).total
      : g.ai.total;
    const gained = g.ai.gained.filter((label) => !invented.some((k) => k.label === label));
    result = `
      <div class="guide-result">
        <p class="guide-score"><span class="score-num ink-${tone(g.ai.total)}">${g.ai.total}</span>
          <span>${g.ai.total > g.ai.base ? `Con este CV subirías de ${g.ai.base} a ${g.ai.total}.` : g.ai.total === g.ai.base ? `Con este CV te quedarías en ${g.ai.total}, igual que ahora.` : `Con este CV bajarías de ${g.ai.base} a ${g.ai.total}.`}</span></p>
        ${invented.length ? `<p class="lie-alert"><strong>Ojo: aparece algo que marcaste que no tienes.</strong> ${esc(names(invented))}. Quítalo del CV, o corrige tu respuesta en el paso 1 si en realidad sí lo tienes. Sin eso, la nota sería un ${honest}.</p>` : ''}
        ${gained.length ? `<h4>Ahora aparecen</h4>${chips(gained, 'has')}` : ''}
        ${still.length ? `<h4>Tienes y siguen sin aparecer</h4>${chips(still.map((k) => k.label), 'miss')}<p class="hint">Díselo a tu IA para que los añada.</p>` : ''}
        ${unanswered ? `<p class="hint">${og('La oferta pide', unanswered === 1 ? 'Suele pedirse' : 'Suelen pedirse')} ${unanswered === 1 ? '1 cosa más' : `${unanswered} cosas más`} que no has respondido en el paso 1, así que no ${unanswered === 1 ? 'se ha añadido' : 'se han añadido'}. Si tienes alguna, márcala y vuelve a pedirle el CV a la IA.</p>` : ''}
        ${noveltyBlock(g.ai.novelty, answers).html}
        ${g.ai.usedMarkers ? '' : '<p class="hint">He usado todo el texto que has pegado. Si incluía explicaciones de la IA además del CV, puede que la nota salga algo más alta de la cuenta.</p>'}
        <div class="guide-download" id="guide-word">${wordStep(version, g, answers, invented.map((k) => k.label))}</div>
      </div>`;
  }

  return `
  <section class="panel guide" aria-labelledby="guide-title">
    <h2 id="guide-title">Mejóralo en cuatro pasos</h2>
    <p class="panel-intro">No hace falta saber de informática. Sigue el orden y en unos minutos tendrás un CV ${og('adaptado a esta oferta', 'preparado para las ofertas de este puesto')}, listo para descargar y enviar, sin añadir nada que no sea verdad.</p>
    <ol class="guide-steps">
      <li class="guide-step${asked.length && plan.pending.length ? '' : ' is-done'}" id="guide-ask">
        <h3>Marca lo que tienes de verdad</h3>
        ${asked.length ? `<p>${og('Esto pide la oferta y tu CV no lo menciona', 'Esto es lo que suelen pedir las ofertas de este puesto y tu CV no menciona')}. Dinos si lo tienes: solo se añadirá lo que marques, y con el nivel que digas. «Algo» significa nivel básico o solo formación.</p>
        <ul class="asks">${asked.map((k) => askItem(k, answers[k.id], details[k.id])).join('')}</ul>
        ${own ? '<p class="hint">Cuanto más concretes dónde lo has usado, mejor lo colocará la IA en tu CV. Lo que escribas se guarda solo en este navegador.</p>' : ''}` : ''}
        ${verdict}
      </li>
      <li class="guide-step${g.copied ? ' is-done' : ''}">
        <h3>Pide ayuda a una IA</h3>
        <p>Hemos escrito por ti el mensaje que hay que enviarle${built.hasText ? `: lleva tu CV, ${og('la oferta', 'lo que suele pedirse')} y lo que has marcado en el paso anterior` : ''}. Cópialo, abre una IA de chat, pégalo y envíalo. ${askFirst ? 'Te hará unas preguntas: respóndelas con la verdad.' : '<strong>Te devolverá el CV terminado, sin hacerte preguntas y sin nada que rellenar.</strong>'}</p>
        ${built.hasText ? '' : '<p class="hint">El texto de tu CV no se guarda, así que en esta versión el mensaje lleva un hueco al final para que lo pegues tú.</p>'}
        ${plan.pending.length ? `<p class="hint">Te ${plan.pending.length === 1 ? 'queda 1 cosa' : `quedan ${plan.pending.length} cosas`} sin responder en el paso 1: ${askFirst ? `la IA te preguntará por ${plan.pending.length === 1 ? 'ella' : 'ellas'} antes de añadir nada` : `la IA no ${plan.pending.length === 1 ? 'la' : 'las'} añadirá. Si tienes alguna, márcala antes de copiar`}.</p>` : ''}
        <div class="guide-actions">
          <button class="btn solid" type="button" data-action="guide-copy">${g.copied ? 'Copiado ✓' : 'Copiar el mensaje'}</button>
          <span class="guide-open">y ábrela: <a href="https://chatgpt.com/" target="_blank" rel="noopener">ChatGPT</a><a href="https://claude.ai/new" target="_blank" rel="noopener">Claude</a><a href="https://gemini.google.com/app" target="_blank" rel="noopener">Gemini</a></span>
        </div>
        <p class="hint" id="guide-copied" ${g.copied ? '' : 'hidden'}>Mensaje copiado. En la IA, toca el recuadro de escribir, elige «Pegar» y envía.</p>
        ${askFirstToggle()}
        <p class="hint">¿Nunca has usado una? Las tres tienen versión gratuita y funcionan igual: un recuadro donde se escribe y un botón de enviar.</p>
      </li>
      <li class="guide-step${g.downloaded ? ' is-done' : ''}" id="guide-paste">
        <h3>Pega aquí su respuesta y descarga tu CV</h3>
        <p>Cuando la IA termine, copia su respuesta y pégala aquí tal cual. No hace falta limpiarla: verás la nota que tendría y podrás descargarlo en Word.</p>
        <label class="sr-only" for="ai-text">CV que te ha devuelto tu IA</label>
        <textarea id="ai-text" rows="5" placeholder="Pega aquí la respuesta de tu IA">${esc(aiPaste)}</textarea>
        <p class="error" id="ai-msg" role="alert" hidden></p>
        <div class="guide-actions"><button class="btn solid" type="button" data-action="ai-check">${g.ai ? 'Volver a comprobar' : 'Ver la nota y descargar'}</button></div>
        ${result}
      </li>
      <li class="guide-step">
        <h3>Guárdalo en tu historial <span class="step-opt">opcional</span></h3>
        <p>Sube el Word que has descargado con ${og('esta misma oferta', 'este mismo puesto')} y quedará registrado cuánto has mejorado respecto a hoy.</p>
        <div class="guide-actions"><button class="btn" type="button" data-action="guide-upload">Subir el CV nuevo</button></div>
      </li>
    </ol>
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

const ANSWER_TAG = { yes: '<span class="kw-tag yes">lo tienes: falta decirlo</span>', some: '<span class="kw-tag">nivel básico: falta decirlo</span>', no: '<span class="kw-tag">no lo tienes</span>' };

function keywordChip(k, extra = '') {
  const answer = !k.found && !k.neutral ? currentAnswers[k.id] : null;
  const cls = k.neutral ? 'maybe' : k.found ? 'has' : answer === 'no' ? 'lack' : 'miss';
  if (answer) extra += ANSWER_TAG[answer];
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
    return `<p class="meta">${og('No he encontrado requisitos ni palabras clave en la oferta. Comprueba que has pegado el texto completo.', 'No he reconocido nada concreto en la lista del puesto. Escribe lo que suele pedirse, una cosa por línea.')}</p>`;
  }

  const requirementItem = (text, mode, items, isRequirement, hadKeywords = false) => {
    const status = requirementStatus(items);
    const notes = items.filter((k) => k.note).map((k) => `<p class="req-note">${esc(noteText(k.note))}</p>`).join('');
    return `
      <li class="req req-${status}">
        <p class="req-head"><span class="req-flag">${REQ_LABEL[status]}</span>${mode === 'nice' ? '<span class="kw-tag">valorable</span>' : ''}</p>
        <p class="req-text">${esc(text)}</p>
        ${items.length ? `<ul class="kws">${items.map((k) => keywordChip(k, k.found ? listOnly(k) : '')).join('')}</ul>` : ''}
        ${notes}
        ${status === 'manual' && isRequirement ? `<p class="req-note">${hadKeywords && !items.length ? 'Has descartado lo que se reconoció en este requisito, así que ya no cuenta.' : 'No he reconocido aquí ninguna habilidad concreta. Compáralo tú con tu CV; el primer prompt le pide a tu IA que lo revise.'}</p>` : ''}
      </li>`;
  };
  const reqItems = requirements.map((r) => requirementItem(r.text, r.mode, r.kw.map((id) => byId.get(id)).filter(Boolean), true, r.kw.length > 0));

  // El resto sale de la descripción del puesto: se agrupa por la frase de la oferta que lo menciona.
  const others = [...missing, ...found].filter((k) => !inRequirement.has(k.id));
  const bySentence = new Map();
  const loose = [];
  for (const k of others) {
    if (!k.where) loose.push(k);
    else bySentence.set(k.where, [...(bySentence.get(k.where) || []), k]);
  }
  const sentenceItems = [...bySentence].map(([text, items]) => requirementItem(text, 'normal', items, false));
  const counts = { ok: 0, part: 0, gap: 0, manual: 0 };
  requirements.forEach((r) => { counts[requirementStatus(r.kw.map((id) => byId.get(id)).filter(Boolean))]++; });

  return `
    <p class="panel-intro">${requirements.length
      ? `${og('La oferta tiene', 'La lista del puesto tiene')} <strong>${requirements.length} ${requirements.length === 1 ? 'requisito' : 'requisitos'}</strong>: cubres ${counts.ok} del todo, ${counts.part} en parte y ${counts.gap} no${counts.manual ? `; ${counts.manual} ${counts.manual === 1 ? 'lo tienes' : 'los tienes'} que comprobar tú` : ''}. `
      : ''}En total, tu CV contiene ${scores.found} de las ${scores.keywords} cosas concretas que pide (cobertura ponderada del ${scores.coverage} %).</p>
    ${requirements.length ? `<div class="kw-group"><h3>${og('Requisitos de la oferta', 'Lo que suele pedirse')}</h3>
      <p class="hint">Si algo marcado no es un requisito real, pulsa × y dejará de contar.</p>
      <ul class="reqs">${reqItems.join('')}</ul></div>` : ''}
    ${sentenceItems.length ? `<div class="kw-group"><h3>${requirements.length ? 'En la descripción del puesto' : og('Lo que pide la oferta', 'Lo que suele pedirse')}</h3>
      <p class="hint">${og('Frases de la oferta que mencionan algo concreto, fuera de la lista de requisitos.', 'Frases de la lista que mencionan algo concreto.')}</p>
      <ul class="reqs">${sentenceItems.join('')}</ul></div>` : ''}
    ${loose.length ? `<div class="kw-group"><h3>${sentenceItems.length || requirements.length ? 'Otras palabras clave' : og('Palabras clave de la oferta', 'Palabras clave del puesto')}</h3>
      <ul class="kws">${loose.map((k) => keywordChip(k, k.found ? listOnly(k) : modeTag(k))).join('')}</ul></div>` : ''}
    ${skipped.length ? `<div class="kw-group"><h3>Descartadas</h3>
      <ul class="kws">${skipped.map((k) => `<li class="kw off"><span class="kw-label">${esc(k.label)}</span>
        <button class="kw-x" type="button" data-action="restore" data-id="${esc(k.id)}" aria-label="Volver a contar: ${esc(k.label)}" title="Volver a contar">↺</button></li>`).join('')}</ul></div>` : ''}
    <p class="feedback">¿Ves algo mal leído en ${og('esta oferta', 'esta lista')}? <a href="${esc(feedbackUrl(offer, version))}" target="_blank" rel="noopener">Avisa del error</a>. Se abre GitHub con el aviso ya escrito para que lo revises antes de enviarlo (hace falta una cuenta). El aviso es público y no incluye tu CV.</p>`;
}

/** Enlace a un aviso de GitHub ya rellenado con lo que se ha leído de la oferta (nunca del CV). */
function feedbackUrl(offer, version) {
  const cut = (text, n) => (text.length > n ? text.slice(0, n - 1) + '…' : text);
  const byId = new Map(version.match.keywords.map((k) => [k.id, k]));
  const dismissed = offer.ignored.map((id) => byId.get(id)).filter(Boolean);
  const requirements = version.match.requirements || [];
  const lines = [
    '**Qué está mal** (cuéntalo con tus palabras):', '', '', '---',
    `Lo que sigue lo ha rellenado la página. Revísalo antes de enviar: sale de ${offer.generic ? 'la lista del puesto' : 'la oferta'}, no de tu CV.`, '',
    `Puesto: ${offer.title}`, `Versión del motor: ${version.engine}`, '',
  ];
  if (dismissed.length) lines.push('Palabras que he descartado con ×:', ...dismissed.map((k) => `- ${k.label}${k.where ? ` — «${cut(k.where, 140)}»` : ''}`), '');
  if (requirements.length) {
    lines.push('Cómo se han leído los requisitos:');
    for (const r of requirements.slice(0, 12)) {
      const labels = r.kw.map((id) => byId.get(id)).filter(Boolean).map((k) => k.label);
      lines.push(`- «${cut(r.text, 140)}» → ${labels.length ? labels.join(', ') : 'nada reconocido'}`);
    }
  }
  const params = new URLSearchParams({ title: `${offer.generic ? 'Lista del puesto' : 'Lectura de la oferta'}: ${cut(offer.title, 80)}`, body: cut(lines.join('\n'), 5000) });
  return `https://github.com/palaciomemoriacodigo/ats-cv-checker/issues/new?${params}`;
}

// --- Tu CV por dentro ---------------------------------------------------------------------

const SECTION_NAME = {
  experience: 'Experiencia', education: 'Formación', skills: 'Habilidades', summary: 'Perfil', languages: 'Idiomas',
  certifications: 'Cursos y certificaciones', projects: 'Proyectos', other: 'Otros datos',
};

function draftFor(version) {
  if (!drafts.has(version.id)) {
    const original = session.versionId === version.id && session.cvText ? session.cvText : '';
    drafts.set(version.id, { text: original, original });
  }
  return drafts.get(version.id);
}

function cvPanel(version) {
  const draft = draftFor(version);
  const meta = version.meta || {};
  const notice = cvNotice;
  cvNotice = '';
  return `
    <p class="panel-intro">Este es el texto que un sistema de selección saca de tu archivo, en el orden en que lo lee. <strong>Puedes escribir encima</strong> para probar cambios: la nota se recalcula al momento, sin volver a subir nada.</p>
    ${notice ? `<p class="notice notice-ok">${esc(notice)}</p>` : ''}
    ${meta.columns ? '<p class="notice">Tu PDF tiene columnas. Aquí ves el orden en que se lee: primero toda la columna izquierda y luego la derecha. Muchos sistemas lo mezclan línea a línea.</p>' : ''}
    <div class="cv-strip" id="cv-strip"></div>
    <div class="cv-layout" aria-live="off">
      <div class="cv-main">
        <p class="cv-structure" id="cv-structure"></p>
        <p class="cv-legend"><span class="lg lg-k">${og('palabra clave de la oferta', 'palabra clave del puesto')}</span><span class="lg lg-c">adjetivo genérico</span><span class="lg lg-b">texto sin completar</span><span class="lg lg-w">frase mejorable</span><span class="lg lg-h">sección reconocida</span></p>
        <div class="cv-editor">
          <div class="cv-backdrop" id="cv-backdrop" aria-hidden="true"></div>
          <textarea class="cv-text" id="cv-text" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Texto de tu CV. Puedes editarlo para probar cambios."
            placeholder="El texto de tu CV no se guarda. Pégalo aquí para verlo por dentro y probar cambios, o vuelve a subir el archivo.">${esc(draft.text)}</textarea>
        </div>
      </div>
      <aside class="cv-side">
        <div class="cv-live" id="cv-live"></div>
        <div class="cv-doc">
          <h4>Llévatelo en un documento</h4>
          <p class="hint">Descarga este texto en un Word de una sola columna, sin tablas ni imágenes, listo para un ATS. <span id="cv-clean"></span></p>
          <button class="btn" type="button" id="cv-docx" data-action="cv-docx">Descargar en Word (.docx)</button>
          <p class="data-message" id="cv-doc-msg" role="status" hidden></p>
        </div>
      </aside>
    </div>`;
}

function cvLineHtml(line) {
  let html = '';
  let pos = 0;
  for (const s of line.spans) {
    html += esc(line.text.slice(pos, s.start)) + `<mark class="${s.kind === 'kw' ? 'k' : s.kind === 'blank' ? 'b' : 'c'}">${esc(line.text.slice(s.start, s.end))}</mark>`;
    pos = s.end;
  }
  html += esc(line.text.slice(pos));
  const odd = line.heading === 'unknown';
  const tag = line.heading ? `<span class="ln-tag${odd ? ' odd' : ''}">${odd ? 'Título no estándar' : `Sección: ${SECTION_NAME[line.heading]}`}</span>` : '';
  return `<div class="ln${line.heading ? (odd ? ' is-odd' : ' is-heading') : ''}${line.weak ? ' is-weak' : ''}">${tag}${html || '​'}</div>`;
}

/** Recalcula la nota y las marcas del texto que hay en el editor, sin repintar el resto. */
function refreshCv() {
  const area = $('cv-text');
  const offer = currentOffer();
  const version = offer && offer.versions.find((v) => v.id === view.versionId);
  if (!area || !version || !dictLoaded) return;
  const draft = draftFor(version);
  draft.text = area.value;
  area.style.height = 'auto';
  area.style.height = `${area.scrollHeight}px`;
  const backdrop = $('cv-backdrop');
  const live = $('cv-live');
  const strip = $('cv-strip');
  const structure = $('cv-structure');

  $('cv-docx').disabled = !draft.text.trim();
  if (!draft.text.trim()) {
    $('cv-clean').textContent = '';
    backdrop.innerHTML = '';
    structure.innerHTML = '';
    strip.innerHTML = '';
    live.innerHTML = '<p class="live-label">Banco de pruebas</p><p class="hint">Cuando haya texto, aquí verás la nota que tendría y qué le falta.</p>';
    return;
  }

  const lines = draft.text.split('\n');
  const meta = { kind: version.kind || 'txt', pages: null, columns: false, images: 0, tables: 0, oddChars: 0, ...(version.meta || {}), fileName: version.fileName };
  const report = analyze({ lines, meta, jdText: offer.jdText, title: offer.title, dict: dictLoaded, generic: Boolean(offer.generic) });
  const scores = computeScores(report, offer.ignored);
  // Lo que valdría este mismo texto en un documento sin los problemas de formato del archivo.
  const clean = computeScores(analyze({ lines, meta: { kind: 'docx', pages: null, columns: false, images: 0, tables: 0, oddChars: 0 }, jdText: offer.jdText, title: offer.title, dict: dictLoaded, generic: Boolean(offer.generic) }), offer.ignored);
  $('cv-clean').textContent = clean.total > scores.total ? `Tu archivo pierde puntos por su formato: en este documento limpio el texto tendría un ${clean.total}.` : '';
  const notes = annotateCv({ lines, keywords: report.match.keywords, dict: dictLoaded, ignored: offer.ignored });
  backdrop.innerHTML = notes.lines.map(cvLineHtml).join('');

  const st = notes.structure;
  const has = (ok, label) => `<span class="st ${ok ? 'ok' : 'no'}">${label}</span>`;
  structure.innerHTML = 'Reconoce: ' + [
    has(st.email, 'email'), has(st.phone, 'teléfono'), has(st.sections.includes('experience'), 'experiencia'),
    has(st.sections.includes('education'), 'formación'), has(st.sections.includes('skills'), 'habilidades'),
    has(st.dateRanges > 0, st.dateRanges === 1 ? '1 periodo con fechas' : `${st.dateRanges} periodos con fechas`),
  ].join('');

  // La comparación solo tiene sentido si el texto ha cambiado y el motor es el mismo.
  const edited = draft.text !== draft.original;
  const comparable = version.engine === ENGINE_VERSION;
  const base = computeScores(version, offer.ignored);
  const cmp = edited && comparable ? compareReports(version, report, offer.ignored) : null;
  const delta = (key) => (cmp ? deltaChip(cmp.delta[key]) : '');
  const ignored = new Set(offer.ignored);
  const answers = offer.answers || {};
  const missing = report.match.keywords.filter((k) => !ignored.has(k.id) && !k.neutral && !k.found && !isFactGap(k) && answers[k.id] !== 'no').sort((a, b) => b.weight - a.weight);
  const invented = report.match.keywords.filter((k) => !ignored.has(k.id) && k.found && answers[k.id] === 'no');
  const chips = (labels, cls) => `<ul class="kws">${labels.map((l) => `<li class="kw ${cls}"><span class="kw-label">${esc(l)}</span></li>`).join('')}</ul>`;

  strip.innerHTML = `<span>Nota con este texto</span><strong>${scores.total}</strong>${delta('total')}`;
  live.innerHTML = `
    <p class="live-label">Nota con este texto</p>
    <p class="live-score"><span class="score-num ink-${tone(scores.total)}">${scores.total}</span>${delta('total')}</p>
    <p class="live-vs">${!edited ? 'Es el texto de tu archivo, sin cambios.' : comparable ? `Tu archivo tiene un ${base.total}.` : 'Esta versión se analizó con un motor anterior, así que no se compara.'}</p>
    <dl class="live-subs">
      <div><dt>Legibilidad</dt><dd>${scores.leg}${delta('leg')}</dd></div>
      <div><dt>Encaje</dt><dd>${scores.match}${delta('match')}</dd></div>
      <div><dt>Contenido</dt><dd>${scores.qual}${delta('qual')}</dd></div>
    </dl>
    ${cmp && cmp.gained.length ? `<h4>Ahora aparecen</h4>${chips(cmp.gained, 'has')}` : ''}
    ${cmp && cmp.lost.length ? `<h4>Han dejado de aparecer</h4>${chips(cmp.lost, 'miss')}` : ''}
    ${notes.blanks.length ? `<div class="blanks"><h4>${notes.blanks.length === 1 ? '1 texto sin completar' : `${notes.blanks.length} textos sin completar`}</h4>
      <p class="hint">Escribe el dato real en su lugar o bórralo.</p>
      <ul class="live-weak">${notes.blanks.slice(0, 8).map((b) => `
        <li><button type="button" data-action="cv-jump" data-from="${b.line}" data-to="${b.line}" data-start="${b.start}" data-end="${b.end}"><span class="weak-text">${esc(b.text)}</span></button></li>`).join('')}</ul></div>` : ''}
    ${edited ? noveltyBlock(noveltiesOf(draft, lines, dictLoaded), answers, 5).html : ''}
    ${invented.length ? `<p class="lie-alert"><strong>Aparece algo que marcaste que no tienes:</strong> ${esc(invented.map((k) => k.label).join(', '))}. Quítalo, o corrige tu respuesta en la guía si sí lo tienes.</p>` : ''}
    ${missing.length ? `<h4>Faltan por reflejar</h4>${chips(missing.slice(0, 12).map((k) => k.label), 'miss')}<p class="hint">Añade solo lo que tengas de verdad.</p>` : '<h4>No falta nada de lo que tienes</h4>'}
    ${notes.weak.length ? `<div class="live-weak-wrap"><h4>Frases mejorables</h4>
      <ul class="live-weak">${notes.weak.slice(0, 6).map((w) => `
        <li><button type="button" data-action="cv-jump" data-from="${w.lines[0]}" data-to="${w.lines[w.lines.length - 1]}">
          <span class="weak-text">${esc(w.text.length > 60 ? w.text.slice(0, 58) + '…' : w.text)}</span>
          <span class="weak-why">${esc(w.reasons.join(', '))}</span></button></li>`).join('')}</ul>
      ${notes.weak.length > 6 ? `<p class="hint">Y ${notes.weak.length - 6} más, marcadas en naranja en el texto.</p>` : ''}</div>` : ''}
    <div class="live-actions">
      <button class="btn small" type="button" data-action="cv-copy">Copiar texto</button>
      <button class="btn small" type="button" data-action="cv-reset" ${edited && draft.original ? '' : 'disabled'}>Deshacer cambios</button>
      <button class="btn small" type="button" data-action="cv-clear">Vaciar para pegar otro</button>
    </div>
    <p class="hint">Esto es un banco de pruebas: tu archivo no cambia y lo que escribas aquí no se guarda. Cuando te convenza, lleva los cambios a tu documento y súbelo como nueva versión.</p>`;
  const word = $('guide-word');
  if (word) word.innerHTML = wordStep(version, guideFor(version.id), answers, invented.map((k) => k.label));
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
    answers: offer.answers || {},
    details: offer.details || {},
    direct: !askFirst,
    generic: Boolean(offer.generic),
  });
  return { ...built, hasText };
}

function promptHtml(p, i) {
  return `
      <details class="prompt"${i === 0 ? ' open' : ''}>
        <summary><span class="prompt-title">${esc(p.title)}</span><span class="prompt-why">${esc(p.why)}</span>
          <button class="btn small" type="button" data-action="copy" data-index="${i}">Copiar</button></summary>
        <pre>${esc(p.text)}</pre>
      </details>`;
}

function promptsPanel({ prompts, manual, hasText }) {
  currentPrompts = prompts;
  return `
    <p class="panel-intro">Mensajes ya escritos (lo que se suele llamar «prompts») para pegar en ChatGPT, Claude, Gemini o la IA que uses. Parten de lo que se ha detectado en tu CV y ${askFirst ? 'le piden que te pregunte antes de inventar nada' : 'le piden que responda sin hacerte preguntas y que, si le falta un dato, escriba sin él en lugar de inventarlo o dejar un hueco'}. El primero es el mismo de la guía de arriba.</p>
    ${askFirstToggle()}
    <label class="toggle"><input type="checkbox" id="include-text" ${includeText ? 'checked' : ''}>
      <span>Incluir ${og('el texto de la oferta', 'la lista del puesto')} y mi CV dentro del prompt</span></label>
    ${includeText && !hasText ? '<p class="hint">El texto de tu CV no se guarda, así que en esta versión los prompts llevan un hueco para que lo pegues tú.</p>' : ''}
    ${prompts.map((p, i) => (p.group === 'after' ? '' : promptHtml(p, i))).join('')}
    <p class="hint">Cuando tu IA te devuelva el CV, pégalo en el paso 3 de la guía de arriba para ver su nota.</p>
    <div class="after-cv">
      <h3>Cuando ya tengas el CV</h3>
      <p class="hint">Dos prompts más para el resto de la candidatura.</p>
      ${prompts.map((p, i) => (p.group === 'after' ? promptHtml(p, i) : '')).join('')}
    </div>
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
    <p class="panel-intro">Versiones de tu CV analizadas ${og('contra la oferta', 'para el puesto')} «${esc(offer.title)}».</p>
    ${offer.versions.length > 1 ? chart(scores.map((s) => s.total)) : `<p class="hint">Cuando mejores tu CV, vuelve a subirlo con ${og('esta misma oferta seleccionada', 'este mismo puesto seleccionado')} y verás aquí la evolución.</p>`}
    <div class="table-scroll"><table>
      <thead><tr><th>Versión</th><th>Archivo</th><th class="num">Total</th><th class="num opt">Legibilidad</th><th class="num opt">Encaje</th><th class="num opt">Contenido</th><th></th></tr></thead>
      <tbody>${rows.reverse().join('')}</tbody>
    </table></div>
    <p class="hint">Este historial vive solo en este navegador. Para conservarlo o verlo en otro dispositivo, <a href="#datos">guarda una copia</a>.</p>
    <p class="panel-foot"><button class="btn link danger" type="button" data-action="delete-offer">${og('Eliminar esta oferta y su historial', 'Eliminar este puesto y su historial')}</button></p>`;
}

function renderResults() {
  const offer = currentOffer();
  generic = Boolean(offer && offer.generic);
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
  if (!offer.answers) offer.answers = {};
  if (!offer.details) offer.details = {};
  currentAnswers = offer.answers;
  const built = getPrompts(offer, version);
  currentPrompts = built.prompts;
  const issues = [...version.leg.checks, ...(version.readable ? version.qual.checks : [])].filter((c) => c.status !== 'ok').length;
  const missing = splitKeywords(offer, version).missing.length;

  const tabs = [
    version.readable ? ['kw', 'Requisitos', missing ? `faltan ${missing}` : 'todo cubierto'] : null,
    ['cv', 'Tu CV por dentro', 'edita y prueba'],
    ['review', 'Revisión', issues ? `${issues} ${issues === 1 ? 'aviso' : 'avisos'}` : 'sin avisos'],
    ['prompts', 'Mensajes para tu IA', `${built.prompts.length} para copiar`],
    ['history', 'Historial', `${offer.versions.length} ${offer.versions.length === 1 ? 'versión' : 'versiones'}`],
  ].filter(Boolean);
  if (!tabs.some(([id]) => id === activeTab)) activeTab = tabs[0][0];
  const body = {
    kw: () => keywordsPanel(offer, version, scores),
    cv: () => cvPanel(version),
    review: () => reviewPanel(version, scores),
    prompts: () => promptsPanel(built),
    history: () => historyPanel(offer, version),
  }[activeTab]();

  els.results.innerHTML =
    scoreBlock(version, index, scores, cmp, offer.ignored, Boolean(offer.example), offer.answers) +
    (version.readable ? guidePanel(offer, version, built) : '') +
    '<h2 class="detail-title">El detalle, por si quieres verlo</h2>' +
    `<div class="tabs" role="tablist" aria-label="Detalle del análisis">${tabs.map(([id, name, count]) => `
      <button class="tab" type="button" role="tab" id="tab-${id}" aria-selected="${id === activeTab}" aria-controls="tabpanel" data-action="tab" data-tab="${id}">
        <span class="tab-name">${name}</span><span class="tab-count">${count}</span></button>`).join('')}</div>
    <section class="panel tabpanel" role="tabpanel" id="tabpanel" aria-labelledby="tab-${activeTab}">${body}</section>`;
  fresh = false;
  if (activeTab === 'cv') {
    if (dictLoaded) refreshCv();
    else loadDict().then(refreshCv, () => {});
  }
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

/** Los mensajes con lo último que se ha respondido y escrito, aunque la página no se haya repintado. */
function freshPrompts(offer) {
  const version = offer.versions.find((v) => v.id === view.versionId);
  if (version) currentPrompts = getPrompts(offer, version).prompts;
  return currentPrompts;
}

async function onResultsClick(event) {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const offer = currentOffer();
  if (!offer) return;
  const { action, id } = target.dataset;

  if (action === 'copy') {
    event.preventDefault();
    freshPrompts(offer);
    const ok = await copyText(currentPrompts[Number(target.dataset.index)].text);
    target.textContent = ok ? 'Copiado ✓' : 'No se pudo copiar';
    setTimeout(() => { target.textContent = 'Copiar'; }, 1800);
    return;
  }
  if (action === 'cv-jump') {
    const area = $('cv-text');
    const lines = area.value.split('\n');
    const from = Number(target.dataset.from);
    const to = Number(target.dataset.to);
    const lineStart = lines.slice(0, from).reduce((acc, l) => acc + l.length + 1, 0);
    const exact = target.dataset.start !== undefined;
    const start = exact ? lineStart + Number(target.dataset.start) : lineStart;
    const end = exact ? lineStart + Number(target.dataset.end) : lines.slice(0, to + 1).reduce((acc, l) => acc + l.length + 1, 0) - 1;
    area.focus({ preventScroll: true });
    area.setSelectionRange(start, end);
    const row = $('cv-backdrop').children[from];
    if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (action === 'cv-copy') {
    const ok = await copyText($('cv-text').value);
    target.textContent = ok ? 'Copiado ✓' : 'No se pudo copiar';
    setTimeout(() => { target.textContent = 'Copiar texto'; }, 1800);
    return;
  }
  if (action === 'cv-clear') {
    const area = $('cv-text');
    area.value = '';
    refreshCv();
    area.focus();
    return;
  }
  if (action === 'cv-docx') {
    const { bytes, fileName } = buildCvDocx($('cv-text').value.split('\n'), offer.title);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes], { type: DOCX_MIME }));
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    const msg = $('cv-doc-msg');
    msg.hidden = false;
    msg.textContent = `Descargado como «${fileName}». Ábrelo con Word o Google Docs para revisar cómo queda y, cuando esté a tu gusto, súbelo aquí como nueva versión para confirmar la nota.`;
    return;
  }
  if (action === 'leave-example') return leaveExample();
  if (action === 'answer') {
    const { value } = target.dataset;
    if (offer.answers[id] === value) delete offer.answers[id];
    else offer.answers[id] = value;
    persist();
    const top = target.closest('.ask').getBoundingClientRect().top;
    renderResults();
    // La lista cambia de alto al responder: se mantiene la pregunta bajo el dedo.
    const again = els.results.querySelector(`.ask [data-id="${CSS.escape(id)}"]`);
    if (again) window.scrollBy(0, again.closest('.ask').getBoundingClientRect().top - top);
    return;
  }
  if (action === 'goto-ask') {
    $('guide-ask').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (action === 'guide-copy') {
    freshPrompts(offer);
    const ok = await copyText(currentPrompts[0].text);
    guideFor(view.versionId).copied = ok;
    target.textContent = ok ? 'Copiado ✓' : 'No se pudo copiar';
    const hint = $('guide-copied');
    if (hint) hint.hidden = !ok;
    return;
  }
  if (action === 'ai-check') {
    const version = offer.versions.find((v) => v.id === view.versionId);
    const { text, usedMarkers } = cleanAiText(aiPaste);
    const msg = $('ai-msg');
    if (text.length < 80) {
      msg.hidden = false;
      msg.textContent = 'Pega el CV completo que te ha devuelto tu IA: aquí hay muy poco texto para analizar.';
      return;
    }
    const dict = await loadDict();
    // Se valora como irá en el Word del paso siguiente: una columna, sin tablas ni imágenes.
    const meta = { kind: 'docx', pages: null, columns: false, images: 0, tables: 0, oddChars: 0 };
    const report = analyze({ lines: text.split('\n'), meta, jdText: offer.jdText, title: offer.title, dict, generic: Boolean(offer.generic) });
    const cmp = version.engine === ENGINE_VERSION ? compareReports(version, report, offer.ignored) : null;
    const draft = draftFor(version);
    draft.text = text;
    guideFor(version.id).ai = {
      text,
      novelty: noveltiesOf(draft, text.split('\n'), dict),
      total: computeScores(report, offer.ignored).total,
      base: computeScores(version, offer.ignored).total,
      gained: cmp ? cmp.gained : [],
      report,
      keywords: report.match.keywords.map(({ id, label, type, found, neutral, weight, note }) => ({ id, label, type, found, neutral, weight, note })).sort((x, y) => y.weight - x.weight),
      usedMarkers,
    };
    renderResults();
    $('guide-paste').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (action === 'guide-edit') {
    const holes = findBlanks(draftFor(offer.versions.find((v) => v.id === view.versionId)).text).length;
    cvNotice = `Este es el CV que te ha devuelto tu IA. Puedes retocarlo aquí antes de descargarlo.${holes ? ' Lo que ha dejado entre corchetes sin completar está marcado en amarillo: toca cada uno en la lista de la derecha y escribe el dato real, o bórralo.' : ' Revisa que no haya inventado nada.'}`;
    activeTab = 'cv';
    renderResults();
    $('tab-cv').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (action === 'guide-docx') {
    const version = offer.versions.find((v) => v.id === view.versionId);
    const { bytes, fileName } = buildCvDocx(draftFor(version).text.split('\n'), offer.title);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes], { type: DOCX_MIME }));
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    guideFor(version.id).downloaded = fileName;
    renderResults();
    $('guide-word').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (action === 'guide-upload') {
    autoAnalyze = true;
    $('form-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
    els.file.click();
    return;
  }
  if (action === 'cv-reset') {
    const draft = drafts.get(view.versionId);
    if (draft) $('cv-text').value = draft.original;
    refreshCv();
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
    if (!confirm(`¿Eliminar ${offer.generic ? 'el puesto' : 'la oferta'} «${offer.title}» y todas sus versiones?`)) return;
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
  const offers = ownOffers().length;
  const versions = ownOffers().reduce((acc, o) => acc + o.versions.length, 0);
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
  const blob = new Blob([store.exportState({ ...state, offers: ownOffers() })], { type: 'application/json' });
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
        `. ${count === 1 ? 'La tienes' : 'Las tienes'} en «Guardado en este navegador», al principio de la página.` +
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
  drafts.clear();
  guides.clear();
  aiPaste = '';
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
els.file.addEventListener('change', () => {
  setFile(els.file.files[0]);
  if (autoAnalyze && selectedFile) els.form.requestSubmit();
  autoAnalyze = false;
});
els.jd.addEventListener('input', autoTitle);
els.title.addEventListener('input', () => { titleIsAuto = false; });
document.querySelectorAll('input[name="mode"]').forEach((input) => input.addEventListener('change', () => {
  // Si había algo guardado en pantalla, cambiar de modo es empezar un análisis nuevo.
  if (currentOffer()) {
    view = { offerId: null, versionId: null };
    els.offerSelect.value = '';
    clearOfferFields();
    syncOfferFields();
    renderResults();
  }
  showError('');
  setMode(input.value);
}));
els.role.addEventListener('input', () => {
  clearTimeout(roleTimer);
  roleTimer = setTimeout(fillProfile, 250);
});
els.role.addEventListener('change', fillProfile);
$('role-fields').addEventListener('click', (event) => {
  const chip = event.target.closest('[data-role]');
  if (!chip || currentOffer()) return;
  // Elegir un puesto de la lista sustituye lo que hubiera, también si se había editado a mano.
  els.role.value = chip.dataset.role;
  profileIsAuto = true;
  $('role-browse').open = false;
  showError('');
  fillProfile();
  els.role.scrollIntoView({ behavior: 'smooth', block: 'center' });
});
els.profile.addEventListener('input', () => { profileIsAuto = false; });
els.pasteJd.addEventListener('click', pasteOffer);
els.tryExample.addEventListener('click', runExample);
$('try-example-hero').addEventListener('click', runExample);
['dragenter', 'dragover'].forEach((type) => els.drop.addEventListener(type, (e) => { e.preventDefault(); els.drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((type) => els.drop.addEventListener(type, () => els.drop.classList.remove('over')));
els.drop.addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.dataTransfer && e.dataTransfer.files.length) setFile(e.dataTransfer.files[0]);
});
els.offerSelect.addEventListener('change', () => {
  const offer = state.offers.find((o) => o.id === els.offerSelect.value);
  view = { offerId: offer ? offer.id : null, versionId: null };
  if (!offer) clearOfferFields();
  showError('');
  syncOfferFields();
  renderResults();
});
els.results.addEventListener('click', onResultsClick);
els.results.addEventListener('paste', (event) => {
  // Al pegar en el editor vacío se limpia el formato de chat, igual que en la pestaña de prompts.
  const area = event.target;
  if (area.id !== 'cv-text' || area.value.trim() || !event.clipboardData) return;
  event.preventDefault();
  area.value = cleanAiText(event.clipboardData.getData('text/plain')).text;
  refreshCv();
});
els.results.addEventListener('input', (event) => {
  if (event.target.dataset.detail) {
    const offer = currentOffer();
    if (!offer) return;
    if (!offer.details) offer.details = {};
    const value = event.target.value.slice(0, 160);
    if (value.trim()) offer.details[event.target.dataset.detail] = value;
    else delete offer.details[event.target.dataset.detail];
    clearTimeout(detailTimer);
    detailTimer = setTimeout(() => {
      persist();
      // Los mensajes de la pestaña se actualizan sin repintar, para no quitar el foco de donde se escribe.
      const prompts = freshPrompts(offer);
      els.results.querySelectorAll('.prompt').forEach((box) => {
        const p = prompts[Number(box.querySelector('[data-action="copy"]').dataset.index)];
        if (p) box.querySelector('pre').textContent = p.text;
      });
    }, 250);
    return;
  }
  if (event.target.id === 'ai-text') {
    aiPaste = event.target.value;
    $('ai-msg').hidden = true;
  }
  if (event.target.id !== 'cv-text') return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(refreshCv, 180);
});
els.results.addEventListener('change', (event) => {
  if (event.target.id === 'include-text') {
    includeText = event.target.checked;
    renderResults();
  }
  if (event.target.dataset.setting === 'ask-first') {
    askFirst = event.target.checked;
    const top = event.target.getBoundingClientRect().top;
    const inGuide = Boolean(event.target.closest('.guide'));
    renderResults();
    const again = els.results.querySelector(`${inGuide ? '.guide' : '#tabpanel'} [data-setting="ask-first"]`);
    if (again) { window.scrollBy(0, again.getBoundingClientRect().top - top); again.focus({ preventScroll: true }); }
  }
});
els.exportBtn.addEventListener('click', exportData);
els.importBtn.addEventListener('click', () => els.importFile.click());
els.importFile.addEventListener('change', importData);
els.wipe.addEventListener('click', wipeData);

renderOfferSelect();
renderDataStatus();
