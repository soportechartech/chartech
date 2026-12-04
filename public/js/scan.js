// Escaneo de códigos de barras:
//  · Lector USB/Bluetooth (funciona como teclado): se reconoce por la velocidad de tipeo y el Enter final.
//    Fuera de un campo de texto abre directamente lo escaneado; dentro de un formulario evita que el Enter lo envíe.
//  · Cámara del celular: BarcodeDetector nativo (Chrome/Android) o, si no existe, la librería ZXing alojada en el
//    propio servidor (/vendor/zxing), cargada solo cuando se usa. La cámara requiere HTTPS (Tailscale).
import { api, toast, modal, esc, money, $, icon } from './lib.js';

const FAST_MS = 45; // tiempo máximo entre teclas de un lector
const MIN_LEN = 4;
let buf = ''; let last = 0; let times = [];
// Una pantalla puede quedarse con lo que escanea el lector (por ejemplo, la venta mostrador agrega al carrito)
let pageHandler = null;
export const onPageScan = (fn) => { pageHandler = fn; };
window.addEventListener('hashchange', () => { pageHandler = null; });
const editable = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

// ¿Las últimas teclas llegaron a velocidad de lector?
const wasBurst = (n) => n >= MIN_LEN && times.length >= MIN_LEN - 1 && times.slice(-(MIN_LEN - 1)).every((t) => t < FAST_MS);

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const now = performance.now(); const gap = now - last; last = now;
  const t = e.target;
  if (e.key === 'Enter') {
    // Si hay una lista desplegada (marca/modelo), el Enter elige de la lista: no es un lector
    if (t?.parentElement?.querySelector(':scope > .dropdown:not([hidden])')) return;
    if (editable(t) && t.tagName === 'INPUT') {
      const v = t.value.trim(); const burst = wasBurst(v.length);
      if (v && (burst || t.dataset.scan !== undefined)) {
        e.preventDefault(); e.stopPropagation(); // nunca enviar el formulario por el Enter de un lector
        t.dispatchEvent(new CustomEvent('scan', { detail: { code: v, burst }, bubbles: true }));
      }
    } else if (!editable(t) && buf.length >= MIN_LEN && wasBurst(buf.length)) {
      e.preventDefault(); const code = buf; buf = ''; times = [];
      if (pageHandler) pageHandler(code); else openCode(code);
    }
    buf = ''; times = []; return;
  }
  if (e.key.length !== 1) return;
  if (gap > 300) { buf = ''; times = []; } else times.push(gap);
  if (!editable(t)) buf += e.key;
}, true);

// Busca un código en todo el sistema y abre el resultado (o deja elegir si hay varios)
export async function openCode(code, { only } = {}) {
  code = String(code || '').trim();
  if (!code) return;
  let r;
  try { r = await api.get('/scan?code=' + encodeURIComponent(code)); } catch (e) { toast(e.message, 'err'); return; }
  const ms = only ? r.matches.filter((m) => only.includes(m.type)) : r.matches;
  if (!ms.length) { toast(`No se encontró nada con el código ${code}`, 'err'); return null; }
  if (ms.length === 1) { location.hash = ms[0].url; return ms[0]; }
  return new Promise((res) => {
    const m = modal({ title: `Código ${esc(code)}`, body: `<div class="list">${ms.map((x, i) => `<button class="li" data-i="${i}" style="width:100%;text-align:left;background:none;border:0;cursor:pointer"><div class="grow"><div class="t1">${esc(x.title)}</div><div class="small muted">${esc(x.subtitle || '')} · por ${esc(x.by)}</div></div>${x.price != null ? `<b>${money(x.price)}</b>` : ''}</button>`).join('')}</div>`, actions: [{ label: 'Cerrar' }] });
    m.el.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => { const x = ms[b.dataset.i]; m.close(); location.hash = x.url; res(x); });
  });
}

// Busca solo productos (para la venta mostrador). Devuelve el producto o null.
export async function findProduct(code) {
  const r = await api.get('/scan?code=' + encodeURIComponent(code));
  const ps = r.matches.filter((m) => m.type === 'product');
  if (ps.length === 1) return ps[0];
  if (!ps.length) { toast(`No hay ningún producto con el código ${code}`, 'err'); return null; }
  return new Promise((res) => {
    const m = modal({ title: 'Elegí el producto', body: `<div class="list">${ps.map((x, i) => `<button class="li" data-i="${i}" style="width:100%;text-align:left;background:none;border:0;cursor:pointer"><div class="grow">${esc(x.title)}<div class="small muted">${esc(x.subtitle)}</div></div><b>${money(x.price)}</b></button>`).join('')}</div>`, actions: [{ label: 'Cancelar', onClick: () => res(null) }] });
    m.el.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => { m.close(); res(ps[b.dataset.i]); });
  });
}

