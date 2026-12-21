// Utilidades compartidas: API, formato, íconos, modales, avisos
export const state = { user: null, perms: [], settings: {}, statuses: [], users: [], ai: { ready: false, allowed: false } };
export const can = (p) => state.perms.includes('*') || state.perms.includes(p);

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v ?? '').trim().replace(/\s+/g, '');
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};
export const fdate = (s) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
export const fdatetime = (s) => (s ? `${fdate(s)} ${String(s).slice(11, 16)}` : '');
export const ago = (s) => {
  if (!s) return '';
  const d = (Date.now() - new Date(String(s).replace(' ', 'T')).getTime()) / 1000;
  if (d < 60) return 'recién'; if (d < 3600) return `hace ${Math.floor(d / 60)} min`; if (d < 86400) return `hace ${Math.floor(d / 3600)} h`;
  if (d < 86400 * 30) return `hace ${Math.floor(d / 86400)} d`; return fdate(s);
};
export const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
export const initials = (n) => String(n || '?').split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
export const device = (o) => [o.brand, o.model].filter(Boolean).join(' ') || 'Equipo';

// ---------- Actividad del usuario (para el cierre de sesión por inactividad) ----------
// Se guarda en localStorage para que varias pestañas abiertas cuenten como una sola sesión.
const ACT_KEY = 'ct_last_activity';
let lastAct = 0; // abrir o recargar la página cuenta como actividad (se marca abajo)
export const lastActivity = () => Math.max(lastAct, Number(localStorage.getItem(ACT_KEY)) || 0);
export function markActivity(force) {
  const now = Date.now();
  if (force !== true && now - lastAct < 5000) return;
  lastAct = now; try { localStorage.setItem(ACT_KEY, String(now)); } catch { /* modo privado */ }
}
['pointerdown', 'keydown', 'wheel', 'touchstart', 'input'].forEach((ev) => addEventListener(ev, markActivity, { capture: true, passive: true }));
markActivity();

// ---------- API ----------
// background: consultas automáticas (notificaciones) que no cuentan como actividad para el servidor.
export async function api(path, { method = 'GET', body, background = false, signal } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (background) headers['X-CT-Background'] = '1';
  const res = await fetch('/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin', signal });
  let data = null; try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (res.status === 401 && !path.startsWith('/auth/')) {
    const msg = data?.error || 'Sesión expirada. Volvé a ingresar.';
    dispatchEvent(new CustomEvent('ct:session-ended', { detail: msg }));
    throw new Error(msg);
  }
  if (!res.ok) throw new Error(data?.error || `Error ${res.status}`);
  return data;
}
api.get = (p) => api(p);
api.post = (p, b = {}) => api(p, { method: 'POST', body: b });
api.put = (p, b = {}) => api(p, { method: 'PUT', body: b });
api.del = (p) => api(p, { method: 'DELETE' });
export const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, v); const s = p.toString(); return s ? '?' + s : ''; };

// ---------- Íconos (trazos estilo Lucide) ----------
const I = {
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z"/>',
  board: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  calc: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M16 14v4M16 10h.01M12 10h.01M8 10h.01M12 14h.01M8 14h.01M12 18h.01M8 18h.01"/>',
  tag: '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1"/>',
  box: '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  phone: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  settings: '<path d="M20 7h-9M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  barcode: '<path d="M3 5v14M7 5v14M10 5v14M14 5v14M17 5v14M21 5v14" stroke-width="1.6"/><path d="M5 5v14M12 5v14M19 5v14" stroke-width="0.8"/>',
  phone2: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  edit: '<path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  trash: '<path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  printer: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  wa: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  back: '<path d="m12 19-7-7 7-7M19 12H5"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  dollar: '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  whatsapp: '<path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/>',
  print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M16 13H8M16 17H8M10 9H8"/>',
  up: '<path d="M22 7 13.5 15.5 8.5 10.5 2 17"/><path d="M16 7h6v6"/>',
  down: '<path d="M22 17 13.5 8.5 8.5 13.5 2 7"/><path d="M16 17h6v-6"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61M2 2l20 20"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  sparkle: '<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0L14.06 8.5a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z"/><path d="M20 3v4M22 5h-4M4 17v2M5 18H3"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  package_in: '<path d="M12 3v12M8 11l4 4 4-4"/><path d="M8 5H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-4"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
};
export const icon = (n, size) => `<svg class="i" viewBox="0 0 24 24"${size ? ` style="width:${size}px;height:${size}px"` : ''}>${I[n] || I.box}</svg>`;

// ---------- Avisos ----------
export function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === 'err' ? 'alert' : 'check')}<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 300); }, type === 'err' ? 5000 : 2800);
}
export const fail = (e) => toast(e?.message || String(e), 'err');

