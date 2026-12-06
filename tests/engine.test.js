import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { compileDict, extractJobKeywords, findEntries, prepare } from '../site/js/keywords.js';
import { rankRoles, analyze, computeScores, nextSteps, annotateCv, honestPlan } from '../site/js/scoring.js';
import { compareReports } from '../site/js/compare.js';
import { buildPrompts } from '../site/js/prompts.js';
import { parseCv, headingKey, isSpacedOut } from '../site/js/cvparse.js';
import { layoutPage, cleanOddChars } from '../site/js/layout.js';
import * as store from '../site/js/storage.js';
import { SKILL_FILES, parseSkills } from '../site/js/dictionary.js';
import { cleanAiText, findBlanks, CV_START, CV_END } from '../site/js/aitext.js';
import { buildCvDocx, cvBlocks } from '../site/js/docx.js';
import { buildCvPdf, toWinAnsi, wrapText } from '../site/js/pdf.js';
import { guessTitle } from '../site/js/title.js';
import { indexCv, findNovelties } from '../site/js/novelty.js';
import { sample } from '../site/js/sample.js';
import { setLang } from '../site/js/i18n.js';
import { PAGE_EN } from '../site/js/page-en.js';
const { title: SAMPLE_TITLE, offer: SAMPLE_OFFER, cv: SAMPLE_CV } = sample();
import { stem, detectLang, normalize } from '../site/js/textutils.js';
import { parseRoles, findRole, suggestRoles, rolesBySector, sortedRoles, roleWords, profileText } from '../site/js/roles.js';

const read = (name) => fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const rawDict = SKILL_FILES.flatMap((name) => parseSkills(fs.readFileSync(new URL(`../site/data/skills/${name}.txt`, import.meta.url), 'utf8'), name));
const dict = compileDict(rawDict);
const jdText = read('oferta-analista.txt');
const title = 'Analista de Datos (Logística)';
const meta = { kind: 'pdf', pages: 1, columns: false, images: 0, tables: 0, oddChars: 0, fileName: 'cv.pdf' };
const now = new Date('2026-11-30');
const run = (name, extra = {}) => analyze({ lines: read(name).split('\n'), meta: { ...meta, ...extra }, jdText, title, dict, now });
const labels = (text) => [...new Set(findEntries(prepare(text), dict).map((h) => h.entry.label))].sort();

test('diccionario: sin nombres repetidos ni sinónimos que apunten a dos habilidades', () => {
  const owner = new Map();
  const clashes = [];
  const claim = (form, name) => {
    const key = normalize(form);
    if (owner.has(key) && owner.get(key) !== name) clashes.push(`«${form}»: ${owner.get(key)} / ${name}`);
    owner.set(key, name);
  };
  const names = [];
  for (const e of rawDict) {
    names.push(e.n, ...(e.rel || []));
    if (!e.noSelf) claim(e.n, e.n);
    for (const a of e.a || []) claim(a, e.n);
    for (const r of e.rel || []) claim(r, r);
  }
  assert.deepEqual(clashes, []);
  const seen = new Set();
  const repeated = names.map((n) => normalize(n)).filter((n) => seen.size === seen.add(n).size);
  assert.deepEqual(repeated, []);
  assert.equal(dict.length, names.length);
});

test('diccionario: frases genéricas de una oferta no activan ninguna habilidad', () => {
  const generic = `Buscamos una persona con ganas de crecer y de aportar valor desde el primer día.
Te incorporarás a un proyecto estable en una compañía en pleno crecimiento con presencia internacional.
Darás apoyo al responsable del área en el día a día y en lo que el departamento necesite.
Trabajarás en dependencia directa de la dirección y en contacto con otras áreas de la empresa.
Valoramos la actitud, el compromiso con los resultados y la capacidad de trabajar con plazos.
El puesto es de jornada completa, con horario de lunes a viernes y posibilidad de desarrollo.
Se trata de una posición clave para el negocio, con impacto en clientes de diferentes sectores.
La persona seleccionada será el punto de contacto principal y hará seguimiento de los temas abiertos.
Formarás parte de un equipo joven, en un entorno dinámico y con buen ambiente.
Si te interesa esta oportunidad, envíanos tu candidatura y nos pondremos en contacto contigo.
We are looking for someone who wants to grow with us and make an impact from day one.
You will work in a fast-paced environment and support the team on a daily basis.
This is a full-time role based in our office, with flexible hours and room to develop.
The successful candidate will be the main point of contact and follow up on open topics.
You will help us deliver great results for our customers across different markets.
If this sounds like you, send us your application and we will get back to you shortly.
Harás de backup de tu compañero cuando esté de vacaciones y gestionarás el escalado de incidencias.
Tramitarás la afiliación a la Seguridad Social y la firma electrónica de los documentos.
Analizarás las desviaciones presupuestarias y la consolidación del equipo en la zona.
Localización: Madrid. Incorporación en septiembre. Se ofrece seguro médico y dental.
You will be handling inbound calls and checking in with the team face to face every week.
We offer dental insurance, and mastering our tools takes time; indeed, we train you.`;
  const hits = generic.split('\n').flatMap((line) => findEntries(prepare(line), dict).filter((h) => h.entry.type !== 'soft').map((h) => `${h.entry.label} ← ${line.slice(h.span[0], h.span[1])}`));
  assert.deepEqual(hits, []);
});

test('raíces e idioma', () => {
  assert.equal(stem('clientes'), stem('cliente'));
  assert.equal(stem('operaciones'), stem('operacion'));
  assert.equal(detectLang('Buscamos una persona con experiencia en el sector para el equipo de ventas de la empresa'), 'es');
  assert.equal(detectLang('We are looking for someone who has worked with the sales team and is able to lead it'), 'en');
});

test('búsqueda en el diccionario: límites de palabra y coincidencia más larga', () => {
  assert.deepEqual(labels('Experiencia con SQL Server y JavaScript'), ['JavaScript', 'SQL Server']);
  assert.deepEqual(labels('Programación en C++, C# y C'), ['C', 'C#', 'C++']);
  assert.deepEqual(labels('Conocimientos de R y Power-BI'), ['Power BI', 'R']);
  assert.deepEqual(labels('Departamento de I+D y R&D'), ['I+D']);
  assert.deepEqual(labels('Certificación Scrum Master'), ['Scrum Master']);
  assert.deepEqual(labels('Gestión de redes sociales'), ['Redes sociales']);
  assert.deepEqual(labels('una persona excelente'), []);
});

test('herramientas distintas no se confunden entre sí', () => {
  const jd = extractJobKeywords('Requisitos\n- Experiencia con Salesforce', 'Comercial', dict);
  const salesforce = jd.keywords.find((k) => k.label === 'Salesforce');
  assert.ok(salesforce);
  assert.equal(salesforce.test(prepare('Uso diario de HubSpot como CRM')), 0);
  assert.equal(salesforce.test(prepare('Administración de Salesforce')), 1);
});

test('lectura de la oferta: requisitos, valorables y secciones que no cuentan', () => {
  const { keywords, lang } = extractJobKeywords(jdText, title, dict);
  const by = Object.fromEntries(keywords.map((k) => [k.label, k]));
  assert.equal(lang, 'es');
  assert.equal(by['Python'].mode, 'must');
  assert.equal(by['AWS'].mode, 'nice');
  assert.ok(by['Python'].weight > by['AWS'].weight);
  assert.ok(!('Inteligencia artificial' in by), 'los beneficios de la empresa no son palabras clave');
  assert.ok(!keywords.some((k) => /transnova|madrid/i.test(k.label)), 'ni la descripción de la empresa');
  assert.ok(by['Amplitude'], 'detecta herramientas que no están en el diccionario');
  assert.ok(!('Matemáticas' in by), 'una lista de titulaciones alternativas no son requisitos');
});

test('estructura del CV: secciones, contacto y frases', () => {
  assert.equal(headingKey('EXPERIENCIA PROFESIONAL:'), 'experience');
  assert.equal(headingKey('Skills & Tools'), 'skills');
  assert.equal(headingKey('Desarrollé 12 cuadros de mando'), null);
  const cv = parseCv(read('cv-bueno.txt').split('\n'));
  assert.deepEqual(cv.contact, { email: true, phone: true, linkedin: true });
  assert.ok('experience' in cv.sections && 'education' in cv.sections && 'skills' in cv.sections);
  assert.equal(cv.dateRanges, 3);
  const wrapped = parseCv(['Experiencia', '• Reduje un 8 % el coste por', 'kilómetro tras analizar los datos.', '• Otra frase.']);
  assert.equal(wrapped.items[0].text, 'Reduje un 8 % el coste por kilómetro tras analizar los datos.');
});

test('un CV adaptado puntúa mucho más que uno genérico', () => {
  const good = computeScores(run('cv-bueno.txt'));
  const weak = computeScores(run('cv-flojo.txt'));
  assert.ok(good.total >= 85, `bueno: ${good.total}`);
  assert.ok(weak.total <= 45, `flojo: ${weak.total}`);
  assert.ok(good.leg > weak.leg && good.match > weak.match && good.qual > weak.qual);
});

test('el mismo CV da siempre la misma nota', () => {
  assert.deepEqual(computeScores(run('cv-bueno.txt')), computeScores(run('cv-bueno.txt')));
});

test('repetir palabras clave no sube la nota', () => {
  const lines = read('cv-bueno.txt').split('\n');
  const stuffed = [...lines, ...Array(12).fill('Python SQL Python SQL Python SQL')];
  const base = computeScores(analyze({ lines, meta, jdText, title, dict, now }));
  const report = analyze({ lines: stuffed, meta, jdText, title, dict, now });
  const after = computeScores(report);
  assert.ok(after.match <= base.match);
  assert.ok(after.total < base.total);
  assert.equal(report.qual.checks.find((c) => c.id === 'stuffing').status, 'fail');
});

test('problemas de formato bajan la legibilidad', () => {
  const base = computeScores(run('cv-bueno.txt'));
  assert.ok(computeScores(run('cv-bueno.txt', { columns: true })).leg < base.leg);
  assert.ok(computeScores(run('cv-bueno.txt', { oddChars: 9, images: 8 })).leg < base.leg);
  const scanned = analyze({ lines: ['CV'], meta, jdText, title, dict, now });
  assert.equal(scanned.readable, false);
  assert.deepEqual(
    (({ total, match, qual }) => ({ total: total <= 5, match, qual }))(computeScores(scanned)),
    { total: true, match: 0, qual: 0 }
  );
});

test('descartar una palabra clave que falta sube el encaje', () => {
  const report = run('cv-bueno.txt');
  const missing = report.match.keywords.find((k) => !k.found);
  assert.ok(computeScores(report, [missing.id]).match > computeScores(report).match);
});

