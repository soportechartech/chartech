// Carga rápida de equipos: marca y modelo elegidos de una lista (catálogo de Latinoamérica + los propios del taller),
// reconocimiento del modelo por IMEI, y chips de un toque para fallas, accesorios, colores y memoria.
import { api, $, $$, esc, icon, debounce, toast, state } from './lib.js';

let quickP = null;
export const deviceQuick = () => (quickP ||= api.get('/catalog/device-quick').catch(() => ({ types: [['celular', 'Celular']], colors: [], storage: [], ram: [], accessories: {}, problems: {} })));
export const resetDeviceQuick = () => { quickP = null; };
const brandsCache = {};
const brandsFor = (type) => (brandsCache[type] ||= api.get('/catalog/device-brands' + (type ? `?type=${type}` : '')).catch(() => []));

// Desplegable debajo de un input, con teclado (↑ ↓ Enter Esc)
function dropdownFor(input) {
  let wrap = input.parentElement;
  if (!wrap.classList.contains('rel')) {
    wrap = document.createElement('div'); wrap.className = 'rel';
    input.replaceWith(wrap); wrap.appendChild(input);
  }
  const dd = document.createElement('div'); dd.className = 'dropdown'; dd.hidden = true; wrap.appendChild(dd);
  let items = []; let sel = -1;
  const paint = () => $$('.it', dd).forEach((el, i) => el.classList.toggle('sel', i === sel));
  const api_ = {
    show(list) {
      items = list; sel = list.length ? 0 : -1;
      dd.innerHTML = list.map((it, i) => `<div class="it" data-i="${i}">${it.html}</div>`).join('');
      dd.hidden = !list.length; paint();
      $$('.it', dd).forEach((el) => el.onmousedown = (ev) => { ev.preventDefault(); const it = items[Number(el.dataset.i)]; dd.hidden = true; it.pick(); });
    },
    hide() { dd.hidden = true; },
    get open() { return !dd.hidden; },
  };
  input.addEventListener('keydown', (e) => {
    if (dd.hidden || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % items.length; paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + items.length) % items.length; paint(); }
    else if (e.key === 'Enter' && sel >= 0) { e.preventDefault(); const it = items[sel]; dd.hidden = true; it.pick(); }
    else if (e.key === 'Escape') { e.stopPropagation(); dd.hidden = true; }
  });
  input.addEventListener('blur', () => setTimeout(() => { dd.hidden = true; }, 150));
  return api_;
}
const fire = (el) => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
const hl = (text, term) => { const t = String(term || '').trim(); const e = esc(text); if (!t) return e; const i = e.toLowerCase().indexOf(t.toLowerCase()); return i < 0 ? e : `${e.slice(0, i)}<u>${e.slice(i, i + t.length)}</u>${e.slice(i + t.length)}`; };

// Engancha el autocompletado a los inputs de marca y modelo (y opcionalmente al IMEI)
export function attachDevicePicker({ brand, model, imei, type: typeFn = () => 'celular', onPick }) {
  const type = () => { const t = typeFn() || ''; return t === 'otro' ? '' : t; };
  const bdd = dropdownFor(brand); const mdd = dropdownFor(model);
  brand.setAttribute('autocomplete', 'off'); model.setAttribute('autocomplete', 'off');
  brand.removeAttribute('list'); model.removeAttribute('list');
  const set = (b, m) => { brand.value = b; model.value = m; fire(brand); fire(model); };

  const showBrands = async () => {
    const t = brand.value.trim().toLowerCase();
    const list = (await brandsFor(type())).filter((b) => !t || b.brand.toLowerCase().includes(t)).slice(0, 12);
    bdd.show(list.map((b) => ({ html: `<b>${hl(b.brand, t)}</b><span class="small muted" style="margin-left:auto">${b.n} modelos</span>`, pick: () => { brand.value = b.brand; fire(brand); model.focus(); showModels(); } })));
  };
  brand.addEventListener('focus', showBrands);
  brand.addEventListener('input', debounce(showBrands, 120));

  const showModels = async () => {
    const t = model.value.trim(); const b = brand.value.trim();
    let list = await api.get('/catalog/devices' + `?limit=12&type=${encodeURIComponent(type())}&q=${encodeURIComponent(t)}${b ? `&brand=${encodeURIComponent(b)}` : ''}`).catch(() => []);
    // Si con esa marca no aparece, buscar en todas (por ejemplo escribió "a15" con otra marca puesta)
    if (!list.length && b && t) list = await api.get(`/catalog/devices?limit=8&type=${encodeURIComponent(type())}&q=${encodeURIComponent(t)}`).catch(() => []);
    const items = list.map((d) => ({
      html: `<div><b>${esc(d.brand)}</b> ${hl(d.model, t)}${d.aliases ? `<div class="small muted">${esc(d.aliases)}</div>` : ''}</div>`,
      pick: () => { set(d.brand, d.model); api.post('/catalog/devices/use', { type: typeFn() || 'celular', brand: d.brand, model: d.model }).catch(() => {}); onPick?.(d); },
    }));
    const exact = list.some((d) => d.brand.toLowerCase() === b.toLowerCase() && d.model.toLowerCase() === t.toLowerCase());
    if (b && t && !exact) {
      items.push({ html: `${icon('plus', 14)} <span>Agregar <b>${esc(b)} ${esc(t)}</b> a la lista</span>`, pick: async () => {
        try { const d = await api.post('/catalog/devices', { type: typeFn() || 'celular', brand: b, model: t }); set(d.brand, d.model); toast('Modelo agregado a la lista'); onPick?.(d); } catch (e) { toast(e.message, 'err'); }
      } });
    }
    mdd.show(items);
  };
  model.addEventListener('focus', showModels);
  model.addEventListener('input', debounce(showModels, 150));

  // IMEI: al escanearlo o tipearlo completo, si el modelo ya se cargó antes con un IMEI parecido, se completa solo
  if (imei) {
    const check = debounce(async () => {
      const d = imei.value.replace(/\D/g, '');
      if (d.length < 14 || model.value.trim()) return;
      const r = await api.get(`/catalog/imei/${d}`).catch(() => ({}));
      if (r.brand && r.model && !model.value.trim()) { set(r.brand, r.model); toast(`Modelo reconocido por IMEI: ${r.brand} ${r.model}`); onPick?.(r); }
    }, 300);
    imei.addEventListener('input', check); imei.addEventListener('change', check);
  }
}

