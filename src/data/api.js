// Acceso a datos en tiempo real: Open-Meteo (modelos NWP globales, ensambles, reanálisis ERA5),
// y NASA GIBS (satélite GOES-East). La lluvia observada por satélite (GPM IMERG) está en imerg.js.

// Cada consulta usa la zona horaria del propio lugar (Open-Meteo la detecta con timezone=auto).
import { omFetch, lsGet, lsSet } from './om.js';

const TZ = 'auto';
const OM = 'https://api.open-meteo.com/v1/forecast';
const OM_HIST = 'https://historical-forecast-api.open-meteo.com/v1/forecast';
const OM_ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const OM_ENS = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const OM_GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const OM_SEASONAL = 'https://seasonal-api.open-meteo.com/v1/seasonal';

// Modelos deterministas globales que alimentan el modelo de IA (stacking).
// Se piden en cascada: si el servidor rechaza alguno, se cae a la siguiente lista.
export const MODEL_SETS = [
  ['ecmwf_ifs025', 'ecmwf_aifs025_single', 'gfs_seamless', 'icon_seamless', 'gem_seamless', 'jma_seamless', 'meteofrance_seamless', 'ukmo_seamless'],
  ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'gem_seamless', 'jma_seamless', 'meteofrance_seamless', 'ukmo_seamless'],
  ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'gem_seamless', 'jma_seamless'],
  ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless'],
];

// Nombres reales: sólo para uso interno (registro de precisión con ?debug=1).
export const MODEL_NAMES = {
  ecmwf_ifs025: 'ECMWF IFS',
  ecmwf_aifs025_single: 'ECMWF AIFS (IA)',
  gfs_seamless: 'NOAA GFS',
  icon_seamless: 'DWD ICON',
  gem_seamless: 'CMC GEM',
  jma_seamless: 'JMA GSM',
  meteofrance_seamless: 'Météo-France',
  ukmo_seamless: 'UK Met Office',
};
// Lo que ve el usuario: etiquetas neutras.
export const MODEL_LABELS = Object.fromEntries(Object.keys(MODEL_NAMES).map((k, i) => [k, `Modelo ${'ABCDEFGH'[i]}`]));

export const PREDICTOR_VARS = ['precipitation', 'relative_humidity_2m', 'cloud_cover', 'cape'];

const cache = new Map();

async function getJSON(url, { ttl = 10 * 60 * 1000, signal } = {}) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const body = await omFetch(url, { signal }); // reintenta solo si el servicio pide esperar
  cache.set(url, { t: Date.now(), v: body });
  return body;
}

const qs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null)
  .map(([k, v]) => `${k}=${encodeURIComponent(Array.isArray(v) ? v.join(',') : v)}`).join('&');

// Desfase UTC (segundos) del lugar seleccionado. Se fija con setTzOffset() al conocer el lugar;
// mientras tanto se estima por la longitud.
let TZ_OFFSET = -5 * 3600;
export const setTzOffset = (sec) => { if (Number.isFinite(sec)) TZ_OFFSET = sec; };
export const getTzOffset = () => TZ_OFFSET;
export const guessTzOffset = (lng) => Math.round(lng / 15) * 3600;
/** Fecha «desplazada»: sus campos UTC (getUTCHours, toISOString…) dan la hora local del lugar. */
export const localNow = (d = new Date()) => new Date(d.getTime() + TZ_OFFSET * 1000);
/** Clave local AAAA-MM-DDTHH:MM de un instante (mismo formato que Open-Meteo). */
export const localKey = (d) => localNow(d).toISOString().slice(0, 16);
export const isoDate = (d) => localNow(d).toISOString().slice(0, 10);

/** Condiciones actuales + pronóstico horario y diario (best match) para la UI. */
export function fetchOverview(lat, lng) {
  return getJSON(`${OM}?${qs({
    latitude: lat.toFixed(4), longitude: lng.toFixed(4), timezone: TZ,
    current: ['temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'precipitation', 'rain', 'weather_code',
      'cloud_cover', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'pressure_msl', 'is_day', 'dew_point_2m'],
    hourly: ['temperature_2m', 'relative_humidity_2m', 'precipitation_probability', 'precipitation', 'weather_code',
      'cloud_cover', 'wind_speed_10m', 'cape', 'visibility'],
    daily: ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_sum', 'precipitation_hours',
      'precipitation_probability_max', 'sunrise', 'sunset', 'uv_index_max', 'wind_speed_10m_max'],
    forecast_days: 16, past_days: 1,
  })}`, { ttl: 5 * 60 * 1000 });
}