test('comparación entre versiones', () => {
  const cmp = compareReports(run('cv-flojo.txt'), run('cv-bueno.txt'));
  assert.equal(cmp.verdict, 'better');
  assert.ok(cmp.delta.total > 40);
  assert.ok(cmp.gained.includes('Python'));
  assert.ok(cmp.fixed.some((c) => c.id === 'email'));
  const back = compareReports(run('cv-bueno.txt'), run('cv-bueno.txt', { columns: true }));
  assert.equal(back.verdict, 'worse');
  assert.deepEqual(back.broken.map((c) => c.id), ['columns']);
});

test('prompts: incluyen lo detectado y respetan las palabras descartadas', () => {
  const report = run('cv-flojo.txt');
  const { prompts, manual } = buildPrompts(report, [], { title, jdText, cvText: 'TEXTO DEL CV' });
  assert.deepEqual(prompts.map((p) => p.id), ['full', 'missing', 'numbers', 'style', 'summary', 'cover', 'interview']);
  assert.ok(prompts[0].text.includes('Power BI (requisito)'));
  assert.ok(prompts[0].text.includes('aún no te he confirmado si lo tengo'));
  assert.ok(prompts[0].text.includes('No inventes'));
  assert.ok(prompts[0].text.includes('TEXTO DEL CV') && prompts[0].text.includes('TransNova'));
  assert.ok(manual.some((m) => /email/i.test(m.title)));
  const powerBi = report.match.keywords.find((k) => k.label === 'Power BI');
  const without = buildPrompts(report, [powerBi.id], { title });
  assert.ok(!without.prompts[0].text.includes('Power BI'));
  assert.ok(without.prompts[0].text.includes('[Pega aquí el texto completo de tu CV]'));
});

test('maquetación del PDF: una columna con fechas a la derecha no es multicolumna', () => {
  const items = [];
  for (let i = 0; i < 20; i++) {
    const y = 780 - i * 16;
    items.push({ str: 'Desarrollé cuadros de mando para el equipo de operaciones de la empresa', x: 50, y, w: 400, h: 11 });
    if (i % 4 === 0) items.push({ str: '03/2021 – 06/2023', x: 470, y, w: 80, h: 11 });
  }
  const page = layoutPage(items, 595);
  assert.equal(page.columns, false);
  assert.ok(page.lines[0].endsWith('03/2021 – 06/2023'));
});

test('maquetación del PDF: detecta dos columnas y las lee por separado', () => {
  const items = [];
  for (let i = 0; i < 16; i++) {
    items.push({ str: `Habilidad lateral ${i}`, x: 40, y: 760 - i * 15, w: 110, h: 9 });
    items.push({ str: `Frase de experiencia número ${i} en la columna principal`, x: 220, y: 765 - i * 17, w: 320, h: 11 });
  }
  const page = layoutPage(items, 595);
  assert.equal(page.columns, true);
  const firstMain = page.lines.findIndex((l) => l.startsWith('Frase de experiencia'));
  const lastSide = page.lines.findLastIndex((l) => l.startsWith('Habilidad lateral'));
  assert.ok(lastSide < firstMain, 'primero la columna izquierda entera');
});

test('las viñetas de Word no cuentan como caracteres ilegibles, los iconos sí', () => {
  const { lines, odd } = cleanOddChars([' Primera viñeta', 'Tel  612 345 678']);
  assert.equal(lines[0], '• Primera viñeta');
  assert.equal(odd, 1);
});

test('historial: guardar, exportar e importar sin el texto del CV', () => {
  const memory = new Map();
  const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  const state = store.emptyState();
  const offer = store.createOffer(state, { title, jdText });
  const version = store.addVersion(offer, run('cv-flojo.txt'));
  assert.deepEqual(Object.keys(version.qual.examples), ['cliches']);
  assert.ok(store.saveState(state, storage));
  const loaded = store.loadState(storage);
  assert.equal(loaded.offers[0].versions.length, 1);
  assert.ok(!JSON.stringify(loaded).includes('Responsable de hacer los informes'));
  const other = store.emptyState();
  assert.equal(store.importState(other, store.exportState(state)), 1);
  assert.equal(other.offers[0].id, offer.id);
  assert.throws(() => store.importState(other, '{"offers":[{"id":1}]}'));
  assert.deepEqual(store.loadState({ getItem: () => 'no es json' }), store.emptyState());
});

// --- Oferta real con texto comercial, requisitos con nivel y alternativas -----------------

const health = read('oferta-salud.txt');
const healthReport = (lines) => analyze({ lines, meta, jdText: health, title: 'Data analyst', dict, now });
const cvData = [
  'Marta Ruiz', 'Data Analyst', 'marta.ruiz@example.com | +34 600 111 222',
  'EXPERIENCIA',
  'Analista de datos, Norte Salud 09/2023 – Actualidad',
  '• Elaboración de 20 informes y dashboards en Power BI para el equipo de operaciones.',
  '• Consultas SQL y análisis de datos con Python sobre 3 bases de datos.',
  'FORMACIÓN', 'Máster en Data Science, IEBS 04/2023', 'Grado en Química, Universidad de Murcia 06/2021',
  'COMPETENCIAS', 'Python, SQL, Power BI, Excel',
  'IDIOMAS', 'Español: nativo', 'Inglés: Intermedio-Alto (B2)',
];

test('oferta real: el texto comercial de la empresa no genera palabras clave', () => {
  const { keywords } = extractJobKeywords(health, 'Data analyst', dict);
  const labels = keywords.map((k) => normalize(k.label));
  for (const noise of ['meridia', 'salud', 'adn', 'soluciones', 'informacion', 'innovacion', 'trabajo en equipo', 'i+d', 'limpieza', 'c1', 'matematicas', 'ingenieria']) {
    assert.ok(!labels.includes(noise), `no debería aparecer «${noise}»`);
  }
});

test('oferta real: cada requisito se evalúa por separado', () => {
  const report = healthReport(cvData);
  const by = Object.fromEntries(report.match.keywords.map((k) => [k.label, k]));
  const reqs = report.match.requirements;
  assert.equal(reqs.length, 8, 'la fecha límite no es un requisito');
  assert.ok(reqs.every((r) => r.mode === 'must'));

  assert.equal(by['Grado universitario'].found, true, 'un máster cubre el grado');
  assert.match(by['Grado universitario'].note, /Ingeniería, Matemáticas, Informática/);
  assert.equal(by['2-3 años de experiencia'].found, true);
  assert.match(by['2-3 años de experiencia'].note, /3,3 años/);
  assert.equal(by['Python'].found, true);
  assert.equal(by['MATLAB'].found, false);
  assert.equal(by['R'].found, false);
  assert.equal(by['NoSQL'].found, false);
  assert.equal(by['Limpieza de datos'].found, false, '«visualización y limpieza de datos» son dos requisitos');
  assert.equal(by['Inglés C1'].found, false);
  assert.match(by['Inglés C1'].note, /pide C1 y tu CV indica B2/);
  assert.equal(by['Power BI'].found, true);
  assert.equal(by['Tableau'].neutral, true, 'Tableau es alternativa a Power BI, que ya está');
  assert.equal(reqs.at(-1).kw.length <= 1, true);
});

test('oferta real: experiencia insuficiente e idioma sin nivel', () => {
  const junior = cvData.map((l) => l.replace('09/2023 – Actualidad', '03/2026 – Actualidad').replace('Inglés: Intermedio-Alto (B2)', 'Inglés'));
  const by = Object.fromEntries(healthReport(junior).match.keywords.map((k) => [k.label, k]));
  assert.equal(by['2-3 años de experiencia'].found, false);
  assert.match(by['2-3 años de experiencia'].note, /por debajo de los 2/);
  assert.equal(by['Inglés C1'].found, true);
  assert.match(by['Inglés C1'].note, /no el nivel/);
});

test('oferta real: sin respuestas, el mensaje pide a la IA que no añada lo que está sin confirmar', () => {
  const { prompts } = buildPrompts(healthReport(cvData), [], { title: 'Data analyst' });
  assert.match(prompts[0].text, /aún no te he confirmado si lo tengo\. No lo añadas:/);
  const full = prompts[0].text;
  assert.match(full, /aún no te he confirmado si lo tengo[\s\S]*MATLAB \(requisito\)[\s\S]*Inglés C1/);
  assert.match(full, /destacar y ordenar lo que ya tengo/);
  assert.match(full, /no ha sabido evaluar[\s\S]*autonomía|autonomía/);
  assert.ok(!/Meridia|ADN/.test(full.split('## Puesto')[0]));
});

test('oferta sin secciones: los requisitos salen de las frases que los expresan', () => {
  const jd = 'Mozo/a de almacén\nDesde Logiservi, empresa líder en logística, seleccionamos mozo/a de almacén.\nSe requiere experiencia mínima de 1 año en almacén realizando picking. Imprescindible carnet de carretillero. Se valorará experiencia con SGA.\nOfrecemos contrato de 3 meses.';
  const { keywords, requirements } = extractJobKeywords(jd, 'Mozo de almacén', dict);
  const by = Object.fromEntries(keywords.map((k) => [k.label, k]));
  assert.equal(requirements.length, 3);
  assert.equal(by['SGA'].mode, 'nice');
  assert.equal(by['carnet de carretillero'].mode, 'must');
  assert.ok(by['1 año de experiencia']);
  assert.ok(!keywords.some((k) => /logiservi|logistica/i.test(normalize(k.label))));
});

test('por dónde empezar: sin respuestas, lo primero es decir qué se tiene de verdad', () => {
  const report = healthReport(cvData);
  const { steps, lack, plan } = nextSteps(report);
  assert.equal(steps[0].id, 'answers');
  assert.equal(steps[0].upTo, true);
  assert.match(steps[0].detail, /MATLAB/);
  assert.deepEqual(lack, []);
  assert.equal(plan.pending.length, report.match.keywords.filter((k) => !k.found && !k.neutral).length);
  assert.ok(steps.length <= 3);
  const scanned = analyze({ lines: ['CV'], meta, jdText: health, title: 'Data analyst', dict, now });
  assert.deepEqual(nextSteps(scanned).steps.map((s) => s.id), ['text']);
});

// --- Sin mentir: solo cuenta como mejora lo que la persona tiene de verdad -------------------

const idOf = (report, label) => report.match.keywords.find((k) => k.label === label).id;

