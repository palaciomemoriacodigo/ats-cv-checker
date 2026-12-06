// Genera los mensajes (prompts) que el usuario puede copiar en su propia IA, a partir de lo detectado.
//
// Por defecto son «directos»: la IA debe devolver el resultado terminado, sin hacer preguntas y
// sin dejar huecos para rellenar; lo que no sabe, lo omite. Con `ctx.direct === false` vuelve el
// modo en el que pregunta antes de escribir.

import { needsContext, honestPlan } from './scoring.js';
import { CV_START, CV_END } from './aitext.js';
import { getLang } from './i18n.js';
import { buildPromptsEn } from './prompts-en.js';

const ROLE = 'Eres un consultor de selección con experiencia en procesos que filtran candidaturas con ATS (sistemas de seguimiento de candidatos). Vas a ayudarme a adaptar mi CV a una oferta concreta sin faltar a la verdad.';

const NO_BLANKS = 'no dejes huecos, corchetes, «XX» ni notas para que yo complete nada';

const NO_QUESTIONS = `No me hagas preguntas ni me pidas confirmación: responde directamente con el resultado terminado, listo para usar tal cual. Si te falta un dato (una cifra, un resultado, dónde usé algo), no lo inventes ni lo preguntes: escribe la frase sin ese dato. Y ${NO_BLANKS}.`;

const rules = (direct) => `## Reglas
- No inventes experiencia, cifras, títulos, fechas, niveles de idioma ni herramientas. ${direct ? 'Si te falta un dato, escribe la frase sin él: no dejes huecos ni corchetes.' : 'Si te falta un dato, pregúntamelo.'} Si dudas de si algo es cierto, no lo pongas.
- Un CV con algo falso me perjudica: me lo pueden preguntar en la entrevista. Prefiero un CV que encaje menos y sea verdad.
- Usa los términos tal como los escribe la oferta cuando describan algo que de verdad he hecho.
- Cada palabra clave debe aparecer dentro de una frase que explique dónde la apliqué, no solo en una lista, y no más de dos o tres veces en todo el CV.
- Formato legible por un ATS: una sola columna, sin tablas, sin iconos ni imágenes, con encabezados estándar (Perfil profesional, Experiencia profesional, Formación, Habilidades, Idiomas) y fechas con el mismo formato en todo el documento.
- Escribe en el idioma de la oferta.`;

function dataBlock({ title, jdText, cvText }) {
  const jd = jdText ? jdText.trim() : '[Pega aquí el texto completo de la oferta]';
  const cv = cvText ? cvText.trim() : '[Pega aquí el texto completo de tu CV]';
  return `## Puesto
${title || '[Título del puesto]'}

## Oferta
"""
${jd}
"""

## Mi CV actual
"""
${cv}
"""`;
}

/** Sin oferta delante, los mensajes hablan de lo que suele pedirse para el puesto. Frases completas, para no tocar nada que haya escrito la persona. */
const GENERIC = [
  ['Vas a ayudarme a adaptar mi CV a una oferta concreta sin faltar a la verdad.', 'Vas a ayudarme a preparar mi CV para las ofertas de un puesto en general, sin faltar a la verdad. No hay una oferta concreta: debe servir para la mayoría de las de ese puesto.'],
  ['tal como los escribe la oferta', 'tal como suelen escribirlos las ofertas de este puesto'],
  ['- Escribe en el idioma de la oferta.', '- Escribe en el idioma de mi CV.\n- No menciones ninguna empresa ni adaptes el CV a un anuncio en particular.'],
  ['La oferta lo pide, LO TENGO', 'Suele pedirse, LO TENGO'],
  ['La oferta lo pide y solo lo tengo', 'Suele pedirse y solo lo tengo'],
  ['La oferta lo pide y NO LO TENGO', 'Suele pedirse y NO LO TENGO'],
  ['La oferta lo pide, mi CV no lo dice', 'Suele pedirse, mi CV no lo dice'],
  ['lo que más pesa en esta oferta', 'lo que más suele pesar en las ofertas de este puesto'],
  ['«requisito de la oferta → frase del CV que lo cubre»', '«requisito habitual → frase del CV que lo cubre»'],
  ['Adaptar el CV completo a esta oferta', 'Preparar el CV para las ofertas de este puesto'],
  ['relevante para esta oferta', 'relevante para este puesto'],
  ['ha comparado mi CV con la oferta.', 'ha comparado mi CV con una lista orientativa de lo que suelen pedir las ofertas de este puesto.'],
  ['cosas que la oferta pide y mi CV no dice', 'cosas que suelen pedirse y mi CV no dice'],
  ['el encaje con la oferta', 'el encaje con el puesto'],
  ['usando el término de la oferta', 'usando el término habitual en las ofertas'],
  ['Dime cuánto pesa en esta oferta', 'Dime cuánto suele pesar en este puesto'],
  ['más relevantes para esta oferta', 'más relevantes para este puesto'],
  ['tal como aparece en la oferta', 'tal como lo he escrito arriba'],
  ['requisitos de la oferta en mi CV', 'requisitos habituales del puesto en mi CV'],
  ['preparar la entrevista de una oferta concreta', 'preparar entrevistas para este puesto en general'],
  ['requisitos principales de la oferta', 'requisitos habituales del puesto'],
  ['que demuestren que he leído la oferta', 'que demuestren interés por el puesto'],
  ['- Trabaja en el idioma de la oferta.', '- Trabaja en el idioma de mi CV.'],
  ['lo que la oferta pide y tú no tienes', 'lo que suele pedirse y tú no tienes'],
  ['## Oferta\n', '## Lo que suelen pedir las ofertas de este puesto (lista orientativa)\n'],
  ['[Pega aquí el texto completo de la oferta]', '[Pega aquí la lista de lo que suele pedirse]'],
];
const toGeneric = (text) => GENERIC.reduce((acc, [from, to]) => acc.split(from).join(to), text);

