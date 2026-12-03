// Generación de códigos de barras sin dependencias: Code 128 (códigos internos y genéricos),
// EAN-13, EAN-8 y UPC-A (códigos de fábrica). Devuelve módulos (barras/espacios) y los dibuja en SVG o PDF.
//
// Códigos internos de CharTech (permanentes, nunca se reasignan):
//   CTP000123 → producto (repuesto o accesorio) · CTE000045 → equipo en venta · CT-00012 → orden de reparación

// ---------- Code 128 ----------
const C128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
const START_B = 104; const START_C = 105; const TO_C = 99; const TO_B = 100; const STOP = 106;

const isDigit = (c) => c >= '0' && c <= '9';
const digitRun = (s, i) => { let n = 0; while (i + n < s.length && isDigit(s[i + n])) n++; return n; };

// Valores de Code 128 (con inicio y dígito verificador). Usa el subconjunto C para tramos numéricos largos
// (códigos más cortos) y B para el resto. Solo ASCII imprimible (32-126).
export function code128Values(text) {
  const s = String(text);
  if (!s.length || s.length > 80) throw new Error('El código debe tener entre 1 y 80 caracteres');
  for (const ch of s) { const c = ch.charCodeAt(0); if (c < 32 || c > 126) throw new Error('El código solo puede tener letras sin acento, números y símbolos comunes'); }
  const vals = []; let set = null; let i = 0;
  const useC = (i) => { const run = digitRun(s, i); const atEdge = i === 0 || i + run === s.length; return run >= (atEdge ? 4 : 6) || (run === s.length && run >= 2 && run % 2 === 0); };
  while (i < s.length) {
    if (useC(i)) {
      let run = digitRun(s, i);
      if (run % 2 === 1) { // dígito impar: va en B (al principio si el tramo arranca el código, si no al final)
        if (i === 0) { if (set !== 'B') { vals.push(set ? TO_B : START_B); set = 'B'; } vals.push(s.charCodeAt(i) - 32); i++; run--; } else run--;
      }
      if (set !== 'C') { vals.push(set ? TO_C : START_C); set = 'C'; }
      for (let k = 0; k < run; k += 2) vals.push(Number(s.substr(i + k, 2)));
      i += run;
    } else {
      if (set !== 'B') { vals.push(set ? TO_B : START_B); set = 'B'; }
      vals.push(s.charCodeAt(i) - 32); i++;
    }
  }
  let sum = vals[0];
  for (let k = 1; k < vals.length; k++) sum += vals[k] * k;
  vals.push(sum % 103, STOP);
  return vals;
}
// Anchos alternados barra/espacio (empieza con barra)
const c128Widths = (text) => code128Values(text).map((v) => C128[v]).join('').split('').map(Number);

// ---------- EAN / UPC ----------
const EAN_L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'];
const EAN_G = EAN_L.map((p) => p.split('').reverse().join(''));
const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
export function eanCheckDigit(body) { // body sin el dígito verificador
  let sum = 0; const d = body.split('').reverse().map(Number);
  d.forEach((n, i) => { sum += n * (i % 2 === 0 ? 3 : 1); });
  return (10 - (sum % 10)) % 10;
}
export const validEan = (s) => /^\d{8}$|^\d{12,13}$/.test(s) && eanCheckDigit(s.slice(0, -1)) === Number(s.at(-1));

function eanWidths(code) {
  // Devuelve anchos alternados empezando por barra (guarda inicial), sin zonas de silencio
  const out = [1, 1, 1];
  const push = (pattern, startWithBar) => { for (const w of pattern) out.push(Number(w)); void startWithBar; };
  if (code.length === 13) {
    const parity = EAN_PARITY[Number(code[0])];
    for (let i = 1; i <= 6; i++) push((parity[i - 1] === 'L' ? EAN_L : EAN_G)[Number(code[i])]);
    out.push(1, 1, 1, 1, 1);
    for (let i = 7; i <= 12; i++) push(EAN_L[Number(code[i])]);
  } else { // EAN-8
    for (let i = 0; i < 4; i++) push(EAN_L[Number(code[i])]);
    out.push(1, 1, 1, 1, 1);
    for (let i = 4; i < 8; i++) push(EAN_L[Number(code[i])]);
  }
  out.push(1, 1, 1);
  return out;
}

