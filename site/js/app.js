// Interfaz: formulario, resultados, historial y prompts.

import { compileDict } from './keywords.js';
import { SKILL_FILES, parseSkills } from './dictionary.js';
import { rankRoles, analyze, annotateCv, computeScores, honestPlan, isFactGap, needsContext, nextSteps, ENGINE_VERSION, WEIGHTS } from './scoring.js';
import { compareReports } from './compare.js';
import { buildPrompts } from './prompts.js';
import { extractFile } from './extract.js';
import { cleanAiText, findBlanks } from './aitext.js';
import { guessTitle } from './title.js';
import { indexCv, findNovelties } from './novelty.js';
import { sample } from './sample.js';
import { L, setLang, locale, decimal } from './i18n.js';
import { applyPage } from './page-en.js';

// El idioma lo decide lang.js en la cabecera. Se fija antes de pintar nada: lo usan todos los
// textos de este archivo y del motor.
setLang(document.documentElement.lang);
applyPage(document);
import { buildCvDocx, DOCX_MIME } from './docx.js';
import { buildCvPdf, PDF_MIME } from './pdf.js';
import { parseRoles, findRole, suggestRoles, rolesBySector, sortedRoles, profileText } from './roles.js';
import * as store from './storage.js';

const $ = (id) => document.getElementById(id);
const els = {
  form: $('form'), offerField: $('offer-field'), offerSelect: $('offer-select'), offerHint: $('offer-hint'),
  title: $('title'), jd: $('jd'), drop: $('drop'), file: $('file'), dropText: $('drop-text'),
  error: $('form-error'), analyze: $('analyze'), results: $('results'),
  exportBtn: $('export'), importBtn: $('import'), importFile: $('import-file'), wipe: $('wipe'),
  dataStatus: $('data-status'), board: $('offers-board'), dataMessage: $('data-message'),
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
/** Tras «${L(`Subir el CV nuevo`, `Upload the new CV`)}» de la guía, el archivo elegido se analiza sin más clics. */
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
    .replace('The job ad asks for it', 'It is usually asked for').replace('the job ad asks for.', 'usually asked for.').replace('the job ad asks for', 'the usual requirement is')
    .replace('The job ad asks for', 'The usual requirement is').replace('If the job ad wants', 'If job ads want')
  : note);

const ROLE_HINT = L('Escríbelo como lo buscarías en un portal de empleo.', 'Write it the way you would search for it on a job board.');

