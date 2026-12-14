import { aiTopButton, bindAiTop, resetAssistant } from './ai.js';
import { openCamera, openCode } from './scan.js';
import { state, can, api, $, $$, esc, icon, toast, fail, modal, initials, debounce, qs, statusBadge, device, ago, formData, loading, dropdownGuard, lastActivity, markActivity } from './lib.js';

const ROUTES = [
  [/^\/$/, 'finance', 'dashboard'],
  [/^\/ordenes$/, 'orders', 'list', 'orders'],
  [/^\/ordenes\/nueva$/, 'orders', 'create', 'orders'],
  [/^\/ordenes\/(\d+)$/, 'orders', 'detail', 'orders'],
  [/^\/tablero$/, 'orders', 'board', 'orders'],
  [/^\/clientes$/, 'people', 'customers', 'customers'],
  [/^\/clientes\/(\d+)$/, 'people', 'customer', 'customers'],
  [/^\/cuentas$/, 'people', 'accounts', 'accounts'],
  [/^\/agenda$/, 'people', 'agenda', 'agenda'],
  [/^\/cotizador$/, 'catalog', 'quote', 'prices.view'],
  [/^\/precios$/, 'catalog', 'prices', 'prices.view'],
  [/^\/repuestos$/, 'stock', 'parts', 'stock.view'],
  [/^\/accesorios$/, 'stock', 'accessories', 'stock.view'],
  [/^\/ventas$/, 'stock', 'sales', 'sales'],
  [/^\/compras$/, 'stock', 'purchases', 'purchases'],
  [/^\/compras\/(\d+|nueva)$/, 'stock', 'purchase', 'purchases'],
  [/^\/equipos$/, 'devices', 'list', 'devices.view'],
  [/^\/equipos\/(\d+)$/, 'devices', 'detail', 'devices.view'],
  [/^\/vendedores$/, 'devices', 'sellers', 'devices.edit'],
  [/^\/caja$/, 'finance', 'cash', 'cash'],
  [/^\/garantias$/, 'finance', 'warranties', 'warranties'],
  [/^\/reportes$/, 'finance', 'reports', 'finance'],
  [/^\/config$/, 'settings', 'settings', 'settings'],
];
const NAV = [
  ['Principal', [['#/', 'home', 'Inicio'], ['#/ordenes', 'wrench', 'Órdenes', 'orders'], ['#/tablero', 'board', 'Tablero', 'orders'], ['#/agenda', 'calendar', 'Agenda de turnos', 'agenda'], ['#/clientes', 'users', 'Clientes', 'customers']]],
  ['Precios y ventas', [['#/cotizador', 'calc', 'Cotizador rápido', 'prices.view'], ['#/precios', 'tag', 'Lista de precios', 'prices.view'], ['#/ventas', 'cart', 'Venta mostrador', 'sales'], ['#/equipos', 'phone2', 'Equipos en venta', 'devices.view'], ['#/vendedores', 'users', 'Vendedores de usados', 'devices.edit']]],
  ['Stock', [['#/repuestos', 'box', 'Repuestos', 'stock.view'], ['#/accesorios', 'phone', 'Accesorios', 'stock.view'], ['#/compras', 'truck', 'Proveedores y compras', 'purchases']]],
  ['Finanzas', [['#/caja', 'wallet', 'Caja', 'cash'], ['#/cuentas', 'book', 'Cuentas corrientes', 'accounts'], ['#/garantias', 'shield', 'Garantías', 'warranties'], ['#/reportes', 'chart', 'Reportes', 'finance']]],
  ['Sistema', [['#/config', 'settings', 'Configuración', 'settings']]],
];

let bellTimer = null;
let searchKeyHandler = null;
function cleanupShell() {
  if (bellTimer) { clearInterval(bellTimer); bellTimer = null; }
  if (searchKeyHandler) { document.removeEventListener('keydown', searchKeyHandler); searchKeyHandler = null; }
}

function setTheme(t) { document.documentElement.dataset.theme = t; localStorage.setItem('ct_theme', t); $$('[data-theme-ic]').forEach((b) => (b.innerHTML = icon(t === 'dark' ? 'sun' : 'moon'))); }
export const toggleTheme = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

async function loadMe() {
  const me = await api.get('/auth/me');
  Object.assign(state, me);
}

