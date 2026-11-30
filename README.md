# ATS CV Checker

**Úsalo aquí: https://palaciomemoriacodigo.github.io/ats-cv-checker/**

Página web gratuita que mide cómo leería un sistema de selección (ATS) tu CV para una oferta concreta, te dice qué pedirle a tu propia IA para mejorarlo y compara cada nueva versión con las anteriores.

Todo se calcula en el navegador: el CV no se envía a ningún servidor.

## Cómo se usa

1. Pega el texto de la oferta. El nombre del puesto se rellena solo.
2. Sube tu CV en PDF o Word. Si no tienes el archivo, puedes pegar su texto.
3. Mira la nota y sigue la guía «Mejóralo en cuatro pasos»: marcar qué tienes de verdad de lo que pide la oferta, copiar el mensaje ya escrito para tu IA (ChatGPT, Claude, Gemini…), pegar el CV que te devuelva para ver su nota y descargarlo en Word, listo para enviar, y, si quieres, subirlo para que la mejora quede en el historial.

Quien quiera más detalle lo tiene en las pestañas: los requisitos de la oferta uno a uno, el texto del CV tal como lo lee la máquina (editable, con la nota recalculada al momento), la revisión de formato y contenido, más mensajes para la IA (carta de presentación, entrevista) y el historial de versiones.

El botón «Ver un ejemplo» enseña todo el recorrido con una oferta y un CV inventados, sin subir ni guardar nada.

### Sin oferta: un CV para un puesto en general

Quien no quiera ir oferta por oferta puede elegir «Para un puesto en general» en el formulario. Escribe el puesto que busca (por ejemplo, «Analista de datos») y la página rellena lo que suelen pedir sus ofertas. El resto funciona igual: nota, guía, mensaje para la IA y descarga en Word, pero pensado para que el CV sirva en la mayoría de ofertas de ese puesto.

- Las listas están en `site/data/roles.txt`: 265 puestos de quince sectores, con lo que piden casi todas las ofertas y lo que valoran muchas.
- El puesto se encuentra aunque se escriba en femenino, con «o/a», con «(H/M)» o con el nivel («junior», «senior»). Si no hay uno exacto se proponen los parecidos, y también se puede elegir de la lista completa por sector.
- Son orientativas y están hechas a mano, no salen de una estadística de ofertas reales. La persona puede editar la lista antes de analizar: quitar lo que en su sector no se pide y añadir lo que falte.
- Si el puesto no está en la lista, se puede partir de uno parecido, escribir lo que suele pedirse, una cosa por línea, o pegar una o dos ofertas de ejemplo.

## Sin mentir

La herramienta no pretende que el CV diga lo que la oferta quiere oír, sino que cuente bien lo que la persona tiene.

- Por cada cosa que la oferta pide y el CV no menciona se pregunta: «Sí, lo he usado», «Algo: nivel básico» o «No lo tengo». Las respuestas se guardan con la oferta.
- La nota tiene un **techo honesto**: lo máximo a lo que puede llegar sin añadir nada que no se tenga. Lo que no se tiene deja de contar como algo por arreglar y se muestra aparte.
- El mensaje para la IA lleva esas respuestas: redactar lo que se tiene, poner con su nivel lo que se tiene a medias y no incluir en ningún caso lo que no se tiene. Al marcar «Sí» o «Algo» se puede escribir en una línea dónde o para qué se usó, y eso también viaja en el mensaje.
- El mensaje pide a la IA que devuelva el CV terminado y listo para enviar: sin hacer preguntas y sin dejar huecos para rellenar. Si le falta un dato (una cifra, dónde se usó algo) no lo inventa: escribe la frase sin él. Por si aun así deja algo entre corchetes, la página lo detecta, lo marca en el editor y avisa antes de descargar. Quien prefiera que la IA le pregunte antes de escribir puede activarlo con una casilla.
- Si el CV que devuelve la IA, o el texto editado, contiene algo marcado como «No lo tengo», aparece un aviso.
- El CV que devuelve la IA se compara con el original y se listan los datos nuevos para que la persona confirme que son verdad: cifras, fechas y años de experiencia, nivel de idioma, titulaciones, puestos o empresas y habilidades. Cambiar la redacción no cuenta como novedad.

La página no puede saber si alguien responde con sinceridad; lo que evita es que una IA cuele algo falso sin que nadie se dé cuenta.

## Cómo se calcula la nota

| Parte | Peso | Qué mide |
|---|---|---|
| Legibilidad | 30 % | Texto extraíble, una sola columna, email y teléfono, secciones estándar, fechas, iconos e imágenes, extensión |
| Encaje con la oferta | 50 % | Palabras clave de la oferta presentes en el CV (ponderadas), título del puesto y uso de las habilidades dentro de frases |
| Contenido | 20 % | Logros con cifras, frases que empiezan por la acción, longitud y adjetivos genéricos |

- La oferta se lee por bloques: se separan las funciones, los requisitos, lo valorable, los beneficios y el texto en el que la empresa habla de sí misma. Solo cuentan los tres primeros.
- Cada requisito se evalúa por separado: titulación (un máster cubre un grado), años de experiencia (sumando las fechas del CV), idiomas con su nivel (escala A1–C2) y habilidades o herramientas.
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
- En el apartado «Tu historial» de la página se puede descargar una copia, recuperarla en otro dispositivo o borrarlo todo.
- Las tipografías ([Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) y [Source Serif 4](https://github.com/adobe-fonts/source-serif)) están en `site/fonts/`, así que la página no hace peticiones a terceros.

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
| `site/js/prompts.js` | Generación de prompts |
| `site/js/title.js` | Deduce el nombre del puesto a partir de la oferta |
| `site/js/roles.js` | Puestos habituales y lo que suelen pedir, para preparar un CV sin una oferta concreta |
| `site/js/sample.js` | Oferta y CV inventados del ejemplo |
| `site/js/novelty.js` | Compara dos textos del CV y señala los datos nuevos |
| `site/js/aitext.js` | Limpieza de lo que devuelve una IA de chat (formato Markdown, texto fuera del CV) y detección de textos entre corchetes sin completar |
| `site/js/docx.js` | Generación del documento Word, sin librerías |
| `site/js/storage.js` | Historial en el navegador |
| `site/js/app.js` | Interfaz |
| `tests/` | Pruebas del motor y CV de ejemplo |

Si cambia la forma de puntuar hay que subir `ENGINE_VERSION` en `scoring.js`, para que la página avise de que dos versiones no son comparables.

## Despliegue

`.github/workflows/pages.yml` ejecuta las pruebas y publica `site/` en GitHub Pages en cada cambio de `main`. La primera vez hay que elegir **GitHub Actions** como origen en *Settings → Pages*.

## Limitaciones conocidas

- Los PDF escaneados no se leen (no hay OCR): se informa de ello y la nota queda casi a cero, que es lo que haría un ATS.
- El diccionario de habilidades está hecho a mano (unas 1.300 entradas en once sectores). Un requisito sin ninguna habilidad reconocida se muestra como «Compruébalo tú» y se pasa a la IA en el prompt, en lugar de inventar palabras clave.
- La experiencia se suma con las fechas del CV; no distingue si fue en puestos parecidos al de la oferta.
- No hay similitud semántica: «generé leads» no cuenta como «generación de leads».
- La interfaz está solo en español; el análisis funciona con CV y ofertas en español e inglés.