test('techo honesto: lo que no se tiene no sube la nota, lo que se tiene sí', () => {
  const report = healthReport(cvData);
  const none = honestPlan(report);
  assert.equal(none.reflect, none.current, 'sin respuestas no se da nada por reflejado');
  assert.ok(none.ceilingMax > none.ceiling, 'el techo es un intervalo mientras queden respuestas');

  const answers = { [idOf(report, 'R')]: 'yes', [idOf(report, 'Limpieza de datos')]: 'some', [idOf(report, 'MATLAB')]: 'no', [idOf(report, 'NoSQL')]: 'no', [idOf(report, 'Inglés C1')]: 'no' };
  const plan = honestPlan(report, [], answers);
  assert.deepEqual(plan.have.map((k) => k.label), ['R']);
  assert.deepEqual(plan.partial.map((k) => k.label), ['Limpieza de datos']);
  assert.deepEqual(plan.lack.map((k) => k.label).sort(), ['Inglés C1', 'MATLAB', 'NoSQL']);
  assert.ok(plan.reflect > plan.current && plan.ceiling >= plan.reflect);
  assert.equal(plan.ceiling, plan.ceilingMax - (plan.pending.length ? 1 : 0) * (plan.ceilingMax - plan.ceiling), 'con todo respondido el techo es un solo número');
  assert.ok(plan.ceiling < 100, 'no se llega a 100 sin lo que falta de verdad');

  // Decir que se tiene todo da el mismo techo que el máximo sin respuestas.
  const allYes = Object.fromEntries(none.pending.map((k) => [k.id, 'yes']));
  assert.equal(honestPlan(report, [], allYes).ceiling, none.ceilingMax);
  // Lo que se tiene a medias cuenta, pero menos que lo que se ha usado de verdad.
  const asSome = honestPlan(report, [], Object.fromEntries(none.pending.map((k) => [k.id, 'some'])));
  assert.ok(asSome.reflect <= honestPlan(report, [], allYes).reflect);
});

test('por dónde empezar: con respuestas, mejora lo que se tiene y lo que no se tiene queda aparte', () => {
  const report = healthReport(cvData);
  const answers = Object.fromEntries(honestPlan(report).pending.map((k) => [k.id, k.label === 'R' ? 'yes' : 'no']));
  const { steps, lack } = nextSteps(report, [], answers);
  assert.ok(!steps.some((s) => s.id === 'answers'));
  const skills = steps.find((s) => s.id === 'skills');
  assert.match(skills.title, /lo que tienes y no dice/);
  assert.equal(skills.gain, honestPlan(report, [], answers).reflect - computeScores(report).total);
  assert.ok(lack.some((k) => k.label === 'MATLAB') && !lack.some((k) => k.label === 'R'));
  // Si no se tiene nada de lo que falta, no se propone añadir nada.
  const allNo = Object.fromEntries(honestPlan(report).pending.map((k) => [k.id, 'no']));
  assert.ok(!nextSteps(report, [], allNo).steps.some((s) => s.id === 'skills' || s.id === 'answers'));
});

test('mensaje para la IA: respeta lo que se tiene, lo que se tiene a medias y lo que no', () => {
  const report = healthReport(cvData);
  const answers = Object.fromEntries(honestPlan(report).pending.map((k) => [k.id, { R: 'yes', 'Limpieza de datos': 'some' }[k.label] || 'no']));
  const { prompts } = buildPrompts(report, [], { title: 'Data analyst', answers });
  const full = prompts[0].text;
  const section = (start) => full.slice(full.indexOf(start)).split('\n\n')[0];
  assert.match(section('La oferta lo pide, LO TENGO'), /- R \(requisito\)/);
  assert.ok(!/MATLAB|NoSQL/.test(section('La oferta lo pide, LO TENGO')));
  assert.match(section('La oferta lo pide y solo lo tengo A NIVEL BÁSICO'), /Limpieza de datos/);
  assert.match(section('La oferta lo pide y NO LO TENGO'), /MATLAB[\s\S]*NoSQL[\s\S]*Inglés C1|Inglés C1/);
  assert.match(section('La oferta lo pide y NO LO TENGO'), /No lo incluyas en ningún caso/);
  assert.ok(!full.includes('aún no te he confirmado'), 'no queda nada sin confirmar');
  assert.match(full, /la lista de todo lo que has añadido que no estaba en mi CV original/);
  assert.match(full, /Prefiero un CV que encaje menos y sea verdad/);

  const missing = prompts.find((p) => p.id === 'missing');
  assert.match(missing.title, /Reflejar las 2 cosas que tengo/);
  assert.ok(!/- MATLAB/.test(missing.text.split('## Cómo quiero')[0].split('NO LO TENGO')[0]));
  const cover = prompts.find((p) => p.id === 'cover');
  assert.match(cover.text, /también tengo aunque mi CV todavía no lo diga:[\s\S]*R \(requisito\)/);
  assert.match(cover.text, /no cumplo o mi CV no refleja:[\s\S]*MATLAB/);

  // Si no se tiene nada de lo que falta, el prompt de «reflejar» desaparece.
  const allNo = Object.fromEntries(honestPlan(report).pending.map((k) => [k.id, 'no']));
  assert.ok(!buildPrompts(report, [], { title: 'Data analyst', answers: allNo }).prompts.some((p) => p.id === 'missing'));
});

// --- El CV «por dentro» y el banco de pruebas ----------------------------------------------

test('anotaciones: sitúa cada palabra clave en su línea y señala las frases mejorables', () => {
  const lines = read('cv-bueno.txt').split('\n');
  const report = run('cv-bueno.txt');
  const notes = annotateCv({ lines, keywords: report.match.keywords, dict, now });
  assert.equal(notes.lines.length, lines.length);
  const marked = (i) => notes.lines[i].spans.filter((s) => s.kind === 'kw').map((s) => lines[i].slice(s.start, s.end));
  const bullet = lines.findIndex((l) => l.startsWith('• Automaticé'));
  assert.deepEqual(marked(bullet), ['Python', 'pandas', 'SQL', 'informes']);
  assert.equal(notes.lines[lines.indexOf('Experiencia profesional')].heading, 'experience');
  assert.deepEqual(notes.structure.sections.sort(), ['education', 'experience', 'languages', 'skills', 'summary']);
  assert.equal(notes.weak.length, 0, 'todas las frases del CV bueno tienen cifra y acción');

  const flojo = read('cv-flojo.txt').split('\n');
  const weak = annotateCv({ lines: flojo, keywords: run('cv-flojo.txt').match.keywords, dict, now });
  assert.ok(weak.weak.length >= 2);
  assert.ok(weak.weak[0].reasons.includes('no empieza por una acción'));
  assert.ok(weak.lines.some((l) => l.weak));
  const cliches = weak.lines.flatMap((l) => l.spans.filter((s) => s.kind === 'cliche').map((s) => l.text.slice(s.start, s.end)));
  assert.ok(cliches.includes('proactiva') && cliches.includes('con ganas de aprender'));
  assert.equal(weak.lines[flojo.indexOf('LUCÍA FERRER')].heading, null, 'el nombre no es un título de sección');
});

test('anotaciones: las palabras descartadas no se subrayan y los tramos no se pisan', () => {
  const lines = ['Experiencia', 'Consultas en SQL Server y SQL avanzado con Power BI'];
  const keywords = [
    { id: 'sql', label: 'SQL' }, { id: 'sql-server', label: 'SQL Server' }, { id: 'power-bi', label: 'Power BI' },
  ];
  const texts = (ignored) => annotateCv({ lines, keywords, dict, ignored }).lines[1].spans.map((s) => lines[1].slice(s.start, s.end));
  assert.deepEqual(texts([]), ['SQL Server', 'SQL', 'Power BI']);
  assert.deepEqual(texts(['power-bi']), ['SQL Server', 'SQL']);
});

test('banco de pruebas: el mismo texto da la misma nota y añadir un requisito la sube', () => {
  const analyzeText = (text) => analyze({ lines: text.split('\n'), meta, jdText: health, title: 'Data analyst', dict, now });
  const text = cvData.join('\n');
  const base = computeScores(analyzeText(text));
  assert.deepEqual(computeScores(analyzeText(text)), base);

  const edited = analyzeText(text.replace('análisis de datos con Python', 'análisis de datos con Python y R, y limpieza de datos con MATLAB'));
  const by = Object.fromEntries(edited.match.keywords.map((k) => [k.label, k]));
  assert.ok(by['R'].found && by['MATLAB'].found && by['Limpieza de datos'].found);
  assert.ok(computeScores(edited).match > base.match);
  const cmp = compareReports(analyzeText(text), edited);
  assert.deepEqual(cmp.gained.sort(), ['Limpieza de datos', 'MATLAB', 'R']);

  // Alternar ofertas no mezcla resultados (la lectura de la oferta se guarda entre llamadas).
  const other = analyze({ lines: cvData, meta, jdText, title, dict, now });
  assert.ok(other.match.keywords.some((k) => k.label === 'DAX'));
  assert.deepEqual(computeScores(analyzeText(text)), base);
});

// --- Respuesta de la IA y documento Word ----------------------------------------------------

test('respuesta de la IA: se queda con el CV entre las marcas y quita el formato de chat', () => {
  const answer = [
    '¡Claro! Aquí tienes tu CV adaptado, con MATLAB resaltado:', '', '=== CV ===', '# Marta Ruiz', '**Data Analyst**', '',
    '## Experiencia profesional', '- Desarrollé **20 informes** en *Power BI* con `SQL`.', '* Reduje un 8 % el coste.', '',
    '[linkedin.com/in/marta](https://linkedin.com/in/marta)', '---', '| Idioma | Nivel |', '|---|---|', '| Inglés | C1 |',
    '=== FIN DEL CV ===', '', 'Requisitos que sigues sin cumplir: MATLAB y NoSQL.',
  ].join('\n');
  const { text, usedMarkers } = cleanAiText(answer);
  assert.equal(usedMarkers, true);
  assert.equal(text, [
    'Marta Ruiz', 'Data Analyst', '', 'Experiencia profesional', '• Desarrollé 20 informes en Power BI con SQL.', '• Reduje un 8 % el coste.', '',
    'linkedin.com/in/marta', 'Idioma | Nivel', 'Inglés | C1',
  ].join('\n'));
  assert.ok(!text.includes('MATLAB'), 'lo que la IA comenta fuera de las marcas no cuenta');

  const loose = cleanAiText('```\n## Perfil\n**Analista** con 3 años\n```');
  assert.deepEqual(loose, { text: 'Perfil\nAnalista con 3 años', usedMarkers: false });
  assert.equal(cleanAiText('Coste por km * 2 y C*').text, 'Coste por km * 2 y C*', 'un asterisco suelto no es formato');
});

