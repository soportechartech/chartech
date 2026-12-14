// Diagrama de daños del celular (frente y dorso). Las marcas guardan x/y en % del dibujo.
export const MARK_TYPES = {
  rayon: { label: 'Rayón', color: '#F59E0B' },
  golpe: { label: 'Golpe / abolladura', color: '#F97316' },
  roto: { label: 'Rotura / fisura', color: '#EF4444' },
  otro: { label: 'Otro', color: '#6B7280' },
};
export function phoneSvg(side, marks = [], { width = 120, offset = 0 } = {}) {
  const body = side === 'front'
    ? `<rect x="4" y="2" width="92" height="196" rx="14" fill="#fff" stroke="#3F3F46" stroke-width="2"/>
       <rect x="10" y="10" width="80" height="180" rx="8" fill="#F4F4F5" stroke="#A1A1AA"/>
       <circle cx="50" cy="17" r="3" fill="#3F3F46"/>`
    : `<rect x="4" y="2" width="92" height="196" rx="14" fill="#fff" stroke="#3F3F46" stroke-width="2"/>
       <rect x="12" y="12" width="34" height="42" rx="9" fill="#F4F4F5" stroke="#A1A1AA"/>
       <circle cx="23" cy="24" r="6" fill="none" stroke="#3F3F46"/><circle cx="35" cy="24" r="6" fill="none" stroke="#3F3F46"/><circle cx="23" cy="41" r="6" fill="none" stroke="#3F3F46"/>`;
  const ms = marks.map((m, i) => ({ ...m, n: i + 1 })).filter((m) => m.side === side).map((m) => {
    const t = MARK_TYPES[m.type] || MARK_TYPES.otro;
    const x = Math.min(100, Math.max(0, Number(m.x) || 0));
    const y = Math.min(100, Math.max(0, Number(m.y) || 0));
    return `<g><circle cx="${x}" cy="${y * 2}" r="6" fill="${t.color}" stroke="#fff" stroke-width="1.5"/><text x="${x}" y="${y * 2 + 2.6}" font-size="7" text-anchor="middle" fill="#fff" font-family="Arial" font-weight="700">${m.n + offset}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 100 200" width="${width}" xmlns="http://www.w3.org/2000/svg">${body}${ms}</svg>`;
}