const list = (items) => items.map((i) => `- ${i}`).join('\n');
const tag = (k) => `${k.label}${k.mode === 'must' ? ' (requisito)' : k.mode === 'nice' ? ' (valorable)' : ''}`;

/** Lo que hay que contarle a la IA: qué se tiene, qué se tiene a medias, qué no y qué está sin confirmar. */
function diagnose(report, ignored, answers) {
  const skip = new Set(ignored);
  const active = report.match.keywords.filter((k) => !skip.has(k.id) && !k.neutral);
  const activeIds = new Set(active.map((k) => k.id));
  const plan = honestPlan(report, ignored, answers);
  return {
    have: plan.have.slice(0, 15),
    partial: plan.partial.slice(0, 15),
    lack: plan.lack,
    pending: plan.pending.slice(0, 15),
    unread: (report.match.requirements || []).filter((r) => !r.kw.some((id) => activeIds.has(id))).map((r) => r.text).slice(0, 8),
    listOnly: active.filter((k) => k.found && !k.inContext && needsContext(k)).sort((a, b) => b.weight - a.weight).slice(0, 10),
  };
}

/** Cómo decirle a la IA un requisito que es un hecho (idioma, años, titulación). */
function factLine(k) {
  if (k.type === 'lang') return `${k.label}: mi CV indica un nivel inferior o no menciona el idioma`;
  if (k.type === 'exp') return `${k.label}: las fechas de mi CV suman menos tiempo`;
  if (k.type === 'edu') return `${k.label}: mi CV no indica una titulación de ese nivel`;
  return tag(k);
}

/**
 * @param {object} report informe de analyze()
 * @param {string[]} ignored ids de palabras clave que el usuario ha descartado
 * @param {object} ctx
 * @param {string} ctx.title título del puesto
 * @param {string} [ctx.jdText] texto de la oferta, si se quiere incluir
 * @param {string} [ctx.cvText] texto del CV, si se quiere incluir
 * @param {Object<string, 'yes'|'some'|'no'>} [ctx.answers] lo que el usuario dice tener de cada cosa que falta
 * @param {Object<string, string>} [ctx.details] dónde o para qué ha usado lo que dice tener
 * @param {boolean} [ctx.generic] true si no hay oferta y `jdText` es la lista de lo que suele pedirse para el puesto
 * @param {boolean} [ctx.direct] true (por defecto): la IA no pregunta ni deja huecos; false: pregunta antes de escribir
 * @returns {{prompts: {id: string, title: string, why: string, text: string, group?: string}[], manual: {title: string, detail: string}[]}}
 */