test('respuesta de la IA: el prompt principal pide las marcas', () => {
  const { prompts } = buildPrompts(healthReport(cvData), [], { title: 'Data analyst' });
  assert.match(prompts[0].text, /«=== CV ===» y otra que diga «=== FIN DEL CV ===»/);
});

test('documento Word: bloques con su papel y líneas partidas vueltas a unir', () => {
  const lines = [
    'Marta Ruiz', 'Data Analyst', 'marta.ruiz@example.com | +34 600 111 222 | linkedin.com/in/martaruiz | Valencia, España', '',
    'EXPERIENCIA',
    'Analista de datos, Norte Salud 09/2023 – Actualidad',
    '• Elaboración de numerosos informes y cuadros de mando en Power BI para el equipo de operaciones y Power BI',
    'Report Builder para los departamentos de Pricing y Comercial.',
    '• Consultas SQL.',
    'Técnica de reporting, Almacenes Levante 06/2019 – 02/2021',
    '• Migré 20 informes manuales a consultas SQL sobre un almacén de datos en la nube de la empresa matriz.',
    'FORMACIÓN', 'Grado en Química, Universidad de Murcia 06/2021',
  ];
  const blocks = cvBlocks(lines);
  assert.deepEqual(blocks.map((b) => b.kind), ['name', 'text', 'text', 'heading', 'entry', 'bullet', 'bullet', 'entry', 'bullet', 'heading', 'entry']);
  assert.match(blocks[5].text, /y Power BI Report Builder para los departamentos/);
  assert.equal(blocks[3].text, 'EXPERIENCIA');
});

test('documento Word: es un ZIP válido con el texto dentro', () => {
  const { bytes, fileName } = buildCvDocx(['Marta Ruiz', 'Analista', 'Experiencia', '• Reduje un 8 % el coste con R&D <rápido>.']);
  assert.equal(fileName, 'CV Marta Ruiz.docx');
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50, 'empieza como un ZIP');
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50, 'acaba con el índice del ZIP');
  assert.equal(view.getUint16(bytes.length - 12, true), 5, 'cinco archivos dentro');
  const raw = new TextDecoder().decode(bytes); // sin compresión: el XML se lee tal cual
  assert.ok(raw.includes('<w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">Marta Ruiz</w:t>'));
  assert.ok(raw.includes('<w:pStyle w:val="Heading1"/>'));
  assert.ok(raw.includes('• Reduje un 8 % el coste con R&amp;D &lt;rápido&gt;.'));
  assert.equal(buildCvDocx(['']).fileName, 'CV adaptado.docx');
  assert.equal(buildCvDocx(['Marta Ruiz', 'Analista'], 'Analista de datos (Logística) / Madrid').fileName, 'CV Marta Ruiz - Analista de datos Logística Madrid.docx');
});

test('cada palabra clave recuerda la frase de la oferta que la pide', () => {
  const report = healthReport(cvData);
  const by = Object.fromEntries(report.match.keywords.map((k) => [k.label, k]));
  assert.equal(by['NoSQL'].where, 'Conocimientos de SQL y NoSQL.');
  assert.match(by['Bases de datos'].where, /mantener bases de datos/);
  assert.ok(report.match.keywords.filter((k) => k.where).length >= report.match.keywords.length - 1);
});

test('carta y entrevista: parten de lo que se cumple y de lo que falta', () => {
  const { prompts } = buildPrompts(healthReport(cvData), [], { title: 'Data analyst' });
  const cover = prompts.find((p) => p.id === 'cover');
  const interview = prompts.find((p) => p.id === 'interview');
  assert.equal(cover.group, 'after');
  assert.match(cover.text, /sí cumplo:[\s\S]*Python[\s\S]*no refleja:[\s\S]*MATLAB \(requisito\)[\s\S]*Inglés C1/);
  assert.ok(!cover.text.includes('también tengo aunque'), 'sin respuestas no se da nada por sabido');
  assert.match(cover.text, /entre 200 y 280 palabras/);
  assert.match(interview.text, /método STAR/);
  assert.match(interview.text, /simulacro/);
});

// --- Uso sin fricción ------------------------------------------------------------------------

test('el nombre del puesto se deduce de la oferta', () => {
  assert.equal(guessTitle(health), 'Data analyst', 'salta «Acerca del empleo» y los eslóganes, y baja las mayúsculas');
  assert.equal(guessTitle(jdText), 'Analista de Datos (Logística)');
  assert.equal(guessTitle('**Senior Marketing Manager**\n\nAbout Us\nBrightleaf is…'), 'Senior Marketing Manager');
  assert.equal(guessTitle('Descripción del puesto:\nMozo/a de almacén con carretilla - turno de tarde\nSe requiere…'), 'Mozo/a de almacén con carretilla - turno de tarde');
  assert.equal(guessTitle('Buscamos a una persona con muchas ganas de trabajar en nuestro equipo de ventas de la zona norte.'), '');
  assert.equal(guessTitle(''), '');
});

test('el ejemplo enseña de todo: requisitos cubiertos, que faltan y frases mejorables', () => {
  assert.equal(guessTitle(SAMPLE_OFFER), SAMPLE_TITLE);
  const lines = SAMPLE_CV.split('\n');
  const report = analyze({ lines, meta: { ...meta, fileName: 'CV de ejemplo.pdf' }, jdText: SAMPLE_OFFER, title: SAMPLE_TITLE, dict, now });
  const scores = computeScores(report);
  assert.ok(scores.total >= 55 && scores.total <= 85, `nota del ejemplo: ${scores.total}`);
  const by = Object.fromEntries(report.match.keywords.map((k) => [k.label, k]));
  assert.equal(by['Google Ads'].found, true);
  assert.equal(by['Google Analytics'].found, false);
  assert.equal(by['Inglés B2'].found, false);
  assert.match(by['Inglés B2'].note, /pide B2 y tu CV indica B1/);
  assert.ok(!report.match.keywords.some((k) => /brisa|valencia|teletrabajo/i.test(k.label)));
  const notes = annotateCv({ lines, keywords: report.match.keywords, dict, now });
  assert.ok(notes.weak.length >= 2);
  assert.ok(notes.lines.some((l) => l.spans.some((s) => s.kind === 'cliche')));
  assert.deepEqual(report.notices, []);
});

test('CV pegado como texto: se avisa de que el formato no se ha podido comprobar', () => {
  const report = analyze({ lines: cvData, meta: { kind: 'txt', pages: null, pasted: true, fileName: 'Texto pegado' }, jdText: health, title: 'Data analyst', dict, now });
  assert.ok(report.notices.some((n) => /no se ha podido comprobar el formato/.test(n)));
  assert.ok(computeScores(report).total > 50);
});

// --- Lo que la IA ha añadido ------------------------------------------------------------------

const novelties = (changed) => findNovelties(indexCv(cvData, dict, now), indexCv(changed, dict, now));
const swap = (from, to) => cvData.map((l) => l.replace(from, to));

test('novedades: reescribir sin cambiar los hechos no señala nada', () => {
  assert.equal(novelties(cvData).total, 0);
  const reworded = swap('• Elaboración de 20 informes y dashboards en Power BI para el equipo de operaciones.', '• Diseñé 20 cuadros de mando e informes en Power BI que usa a diario el equipo de operaciones.')
    .map((l) => l.replace('EXPERIENCIA', 'Experiencia profesional').replace('• Consultas SQL y análisis de datos con Python sobre 3 bases de datos.', '• Analicé datos con Python y SQL sobre 3 bases de datos.'));
  const found = novelties(reworded);
  assert.equal(found.total, 0, JSON.stringify(found));
});

test('novedades: cifras nuevas, sin confundirlas con fechas, teléfonos o nombres', () => {
  const found = novelties(swap('sobre 3 bases de datos.', 'sobre 3 bases de datos con más de 2 millones de registros, reduciendo un 35 % el tiempo y ahorrando 60.000 €.'));
  assert.deepEqual(found.numbers.map((n) => n.text), ['2 millones', '35 %', '60.000 €']);
  assert.match(found.numbers[0].line, /2 millones de registros/);
  assert.equal(found.total, 3);
  const harmless = novelties([...cvData, 'Certificación ISO 9001 en 2024, móvil +34 611 222 333, visor 3D y herramienta n8n']);
  assert.deepEqual(harmless.numbers, [], 'ni el año, ni el teléfono, ni «ISO 9001», ni «3D», ni «n8n»');
  assert.deepEqual(novelties(swap('20 informes', '20  informes')).numbers, []);
});

test('novedades: fechas, experiencia, idioma, titulación, puesto y habilidades', () => {
  const dates = novelties(swap('09/2023 – Actualidad', '09/2021 – Actualidad'));
  assert.deepEqual(dates.dates.map((d) => d.text), ['09/2021 – Actualidad']);
  assert.match(dates.experience, /sumaban unos 3,3 años[\s\S]*ahora suman 5,3/);

  assert.deepEqual(novelties(swap('Inglés: Intermedio-Alto (B2)', 'Inglés: C1')).languages, ['Inglés: tu CV decía B2 y ahora dice C1.']);
  assert.deepEqual(novelties([...cvData, 'Alemán: B1']).languages, ['Alemán B1: no estaba en tu CV.']);
  assert.deepEqual(novelties(swap('Inglés: Intermedio-Alto (B2)', 'Inglés: B1')).languages, [], 'bajar el nivel no es inventar');

  assert.deepEqual(novelties([...cvData, 'Doctorado en Estadística, 2024']).education.map((e) => e.label), ['Doctorado']);
  assert.deepEqual(novelties(swap('Analista de datos, Norte Salud', 'Senior Data Scientist, Norte Salud')).headers.map((h) => h.text), ['Senior Data Scientist, Norte Salud 09/2023 – Actualidad']);
  assert.deepEqual(novelties(swap('Analista de datos, Norte Salud', 'Analista de datos en Norte Salud')).headers, [], 'cambiar la puntuación no es cambiar de puesto');

  const skills = novelties(swap('COMPETENCIAS', 'COMPETENCIAS técnicas').map((l) => l.replace('Python, SQL, Power BI, Excel', 'Python, SQL, Power BI, Excel, Docker, MATLAB')));
  assert.deepEqual(skills.skills.map((s) => s.label), ['Docker', 'MATLAB']);
  assert.deepEqual(novelties(swap('dashboards en Power BI', 'cuadros de mando en Power BI')).skills, [], 'un sinónimo no es una habilidad nueva');
});

// Preguntar de vuelta: frases con las que una IA entiende que debe parar y esperar al usuario.
const ASKS_BACK = /pregúnt|hazme[^.\n]*preguntas|espera mis? respuestas?|con mis respuestas|con lo que te responda/i;