function loadRoles() {
  if (!rolesPromise) {
    rolesPromise = fetch(L('data/roles.txt', 'data/roles-en.txt'))
      .then((res) => {
        if (!res.ok) throw new Error(L('No se ha podido cargar la lista de puestos.', 'The list of roles could not be loaded.'));
        return res.text();
      })
      .then((text) => {
        const roles = parseRoles(text);
        $('role-list').innerHTML = sortedRoles(roles).map((r) => `<option value="${esc(r.name)}"></option>`).join('');
        $('role-browse').querySelector('summary').textContent = L(`Ver los ${roles.length} puestos por sector`, `Browse the ${roles.length} roles by sector`);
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
  $('role-guess-box').hidden = Boolean(currentOffer());
  $('offer-fields').hidden = mode !== 'offer';
  $('step1-name').textContent = mode === 'role' ? L('El puesto', 'The role') : L('La oferta', 'The job ad');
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
    : role ? L(`Abajo tienes lo que suele pedirse para «${role.name}». Repásalo antes de analizar.`, `Below is what is usually asked for “${role.name}”. Go over it before checking.`)
      : L('No tengo una lista para ese puesto. Elige uno parecido, o escribe abajo lo que suelen pedir sus ofertas, una cosa por línea.', 'I have no list for that role. Pick a similar one, or write below what its job ads usually ask for, one item per line.');
  // Puestos parecidos, por si el elegido no es exactamente el que se busca.
  const similar = name ? suggestRoles(roles, name, 6).filter((r) => r !== role).slice(0, 5) : [];
  const box = $('role-suggest');
  const html = similar.length ? `<span>${role ? L('Otros parecidos:', 'Similar ones:') : L('Quizá buscas:', 'Perhaps you mean:')}</span>${similar.map(roleChip).join('')}` : '';
  box.hidden = !similar.length;
  // Solo se repinta si cambia: al tocar una sugerencia, el campo pierde el foco y esto se vuelve a ejecutar.
  if (box.dataset.shown !== html) {
    box.innerHTML = html;
    box.dataset.shown = html;
  }
}

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tone = (score) => (score >= 75 ? 'ok' : score >= 50 ? 'warn' : 'fail');
const fmtDate = (iso) => new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function loadDict() {
  if (!dictPromise) {
    dictPromise = Promise.all(
      SKILL_FILES.map(async (name) => {
        const response = await fetch(new URL(`../data/skills/${name}.txt`, import.meta.url));
        if (!response.ok) throw new Error(L('No se ha podido cargar el diccionario de habilidades.', 'The skills dictionary could not be loaded.'));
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
  const options = ['<option value="">' + L('Nuevo análisis</option>', 'New check</option>') + ''].concat(
    state.offers.map((o) => `<option value="${esc(o.id)}">${o.example ? L('Ejemplo: ', 'Example: ') : ''}${o.generic ? L('Puesto: ', 'Role: ') : ''}${esc(o.title)} (${o.versions.length} ${o.versions.length === 1 ? L('versión', 'version') : L('versiones', 'versions')})</option>`)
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
    els.offerHint.textContent = L('Sube otra versión de tu CV para compararla con las anteriores. Para empezar otra cosa elige «Nuevo análisis».', 'Upload another version of your CV to compare it with the previous ones. To start something else choose “New check”.');
    els.pasteJd.hidden = true;
  } else {
    els.offerHint.textContent = L('Elige algo guardado para añadirle una nueva versión de tu CV.', 'Pick something saved to add a new version of your CV to it.');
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
    ? `<strong>${esc(file.name)}${L(`</strong> (${(file.size / 1024).toFixed(0)} KB). Pulsa para cambiarlo`, `</strong> (${(file.size / 1024).toFixed(0)} KB). Click to change it`)}`
    : L('<strong>Elige tu CV</strong> o arrástralo aquí', '<strong>Choose your CV</strong> or drag it here');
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
    if (!text.trim()) return showError(L('No hay nada copiado todavía. Copia primero el texto de la oferta.', 'Nothing has been copied yet. Copy the text of the job ad first.'));
    els.jd.value = text.trim();
    showError('');
    autoTitle();
  } catch {
    showError(L('Tu navegador no deja pegar con el botón. Toca dentro del recuadro de la oferta y elige «Pegar».', 'Your browser does not allow pasting with the button. Tap inside the job ad box and choose “Paste”.'));
    els.jd.focus();
  }
}

/** Guarda el análisis como nueva versión de la oferta y lo enseña. */
function showAnalysis(offer, report, lines) {
  // En un análisis nuevo se recuerda lo ya respondido en otros sobre las mismas cosas.
  if (!offer.versions.length && !offer.example) {
    store.recallAnswers(state, offer, report.match.keywords.filter((k) => !k.found && !k.neutral).map((k) => k.id));
  }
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

/** Enseña a qué puestos de la lista se parece más el CV elegido, para quien no sabe cuál escribir. */
async function guessRoles() {
  const box = $('role-fit');
  const button = $('role-guess');
  const pasted = els.cvPaste.value.trim();
  box.hidden = false;
  if (!selectedFile && pasted.length < 150) {
    box.innerHTML = L('<p class="error">Primero elige tu CV en el paso 2 (o pega su texto) y vuelve a pulsar aquí.</p>', '<p class="error">First choose your CV in step 2 (or paste its text) and press here again.</p>');
    return;
  }
  button.disabled = true;
  button.textContent = L('Comparando tu CV con los puestos…', 'Comparing your CV with the roles…');
  try {
    const [dict, roles, extracted] = await Promise.all([
      loadDict(), loadRoles(),
      selectedFile ? extractFile(selectedFile) : { lines: cleanAiText(pasted).text.normalize('NFKC').split('\n') },
    ]);
    // Se deja pintar el aviso antes de un cálculo que tarda un par de segundos.
    await new Promise((done) => { setTimeout(done, 30); });
    const top = rankRoles(extracted.lines, roles, profileText, dict).slice(0, 6);
    box.innerHTML = top.length
      ? `<p class="hint">${L(`Por las habilidades que menciona, tu CV se parece más a estos puestos. El porcentaje es cuánto cubre de lo que suele pedirse. Toca uno para elegirlo.`, `Going by the skills it mentions, your CV is closest to these roles. The percentage is how much it covers of what is usually asked for. Tap one to choose it.`)}</p>
        <div class="role-chips">${top.map((t) => `<button class="role-chip" type="button" data-role="${esc(t.role.name)}">${esc(t.role.name)} <b>${t.cover}${L(' %', '%')}</b></button>`).join('')}</div>`
      : L('<p class="hint">No he encontrado en tu CV habilidades de ninguno de los puestos de la lista. Escribe el puesto que buscas o elige uno por sector.</p>', '<p class="hint">I found no skills in your CV from any of the roles on the list. Write the role you are after or pick one by sector.</p>');
  } catch (err) {
    box.innerHTML = `<p class="error">${esc(err && err.message ? err.message : L('No se ha podido leer tu CV.', 'Your CV could not be read.'))}</p>`;
  } finally {
    button.disabled = false;
    button.textContent = L('Ver a qué puestos se parece mi CV', 'See which roles my CV is closest to');
  }
}

async function onSubmit(event) {
  event.preventDefault();
  showError('');
  const forRole = mode === 'role';
  let jdText;
  let title;
  if (forRole) {
    title = els.role.value.trim();
    if (!title) return showError(L('Escribe el puesto que buscas.', 'Write the role you are after.'));
    clearTimeout(roleTimer);
    await fillProfile();
    jdText = els.profile.value.trim();
    if (jdText.length < 3) return showError(L('Escribe lo que suelen pedir las ofertas de ese puesto, una cosa por línea. Si no lo sabes, pega una o dos ofertas de ejemplo.', 'Write what job ads for that role usually ask for, one item per line. If you do not know, paste one or two example job ads.'));
  } else {
    jdText = els.jd.value.trim();
    if (jdText.length < 80) return showError(L('Pega el texto completo de la oferta: sin ella no se puede medir el encaje.', 'Paste the full text of the job ad: without it the match cannot be measured.'));
    if (!els.title.value.trim()) autoTitle();
    title = els.title.value.trim();
    if (!title) return showError(L('Escribe el nombre del puesto: no he podido sacarlo de la oferta.', 'Write the job title: I could not work it out from the job ad.'));
  }
  const pasted = els.cvPaste.value.trim();
  if (!selectedFile && pasted.length < 150) {
    return showError(pasted ? L('El texto del CV que has pegado es muy corto. Pégalo entero.', 'The CV text you pasted is very short. Paste all of it.') : L('Elige el archivo de tu CV, o pega su texto en «No tengo mi CV en PDF ni en Word».', 'Choose your CV file, or paste its text under “I do not have my CV as a PDF or Word file”.'));
  }

  els.analyze.disabled = true;
  els.analyze.textContent = L('Analizando…', 'Checking…');
  try {
    const fromText = () => ({
      lines: cleanAiText(pasted).text.normalize('NFKC').split('\n'),
      meta: { kind: 'txt', pages: null, columns: false, images: 0, tables: 0, oddChars: 0, pasted: true, fileName: L('Texto pegado', 'Pasted text') },
    });
    const [dict, extracted] = await Promise.all([loadDict(), selectedFile ? extractFile(selectedFile) : fromText()]);
    const existing = currentOffer() || store.findOffer(state, title, jdText);
    const isGeneric = existing ? Boolean(existing.generic) : forRole;
    const report = analyze({ lines: extracted.lines, meta: extracted.meta, jdText, title, dict, generic: isGeneric });
    const offer = existing || store.createOffer(state, { title, jdText, generic: isGeneric });
    showAnalysis(offer, report, extracted.lines);
  } catch (err) {
    console.error(err);
    showError(err && err.message ? err.message : L('Ha ocurrido un error al analizar el archivo.', 'Something went wrong while checking the file.'));
  } finally {
    els.analyze.disabled = false;
    els.analyze.textContent = L('Analizar CV', 'Check my CV');
  }
}

/** Carga una oferta y un CV inventados para enseñar cómo funciona. No se guarda. */
async function runExample() {
  showError('');
  try {
    const dict = await loadDict();
    state.offers = state.offers.filter((o) => !o.example);
    const example = sample();
    const offer = store.createOffer(state, { title: example.title, jdText: example.offer });
    offer.example = true;
    const lines = example.cv.split('\n');
    const meta = { kind: 'pdf', pages: 1, columns: false, images: 0, tables: 0, oddChars: 0, fileName: L('CV de ejemplo.pdf', 'Example CV.pdf') };
    showAnalysis(offer, analyze({ lines, meta, jdText: example.offer, title: example.title, dict }), lines);
  } catch (err) {
    showError(err && err.message ? err.message : L('No se ha podido cargar el ejemplo.', 'The example could not be loaded.'));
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

const verdictWord = (total) => (total >= 75 ? L('Bien encaminado', 'On the right track') : total >= 50 ? L('Mejorable', 'Could be better') : L('Necesita trabajo', 'Needs work'));

function changesBlock(cmp, index) {
  const verdicts = {
    better: L(`Has mejorado ${cmp.delta.total} puntos frente a la versión ${index}`, `You are up ${cmp.delta.total} points on version ${index}`),
    worse: L(`Has bajado ${Math.abs(cmp.delta.total)} puntos frente a la versión ${index}`, `You are down ${Math.abs(cmp.delta.total)} points on version ${index}`),
    same: L(`Sin cambios relevantes frente a la versión ${index}`, `No significant changes from version ${index}`),
  };
  const marks = (items, cls) => `<ul class="kws">${items.map((i) => `<li class="kw ${cls}"><span class="kw-label">${esc(i)}</span></li>`).join('')}</ul>`;
  const lines = (items) => `<ul class="plain">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
  const groups = [
    cmp.gained.length ? `<div><h4>${L(`Palabras clave que ganas`, `Keywords you gain`)}</h4>${marks(cmp.gained, 'has')}</div>` : '',
    cmp.lost.length ? `<div><h4>${L(`Palabras clave que pierdes`, `Keywords you lose`)}</h4>${marks(cmp.lost, 'miss')}</div>` : '',
    cmp.fixed.length ? `<div>${L(`<h4>Resuelto</h4>`, `<h4>Fixed</h4>`)}${lines(cmp.fixed.map((c) => c.title))}</div>` : '',
    cmp.broken.length ? `<div><h4>${L(`Problemas nuevos`, `New problems`)}</h4>${lines(cmp.broken.map((c) => `${c.title}. ${c.detail}`))}</div>` : '',
  ].join('');
  return `
    <div class="changes verdict-${cmp.verdict}">
      <h3>${verdicts[cmp.verdict]}</h3>
      ${groups ? `<div class="changes-grid">${groups}</div>` : '<p class="meta">' + L('Las palabras clave y las comprobaciones son las mismas que en la versión anterior.', 'The keywords and the checks are the same as in the previous version.') + '</p>'}
      ${cmp.sameEngine ? '' : '<p class="notice">' + L('La versión anterior se analizó con otra versión del motor, así que la comparación es orientativa.', 'The previous version was checked with a different version of the engine, so the comparison is only a guide.') + '</p>'}
    </div>`;
}

function nextStepsBlock(version, ignored, answers) {
  const { steps, lack } = nextSteps(version, ignored, answers);
  if (!steps.length && !lack.length) return `<div class="next">${L(`<h3>Por dónde empezar</h3><p class="meta">No queda nada importante por corregir para ${og('esta oferta', 'este puesto')}.</p>`, `<h3>Where to start</h3><p class="meta">Nothing important is left to fix for ${og('this job ad', 'this role')}.</p>`)}</div>`;
  return `
    <div class="next">
      <h3>${L(`Por dónde empezar`, `Where to start`)}</h3>
      ${steps.length ? `<ol class="next-list">${steps.map((s) => `
        <li><span class="gain${s.upTo ? ' is-maybe' : ''}">${s.gain ? `${s.upTo ? '' + L('<small>hasta</small>', '<small>up to</small>') + '' : ''}+${s.gain}` : s.upTo ? '?' : '!'}</span>
          <div><p class="next-title">${esc(s.title)}</p><p class="next-detail">${esc(s.detail)}</p></div>
          ${s.tab === 'guide' ? `<button class="btn small" type="button" data-action="goto-ask">${s.upTo ? L('Responder', 'Answer') : L('Ver', 'View')}</button>` : `<button class="btn small" type="button" data-action="tab" data-tab="${s.tab}">${L('Ver', 'View')}</button>`}</li>`).join('')}</ol>
        <p class="hint">${L(`Los puntos son lo máximo que subiría la nota total con cada acción. Solo cuenta lo que tienes de verdad.`, `The points are the most the total score would rise with each action. Only what you really have counts.`)}</p>` : ''}
      ${lack.length ? `<p class="next-facts">${L(`<strong>${og('La oferta lo pide', 'Suele pedirse')} y no lo tienes:</strong> ${lack.map((k) => esc(k.label)).join(', ')}. No lo añadas a tu CV. Si es importante para el puesto, valóralo antes de inscribirte.`, `<strong>${og('The job ad asks for it', 'It is usually asked for')} and you do not have it:</strong> ${lack.map((k) => esc(k.label)).join(', ')}. Do not add it to your CV. If it matters for the job, weigh it up before applying.`)}</p>` : ''}
    </div>`;
}

/** El anillo que rodea la nota: se llena hasta su valor. */
const ring = (value) => `<svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"/><circle class="ring-fill" cx="60" cy="60" r="52" pathLength="100" style="--v:${value}"/></svg>`;

function scoreBlock(version, index, scores, cmp, ignored, isExample, answers) {
  const plan = honestPlan(version, ignored, answers);
  const ceiling = !version.readable ? '' : plan.pending.length && plan.ceilingMax > plan.ceiling
    ? L(`Techo honesto: entre ${plan.ceiling} y ${plan.ceilingMax}, según lo que tengas de verdad`, `Honest ceiling: between ${plan.ceiling} and ${plan.ceilingMax}, depending on what you really have`)
    : L(`Techo honesto: ${plan.ceiling}`, `Honest ceiling: ${plan.ceiling}`);
  const sub = (key, name, weight) => `
    <div class="sub">
      <span class="sub-name">${name}</span>
      <span class="sub-val">${scores[key]}${cmp ? deltaChip(cmp.delta[key]) : ''}</span>
      <div class="stroke"><span class="ink-${tone(scores[key])}" style="width:${Math.max(scores[key], 2)}%"></span></div>
      <span class="sub-weight">${L(`${Math.round(weight * 100)} % de la nota`, `${Math.round(weight * 100)}% of the score`)}</span>
    </div>`;
  const notices = [...version.notices];
  if (!saved && !isExample) notices.push(L('No se ha podido guardar el historial en este navegador (modo privado o almacenamiento lleno). El resultado se perderá al cerrar la pestaña.', 'The history could not be saved in this browser (private mode or storage full). The result will be lost when you close the tab.'));
  return `
  <section class="panel report ink-${tone(scores.total)}${fresh ? ' fresh' : ''}" aria-labelledby="score-title">
    ${isExample ? L('<p class="example-banner">Esto es un ejemplo con una oferta y un CV inventados. No se guarda. <button class="btn small" type="button" data-action="leave-example">Analizar mi CV</button></p>', '<p class="example-banner">This is an example with a made-up job ad and CV. It is not saved. <button class="btn small" type="button" data-action="leave-example">Check my CV</button></p>') : ''}
    <header class="report-head">
      <h2 id="score-title">${L(`Versión ${index + 1} de tu CV`, `Version ${index + 1} of your CV`)}</h2>
      <p class="meta">${esc(version.fileName)}, ${esc(fmtDate(version.date))}</p>
    </header>
    <div class="score">
      <div class="score-main">
        <p class="score-figure ink-${tone(scores.total)}" role="img" aria-label="${L(`Puntuación total: ${scores.total} sobre 100`, `Total score: ${scores.total} out of 100`)}">${ring(scores.total)}<span class="score-num">${scores.total}</span>${L(`<span class="score-of">de 100</span>`, `<span class="score-of">out of 100</span>`)}</p>
        <p class="score-word"><span class="hl ink-${tone(scores.total)}">${verdictWord(scores.total)}</span>${cmp ? deltaChip(cmp.delta.total) : ''}</p>
        ${ceiling ? `<p class="score-ceiling">${ceiling}</p>` : ''}
      </div>
      <div class="subs">
        ${sub('leg', L('Legibilidad', 'Readability'), WEIGHTS.leg)}
        ${sub('match', og(L('Encaje con la oferta', 'Match with the job ad'), L('Encaje con el puesto', 'Match with the role')), WEIGHTS.match)}
        ${sub('qual', L('Contenido', 'Content'), WEIGHTS.qual)}
      </div>
    </div>
    ${notices.map((n) => `<p class="notice">${esc(n)}</p>`).join('')}
    ${cmp ? changesBlock(cmp, index) : ''}
    ${nextStepsBlock(version, ignored, answers)}
    <p class="report-print"><button class="btn link" type="button" data-action="print">${L(`Imprimir este informe o guardarlo en PDF</button><span class="meta"> Lleva la nota, los requisitos y la revisión, pero no el texto de tu CV.`, `Print this report or save it as a PDF</button><span class="meta"> It includes the score, the requirements and the review, but not the text of your CV.`)}</span></p>
  </section>`;
}

/**
 * Informe para imprimir: la nota, por dónde empezar, los requisitos y la revisión, en una página
 * aparte que solo se ve al imprimir. Se monta al pedirlo y se quita al terminar.
 */
function printReport(offer) {
  const index = Math.max(0, offer.versions.findIndex((v) => v.id === view.versionId));
  const version = offer.versions[index];
  const scores = computeScores(version, offer.ignored);
  const cmp = index > 0 ? compareReports(offer.versions[index - 1], version, offer.ignored) : null;
  const html = `
    <header class="print-head">
      <p class="brand">ATS CV Checker</p>
      <p class="print-for">${L(`${og('Oferta', 'Puesto')}: <strong>${esc(offer.title || 'sin nombre')}</strong>`, `${og('Job ad', 'Role')}: <strong>${esc(offer.title || 'untitled')}</strong>`)}</p>
    </header>
    ${scoreBlock(version, index, scores, cmp, offer.ignored, false, offer.answers || {})}
    ${version.readable ? `<section class="print-part">${L(`<h2>${og('Lo que pide la oferta', 'Lo que suele pedirse')}</h2>`, `<h2>${og('What the job ad asks for', 'What is usually asked for')}</h2>`)}${keywordsPanel(offer, version, scores)}</section>` : ''}
    <section class="print-part"><h2>${L(`Revisión del CV`, `CV review`)}</h2>${reviewPanel(version, scores)}</section>
    <p class="print-foot">${L(`La nota es una estimación de lo que los sistemas de selección tienen en común, no la que dará una empresa concreta. Hecho con ATS CV Checker: `, `The score is an estimate of what screening systems have in common, not the one a particular company will give. Made with ATS CV Checker: `)}${esc(location.origin + location.pathname)}</p>`;
  document.querySelectorAll('.print-report').forEach((el) => el.remove());
  const sheet = document.createElement('div');
  sheet.className = 'print-report';
  sheet.setAttribute('aria-hidden', 'true');
  // Sin «id» repetidos ni nada que se pueda pulsar: es una copia para el papel.
  sheet.innerHTML = html.replace(/ (id|aria-labelledby|aria-controls|data-action)="[^"]*"/g, '');
  document.body.append(sheet);
  window.addEventListener('afterprint', () => sheet.remove(), { once: true });
  window.print();
}

function guideFor(versionId) {
  if (!guides.has(versionId)) guides.set(versionId, { copied: false, ai: null, downloaded: '' });
  return guides.get(versionId);
}

const DETAIL_HINT = { lang: L('Ej.: B2, título de la Escuela de Idiomas', 'E.g. B2, Cambridge First certificate'), exp: L('Ej.: 3 años en dos empresas', 'E.g. 3 years at two companies'), edu: L('Ej.: Grado en Química, 2018', 'E.g. BSc in Chemistry, 2018') };

/** Las tres respuestas posibles a «¿lo tienes?». En idiomas, años y titulación solo cabe sí o no. */
function askItem(k, answer, detail, recalled = false) {
  const fact = k.type === 'lang' || k.type === 'exp' || k.type === 'edu';
  const options = fact
    ? [['yes', L('Sí', 'Yes'), L(', lo cumplo', ', I meet it')], ['no', 'No', '']]
    : [['yes', L('Sí', 'Yes'), L(', lo he usado', ', I have used it')], ['some', L('Algo', 'A little'), L(': nivel básico', ': basic level')], ['no', 'No', L(' lo tengo', ', I do not have it')]];
  const context = k.note && fact ? noteText(k.note).split('. ')[0] + '.'
    : generic ? (k.mode === 'must' ? L('Lo piden casi todas las ofertas de este puesto.', 'Almost every job ad for this role asks for it.') : k.mode === 'nice' ? L('Lo valoran muchas ofertas de este puesto.', 'Many job ads for this role value it.') : '')
      : k.where ? L(`La oferta dice: «${k.where}»`, `The job ad says: “${k.where}”`) : '';
  return `
    <li class="ask${answer ? ' is-answered' : ''}">
      <div class="ask-what">
        <p><span class="kw-label">${esc(k.label)}</span>${k.mode === 'must' ? L('<span class="kw-tag must">requisito</span>', '<span class="kw-tag must">required</span>') : k.mode === 'nice' ? L('<span class="kw-tag">valorable</span>', '<span class="kw-tag">nice to have</span>') : ''}${recalled && answer ? L('<span class="kw-tag recalled">respuesta recordada</span>', '<span class="kw-tag recalled">remembered answer</span>') : ''}</p>
        ${context ? `<p class="ask-where">${esc(context)}</p>` : ''}
      </div>
      <div class="ask-options" role="group" aria-label="${L(`¿Tienes de verdad ${esc(k.label)}?`, `Do you really have ${esc(k.label)}?`)}">
        ${options.map(([value, label, rest]) => `<button class="ans ans-${value}" type="button" aria-pressed="${answer === value}" data-action="answer" data-id="${esc(k.id)}" data-value="${value}">${label}<span class="ans-rest">${rest}</span></button>`).join('')}
      </div>
      ${answer === 'yes' || answer === 'some' ? `<label class="ask-detail"><span>${fact ? L('Concrétalo si quieres (opcional)', 'Add detail if you like (optional)') : L('¿Dónde o para qué? (opcional)', 'Where or what for? (optional)')}</span>
        <input type="text" maxlength="160" autocomplete="off" data-detail="${esc(k.id)}" value="${esc(detail || '')}" placeholder="${fact ? DETAIL_HINT[k.type] : answer === 'some' ? L('Ej.: curso de 40 horas en 2023', 'E.g. 40-hour course in 2023') : L('Ej.: en mi puesto de 2021 a 2023, para los informes mensuales', 'E.g. in my 2021–2023 job, for the monthly reports')}"></label>` : ''}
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
  if (!novelty) return { count: 0, html: L('<p class="hint">No puedo comparar este texto con tu CV original porque no se guarda. Si vuelves a subir tu archivo, aquí verás qué datos son nuevos.</p>', '<p class="hint">I cannot compare this text with your original CV because it is not saved. If you upload your file again, you will see here which facts are new.</p>') };
  const skills = novelty.skills.filter((sk) => !answers[sk.id]);
  const quote = (line) => `<span class="nov-line">${L('«', '“')}${esc(line.replace(/^\s*[•\-–*]\s+/, ''))}${L('»', '”')}</span>`;
  const items = [
    ...novelty.headers.map((h) => `${L(`<strong>Puesto o empresa distintos:</strong>`, `<strong>Different job or company:</strong>`)} ${quote(h.text)}`),
    ...novelty.languages.map((l) => `${L(`<strong>Idioma:</strong>`, `<strong>Language:</strong>`)} ${esc(l)}`),
    ...novelty.dates.map((d) => `${L(`<strong>Fechas distintas: `, `<strong>Different dates: `)}${esc(d.text)}</strong> ${quote(d.line)}`),
    ...(novelty.experience ? [`${L(`<strong>Experiencia:</strong>`, `<strong>Experience:</strong>`)} ${esc(novelty.experience)}`] : []),
    ...novelty.education.map((e) => `${L(`<strong>Titulación nueva: `, `<strong>New qualification: `)}${esc(e.label)}</strong> ${quote(e.line)}`),
    ...(skills.length ? [`${L(`<strong>Habilidades que no estaban:</strong>`, `<strong>Skills that were not there:</strong>`)} ${esc(skills.map((sk) => sk.label).join(', '))}`] : []),
    ...novelty.numbers.map((n) => `${L(`<strong>Cifra nueva: `, `<strong>New figure: `)}${esc(n.text)}</strong> ${quote(n.line)}`),
  ];
  if (!items.length) return { count: 0, html: L('<p class="nov-ok">No hay datos nuevos respecto a tu CV original: solo ha cambiado la redacción.</p>', '<p class="nov-ok">There are no new facts compared with your original CV: only the wording has changed.</p>') };
  return {
    count: items.length,
    html: `
      <div class="novelty">
        <h4>${L(`Nuevo respecto a tu CV original`, `New compared with your original CV`)}</h4>
        <p class="hint">${L(`Todo lo que diga tu CV te lo pueden preguntar en una entrevista. Repasa cada punto y deja solo lo que sea verdad.`, `Anything your CV says can be asked about in an interview. Go over each point and keep only what is true.`)}</p>
        <ul>${items.slice(0, limit).map((i) => `<li>${i}</li>`).join('')}</ul>
        ${items.length > limit ? `<p class="hint">${L(`Y ${items.length - limit} más.`, `And ${items.length - limit} more.`)}</p>` : ''}
      </div>`,
  };
}

/** Casilla para volver al modo en que la IA pregunta antes de escribir. */
function askFirstToggle() {
  return `<label class="toggle toggle-soft"><input type="checkbox" data-setting="ask-first" ${askFirst ? 'checked' : ''}>
    <span>${L(`Prefiero que la IA me haga preguntas antes de escribir`, `I would rather the AI asked me questions before writing`)}</span></label>`;
}

/** La descarga del CV adaptado, justo debajo de su nota. Se repinta sola cuando cambia el texto del editor. */
function wordStep(version, g, answers, invented = []) {
  if (!g.ai) return '';
  const text = draftFor(version).text;
  const blanks = findBlanks(text);
  const news = noveltyBlock(g.ai.novelty, answers).count;
  const pending = blanks.length || invented.length;
  return `
        <h4>${pending ? L('Casi listo', 'Almost ready') : og(L('Tu CV para esta oferta está listo', 'Your CV for this job ad is ready'), L('Tu CV para este puesto está listo', 'Your CV for this role is ready'))}</h4>
        ${invented.length ? `<p class="blank-warn">${L(`<strong>Incluye algo que marcaste que no tienes:</strong> ${esc(invented.join(', '))}. Quítalo antes de enviarlo, o corrige tu respuesta en el paso 1.`, `<strong>It includes something you said you do not have:</strong> ${esc(invented.join(', '))}. Remove it before sending, or correct your answer in step 1.`)}</p>` : ''}
        ${blanks.length ? `<p class="blank-warn"><strong>${blanks.length === 1 ? L('La IA ha dejado 1 texto entre corchetes sin completar', 'The AI left 1 text in square brackets unfilled') : L(`La IA ha dejado ${blanks.length} textos entre corchetes sin completar`, `The AI left ${blanks.length} texts in square brackets unfilled`)}</strong> (${esc(blanks.slice(0, 3).map((b) => b.text).join(' · '))}${blanks.length > 3 ? '…' : ''}${L(`). Escribe el dato real o borra esa parte: no envíes el CV así.`, `). Write the real fact or delete that part: do not send the CV like this.`)}</p>` : ''}
        ${pending ? `<div class="guide-actions"><button class="btn solid" type="button" ${L(`data-action="guide-edit">Corregirlo ahora</button>`, `data-action="guide-edit">Fix it now</button>`)}
          <button class="btn" type="button" data-action="guide-docx">${L(`Descargar igualmente en Word`, `Download in Word anyway`)}</button>
          <button class="btn" type="button" ${L(`data-action="guide-pdf">o en PDF</button>`, `data-action="guide-pdf">or as a PDF</button>`)}</div>`
    : `<p>${L(`Con una sola columna y sin tablas, que es lo que mejor leen los sistemas de selección. Es el archivo que puedes enviar a ${og('la oferta', 'las ofertas de este puesto')}.`, `A single column and no tables, which is what screening systems read best. This is the file you can send for ${og('the job ad', 'job ads for this role')}.`)}</p>
        <div class="guide-actions"><button class="btn solid big" type="button" data-action="guide-docx" ${text.trim() ? '' : 'disabled'}>${L(`Descargar mi CV en Word`, `Download my CV in Word`)}</button>
          <button class="btn big" type="button" data-action="guide-pdf" ${text.trim() ? '' : 'disabled'}>${L(`Descargar en PDF`, `Download as a PDF`)}</button></div>
        <p class="hint">${L(`Word si quieres retocarlo después; PDF si lo vas a enviar tal cual. Los dos llevan el mismo texto.`, `Word if you want to touch it up later; PDF if you are sending it as it is. Both carry the same text.`)}</p>`}
        ${news && !g.downloaded ? `<p class="hint">${L(`<strong>Antes de enviarlo,</strong> repasa ${news === 1 ? 'el dato nuevo' : `los ${news} datos nuevos`} de arriba: todo lo que diga tu CV te lo pueden preguntar.`, `<strong>Before sending it,</strong> go over the ${news === 1 ? 'new fact' : `${news} new facts`} above: anything your CV says can be asked about.`)}</p>` : ''}
        ${g.downloaded ? `<p class="hint">${L(`Descargado como «${esc(g.downloaded)}». Lo tienes en tu carpeta de Descargas.`, `Downloaded as “${esc(g.downloaded)}”. It is in your Downloads folder.`)}</p>` : ''}
        ${pending ? '' : '<p class="hint">' + L('¿Quieres cambiar algo antes? <button class="btn link" type="button" data-action="guide-edit">Ver el texto y retocarlo</button>', 'Want to change something first? <button class="btn link" type="button" data-action="guide-edit">View the text and edit it</button>') + '</p>'}`;
}

/** El camino completo, en orden y con un botón por paso, para quien no quiera explorar las pestañas. */
function guidePanel(offer, version, built) {
  const g = guideFor(version.id);
  const answers = offer.answers || {};
  const plan = honestPlan(version, offer.ignored, answers);
  const asked = [...plan.have, ...plan.partial, ...plan.lack, ...plan.pending].sort((x, y) => y.weight - x.weight);
  const details = offer.details || {};
  const recalledIds = new Set(offer.recalled || []);
  const chips = (labels, cls) => `<ul class="kws">${labels.map((l) => `<li class="kw ${cls}"><span class="kw-label">${esc(l)}</span></li>`).join('')}</ul>`;
  const names = (list) => list.map((k) => k.label).join(', ');

  const own = plan.have.length + plan.partial.length;
  const verdict = !asked.length
    ? `<p class="ask-summary">${L(`Tu CV ya menciona todo lo concreto que ${og('pide la oferta', 'suele pedirse para este puesto')}. No hay nada que responder.`, `Your CV already mentions every specific thing ${og('the job ad asks for', 'usually asked for this role')}. There is nothing to answer.`)}</p>`
    : plan.pending.length
      ? `<p class="ask-summary">${L(`Te ${plan.pending.length === 1 ? 'queda 1 respuesta' : `quedan ${plan.pending.length} respuestas`}. Responde con sinceridad: nadie más lo ve y es lo que evita que acabes con un CV que no puedas defender.`, `You have ${plan.pending.length === 1 ? '1 answer' : `${plan.pending.length} answers`} left. Answer honestly: nobody else sees it and it is what keeps you from ending up with a CV you cannot stand behind.`)}</p>`
      : `<div class="ask-summary">
          ${own ? `<p>${L(`<strong>Tienes ${own === 1 ? '1 cosa' : `${own} cosas`} que tu CV no dice.</strong> Al reflejarlas pasaría de ${plan.current} a ${plan.reflect}, y con el formato y la redacción bien cuidados puede llegar a ${plan.ceiling}.`, `<strong>You have ${own === 1 ? '1 thing' : `${own} things`} your CV does not say.</strong> Reflecting ${own === 1 ? 'it' : 'them'} would take it from ${plan.current} to ${plan.reflect}, and with careful format and wording it can reach ${plan.ceiling}.`)}</p>` : `<p>${L(`<strong>Tu CV ya dice todo lo que tienes de ${og('esta oferta', 'lo que suele pedirse')}.</strong> Lo que queda por mejorar es la redacción y el formato: puede llegar a ${plan.ceiling}.`, `<strong>Your CV already says everything you have from ${og('this job ad', 'what is usually asked for')}.</strong> What is left to improve is the wording and the format: it can reach ${plan.ceiling}.`)}</p>`}
          ${plan.lack.length ? `<p>${L(`${og('La oferta pide', 'Suele pedirse')} y no tienes: <strong>${esc(names(plan.lack))}</strong>. No se va a añadir a tu CV. Si es importante para el puesto, valóralo antes de inscribirte.`, `${og('The job ad asks for', 'Usually asked for')} and you do not have: <strong>${esc(names(plan.lack))}</strong>. It will not be added to your CV. If it matters for the job, weigh it up before applying.`)}</p>` : ''}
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
          <span>${g.ai.total > g.ai.base ? L(`Con este CV subirías de ${g.ai.base} a ${g.ai.total}.`, `With this CV you would go up from ${g.ai.base} to ${g.ai.total}.`) : g.ai.total === g.ai.base ? L(`Con este CV te quedarías en ${g.ai.total}, igual que ahora.`, `With this CV you would stay at ${g.ai.total}, the same as now.`) : L(`Con este CV bajarías de ${g.ai.base} a ${g.ai.total}.`, `With this CV you would go down from ${g.ai.base} to ${g.ai.total}.`)}</span></p>
        ${invented.length ? `<p class="lie-alert">${L(`<strong>Ojo: aparece algo que marcaste que no tienes.</strong> ${esc(names(invented))}. Quítalo del CV, o corrige tu respuesta en el paso 1 si en realidad sí lo tienes. Sin eso, la nota sería un ${honest}.`, `<strong>Careful: something you said you do not have appears.</strong> ${esc(names(invented))}. Remove it from the CV, or correct your answer in step 1 if you do in fact have it. Without it, the score would be ${honest}.`)}</p>` : ''}
        ${gained.length ? `${L(`<h4>Ahora aparecen</h4>`, `<h4>Now showing</h4>`)}${chips(gained, 'has')}` : ''}
        ${still.length ? `${L(`<h4>Tienes y siguen sin aparecer</h4>`, `<h4>You have them and they still do not appear</h4>`)}${chips(still.map((k) => k.label), 'miss')}<p class="hint">${L(`Díselo a tu IA para que los añada.`, `Tell your AI so it adds them.`)}</p>` : ''}
        ${unanswered ? `<p class="hint">${L(`${og('La oferta pide', unanswered === 1 ? 'Suele pedirse' : 'Suelen pedirse')} ${unanswered === 1 ? '1 cosa más' : `${unanswered} cosas más`} que no has respondido en el paso 1, así que no ${unanswered === 1 ? 'se ha añadido' : 'se han añadido'}. Si tienes alguna, márcala y vuelve a pedirle el CV a la IA.`, `${og('The job ad asks for', 'There ' + (unanswered === 1 ? 'is' : 'are'))} ${unanswered === 1 ? '1 more thing' : `${unanswered} more things`}${og('', ' usually asked for')} that you have not answered in step 1, so ${unanswered === 1 ? 'it was' : 'they were'} not added. If you have any of them, mark them and ask the AI for the CV again.`)}</p>` : ''}
        ${noveltyBlock(g.ai.novelty, answers).html}
        ${g.ai.usedMarkers ? '' : '<p class="hint">' + L('He usado todo el texto que has pegado. Si incluía explicaciones de la IA además del CV, puede que la nota salga algo más alta de la cuenta.', 'I used all the text you pasted. If it included explanations from the AI as well as the CV, the score may come out a little higher than it should.') + '</p>'}
        <div class="guide-download" id="guide-word">${wordStep(version, g, answers, invented.map((k) => k.label))}</div>
      </div>`;
  }

  return `
  <section class="panel guide" aria-labelledby="guide-title">
    <h2 id="guide-title">${L(`Mejóralo en cuatro pasos`, `Improve it in four steps`)}</h2>
    <p class="panel-intro">${L(`No hace falta saber de informática. Sigue el orden y en unos minutos tendrás un CV ${og('adaptado a esta oferta', 'preparado para las ofertas de este puesto')}, listo para descargar y enviar, sin añadir nada que no sea verdad.`, `No computer skills needed. Follow the order and in a few minutes you will have a CV ${og('tailored to this job ad', 'prepared for job ads for this role')}, ready to download and send, without adding anything that is not true.`)}</p>
    <ol class="guide-steps">
      <li class="guide-step${asked.length && plan.pending.length ? '' : ' is-done'}" id="guide-ask">
        <h3>${L(`Marca lo que tienes de verdad`, `Mark what you really have`)}</h3>
        ${asked.length ? `<p>${L(`${og('Esto pide la oferta y tu CV no lo menciona', 'Esto es lo que suelen pedir las ofertas de este puesto y tu CV no menciona')}. Dinos si lo tienes: solo se añadirá lo que marques, y con el nivel que digas. «Algo» significa nivel básico o solo formación.`, `${og('The job ad asks for this and your CV does not mention it', 'This is what job ads for this role usually ask for and your CV does not mention')}. Tell us if you have it: only what you mark will be added, and at the level you say. “A little” means basic level or training only.`)}</p>
        ${asked.some((k) => recalledIds.has(k.id) && answers[k.id]) ? `<p class="notice notice-ok recall-note">${L(`Hemos rellenado ${asked.filter((k) => recalledIds.has(k.id) && answers[k.id]).length === 1 ? '1 respuesta' : `${asked.filter((k) => recalledIds.has(k.id) && answers[k.id]).length} respuestas`} con lo que dijiste en otros análisis. Repásalas y cambia la que aquí no sea verdad.`, `We filled in ${asked.filter((k) => recalledIds.has(k.id) && answers[k.id]).length === 1 ? '1 answer' : `${asked.filter((k) => recalledIds.has(k.id) && answers[k.id]).length} answers`} with what you said in other checks. Go over them and change any that is not true here.`)}</p>` : ''}
        <ul class="asks">${asked.map((k) => askItem(k, answers[k.id], details[k.id], recalledIds.has(k.id))).join('')}</ul>
        ${own ? '<p class="hint">' + L('Cuanto más concretes dónde lo has usado, mejor lo colocará la IA en tu CV. Lo que escribas se guarda solo en este navegador.', 'The more specific you are about where you used it, the better the AI will place it in your CV. What you write is saved only in this browser.') + '</p>' : ''}` : ''}
        ${verdict}
      </li>
      <li class="guide-step${g.copied ? ' is-done' : ''}">
        <h3>${L(`Pide ayuda a una IA`, `Ask an AI for help`)}</h3>
        <p>${L(`Hemos escrito por ti el mensaje que hay que enviarle${built.hasText ? `: lleva tu CV, ${og('la oferta', 'lo que suele pedirse')} y lo que has marcado en el paso anterior` : ''}. Cópialo, abre una IA de chat, pégalo y envíalo. ${askFirst ? 'Te hará unas preguntas: respóndelas con la verdad.' : '<strong>Te devolverá el CV terminado, sin hacerte preguntas y sin nada que rellenar.</strong>'}`, `We have written the message to send it for you${built.hasText ? `: it carries your CV, ${og('the job ad', 'what is usually asked for')} and what you marked in the previous step` : ''}. Copy it, open a chat AI, paste it and send it. ${askFirst ? 'It will ask you a few questions: answer them truthfully.' : '<strong>It will return the finished CV, without asking you questions and with nothing to fill in.</strong>'}`)}</p>
        ${built.hasText ? '' : '<p class="hint">' + L('El texto de tu CV no se guarda, así que en esta versión el mensaje lleva un hueco al final para que lo pegues tú.', 'The text of your CV is not saved, so in this version the message has a gap at the end for you to paste it in.') + '</p>'}
        ${plan.pending.length ? `<p class="hint">${L(`Te ${plan.pending.length === 1 ? 'queda 1 cosa' : `quedan ${plan.pending.length} cosas`} sin responder en el paso 1: ${askFirst ? `la IA te preguntará por ${plan.pending.length === 1 ? 'ella' : 'ellas'} antes de añadir nada` : `la IA no ${plan.pending.length === 1 ? 'la' : 'las'} añadirá. Si tienes alguna, márcala antes de copiar`}.`, `You have ${plan.pending.length === 1 ? '1 thing' : `${plan.pending.length} things`} unanswered in step 1: ${askFirst ? `the AI will ask you about ${plan.pending.length === 1 ? 'it' : 'them'} before adding anything` : `the AI will not add ${plan.pending.length === 1 ? 'it' : 'them'}. If you have any of them, mark them before copying`}.`)}</p>` : ''}
        <div class="guide-actions">
          <button class="btn solid" type="button" data-action="guide-copy">${g.copied ? L('Copiado ✓', 'Copied ✓') : L('Copiar el mensaje', 'Copy the message')}</button>
          ${L(`<span class="guide-open">y ábrela: `, `<span class="guide-open">and open one: `)}<a href="https://chatgpt.com/" target="_blank" rel="noopener">ChatGPT</a><a href="https://claude.ai/new" target="_blank" rel="noopener">Claude</a><a href="https://gemini.google.com/app" target="_blank" rel="noopener">Gemini</a></span>
        </div>
        <p class="hint" id="guide-copied" ${g.copied ? '' : 'hidden'}>${L(`Mensaje copiado. En la IA, toca el recuadro de escribir, elige «Pegar» y envía.`, `Message copied. In the AI, tap the text box, choose “Paste” and send.`)}</p>
        ${askFirstToggle()}
        <p class="hint">${L(`¿Nunca has usado una? Las tres tienen versión gratuita y funcionan igual: un recuadro donde se escribe y un botón de enviar.`, `Never used one? All three have a free version and work the same way: a box to type in and a send button.`)}</p>
      </li>
      <li class="guide-step${g.downloaded ? ' is-done' : ''}" id="guide-paste">
        <h3>${L(`Pega aquí su respuesta y descarga tu CV`, `Paste its reply here and download your CV`)}</h3>
        <p>${L(`Cuando la IA termine, copia su respuesta y pégala aquí tal cual. No hace falta limpiarla: verás la nota que tendría y podrás descargarlo en Word o en PDF.`, `When the AI finishes, copy its reply and paste it here as it is. No need to clean it up: you will see the score it would get and you can download it in Word or as a PDF.`)}</p>
        <label class="sr-only" ${L(`for="ai-text">CV que te ha devuelto tu IA`, `for="ai-text">CV returned by your AI`)}</label>
        <textarea id="ai-text" rows="5" placeholder="${L(`Pega aquí la respuesta de tu IA`, `Paste your AI’s reply here`)}">${esc(aiPaste)}</textarea>
        <p class="error" id="ai-msg" role="alert" hidden></p>
        <div class="guide-actions"><button class="btn solid" type="button" data-action="ai-check">${g.ai ? L('Volver a comprobar', 'Check again') : L('Ver la nota y descargar', 'See the score and download')}</button></div>
        ${result}
      </li>
      <li class="guide-step">
        <h3>${L(`Guárdalo en tu historial <span class="step-opt">opcional</span>`, `Save it in your history <span class="step-opt">optional</span>`)}</h3>
        <p>${L(`Sube el Word que has descargado con ${og('esta misma oferta', 'este mismo puesto')} y quedará registrado cuánto has mejorado respecto a hoy.`, `Upload the Word file you downloaded with ${og('this same job ad', 'this same role')} and it will record how much you have improved since today.`)}</p>
        <div class="guide-actions"><button class="btn" type="button" data-action="guide-upload">${L(`Subir el CV nuevo`, `Upload the new CV`)}</button></div>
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

const REQ_LABEL = { ok: L('Lo cubres', 'Covered'), part: L('En parte', 'Partly'), gap: L('No lo cubres', 'Not covered'), manual: L('Compruébalo tú', 'Check it yourself') };

function requirementStatus(items) {
  const scored = items.filter((k) => !k.neutral);
  if (!scored.length) return 'manual';
  const have = scored.filter((k) => k.found).length;
  return have === scored.length ? 'ok' : have === 0 ? 'gap' : 'part';
}

const ANSWER_TAG = { yes: L('<span class="kw-tag yes">lo tienes: falta decirlo</span>', '<span class="kw-tag yes">you have it: say so</span>'), some: L('<span class="kw-tag">nivel básico: falta decirlo</span>', '<span class="kw-tag">basic level: say so</span>'), no: L('<span class="kw-tag">no lo tienes</span>', '<span class="kw-tag">you do not have it</span>') };

function keywordChip(k, extra = '') {
  const answer = !k.found && !k.neutral ? currentAnswers[k.id] : null;
  const cls = k.neutral ? 'maybe' : k.found ? 'has' : answer === 'no' ? 'lack' : 'miss';
  if (answer) extra += ANSWER_TAG[answer];
  return `
    <li class="kw ${cls}"><span class="kw-label">${esc(k.label)}</span>${extra}
      <button class="kw-x" type="button" data-action="ignore" data-id="${esc(k.id)}" aria-label="${L(`No es relevante: ${esc(k.label)}`, `Not relevant: ${esc(k.label)}`)}" title="${L(`No es relevante para este puesto`, `Not relevant for this job`)}">×</button></li>`;
}

function keywordsPanel(offer, version, scores) {
  const { all, byId, missing, found, skipped } = splitKeywords(offer, version);
  const requirements = version.match.requirements || [];
  const inRequirement = new Set(requirements.flatMap((r) => r.kw));
  const modeTag = (k) => (k.mode === 'must' ? L('<span class="kw-tag must">requisito</span>', '<span class="kw-tag must">required</span>') : k.mode === 'nice' ? L('<span class="kw-tag">valorable</span>', '<span class="kw-tag">nice to have</span>') : '');
  const listOnly = (k) => (!k.inContext && needsContext(k) ? L('<span class="kw-tag">solo en lista</span>', '<span class="kw-tag">only in a list</span>') : '');
  if (all.length === 0 && requirements.length === 0) {
    return `<p class="meta">${og(L('No he encontrado requisitos ni palabras clave en la oferta. Comprueba que has pegado el texto completo.', 'I found no requirements or keywords in the job ad. Check that you pasted the full text.'), L('No he reconocido nada concreto en la lista del puesto. Escribe lo que suele pedirse, una cosa por línea.', 'I recognised nothing specific in the list for the role. Write what is usually asked for, one item per line.'))}</p>`;
  }

  const requirementItem = (text, mode, items, isRequirement, hadKeywords = false) => {
    const status = requirementStatus(items);
    const notes = items.filter((k) => k.note).map((k) => `<p class="req-note">${esc(noteText(k.note))}</p>`).join('');
    return `
      <li class="req req-${status}">
        <p class="req-head"><span class="req-flag">${REQ_LABEL[status]}</span>${mode === 'nice' ? L('<span class="kw-tag">valorable</span>', '<span class="kw-tag">nice to have</span>') : ''}</p>
        <p class="req-text">${esc(text)}</p>
        ${items.length ? `<ul class="kws">${items.map((k) => keywordChip(k, k.found ? listOnly(k) : '')).join('')}</ul>` : ''}
        ${notes}
        ${status === 'manual' && isRequirement ? `<p class="req-note">${hadKeywords && !items.length ? L('Has descartado lo que se reconoció en este requisito, así que ya no cuenta.', 'You dismissed what was recognised in this requirement, so it no longer counts.') : L('No he reconocido aquí ninguna habilidad concreta. Compáralo tú con tu CV; el primer prompt le pide a tu IA que lo revise.', 'I recognised no specific skill here. Compare it with your CV yourself; the first prompt asks your AI to review it.')}</p>` : ''}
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
      ? L(`${og('La oferta tiene', 'La lista del puesto tiene')} <strong>${requirements.length} ${requirements.length === 1 ? 'requisito' : 'requisitos'}</strong>: cubres ${counts.ok} del todo, ${counts.part} en parte y ${counts.gap} no${counts.manual ? `; ${counts.manual} ${counts.manual === 1 ? 'lo tienes' : 'los tienes'} que comprobar tú` : ''}. `,
        `${og('The job ad has', 'The list for the role has')} <strong>${requirements.length} ${requirements.length === 1 ? 'requirement' : 'requirements'}</strong>: you cover ${counts.ok} fully, ${counts.part} partly and ${counts.gap} not at all${counts.manual ? `; ${counts.manual} you need to check yourself` : ''}. `)
      : ''}${L(`En total, tu CV contiene ${scores.found} de las ${scores.keywords} cosas concretas que pide (cobertura ponderada del ${scores.coverage} %).`, `In total, your CV contains ${scores.found} of the ${scores.keywords} specific things asked for (weighted coverage of ${scores.coverage}%).`)}</p>
    ${requirements.length ? `<div class="kw-group">${L(`<h3>${og('Requisitos de la oferta', 'Lo que suele pedirse')}</h3>`, `<h3>${og('Job ad requirements', 'What is usually asked for')}</h3>`)}
      <p class="hint">${L(`Si algo marcado no es un requisito real, pulsa × y dejará de contar.`, `If something marked is not a real requirement, press × and it will stop counting.`)}</p>
      <ul class="reqs">${reqItems.join('')}</ul></div>` : ''}
    ${sentenceItems.length ? `<div class="kw-group"><h3>${requirements.length ? L('En la descripción del puesto', 'In the job description') : og(L('Lo que pide la oferta', 'What the job ad asks for'), L('Lo que suele pedirse', 'What is usually asked for'))}</h3>
      <p class="hint">${og(L('Frases de la oferta que mencionan algo concreto, fuera de la lista de requisitos.', 'Sentences in the job ad that mention something specific, outside the list of requirements.'), L('Frases de la lista que mencionan algo concreto.', 'Sentences in the list that mention something specific.'))}</p>
      <ul class="reqs">${sentenceItems.join('')}</ul></div>` : ''}
    ${loose.length ? `<div class="kw-group"><h3>${sentenceItems.length || requirements.length ? L('Otras palabras clave', 'Other keywords') : og(L('Palabras clave de la oferta', 'Job ad keywords'), L('Palabras clave del puesto', 'Keywords for the role'))}</h3>
      <ul class="kws">${loose.map((k) => keywordChip(k, k.found ? listOnly(k) : modeTag(k))).join('')}</ul></div>` : ''}
    ${skipped.length ? `<div class="kw-group">${L(`<h3>Descartadas</h3>`, `<h3>Dismissed</h3>`)}
      <ul class="kws">${skipped.map((k) => `<li class="kw off"><span class="kw-label">${esc(k.label)}</span>
        <button class="kw-x" type="button" data-action="restore" data-id="${esc(k.id)}" ${L(`aria-label="Volver a contar: ${esc(k.label)}" title="Volver a contar"`, `aria-label="Count again: ${esc(k.label)}" title="Count again"`)}>↺</button></li>`).join('')}</ul></div>` : ''}
    <p class="feedback">${L(`¿Ves algo mal leído en ${og('esta oferta', 'esta lista')}? <a href="${esc(feedbackUrl(offer, version))}" target="_blank" rel="noopener">Avisa del error</a>. Se abre GitHub con el aviso ya escrito para que lo revises antes de enviarlo (hace falta una cuenta). El aviso es público y no incluye tu CV.`, `See something misread in ${og('this job ad', 'this list')}? <a href="${esc(feedbackUrl(offer, version))}" target="_blank" rel="noopener">Report the error</a>. GitHub opens with the report already written so you can review it before sending (an account is needed). The report is public and does not include your CV.`)}</p>`;
}

/** Enlace a un aviso de GitHub ya rellenado con lo que se ha leído de la oferta (nunca del CV). */
function feedbackUrl(offer, version) {
  const cut = (text, n) => (text.length > n ? text.slice(0, n - 1) + '…' : text);
  const byId = new Map(version.match.keywords.map((k) => [k.id, k]));
  const dismissed = offer.ignored.map((id) => byId.get(id)).filter(Boolean);
  const requirements = version.match.requirements || [];
  const lines = [
    L('**Qué está mal** (cuéntalo con tus palabras):', '**What is wrong** (describe it in your own words):'), '', '', '---',
    L(`Lo que sigue lo ha rellenado la página. Revísalo antes de enviar: sale de ${offer.generic ? 'la lista del puesto' : 'la oferta'}, no de tu CV.`, `What follows was filled in by the page. Review it before sending: it comes from ${offer.generic ? 'the list for the role' : 'the job ad'}, not from your CV.`), '',
    L(`Puesto: ${offer.title}`, `Role: ${offer.title}`), L(`Versión del motor: ${version.engine}`, `Engine version: ${version.engine} (English)`), '',
  ];
  if (dismissed.length) lines.push(L('Palabras que he descartado con ×:', 'Words I dismissed with ×:'), ...dismissed.map((k) => `- ${k.label}${k.where ? ` — «${cut(k.where, 140)}»` : ''}`), '');
  if (requirements.length) {
    lines.push(L('Cómo se han leído los requisitos:', 'How the requirements were read:'));
    for (const r of requirements.slice(0, 12)) {
      const labels = r.kw.map((id) => byId.get(id)).filter(Boolean).map((k) => k.label);
      lines.push(`- «${cut(r.text, 140)}» → ${labels.length ? labels.join(', ') : L('nada reconocido', 'nothing recognised')}`);
    }
  }
  const params = new URLSearchParams({ title: `${offer.generic ? L('Lista del puesto', 'List for the role') : L('Lectura de la oferta', 'Job ad reading')}: ${cut(offer.title, 80)}`, body: cut(lines.join('\n'), 5000) });
  return `https://github.com/palaciomemoriacodigo/ats-cv-checker/issues/new?${params}`;
}

// --- Tu CV por dentro ---------------------------------------------------------------------

const SECTION_NAME = {
  experience: L('Experiencia', 'Experience'), education: L('Formación', 'Education'), skills: L('Habilidades', 'Skills'), summary: L('Perfil', 'Summary'), languages: L('Idiomas', 'Languages'),
  certifications: L('Cursos y certificaciones', 'Courses and certifications'), projects: L('Proyectos', 'Projects'), other: L('Otros datos', 'Other details'),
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
    <p class="panel-intro">${L(`Este es el texto que un sistema de selección saca de tu archivo, en el orden en que lo lee. <strong>Puedes escribir encima</strong> para probar cambios: la nota se recalcula al momento, sin volver a subir nada.`, `This is the text a screening system gets out of your file, in the order it reads it. <strong>You can type over it</strong> to try changes: the score is recalculated instantly, without uploading anything again.`)}</p>
    ${notice ? `<p class="notice notice-ok">${esc(notice)}</p>` : ''}
    ${meta.columns ? '<p class="notice">' + L('Tu PDF tiene columnas. Aquí ves el orden en que se lee: primero toda la columna izquierda y luego la derecha. Muchos sistemas lo mezclan línea a línea.', 'Your PDF has columns. Here you see the order it is read in: first the whole left column and then the right one. Many systems mix them line by line.') + '</p>' : ''}
    <div class="cv-strip" id="cv-strip"></div>
    <div class="cv-layout" aria-live="off">
      <div class="cv-main">
        <p class="cv-structure" id="cv-structure"></p>
        <p class="cv-legend">${L(`<span class="lg lg-k">${og('palabra clave de la oferta', 'palabra clave del puesto')}</span><span class="lg lg-c">adjetivo genérico</span><span class="lg lg-b">texto sin completar</span><span class="lg lg-w">frase mejorable</span><span class="lg lg-h">sección reconocida</span>`, `<span class="lg lg-k">${og('job ad keyword', 'keyword for the role')}</span><span class="lg lg-c">generic adjective</span><span class="lg lg-b">unfilled text</span><span class="lg lg-w">sentence to improve</span><span class="lg lg-h">recognised section</span>`)}</p>
        <div class="cv-editor">
          <div class="cv-backdrop" id="cv-backdrop" aria-hidden="true"></div>
          <textarea class="cv-text" id="cv-text" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="${L(`Texto de tu CV. Puedes editarlo para probar cambios.`, `Text of your CV. You can edit it to try changes.`)}"
            placeholder="${L(`El texto de tu CV no se guarda. Pégalo aquí para verlo por dentro y probar cambios, o vuelve a subir el archivo.`, `The text of your CV is not saved. Paste it here to see inside it and try changes, or upload the file again.`)}">${esc(draft.text)}</textarea>
        </div>
      </div>
      <aside class="cv-side">
        <div class="cv-live" id="cv-live"></div>
        <div class="cv-doc">
          <h4>${L(`Llévatelo en un documento`, `Take it away as a document`)}</h4>
          <p class="hint">${L(`Descarga este texto en Word o en PDF, con una sola columna y sin tablas ni imágenes, listo para un ATS. `, `Download this text in Word or as a PDF, in a single column with no tables or images, ready for an ATS. `)}<span id="cv-clean"></span></p>
          <div class="live-actions"><button class="btn" type="button" id="cv-docx" ${L(`data-action="cv-docx">Descargar en Word</button>`, `data-action="cv-docx">Download in Word</button>`)}
          <button class="btn" type="button" id="cv-pdf" data-action="cv-pdf">${L(`Descargar en PDF`, `Download as a PDF`)}</button></div>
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
  const tag = line.heading ? `<span class="ln-tag${odd ? ' odd' : ''}">${odd ? L('Título no estándar', 'Non-standard heading') : L(`Sección: ${SECTION_NAME[line.heading]}`, `Section: ${SECTION_NAME[line.heading]}`)}</span>` : '';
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
  $('cv-pdf').disabled = !draft.text.trim();
  if (!draft.text.trim()) {
    $('cv-clean').textContent = '';
    backdrop.innerHTML = '';
    structure.innerHTML = '';
    strip.innerHTML = '';
    live.innerHTML = L('<h3 class="live-label">Banco de pruebas</h3><p class="hint">Cuando haya texto, aquí verás la nota que tendría y qué le falta.</p>', '<h3 class="live-label">Test bench</h3><p class="hint">Once there is text, you will see here the score it would get and what it lacks.</p>');
    return;
  }

  const lines = draft.text.split('\n');
  const meta = { kind: version.kind || 'txt', pages: null, columns: false, images: 0, tables: 0, oddChars: 0, ...(version.meta || {}), fileName: version.fileName };
  const report = analyze({ lines, meta, jdText: offer.jdText, title: offer.title, dict: dictLoaded, generic: Boolean(offer.generic) });
  const scores = computeScores(report, offer.ignored);
  // Lo que valdría este mismo texto en un documento sin los problemas de formato del archivo.
  const clean = computeScores(analyze({ lines, meta: { kind: 'docx', pages: null, columns: false, images: 0, tables: 0, oddChars: 0 }, jdText: offer.jdText, title: offer.title, dict: dictLoaded, generic: Boolean(offer.generic) }), offer.ignored);
  $('cv-clean').textContent = clean.total > scores.total ? L(`Tu archivo pierde puntos por su formato: en este documento limpio el texto tendría un ${clean.total}.`, `Your file loses points because of its format: in this clean document the text would score ${clean.total}.`) : '';
  const notes = annotateCv({ lines, keywords: report.match.keywords, dict: dictLoaded, ignored: offer.ignored });
  backdrop.innerHTML = notes.lines.map(cvLineHtml).join('');

  const st = notes.structure;
  const has = (ok, label) => `<span class="st ${ok ? 'ok' : 'no'}">${label}</span>`;
  structure.innerHTML = L('Reconoce: ', 'Recognises: ') + [
    has(st.email, 'email'), has(st.phone, L('teléfono', 'phone')), has(st.sections.includes('experience'), L('experiencia', 'experience')),
    has(st.sections.includes('education'), L('formación', 'education')), has(st.sections.includes('skills'), L('habilidades', 'skills')),
    has(st.dateRanges > 0, st.dateRanges === 1 ? L('1 periodo con fechas', '1 dated period') : L(`${st.dateRanges} periodos con fechas`, `${st.dateRanges} dated periods`)),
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

  strip.innerHTML = `${L(`<span>Nota con este texto</span>`, `<span>Score with this text</span>`)}<strong>${scores.total}</strong>${delta('total')}`;
  live.innerHTML = `
    ${L(`<h3 class="live-label">Nota con este texto</h3>`, `<h3 class="live-label">Score with this text</h3>`)}
    <p class="live-score"><span class="score-num ink-${tone(scores.total)}">${scores.total}</span>${delta('total')}</p>
    <p class="live-vs">${!edited ? L('Es el texto de tu archivo, sin cambios.', 'This is the text of your file, unchanged.') : comparable ? L(`Tu archivo tiene un ${base.total}.`, `Your file scores ${base.total}.`) : L('Esta versión se analizó con un motor anterior, así que no se compara.', 'This version was checked with an earlier engine, so it is not compared.')}</p>
    <dl class="live-subs">
      <div>${L(`<dt>Legibilidad</dt>`, `<dt>Readability</dt>`)}<dd>${scores.leg}${delta('leg')}</dd></div>
      <div>${L(`<dt>Encaje</dt>`, `<dt>Match</dt>`)}<dd>${scores.match}${delta('match')}</dd></div>
      <div>${L(`<dt>Contenido</dt>`, `<dt>Content</dt>`)}<dd>${scores.qual}${delta('qual')}</dd></div>
    </dl>
    ${cmp && cmp.gained.length ? `${L(`<h4>Ahora aparecen</h4>`, `<h4>Now showing</h4>`)}${chips(cmp.gained, 'has')}` : ''}
    ${cmp && cmp.lost.length ? `${L(`<h4>Han dejado de aparecer</h4>`, `<h4>No longer showing</h4>`)}${chips(cmp.lost, 'miss')}` : ''}
    ${notes.blanks.length ? `<div class="blanks"><h4>${notes.blanks.length === 1 ? L('1 texto sin completar', '1 unfilled text') : L(`${notes.blanks.length} textos sin completar`, `${notes.blanks.length} unfilled texts`)}</h4>
      <p class="hint">${L(`Escribe el dato real en su lugar o bórralo.`, `Write the real fact in its place or delete it.`)}</p>
      <ul class="live-weak">${notes.blanks.slice(0, 8).map((b) => `
        <li><button type="button" data-action="cv-jump" data-from="${b.line}" data-to="${b.line}" data-start="${b.start}" data-end="${b.end}"><span class="weak-text">${esc(b.text)}</span></button></li>`).join('')}</ul></div>` : ''}
    ${edited ? noveltyBlock(noveltiesOf(draft, lines, dictLoaded), answers, 5).html : ''}
    ${invented.length ? `<p class="lie-alert">${L(`<strong>Aparece algo que marcaste que no tienes:</strong> ${esc(invented.map((k) => k.label).join(', '))}. Quítalo, o corrige tu respuesta en la guía si sí lo tienes.`, `<strong>Something you said you do not have appears:</strong> ${esc(invented.map((k) => k.label).join(', '))}. Remove it, or correct your answer in the guide if you do have it.`)}</p>` : ''}
    ${missing.length ? `${L(`<h4>Faltan por reflejar</h4>`, `<h4>Still to reflect</h4>`)}${chips(missing.slice(0, 12).map((k) => k.label), 'miss')}<p class="hint">${L(`Añade solo lo que tengas de verdad.`, `Add only what you really have.`)}</p>` : '' + L('<h4>No falta nada de lo que tienes</h4>', '<h4>Nothing you have is missing</h4>') + ''}
    ${notes.weak.length ? `<div class="live-weak-wrap">${L(`<h4>Frases mejorables</h4>`, `<h4>Sentences to improve</h4>`)}
      <ul class="live-weak">${notes.weak.slice(0, 6).map((w) => `
        <li><button type="button" data-action="cv-jump" data-from="${w.lines[0]}" data-to="${w.lines[w.lines.length - 1]}">
          <span class="weak-text">${esc(w.text.length > 60 ? w.text.slice(0, 58) + '…' : w.text)}</span>
          <span class="weak-why">${esc(w.reasons.join(', '))}</span></button></li>`).join('')}</ul>
      ${notes.weak.length > 6 ? `<p class="hint">${L(`Y ${notes.weak.length - 6} más, marcadas en naranja en el texto.`, `And ${notes.weak.length - 6} more, marked in orange in the text.`)}</p>` : ''}</div>` : ''}
    <div class="live-actions">
      <button class="btn small" type="button" ${L(`data-action="cv-copy">Copiar texto</button>`, `data-action="cv-copy">Copy text</button>`)}
      <button class="btn small" type="button" data-action="cv-reset" ${edited && draft.original ? '' : 'disabled'}${L(`>Deshacer cambios</button>`, `>Undo changes</button>`)}
      <button class="btn small" type="button" data-action="cv-clear">${L(`Vaciar para pegar otro`, `Clear to paste another`)}</button>
    </div>
    <p class="hint">${L(`Esto es un banco de pruebas: tu archivo no cambia y lo que escribas aquí no se guarda. Cuando te convenza, lleva los cambios a tu documento y súbelo como nueva versión.`, `This is a test bench: your file does not change and what you type here is not saved. When you are happy with it, take the changes to your document and upload it as a new version.`)}</p>`;
  const word = $('guide-word');
  if (word) word.innerHTML = wordStep(version, guideFor(version.id), answers, invented.map((k) => k.label));
}

function checksColumn(title, score, checks) {
  const label = { warn: L('Mejorable', 'Could be better'), fail: L('Problema', 'Problem') };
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
          ${c.max ? `<p class="check-points">${L(`${decimal(c.points)} de ${c.max} puntos`, `${c.points} of ${c.max} points`)}</p>` : `<p class="check-points">${L(`${decimal(c.points)} puntos`, `${c.points} points`)}</p>`}
        </li>`).join('')}</ul>` : '<p class="meta">' + L('Nada que corregir aquí.', 'Nothing to fix here.') + '</p>'}
      ${passed.length ? `<details class="passed"><summary>${passed.length} ${passed.length === 1 ? L('comprobación correcta', 'check passed') : L('comprobaciones correctas', 'checks passed')}</summary>
        <ul>${passed.map((c) => `<li>${esc(c.title)}</li>`).join('')}</ul></details>` : ''}
    </div>`;
}

function reviewPanel(version, scores) {
  return `<div class="review">
    ${checksColumn(L('Legibilidad', 'Readability'), scores.leg, version.leg.checks)}
    ${version.readable ? checksColumn(L('Contenido', 'Content'), scores.qual, version.qual.checks) : ''}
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
      <div class="prompt-box">
        <details class="prompt"${i === 0 ? ' open' : ''}>
          <summary><span class="prompt-title">${esc(p.title)}</span><span class="prompt-why">${esc(p.why)}</span></summary>
          <pre tabindex="0" role="region" aria-label="${L(`Texto del mensaje: ${esc(p.title)}`, `Message text: ${esc(p.title)}`)}">${esc(p.text)}</pre>
        </details>
        <button class="btn small prompt-copy" type="button" data-action="copy" data-index="${i}" ${L(`aria-label="Copiar el mensaje: ${esc(p.title)}">Copiar</button>`, `aria-label="Copy the message: ${esc(p.title)}">Copy</button>`)}
      </div>`;
}

function promptsPanel({ prompts, manual, hasText }) {
  currentPrompts = prompts;
  return `
    <p class="panel-intro">${L(`Mensajes ya escritos (lo que se suele llamar «prompts») para pegar en ChatGPT, Claude, Gemini o la IA que uses. Parten de lo que se ha detectado en tu CV y ${askFirst ? 'le piden que te pregunte antes de inventar nada' : 'le piden que responda sin hacerte preguntas y que, si le falta un dato, escriba sin él en lugar de inventarlo o dejar un hueco'}. El primero es el mismo de la guía de arriba.`, `Ready-written messages (what are usually called “prompts”) to paste into ChatGPT, Claude, Gemini or whichever AI you use. They start from what was detected in your CV and ${askFirst ? 'ask it to check with you before inventing anything' : 'ask it to reply without asking you questions and, if a fact is missing, to write without it instead of inventing it or leaving a gap'}. The first one is the same as in the guide above.`)}</p>
    ${askFirstToggle()}
    <label class="toggle"><input type="checkbox" id="include-text" ${includeText ? 'checked' : ''}>
      ${L(`<span>Incluir ${og('el texto de la oferta', 'la lista del puesto')} y mi CV dentro del prompt</span>`, `<span>Include ${og('the text of the job ad', 'the list for the role')} and my CV inside the prompt</span>`)}</label>
    ${includeText && !hasText ? '<p class="hint">' + L('El texto de tu CV no se guarda, así que en esta versión los prompts llevan un hueco para que lo pegues tú.', 'The text of your CV is not saved, so in this version the prompts have a gap for you to paste it in.') + '</p>' : ''}
    ${prompts.map((p, i) => (p.group === 'after' ? '' : promptHtml(p, i))).join('')}
    <p class="hint">${L(`Cuando tu IA te devuelva el CV, pégalo en el paso 3 de la guía de arriba para ver su nota.`, `When your AI returns the CV, paste it in step 3 of the guide above to see its score.`)}</p>
    <div class="after-cv">
      ${L(`<h3>Cuando ya tengas el CV</h3>`, `<h3>Once you have the CV</h3>`)}
      <p class="hint">${L(`Dos prompts más para el resto de la candidatura.`, `Two more prompts for the rest of the application.`)}</p>
      ${prompts.map((p, i) => (p.group === 'after' ? promptHtml(p, i) : '')).join('')}
    </div>
    ${manual.length ? `<div class="manual">${L(`<h3>Lo que tienes que arreglar tú en el archivo</h3>`, `<h3>What you need to fix yourself in the file</h3>`)}
      <p class="hint">${L(`Son problemas de formato: una IA de chat no puede corregirlos por ti.`, `These are format problems: a chat AI cannot fix them for you.`)}</p>
      <ul>${manual.map((m) => `<li><strong>${esc(m.title)}.</strong> ${esc(m.detail)}</li>`).join('')}</ul></div>` : ''}`;
}

function chart(totals) {
  const w = 600, h = 130, padX = 26, padTop = 22, padBottom = 22;
  const x = (i) => padX + (i * (w - 2 * padX)) / (totals.length - 1);
  const y = (v) => padTop + ((100 - v) * (h - padTop - padBottom)) / 100;
  const points = totals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `
  <div class="chart" role="img" aria-label="${L(`Evolución de la puntuación total: ${totals.join(', ')}`, `Total score over time: ${totals.join(', ')}`)}">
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
      <td class="actions">${isCurrent ? `<span class="meta">${L('En pantalla', 'On screen')}</span>` : `<button class="btn small" type="button" data-action="view" data-id="${esc(v.id)}">${L('Ver', 'View')}</button>`}
        <button class="btn small quiet" type="button" data-action="delete-version" data-id="${esc(v.id)}" ${L(`aria-label="Eliminar versión ${i + 1}" title="Eliminar versión ${i + 1}"`, `aria-label="Delete version ${i + 1}" title="Delete version ${i + 1}"`)}>×</button></td></tr>`;
  });
  return `
    <p class="panel-intro">${L(`Versiones de tu CV analizadas ${og('contra la oferta', 'para el puesto')} «${esc(offer.title)}».`, `Versions of your CV checked ${og('against the job ad', 'for the role')} “${esc(offer.title)}”.`)}</p>
    ${offer.versions.length > 1 ? chart(scores.map((s) => s.total)) : `<p class="hint">${L(`Cuando mejores tu CV, vuelve a subirlo con ${og('esta misma oferta seleccionada', 'este mismo puesto seleccionado')} y verás aquí la evolución.`, `When you improve your CV, upload it again with ${og('this same job ad selected', 'this same role selected')} and you will see the progress here.`)}</p>`}
    <div class="table-scroll"><table>
      <thead><tr>${L(`<th>Versión</th><th>Archivo</th><th class="num">Total</th><th class="num opt">Legibilidad</th><th class="num opt">Encaje</th><th class="num opt">Contenido</th><th><span class="sr-only">Acciones</span></th>`, `<th>Version</th><th>File</th><th class="num">Total</th><th class="num opt">Readability</th><th class="num opt">Match</th><th class="num opt">Content</th><th><span class="sr-only">Actions</span></th>`)}</tr></thead>
      <tbody>${rows.reverse().join('')}</tbody>
    </table></div>
    <p class="hint">${L(`Este historial vive solo en este navegador. Para conservarlo o verlo en otro dispositivo, <a href="#datos">guarda una copia</a>.`, `This history lives only in this browser. To keep it or see it on another device, <a href="#datos">save a backup</a>.`)}</p>
    <p class="panel-foot"><button class="btn link danger" type="button" data-action="delete-offer">${og(L('Eliminar esta oferta y su historial', 'Delete this job ad and its history'), L('Eliminar este puesto y su historial', 'Delete this role and its history'))}</button></p>`;
}

function renderResults() {
  renderBoard();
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
    version.readable ? ['kw', L('Requisitos', 'Requirements'), missing ? L(`faltan ${missing}`, `${missing} missing`) : L('todo cubierto', 'all covered')] : null,
    ['cv', L('Tu CV por dentro', 'Inside your CV'), L('edita y prueba', 'edit and try')],
    ['review', L('Revisión', 'Review'), issues ? L(`${issues} ${issues === 1 ? 'aviso' : 'avisos'}`, `${issues} ${issues === 1 ? 'issue' : 'issues'}`) : L('sin avisos', 'no issues')],
    ['prompts', L('Mensajes para tu IA', 'Messages for your AI'), L(`${built.prompts.length} para copiar`, `${built.prompts.length} to copy`)],
    ['history', L('Historial', 'History'), `${offer.versions.length} ${offer.versions.length === 1 ? L('versión', 'version') : L('versiones', 'versions')}`],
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
    '<h2 class="detail-title">' + L('El detalle, por si quieres verlo</h2>', 'The detail, in case you want to see it</h2>') + '' +
    `<div class="tabs" role="tablist" ${L(`aria-label="Detalle del análisis"`, `aria-label="Check details"`)}>${tabs.map(([id, name, count]) => `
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

/** Descarga el CV en Word o en PDF y devuelve el nombre del archivo. */
function saveCv(lines, title, asPdf) {
  const { bytes, fileName } = asPdf ? buildCvPdf(lines, title) : buildCvDocx(lines, title);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes], { type: asPdf ? PDF_MIME : DOCX_MIME }));
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return fileName;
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
    target.textContent = ok ? L('Copiado ✓', 'Copied ✓') : L('No se pudo copiar', 'Could not copy');
    setTimeout(() => { target.textContent = L('Copiar', 'Copy'); }, 1800);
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
    target.textContent = ok ? L('Copiado ✓', 'Copied ✓') : L('No se pudo copiar', 'Could not copy');
    setTimeout(() => { target.textContent = L('Copiar texto', 'Copy text'); }, 1800);
    return;
  }
  if (action === 'cv-clear') {
    const area = $('cv-text');
    area.value = '';
    refreshCv();
    area.focus();
    return;
  }
  if (action === 'cv-docx' || action === 'cv-pdf') {
    const fileName = saveCv($('cv-text').value.split('\n'), offer.title, action === 'cv-pdf');
    const msg = $('cv-doc-msg');
    msg.hidden = false;
    msg.textContent = action === 'cv-pdf'
      ? L(`Descargado como «${fileName}». Si quieres confirmar la nota, súbelo aquí como nueva versión.`, `Downloaded as “${fileName}”. If you want to confirm the score, upload it here as a new version.`)
      : L(`Descargado como «${fileName}». Ábrelo con Word o Google Docs para revisar cómo queda y, cuando esté a tu gusto, súbelo aquí como nueva versión para confirmar la nota.`, `Downloaded as “${fileName}”. Open it with Word or Google Docs to check how it looks and, when you are happy with it, upload it here as a new version to confirm the score.`);
    return;
  }
  if (action === 'leave-example') return leaveExample();
  if (action === 'print') return printReport(offer);
  if (action === 'answer') {
    const { value } = target.dataset;
    if (offer.answers[id] === value) delete offer.answers[id];
    else offer.answers[id] = value;
    // Una respuesta tocada a mano deja de ser «recordada».
    if (offer.recalled) offer.recalled = offer.recalled.filter((r) => r !== id);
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
    target.textContent = ok ? L('Copiado ✓', 'Copied ✓') : L('No se pudo copiar', 'Could not copy');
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
      msg.textContent = L('Pega el CV completo que te ha devuelto tu IA: aquí hay muy poco texto para analizar.', 'Paste the whole CV your AI returned: there is too little text here to check.');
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
    cvNotice = L(`Este es el CV que te ha devuelto tu IA. Puedes retocarlo aquí antes de descargarlo.${holes ? ' Lo que ha dejado entre corchetes sin completar está marcado en amarillo: toca cada uno en la lista de la derecha y escribe el dato real, o bórralo.' : ' Revisa que no haya inventado nada.'}`, `This is the CV your AI returned. You can touch it up here before downloading it.${holes ? ' What it left unfilled in square brackets is marked in yellow: tap each one in the list on the right and write the real fact, or delete it.' : ' Check that it has not invented anything.'}`);
    activeTab = 'cv';
    renderResults();
    $('tab-cv').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (action === 'guide-docx' || action === 'guide-pdf') {
    const version = offer.versions.find((v) => v.id === view.versionId);
    const fileName = saveCv(draftFor(version).text.split('\n'), offer.title, action === 'guide-pdf');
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
    if (!confirm(L('¿Eliminar esta versión del historial?', 'Delete this version from the history?'))) return;
    store.removeVersion(offer, id);
    if (offer.versions.length === 0) store.removeOffer(state, offer.id);
    if (view.versionId === id) view.versionId = null;
  } else if (action === 'delete-offer') {
    if (!confirm(L(`¿Eliminar ${offer.generic ? 'el puesto' : 'la oferta'} «${offer.title}» y todas sus versiones?`, `Delete the ${offer.generic ? 'role' : 'job ad'} “${offer.title}” and all its versions?`))) return;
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
    ? L(`Ahora mismo tienes ${offers === 1 ? 'guardada 1 oferta' : `guardadas ${offers} ofertas`} y ${versions} ${versions === 1 ? 'versión' : 'versiones'} de tu CV en este navegador.`, `Right now you have ${offers === 1 ? '1 job ad' : `${offers} job ads`} and ${versions} ${versions === 1 ? 'version' : 'versions'} of your CV saved in this browser.`)
    : L('Ahora mismo no tienes nada guardado en este navegador. Cuando analices tu primer CV, aparecerá aquí.', 'Right now you have nothing saved in this browser. When you check your first CV, it will appear here.');
  els.exportBtn.disabled = offers === 0;
  renderBoard();
}

/** «Tus ofertas»: todo lo guardado de un vistazo, con la última nota y en qué punto está cada candidatura. */
function renderBoard() {
  const offers = ownOffers().filter((o) => o.versions.length);
  els.board.hidden = offers.length === 0;
  if (!offers.length) {
    els.board.innerHTML = '';
    return;
  }
  const counts = store.STATUSES.slice(1)
    .map(([id, es, en]) => [offers.filter((o) => o.status === id).length, L(es, en).toLowerCase()])
    .filter(([n]) => n);
  const rows = offers.map((o) => {
    const last = o.versions[o.versions.length - 1];
    const total = computeScores(last, o.ignored).total;
    const gain = o.versions.length > 1 ? total - computeScores(o.versions[0], o.ignored).total : 0;
    const facts = [
      `${o.versions.length} ${o.versions.length === 1 ? L('versión', 'version') : L('versiones', 'versions')}`,
      L(`última, ${fmtDate(last.date).split(',')[0]}`, `latest, ${fmtDate(last.date).split(',')[0]}`),
      gain ? L(`${gain > 0 ? '+' : '−'}${Math.abs(gain)} desde la primera`, `${gain > 0 ? '+' : '−'}${Math.abs(gain)} since the first`) : '',
    ].filter(Boolean).join(' · ');
    return `<li class="board-row${o.id === view.offerId ? ' is-open' : ''}">
      <span class="board-score ink-${tone(total)}" aria-label="${L(`Última nota: ${total} sobre 100`, `Latest score: ${total} out of 100`)}">${total}</span>
      <div class="board-main"><p class="board-title">${esc(o.title || L('Sin nombre', 'Untitled'))}${o.generic ? `<span class="kw-tag">${L('puesto en general', 'role in general')}</span>` : ''}</p><p class="meta">${facts}</p></div>
      ${o.generic ? '' : `<select class="board-status" data-offer="${esc(o.id)}" aria-label="${L(`Estado de la candidatura a ${esc(o.title)}`, `Status of the application for ${esc(o.title)}`)}">${store.STATUSES.map(([id, es, en]) => `<option value="${id}"${(o.status || '') === id ? ' selected' : ''}>${L(es, en)}</option>`).join('')}</select>`}
      <button class="btn small" type="button" ${L(`data-open="${esc(o.id)}">Abrir</button>`, `data-open="${esc(o.id)}">Open</button>`)}
    </li>`;
  });
  els.board.innerHTML = `${L(`<h3>Tus ofertas</h3>`, `<h3>Your job ads</h3>`)}
    <p class="meta">${counts.length ? L(`De ${offers.length}: ${counts.map(([n, label]) => `${n} ${label}`).join(', ')}.`, `Out of ${offers.length}: ${counts.map(([n, label]) => `${n} ${label}`).join(', ')}.`) : L('Apunta en qué punto está cada candidatura para no perder la cuenta.', 'Note where each application stands so you do not lose track.')}</p>
    <ul class="board">${rows.join('')}</ul>`;
}

function openOffer(id) {
  const offer = state.offers.find((o) => o.id === id);
  if (!offer) return;
  view = { offerId: offer.id, versionId: null };
  els.offerSelect.value = offer.id;
  showError('');
  syncOfferFields();
  renderResults();
  renderBoard();
  els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function showDataMessage(text, isError = false) {
  els.dataMessage.hidden = !text;
  els.dataMessage.textContent = text || '';
  els.dataMessage.classList.toggle('is-error', isError);
}

function exportData() {
  const fileName = `ats-cv-checker-${L('copia', 'backup')}-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([store.exportState({ ...state, offers: ownOffers() })], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  showDataMessage(L(`Copia descargada. Búscala en tu carpeta de Descargas con el nombre «${fileName}» y guárdala en un sitio seguro.`, `Backup downloaded. Look for it in your Downloads folder under the name “${fileName}” and keep it somewhere safe.`));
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
      L(`Copia recuperada: ${count} ${count === 1 ? 'oferta' : 'ofertas'}`, `Backup restored: ${count} ${count === 1 ? 'job ad' : 'job ads'}`) +
        (replaced ? L(` (${replaced} ya ${replaced === 1 ? 'estaba' : 'estaban'} aquí y se ${replaced === 1 ? 'ha' : 'han'} actualizado)`, ` (${replaced} ${replaced === 1 ? 'was' : 'were'} already here and ${replaced === 1 ? 'has' : 'have'} been updated)`) : '') +
        L(`. ${count === 1 ? 'La tienes' : 'Las tienes'} en «Guardado en este navegador», al principio de la página.`, `. You will find ${count === 1 ? 'it' : 'them'} under “Saved in this browser”, at the top of the page.`) +
        (saved ? '' : L(' Aviso: este navegador no permite guardar, así que se perderán al cerrar la pestaña.', ' Note: this browser does not allow saving, so they will be lost when you close the tab.'))
    );
  } catch {
    showDataMessage(L('Ese archivo no es una copia de tu historial. Elige el que descargaste aquí con «Descargar copia»: su nombre empieza por «ats-cv-checker-copia» y termina en «.json».', 'That file is not a backup of your history. Choose the one you downloaded here with “Download backup”: its name starts with “ats-cv-checker-” and ends in “.json”.'), true);
  }
}

function wipeData() {
  if (!confirm(L('Vas a borrar todas las ofertas y resultados guardados en este navegador. No se puede deshacer. Si quieres conservarlos, descarga antes una copia.\n\n¿Borrar todo?', 'You are about to delete all the job ads and results saved in this browser. This cannot be undone. If you want to keep them, download a backup first.\\n\\nDelete everything?'))) return;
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
  showDataMessage(L('Historial borrado de este navegador.', 'History deleted from this browser.'));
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
$('role-guess').addEventListener('click', guessRoles);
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
els.board.addEventListener('click', (event) => {
  const button = event.target.closest('[data-open]');
  if (button) openOffer(button.dataset.open);
});
els.board.addEventListener('change', (event) => {
  const select = event.target.closest('.board-status');
  const offer = select && state.offers.find((o) => o.id === select.dataset.offer);
  if (!offer) return;
  store.setStatus(offer, select.value);
  persist();
  const again = els.board.querySelector(`.board-status[data-offer="${CSS.escape(offer.id)}"]`);
  if (again) again.focus();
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
      els.results.querySelectorAll('.prompt-box').forEach((box) => {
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

// Copia para usar la página sin conexión (ver sw.js). Si el navegador no lo admite, no pasa nada.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
