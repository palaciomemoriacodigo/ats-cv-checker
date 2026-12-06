// Lectura de archivos en el navegador: PDF (pdf.js), DOCX (mammoth) y texto plano.
// Nada de lo que se lee aquí sale del navegador.

import { layoutPage, cleanOddChars } from './layout.js';
import { L } from './i18n.js';

const MAX_BYTES = 10 * 1024 * 1024;

let pdfjsPromise = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../vendor/pdfjs/pdf.min.mjs').then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

let mammothPromise = null;
function loadMammoth() {
  if (!mammothPromise) {
    mammothPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('../vendor/mammoth/mammoth.browser.min.js', import.meta.url).href;
      script.onload = () => resolve(window.mammoth);
      script.onerror = () => reject(new Error(L('No se ha podido cargar el lector de DOCX.', 'The DOCX reader could not be loaded.')));
      document.head.appendChild(script);
    });
  }
  return mammothPromise;
}

async function extractPdf(buffer) {
  const pdfjs = await loadPdfjs();
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: buffer }).promise;
  } catch (err) {
    if (err && err.name === 'PasswordException') throw new Error(L('El PDF está protegido con contraseña. Un ATS tampoco podría abrirlo: guárdalo sin protección.', 'The PDF is password-protected. An ATS could not open it either: save it without protection.'));
    throw new Error(L('No he podido abrir el PDF. Comprueba que el archivo no está dañado.', 'I could not open the PDF. Check that the file is not damaged.'));
  }
  const imageOps = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageXObjectRepeat]);
  const lines = [];
  let columns = false;
  let images = 0;
  let tables = 0;

  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = content.items
      .filter((it) => typeof it.str === 'string')
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        w: it.width,
        h: it.height || Math.abs(it.transform[3]) || Math.abs(it.transform[0]),
      }));
    const layout = layoutPage(items, viewport.width);
    if (layout.columns && n <= 2) columns = true;
    tables += layout.tables || 0;
    if (lines.length) lines.push('');
    lines.push(...layout.lines);
    try {
      const ops = await page.getOperatorList();
      images += ops.fnArray.filter((fn) => imageOps.has(fn)).length;
    } catch {
      // Si una imagen no se puede decodificar no afecta al texto.
    }
  }
  const cleaned = cleanOddChars(lines.map((l) => l.normalize('NFKC')));
  return { lines: cleaned.lines, meta: { kind: 'pdf', pages: pdf.numPages, columns, images, tables, oddChars: cleaned.odd } };
}

/** Recorre el HTML que genera mammoth y devuelve una línea por párrafo, título o viñeta. */
function htmlToLines(root) {
  const lines = [];
  const inline = (node) => {
    let text = '';
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) text += child.textContent;
      else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName;
        if (tag === 'UL' || tag === 'OL') continue;
        if (tag === 'BR') text += '\n';
        else text += inline(child);
      }
    }
    return text;
  };
  const walk = (node) => {
    for (const child of node.children) {
      const tag = child.tagName;
      if (/^(P|H[1-6])$/.test(tag)) {
        const text = inline(child);
        for (const part of text.split('\n')) lines.push(part.trim());
        if (/^H/.test(tag)) continue;
      } else if (tag === 'LI') {
        const text = inline(child).trim();
        if (text) lines.push('• ' + text);
        walk(child);
      } else {
        walk(child);
      }
    }
  };
  walk(root);
  return lines;
}

async function extractDocx(buffer) {
  const mammoth = await loadMammoth();
  let result;
  try {
    result = await mammoth.convertToHtml(
      { arrayBuffer: buffer },
      { convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })) }
    );
  } catch {
    throw new Error(L('No he podido abrir el DOCX. Si es un .doc antiguo, guárdalo como .docx o PDF.', 'I could not open the DOCX. If it is an old .doc file, save it as .docx or PDF.'));
  }
  const doc = new DOMParser().parseFromString(result.value, 'text/html');
  const cleaned = cleanOddChars(htmlToLines(doc.body).map((l) => l.normalize('NFKC')));
  return {
    lines: cleaned.lines,
    meta: {
      kind: 'docx',
      pages: null,
      columns: false,
      images: doc.querySelectorAll('img').length,
      tables: doc.querySelectorAll('table').length,
      oddChars: cleaned.odd,
    },
  };
}

/**
 * @param {File} file
 * @returns {Promise<{lines: string[], meta: object}>}
 */
export async function extractFile(file) {
  if (file.size > MAX_BYTES) throw new Error(L('El archivo supera los 10 MB. Un CV no debería pesar tanto: reduce las imágenes.', 'The file is over 10 MB. A CV should not be that heavy: reduce the images.'));
  const name = file.name.toLowerCase();
  let out;
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    out = await extractPdf(await file.arrayBuffer());
  } else if (name.endsWith('.docx')) {
    out = await extractDocx(await file.arrayBuffer());
  } else if (name.endsWith('.txt') || file.type === 'text/plain') {
    const cleaned = cleanOddChars((await file.text()).normalize('NFKC').split(/\r?\n/));
    out = { lines: cleaned.lines, meta: { kind: 'txt', pages: null, columns: false, images: 0, tables: 0, oddChars: cleaned.odd } };
  } else {
    throw new Error(L('Formato no admitido. Sube tu CV en PDF o DOCX, que son los formatos que aceptan los ATS.', 'Format not supported. Upload your CV as a PDF or DOCX, which are the formats ATS accept.'));
  }
  out.meta.fileName = file.name;
  return out;
}