test('mensajes directos: por defecto ninguno pide a la IA que pregunte ni que deje huecos para rellenar', () => {
  for (const report of [run('cv-flojo.txt'), run('cv-bueno.txt'), healthReport(cvData)]) {
    const { prompts } = buildPrompts(report, [], { title, jdText, cvText: 'TEXTO DEL CV' });
    for (const p of prompts) {
      const own = p.text.split('## Puesto')[0];
      assert.ok(!ASKS_BACK.test(own), `«${p.id}» pide preguntar: ${(own.match(ASKS_BACK) || [])[0]}`);
      assert.match(own, /No me hagas preguntas/, `«${p.id}» no prohíbe las preguntas`);
      assert.match(p.text.slice(-200), /No me hagas preguntas ni me pidas confirmación, y no dejes huecos ni corchetes por rellenar\. Responde ahora directamente con /, `«${p.id}» no lo repite al final`);
      assert.ok(!/\[DATO|deja (un|el) hueco|márcal[oa]/i.test(own), `«${p.id}» pide dejar algo para rellenar`);
    }
    const full = prompts[0].text;
    assert.match(full, /responde directamente con el resultado terminado, listo para usar tal cual/);
    assert.match(full, /no lo inventes ni lo preguntes: escribe la frase sin ese dato/);
    assert.match(full, /no dejes huecos, corchetes, «XX» ni notas para que yo complete nada/);
    assert.match(full, /Tiene que quedar listo para enviar tal cual/);
    assert.ok(full.includes(`«${CV_START}» y otra que diga «${CV_END}»`));
    assert.match(full, /la lista de todo lo que has añadido que no estaba en mi CV original/);
    assert.match(full, /Prefiero un CV que encaje menos y sea verdad/);
    assert.ok(full.indexOf('No me hagas preguntas') < full.indexOf('## Reglas'), 'la instrucción va antes de las reglas y de los textos largos');
  }
});

test('mensajes directos: lo que la persona cuenta de dónde lo usó viaja en el mensaje', () => {
  const report = healthReport(cvData);
  const matlab = idOf(report, 'MATLAB');
  const english = idOf(report, 'Inglés C1');
  const ctx = { title: 'Data analyst', answers: { [matlab]: 'yes', [english]: 'yes' }, details: { [matlab]: '  en el TFM, para ajustar curvas de calibración ', [english]: 'C1 Advanced, 2022', sobra: 'no debe salir' } };
  const { prompts } = buildPrompts(report, [], ctx);
  assert.match(prompts[0].text, /LO TENGO[\s\S]*MATLAB \(requisito\)\. Dónde lo he usado: en el TFM, para ajustar curvas de calibración\n/);
  assert.match(prompts[0].text, /Inglés C1: [^\n]*\. Dónde lo he usado: C1 Advanced, 2022/);
  assert.ok(!prompts[0].text.includes('no debe salir'));
  assert.match(prompts[0].text, /si te digo dónde lo he usado, o encaja claramente en un puesto de mi CV, redáctalo allí/);
  // Sin detalle, la línea queda como antes.
  const plain = buildPrompts(report, [], { title: 'Data analyst', answers: { [matlab]: 'yes' } }).prompts[0].text;
  assert.match(plain, /- MATLAB \(requisito\)\n/);
});

test('mensajes con preguntas: si la persona lo prefiere, la IA pregunta antes de escribir', () => {
  const { prompts } = buildPrompts(healthReport(cvData), [], { title: 'Data analyst', direct: false });
  const full = prompts[0].text;
  assert.match(full, /Hazme primero, en un solo mensaje, las preguntas imprescindibles/);
  assert.match(full, /Espera mis respuestas/);
  assert.match(full, /Pregúntamelo antes de tocarlo/);
  assert.ok(!/No me hagas preguntas/.test(full));
  assert.ok(full.trimEnd().endsWith('"""'), 'sin recordatorio final');
  assert.ok(full.includes(`«${CV_START}» y otra que diga «${CV_END}»`));
  assert.match(prompts.find((p) => p.id === 'interview').text, /Después hazme un simulacro/);
});

test('huecos: se detectan los datos que la IA ha dejado por rellenar y se marcan en el texto', () => {
  const text = [
    'Ana Ruiz',
    'Experiencia profesional',
    '• Automaticé con Python el informe mensual y reduje su preparación en [DATO: horas ahorradas al mes].',
    '• Gestioné una cartera de [X] clientes en [nombre de la empresa].',
    'Publicaciones: Ruiz, A. (2021) [1] y [23].',
    'Formación',
    'Grado en Química',
  ];
  const blanks = findBlanks(text);
  assert.deepEqual(blanks.map((b) => b.text), ['[DATO: horas ahorradas al mes]', '[X]', '[nombre de la empresa]']);
  assert.deepEqual(blanks.map((b) => b.line), [2, 3, 3]);
  assert.equal(text[2].slice(blanks[0].start, blanks[0].end), blanks[0].text);
  assert.equal(findBlanks(text.join('\n')).length, 3);
  assert.equal(findBlanks(read('cv-bueno.txt')).length, 0, 'un CV normal no tiene huecos');
  assert.equal(findBlanks(SAMPLE_CV).length, 0);

  // Limpiar la respuesta de la IA no se lleva los huecos por delante.
  assert.ok(cleanAiText(`=== CV ===\n${text.join('\n')}\n=== FIN DEL CV ===`).text.includes('[DATO: horas ahorradas al mes]'));

  const notes = annotateCv({ lines: text, keywords: analyze({ lines: text, meta, jdText, title, dict, now }).match.keywords, dict, now });
  assert.equal(notes.blanks.length, 3);
  const marks = notes.lines[2].spans.filter((sp) => sp.kind === 'blank');
  assert.equal(marks.length, 1);
  assert.equal(text[2].slice(marks[0].start, marks[0].end), '[DATO: horas ahorradas al mes]');
  for (const line of notes.lines) {
    line.spans.forEach((sp, i) => assert.ok(i === 0 || sp.start >= line.spans[i - 1].end, 'las marcas no se pisan'));
  }
});

test('huecos: un hueco no cuenta como cifra ni como dato nuevo', () => {
  const withBlank = cvData.map((l, i) => (i === cvData.findIndex((x) => /^[•\-]/.test(x)) ? `${l.replace(/\.$/, '')} en [DATO: porcentaje de mejora].` : l));
  assert.equal(findBlanks(withBlank).length, 1);
  const nov = novelties(withBlank);
  assert.equal(nov.numbers.length, 0);
  assert.equal(nov.total, 0);
});

// --- CV para un puesto en general, sin oferta ---------------------------------

const roles = parseRoles(fs.readFileSync(new URL('../site/data/roles.txt', import.meta.url), 'utf8'));

test('puestos: la lista está completa y sin nombres repetidos', () => {
  assert.ok(roles.length >= 250, `solo hay ${roles.length} puestos`);
  const sectors = rolesBySector(roles);
  assert.ok(sectors.length >= 12 && sectors.every((g) => g.sector && g.roles.length >= 1), 'todos los puestos tienen sector');
  assert.equal(sectors.reduce((n, g) => n + g.roles.length, 0), roles.length);
  const seen = new Map();
  for (const role of roles) {
    assert.ok(role.must.length >= 1, `«${role.name}» no pide nada`);
    assert.ok(role.must.length + role.nice.length <= 20, `«${role.name}» pide demasiado para ser una lista útil`);
    for (const name of [role.name, ...role.aliases]) {
      // Se comparan como se buscan: sin género, sin tildes y sin palabras vacías.
      const key = roleWords(name).join(' ');
      assert.ok(key, `«${name}» (${role.name}) se queda sin palabras al buscarlo`);
      assert.ok(!seen.has(key) || seen.get(key) === role.name, `«${name}» está en «${seen.get(key)}» y en «${role.name}»`);
      seen.set(key, role.name);
    }
    const items = [...role.must, ...role.nice].map(normalize);
    assert.equal(new Set(items).size, items.length, `«${role.name}» repite algo`);
  }
});

test('puestos: el analizador reconoce todo lo que piden las listas, con su peso', () => {
  for (const role of roles) {
    const { keywords, requirements } = extractJobKeywords(profileText(role), role.name, dict);
    assert.equal(requirements.length, role.must.length + role.nice.length, `«${role.name}»: no se lee una cosa por línea`);
    for (const req of requirements) assert.ok(req.kw.length >= 1, `«${role.name}»: no se reconoce «${req.text}»`);
    const modeOf = (item) => {
      const req = requirements.find((r) => normalize(r.text) === normalize(item));
      return keywords.find((kw) => kw.id === req.kw[req.kw.length - 1]).mode;
    };
    for (const item of role.nice) assert.equal(modeOf(item), 'nice', `«${role.name}»: «${item}» debería ser valorable`);
  }
});

test('puestos: un CV que dice todo lo de la lista lo cubre entero, y uno que no dice nada, nada', () => {
  for (const role of roles) {
    const said = (item) => `• Trabajé con ${item === 'Inglés' ? 'inglés (nivel B2)' : item} en los proyectos del equipo durante todo este periodo, con buenos resultados.`;
    const lines = ['Marta Ruiz', role.name, 'marta@example.com | 600 111 222', 'Experiencia profesional', `${role.name}, Acme 01/2020 – Actualidad`, ...[...role.must, ...role.nice].map(said)];
    const full = analyze({ lines, meta, jdText: profileText(role), title: role.name, dict, now, generic: true });
    const missing = full.match.keywords.filter((kw) => !kw.found && !kw.neutral).map((kw) => kw.label);
    assert.deepEqual(missing, [], `«${role.name}»: no encuentra ${missing.join(', ')}`);
    assert.ok(computeScores(full).match >= 85, `«${role.name}»: con todo en el CV encaja solo ${computeScores(full).match}`);
    const empty = analyze({ lines: ['Marta Ruiz', 'marta@example.com | 600 111 222', 'Experiencia', 'Cuidé de mi jardín durante dos años.'], meta, jdText: profileText(role), title: role.name, dict, now, generic: true });
    assert.ok(computeScores(empty).match <= 10, `«${role.name}»: un CV sin nada encaja ${computeScores(empty).match}`);
  }
});

test('puestos: se encuentra el puesto aunque se escriba de otra forma', () => {
  const name = (text) => (findRole(roles, text) || {}).name;
  assert.equal(name('Analista de datos'), 'Analista de datos');
  assert.equal(name('analista de datos junior (H/M)'), 'Analista de datos');
  assert.equal(name('Data Analyst'), 'Analista de datos');
  assert.equal(name('Responsable de Marketing Digital en Valencia'), 'Responsable de marketing digital');
  assert.equal(name('Enfermera'), 'Enfermero');
  assert.equal(name('Mozo de almacén'), 'Mozo de almacén');
  assert.equal(name('técnico PRL'), 'Técnico de prevención de riesgos laborales');
  assert.equal(name('Astronauta'), undefined);
  assert.equal(name(''), undefined);
  assert.equal(name('a'), undefined);
  // Femeninos, barras y coletillas de los anuncios.
  assert.equal(name('mozo/a de almacén'), 'Mozo de almacén');
  assert.equal(name('Administrativa contable'), 'Contable');
  assert.equal(name('Profesora de inglés'), 'Profesor de idiomas');
  assert.equal(name('Camarero/a de pisos'), 'Camarero de pisos');
  assert.equal(name('Técnico/a de Recursos Humanos (H/M)'), 'Técnico de recursos humanos');
  assert.equal(name('Limpiadora'), 'Personal de limpieza');
  assert.equal(name('Dependienta'), 'Dependiente');
  assert.equal(name('Abogada'), 'Abogado');
  assert.equal(name('Operaria de producción'), 'Operario de producción');
  assert.equal(name('Cuidadora de personas mayores'), 'Cuidador');
  assert.equal(name('Conductor de camión'), 'Conductor de camión');
  assert.equal(name('Cocinero'), 'Cocinero');
  assert.equal(name('Ayudante de cocina'), 'Ayudante de cocina');
  // Una palabra suelta que no distingue un puesto no elige ninguno.
  for (const vague of ['técnico', 'auxiliar', 'director', 'ingeniero', 'ventas']) assert.equal(name(vague), undefined, vague);
});

test('puestos: cuando no hay uno exacto se proponen los parecidos', () => {
  const names = (text) => suggestRoles(roles, text).map((r) => r.name);
  assert.deepEqual(names('enferm'), ['Enfermero', 'Auxiliar de enfermería']);
  assert.ok(names('almacén').includes('Mozo de almacén') && names('almacén').includes('Jefe de almacén'));
  assert.ok(names('ingeniero').length === 5 && names('ingeniero').every((n) => /ingenier|desarrollador/i.test(n)));
  assert.ok(names('ventas').includes('Comercial'));
  assert.equal(names('técnico de marketing y ventas')[0], 'Técnico de marketing');
  assert.deepEqual(names('astronauta'), []);
  assert.deepEqual(names('técnico'), [], 'una palabra que no distingue no propone 265 puestos');
  assert.deepEqual(names(''), []);
});

test('puesto en general: el análisis no habla de una oferta que no existe', () => {
  const role = findRole(roles, 'Analista de datos');
  const jd = profileText(role);
  const english = ['Jane Doe', 'Data analyst', 'jane@example.com | +44 20 7946 0000', 'Experience', 'Data analyst, Acme 01/2021 – Present', '• Built dashboards in Power BI and wrote SQL queries for the sales team every week.', '• Automated the monthly reporting with Python and reduced the time needed by 40%.', 'Education', 'BSc in Mathematics, University of Leeds 2016 – 2019', 'Skills', 'SQL, Python, Excel, Power BI', 'Languages', 'English: native'];
  const report = analyze({ lines: english, meta, jdText: jd, title: role.name, dict, now, generic: true });
  assert.equal(report.generic, true);
  assert.deepEqual(report.notices, [], 'ni aviso de idioma ni de oferta corta');
  assert.ok(!('generic' in analyze({ lines: english, meta, jdText, title, dict, now })), 'una oferta normal no lleva la marca');
  const steps = nextSteps(report);
  assert.match(steps.steps[0].title, /que suelen? pedirse$/);
  for (const step of steps.steps) assert.ok(!/oferta/.test(step.title), step.title);
  const nothing = analyze({ lines: english, meta, jdText: 'Requisitos\n- Ser majo', title: 'Astronauta', dict, now, generic: true });
  assert.match(nothing.notices[0], /No he reconocido nada concreto en la lista del puesto/);
});

test('puesto en general: los mensajes para la IA piden un CV para el puesto, no para una oferta', () => {
  const role = findRole(roles, 'Analista de datos');
  const jd = profileText(role);
  const report = analyze({ lines: read('cv-flojo.txt').split('\n'), meta, jdText: jd, title: role.name, dict, now, generic: true });
  const tableau = idOf(report, 'Tableau');
  const ctx = { title: role.name, jdText: jd, cvText: 'TEXTO DEL CV', answers: { [tableau]: 'yes' }, details: { [tableau]: 'en la oferta comercial de 2023' }, generic: true };
  for (const direct of [true, false]) {
    const { prompts } = buildPrompts(report, [], { ...ctx, direct });
    assert.ok(!prompts.some((p) => p.id === 'cover'), 'sin oferta no hay carta de presentación');
    assert.ok(prompts.some((p) => p.id === 'interview'));
    for (const p of prompts) {
      const own = p.text.replace('en la oferta comercial de 2023', '');
      assert.ok(!/\b(la|esta) oferta\b/i.test(own), `«${p.id}» (${direct ? 'directo' : 'con preguntas'}) habla de una oferta: ${(own.match(/.{0,40}\b(la|esta) oferta\b.{0,30}/i) || [])[0]}`);
      assert.ok(!/\b(la|esta) oferta\b/i.test(`${p.title} ${p.why}`), `«${p.id}»: ${p.title} / ${p.why}`);
    }
    const full = prompts[0].text;
    assert.match(full, /preparar mi CV para las ofertas de un puesto en general/);
    assert.match(full, /No hay una oferta concreta: debe servir para la mayoría/);
    assert.match(full, /Suele pedirse, LO TENGO[\s\S]*Tableau[^\n]*Dónde lo he usado: en la oferta comercial de 2023/, 'lo que escribe la persona no se toca');
    assert.match(full, /## Lo que suelen pedir las ofertas de este puesto \(lista orientativa\)\n\"\"\"\nRequisitos\n- SQL/);
    assert.match(full, /No menciones ninguna empresa/);
  }
  // Con una oferta de verdad, los mensajes no cambian.
  const normal = buildPrompts(run('cv-flojo.txt'), [], { title, jdText, cvText: 'TEXTO DEL CV' });
  assert.match(normal.prompts[0].text, /adaptar mi CV a una oferta concreta/);
  assert.ok(normal.prompts.some((p) => p.id === 'cover'));
});

test('puesto en general: se guarda marcado como tal', () => {
  const state = store.emptyState();
  const generic = store.createOffer(state, { title: 'Analista de datos', jdText: 'Requisitos\n- SQL', generic: true });
  const normal = store.createOffer(state, { title: 'Analista', jdText: 'Una oferta' });
  assert.equal(generic.generic, true);
  assert.ok(!('generic' in normal));
  const copy = store.emptyState();
  store.importState(copy, store.exportState(state));
  assert.equal(copy.offers.find((o) => o.title === 'Analista de datos').generic, true);
});

test('puestos: se enseñan en orden alfabético, también dentro de cada sector', () => {
  const inOrder = (names) => names.every((n, i) => i === 0 || names[i - 1].localeCompare(n, 'es', { sensitivity: 'base' }) <= 0);
  const all = sortedRoles(roles).map((r) => r.name);
  assert.equal(all.length, roles.length);
  assert.ok(inOrder(all));
  assert.equal(all[0], 'Abogado');
  assert.ok(all.indexOf('Óptico optometrista') > all.indexOf('Odontólogo') && all.indexOf('Óptico optometrista') < all.indexOf('Organizador de eventos'), 'las tildes no mandan al final');
  const sectors = rolesBySector(roles);
  assert.ok(inOrder(sectors.map((g) => g.sector)));
  for (const group of sectors) assert.ok(inOrder(group.roles.map((r) => r.name)), group.sector);
  assert.notEqual(roles[0].name, 'Abogado', 'el archivo no hace falta tenerlo ordenado');
});

test('respuestas recordadas: un análisis nuevo hereda lo ya respondido, salvo idiomas y años', () => {
  const state = store.emptyState();
  const old = store.createOffer(state, { title: 'A', jdText: 'x' });
  Object.assign(old.answers, { tableau: 'yes', matlab: 'no', r: 'some', 'lang:ingles': 'yes', 'exp:years': 'yes' });
  Object.assign(old.details, { tableau: 'en el TFM', matlab: 'no debe copiarse' });
  const example = store.createOffer(state, { title: 'Ejemplo', jdText: 'y' });
  example.example = true;
  example.answers.qlik = 'yes';
  const fresh = store.createOffer(state, { title: 'B', jdText: 'z' });
  fresh.answers.r = 'yes';
  const got = store.recallAnswers(state, fresh, ['tableau', 'matlab', 'r', 'qlik', 'lang:ingles', 'exp:years', 'docker']);
  assert.deepEqual(got, ['tableau', 'matlab']);
  assert.deepEqual(fresh.answers, { r: 'yes', tableau: 'yes', matlab: 'no' }, 'no pisa lo ya respondido ni copia del ejemplo');
  assert.deepEqual(fresh.details, { tableau: 'en el TFM' });
  assert.deepEqual(fresh.recalled, ['tableau', 'matlab']);
  // Manda la respuesta más reciente.
  const newer = store.createOffer(state, { title: 'C', jdText: 'w' });
  fresh.answers.tableau = 'some';
  assert.deepEqual(store.recallAnswers(state, newer, ['tableau']), ['tableau']);
  assert.equal(newer.answers.tableau, 'some');
  assert.deepEqual(store.recallAnswers(state, store.createOffer(state, { title: 'D', jdText: 'v' }), ['docker']), []);
});

test('PDF: el CV se genera como texto real, con sus páginas y sus referencias bien calculadas', () => {
  const { bytes, fileName, pages } = buildCvPdf(SAMPLE_CV.split('\n'), SAMPLE_TITLE);
  const pdf = Buffer.from(bytes).toString('latin1');
  assert.equal(fileName, 'CV Ludwing Driz - Responsable de marketing digital.pdf');
  assert.equal(pages, 1);
  assert.ok(pdf.startsWith('%PDF-1.4') && pdf.trimEnd().endsWith('%%EOF'));
  assert.ok(pdf.includes('/BaseFont /Helvetica /Encoding /WinAnsiEncoding'));
  // Cada referencia de la tabla apunta al principio de su objeto.
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.ok(pdf.slice(xref).startsWith('xref'));
  const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
  offsets.forEach((at, i) => assert.ok(pdf.slice(at).startsWith(`${i + 1} 0 obj`), `objeto ${i + 1}`));
  // La longitud declarada de cada bloque de dibujo es la real.
  for (const m of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)endstream/g)) assert.equal(m[2].length, Number(m[1]));
  // El texto va legible para una máquina: «Ludwing Driz» en hexadecimal.
  assert.ok(pdf.includes(`<${Buffer.from('Ludwing Driz', 'latin1').toString('hex')}> Tj`));
  // Un CV largo pasa a varias páginas y ninguna línea se sale por abajo.
  const long = buildCvPdf([...SAMPLE_CV.split('\n'), ...Array.from({ length: 150 }, (_, i) => `• Tarea número ${i} con «comillas», un 35 % y 60.000 €.`)]);
  assert.ok(long.pages >= 4);
  const text = Buffer.from(long.bytes).toString('latin1');
  assert.equal((text.match(/\/Type \/Page /g) || []).length, long.pages);
  for (const m of text.matchAll(/ ([\d.]+) Td </g)) assert.ok(Number(m[1]) >= 56, `línea a ${m[1]} puntos del borde`);
  assert.equal(buildCvPdf(['']).fileName, 'CV adaptado.pdf');
});