// ---------- Modales ----------
export function modal({ title, body = '', size = '', actions = [], onMount, onClose, dismiss = true }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${size}"><div class="modal-h"><h3>${title}</h3><button class="btn ghost icon" data-x>${icon('x')}</button></div>
    <div class="modal-b">${body}</div>${actions.length ? `<div class="modal-f">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-a="${i}">${a.label}</button>`).join('')}</div>` : ''}</div>`;
  document.body.appendChild(bg);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    bg.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  // Escape cierra solo la ventana de arriba (cuando hay una ventana abierta encima de otra)
  const onKey = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.modal-bg')].pop() === bg) close(); };
  document.addEventListener('keydown', onKey);
  $('[data-x]', bg).onclick = close;
  if (dismiss) bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  const el = $('.modal', bg);
  actions.forEach((a, i) => {
    $(`[data-a="${i}"]`, bg).onclick = async (ev) => {
      if (!a.onClick) return close();
      const btn = ev.currentTarget; btn.disabled = true;
      try { const r = await a.onClick(el, close); if (r !== false) close(); } catch (e) { fail(e); } finally { btn.disabled = false; }
    };
  });
  const first = $('input:not([type=hidden]):not([type=checkbox]),select,textarea', el);
  if (first) setTimeout(() => first.focus(), 50);
  onMount?.(el, close);
  return { el, close };
}
export function confirmBox(text, { ok = 'Confirmar', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    modal({ title: 'Confirmar', body: `<p style="margin:0">${text}</p>`, onClose: () => finish(false), actions: [
      { label: 'Cancelar', onClick: () => finish(false) },
      { label: ok, cls: danger ? 'danger' : 'primary', onClick: () => finish(true) },
    ] });
  });
}
// Lee un formulario a objeto. data-num => número, checkbox => boolean
export function formData(root) {
  const o = {};
  $$('[name]', root).forEach((el) => {
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else o[el.name] = el.dataset.num !== undefined ? (el.value === '' ? '' : num(el.value)) : el.value;
  });
  return o;
}
export const opts = (list, sel, { empty } = {}) => (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') +
  list.map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`; }).join('');

export const badge = (name, color) => `<span class="badge" style="color:${esc(color)};background:${esc(color)}1f"><span class="d"></span>${esc(name)}</span>`;
export const statusBadge = (o) => badge(o.status_name || '—', o.status_color || '#71717A');
export const empty = (text, ic = 'box') => `<div class="empty">${icon(ic)}<div>${text}</div></div>`;
export const loading = () => '<div class="loading"><div class="spinner"></div></div>';
export const pageHead = (title, sub = '', acts = '', backHref = '') => `${backHref ? `<a class="back" href="${backHref}">${icon('back', 16)} Volver</a>` : ''}
  <div class="ph"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="acts">${acts}</div></div>`;
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// Barra de paginación reutilizable para listados con conteo real
export function pager(box, { total = 0, offset = 0, limit = 50, onChange, label = 'registros' }) {
  if (!box) return;
  if (!total) { box.innerHTML = ''; return; }
  const from = offset + 1;
  const to = Math.min(offset + limit, total);
  const pages = Math.max(1, Math.ceil(total / limit));
  const cur = Math.floor(offset / limit) + 1;
  if (pages <= 1) {
    box.innerHTML = `<div class="row between small muted" style="padding:10px 16px;border-top:1px solid var(--border)"><span>${total} ${esc(label)}</span></div>`;
    return;
  }
  box.innerHTML = `<div class="row between wrap small" style="padding:10px 16px;border-top:1px solid var(--border);gap:8px">
    <span class="muted">Mostrando <b>${from}–${to}</b> de <b>${total}</b> ${esc(label)}</span>
    <div class="row" style="gap:6px">
      <button class="btn sm" data-pg="prev" ${cur <= 1 ? 'disabled' : ''}>${icon('left', 14)} Anterior</button>
      <span class="muted">Página ${cur} / ${pages}</span>
      <button class="btn sm" data-pg="next" ${cur >= pages ? 'disabled' : ''}>Siguiente ${icon('right', 14)}</button>
    </div></div>`;
  const prev = $('[data-pg="prev"]', box);
  const next = $('[data-pg="next"]', box);
  if (prev) prev.onclick = () => onChange(Math.max(0, offset - limit));
  if (next) next.onclick = () => onChange(offset + limit);
}

// ---------- Desplegables de autocompletado ----------
// Evita que un desplegable vuelva a aparecer después de elegir una opción (sobre todo en celulares):
//  - las búsquedas viejas que terminan tarde se descartan (número de versión),
//  - solo se muestra si el campo sigue enfocado,
//  - al elegir / cerrar se cancela la búsqueda pendiente,
//  - tocar fuera del campo o del desplegable lo cierra.
export function dropdownGuard(input, dd) {
  let timer = null; let ver = 0;
  const g = {
    later(fn, ms = 150) { clearTimeout(timer); const v = ++ver; timer = setTimeout(() => fn(v), ms); },
    now(fn) { clearTimeout(timer); const v = ++ver; return fn(v); },
    ok: (v) => v === ver && document.activeElement === input,
    close() { clearTimeout(timer); ver++; dd.hidden = true; },
  };
  dd._guard = g;
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) g.close(); }, 150));
  return g;
}
if (typeof document !== 'undefined' && !window.__ctDropdownCloser) {
  window.__ctDropdownCloser = true;
  document.addEventListener('pointerdown', (e) => {
    for (const dd of document.querySelectorAll('.dropdown:not([hidden])')) {
      const box = dd.parentElement;
      if (box && !box.contains(e.target)) { if (dd._guard) dd._guard.close(); else dd.hidden = true; }
    }
  }, true);
}

// Abre WhatsApp sin que el navegador bloquee la ventana (se abre antes de la llamada al servidor)
export async function openWhatsApp(getUrl) {
  const w = window.open('about:blank', '_blank');
  try {
    const url = await getUrl();
    if (!url) { w?.close(); return; }
    if (w) w.location.href = url; else location.href = url;
  } catch (e) { w?.close(); fail(e); throw e; }
}
export function waUrl(phone, text) {
  let d = String(phone || '').replace(/\D/g, ''); const cc = state.settings.wa_country || '549';
  if (d) {
    if (d.startsWith('00')) d = d.slice(2);
    if (cc === '549') {
      if (d.startsWith('549')) d = d.slice(3);
      else if (d.startsWith('54')) d = d.slice(2);
      if (d.startsWith('0')) d = d.slice(1);
      if (d.length === 12) {
        if (d.startsWith('1115')) d = '11' + d.slice(4);
        else if (/^\d{3}15\d{7}$/.test(d)) d = d.slice(0, 3) + d.slice(5);
        else if (/^\d{4}15\d{6}$/.test(d)) d = d.slice(0, 4) + d.slice(6);
      }
      d = '549' + d;
    } else if (!d.startsWith(cc)) d = cc + d.replace(/^0/, '');
  }
  return `https://api.whatsapp.com/send?phone=${d}&text=${encodeURIComponent(text)}`;
}
export const fill = (tpl, vars) => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
export async function copyText(t) { try { await navigator.clipboard.writeText(t); toast('Copiado al portapapeles'); } catch { prompt('Copiá el texto:', t); } }

