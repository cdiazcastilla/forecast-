// Tendencia de lluvia a 3 meses: pronóstico estacional comparado con la climatología del lugar.
import { MESES } from './crops.js';
import { localNow } from './api.js';

const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * seasonal = { time[], members[][] } (lluvia diaria por miembro)
 * monthlyNormal = lluvia media de cada mes (12 valores, mm)
 * Devuelve los próximos 3 meses completos con { label, normal, mean, ratio, cat, agree, members }.
 */
export function computeOutlook(seasonal, monthlyNormal, local = localNow()) {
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

// Efecto típico de El Niño / La Niña en la lluvia según la región (simplificado, de NOAA CPC).
const ENSO_REGIONS = [
  { box: [-5, 13.5, -82, -66], nina: 'más lluvia en las regiones Andina, Caribe y Pacífica. Ojo con crecientes y deslizamientos', nino: 'menos lluvia y más calor, sobre todo en las regiones Andina y Caribe. Planea riego y cuida el agua' },
  { box: [-12, 13.5, -92, -45], nina: 'más lluvia en el norte de Sudamérica y Centroamérica', nino: 'lluvias más escasas en el norte de Sudamérica y Centroamérica; más lluvia en la costa de Ecuador y Perú' },
  { box: [-56, -12, -80, -34], nina: 'tiempo más seco en el sur de Brasil, Uruguay y el centro-este de Argentina', nino: 'más lluvia en el sur de Brasil, Uruguay y el centro-este de Argentina' },
  { box: [14, 50, -125, -65], nina: 'inviernos más secos en el sur de EE. UU. y el norte de México', nino: 'inviernos más lluviosos en el sur de EE. UU. y el norte de México' },
  { box: [-45, 8, 90, 160], nina: 'más lluvia en Indonesia y Australia', nino: 'sequías más probables en Indonesia y Australia' },
  { box: [-35, -5, 10, 42], nina: 'más lluvia en el sur de África', nino: 'tiempo más seco en el sur de África' },
  { box: [5, 35, 60, 100], nina: 'monzón más fuerte en la India', nino: 'monzón más débil en la India' },
];
function regionOf(lat, lng) {
  return ENSO_REGIONS.find(({ box: [a, b, c, d] }) => lat >= a && lat <= b && lng >= c && lng <= d) || null;
}

export function ensoText(enso, loc = null) {
  if (!enso || !enso.phase) return null;
  const a = enso.anom;
  const s = enso.strength ? ` ${enso.strength}` : '';
  const r = loc ? regionOf(loc.lat, loc.lng) : null;
  if (enso.phase === 'nina') return { title: `La Niña${s}`, icon: '🌧️', cls: 'wet', anom: a, text: r ? `Suele traer ${r.nina}.` : 'Cambia los patrones de lluvia en todo el planeta; en tu zona su efecto suele ser débil o variable.' };
  if (enso.phase === 'nino') return { title: `El Niño${s}`, icon: '☀️', cls: 'dry', anom: a, text: r ? `Suele traer ${r.nino}.` : 'Cambia los patrones de lluvia en todo el planeta; en tu zona su efecto suele ser débil o variable.' };
  return { title: 'Neutral (ni El Niño ni La Niña)', icon: '⚖️', cls: 'normal', anom: a, text: 'El Pacífico no está empujando el clima: las lluvias tienden a parecerse a lo normal de cada época.' };
}