test('PDF: tildes, euro y símbolos raros; y las líneas caben en el ancho', () => {
  assert.deepEqual(toWinAnsi('ñ€•–'), [0xf1, 0x80, 0x95, 0x96]);
  assert.deepEqual(toWinAnsi('ő → ✓ 中'), [...'o - '].map((c) => c.charCodeAt(0)).concat([32, 63]));
  const lines = wrapText('Coordiné la base de 8.000 clientes en HubSpot y lancé catorce campañas con muy buenos resultados.', 'regular', 10.5, 200);
  assert.ok(lines.length >= 3);
  assert.equal(lines.map((l) => String.fromCharCode(...l)).join(' '), 'Coordiné la base de 8.000 clientes en HubSpot y lancé catorce campañas con muy buenos resultados.');
  assert.ok(wrapText('x'.repeat(300), 'bold', 12, 100).length > 5, 'una palabra interminable se corta');
});

test('puestos afines: el CV se ordena por lo que cubre de cada puesto', () => {
  const rank = (text) => rankRoles(text.split('\n'), roles, profileText, dict, now);
  const marketing = rank(SAMPLE_CV);
  assert.equal(marketing[0].role.name, 'Responsable de marketing digital');
  assert.ok(marketing[0].cover >= 40 && marketing[0].cover <= 100);
  assert.ok(marketing[0].found.includes('SEO') && marketing[0].found.includes('Google Ads'));
  assert.ok(marketing.every((r, i) => i === 0 || marketing[i - 1].cover >= r.cover), 'de más a menos');
  assert.ok(!marketing.some((r) => ['Soldador', 'Enfermero', 'Desarrollador backend'].includes(r.role.name)));
  assert.equal(rank(read('cv-bueno.txt'))[0].role.name, 'Analista de datos');
  assert.deepEqual(rank('Marta Ruiz\nmarta@example.com\nMe gusta pasear por el campo.'), []);
  // El idioma o un título no bastan para parecerse a un puesto.
  assert.deepEqual(rank('Marta Ruiz\nIdiomas\nInglés: C1\nFormación\nGrado en Historia, 2015 – 2019'), []);
});