// Reduce una imagen (foto del celular) antes de subirla
export function resizeImage(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = reject; img.src = url;
  });
}
export function lightbox(src) {
  const el = document.createElement('div'); el.className = 'lightbox'; el.innerHTML = `<img src="${esc(src)}">`;
  el.onclick = () => el.remove(); document.body.appendChild(el);
}

// Buscador de clientes con alta rápida. onPick(cliente | {nuevo})
// Buscador genérico con desplegable y opción "Crear …" (clientes, vendedores, etc.)
export function searchPicker(container, { placeholder, search, render, newLabel, onNew, onPick, minChars = 2 }) {
  container.innerHTML = `<div class="rel"><div class="search" style="max-width:none">${icon('search')}<input placeholder="${esc(placeholder)}" autocomplete="off"></div><div class="dropdown" hidden></div></div>`;
  const input = $('input', container); const dd = $('.dropdown', container);
  const g = dropdownGuard(input, dd);
  const run = () => g.later(async (v) => {
    const term = input.value.trim();
    if (term.length < minChars) { g.close(); return; }
    const list = await search(term).catch(() => []);
    if (!g.ok(v)) return; // ya eligió, cerró o siguió escribiendo
    dd.innerHTML = list.map((c, i) => `<div class="it" data-i="${i}">${render(c)}</div>`).join('')
      + (onNew ? `<div class="it" data-new>${icon('plus')}<b>${esc(newLabel(term))}</b></div>` : '') || '<div class="empty">Sin resultados</div>';
    dd.hidden = false;
    $$('.it', dd).forEach((it) => it.onmousedown = (ev) => {
      ev.preventDefault(); g.close();
      if (it.dataset.new !== undefined) onNew(term); else onPick(list[Number(it.dataset.i)]);
    });
  }, 250);
  input.addEventListener('input', (e) => { if (e.isTrusted) run(); });
  return input;
}
const looksLikePhone = (t) => /^[\d\s+()-]{6,}$/.test(t);
const personRow = (c, extra = '') => `<span class="avatar" style="width:28px;height:28px;font-size:11px">${esc(initials(c.name))}</span><div><b>${esc(c.name)}</b><div class="small muted">${esc([c.phone, c.dni ? `DNI ${c.dni}` : ''].filter(Boolean).join(' · '))} ${extra}</div></div>`;