export function buildPrompts(report, ignored, ctx) {
  const direct = ctx.direct !== false;
  const details = ctx.details || {};
  const diagnosis = diagnose(report, ignored, ctx.answers || {});
  if (getLang() === 'en') {
    const manual = report.leg.checks.filter((c) => c.status !== 'ok').map((c) => ({ title: c.title, detail: c.detail }));
    return { prompts: buildPromptsEn(report, { ...ctx, ignored }, diagnosis), manual };
  }
  const { have, partial, lack, pending, unread, listOnly } = diagnosis;
  const ex = report.qual.examples || {};
  const status = Object.fromEntries(report.qual.checks.map((c) => [c.id, c.status]));
  // Tras los textos largos de la oferta y el CV se repite la instrucción: es lo último que lee la IA.
  const closing = (what) => (direct ? `\n\n## Importante\nNo me hagas preguntas ni me pidas confirmación, y no dejes huecos ni corchetes por rellenar. Responde ahora directamente con ${what}.` : '');
  const data = dataBlock(ctx);
  const RULES = rules(direct);
  const prompts = [];
  const titleMissing = ctx.title && report.match.title !== null && report.match.title < 1;
  const owned = (k) => `${factLine(k)}${(details[k.id] || '').trim() ? `. Dónde lo he usado: ${details[k.id].trim()}` : ''}`;

  // Lo que la oferta pide y mi CV no dice, repartido según lo que tengo de verdad.
  const truth = [];
  if (have.length) {
    truth.push(`La oferta lo pide, LO TENGO y mi CV no lo dice. ${direct
      ? `Añádelo: si te digo dónde lo he usado, o encaja claramente en un puesto de mi CV, redáctalo allí; si no, ponlo solo en Habilidades`
      : 'Pregúntame dónde lo he usado y redáctalo'}:\n${list(have.map(owned))}`);
  }
  if (partial.length) truth.push(`La oferta lo pide y solo lo tengo A NIVEL BÁSICO o por formación. Inclúyelo con ese nivel, en Habilidades o Formación, nunca como experiencia profesional:\n${list(partial.map(owned))}`);
  if (lack.length) truth.push(`La oferta lo pide y NO LO TENGO. No lo incluyas en ningún caso, ni con otras palabras:\n${list(lack.map(factLine))}`);
  if (pending.length) {
    truth.push(`La oferta lo pide, mi CV no lo dice y aún no te he confirmado si lo tengo. ${direct ? 'No lo añadas' : 'Pregúntamelo antes de tocarlo y no lo añadas si te digo que no'}:\n${list(pending.map(factLine))}`);
  }

  // 1. Revisión completa
  const findings = [...truth];
  if (unread.length) findings.push(`Requisitos que el analizador no ha sabido evaluar. Compáralos tú con mi CV:\n${list(unread)}`);
  if (listOnly.length) findings.push(`Habilidades que solo menciono en una lista, sin explicar dónde las usé:\n${list(listOnly.map((k) => k.label))}`);
  const writing = [];
  if (status.numbers && status.numbers !== 'ok') writing.push('casi ninguna frase de experiencia incluye una cifra o un resultado');
  if (status.verbs && status.verbs !== 'ok') writing.push('muchas frases no empiezan por un verbo de acción');
  if (status.bullets && status.bullets !== 'ok') writing.push('hay frases demasiado largas');
  if ((ex.cliches || []).length) writing.push(`uso adjetivos genéricos (${ex.cliches.join(', ')})`);
  if (writing.length) findings.push(`Redacción: ${writing.join('; ')}.`);
  if (titleMissing) findings.push(`El título del puesto («${ctx.title}») no aparece tal cual en mi CV.`);

  const fullSteps = direct
    ? `1. ${NO_QUESTIONS}
2. Reescribe el CV completo en texto plano: pon primero y con más detalle lo que más pesa en esta oferta, y resume o quita lo que no aporta. Tiene que quedar listo para enviar tal cual.
3. Escríbelo entre una línea que diga exactamente «${CV_START}» y otra que diga «${CV_END}», sin comentarios tuyos dentro.
4. Después de esas marcas, y en pocas líneas, dame la lista de todo lo que has añadido que no estaba en mi CV original y los requisitos que sigo sin cumplir.`
    : `1. Hazme primero, en un solo mensaje, las preguntas imprescindibles (ocho como máximo): dónde he usado lo que te digo que tengo${pending.length ? ', si tengo de verdad lo que está sin confirmar' : ''}, y los datos que necesites para convertir mis tareas en dos o tres logros medibles por puesto.
2. Espera mis respuestas. No reescribas nada antes.
3. Con lo que te responda, reescribe el CV completo en texto plano: pon primero y con más detalle lo que más pesa en esta oferta, y resume o quita lo que no aporta. Escríbelo entre una línea que diga exactamente «${CV_START}» y otra que diga «${CV_END}», sin comentarios tuyos dentro.
4. Después de esas marcas, entrega también: una tabla «requisito de la oferta → frase del CV que lo cubre», la lista de todo lo que has añadido que no estaba en mi CV original, y los requisitos que sigo sin cumplir con una sugerencia honesta de cómo abordarlos en la carta o en la entrevista.`;

  prompts.push({
    id: 'full',
    title: 'Adaptar el CV completo a esta oferta',
    why: direct ? 'Un único mensaje con todo el diagnóstico. La IA devuelve el CV sin hacer preguntas.' : 'Un único mensaje con todo el diagnóstico. La IA pregunta antes de escribir.',
    text: `${ROLE}

Tu trabajo principal es destacar y ordenar lo que ya tengo y es relevante para esta oferta, no añadir cosas nuevas.

## Diagnóstico previo
Un analizador automático ha comparado mi CV con la oferta. Tómalo como punto de partida y corrígelo si ves que se equivoca.

${findings.length ? findings.join('\n\n') : 'No ha detectado carencias importantes; busca solo mejoras de redacción.'}

## Cómo quiero que trabajes
${fullSteps}

${RULES}

${data}${closing('el CV completo entre las dos marcas')}`,
  });

  // 2. Lo que tengo y mi CV no dice
  const mine = [...have, ...partial, ...pending];
  if (mine.length) {
    prompts.push({
      id: 'missing',
      title: have.length + partial.length && !pending.length ? `Reflejar las ${mine.length} cosas que tengo y mi CV no dice` : `Repasar las ${mine.length} cosas que la oferta pide y mi CV no dice`,
      why: 'Es lo que más sube el encaje con la oferta, siempre que sea verdad.',
      text: `${ROLE}

${truth.join('\n\n')}

## Cómo quiero que trabajes
${direct
    ? `1. ${NO_QUESTIONS}
2. Para cada cosa que digo tener, dame la frase exacta de mi CV que cambiarías y tu propuesta, usando el término de la oferta.`
    : `1. Pregúntame, en un solo mensaje, por cada cosa que digo tener${pending.length ? ' o que está sin confirmar' : ''}: en qué puesto la usé y para qué.
2. Con mis respuestas, dame la frase exacta de mi CV que cambiarías y tu propuesta, usando el término de la oferta.`}
3. Lo que solo tengo a nivel básico o por formación, dilo así en la frase («conocimientos básicos de…», «formación en…»).
4. Lo que no tengo, no lo incluyas. Dime cuánto pesa en esta oferta y si hay algo que sí tengo y que lo compense.

${RULES}

${data}${closing('las frases propuestas')}`,
    });
  }

  // 3. Habilidades sin contexto
  if (listOnly.length) {
    prompts.push({
      id: 'context',
      title: 'Dar contexto a habilidades que solo están en una lista',
      why: 'Una habilidad dentro de un logro pesa más que la misma palabra suelta en una lista.',
      text: `${ROLE}

En mi CV estas habilidades solo aparecen dentro de una lista, sin que se vea dónde las apliqué:
${list(listOnly.map((k) => k.label))}

${direct
    ? `${NO_QUESTIONS}
Para cada una, busca en mi experiencia el puesto donde más claramente encaja y reescribe una viñeta de ese puesto para que la habilidad aparezca dentro de un logro concreto. Si no encaja con claridad en ninguno, dímelo en lugar de forzarlo.`
    : 'Pregúntame, en un solo mensaje, en qué puesto usé cada una y qué conseguí con ella. Después reescribe una viñeta de ese puesto para que la habilidad aparezca dentro de un logro concreto.'} Mantén también la lista de habilidades.

${RULES}

${data}${closing('las viñetas reescritas')}`,
    });
  }

  // 4. Logros medibles
  if (status.numbers && status.numbers !== 'ok') {
    const samples = (ex.noNumbers || []).length ? `\nAlgunas frases de mi CV sin ningún dato:\n${list(ex.noNumbers)}\n` : '';
    prompts.push({
      id: 'numbers',
      title: 'Convertir tareas en logros con cifras',
      why: 'Los reclutadores y los sistemas de ranking valoran resultados, no listas de funciones.',
      text: `${ROLE}

Mis frases de experiencia describen tareas pero casi no incluyen resultados medibles.
${samples}
## Cómo quiero que trabajes
${direct
    ? `1. ${NO_QUESTIONS}
2. Reescribe cada viñeta de mi experiencia así: verbo de acción + qué hice + con qué herramienta + resultado. Dos líneas como máximo. Usa solo las cifras que ya están en mi CV; donde no haya ninguna, describe el resultado con palabras.
3. Después de las viñetas, en una lista corta aparte, dime qué cifras merecería la pena añadir si las tengo (volumen, frecuencia, tiempo ahorrado, porcentaje de mejora, dinero, número de usuarios o tamaño del equipo).`
    : `1. Recorre mi experiencia puesto por puesto y pregúntame, en un solo mensaje, los datos que necesites: volumen, frecuencia, tiempo ahorrado, porcentaje de mejora, dinero, número de usuarios o tamaño del equipo.
2. Con mis respuestas, reescribe cada viñeta así: verbo de acción + qué hice + con qué herramienta + resultado medible. Dos líneas como máximo.
3. Si no tengo una cifra exacta, propón una estimación prudente y márcala para que yo la confirme.`}
4. Deja entre tres y cinco viñetas por puesto, con las más relevantes para esta oferta primero.

${RULES}

${data}${closing('las viñetas reescritas')}`,
    });
  }

  // 5. Redacción
  const styleIssue = (status.verbs && status.verbs !== 'ok') || (status.bullets && status.bullets !== 'ok') || (ex.cliches || []).length;
  if (styleIssue) {
    const samples = [...(ex.weakStart || []), ...(ex.long || [])].slice(0, 6);
    prompts.push({
      id: 'style',
      title: 'Mejorar la redacción de las viñetas',
      why: 'Frases cortas que empiezan por la acción se leen mejor, también por una máquina.',
      text: `${ROLE}

Revisa la redacción de mi experiencia profesional sin cambiar los hechos:
- Empieza cada viñeta por un verbo de acción en pasado («Desarrollé», «Reduje», «Coordiné»). Elimina arranques como «Responsable de» o «Encargado de».
- Divide las frases de más de dos líneas.
${(ex.cliches || []).length ? `- Sustituye estos adjetivos genéricos por un hecho que los demuestre, o elimínalos: ${ex.cliches.join(', ')}.\n` : ''}${samples.length ? `\nFrases a revisar primero:\n${list(samples)}\n` : ''}
${direct ? 'No me hagas preguntas. ' : ''}Devuélveme cada frase original junto a tu propuesta para que pueda compararlas.

${RULES}

${data}${closing('las frases propuestas')}`,
    });
  }

  // 6. Perfil profesional
  if (ctx.title && (report.match.title === null || report.match.title < 1)) {
    prompts.push({
      id: 'summary',
      title: 'Escribir un perfil profesional orientado al puesto',
      why: 'El título del puesto no aparece en tu CV y es uno de los términos por los que más se filtra.',
      text: `${ROLE}

Escribe un perfil profesional de tres o cuatro líneas para encabezar mi CV, orientado al puesto «${ctx.title}».
- Si mi experiencia lo justifica, incluye el título del puesto tal como aparece en la oferta. Si no, usa el título real más cercano que yo haya tenido${direct ? '' : ' y pregúntame antes'}.
- Menciona mis años de experiencia, mis dos o tres puntos fuertes más relevantes para esta oferta y un logro concreto que ya esté en mi CV.
- Nada de adjetivos genéricos.
${direct ? 'No me hagas preguntas. ' : ''}Dame tres versiones para elegir.

${RULES}

${data}${closing('las tres versiones del perfil')}`,
    });
  }

  // 7 y 8. Lo que viene después del CV: carta y entrevista.
  const skip = new Set(ignored);
  const covered = report.match.keywords.filter((k) => !skip.has(k.id) && !k.neutral && k.found).sort((a, b) => b.weight - a.weight).slice(0, 8).map((k) => k.label);
  const gaps = [...lack, ...pending].slice(0, 10).map(factLine);
  const extra = [...have, ...partial].slice(0, 8).map(owned);
  const picture = `${covered.length ? `Lo que un analizador ve que sí cumplo:\n${list(covered)}` : 'Un analizador no ha encontrado requisitos de la oferta en mi CV.'}

${extra.length ? `Lo que también tengo aunque mi CV todavía no lo diga:\n${list(extra)}\n\n` : ''}${gaps.length ? `Lo que no cumplo o mi CV no refleja:\n${list(gaps)}` : 'No ha detectado requisitos sin cubrir.'}`;

  prompts.push({
    id: 'cover',
    group: 'after',
    title: 'Escribir la carta de presentación',
    why: 'Parte de los requisitos que sí cumples y trata con honestidad los que no.',
    text: `Eres un consultor de selección. Vas a ayudarme a escribir una carta de presentación para una oferta concreta, sin faltar a la verdad.

${picture}

## Cómo quiero que trabajes
${direct
    ? `1. No me hagas preguntas: escribe la carta directamente, lista para enviar. Saca el motivo de mi interés de lo que dice la oferta y de cómo conecta con mi experiencia; no inventes motivos personales y ${NO_BLANKS}.`
    : '1. Antes de escribir, pregúntame en un solo mensaje: por qué me interesan este puesto y esta empresa, y de qué logro relacionado con la oferta estoy más satisfecho.'}
2. ${direct ? 'Escribe' : 'Con mis respuestas, escribe'} la carta: entre 200 y 280 palabras, en tres o cuatro párrafos.
   - Empieza por el puesto y un motivo concreto, no por una fórmula de cortesía.
   - En el centro, dos o tres requisitos de la oferta que cumplo, cada uno con un hecho o una cifra de mi CV.
   - Si me falta un requisito importante, dilo en una frase y añade qué tengo que lo compensa o cómo lo estoy adquiriendo. No lo escondas ni lo inventes.
   - Cierra con disponibilidad para una entrevista, sin adornos.
3. Dame además una versión de cuatro o cinco líneas para el campo de texto de un formulario o un mensaje de LinkedIn.

## Reglas
- No inventes experiencia, cifras, títulos ni motivos. ${direct ? 'Si te falta un dato, escribe sin él: no dejes huecos ni corchetes.' : 'Si te falta un dato, pregúntamelo.'}
- Nada de fórmulas hechas («me dirijo a ustedes», «soy una persona proactiva y dinámica»).
- No repitas el CV: la carta explica por qué encajo, no enumera todo lo que he hecho.
- Escribe en el idioma de la oferta.

${data}${closing('la carta')}`,
  });

  prompts.push({
    id: 'interview',
    group: 'after',
    title: 'Preparar la entrevista',
    why: 'Las preguntas más probables, con especial atención a lo que la oferta pide y tú no tienes.',
    text: `Eres un entrevistador con experiencia en selección para este tipo de puesto. Vas a ayudarme a preparar la entrevista de una oferta concreta.

${picture}

## Cómo quiero que trabajes
1. Dame las ocho preguntas más probables: tres técnicas sobre los requisitos principales de la oferta, tres sobre mi experiencia y dos sobre lo que me falta.
2. Para cada una, propón un esquema de respuesta con el método STAR (situación, tarea, acción, resultado) usando solo hechos de mi CV.${direct ? '' : ' Marca con [DATO] lo que tenga que completar yo.'}
3. Para cada requisito que no cumplo, escribe una respuesta honesta de tres frases: qué sé de verdad, qué tengo que se le parece y cómo pienso cubrirlo.
4. Sugiere cinco preguntas que puedo hacer yo al final y que demuestren que he leído la oferta.
5. ${direct ? 'No me hagas preguntas ahora: entrégalo todo de una vez. Al final, ofréceme hacer un simulacro si te lo pido: tú preguntas de una en una y me dices qué mejorar.' : 'Después hazme un simulacro: pregúntame de una en una, espera mi respuesta y dime qué mejorarías antes de pasar a la siguiente.'}

## Reglas
- No inventes experiencia ni cifras: ${direct ? 'si falta un dato, no lo uses' : 'si falta un dato, pregúntamelo'}.
- Respuestas pensadas para decir en voz alta, de menos de dos minutos cada una.
- Trabaja en el idioma de la oferta.

${data}${closing('la preparación completa')}`,
  });

  const manual = report.leg.checks.filter((c) => c.status !== 'ok').map((c) => ({ title: c.title, detail: c.detail }));
  if (ctx.generic) {
    // La carta de presentación necesita una oferta concreta; el resto se reescribe para el puesto.
    const general = prompts.filter((p) => p.id !== 'cover').map((p) => ({ ...p, title: toGeneric(p.title), why: toGeneric(p.why), text: toGeneric(p.text) }));
    return { prompts: general, manual };
  }
  return { prompts, manual };
}
