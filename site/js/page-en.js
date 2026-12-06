// Versión en inglés de los textos fijos de la página (los que están escritos en index.html y
// 404.html). El HTML se queda en español, que es como lo leen los buscadores y quien entra sin
// JavaScript; en inglés, applyPage() cambia cada texto por el suyo antes de enseñar la página.
// Los textos que escribe app.js llevan su traducción al lado, con L() (ver i18n.js).
//
// La clave es el texto en español tal como aparece en el HTML (sin los espacios de alrededor).
// Una prueba comprueba que no queda ningún texto del HTML sin su versión aquí.

export const PAGE_EN = {
  // Cabecera del documento
  'ATS CV Checker · Mide tu CV frente a una oferta': 'ATS CV Checker · Measure your CV against a job ad',
  'Comprueba cómo leería un ATS tu CV para una oferta concreta, mejóralo con tu propia IA y mide si has avanzado. Gratis y sin subir tu CV a ningún servidor.': 'Check how an ATS would read your CV for a specific job ad, improve it with your own AI and measure your progress. Free, and your CV is never uploaded to a server.',
  'Mide tu CV como lo leería un sistema de selección y llévate uno adaptado, sin añadir nada que no sea verdad. Gratis, sin registro y sin subir tu CV a ningún servidor.': 'Measure your CV the way a screening system would read it and take away a tailored one, without adding anything that is not true. Free, no sign-up, and your CV is never uploaded to a server.',
  'Un CV con las palabras clave de la oferta marcadas y su nota: 82 de 100.': 'A CV with the job ad keywords highlighted and its score: 82 out of 100.',
  'Página no encontrada · ATS CV Checker': 'Page not found · ATS CV Checker',

  // Barra superior
  'Secciones de la página': 'Page sections',
  'Así funciona': 'How it works',
  'Cómo se calcula la nota': 'How the score is calculated',
  'Preguntas': 'FAQ',
  'Tu historial': 'Your history',
  'Código abierto': 'Open source',
  'Cambiar a modo oscuro': 'Switch to dark mode',

  // Portada
  '¿Pasaría tu CV el filtro de esta oferta?': 'Would your CV get past the filter for this job?',
  'Pega la oferta y sube tu CV. Verás qué encuentra un sistema de selección, qué echa en falta y, con ayuda de tu propia IA, te llevarás un CV adaptado a esa oferta sin añadir nada que no sea verdad.': 'Paste the job ad and upload your CV. You will see what a screening system finds, what it misses and, with the help of your own AI, you will take away a CV tailored to that job ad without adding anything that is not true.',
  'Analizar mi CV': 'Check my CV',
  'Ver un ejemplo': 'See an example',
  'Gratis y sin registro': 'Free, no sign-up',
  'Tu CV no sale de tu navegador': 'Your CV never leaves your browser',
  'Responsable de marketing digital': 'Digital Marketing Manager',
  'Experiencia profesional': 'Work Experience',
  'Lancé 14 campañas en': 'Launched 14 campaigns on',
  'y': 'and',
  'con 60.000 € de presupuesto.': 'with a £60,000 budget.',
  'Aumenté un 35 % las altas con': 'Increased sign-ups by 35% with',
  'Coordiné la base de 8.000 clientes en': 'Coordinated the database of 8,000 customers in',
  'Formación': 'Education',
  'Falta en tu CV': 'Missing from your CV',
  'Inglés B2': 'Spanish B2',
  'Legibilidad': 'Readability',
  'Encaje con la oferta': 'Match with the job ad',
  'Contenido': 'Content',
  'puestos con su lista de requisitos': 'roles with their list of requirements',
  'habilidades que reconoce, en español e inglés': 'skills it recognises, in English and Spanish',
  '1.297': '1,297',
  'datos de tu CV enviados a un servidor': 'pieces of your CV sent to a server',

  // Formulario
  'Analiza tu CV': 'Check your CV',
  'Solo hacen falta dos cosas: saber a qué quieres optar y tu CV. ¿Prefieres mirar antes cómo funciona?': 'You only need two things: to know what you are applying for, and your CV. Would you rather see how it works first?',
  'Para qué quieres preparar tu CV': 'What you want to prepare your CV for',
  'Para una oferta concreta': 'For a specific job ad',
  'Pegas la oferta y adaptas tu CV a ella.': 'You paste the job ad and tailor your CV to it.',
  'Para un puesto en general': 'For a role in general',
  'Un CV que funcione en la mayoría de ofertas de ese puesto.': 'A CV that works for most job ads for that role.',
  'La oferta': 'The job ad',
  'Guardado en este navegador': 'Saved in this browser',
  '¿Qué puesto buscas?': 'What role are you after?',
  'Ej.: Analista de datos, Administrativo, Mozo de almacén': 'E.g. Data analyst, Administrative assistant, Warehouse operative',
  'Escríbelo como lo buscarías en un portal de empleo.': 'Write it the way you would search for it on a job board.',
  '¿No lo tienes claro?': 'Not sure?',
  'Ver a qué puestos se parece mi CV': 'See which roles my CV is closest to',
  'Ver todos los puestos por sector': 'Browse all the roles by sector',
  'Cargando la lista…': 'Loading the list…',
  'Lo que suelen pedir las ofertas de ese puesto': 'What job ads for that role usually ask for',
  'Se rellena al escribir el puesto. También puedes escribirlo tú, una cosa por línea.': 'It fills in when you write the role. You can also write it yourself, one item per line.',
  'Es una lista orientativa hecha a mano, no una estadística. Quita lo que en tu sector no se pida y añade lo que falte, una cosa por línea.': 'This is an indicative, hand-made list, not a statistic. Remove what is not asked for in your sector and add what is missing, one item per line.',
  'Texto de la oferta': 'Job ad text',
  'Pegar lo copiado': 'Paste what I copied',
  'Copia la oferta de la web donde la viste y pégala aquí entera.': 'Copy the job ad from the site where you saw it and paste all of it here.',
  '¿Cómo copio la oferta?': 'How do I copy the job ad?',
  'Abre la oferta donde la viste: LinkedIn, InfoJobs, Indeed, la web de la empresa…': 'Open the job ad where you saw it: LinkedIn, Indeed, the company website…',
  'Selecciona todo el texto de la descripción. En el ordenador, arrastra con el ratón de principio a fin. En el móvil, deja el dedo sobre una palabra y arrastra los tiradores.': 'Select all the text of the description. On a computer, drag with the mouse from start to finish. On a phone, hold your finger on a word and drag the handles.',
  'Elige «Copiar», vuelve aquí y pulsa «Pegar lo copiado».': 'Choose “Copy”, come back here and press “Paste what I copied”.',
  'No hace falta limpiar nada: lo que sobre, como los beneficios o la presentación de la empresa, se ignora solo.': 'No need to clean anything up: whatever is not needed, such as the benefits or the company introduction, is ignored automatically.',
  'Nombre del puesto': 'Job title',
  'Se rellena solo al pegar la oferta': 'Fills in automatically when you paste the job ad',
  'Tu CV': 'Your CV',
  'Archivo de tu CV': 'Your CV file',
  'Elige tu CV': 'Choose your CV',
  'o arrástralo aquí': 'or drag it here',
  'PDF o Word, tal como lo enviarías': 'PDF or Word, just as you would send it',
  'No tengo mi CV en PDF ni en Word': 'I do not have my CV as a PDF or Word file',
  'Pega aquí el texto de tu CV y se analizará igual, salvo el formato del archivo.': 'Paste the text of your CV here and it will be checked in the same way, except for the file format.',
  'Texto de tu CV': 'Text of your CV',
  'Pega aquí el texto de tu CV': 'Paste the text of your CV here',
  'Para conseguir el archivo: en Word o Google Docs, «Archivo → Descargar → PDF». En Canva, «Compartir → Descargar → PDF estándar».': 'To get the file: in Word or Google Docs, “File → Download → PDF”. In Canva, “Share → Download → PDF Standard”.',
  'Analizar CV': 'Check my CV',

  // Así funciona
  'De la oferta a un CV adaptado en tres pasos. Tú decides qué es verdad; la página y tu IA hacen el resto. ¿No tienes una oferta concreta? También puedes prepararlo para un puesto en general.': 'From the job ad to a tailored CV in three steps. You decide what is true; the page and your AI do the rest. No specific job ad? You can also prepare it for a role in general.',
  'Tu CV frente a la oferta': 'Your CV against the job ad',
  'cubres 5 de 7 requisitos': 'you cover 5 of 7 requirements',
  'Mide tu CV contra la oferta': 'Measure your CV against the job ad',
  'Pegas la oferta, subes tu CV y ves qué requisitos encuentra una máquina, cuáles echa en falta y qué nota te pondría.': 'You paste the job ad, upload your CV and see which requirements a machine finds, which it misses and what score it would give you.',
  'Adapta mi CV a esta oferta sin inventar nada y sin hacerme preguntas…': 'Tailor my CV to this job ad without inventing anything and without asking me questions…',
  'Copiar el mensaje': 'Copy the message',
  'Pídeselo a tu propia IA': 'Ask your own AI',
  'Marcas lo que tienes de verdad y copias un mensaje ya escrito. Tu IA te devuelve el CV adaptado, sin preguntas y sin añadir nada falso.': 'You mark what you really have and copy a ready-written message. Your AI returns the tailored CV, with no questions and nothing false added.',
  'Una columna, sin tablas': 'One column, no tables',
  'Descargar en Word': 'Download in Word',
  'Descarga el CV listo': 'Download the finished CV',
  'Pegas su respuesta, compruebas cuánto sube la nota y te llevas el CV en Word, con el formato que mejor leen los sistemas de selección.': 'You paste its reply, check how much the score goes up and take away the CV in Word, in the format screening systems read best.',

  // Cómo se calcula la nota
  'Tres partes, cada una con su peso. La que más cuenta es si tu CV dice lo que la oferta pide.': 'Three parts, each with its own weight. The one that counts most is whether your CV says what the job ad asks for.',
  'Si una máquina puede extraer el texto, tus datos de contacto, las secciones y las fechas.': 'Whether a machine can extract the text, your contact details, the sections and the dates.',
  'Cuántas palabras clave de la oferta aparecen en tu CV, según su importancia.': 'How many of the job ad keywords appear in your CV, weighted by importance.',
  'Logros con cifras, frases que empiezan por la acción y nada de relleno.': 'Achievements with figures, sentences that start with the action and no padding.',
  'Es una estimación. Cada ATS funciona de forma distinta y ninguno publica su fórmula, así que esta nota no es la que te daría un sistema concreto: mide lo que todos tienen en común. Repetir una palabra clave no suma puntos.': 'It is an estimate. Every ATS works differently and none publishes its formula, so this score is not the one a particular system would give you: it measures what they all have in common. Repeating a keyword adds no points.',

  // Preguntas frecuentes
  'Preguntas frecuentes': 'Frequently asked questions',
  '¿Qué es un ATS?': 'What is an ATS?',
  'Es el programa que usan muchas empresas para recibir y ordenar las candidaturas. Lee el texto de tu CV, busca en él lo que pide la oferta y ayuda al equipo de selección a decidir a quién mirar primero. Si no puede leer bien tu CV o no encuentra las palabras de la oferta, es fácil que quedes abajo en la lista.': 'It is the software many companies use to receive and sort applications (an applicant tracking system). It reads the text of your CV, looks in it for what the job ad asks for and helps the hiring team decide who to look at first. If it cannot read your CV properly or does not find the words from the job ad, you can easily end up near the bottom of the list.',
  '¿La nota es la que me dará la empresa?': 'Is this the score the company will give me?',
  'No. Cada ATS funciona a su manera y ninguno publica su fórmula. La nota es una estimación de lo que todos tienen en común: que el texto se pueda leer, que tu CV diga lo que la oferta pide y que esté bien redactado. Sirve para comparar una versión de tu CV con la siguiente, no para predecir un resultado.': 'No. Every ATS works in its own way and none publishes its formula. The score is an estimate of what they all have in common: that the text can be read, that your CV says what the job ad asks for and that it is well written. It is useful for comparing one version of your CV with the next, not for predicting a result.',
  '¿Mi CV se sube a algún sitio?': 'Is my CV uploaded anywhere?',
  'No. El análisis se hace dentro de tu navegador y tu CV no sale de tu dispositivo. No hay cuenta ni registro. El historial se guarda solo en este navegador y no incluye el texto de tu CV. Puedes comprobarlo: después de la primera visita, la página funciona también sin conexión a internet.': 'No. The check runs inside your browser and your CV never leaves your device. There is no account and no sign-up. The history is saved only in this browser and does not include the text of your CV. You can verify it: after the first visit, the page also works with no internet connection.',
  '¿Necesito una IA de pago?': 'Do I need a paid AI?',
  'No. Las versiones gratuitas de ChatGPT, Claude o Gemini sirven. La página te da el mensaje ya escrito: solo hay que copiarlo, pegarlo en la IA y traer de vuelta su respuesta.': 'No. The free versions of ChatGPT, Claude or Gemini will do. The page gives you the message already written: you just copy it, paste it into the AI and bring its reply back.',
  '¿Por qué no añade a mi CV todo lo que pide la oferta?': 'Why does it not add everything the job ad asks for to my CV?',
  'Porque lo que diga tu CV te lo pueden preguntar en la entrevista. Solo cuenta como mejora lo que marcas que tienes de verdad. Lo que no tienes no se añade, y si la IA lo cuela, la página te avisa.': 'Because anything your CV says can be asked about in the interview. Only what you mark as really having counts as an improvement. What you do not have is not added, and if the AI slips it in, the page warns you.',
  '¿Puedo usarlo sin una oferta concreta?': 'Can I use it without a specific job ad?',
  'Sí. Elige «Para un puesto en general», escribe el puesto que buscas y la página rellena lo que suelen pedir sus ofertas. Esas listas son orientativas y las puedes editar. Si no sabes qué puesto escribir, puede proponerte los que más se parecen a tu CV.': 'Yes. Choose “For a role in general”, write the role you are after and the page fills in what its job ads usually ask for. Those lists are indicative and you can edit them. If you do not know which role to write, it can suggest the ones closest to your CV.',
  '¿Qué archivo de CV tengo que subir?': 'Which CV file should I upload?',
  'Un PDF o un Word, tal como lo enviarías. Funciona mejor con una sola columna y sin tablas. Si tu CV es una imagen o un escaneado, no tiene texto que se pueda leer: en ese caso pega su texto en «No tengo mi CV en PDF ni en Word».': 'A PDF or a Word file, just as you would send it. It works best with a single column and no tables. If your CV is an image or a scan, it has no text that can be read: in that case paste its text under “I do not have my CV as a PDF or Word file”.',
  '¿En qué formato me llevo el CV nuevo?': 'In what format do I get the new CV?',
  'En Word o en PDF, los dos con una sola columna y sin tablas ni imágenes. Usa el Word si quieres retocarlo después y el PDF si lo vas a enviar tal cual.': 'In Word or as a PDF, both in a single column with no tables or images. Use the Word file if you want to touch it up later and the PDF if you are sending it as it is.',
  '¿Está en otros idiomas?': 'Is it available in other languages?',
  'Sí: en español y en inglés. Se cambia con el botón «EN» o «ES» de la parte de arriba. Lee ofertas y CV en los dos idiomas, pero conviene que el CV esté en el mismo idioma que la oferta.': 'Yes: in English and Spanish. Switch with the “ES” or “EN” button at the top. It reads job ads and CVs in both languages, but your CV should be in the same language as the job ad.',

  // Historial
  'Las ofertas y los resultados que ves aquí se guardan solo en este navegador y en este dispositivo. No hay cuenta ni contraseña, y nada se sube a internet. Por eso, si usas otro navegador, cambias de ordenador o de móvil, o borras los datos del navegador, tu historial no aparecerá.': 'The job ads and results you see here are saved only in this browser and on this device. There is no account or password, and nothing is uploaded to the internet. That is why, if you use another browser, switch computer or phone, or clear the browser data, your history will not appear.',
  'Cómo guardar una copia o llevarlo a otro dispositivo': 'How to save a backup or move it to another device',
  'Descarga la copia.': 'Download the backup.',
  'Se guardará un archivo en tu carpeta de Descargas. Su nombre empieza por «ats-cv-checker-copia».': 'A file will be saved in your Downloads folder. Its name starts with “ats-cv-checker-backup”.',
  'Descargar copia': 'Download backup',
  'Guarda ese archivo o llévalo al otro dispositivo.': 'Keep that file or take it to the other device.',
  'Puedes enviártelo por correo, copiarlo en un USB o subirlo a tu nube. No hace falta abrirlo.': 'You can email it to yourself, copy it to a USB stick or upload it to your cloud storage. There is no need to open it.',
  'Cuando quieras recuperarlo, abre esta misma página y elige el archivo.': 'When you want to restore it, open this same page and choose the file.',
  'Tu historial volverá a aparecer en «Guardado en este navegador», al principio de la página.': 'Your history will appear again under “Saved in this browser”, at the top of the page.',
  'Recuperar copia': 'Restore backup',
  'La copia contiene las ofertas que pegaste y los resultados de cada análisis, pero no el texto de tu CV.': 'The backup contains the job ads you pasted and the results of each check, but not the text of your CV.',
  'Borrar todo mi historial de este navegador': 'Delete all my history from this browser',

  // Hecho para que te fíes
  'Hecho para que te fíes': 'Built so you can trust it',
  'El análisis se hace en tu dispositivo. No hay servidor que reciba tu CV, ni cuenta, ni registro.': 'The check runs on your device. There is no server receiving your CV, no account and no sign-up.',
  'Nada que no sea verdad': 'Nothing that is not true',
  'Solo cuenta como mejora lo que tienes de verdad. Si el CV nuevo trae un dato que no estaba en el tuyo, te avisa.': 'Only what you really have counts as an improvement. If the new CV brings a fact that was not in yours, it warns you.',
  'Gratis y de código abierto': 'Free and open source',
  'Sin planes de pago ni publicidad. Cualquiera puede revisar cómo se calcula la nota.': 'No paid plans and no ads. Anyone can review how the score is calculated.',

  // Pie
  'Gratuito y de código abierto, con': 'Free and open source, under the',
  'licencia MIT': 'MIT licence',
  'Ver el código en GitHub': 'View the code on GitHub',

  // 404
  'Esta página no existe': 'This page does not exist',
  'Puede que el enlace esté mal escrito o que la página haya cambiado de sitio. El analizador de CV sigue en la portada.': 'The link may be mistyped or the page may have moved. The CV checker is still on the home page.',
  'Ir a la portada': 'Go to the home page',
};