// ---------- Cierre de sesión por inactividad ----------
// El servidor cierra la sesión tras SESSION_IDLE_MINUTES sin uso (3 h por defecto). La pantalla también
// lo controla para no quedar abierta mostrando datos en una PC o celular que nadie está usando.
let loginNotice = '';
function endSession(msg) {
  if (!state.user) return;
  state.user = null; loginNotice = msg || '';
  cleanupShell(); resetAssistant();
  $$('.modal-bg, .pop').forEach((m) => m.remove());
  if (location.hash !== '#/login') location.hash = '#/login'; else renderLogin();
}
addEventListener('ct:session-ended', (e) => endSession(e.detail));
function checkIdle() {
  const mins = Number(state.session_idle_minutes) || 0;
  if (!state.user || !mins || Date.now() - lastActivity() < mins * 60000) return;
  api.post('/auth/logout').catch(() => {});
  endSession(`Se cerró la sesión por inactividad (${mins >= 60 && mins % 60 === 0 ? `${mins / 60} h` : `${mins} min`} sin uso). Volvé a ingresar.`);
}
setInterval(checkIdle, 30000);
addEventListener('visibilitychange', () => { if (!document.hidden) checkIdle(); });
addEventListener('pageshow', checkIdle);

// ---------- Login / primer inicio ----------
async function renderLogin() {
  const st = await api.get('/auth/status').catch(() => ({ setup: false }));
  $('#root').innerHTML = `<div class="login">
    <div class="art"><div><img src="/img/logo-blanco.png" alt="CharTech"><h2>Tu servicio técnico, ordenado de punta a punta.</h2>
      <p>Órdenes, presupuestos en un click, avisos por WhatsApp, stock, caja y garantías en un solo lugar.</p>
      <ul><li>${icon('wrench')} Seguimiento de reparaciones</li><li>${icon('wa')} Avisos al cliente con un click</li><li>${icon('box')} Stock de repuestos y accesorios</li><li>${icon('chart')} Finanzas y reportes</li></ul></div>
      <small style="opacity:.6">CharTech · Servicio técnico de celulares</small></div>
    <div class="form"><div class="box">
      <div class="row" style="justify-content:space-between;margin-bottom:28px"><img src="/img/logo-violeta.png" style="height:44px" class="logo-light"><button class="btn ghost icon" data-theme-ic></button></div>
      <h1>${st.setup ? 'Configuración inicial' : 'Ingresar'}</h1>
      <p>${st.setup ? 'Creá la cuenta de administrador para empezar a usar el sistema.' : 'Ingresá con tu usuario y contraseña.'}</p>
      <div id="lerr">${loginNotice ? `<div class="notice">${icon('alert')}<div>${esc(loginNotice)}</div></div>` : ''}</div>
      <form class="fg" id="lform">
        ${st.setup ? '<label class="f">Tu nombre<input name="name" required placeholder="Ej: Carlos"></label>' : ''}
        <label class="f">Usuario<input name="username" required autocomplete="username" placeholder="usuario"></label>
        <label class="f">Contraseña<input name="password" type="password" required autocomplete="${st.setup ? 'new-password' : 'current-password'}" placeholder="••••••••" minlength="${st.setup ? 6 : 1}"></label>
        <button class="btn primary block" style="height:44px;margin-top:6px">${st.setup ? 'Crear cuenta y entrar' : 'Ingresar'}</button>
      </form></div></div></div>`;
  $$('[data-theme-ic]').forEach((b) => { b.innerHTML = icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'); b.onclick = toggleTheme; });
  $('#lform').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button'); b.disabled = true;
    try {
      await api.post(st.setup ? '/auth/setup' : '/auth/login', formData(e.target));
      loginNotice = ''; markActivity(true);
      await loadMe(); location.hash = '#/'; renderShell(); route();
    } catch (err) { $('#lerr').innerHTML = `<div class="err-box">${esc(err.message)}</div>`; } finally { b.disabled = false; }
  };
}

// ---------- Estructura principal ----------
function renderShell() {
  cleanupShell();
  const u = state.user;
  $('#root').innerHTML = `<div class="app">
  <aside class="sidebar" id="sb">
    <div class="brand"><div class="logo"><img src="/img/logo-blanco.png" alt=""></div><div><b>${esc(state.settings.business_name || 'CharTech')}</b><small>Gestión de servicio técnico</small></div></div>
    <nav class="nav">${NAV.map(([g, items]) => { const vis = items.filter((i) => !i[3] || can(i[3])); return vis.length ? `<div class="grp">${g}</div>${vis.map(([h, ic, l]) => `<a href="${h}" data-nav="${h}">${icon(ic)}<span>${l}</span></a>`).join('')}` : ''; }).join('')}</nav>
    <div class="side-foot"><div class="userbox" id="ubox"><div class="avatar">${esc(initials(u.name))}</div><div style="min-width:0"><div class="n">${esc(u.name)}</div><div class="r">${esc(u.role_name)}</div></div><span style="margin-left:auto;color:var(--faint)">${icon('settings', 16)}</span></div></div>
  </aside>
  <div class="scrim" id="scrim"></div>
  <div class="main">
    <header class="topbar">
      <button class="btn ghost icon menu-btn" id="menu">${icon('menu')}</button>
      <div class="search rel" id="gsearch">${icon('search')}<input placeholder="Buscar orden, cliente, IMEI, repuesto…" autocomplete="off"><span class="kbd">Ctrl K</span><div class="dropdown" hidden></div></div>
      <div class="top-actions">
        ${can('orders') ? `<a class="btn primary" href="#/ordenes/nueva">${icon('plus')}<span class="hide-m">Nueva orden</span></a>` : ''}
        <button class="btn ghost icon" id="scanb" title="Escanear código de barras (también podés usar el lector USB en cualquier pantalla)">${icon('barcode')}</button>
        ${aiTopButton()}
        <button class="btn ghost icon" data-theme-ic title="Modo claro / oscuro"></button>
        <div class="rel"><button class="btn ghost icon bell" id="bell" title="Notificaciones">${icon('bell')}</button></div>
      </div>
    </header>
    <main class="content" id="view"></main>
  </div></div>`;
  $$('[data-theme-ic]').forEach((b) => { b.innerHTML = icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'); b.onclick = toggleTheme; });
  const sb = $('#sb'), scrim = $('#scrim');
  $('#menu').onclick = () => { sb.classList.add('open'); scrim.classList.add('open'); };
  scrim.onclick = () => { sb.classList.remove('open'); scrim.classList.remove('open'); };
  $('#ubox').onclick = userMenu;
  setupSearch(); setupBell(); bindAiTop();
}

function userMenu() {
  modal({ title: 'Mi cuenta', body: `<div class="row" style="margin-bottom:18px"><div class="avatar" style="width:46px;height:46px">${esc(initials(state.user.name))}</div><div><b>${esc(state.user.name)}</b><div class="muted small">@${esc(state.user.username)} · ${esc(state.user.role_name)}</div></div></div>
    <div class="section-t">Cambiar contraseña</div><form class="fg" id="pw"><label class="f">Contraseña actual<input type="password" name="current"></label><label class="f">Nueva contraseña<input type="password" name="password" minlength="6"></label></form>`,
  actions: [
    { label: `${icon('logout')} Cerrar sesión`, cls: 'danger', onClick: async () => { await api.post('/auth/logout').catch(() => {}); endSession(); } },
    { label: 'Guardar contraseña', cls: 'primary', onClick: async (el) => { const d = formData($('#pw', el)); if (!d.password) return toast('Escribí la nueva contraseña', 'err') || false; await api.post('/auth/password', d); toast('Contraseña actualizada'); } },
  ] });
}

function setupSearch() {
  const box = $('#gsearch'), input = $('input', box), dd = $('.dropdown', box);
  let sel = -1;
  const g = dropdownGuard(input, dd);
  const run = () => g.later(async (v) => {
    const t = input.value.trim();
    if (t.length < 2) { g.close(); return; }
    const r = await api.get('/search' + qs({ q: t })).catch(() => null);
    if (!r || !g.ok(v)) return;
    const sec = [];
    if (r.orders.length) sec.push(`<div class="sec">Órdenes</div>${r.orders.map((o) => `<a href="#/ordenes/${o.id}">${icon('wrench')}<div style="flex:1;min-width:0"><b>${esc(o.code)}</b> · ${esc(device(o))}<div class="small muted">${esc(o.customer_name)} · ${esc(o.imei || '')}</div></div>${statusBadge(o)}</a>`).join('')}`);
    if (r.customers.length) sec.push(`<div class="sec">Clientes</div>${r.customers.map((c) => `<a href="#/clientes/${c.id}">${icon('user')}<div><b>${esc(c.name)}</b><div class="small muted">${esc(c.phone || '')}</div></div></a>`).join('')}`);
    if (r.devices?.length) sec.push(`<div class="sec">Equipos en venta</div>${r.devices.map((d) => `<a href="#/equipos/${d.id}">${icon('phone2')}<div style="flex:1"><b>${esc(d.brand)} ${esc(d.model)}</b> ${esc(d.storage || '')}<div class="small muted">${esc(d.code)} · ${esc(d.status)}</div></div></a>`).join('')}`);
    if (r.products.length) sec.push(`<div class="sec">Stock</div>${r.products.map((p) => `<a href="#/${p.kind === 'accesorio' ? 'accesorios' : 'repuestos'}?q=${encodeURIComponent(p.name)}">${icon('box')}<div style="flex:1"><b>${esc(p.name)}</b><div class="small muted">Stock: ${p.stock}</div></div></a>`).join('')}`);
    dd.innerHTML = sec.join('') || '<div class="empty">Sin resultados</div>';
    dd.hidden = false; sel = -1;
  }, 200);
  input.addEventListener('input', run);
  input.addEventListener('focus', () => { if (dd.innerHTML && input.value.trim().length > 1) dd.hidden = false; });
  dd.addEventListener('click', (e) => { if (e.target.closest('a')) { g.close(); input.blur(); } });
  input.addEventListener('keydown', (e) => {
    const links = $$('a', dd);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, Math.min(links.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1))); links.forEach((l, i) => l.classList.toggle('sel', i === sel)); }
    if (e.key === 'Enter' && links.length) { (links[sel] || links[0]).click(); g.close(); input.blur(); }
  });
  dd.addEventListener('click', () => { dd.hidden = true; input.value = ''; });
  // Lector USB en el buscador: abre directamente lo escaneado
  input.addEventListener('scan', (e) => { dd.hidden = true; input.value = ''; input.blur(); openCode(e.detail.code); });
  $('#scanb').onclick = () => openCamera((code) => openCode(code));
  searchKeyHandler = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.focus(); } };
  document.addEventListener('keydown', searchKeyHandler);
}

