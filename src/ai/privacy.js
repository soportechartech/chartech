// Privacidad: oculta datos personales que puedan estar escritos dentro de textos libres
// (notas, fallas, diagnósticos) antes de enviarlos a Google. Solo toca textos, nunca números.
const HIDDEN = '[dato oculto]';
const RULES = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, HIDDEN], // emails
  [/\b(?:dni|cuit|cuil|imei|serie|s\/n)\s*[:#-]?\s*[\w.\-]{6,}/gi, HIDDEN], // dato con etiqueta
  [/\+?\d[\d\s().-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 8 ? HIDDEN : m)], // teléfonos con separadores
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
