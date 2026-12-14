// Privacidad: oculta datos personales que puedan estar escritos dentro de textos libres
// (notas, fallas, diagnósticos) antes de enviarlos a la IA. Solo toca textos, nunca montos.
const HIDDEN = '[dato oculto]';
const RULES = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, HIDDEN], // emails
  [/\b(?:dni|cuit|cuil|imei|serie|s\/n)\s*[:#-]?\s*[\w.\-]{6,}/gi, HIDDEN], // dato con etiqueta
  [/\+?\d[\d\s().-]{8,}\d/g, (m) => {
    if (/^\d{4}-\d{2}-\d{2}(?:\s+\d{1,2})?$/.test(m) || /^\d{2}\/\d{2}\/\d{4}$/.test(m)) return m;
    return m.replace(/\D/g, '').length >= 8 ? HIDDEN : m;
  }], // teléfonos con separadores (sin tocar fechas ISO/locales)
  [/\b\d{10,}\b/g, HIDDEN], // secuencias largas (teléfonos pegados, IMEI)
];

export function scrub(text) {
  if (typeof text !== 'string' || !text) return text;
  let out = text;
  for (const [re, rep] of RULES) out = out.replace(re, rep);
  return out;
}

// Recorre cualquier estructura y limpia solo los textos
export function deepScrub(v) {
  if (typeof v === 'string') return scrub(v);
  if (Array.isArray(v)) return v.map(deepScrub);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepScrub(x)]));
  return v;
}
