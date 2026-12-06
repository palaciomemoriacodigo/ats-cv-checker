<div align="center">

<a href="https://palaciomemoriacodigo.github.io/ats-cv-checker/">
  <img src="docs/img/portada.png" alt="Portada de ATS CV Checker: un CV con las palabras clave de la oferta marcadas y su nota, 82 de 100" width="860">
</a>

# ATS CV Checker

**Mide tu CV como lo leería un sistema de selección y llévate uno adaptado, sin añadir nada que no sea verdad.**

Gratis · sin registro · tu CV no sale de tu navegador

[![Pruebas y despliegue](https://github.com/palaciomemoriacodigo/ats-cv-checker/actions/workflows/pages.yml/badge.svg)](https://github.com/palaciomemoriacodigo/ats-cv-checker/actions/workflows/pages.yml)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-2b47e6)](LICENSE)
![Sin dependencias](https://img.shields.io/badge/dependencias-ninguna-0b6b34)
![Sin servidor](https://img.shields.io/badge/servidor-no%20hay-0b1230)

### [Abrir la página →](https://palaciomemoriacodigo.github.io/ats-cv-checker/)

</div>

---

## Qué es

Muchas empresas filtran las candidaturas con un ATS, un programa que lee el CV y busca en él lo que pide la oferta. ATS CV Checker hace esa misma lectura en tu navegador, te pone una nota y te acompaña hasta tener un CV adaptado que puedes descargar en Word o en PDF.

No reescribe el CV por ti ni se inventa nada. Tú marcas lo que tienes de verdad, la página prepara el mensaje para tu propia IA (ChatGPT, Claude, Gemini…) y comprueba lo que esta devuelve.

| | |
|---|---|
| **Dos formas de usarlo** | Para una oferta concreta, o para un puesto en general con las listas de 265 puestos |
| **Lectura como la de una máquina** | Texto, columnas, secciones, fechas, requisitos, idiomas con su nivel y años de experiencia |
| **Honesto por diseño** | Solo cuenta como mejora lo que tienes; si la IA cuela un dato nuevo, te avisa |
| **Resultado para enviar** | CV en Word o PDF, una columna y sin tablas, generado en el navegador |
| **Privado** | Sin servidor, sin cuenta y sin peticiones a terceros |

## Cómo funciona

### 1. Mide tu CV

Pegas la oferta y subes tu CV en PDF o Word. La nota reparte 30 % a la legibilidad, 50 % al encaje con la oferta y 20 % al contenido, y debajo te dice por dónde empezar y cuántos puntos vale cada cosa.

<p align="center"><img src="docs/img/resultado.png" alt="Resultado del análisis: nota de 81 sobre 100, las tres partes de la nota y las acciones recomendadas" width="820"></p>

### 2. Marca lo que tienes y pídeselo a tu IA

Por cada cosa que la oferta pide y tu CV no dice, respondes «Sí», «Algo» o «No». Con eso la página escribe el mensaje para tu IA: que devuelva el CV terminado, sin hacerte preguntas, sin huecos que rellenar y sin incluir lo que no tienes.

<p align="center"><img src="docs/img/guia.png" alt="Guía en cuatro pasos, con las preguntas sobre lo que la persona tiene de verdad" width="820"></p>

### 3. Comprueba y descarga

Pegas la respuesta de la IA y ves la nota que tendría. La página señala los datos que no estaban en tu CV original para que confirmes que son verdad, y te deja descargarlo en Word o en PDF.

<p align="center"><img src="docs/img/descarga.png" alt="Nota del CV devuelto por la IA y botones para descargarlo en Word o en PDF" width="820"></p>

## Más por dentro

<table>
<tr>
<td width="50%" valign="top">

**Requisito a requisito**

La oferta se lee por requisitos, no por palabras sueltas: cubierto, a medias o sin cubrir.

<img src="docs/img/requisitos.png" alt="Lista de requisitos de la oferta con su estado">

</td>
<td width="50%" valign="top">

**Tu CV como lo ve la máquina**

El texto extraído, con lo encontrado marcado. Se puede editar y la nota se recalcula al momento.

<img src="docs/img/cv-por-dentro.png" alt="Texto del CV con las palabras clave marcadas y la nota en vivo">

</td>
</tr>
<tr>
<td width="50%" valign="top">

**Sin oferta: un puesto en general**

Escribes el puesto y la página rellena lo que suelen pedir sus ofertas. La lista se puede editar.

<img src="docs/img/puesto-en-general.png" alt="Formulario en modo puesto en general con la lista de requisitos habituales">

</td>
<td width="50%" valign="top">

**El CV, listo para enviar**

Word o PDF con texto real, una columna y sin tablas, que es lo que mejor leen los sistemas de selección.

<img src="docs/img/cv-en-pdf.png" alt="Primera página del CV generado en PDF">

</td>
</tr>
</table>

<p align="center"><img src="docs/img/movil.png" alt="El resultado del análisis en un móvil" width="420"><br><sub>Funciona igual en el móvil.</sub></p>

**Tus ofertas, de un vistazo.** En «Tu historial» aparece cada oferta guardada con su última nota, cuánto ha subido desde la primera versión y en qué punto está la candidatura (sin enviar, enviada, en entrevistas…). Todo sigue guardado solo en el navegador y viaja en la copia.
**Informe para imprimir.** Desde el resultado se puede imprimir o guardar en PDF un informe con la nota, los requisitos y la revisión (sin el texto del CV), útil para guardarlo o enseñárselo a quien te orienta.

<p align="center"><img src="docs/img/modo-oscuro.png" alt="El resultado del análisis en modo oscuro"><br><sub>Con modo oscuro: sigue al del sistema y se cambia con un botón.</sub></p>

## Contenido de este documento

- [Usarlo paso a paso](#usarlo-paso-a-paso)
- [Sin mentir](#sin-mentir)
- [Cómo se calcula la nota](#cómo-se-calcula-la-nota)
- [Privacidad](#privacidad)
- [En español y en inglés](#en-español-y-en-inglés)
- [Diccionario de habilidades](#diccionario-de-habilidades)
- [Desarrollo](#desarrollo) y [despliegue](#despliegue)
- [Contribuir](#contribuir)
- [Licencia](#licencia)
- [Limitaciones conocidas](#limitaciones-conocidas)

## Usarlo paso a paso

1. Pega el texto de la oferta. El nombre del puesto se rellena solo.
2. Sube tu CV en PDF o Word. Si no tienes el archivo, puedes pegar su texto.
3. Mira la nota y sigue la guía «Mejóralo en cuatro pasos»: marcar qué tienes de verdad, copiar el mensaje ya escrito para tu IA, pegar el CV que te devuelva para ver su nota y descargarlo, y, si quieres, subirlo para que la mejora quede en el historial.

Quien quiera más detalle lo tiene en las pestañas: los requisitos uno a uno, el texto del CV tal como lo lee la máquina, la revisión de formato y contenido, más mensajes para la IA (carta de presentación, entrevista) y el historial de versiones. El botón «Ver un ejemplo» enseña todo el recorrido con una oferta y un CV inventados, sin subir ni guardar nada, y la página incluye una sección de preguntas frecuentes.

### Sin oferta: un CV para un puesto en general

Quien no quiera ir oferta por oferta puede elegir «Para un puesto en general». Escribe el puesto que busca (por ejemplo, «Analista de datos») y la página rellena lo que suelen pedir sus ofertas. El resto funciona igual, pero pensado para que el CV sirva en la mayoría de ofertas de ese puesto.

- Las listas están en `site/data/roles.txt` (y en inglés en `site/data/roles-en.txt`): 265 puestos de quince sectores, con lo que piden casi todas las ofertas y lo que valoran muchas.
- Son orientativas y están hechas a mano, no salen de una estadística de ofertas reales. Se pueden editar antes de analizar.
- El puesto se encuentra aunque se escriba en femenino, con «o/a», con «(H/M)» o con el nivel. Si no hay uno exacto se proponen los parecidos, y también se puede elegir de la lista completa por sector.
- «Ver a qué puestos se parece mi CV» compara las habilidades del CV con las de los 265 puestos y propone los más parecidos.
- Si el puesto no está, se puede partir de uno parecido, escribir lo que suele pedirse o pegar una o dos ofertas de ejemplo.

## Sin mentir

La herramienta no pretende que el CV diga lo que la oferta quiere oír, sino que cuente bien lo que la persona tiene.

- Por cada cosa que la oferta pide y el CV no menciona se pregunta: «Sí, lo he usado», «Algo: nivel básico» o «No lo tengo». Las respuestas se guardan con la oferta.
- La nota tiene un **techo honesto**: lo máximo a lo que puede llegar sin añadir nada que no se tenga. Lo que no se tiene deja de contar como algo por arreglar y se muestra aparte.
- Lo respondido se recuerda: en un análisis nuevo, lo que ya se contestó en otros sobre las mismas cosas aparece relleno y marcado como «respuesta recordada», para repasarlo. Los idiomas y los años de experiencia se preguntan siempre, porque dependen de lo que pida cada oferta.
- El mensaje para la IA lleva esas respuestas: redactar lo que se tiene, poner con su nivel lo que se tiene a medias y no incluir en ningún caso lo que no se tiene. Al marcar «Sí» o «Algo» se puede escribir en una línea dónde o para qué se usó, y eso también viaja en el mensaje.
- El mensaje pide a la IA que devuelva el CV terminado y listo para enviar: sin hacer preguntas y sin dejar huecos para rellenar. Si le falta un dato (una cifra, dónde se usó algo) no lo inventa: escribe la frase sin él. Por si aun así deja algo entre corchetes, la página lo detecta, lo marca en el editor y avisa antes de descargar. Quien prefiera que la IA le pregunte antes de escribir puede activarlo con una casilla.
- Si el CV que devuelve la IA, o el texto editado, contiene algo marcado como «No lo tengo», aparece un aviso.
- El CV que devuelve la IA se compara con el original y se listan los datos nuevos para que la persona confirme que son verdad: cifras, fechas y años de experiencia, nivel de idioma, titulaciones, puestos o empresas y habilidades. Cambiar la redacción no cuenta como novedad.

La página no puede saber si alguien responde con sinceridad; lo que evita es que una IA cuele algo falso sin que nadie se dé cuenta.

## Cómo se calcula la nota

| Parte | Peso | Qué mide |
|---|---|---|
| Legibilidad | 30 % | Texto extraíble, una sola columna y sin tablas, email y teléfono, secciones estándar, fechas, iconos e imágenes, extensión |
| Encaje con la oferta | 50 % | Palabras clave de la oferta presentes en el CV (ponderadas), título del puesto y uso de las habilidades dentro de frases |
| Contenido | 20 % | Logros con cifras, frases que empiezan por la acción, longitud y adjetivos genéricos |

- La oferta se lee por bloques: se separan las funciones, los requisitos, lo valorable, los beneficios y el texto en el que la empresa habla de sí misma. Solo cuentan los tres primeros.
- Las fechas del CV se leen en los formatos habituales: «03/2021 – 06/2023», «mar 2021 – actualidad», «2019 a la actualidad», «01/03/2019 - 30/06/2021», «03/19 - 05/21» o «Desde 2020» (sin fin: cuenta hasta hoy).
- Cada requisito se evalúa por separado: titulación (un máster cubre un grado), años de experiencia (sumando las fechas del CV), idiomas con su nivel (escala A1–C2) y habilidades o herramientas.
- Lo que la oferta marca como extra («Se valorará», «Nice to have», «…, idealmente en industria») pesa menos que un requisito; en una frase mixta solo cuenta como extra lo que va detrás de la coma.
- Las habilidades se reconocen con un diccionario en español e inglés (`site/data/skills/`); en las frases de requisitos también se recogen nombres de herramientas que no están en él.
- «A3 o Sage» son alternativas: basta con una. «Visualización y limpieza de datos» son dos requisitos.
- Los requisitos pesan más que lo «valorable». Cada palabra clave cuenta una sola vez: repetirla no sube la nota.
- La nota es determinista: el mismo CV y la misma oferta dan siempre el mismo resultado.
- «Por dónde empezar» ordena las acciones por los puntos que subiría la nota con cada una, y separa lo que no depende de la redacción (por ejemplo, un nivel de idioma que no se tiene).

Si algo de una oferta se lee mal, el enlace «Avisa del error» de la pestaña de requisitos abre un aviso de GitHub ya rellenado con lo que se ha leído de la oferta (nunca del CV).

Es una estimación. Cada ATS funciona de forma distinta y ninguno publica su fórmula, así que esta nota no es la de un sistema concreto.

## Privacidad

- El archivo se lee en el navegador con [pdf.js](https://mozilla.github.io/pdf.js/) y [mammoth](https://github.com/mwilliamson/mammoth.js), incluidos en `site/vendor/`.
- El historial se guarda en `localStorage` y no incluye el texto del CV, solo el resultado del análisis. Lo que se escribe en «Tu CV por dentro» vive solo en memoria y se pierde al cerrar o recargar la página.
- Después de la primera visita la página funciona sin conexión: `sw.js` guarda una copia de sus archivos en el navegador y solo la usa cuando la red falla. También se puede instalar como aplicación desde el navegador.
- Si eliges el tema claro u oscuro con el botón, se guarda en `localStorage` esa única palabra.
- En el apartado «Tu historial» de la página se puede descargar una copia, recuperarla en otro dispositivo o borrarlo todo.
- Las tipografías ([Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) y [Source Serif 4](https://github.com/adobe-fonts/source-serif)) están en `site/fonts/`, así que la página no hace peticiones a terceros.

## En español y en inglés

La página se puede usar en los dos idiomas. Se cambia con el botón «EN» / «ES» de la cabecera; también vale añadir `?lang=en` o `?lang=es` a la dirección. Por defecto sale siempre en español, sea cual sea el idioma del navegador.

- En inglés cambia todo lo que se lee: la página, los avisos del análisis, las notas de cada requisito, los mensajes para la IA (escritos en inglés, no traducidos frase a frase), el ejemplo, los 265 puestos (`site/data/roles-en.txt`) y el nombre de los archivos que se descargan.
- La nota no depende del idioma de la página: el mismo CV y la misma oferta dan lo mismo en los dos. Una prueba lo comprueba.
- Cómo está hecho: los textos que escribe el código llevan las dos versiones juntas, `L('Analizar CV', 'Check my CV')` (`site/js/i18n.js`); los del HTML se cambian al cargar con la tabla de `site/js/page-en.js`. Una prueba falla si se añade un texto a la página sin su versión en inglés.
- Si eliges idioma con el botón, se guarda en `localStorage` esa única palabra («es» o «en»).
- Un análisis guardado conserva los avisos en el idioma en que se hizo. Al volver a subir el CV salen en el idioma actual.

## Diccionario de habilidades

Hay un archivo de texto por sector en `site/data/skills/` y cada línea es una habilidad:

```
tool: Power BI = powerbi | + DAX, Power Query
hard: Limpieza de datos = data cleaning, depuracion de datos
tool: R = rstudio, tidyverse | cs R | noself
```

| Parte | Significado |
|---|---|
| `tool`, `hard`, `cert`, `lang`, `edu`, `soft` | Herramienta, conocimiento, carné o certificación, idioma, titulación, competencia personal |
| `=` | Sinónimos y traducciones: cuentan como la misma habilidad |
| `+` | Habilidades relacionadas pero distintas: cada una es una entrada propia |
| `cs` | Formas que solo valen con esas mayúsculas exactas (`R`, `Go`, `ESO`) |
| `noself` | El nombre no se busca tal cual, solo sus sinónimos (para nombres demasiado genéricos) |

Los sinónimos se escriben en minúsculas y sin tildes. Dos reglas al añadir entradas: herramientas distintas van con `+` y no con `=` (Salesforce no es HubSpot), y una palabra corriente no puede ser sinónimo (`calidad`, `backup`, `check in`). Las pruebas comprueban que no haya sinónimos repetidos entre habilidades y que un conjunto de frases genéricas de oferta no active ninguna.

## Desarrollo

No hay paso de compilación: `site/` es la web tal cual se publica.

```bash
python3 -m http.server 8000 --directory site
```

```bash
npm test
```

Las pruebas usan el ejecutor integrado de Node 22 y no necesitan instalar nada.

| Ruta | Contenido |
|---|---|
| `site/js/textutils.js` | Normalización de texto, palabras vacías, raíces e idioma |
| `site/js/layout.js` | Reconstrucción de líneas del PDF y detección de columnas |
| `site/js/extract.js` | Lectura de PDF, DOCX y TXT en el navegador |
| `site/js/cvparse.js` | Secciones, contacto, fechas y frases del CV |
| `site/js/dictionary.js` | Formato y carga del diccionario de habilidades |
| `site/js/keywords.js` | Lectura de la oferta por requisitos y su comprobación en el CV |
| `site/js/scoring.js` | Comprobaciones y puntuaciones |
| `site/js/compare.js` | Comparación entre versiones |
| `site/js/prompts.js`, `prompts-en.js` | Generación de prompts, en español y en inglés |
| `site/js/i18n.js`, `lang.js`, `page-en.js` | Idioma de la página: textos con sus dos versiones, elección del idioma y versión en inglés del HTML |
| `site/js/pdf.js` | Genera el CV en PDF (texto real, una columna) sin librerías |
| `site/js/title.js` | Deduce el nombre del puesto a partir de la oferta |
| `site/js/roles.js` | Puestos habituales y lo que suelen pedir, para preparar un CV sin una oferta concreta |
| `site/js/sample.js` | Oferta y CV inventados del ejemplo |
| `site/js/novelty.js` | Compara dos textos del CV y señala los datos nuevos |
| `site/js/aitext.js` | Limpieza de lo que devuelve una IA de chat (formato Markdown, texto fuera del CV) y detección de textos entre corchetes sin completar |
| `site/js/docx.js` | Generación del documento Word, sin librerías |
| `site/js/storage.js` | Historial en el navegador |
| `site/js/app.js` | Interfaz |
| `site/sw.js` | Copia de la página para usarla sin conexión; su lista de archivos se comprueba en las pruebas |
| `site/manifest.webmanifest` | Nombre, colores e iconos para instalarla como aplicación |
| `site/js/theme.js` | Tema claro u oscuro: sigue al sistema o al botón de la cabecera |
| `site/js/motion.js` | Movimiento al entrar en pantalla; no hace nada si se ha pedido reducir el movimiento |
| `tests/` | Pruebas del motor y CV de ejemplo |

Si cambia la forma de puntuar hay que subir `ENGINE_VERSION` en `scoring.js`, para que la página avise de que dos versiones no son comparables.

## Despliegue

`.github/workflows/pages.yml` ejecuta las pruebas y publica `site/` en GitHub Pages en cada cambio de `main`. La primera vez hay que elegir **GitHub Actions** como origen en *Settings → Pages*.

## Contribuir

Lo más útil y más fácil de aportar son habilidades y puestos, que están en archivos de texto. La guía está en [CONTRIBUTING.md](CONTRIBUTING.md). Si la página lee mal una oferta, abre una incidencia; no pegues tu CV, porque son públicas.

Las capturas de este documento se regeneran con `node tools/capturas.mjs`.

## Licencia

El código de este proyecto se publica con la [licencia MIT](LICENSE): se puede usar, copiar y modificar libremente manteniendo el aviso de autoría. Las librerías de `site/vendor/` y las tipografías de `site/fonts/` conservan sus propias licencias, incluidas junto a cada una.

## Limitaciones conocidas

- Los títulos escritos con las letras separadas («E X P E R I E N C I A»), habituales en plantillas de diseño, se reconocen para no perder el resto del análisis, pero restan legibilidad y se avisa de ello: muchos sistemas los leen letra a letra.
- Los PDF escaneados no se leen (no hay OCR): se informa de ello y la nota queda casi a cero, que es lo que haría un ATS.
- El diccionario de habilidades está hecho a mano (unas 1.300 entradas en once sectores). Un requisito sin ninguna habilidad reconocida se muestra como «Compruébalo tú» y se pasa a la IA en el prompt, en lugar de inventar palabras clave.
- La experiencia se suma con las fechas del CV. Cuando la oferta dice en qué la pide («3 años en marketing digital»), se indica cuánta es en puestos donde el CV lo menciona, pero es una orientación: no cambia la nota, y un puesto relacionado que no nombre esa habilidad no se cuenta.
- No hay similitud semántica: «generé leads» no cuenta como «generación de leads».
- La página está en español y en inglés, y el análisis funciona con CV y ofertas en esos dos idiomas. Los buscadores ven la versión en español, que es la del HTML.
- Al cambiar de idioma la página se recarga: lo que no esté guardado (el texto del CV en pantalla y lo escrito en «Tu CV por dentro») se pierde, como en cualquier recarga.