// Un solo campo "Equipo" (turnos de la agenda): busca en el catálogo y completa "Marca Modelo"
export function attachDeviceSearch(input, { onPick } = {}) {
  const dd = dropdownFor(input); input.setAttribute('autocomplete', 'off');
  const run = debounce(async () => {
    const t = input.value.trim(); if (t.length < 2) return dd.hide();
    const r = await api.get(`/catalog/devices?limit=10&q=${encodeURIComponent(t)}`).catch(() => []);
    dd.show(r.map((d) => ({ html: `<span><b>${esc(d.brand)}</b> ${hl(d.model, t)}</span>`, pick: () => { input.value = `${d.brand} ${d.model}`; fire(input); api.post('/catalog/devices/use', { type: d.type, brand: d.brand, model: d.model }).catch(() => {}); onPick?.(d); } })));
  }, 150);
  input.addEventListener('input', run);
}

// Chips de un toque. mode: 'append' (agrega a un texto con comas), 'toggle' (lista separada por comas), 'set' (reemplaza)
export function quickChips(container, values, target, { mode = 'toggle', sep = ', ' } = {}) {
  const parts = () => target.value.split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean);
  const draw = () => {
    const cur = parts().map((x) => x.toLowerCase());
    container.innerHTML = values.map((v) => `<button type="button" class="chip ${mode !== 'append' && cur.includes(v.toLowerCase()) ? 'on' : ''}" data-v="${esc(v)}">${esc(v)}</button>`).join('');
    $$('[data-v]', container).forEach((b) => b.onclick = () => {
      const v = b.dataset.v;
      if (mode === 'set') target.value = target.value.trim().toLowerCase() === v.toLowerCase() ? '' : v;
      else if (mode === 'append') { const t = target.value.trim(); target.value = t ? `${t.replace(/[.,]\s*$/, '')}${sep}${v.toLowerCase()}` : v; }
      else { const p = parts(); const i = p.findIndex((x) => x.toLowerCase() === v.toLowerCase()); if (i >= 0) p.splice(i, 1); else p.push(v.toLowerCase()); target.value = p.join(sep); }
      fire(target); draw(); target.focus?.();
    });
  };
  container.classList.add('row', 'wrap', 'quick-chips');
  target.addEventListener('input', () => { if (mode !== 'append') draw(); });
  draw();
  return draw;
}

// Selector de varios modelos compatibles (repuestos y accesorios). Guarda texto "Marca Modelo, Marca Modelo" en el input original.
export function compatPicker(input, { onAdd } = {}) {
  input.type = 'hidden';
  const box = document.createElement('div'); box.className = 'compat-box';
  input.after(box);
  box.innerHTML = '<div class="compat-chips row wrap"></div><input class="compat-q" placeholder="Escribí un modelo para agregarlo (ej: A15, G24, Note 13)…" autocomplete="off">';
  const q = $('.compat-q', box); const dd = dropdownFor(q);
  const list = () => input.value.split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean);
  const save = (l) => { input.value = l.join(', '); fire(input); draw(); };
  const draw = () => {
    $('.compat-chips', box).innerHTML = list().map((x, i) => `<span class="chip on">${esc(x)} <a data-rm="${i}" title="Quitar" style="cursor:pointer;margin-left:4px">×</a></span>`).join('');
    $$('[data-rm]', box).forEach((a) => a.onclick = () => { const l = list(); l.splice(Number(a.dataset.rm), 1); save(l); });
  };
  const add = (txt, d) => { onAdd?.(txt, d); const l = list(); if (!l.some((x) => x.toLowerCase() === txt.toLowerCase())) l.push(txt); save(l); q.value = ''; dd.hide(); q.focus(); };
  q.addEventListener('input', debounce(async () => {
    const t = q.value.trim(); if (!t) return dd.hide();
    const r = await api.get(`/catalog/devices?limit=10&q=${encodeURIComponent(t)}`).catch(() => []);
    dd.show([...r.map((d) => ({ html: `<span><b>${esc(d.brand)}</b> ${hl(d.model, t)}</span>`, pick: () => add(`${d.brand} ${d.model}`, d) })),
      { html: `${icon('plus', 14)} <span>Agregar “${esc(t)}” como texto</span>`, pick: () => add(t) }]);
  }, 150));
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !dd.open && q.value.trim()) { e.preventDefault(); add(q.value.trim()); } });
  draw();
}

export const DEVICE_TYPES = [['celular', 'Celular'], ['tablet', 'Tablet'], ['notebook', 'Notebook'], ['pc', 'PC'], ['otro', 'Otro']];
export const typeLabel = (t) => (DEVICE_TYPES.find(([k]) => k === t) || DEVICE_TYPES[0])[1];

// Ítems del checklist según el tipo de equipo
export const checklistFor = (type) => state.settings[type && type !== 'celular' ? `checklist_items_${type}` : 'checklist_items'] || state.settings.checklist_items || [];