async function withModelFallback(build) {
  let lastErr;
  for (const models of MODEL_SETS) {
    try {
      const data = await getJSON(build(models));
      return { data, models };
    } catch (e) {
      lastErr = e;
      if (e.status && e.status !== 400) throw e; // sólo 400 = modelo/variable no soportado
    }
  }
  throw lastErr;
}

/** Pronóstico multi-modelo (features del modelo de IA para el futuro). */
export function fetchMultiModelForecast(lat, lng) {
  return withModelFallback((models) => `${OM}?${qs({
    latitude: lat.toFixed(4), longitude: lng.toFixed(4), timezone: TZ,
    hourly: PREDICTOR_VARS, models, forecast_days: 7, past_days: 2,
  })}`);
}

/** Pronósticos históricos de los mismos modelos (features de entrenamiento). */
export function fetchHistoricalForecasts(lat, lng, start, end) {
  return withModelFallback((models) => `${OM_HIST}?${qs({
    latitude: lat.toFixed(4), longitude: lng.toFixed(4), timezone: TZ,
    hourly: PREDICTOR_VARS, models, start_date: start, end_date: end,
  })}`);
}

/** Verdad terreno para entrenar: reanálisis ERA5 / ERA5-Land. */
export function fetchReanalysis(lat, lng, start, end) {
  return getJSON(`${OM_ARCHIVE}?${qs({
    latitude: lat.toFixed(4), longitude: lng.toFixed(4), timezone: TZ,
    hourly: ['precipitation'], start_date: start, end_date: end,
  })}`, { ttl: 6 * 3600e3 });
}

/**
 * Climatología del punto (ERA5-Land, 2015–2024): temperatura media, lluvia anual y mensual.
 * Open-Meteo ajusta la temperatura a la altitud real del punto.
 */
