// Tendencia de lluvia a 3 meses: pronóstico estacional comparado con la climatología del lugar.
import { MESES } from './crops.js';

const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * seasonal = { time[], members[][] } (lluvia diaria por miembro)
 * monthlyNormal = lluvia media de cada mes (12 valores, mm)
 * Devuelve los próximos 3 meses completos con { label, normal, mean, ratio, cat, agree, members }.
 */
export function computeOutlook(seasonal, monthlyNormal, now = new Date()) {
  const local = new Date(now.getTime() - 5 * 3600e3);
  let y = local.getUTCFullYear(), m = local.getUTCMonth();
  const out = [];
  for (let k = 0; k < 4 && out.length < 3; k++) {
    m += 1; if (m > 11) { m = 0; y += 1; }
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    const idx = seasonal.time.map((t, i) => (t.startsWith(key) ? i : -1)).filter((i) => i >= 0);
    const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    if (idx.length < daysInMonth * 0.8) continue; // el modelo no cubre suficiente el mes
    const sums = seasonal.members.map((v) => {
      const vals = idx.map((i) => v[i]).filter((x) => x !== null && x !== undefined);
      return vals.length ? (vals.reduce((a, b) => a + b, 0) * daysInMonth) / vals.length : null;
    }).filter((x) => x !== null);
    if (!sums.length) continue;
    const normal = monthlyNormal[m];
    const mean = sums.reduce((a, b) => a + b, 0) / sums.length;
    const ratio = normal > 5 ? mean / normal : 1;
    const cat = ratio >= 1.2 ? 'wet' : ratio <= 0.8 ? 'dry' : 'normal';
    const above = sums.filter((s) => s > normal).length;
    const agree = cat === 'wet' ? above : cat === 'dry' ? sums.length - above : sums.filter((s) => Math.abs(s / Math.max(normal, 1) - 1) < 0.2).length;
    out.push({ key, label: MESES[m], longLabel: MESES_LARGOS[m], normal, mean, ratio, cat, agree, members: sums.length });
  }
  return out;
}

export function ensoText(enso) {
  if (!enso || !enso.phase) return null;
  const a = enso.anom;
  const s = enso.strength ? ` ${enso.strength}` : '';
  if (enso.phase === 'nina') return { title: `La Niña${s}`, icon: '🌧️', cls: 'wet', anom: a, text: 'Suele traer más lluvia de lo normal a las regiones Andina, Caribe y Pacífica. Ojo con crecientes y deslizamientos.' };
  if (enso.phase === 'nino') return { title: `El Niño${s}`, icon: '☀️', cls: 'dry', anom: a, text: 'Suele reducir la lluvia y subir la temperatura, sobre todo en las regiones Andina y Caribe. Planea riego y cuida el agua.' };
  return { title: 'Neutral (ni El Niño ni La Niña)', icon: '⚖️', cls: 'normal', anom: a, text: 'El Pacífico no está empujando el clima de Colombia: las lluvias tienden a parecerse a lo normal de cada época.' };
}