// Formato a usar: los códigos de fábrica válidos se respetan (EAN-13/EAN-8/UPC-A); todo lo demás va en Code 128.
export function detectFormat(text) {
  const s = String(text);
  if (/^\d{13}$/.test(s) && validEan(s)) return 'ean13';
  if (/^\d{12}$/.test(s) && validEan(s)) return 'upca';
  if (/^\d{8}$/.test(s) && validEan(s)) return 'ean8';
  return 'code128';
}

// Modelo común: { widths: [b,s,b,s,...], quiet: módulos de zona de silencio, format, text }
export function encode(text, format = 'auto') {
  const s = String(text ?? '').trim();
  const f = format === 'auto' ? detectFormat(s) : format;
  if (f === 'ean13') return { format: f, text: s, widths: eanWidths(s), quiet: 11 };
  if (f === 'upca') return { format: f, text: s, widths: eanWidths('0' + s), quiet: 11 };
  if (f === 'ean8') return { format: f, text: s, widths: eanWidths(s), quiet: 7 };
  return { format: 'code128', text: s, widths: c128Widths(s), quiet: 10 };
}
export const totalModules = (enc) => enc.widths.reduce((a, b) => a + b, 0) + enc.quiet * 2;

// Barras como rectángulos [x, ancho] en módulos (sin zona de silencio)
export function bars(enc) {
  const out = []; let x = 0;
  enc.widths.forEach((w, i) => { if (i % 2 === 0) out.push([x, w]); x += w; });
  return out;
}

const escXml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// SVG escalable. width/height en unidades del usuario (por defecto en módulos, para que el navegador escale sin borrosidad).
export function svg(text, { format = 'auto', height = 50, showText = true, fontSize = 10 } = {}) {
  const enc = encode(text, format);
  const W = totalModules(enc); const H = height + (showText ? fontSize + 4 : 0);
  const rects = bars(enc).map(([x, w]) => `<rect x="${x + enc.quiet}" y="0" width="${w}" height="${height}"/>`).join('');
  const label = showText ? `<text x="${W / 2}" y="${height + fontSize + 1}" font-family="monospace" font-size="${fontSize}" text-anchor="middle" fill="#000">${escXml(enc.text)}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" shape-rendering="crispEdges" data-format="${enc.format}"><rect width="${W}" height="${H}" fill="#fff"/><g fill="#000">${rects}</g>${label}</svg>`;
}

// ---------- Códigos internos ----------
export const PREFIX = { product: 'CTP', device: 'CTE' };
export const internalCode = (kind, id) => `${PREFIX[kind]}${String(id).padStart(6, '0')}`;
export const ORDER_CODE_RE = /^CT-\d{5,}$/i;
export const INTERNAL_RE = /^CT[PE]\d{6,}$/i;

// Normaliza lo que entrega un lector (espacios, saltos, minúsculas en códigos internos)
export function normalizeScan(v) {
  let s = String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (/^ct[-pe]/i.test(s)) s = s.toUpperCase();
  return s.slice(0, 80);
}

// Validación de un código de fábrica cargado a mano o escaneado
export function cleanBarcode(v) {
  const s = normalizeScan(v);
  if (!s) return null;
  if (!/^[\x21-\x7e]{3,48}$/.test(s)) throw Object.assign(new Error('El código de barras debe tener entre 3 y 48 caracteres, sin espacios ni acentos'), { status: 400, expose: true });
  if (INTERNAL_RE.test(s) || ORDER_CODE_RE.test(s)) throw Object.assign(new Error('Ese formato está reservado para los códigos internos de CharTech'), { status: 400, expose: true });
  return s;
}