export async function fetchClimate(lat, lng) {
  // 10 años de clima no cambian: se guarda 60 días en el navegador (es la consulta más pesada)
  const lsKey = `deepr.clim.v2.${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = lsGet(lsKey, 60 * 86400e3);
  if (hit) return hit;
  const out = await climateFromApi(lat, lng);
  lsSet(lsKey, out);
  return out;
}
async function climateFromApi(lat, lng) {
  const r = await getJSON(`${OM_ARCHIVE}?${qs({
    latitude: lat.toFixed(4), longitude: lng.toFixed(4), timezone: TZ,
    daily: ['temperature_2m_mean', 'temperature_2m_min', 'temperature_2m_max', 'precipitation_sum'], start_date: '2015-01-01', end_date: '2024-12-31',
  })}`, { ttl: 24 * 3600e3 });
  const D = r.daily;
  const mSum = new Array(12).fill(0), mYears = Array.from({ length: 12 }, () => new Set());
  const mTx = new Array(12).fill(0), mTxN = new Array(12).fill(0), mTn = new Array(12).fill(0), mTnN = new Array(12).fill(0);
  const yRain = new Map(), yMin = new Map();
  let tSum = 0, tN = 0;
  D.time.forEach((t, i) => {
    const m = +t.slice(5, 7) - 1, y = t.slice(0, 4);
    const p = D.precipitation_sum[i];
    if (p !== null) { mSum[m] += p; mYears[m].add(y); yRain.set(y, (yRain.get(y) || 0) + p); }
    if (D.temperature_2m_mean[i] !== null) { tSum += D.temperature_2m_mean[i]; tN++; }
    const tx = D.temperature_2m_max?.[i], tn = D.temperature_2m_min?.[i];
    if (tx != null) { mTx[m] += tx; mTxN[m]++; }
    if (tn != null) { mTn[m] += tn; mTnN[m]++; }
    if (tn != null) yMin.set(y, Math.min(yMin.get(y) ?? 99, tn));
  });
  const monthly = mSum.map((s, m) => s / Math.max(1, mYears[m].size));
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const years = [...yRain.values()];
  const yrMean = years.length ? avg(years) : 0;
  const mins = [...yMin.values()].filter((v) => v < 99);
  return {
    elevation: r.elevation, temp: tSum / Math.max(1, tN), monthly,
    rain: monthly.reduce((a, b) => a + b, 0), dryMonths: monthly.filter((v) => v < 60).length,
    // mínima de un invierno típico (media de las mínimas anuales) y máxima media del mes más caliente
    tminAbs: mins.length ? avg(mins) : null,
    tmaxHot: mTxN.some((n) => n) ? Math.max(...mTx.map((s, m) => (mTxN[m] ? s / mTxN[m] : -99))) : null,
    // variabilidad de la lluvia entre años (coeficiente de variación)
    rainCV: years.length >= 5 && yrMean > 0 ? Math.sqrt(avg(years.map((v) => (v - yrMean) ** 2))) / yrMean : null,
    yearlyRain: [...yRain.entries()].map(([y, v]) => ({ y, v })),
    // máximas y mínimas medias de cada mes (para estimar la evaporación mensual)
    monthlyTmax: mTx.map((s, m) => (mTxN[m] ? s / mTxN[m] : null)),
    monthlyTmin: mTn.map((s, m) => (mTnN[m] ? s / mTnN[m] : null)),
  };
}

/**
 * Pronóstico estacional (NOAA CFSv2 vía Open-Meteo): lluvia diaria de cada miembro del ensamble
 * para los próximos meses. Devuelve { time[], members: number[][] }.
 */
export async function fetchSeasonal(lat, lng) {
  const base = { latitude: lat.toFixed(4), longitude: lng.toFixed(4), timezone: TZ, daily: ['precipitation_sum'] };
  let r, lastErr;
  for (const extra of [{ forecast_days: 183 }, {}]) {
    try { r = await getJSON(`${OM_SEASONAL}?${qs({ ...base, ...extra })}`, { ttl: 6 * 3600e3 }); break; } catch (e) { lastErr = e; }
  }
  if (!r) throw lastErr;
  const D = r.daily || {};
  const members = Object.entries(D).filter(([k, v]) => k.startsWith('precipitation_sum') && Array.isArray(v) && v.some((x) => x !== null)).map(([, v]) => v);
  if (!members.length) throw new Error('sin datos estacionales');
  return { time: D.time, members };
}

/** Ensambles probabilísticos (ECMWF ENS 51, GEFS 31, ICON-EPS 40 miembros). */
export async function fetchEnsemble(lat, lng) {
  const sets = [['ecmwf_ifs025', 'gfs025', 'icon_seamless'], ['ecmwf_ifs025', 'gfs025'], ['gfs025']];
  let lastErr;
  for (const models of sets) {
    try {
      return await getJSON(`${OM_ENS}?${qs({
        latitude: lat.toFixed(4), longitude: lng.toFixed(4), timezone: TZ,
        hourly: ['precipitation'], models, forecast_days: 7,
      })}`);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

/** Campo regional: múltiples coordenadas en una sola petición (troceado). Horas en UTC. */
export async function fetchGrid(points, { hours = 72 } = {}) {
  const chunks = [];
  for (let i = 0; i < points.length; i += 90) chunks.push(points.slice(i, i + 90));
  const results = await Promise.all(chunks.map((c) => getJSON(`${OM}?${qs({
    latitude: c.map((p) => p.lat.toFixed(2)), longitude: c.map((p) => p.lng.toFixed(2)), timezone: 'GMT',
    hourly: ['precipitation', 'precipitation_probability'], forecast_hours: hours, past_hours: 0,
  })}`, { ttl: 15 * 60 * 1000 }).then((r) => (Array.isArray(r) ? r : [r]))));
  return results.flat();
}

export async function geocode(name) {
  if (!name || name.length < 2) return [];
  const r = await getJSON(`${OM_GEO}?${qs({ name, count: 10, language: 'es', format: 'json' })}`);
  return (r.results || []).map((x) => ({
    name: x.name, dep: [x.admin1, x.country].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', '),
    country: x.country || '', lat: x.latitude, lng: x.longitude, elev: x.elevation,
  }));
}

/** Nombre de un punto tocado en el mapa (BigDataCloud, sin clave). Devuelve null si no hay datos. */
export async function reverseGeocode(lat, lng) {
  try {
    const r = await getJSON(`https://api.bigdatacloud.net/data/reverse-geocode-client?${qs({ latitude: lat.toFixed(4), longitude: lng.toFixed(4), localityLanguage: 'es' })}`, { ttl: 24 * 3600e3 });
    const name = r.city || r.locality || '';
    const parts = [r.principalSubdivision, r.countryName].filter((v) => v && v !== name);
    if (!name && !parts.length) return null;
    return { name: name || parts.shift(), dep: parts.join(', '), country: r.countryName || '' };
  } catch { return null; }
}

/** Imagen infrarroja GOES-East (topes nubosos) desde NASA GIBS, proyección equirectangular global. */
export function goesCloudUrl() {
  return 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?' + qs({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: 'GOES-East_ABI_Band13_Clean_Infrared',
    STYLES: '', FORMAT: 'image/png', TRANSPARENT: 'true', CRS: 'EPSG:4326', BBOX: '-90,-180,90,180',
    WIDTH: 2048, HEIGHT: 1024,
  });
}
