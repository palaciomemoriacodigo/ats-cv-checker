// Vuelve a sacar las capturas del README (docs/img) a partir de la página tal como está.
//
// Uso:  node tools/capturas.mjs
// Necesita Playwright con Chromium instalado (no es una dependencia del proyecto):
//   npm install --no-save playwright && npx playwright install chromium
//
// Todo sale del ejemplo inventado de la página, así que no hay datos de nadie en las imágenes.

import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = join(root, 'site');
const out = join(root, 'docs', 'img');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain', '.png': 'image/png', '.woff2': 'font/woff2' };

/** Sirve `site/` mientras se hacen las capturas. */
function serve() {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\]|\.\.)+/, '');
    try {
      const body = await readFile(join(site, path || 'index.html'));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/html' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  return new Promise((done) => { server.listen(0, '127.0.0.1', () => done(server)); });
}

// El marco: una ventana de navegador (o un teléfono, o una hoja) sobre el azul marino de la marca.
const FRAME_CSS = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}
.stage{width:var(--w);padding:var(--pad);display:flex;justify-content:center;background:radial-gradient(60% 70% at 85% 20%,#2a3ba8 0%,rgba(42,59,168,0) 70%),radial-gradient(50% 60% at 0% 0%,#3d2a8f 0%,rgba(61,42,143,0) 70%),radial-gradient(45% 50% at 100% 100%,#0f5f66 0%,rgba(15,95,102,0) 70%),#0b1230}
.win{width:100%;border-radius:14px;overflow:hidden;background:#f3f5fa;border:1px solid rgba(255,255,255,.14);box-shadow:0 2px 8px rgba(0,0,0,.25),0 40px 80px -30px rgba(0,0,0,.7)}
.bar{height:38px;background:#e6e9f2;display:flex;align-items:center;gap:7px;padding:0 14px;border-bottom:1px solid #d5dae6}
.bar i{width:11px;height:11px;border-radius:50%;background:#c3c9d8}
.bar span{margin-left:14px;flex:1;max-width:420px;height:22px;border-radius:7px;background:#fff;font-size:11.5px;line-height:22px;padding:0 10px;color:#6b7590}
.body{padding:var(--in)}.body img,.sheet img,.phone img{display:block;width:100%}
.sheet{width:62%;border-radius:6px;overflow:hidden;box-shadow:0 30px 70px -20px rgba(0,0,0,.75)}
.phone{width:330px;border-radius:44px;padding:12px;background:#0a0f24;border:1px solid rgba(255,255,255,.18);box-shadow:0 40px 80px -30px rgba(0,0,0,.8)}.phone img{border-radius:32px}`;
const uri = (png) => `data:image/png;base64,${png.toString('base64')}`;
const stage = (inner, w, pad, inset = 0) => `<style>${FRAME_CSS}</style><div class="stage" style="--w:${w}px;--pad:${pad}px;--in:${inset}px">${inner}</div>`;
const inWindow = (png, w = 1200, pad = 56, inset = 28) => stage(`<div class="win"><div class="bar"><i></i><i></i><i></i><span>palaciomemoriacodigo.github.io/ats-cv-checker</span></div><div class="body"><img src="${uri(png)}"></div></div>`, w, pad, inset);

// Con «require» se encuentra Playwright tanto si está en el proyecto como si está instalado en el sistema.
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await serve();
const url = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await chromium.launch();
await mkdir(out, { recursive: true });

const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });
await desktop.emulateMedia({ reducedMotion: 'reduce' });
const framer = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1.5 });

/**
 * Captura un elemento desde su borde superior, hasta `maxHeight` píxeles de alto.
 * Con `fixed`, el alto es ese aunque el elemento sea más bajo (para incluir lo que le sigue).
 */
async function shot(page, selector, maxHeight = 1000, { fixed = false, above = 0, below = 0 } = {}) {
  const box = await page.locator(selector).first().boundingBox();
  const scrollY = await page.evaluate(() => window.scrollY);
  const height = (fixed ? maxHeight : Math.min(box.height, maxHeight)) + above + below;
  return page.screenshot({ fullPage: true, clip: { x: box.x, y: box.y + scrollY - above, width: box.width, height } });
}
async function save(name, html) {
  await framer.setContent(html);
  await framer.waitForTimeout(150);
  await framer.locator('.stage').screenshot({ path: join(out, name) });
  console.log('✓', name);
}

await desktop.goto(url);
await desktop.waitForTimeout(700);
await save('portada.png', inWindow(await desktop.screenshot(), 1400, 64, 0));

const sample = await desktop.evaluate(async () => (await import('./js/sample.js')).sample().cv);
await desktop.locator('input[name="mode"][value="role"]').check();
await desktop.fill('#role', 'Responsable de marketing digital');
await desktop.waitForFunction(() => document.querySelector('#profile').value.length > 20);
await save('puesto-en-general.png', inWindow(await shot(desktop, 'main > .panel'), 900, 40, 20));
await desktop.locator('input[name="mode"][value="offer"]').check();

await desktop.click('#try-example');
await desktop.waitForSelector('#score-title');
await desktop.waitForTimeout(600);
await save('resultado.png', inWindow(await shot(desktop, '.report')));
await desktop.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
await desktop.waitForTimeout(300);
await save('modo-oscuro.png', inWindow(await shot(desktop, '.report'), 1200, 56, 28).replace('class="body"', 'class="body" style="background:#080c1e"'));
await desktop.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
await desktop.waitForTimeout(300);

await desktop.locator('.ask').nth(0).locator('.ans-yes').click();
await desktop.locator('.ask').nth(1).locator('.ans-no').click();
await desktop.locator('.ask').nth(3).locator('.ans-some').click();
const improved = sample
  .replace('Google Ads, redes sociales', 'Google Ads, Google Analytics, redes sociales')
  .replace('• Encargado de preparar los informes para dirección.', '• Preparé los informes mensuales para dirección con Google Analytics.');
await desktop.fill('#ai-text', `=== CV ===\n${improved}\n=== FIN DEL CV ===`);
await desktop.click('[data-action="ai-check"]');
await desktop.waitForSelector('.guide-result');
await desktop.waitForTimeout(300);
await save('guia.png', inWindow(await shot(desktop, '.guide')));
await save('descarga.png', inWindow(await shot(desktop, '#guide-paste', 1200, { above: 14, below: -28 })));

await desktop.click('#tab-cv');
await desktop.waitForSelector('.cv-live .score-num');
await desktop.waitForTimeout(400);
await save('cv-por-dentro.png', inWindow(await shot(desktop, '#tabpanel'), 900, 40, 20));
await desktop.click('#tab-kw');
await desktop.waitForTimeout(300);
await save('requisitos.png', inWindow(await shot(desktop, '.tabs', 760, { fixed: true }), 900, 40, 20));

// La primera página del PDF que genera la propia página.
const pdfPage = await desktop.evaluate(async (text) => {
  const { buildCvPdf } = await import('./js/pdf.js');
  const pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
  const doc = await pdfjs.getDocument({ data: buildCvPdf(text.split('\n')).bytes }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 1.6 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  return canvas.toDataURL('image/png').split(',')[1];
}, sample);
await save('cv-en-pdf.png', stage(`<div class="sheet"><img src="data:image/png;base64,${pdfPage}"></div>`, 900, 48));

const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await phone.emulateMedia({ reducedMotion: 'reduce' });
await phone.goto(url);
await phone.click('#try-example');
await phone.waitForSelector('#score-title');
await phone.waitForTimeout(500);
await phone.evaluate(() => document.querySelector('.report-head').scrollIntoView());
await save('movil.png', stage(`<div class="phone"><img src="${uri(await phone.screenshot())}"></div>`, 700, 48));

await browser.close();
server.close();