const ATTRIBUTES = ['placeholder', 'aria-label', 'title', 'alt'];

/**
 * Pone la página en inglés si es el idioma elegido (lo marca lang.js en <html lang>).
 * @param {Document} doc
 */
export function applyPage(doc) {
  const root = doc.documentElement;
  if (root.lang !== 'en') return;
  const en = (text) => PAGE_EN[text.replace(/\s+/g, ' ').trim()];

  const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (node.parentElement.closest('script, style, svg')) continue;
    const value = en(node.nodeValue);
    // Se conservan los espacios de alrededor, que separan el texto de las etiquetas vecinas.
    if (value) node.nodeValue = node.nodeValue.replace(/^(\s*)[\s\S]*?(\s*)$/, (all, before, after) => before + value + after);
  }
  for (const name of ATTRIBUTES) {
    doc.querySelectorAll(`[${name}]`).forEach((el) => {
      const value = en(el.getAttribute(name));
      if (value) el.setAttribute(name, value);
    });
  }
  doc.querySelectorAll('meta[name="description"], meta[property^="og:"]').forEach((el) => {
    const value = en(el.getAttribute('content') || '');
    if (value) el.setAttribute('content', value);
  });
  doc.querySelectorAll('meta[property="og:locale"]').forEach((el) => el.setAttribute('content', 'en_GB'));
  if (en(doc.title)) doc.title = en(doc.title);
  root.classList.remove('lang-pending');
}