test('títulos con las letras separadas: se reconocen, pero se avisa de que una máquina no los lee', () => {
  for (const yes of ['E X P E R I E N C I A', 'S O B R E M Í', 'M I T R AY E C T O R I A', 'E D U C A T I O N']) assert.ok(isSpacedOut(yes), yes);
  for (const no of ['Experiencia profesional', 'A B', 'Inglés: C1 y B2 de francés', 'SQL y R', 'a b c 1 2 3', 'Fui a la UE y a la ONU en 2019', '• Lancé 14 campañas']) assert.ok(!isSpacedOut(no), no);
  assert.equal(headingKey('E X P E R I E N C I A'), 'experience');
  assert.equal(headingKey('E X P E R I E N C I A  P R O F E S I O N A L'), 'experience');
  assert.equal(headingKey('M I T R AY E C T O R I A'), 'experience');
  assert.equal(headingKey('S O B R E M Í'), 'summary');
  assert.equal(headingKey('E S T U D I O S'), 'education');
  assert.equal(headingKey('L O Q U E S É H A C E R'), null);
  const lines = read('cv-bueno.txt').split('\n');
  const spaced = lines.map((l) => (headingKey(l) && !/[^\p{L} ]/u.test(l) ? l.trim().toUpperCase().split('').filter((c) => c !== ' ').join(' ') : l));
  assert.ok(spaced.some(isSpacedOut), 'el CV de prueba tiene títulos que separar');
  const normal = analyze({ lines, meta, jdText, title, dict, now });
  const report = analyze({ lines: spaced, meta, jdText, title, dict, now });
  const chars = report.leg.checks.find((c) => c.id === 'chars');
  assert.equal(chars.status, 'warn');
  assert.match(chars.title, /letras separadas/);
  assert.match(chars.detail, /letra a letra/);
  assert.equal(normal.leg.checks.find((c) => c.id === 'chars').status, 'ok');
  // Las secciones siguen reconociéndose, así que el resto del análisis no se pierde.
  for (const id of ['sec_experience', 'sec_education', 'sec_skills']) assert.equal(report.leg.checks.find((c) => c.id === id).status, normal.leg.checks.find((c) => c.id === id).status, id);
  assert.equal(computeScores(report).match, computeScores(normal).match);
  assert.ok(computeScores(report).leg < computeScores(normal).leg);
});

test('tablas en PDF: se detectan las celdas alineadas, no las fechas a la derecha ni las listas normales', () => {
  const cell = (str, x, y) => ({ str, x, y, w: str.length * 5, h: 10 });
  const normal = [];
  for (let i = 0; i < 12; i++) {
    normal.push(cell('Técnico de marketing digital en Muebles Lares', 50, 700 - i * 30));
    normal.push(cell('02/2022 – Actualidad', 450, 700 - i * 30));
    normal.push(cell('• Lancé 14 campañas en Google Ads con buen resultado', 50, 686 - i * 30));
  }
  assert.equal(layoutPage(normal, 595).tables, 0);
  const table = [cell('Ana López', 50, 780), cell('ana@example.com | 600 123 456 | Valencia', 50, 765)];
  [['02/2022 – Hoy', 'Técnico de marketing', 'Campañas en Google Ads'], ['09/2019 – 01/2022', 'Ayudante de marketing', 'Contenidos para el blog'], ['2015 – 2019', 'Grado en Publicidad', 'Universitat de València']]
    .forEach((rowCells, r) => rowCells.forEach((text, c) => table.push(cell(text, 50 + c * 180, 700 - r * 30))));
  const withTable = layoutPage(table, 595);
  assert.equal(withTable.tables, 1);
  assert.equal(withTable.columns, false);
  // Dos tablas separadas por texto normal cuentan como dos.
  const two = [...table, cell('Habilidades', 50, 560)];
  [['Google Ads', 'SEO', 'HubSpot'], ['Meta Ads', 'Email marketing', 'Excel']].forEach((rowCells, r) => rowCells.forEach((text, c) => two.push(cell(text, 50 + c * 180, 530 - r * 20))));
  assert.equal(layoutPage(two, 595).tables, 2);
  // Una sola fila con tres tramos no es una tabla.
  assert.equal(layoutPage([cell('Inglés', 50, 700), cell('Francés', 230, 700), cell('Alemán', 410, 700), cell('Texto normal debajo de la fila', 50, 680)], 595).tables, 0);

  const report = analyze({ lines: read('cv-bueno.txt').split('\n'), meta: { ...meta, tables: 2 }, jdText, title, dict, now });
  const columns = report.leg.checks.find((c) => c.id === 'columns');
  assert.equal(columns.status, 'warn');
  assert.match(columns.title, /Hay tablas/);
  assert.match(columns.detail, /fila a fila/);
  assert.ok(computeScores(report).leg < computeScores(run('cv-bueno.txt')).leg);
  assert.equal(run('cv-bueno.txt', { columns: true }).leg.checks.find((c) => c.id === 'columns').status, 'fail', 'las columnas siguen mandando');
});

test('experiencia: se distingue la total de la que es en puestos relacionados con lo que se pide', () => {
  const expNote = (cv, offer) => analyze({ lines: cv.split('\n'), meta, jdText: offer, title: 'x', dict, now }).match.keywords.find((k) => k.type === 'exp');
  // En el ejemplo, los dos puestos son de marketing: toda la experiencia cuenta.
  const all = expNote(SAMPLE_CV, SAMPLE_OFFER);
  assert.equal(all.found, true);
  assert.match(all.note, /suman unos 7,3 años de experiencia, en puestos donde mencionas Marketing digital/);
  // Siete años de camarera y casi dos de marketing: se cumple el total, pero se avisa.
  const mixed = 'Ana\nana@example.com | 600111222\nExperiencia profesional\nCamarera, Bar Sol 01/2015 – 12/2021\n• Atendí la sala y la caja.\nTécnico de marketing digital, Lares 01/2025 – Actualidad\n• Campañas de marketing digital en Google Ads.\nFormación\nGrado en Publicidad 2010 – 2014';
  const partial = expNote(mixed, SAMPLE_OFFER);
  assert.equal(partial.found, true, 'la nota no cambia: el total se cumple');
  assert.match(partial.note, /8,9 años de experiencia en total, pero solo unos 1,9 en puestos donde mencionas Marketing digital/);
  assert.match(partial.note, /puede que no llegues/);
  // Si la oferta no dice en qué, no hay nada con lo que comparar.
  assert.match(expNote(mixed, 'Requisitos\n- Al menos 2 años de experiencia.\n- Excel').note, /en total; comprueba que sean en puestos parecidos/);
  // Sin llegar al total, el mensaje es el de siempre.
  assert.match(expNote(mixed, 'Requisitos\n- Al menos 12 años de experiencia en marketing digital.').note, /por debajo de los 12 que pide la oferta/);

  // El puesto y la empresa encima de las fechas son de ese puesto, no del anterior.
  const stacked = parseCv('Ana\nana@example.com\nExperiencia profesional\nBar Sol\nCamarera\n01/2015 – 12/2021\n• Atendí la sala.\nLares\nTécnico de marketing digital\n01/2022 – Actualidad\n• Campañas.'.split('\n'), now).jobs;
  assert.deepEqual(stacked.map((j) => j.text.split('\n')[1]), ['Camarera', 'Técnico de marketing digital']);
  assert.ok(!stacked[0].text.includes('Lares'));
  assert.equal(stacked[0].months.length, 84);
  assert.deepEqual(parseCv(['Ana', 'Formación', 'Grado 2010 – 2014'], now).jobs, []);
});