async function setupBell() {
  const bell = $('#bell');
  const refresh = async () => {
    // Si nadie tocó la pantalla en el último minuto, esta consulta automática no mantiene viva la sesión
    const n = await api('/notifications', { background: Date.now() - lastActivity() > 70000 }).catch(() => null);
    if (!n) return;
    bell.querySelector('.dot')?.remove();
    if (n.unread) bell.insertAdjacentHTML('beforeend', `<span class="dot">${n.unread}</span>`);
    return n;
  };
  bell.onclick = async (e) => {
    e.stopPropagation();
    const ex = $('.pop'); if (ex) { ex.remove(); return; }
    const n = await refresh();
    const pop = document.createElement('div'); pop.className = 'pop';
    pop.innerHTML = `<div class="card-h"><h3>Notificaciones</h3></div><div class="list" style="max-height:380px;overflow:auto">${n.items.length ? n.items.map((i) => `<a class="li click" href="${esc(i.link || '#/')}" style="color:inherit">${icon(i.read ? 'bell' : 'check')}<div class="grow"><div style="font-weight:${i.read ? 400 : 600}">${esc(i.message)}</div><div class="t2">${ago(i.created_at)}</div></div></a>`).join('') : '<div class="empty">Sin notificaciones</div>'}</div>`;
    bell.parentElement.appendChild(pop);
    const off = (ev) => { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('click', off); } };
    setTimeout(() => document.addEventListener('click', off));
    if (n.unread) { await api.post('/notifications/read'); bell.querySelector('.dot')?.remove(); }
  };
  refresh();
  bellTimer = setInterval(refresh, 60000);
}