// Alta rápida de cliente en una ventana encima de la actual (no hace falta ir a Clientes)
export function quickCustomer(term, onCreated) {
  const phone = looksLikePhone(term) ? term : ''; const name = phone ? '' : term;
  modal({ title: 'Nuevo cliente', body: `<form class="fg c2" id="qcf" onsubmit="return false">
    <label class="f spanall">Nombre y apellido<input name="name" value="${esc(name)}" required></label>
    <label class="f">WhatsApp / teléfono<input name="phone" value="${esc(phone)}" inputmode="tel" placeholder="11 2345 6789"></label>
    <label class="f">DNI / CUIT<input name="dni" inputmode="numeric"></label>
    <label class="f spanall">Email<input name="email" type="email"></label></form>`,
  actions: [{ label: 'Cancelar' }, { label: 'Crear cliente', cls: 'primary', onClick: async (el) => {
    const d = formData($('#qcf', el)); if (!d.name?.trim()) { toast('Falta el nombre', 'err'); return false; }
    const c = await api.post('/customers', d); toast('Cliente creado'); onCreated(c);
  } }] });
}

// inlineNew: en vez de abrir la ventana de alta, devuelve { _new, name } para que la pantalla pida los datos (órdenes y turnos)
export function customerPicker(container, onPick, { allowNew = true, inlineNew = false } = {}) {
  return searchPicker(container, {
    placeholder: 'Buscar cliente por nombre, teléfono o DNI…',
    search: (term) => api.get('/customers' + qs({ q: term, limit: 8 })),
    render: (c) => personRow(c, c.orders_count ? `· ${c.orders_count} órdenes` : ''),
    newLabel: (term) => `Crear cliente “${term}”`,
    onNew: allowNew ? (term) => (inlineNew ? onPick({ _new: true, name: looksLikePhone(term) ? '' : term, phone: looksLikePhone(term) ? term : '' }) : quickCustomer(term, onPick)) : null,
    onPick,
  });
}

// Vendedores (particulares a los que se les compra un usado): agenda aparte de Clientes
export function quickSeller(term, onCreated, s = {}) {
  const phone = looksLikePhone(term) ? term : ''; const name = phone ? '' : term;
  modal({ title: s.id ? 'Editar vendedor' : 'Nuevo vendedor', body: `<form class="fg c2" id="qsf" onsubmit="return false">
    <label class="f spanall">Nombre y apellido<input name="name" value="${esc(s.name ?? name)}" required></label>
    <label class="f">DNI <small class="muted">(recomendado)</small><input name="dni" inputmode="numeric" value="${esc(s.dni || '')}"></label>
    <label class="f">Teléfono<input name="phone" inputmode="tel" value="${esc(s.phone ?? phone)}"></label>
    <label class="f spanall">Dirección<input name="address" value="${esc(s.address || '')}"></label>
    <label class="f spanall">Notas<textarea name="notes" style="min-height:50px">${esc(s.notes || '')}</textarea></label></form>
    <p class="small muted" style="margin:8px 0 0">Solo el nombre es obligatorio. El DNI sirve para respaldar la compra si el IMEI tuviera algún reclamo.</p>`,
  actions: [{ label: 'Cancelar' }, { label: s.id ? 'Guardar' : 'Crear vendedor', cls: 'primary', onClick: async (el) => {
    const d = formData($('#qsf', el)); if (!d.name?.trim()) { toast('Falta el nombre', 'err'); return false; }
    const r = s.id ? await api.put(`/sellers/${s.id}`, d) : await api.post('/sellers', d); toast(s.id ? 'Vendedor guardado' : 'Vendedor creado'); onCreated(r);
  } }] });
}
export function sellerPicker(container, onPick) {
  return searchPicker(container, {
    placeholder: 'Buscar vendedor por nombre, DNI o teléfono…',
    search: (term) => api.get('/sellers' + qs({ q: term, limit: 8 })),
    render: (c) => personRow(c, c.devices_count ? `· ${c.devices_count} equipo(s) comprados` : ''),
    newLabel: (term) => `Nuevo vendedor “${term}”`,
    onNew: (term) => quickSeller(term, onPick),
    onPick,
  });
}
