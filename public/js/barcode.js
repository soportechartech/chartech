// Códigos de barras: dibujo (EAN-13 y Code 128), etiquetas para impresora térmica o A4, lector USB/Bluetooth y cámara del celular
import { state, api, $, esc, money, toast, modal, icon } from './lib.js';

// ---------- Dibujo ----------
const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_P = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
export const ean13Check = (d12) => String((10 - ([...d12].reduce((s, c, i) => s + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10);
export const isEan13 = (c) => /^\d{13}$/.test(c) && ean13Check(c.slice(0, 12)) === c[12];
export function ean13Bits(code) {
  const par = EAN_P[Number(code[0])];
  let b = '101';
  for (let i = 1; i <= 6; i++) b += (par[i - 1] === 'L' ? EAN_L : EAN_G)[Number(code[i])];
  b += '01010';
  for (let i = 7; i <= 12; i++) b += EAN_R[Number(code[i])];
  return b + '101';
}
const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 ' +
  '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 ' +
  '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
  '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 ' +
  '114131 311141 411131 211412 211214 211232 2331112').split(' ');
export function code128Bits(text) {
  const s = String(text).replace(/[^\x20-\x7E]/g, '');
  const vals = [];
  if (/^\d+$/.test(s) && s.length % 2 === 0 && s.length >= 4) { vals.push(105); for (let i = 0; i < s.length; i += 2) vals.push(Number(s.slice(i, i + 2))); }
  else { vals.push(104); for (const ch of s) vals.push(ch.charCodeAt(0) - 32); }
  vals.push(vals.reduce((sum, v, i) => sum + v * (i || 1), 0) % 103);
  vals.push(106);
  let bits = '';
  for (const v of vals) [...C128[v]].forEach((w, i) => { bits += (i % 2 ? '0' : '1').repeat(Number(w)); });
  return bits;
}
// SVG que se estira al ancho disponible (las barras quedan nítidas en impresoras térmicas)
export function barcodeSvg(code, { height = 40, text = true } = {}) {
  const c = String(code || '');
  if (!c) return '';
  const bits = isEan13(c) ? ean13Bits(c) : code128Bits(c);
  const q = 10; const w = bits.length + q * 2;
  let rects = ''; let x = 0;
  while (x < bits.length) { if (bits[x] === '1') { let e = x; while (bits[e] === '1') e++; rects += `<rect x="${x + q}" y="0" width="${e - x}" height="${height}"/>`; x = e; } else x++; }
  return `<svg class="bc" viewBox="0 0 ${w} ${height + (text ? 11 : 0)}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges"><g fill="#000">${rects}</g>${text ? `<text x="${w / 2}" y="${height + 9.5}" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" letter-spacing="${isEan13(c) ? 1.5 : 0.5}">${esc(c)}</text>` : ''}</svg>`;
}

// ---------- Etiquetas ----------
export const LABEL_SIZES = {
  '50x25': { label: 'Etiqueta 50 × 25 mm', w: 50, h: 25 },
  '40x30': { label: 'Etiqueta 40 × 30 mm', w: 40, h: 30 },
  '60x40': { label: 'Etiqueta 60 × 40 mm', w: 60, h: 40 },
  '58mm': { label: 'Ticket 58 mm', w: 58, h: 32 },
  '80mm': { label: 'Ticket 80 mm', w: 80, h: 40 },
  a4: { label: 'Hoja A4 (24 etiquetas de 70 × 37 mm)', w: 70, h: 37, sheet: true },
};
export const LABEL_FIELDS = [['name', 'Nombre del producto o equipo'], ['price', 'Precio de venta'], ['imei', 'IMEI o número de serie (equipos)'], ['grade', 'Estado y % de batería (usados)'], ['logo', 'Nombre del negocio']];

// item: { code, name, price, imei, grade, sub, copies }
export function printLabels(items, { size, fields } = {}) {
  const s = state.settings || {};
  const sz = LABEL_SIZES[size || s.label_size] || LABEL_SIZES['50x25'];
  const f = new Set(fields || s.label_fields || ['name', 'price', 'logo']);
  const list = items.flatMap((it) => Array(Math.max(1, Math.min(200, Number(it.copies) || 1))).fill(it)).filter((it) => it.code);
  if (!list.length) return toast('No hay nada para imprimir', 'err');
  const small = sz.h <= 25;
  const one = (it) => `<div class="lb">
    ${f.has('logo') ? `<div class="biz">${esc(s.business_name || 'CharTech')}</div>` : ''}
    ${f.has('name') && it.name ? `<div class="nm">${esc(it.name)}</div>` : ''}
    ${it.sub ? `<div class="sb">${esc(it.sub)}</div>` : ''}
    ${f.has('grade') && it.grade ? `<div class="sb">${esc(it.grade)}</div>` : ''}
    ${f.has('imei') && it.imei ? `<div class="sb">${esc(it.imei)}</div>` : ''}
    <div class="code">${barcodeSvg(it.code, { height: 40 })}</div>
    ${f.has('price') && it.price ? `<div class="pr">${esc(money(it.price))}</div>` : ''}
  </div>`;
  const css = sz.sheet
    ? `@page{size:A4;margin:10mm 0 0 0}body{margin:0}.sheet{display:grid;grid-template-columns:repeat(3,70mm);grid-auto-rows:37mm}.lb{width:70mm;height:37mm;padding:2.5mm 4mm}`
    : `@page{size:${sz.w}mm ${sz.h}mm;margin:0}body{margin:0}.lb{width:${sz.w}mm;height:${sz.h}mm;padding:${small ? '1mm 1.5mm' : '1.5mm 2.5mm'};page-break-after:always;break-after:page}.lb:last-child{page-break-after:auto;break-after:auto}`;
  const w = window.open('', '_blank');
  if (!w) return toast('El navegador bloqueó la ventana de impresión. Permití las ventanas emergentes.', 'err');
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas · ${esc(sz.label)}</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>
${css}
*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff}
.lb{display:flex;flex-direction:column;align-items:stretch;justify-content:center;overflow:hidden;text-align:center;line-height:1.1}
.biz{font-size:${small ? 6 : 7.5}pt;font-weight:700;letter-spacing:.5px;text-transform:uppercase}
.nm{font-size:${small ? 7 : 9}pt;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sb{font-size:${small ? 5.5 : 7}pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.code{flex:1;min-height:0;display:flex;margin:.5mm 0}.code svg{width:100%;height:100%}
.pr{font-size:${small ? 9 : 12}pt;font-weight:800}
@media screen{body{background:#E4E4E7;padding:60px 16px 16px}.lb,.sheet{background:#fff;margin:0 auto 8px;box-shadow:0 2px 10px rgba(0,0,0,.15)}.sheet .lb{margin:0;box-shadow:none;outline:1px dashed #ddd}
.bar{position:fixed;top:0;left:0;right:0;background:#18181B;color:#fff;padding:10px;text-align:center;font:14px Arial}.bar button{background:#5B21B6;color:#fff;border:0;border-radius:8px;padding:9px 16px;font-weight:700;margin-left:10px;cursor:pointer}}
@media print{.bar{display:none}}
</style></head><body><div class="bar">${list.length} etiqueta(s) · ${esc(sz.label)}<button onclick="print()">Imprimir</button></div>
${sz.sheet ? `<div class="sheet">${list.map(one).join('')}</div>` : list.map(one).join('')}
<script>setTimeout(()=>print(),500)</script></body></html>`);
  w.document.close();
}

export const deviceLabel = (d, copies = 1) => ({
  code: d.barcode || d.code, name: [d.brand, d.model, d.storage].filter(Boolean).join(' '), price: d.price,
  imei: d.imei ? `IMEI ${d.imei}` : d.serial ? `S/N ${d.serial}` : '', grade: d.condition === 'nuevo' ? 'Nuevo' : ['Usado', d.grade, d.battery != null ? `Bat. ${d.battery}%` : ''].filter(Boolean).join(' · '), copies,
});
export const productLabel = (p, copies = 1) => ({ code: p.barcode || p.sku, name: p.name, price: p.price, copies });
export const orderLabel = (o) => ({ code: o.code, name: `${o.code} · ${[o.brand, o.model].filter(Boolean).join(' ')}`, sub: `${o.customer_name || ''} · ${String(o.created_at || '').slice(0, 10).split('-').reverse().join('/')}`, copies: 1 });

// Diálogo para elegir tamaño, campos y copias antes de imprimir
export function labelDialog(items, { title = 'Imprimir etiquetas', showFields = true } = {}) {
  const s = state.settings || {};
  const fields = new Set(s.label_fields || ['name', 'price', 'logo']);
  modal({ title, size: items.length > 1 ? 'wide' : '', body: `<div class="fg c2">
    <label class="f">Tamaño<select id="lsz">${Object.entries(LABEL_SIZES).map(([k, v]) => `<option value="${k}"${k === (s.label_size || '50x25') ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
    ${items.length === 1 ? `<label class="f">Copias<input id="lcp" type="number" min="1" max="200" value="${items[0].copies || 1}"></label>` : '<div></div>'}
    ${showFields ? `<div class="f spanall"><span>Qué muestra</span><div class="chips">${LABEL_FIELDS.map(([k, l]) => `<label class="chk"><input type="checkbox" data-lf="${k}"${fields.has(k) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div></div>` : ''}
    ${items.length > 1 ? `<div class="spanall tbl-wrap" style="max-height:320px;overflow:auto"><table class="tbl"><thead><tr><th>Producto</th><th>Código</th><th style="width:90px">Copias</th></tr></thead><tbody>${items.map((it, i) => `<tr><td>${esc(it.name)}</td><td class="mono small">${esc(it.code || '— sin código —')}</td><td><input type="number" min="0" max="200" value="${it.copies ?? 1}" data-cp="${i}" style="width:70px"></td></tr>`).join('')}</tbody></table></div>` : ''}
    <p class="small muted spanall" style="margin:0">En la ventana de impresión elegí tu impresora térmica y el mismo tamaño de papel. La primera vez configurá márgenes en “Ninguno” y escala 100%.</p></div>`,
  actions: [{ label: 'Cancelar' }, { label: `${icon('printer')} Imprimir`, cls: 'primary', onClick: (m) => {
    const size = $('#lsz', m).value;
    const f = [...m.querySelectorAll('[data-lf]')].filter((x) => x.checked).map((x) => x.dataset.lf);
    const list = items.map((it, i) => ({ ...it, copies: items.length === 1 ? Number($('#lcp', m).value) || 1 : Number(m.querySelector(`[data-cp="${i}"]`).value) || 0 })).filter((it) => it.copies > 0);
    printLabels(list, { size, fields: showFields ? f : [...fields] });
  } }] });
}

// ---------- Lector de códigos ----------
// Pistola USB/Bluetooth: escribe muy rápido y termina con Enter. Se detecta fuera de los campos de texto.
let pageHandler = null;
export const setScanHandler = (fn) => { pageHandler = fn; };
export function initScanListener() {
  let buf = ''; let last = 0;
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) { buf = ''; return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const now = performance.now();
    if (now - last > 80) buf = '';
    last = now;
    if (e.key === 'Enter') { if (buf.length >= 4) { e.preventDefault(); const code = buf; buf = ''; handleScan(code); } buf = ''; return; }
    if (e.key.length === 1) buf += e.key;
  }, true);
  window.addEventListener('hashchange', () => { pageHandler = null; });
}
export async function handleScan(code) {
  code = String(code || '').trim();
  if (!code) return;
  if (pageHandler && (await pageHandler(code)) !== false) return;
  const r = await api.get(`/barcode/${encodeURIComponent(code)}`).catch(() => null);
  if (!r?.found) return toast(r?.forbidden ? 'No tenés permiso para ver eso' : `No encontré nada con el código ${code}`, 'err');
  if (r.type === 'order') location.hash = `#/ordenes/${r.id}`;
  else if (r.type === 'device') location.hash = `#/equipos/${r.id}`;
  else location.hash = `#/${r.kind === 'accesorio' ? 'accesorios' : 'repuestos'}?q=${encodeURIComponent(code)}`;
}

// Cámara del celular: BarcodeDetector (Android/Chrome) o ZXing (iPhone y el resto)
let zxingLoad = null;
const loadZxing = () => zxingLoad ||= new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = '/vendor/zxing.min.js'; sc.onload = () => res(window.ZXing); sc.onerror = () => rej(new Error('No se pudo cargar el lector')); document.head.appendChild(sc); });

export function scanCamera({ title = 'Escanear código', continuous = false, onCode } = {}) {
  return new Promise((resolve) => {
    let stream = null; let stopped = false; let reader = null; let lastCode = ''; let lastAt = 0;
    const secure = window.isSecureContext && navigator.mediaDevices?.getUserMedia;
    const { el, close } = modal({ title, body: `
      ${secure ? '<div class="scan-box"><video playsinline muted></video><div class="scan-line"></div></div><p class="small muted center" id="scmsg">Apuntá la cámara al código de barras</p>'
        : `<div class="alert warn">${icon('info')}<div>La cámara del celular solo se puede usar cuando entrás a CharTech con una dirección segura (<b>https://</b>), por ejemplo la de Tailscale. Con la dirección del WiFi (http://192.168…) el navegador la bloquea. Mientras tanto, escribí el código abajo.</div></div>`}
      <form id="scf" class="row" style="margin-top:10px"><input id="scin" placeholder="O escribí el código y Enter" inputmode="text" autocomplete="off" style="flex:1"><button class="btn">${icon('check')}</button></form>`,
    onMount: (m) => { $('#scf', m).onsubmit = (e) => { e.preventDefault(); const v = $('#scin', m).value.trim(); if (v) found(v); }; } });
    const stop = () => { stopped = true; try { reader?.reset?.(); } catch {} stream?.getTracks().forEach((t) => t.stop()); };
    const obs = new MutationObserver(() => { if (!document.body.contains(el)) { obs.disconnect(); stop(); resolve(null); } });
    obs.observe(document.body, { childList: true });
    function found(code) {
      const now = Date.now();
      if (code === lastCode && now - lastAt < 2500) return;
      lastCode = code; lastAt = now;
      navigator.vibrate?.(60);
      if (continuous && onCode) { onCode(code); const msg = $('#scmsg', el); if (msg) msg.innerHTML = `✔ ${esc(code)} — seguí escaneando o cerrá`; $('#scin', el) && ($('#scin', el).value = ''); return; }
      obs.disconnect(); stop(); close(); resolve(code); onCode?.(code);
    }
    if (!secure) return;
    const video = $('video', el);
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        if (stopped) return stop();
        video.srcObject = stream; await video.play();
        const formats = ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code', 'itf'];
        let det = null;
        if ('BarcodeDetector' in window) { try { const sup = await window.BarcodeDetector.getSupportedFormats(); det = new window.BarcodeDetector({ formats: formats.filter((f) => sup.includes(f)) }); } catch { det = null; } }
        if (det) {
          const tick = async () => { if (stopped) return; try { const r = await det.detect(video); if (r[0]?.rawValue) found(r[0].rawValue); } catch {} setTimeout(tick, 180); };
          tick();
        } else {
          const ZX = await loadZxing();
          reader = new ZX.BrowserMultiFormatReader();
          const loop = async () => { if (stopped) return; try { const r = await reader.decodeOnceFromStream(stream, video); if (r?.text) found(r.text); } catch {} if (!stopped && continuous) setTimeout(loop, 400); };
          loop();
        }
      } catch (e) { const msg = $('#scmsg', el); if (msg) msg.innerHTML = `<span class="err">No se pudo abrir la cámara: ${esc(e.message || e)}. Revisá el permiso de cámara del navegador.</span>`; }
    })();
  });
}