// ---------- Router ----------
let renderSeq = 0;
export async function route() {
  if (!state.user) return renderLogin();
  const hash = location.hash.slice(1) || '/';
  const [path, query = ''] = hash.split('?');
  if (path === '/login') { location.hash = '#/'; return; }
  const view = $('#view');
  if (!view) { renderShell(); return route(); }
  $$('[data-nav]').forEach((a) => { const h = a.dataset.nav.slice(1); a.classList.toggle('active', h === '/' ? path === '/' : path === h || path.startsWith(h + '/')); });
  $('#sb')?.classList.remove('open'); $('#scrim')?.classList.remove('open');
  const match = ROUTES.find(([re]) => re.test(path));
  const seq = ++renderSeq;
  if (!match) { view.innerHTML = '<div class="empty">Página no encontrada</div>'; return; }
  const [re, mod, fn, p] = match;
  if (p && !can(p)) { view.innerHTML = `<div class="card"><div class="empty">${icon('lock')}<div>No tenés permiso para ver esta sección.</div></div></div>`; return; }
  view.innerHTML = loading();
  try {
    const m = await import(`./views/${mod}.js`);
    if (seq !== renderSeq) return;
    const params = path.match(re).slice(1);
    await m[fn](view, params, Object.fromEntries(new URLSearchParams(query)));
    window.scrollTo(0, 0);
  } catch (e) { console.error(e); if (seq === renderSeq) view.innerHTML = `<div class="card"><div class="empty">${icon('alert')}<div>${esc(e.message)}</div></div></div>`; }
}
export const reload = () => route();

window.addEventListener('hashchange', route);
(async () => {
  try { await loadMe(); renderShell(); } catch (e) { state.user = null; if (/inactividad/i.test(e.message)) loginNotice = e.message; }
  route();
})();
