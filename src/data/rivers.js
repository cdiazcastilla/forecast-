// Ríos e inundaciones: caudal del río más cercano según GloFAS (Copernicus, ~5 km, vía Open-Meteo Flood API).
// 1) Historia diaria desde 1984 → caudal normal y crecientes de 2, 5 y 20 años (Gumbel sobre máximos anuales).
// 2) Pronóstico de 30 días (mediana y máximo de 50 escenarios) → nivel de riesgo de desbordamiento por día.
// 3) Se combina con el relieve del punto (¿tierra baja junto al cauce?) y la lluvia de los próximos días.
// Limitación honesta: GloFAS representa ríos medianos y grandes; quebradas y crecientes súbitas por un
// aguacero local no salen aquí (para eso se usa la lluvia pronosticada).

const FLOOD = 'https://flood-api.open-meteo.com/v1/flood';
const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(Array.isArray(v) ? v.join(',') : v)}`).join('&');
async function get(url) {
  const r = await fetch(url);
  const b = await r.json().catch(() => null);
  if (!r.ok || !b || b.error) throw new Error(b?.reason || `HTTP ${r.status}`);
  return b;
}

const LS = 'deepr.river.v1.';
function cached(key, ttlMs) {
  try { const v = JSON.parse(localStorage.getItem(LS + key)); if (v && Date.now() - v.t < ttlMs) return v.d; } catch { /* nada */ }
  return null;
}
function store(key, d) { try { localStorage.setItem(LS + key, JSON.stringify({ t: Date.now(), d })); } catch { /* lleno */ } }

/** Estadística del río en el punto (se guarda 30 días en el navegador: la historia casi no cambia). */
async function riverStats(lat, lng) {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const hit = cached(key, 30 * 86400e3);
  if (hit) return hit;
  const end = new Date(Date.now() - 2 * 86400e3).toISOString().slice(0, 10);
  const r = await get(`${FLOOD}?${qs({ latitude: lat.toFixed(3), longitude: lng.toFixed(3), daily: 'river_discharge', start_date: '1984-01-01', end_date: end })}`);
  const t = r.daily?.time || [], q = r.daily?.river_discharge || [];
  const byYear = new Map(), all = [];
  t.forEach((d, i) => {
    const v = q[i]; if (v == null) return;
    all.push(v);
    const y = d.slice(0, 4);
    byYear.set(y, Math.max(byYear.get(y) ?? 0, v));
  });
  if (all.length < 3650) throw new Error('sin historia del río');
  const curYear = end.slice(0, 4);
  const maxima = [...byYear.entries()].filter(([y]) => y !== curYear).map(([, v]) => v);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const mu = mean(maxima), sd = Math.sqrt(mean(maxima.map((v) => (v - mu) ** 2)));
  const beta = (sd * Math.sqrt(6)) / Math.PI, u = mu - 0.5772 * beta;
  const rp = (T) => u - beta * Math.log(-Math.log(1 - 1 / T));
  const sorted = [...all].sort((a, b) => a - b);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const out = {
    years: maxima.length, median: pct(0.5), p90: pct(0.9), p99: pct(0.99), record: sorted[sorted.length - 1],
    q2: rp(2), q5: rp(5), q20: rp(20),
    // fechas del máximo histórico
    recordDate: t[q.indexOf(sorted[sorted.length - 1])] || null,
  };
  store(key, out);
  return out;
}

async function riverForecast(lat, lng) {
  const base = {
    latitude: lat.toFixed(3), longitude: lng.toFixed(3),
    daily: ['river_discharge', 'river_discharge_median', 'river_discharge_max', 'river_discharge_min', 'river_discharge_p25', 'river_discharge_p75'],
    forecast_days: 30,
  };
  // con 7 días pasados para ver la tendencia; si el servidor no lo acepta, sólo el pronóstico
  const r = await get(`${FLOOD}?${qs({ ...base, past_days: 7 })}`).catch(() => get(`${FLOOD}?${qs(base)}`));
  const D = r.daily || {};
  return (D.time || []).map((d, i) => ({
    date: d,
    q: D.river_discharge?.[i] ?? null,
    med: D.river_discharge_median?.[i] ?? D.river_discharge?.[i] ?? null,
    max: D.river_discharge_max?.[i] ?? null,
    p75: D.river_discharge_p75?.[i] ?? null,
    p25: D.river_discharge_p25?.[i] ?? null,
    min: D.river_discharge_min?.[i] ?? null,
  }));
}

export const RIVER_LEVELS = [
  { k: 0, name: 'Normal', cls: 'ok' },
  { k: 1, name: 'Crecido', cls: 'watch' },
  { k: 2, name: 'Desbordamiento posible', cls: 'warn' },
  { k: 3, name: 'Desbordamiento probable', cls: 'high' },
  { k: 4, name: 'Creciente extrema', cls: 'ext' },
];
function level(v, s) {
  if (v == null) return 0;
  if (v >= s.q20) return 4;
  if (v >= s.q5) return 3;
  if (v >= s.q2) return 2;
  if (v >= s.p90) return 1;
  return 0;
}

/**
 * Análisis completo del río. terrain (opcional) = resultado de analyzeTerrain; rain72 = lluvia pronosticada 72 h (mm).
 * Devuelve { stats, days[], peak, riverLevel, farmRisk 0–4, small, text }.
 */
export async function analyzeRiver(lat, lng, { terrain = null, rain72 = null, today = null } = {}) {
  const [stats, fc] = await Promise.all([riverStats(lat, lng), riverForecast(lat, lng)]);
  const t0 = today || new Date().toISOString().slice(0, 10);
  const days = fc.map((d) => ({ ...d, lvMed: level(d.med, stats), lvMax: level(d.max, stats), future: d.date >= t0 }));
  const fut = days.filter((d) => d.future);
  const peak = fut.reduce((a, d) => ((d.med ?? 0) > (a?.med ?? -1) ? d : a), null);
  const worstMed = Math.max(0, ...fut.slice(0, 15).map((d) => d.lvMed));
  const worstMax = Math.max(0, ...fut.slice(0, 15).map((d) => d.lvMax));
  const first = fut.find((d) => d.lvMed >= 2) || fut.find((d) => d.lvMax >= 2) || null;
  const now = days.filter((d) => !d.future).pop() || fut[0];
  const small = stats.median < 2; // quebrada o río pequeño: GloFAS es poco fiable

  // nivel del río: mediana (probable); si sólo los escenarios extremos lo dan, se baja un escalón
  const riverLevel = Math.max(worstMed, worstMax - 1);
  // riesgo para el predio: depende de qué tan expuesto está el terreno
  const exp = terrain?.floodExposure ?? 1;
  let farmRisk = exp >= 3 ? riverLevel : exp === 2 ? riverLevel - 1 : exp === 1 ? riverLevel - 2 : riverLevel - 3;
  // lluvia fuerte en 72 h: crecientes súbitas y encharcamiento en tierras bajas
  let rainNote = null;
  if (rain72 != null) {
    if (rain72 >= 120 && exp >= 1) { farmRisk = Math.max(farmRisk, exp >= 2 ? 3 : 2); rainNote = `${Math.round(rain72)} mm de lluvia en 72 h: riesgo de crecientes súbitas en quebradas`; }
    else if (rain72 >= 60 && exp >= 2) { farmRisk = Math.max(farmRisk, 2); rainNote = `${Math.round(rain72)} mm en 72 h: posible encharcamiento en tierras bajas`; }
  }
  farmRisk = Math.max(0, Math.min(4, farmRisk));
  return { stats, days, peak, now, riverLevel, farmRisk, first, small, rainNote };
}

export const FARM_RISK = [
  { name: 'Muy bajo', cls: 'ok' }, { name: 'Bajo', cls: 'watch' }, { name: 'Medio', cls: 'warn' },
  { name: 'Alto', cls: 'high' }, { name: 'Muy alto', cls: 'ext' },
];
