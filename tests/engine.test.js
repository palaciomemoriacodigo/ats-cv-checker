import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { compileDict, extractJobKeywords, findEntries, prepare } from '../site/js/keywords.js';
import { analyze, computeScores, nextSteps } from '../site/js/scoring.js';
import { compareReports } from '../site/js/compare.js';
import { buildPrompts } from '../site/js/prompts.js';
import { parseCv, headingKey } from '../site/js/cvparse.js';
import { layoutPage, cleanOddChars } from '../site/js/layout.js';
import * as store from '../site/js/storage.js';
import { stem, detectLang, normalize } from '../site/js/textutils.js';

const read = (name) => fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const dict = compileDict(JSON.parse(fs.readFileSync(new URL('../site/data/skills.json', import.meta.url), 'utf8')));
const jdText = read('oferta-analista.txt');
const title = 'Analista de Datos (Logística)';
const meta = { kind: 'pdf', pages: 1, columns: false, images: 0, tables: 0, oddChars: 0, fileName: 'cv.pdf' };
const now = new Date('2026-11-30');
const run = (name, extra = {}) => analyze({ lines: read(name).split('\n'), meta: { ...meta, ...extra }, jdText, title, dict, now });
const labels = (text) => [...new Set(findEntries(prepare(text), dict).map((h) => h.entry.label))].sort();

test('el diccionario no tiene identificadores repetidos', () => {
  const ids = dict.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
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
  assert.deepEqual(prompts.map((p) => p.id), ['full', 'missing', 'numbers', 'style', 'summary']);
  assert.ok(prompts[0].text.includes('Power BI (requisito)'));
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

test('oferta real: los prompts separan lo que se redacta de lo que es un hecho', () => {
  const { prompts } = buildPrompts(healthReport(cvData), [], { title: 'Data analyst' });
  const full = prompts[0].text;
  assert.match(full, /no refleja[\s\S]*MATLAB \(requisito\)/);
  assert.match(full, /no se resuelven redactando[\s\S]*Inglés C1/);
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

test('por dónde empezar: ordena las acciones por los puntos que darían', () => {
  const report = healthReport(cvData);
  const { steps, facts } = nextSteps(report);
  assert.equal(steps[0].id, 'skills');
  assert.match(steps[0].detail, /MATLAB/);
  assert.ok(steps.length <= 3 && steps.every((s, i) => i === 0 || s.gain <= steps[i - 1].gain));
  assert.deepEqual(facts.map((k) => k.label), ['Inglés C1']);
  // La ganancia anunciada coincide con lo que sube la nota al cubrir esos requisitos.
  const ids = report.match.keywords.filter((k) => !k.found && !k.neutral && k.type !== 'lang').map((k) => k.id);
  assert.equal(computeScores(report, ids).total >= computeScores(report).total, true);
  const scanned = analyze({ lines: ['CV'], meta, jdText: health, title: 'Data analyst', dict, now });
  assert.deepEqual(nextSteps(scanned).steps.map((s) => s.id), ['text']);
});