// Botón de cámara para poner al lado de un campo
export const camButton = (id, title = 'Escanear con la cámara') => `<button type="button" class="btn icon" id="${id}" title="${title}" aria-label="${title}">${icon('barcode', 18)}</button>`;

let zxingLoading = null;
const loadZXing = () => (window.ZXing ? Promise.resolve() : (zxingLoading ||= new Promise((ok, fail) => {
  const s = document.createElement('script'); s.src = '/vendor/zxing/zxing.min.js'; s.onload = ok; s.onerror = () => { zxingLoading = null; fail(new Error('No se pudo cargar el lector')); }; document.head.appendChild(s);
})));

// Abre la cámara y llama a onCode(código) cuando lee uno. Incluye ingreso manual como alternativa.
export function openCamera(onCode, { title = 'Escanear código' } = {}) {
  let stream = null; let timer = null; let done = false;
  const stop = () => { done = true; clearTimeout(timer); if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
  const m = modal({ title, body: `<div id="cam-wrap" style="position:relative;background:#000;border-radius:12px;overflow:hidden;aspect-ratio:4/3">
      <video id="cam-v" playsinline muted style="width:100%;height:100%;object-fit:cover"></video>
      <div style="position:absolute;left:10%;right:10%;top:38%;height:24%;border:3px solid rgba(255,255,255,.85);border-radius:10px;box-shadow:0 0 0 999px rgba(0,0,0,.35)"></div>
      <div id="cam-msg" style="position:absolute;left:0;right:0;bottom:8px;text-align:center;color:#fff;font-size:13px;text-shadow:0 1px 3px #000">Iniciando cámara…</div></div>
    <div class="row mt" style="gap:8px"><button type="button" class="btn" id="cam-torch" hidden>${icon('sun', 16)} Linterna</button>
    <form id="cam-man" class="row grow" style="gap:6px"><input id="cam-in" placeholder="O escribí el código" autocomplete="off" style="flex:1"><button class="btn">OK</button></form></div>`,
    actions: [{ label: 'Cerrar', onClick: stop }], onMount: () => {} });
  const root = m.el; const msg = (t) => { const e = $('#cam-msg', root); if (e) e.textContent = t; };
  const finish = (code) => { if (done) return; stop(); try { navigator.vibrate?.(80); } catch {} m.close(); onCode(String(code).trim()); };
  $('#cam-man', root).onsubmit = (e) => { e.preventDefault(); const v = $('#cam-in', root).value.trim(); if (v) finish(v); };
  // al cerrar el modal por fuera, apagar la cámara
  new MutationObserver((_, o) => { if (!document.body.contains(root)) { stop(); o.disconnect(); } }).observe(document.body, { childList: true, subtree: true });
  (async () => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { msg('La cámara solo funciona entrando por HTTPS (dirección de Tailscale). Escribí el código abajo.'); return; }
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }); }
    catch (e) { msg(e.name === 'NotAllowedError' ? 'Permiso de cámara denegado. Habilitalo en el navegador.' : 'No se pudo abrir la cámara.'); return; }
    if (done) { stop(); return; }
    const v = $('#cam-v', root); v.srcObject = stream; await v.play().catch(() => {});
    const track = stream.getVideoTracks()[0];
    try { if (track.getCapabilities?.().torch) { const b = $('#cam-torch', root); b.hidden = false; let on = false; b.onclick = () => { on = !on; track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); }; } } catch {}
    let detect;
    if ('BarcodeDetector' in window) {
      const fmts = await window.BarcodeDetector.getSupportedFormats().catch(() => []);
      const want = ['code_128', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_39', 'qr_code'].filter((f) => fmts.includes(f));
      if (want.length) { const bd = new window.BarcodeDetector({ formats: want }); detect = async () => (await bd.detect(v))[0]?.rawValue; }
    }
    if (!detect) {
      msg('Cargando lector…');
      try { await loadZXing(); } catch (e) { msg(e.message + '. Escribí el código abajo.'); return; }
      const Z = window.ZXing; const reader = new Z.MultiFormatReader(); const hints = new Map();
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.QR_CODE]);
      hints.set(Z.DecodeHintType.TRY_HARDER, true); reader.setHints(hints);
      const cv = document.createElement('canvas'); const ctx = cv.getContext('2d', { willReadFrequently: true });
      detect = async () => {
        if (!v.videoWidth) return null;
        const w = Math.min(800, v.videoWidth); const hgt = Math.round(v.videoHeight * (w / v.videoWidth));
        cv.width = w; cv.height = hgt; ctx.drawImage(v, 0, 0, w, hgt);
        try { return reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))).getText(); } catch { return null; }
      };
    }
    msg('Apuntá al código de barras');
    const loop = async () => { if (done) return; try { const c = await detect(); if (c) return finish(c); } catch {} timer = setTimeout(loop, 180); };
    loop();
  })();
  return m;
}
