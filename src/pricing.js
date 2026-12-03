// Cálculo de precios de reparaciones:
//   base        = repuesto + envío
//   mano de obra = base × porcentaje (100 % por defecto: "la mano de obra es lo mismo que el repuesto con envío")
//   precio      = base + mano de obra, redondeado SIEMPRE hacia arriba al múltiplo configurado
// Ejemplo: repuesto 15.000 + envío 4.000 = 19.000; mano de obra 100 % = 19.000; total 38.000 → redondeo a 5.000 = 40.000
const r2 = (n) => Math.round(n * 100) / 100;
export function calcPrice({ part = 0, shipping = 0, pct = 100, step = 0 } = {}) {
  const base = r2(Math.max(0, Number(part) || 0) + Math.max(0, Number(shipping) || 0));
  const labor = r2(base * (Number.isFinite(Number(pct)) ? Number(pct) : 100) / 100);
  const subtotal = r2(base + labor);
  const s = Math.max(0, Number(step) || 0);
  const price = s > 0 ? Math.ceil(subtotal / s - 1e-9) * s : Math.ceil(subtotal - 1e-9);
  return { base, labor, subtotal, price };
}
