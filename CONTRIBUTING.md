# Cómo contribuir

Gracias por querer mejorar ATS CV Checker. El proyecto no tiene dependencias ni paso de compilación, así que empezar es rápido.

## Ponerlo en marcha

```bash
python3 -m http.server 8000 --directory site
```

```bash
npm test
```

La página queda en `http://localhost:8000`. Las pruebas usan el ejecutor integrado de Node 22 y no instalan nada.

## Lo más fácil de aportar

### Una habilidad que falta o se reconoce mal

Las habilidades están en `site/data/skills/`, un archivo de texto por sector. Cada línea es una habilidad con sus sinónimos:

```
tool: Power BI = powerbi | + DAX, Power Query
```

El formato completo está en el [README](README.md#diccionario-de-habilidades). Dos reglas:

- Herramientas distintas van con `+`, no con `=`. Salesforce no es HubSpot.
- Una palabra corriente no puede ser sinónimo de nada (`calidad`, `backup`).

Las pruebas comprueban que ningún sinónimo esté en dos habilidades y que frases genéricas de oferta no activen ninguna.

### Un puesto que falta o cuya lista no encaja

Los puestos están en `site/data/roles.txt`. Cada uno tiene su nombre, otros nombres con los que se busca, lo que piden casi todas las ofertas y lo que valoran muchas:

```
puesto: Analista de datos = data analyst
pide: SQL; Excel; Power BI
valora: Tableau; Inglés
```

Cada cosa de la lista tiene que poder leerla el diccionario de habilidades; las pruebas lo comprueban puesto por puesto. Las listas son orientativas: si conoces bien un sector y ves que una no encaja con las ofertas reales, esa corrección vale mucho.

### Una oferta o un CV que se lee mal

Abre una incidencia con la plantilla «La página lee mal algo». La pestaña de requisitos tiene un enlace «Avisa del error» que la rellena sola con lo leído de la oferta. **No pegues tu CV ni datos personales:** las incidencias son públicas.

## Cambios en el código

- La nota es determinista y tiene pruebas. Si cambias cómo se puntúa, sube `ENGINE_VERSION` en `site/js/scoring.js`: así la página avisa de que dos versiones del historial no son comparables.
- Todo se ejecuta en el navegador. No se aceptan cambios que envíen el CV o la oferta a un servidor, ni que carguen recursos de terceros.
- La página no debe empujar a nadie a mentir en su CV: solo cuenta como mejora lo que la persona dice tener.
- Los textos de la página van en español llano, pensados para alguien sin conocimientos de informática.
- Añade o ajusta pruebas en `tests/engine.test.js` para lo que cambies.

## Capturas del README

Si cambias el aspecto de la página, vuelve a generar las imágenes de `docs/img`:

```bash
node tools/capturas.mjs
```

Necesita Playwright con Chromium (no es una dependencia del proyecto; las instrucciones están al principio del script). Las capturas salen del ejemplo inventado de la página.

## Licencia

Al contribuir aceptas que tu aportación se publique con la [licencia MIT](LICENSE) del proyecto.