test('sin conexión: la lista de sw.js coincide con los archivos de la página', () => {
  const listed = [...fs.readFileSync(new URL('../site/sw.js', import.meta.url), 'utf8').match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './').sort();
  const root = new URL('../site/', import.meta.url);
  const skip = /(^|\/)LICENSE|^404\.html$|^index\.html$|^sw\.js$|^img\/vista-previa\.png$/;
  const actual = fs.readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath.slice(root.pathname.length)}/${entry.name}`.replace(/^\//, '').replaceAll('\\', '/'))
    .filter((file) => !skip.test(file))
    .sort();
  assert.deepEqual(listed, actual);
});

test('candidaturas: el estado se guarda con la oferta y viaja en la copia', () => {
  const state = store.emptyState();
  const offer = store.createOffer(state, { title: 'Analista', jdText: 'Requisitos\n- SQL' });
  store.setStatus(offer, 'sent');
  assert.equal(offer.status, 'sent');
  const copy = store.emptyState();
  store.importState(copy, store.exportState(state));
  assert.equal(copy.offers[0].status, 'sent');
  store.setStatus(offer, 'inventado');
  assert.equal('status' in offer, false, 'un estado desconocido vuelve a «sin enviar»');
  store.setStatus(offer, 'interview');
  store.setStatus(offer, '');
  assert.equal('status' in offer, false);
  assert.deepEqual(store.STATUSES.map(([id]) => id), ['', 'sent', 'interview', 'offer', 'closed']);
});

test('oferta: «Se valora» abre los extras y lo que va tras «idealmente» no es requisito', () => {
  const offer = 'Requisitos\n- Experiencia de 3 años en venta consultiva B2B, idealmente con Salesforce.\n- Paquete Office.\nSe valora\n- Inglés y francés.\n- Conocimiento de neumática.';
  const jd = extractJobKeywords(offer, 'Comercial', dict);
  const mode = Object.fromEntries(jd.keywords.map((k) => [k.label, k.mode]));
  assert.deepEqual(jd.requirements.map((r) => r.mode), ['must', 'must', 'nice', 'nice'], '«Se valora» no es un requisito más');
  assert.equal(mode.B2B, 'must');
  assert.equal(mode.Salesforce, 'nice', 'lo que sigue a «idealmente» es un extra');
  assert.equal(mode['Paquete Office'], 'must');
  assert.equal(mode['Francés'], 'nice');
  // Una frase que es toda ella un extra lo sigue siendo.
  const whole = extractJobKeywords('Requisitos\n- Excel.\n- Valorable inglés y Salesforce.', 'Comercial', dict);
  assert.deepEqual(whole.requirements.map((r) => r.mode), ['must', 'nice']);
});

test('diccionario: términos de oficios que antes se leían mal o no se leían', () => {
  const ids = (text) => findEntries(prepare(text), dict).map((h) => h.entry.id);
  assert.deepEqual(ids('event sourcing'), ['event-sourcing'], 'no es «compras»');
  assert.deepEqual(ids('administración de medicación'), ['administracion-de-medicacion'], 'no es trabajo administrativo');
  assert.deepEqual(ids('asesoramiento de imagen'), ['asesoria-de-imagen']);
  assert.deepEqual(ids('Certificado negativo de delitos de naturaleza sexual'), ['certificado-de-delitos-sexuales']);
  for (const term of ['cuidados paliativos', 'mechas y balayage', 'cableado estructurado', 'trato con el cliente', 'experiencia docente', 'LOMLOE']) assert.ok(ids(term).length, term);
});

test('CV: fechas sin fin, con día y «a la actualidad», y más nombres de sección', () => {
  const at = new Date('2026-12-06');
  const months = (dates) => {
    const cv = parseCv(['Ana Pérez', 'ana@example.com', 'Experiencia profesional', `Técnico, Empresa ${dates}`, '• Hice cosas.'], at);
    return [cv.dateRanges, cv.experienceMonths];
  };
  assert.deepEqual(months('Desde 2020'), [1, 84]);
  assert.deepEqual(months('Desde marzo de 2020'), [1, 82]);
  assert.deepEqual(months('Since March 2020'), [1, 82]);
  assert.deepEqual(months('01/03/2019 - 30/06/2021'), [1, 28], 'el día se ignora');
  assert.deepEqual(months('2019 a la actualidad'), [1, 96]);
  assert.deepEqual(months('Marzo de 2019 - en curso'), [1, 94]);
  assert.deepEqual(months('Desde 2020 hasta 2022'), [1, 36], 'con fecha de fin no cuenta dos veces ni llega a hoy');
  assert.deepEqual(months('03/2021 – 06/2023'), [1, 28], 'lo de siempre sigue igual');
  assert.deepEqual(months('03/19 - 05/21'), [1, 27], 'año con dos cifras');
  assert.deepEqual(months('11/98 – 02/01'), [1, 28], 'del siglo pasado');
  assert.deepEqual(months('06/22 - actualidad'), [1, 55]);
  assert.deepEqual(months('con atención 24/7 y nota 9/10'), [0, null], 'no toda fracción es una fecha');
  for (const [name, key] of [['Vida laboral', 'experience'], ['Prácticas', 'experience'], ['Competencias digitales', 'skills'], ['Datos de contacto', 'other'], ['Permisos y carnets', 'other']]) {
    assert.equal(headingKey(name), key, name);
  }
});

// --- Inglés -------------------------------------------------------------------------------

/** Ejecuta algo con la página en inglés y la devuelve al español, que es como corren las demás pruebas. */
function inEnglish(run) {
  setLang('en');
  try {
    return run();
  } finally {
    setLang('es');
  }
}
const SPANISH_RE = /[áéíóúñ¿¡«»]/i;

test('inglés: no queda ningún texto de la página sin su versión', () => {
  const same = new Set(['ATS CV Checker', 'Ludwing Driz', 'Google Ads', 'Meta Ads', 'SEO', 'email marketing', 'Email marketing', 'HubSpot',
    'Google Analytics', 'ChatGPT', 'Claude', 'Gemini', 'CV Ludwing Driz.docx', 'EN', 'EN: switch to English']);
  const used = new Set();
  for (const file of ['index.html', '404.html']) {
    const html = fs.readFileSync(new URL(`../site/${file}`, import.meta.url), 'utf8');
    const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/g, '<x>');
    const texts = [
      ...[...body.matchAll(/>([^<]+)</g)].map((m) => m[1].replace(/\s+/g, ' ').trim()).filter((t) => /\p{L}/u.test(t) || /\d\.\d/.test(t)),
      ...[...body.matchAll(/\b(?:placeholder|aria-label|title|alt)="([^"]+)"/g)].map((m) => m[1]),
      ...[...html.matchAll(/<meta (?:name="description"|property="og:(?:title|description|image:alt)") content="([^"]+)"/g)].map((m) => m[1]),
      html.match(/<title>([^<]+)<\/title>/)[1],
    ];
    for (const text of texts) {
      used.add(text);
      assert.ok(PAGE_EN[text] || same.has(text), `${file}: falta la versión en inglés de «${text}»`);
    }
  }
  for (const [es, en] of Object.entries(PAGE_EN)) {
    assert.ok(used.has(es), `page-en.js traduce un texto que ya no está en la página: «${es}»`);
    assert.ok(!SPANISH_RE.test(en), `la versión en inglés de «${es}» tiene español`);
  }
});

test('inglés: el análisis del ejemplo y los mensajes para la IA salen en inglés', () => inEnglish(() => {
  const { title, offer, cv } = sample();
  assert.equal(guessTitle(offer), title);
  const report = analyze({ lines: cv.split('\n'), meta: { ...meta, fileName: 'Example CV.pdf' }, jdText: offer, title, dict, now });
  const texts = [
    ...[...report.leg.checks, ...report.qual.checks].flatMap((c) => [c.title, c.detail]),
    ...report.notices,
    ...report.match.keywords.flatMap((k) => [k.label, k.note || '']),
    ...nextSteps(report, [], {}).steps.flatMap((s) => [s.title, s.detail]),
  ];
  for (const text of texts) assert.ok(!SPANISH_RE.test(text), `texto en español: «${text}»`);
  const labels = report.match.keywords.map((k) => k.label);
  assert.ok(labels.includes('Spanish B2') && labels.includes('University degree') && labels.includes('3 years of experience'), labels.join(', '));
  assert.match(report.match.keywords.find((k) => k.type === 'lang').note, /asks for B2 and your CV says B1/);

  for (const options of [{}, { direct: false }, { generic: true }]) {
    const { prompts } = buildPrompts(report, [], { title, jdText: offer, cvText: cv, ...options });
    assert.ok(prompts.length >= 4);
    for (const p of prompts) assert.ok(!SPANISH_RE.test(p.title + p.why + p.text), `mensaje «${p.title}» con español`);
    assert.match(prompts[0].text, /=== END OF CV ===/);
    assert.equal(prompts.some((p) => p.id === 'cover'), !options.generic, 'sin oferta no hay carta');
  }
  assert.equal(cleanAiText('Here it is:\n=== CV ===\nAnn Lee\nSkills\nSQL\n=== END OF CV ===\nI added nothing.').text, 'Ann Lee\nSkills\nSQL');
}));

test('inglés: el mismo análisis da la misma nota en los dos idiomas', () => {
  const { offer, cv, title } = sample();
  const run = () => analyze({ lines: cv.split('\n'), meta, jdText: offer, title, dict, now });
  const es = run();
  const en = inEnglish(run);
  assert.deepEqual(computeScores(en, []), computeScores(es, []));
  assert.notEqual(en.leg.checks[0].title, es.leg.checks[0].title);
});

test('inglés: los puestos tienen su lista y el analizador la entiende igual que la española', () => inEnglish(() => {
  const rolesEn = parseRoles(fs.readFileSync(new URL('../site/data/roles-en.txt', import.meta.url), 'utf8'));
  assert.equal(rolesEn.length, roles.length);
  assert.deepEqual(rolesBySector(rolesEn).map((g) => g.roles.length).sort(), rolesBySector(roles).map((g) => g.roles.length).sort());
  for (const role of rolesEn) {
    assert.ok(!SPANISH_RE.test(role.name + role.sector + role.must.join() + role.nice.join()), `puesto con español: ${role.name}`);
    assert.equal(findRole(rolesEn, role.name), role);
    const text = profileText(role);
    const { keywords, requirements } = extractJobKeywords(text, role.name, dict);
    assert.equal(requirements.length, role.must.length + role.nice.length, `${role.name}: un requisito por línea`);
    assert.ok(requirements.every((r) => r.kw.length), `${role.name}: hay líneas que el diccionario no reconoce`);
    assert.ok(keywords.length >= role.must.length, role.name);
  }
}));
