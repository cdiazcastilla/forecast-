// Suelo y subsuelo de un punto.
// · Propiedades del suelo hasta 1 m: ISRIC SoilGrids 2.0 (mapa global de 250 m, estimado con aprendizaje
//   automático a partir de ~240.000 perfiles de suelo). pH, arcilla/arena/limo, carbono orgánico, nitrógeno,
//   capacidad de intercambio (fertilidad) y densidad. Tipo de suelo según la clasificación WRB.
// · Humedad del suelo hoy (0–81 cm) y balance de agua de los próximos 16 días: Open-Meteo.
// · Agua en el subsuelo (28–255 cm) frente a lo normal de esta época: reanálisis ERA5-Land.
//   (Los satélites GRACE de la NASA miden el agua subterránea, pero a ~300 km de resolución: sirven para
//   regiones enteras, no para una finca. Por eso aquí se usa la capa profunda de ERA5-Land, a ~9 km.)

const SG = 'https://rest.isric.org/soilgrids/v2.0';
const OM = 'https://api.open-meteo.com/v1/forecast';
const OM_ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
import { omFetch, lsGet, lsSet } from './om.js';

const qs = (o) => Object.entries(o).map(([k, v]) => (Array.isArray(v) && k.endsWith('[]')
  ? v.map((x) => `${k.slice(0, -2)}=${encodeURIComponent(x)}`).join('&')
  : `${k}=${encodeURIComponent(Array.isArray(v) ? v.join(',') : v)}`)).join('&');
async function get(url) { return omFetch(url); }

const LS = 'deepr.soil.v1.';
const cached = (k) => { try { return JSON.parse(localStorage.getItem(LS + k)); } catch { return null; } };
const store = (k, d) => { try { localStorage.setItem(LS + k, JSON.stringify(d)); } catch { /* lleno */ } };

const DEPTHS = ['0-5cm', '5-15cm', '15-30cm', '30-60cm', '60-100cm'];
const THICK = [5, 10, 15, 30, 40];
const PROPS = ['clay', 'sand', 'silt', 'phh2o', 'soc', 'nitrogen', 'cec', 'bdod'];

// Nombres en español de los grupos de suelo WRB más comunes
const WRB_ES = {
  Acrisols: ['Acrisol', 'ácido y lavado por la lluvia, de baja fertilidad'], Alisols: ['Alisol', 'ácido, con aluminio alto'],
  Andosols: ['Andosol', 'volcánico, suelto, muy fértil y con mucha materia orgánica'], Arenosols: ['Arenosol', 'arenoso, retiene poca agua'],
  Calcisols: ['Calcisol', 'con cal acumulada, típico de zonas secas'], Cambisols: ['Cambisol', 'joven, de fertilidad media a buena'],
  Chernozems: ['Chernozem', 'negro y muy fértil'], Ferralsols: ['Ferralsol', 'muy meteorizado, rojo, ácido y pobre en nutrientes'],
  Fluvisols: ['Fluvisol', 'aluvial de vegas y orillas de ríos: fértil pero inundable'], Gleysols: ['Gleysol', 'encharcado buena parte del año'],
  Gypsisols: ['Gypsisol', 'con yeso, de zonas áridas'], Histosols: ['Histosol', 'orgánico (turba), muy húmedo'],
  Kastanozems: ['Kastanozem', 'pardo de praderas secas, fértil'], Leptosols: ['Leptosol', 'poco profundo y pedregoso'],
  Lixisols: ['Lixisol', 'con arcilla en profundidad, fertilidad media'], Luvisols: ['Luvisol', 'con arcilla en profundidad, fértil'],
  Nitisols: ['Nitisol', 'profundo, bien drenado y fértil'], Phaeozems: ['Phaeozem', 'oscuro y fértil'],
  Planosols: ['Planosol', 'con capa dura que encharca'], Plinthosols: ['Plintosol', 'con capa de hierro que se endurece'],
  Podzols: ['Podzol', 'ácido y arenoso'], Regosols: ['Regosol', 'poco desarrollado'], Solonchaks: ['Solonchak', 'salino'],
  Solonetz: ['Solonetz', 'sódico, estructura pobre'], Stagnosols: ['Stagnosol', 'con agua estancada temporal'],
  Umbrisols: ['Umbrisol', 'oscuro y ácido, de montaña'], Vertisols: ['Vertisol', 'arcilloso que se agrieta en sequía y se encharca en lluvias'],
  Durisols: ['Durisol', 'con capa endurecida'], Cryosols: ['Criosol', 'congelado (permafrost)'], Technosols: ['Tecnosol', 'alterado por obras humanas'],
  Retisols: ['Retisol', 'lavado, de clima frío'], Anthrosols: ['Antrosol', 'transformado por cultivo prolongado'],
};

/** Clase textural USDA a partir de % de arena, limo y arcilla. */
export function textureClass(sand, silt, clay) {
  if (silt + 1.5 * clay < 15) return 'Arenoso';
  if (silt + 2 * clay < 30) return 'Arenoso franco';
  if ((clay >= 7 && clay < 20 && sand > 52 && silt + 2 * clay >= 30) || (clay < 7 && silt < 50 && silt + 2 * clay >= 30)) return 'Franco arenoso';
  if (clay >= 7 && clay < 27 && silt >= 28 && silt < 50 && sand <= 52) return 'Franco';
  if ((silt >= 50 && clay >= 12 && clay < 27) || (silt >= 50 && silt < 80 && clay < 12)) return 'Franco limoso';
  if (silt >= 80 && clay < 12) return 'Limoso';
  if (clay >= 20 && clay < 35 && silt < 28 && sand > 45) return 'Franco arcillo arenoso';
  if (clay >= 27 && clay < 40 && sand > 20 && sand <= 45) return 'Franco arcilloso';
  if (clay >= 27 && clay < 40 && sand <= 20) return 'Franco arcillo limoso';
  if (clay >= 35 && sand > 45) return 'Arcillo arenoso';
  if (clay >= 40 && silt >= 40) return 'Arcillo limoso';
  return 'Arcilloso';
}

// capacidad de campo y punto de marchitez aproximados (m³/m³) según arcilla y arena (tabla FAO-56 simplificada)
function waterLimits(clay, sand) {
  const fc = Math.min(0.45, Math.max(0.08, 0.1 + 0.0045 * clay + 0.0016 * (100 - sand - clay)));
  const wp = Math.min(0.3, Math.max(0.03, 0.02 + 0.0045 * clay));
  return { fc, wp };
}

export function phText(ph) {
  if (ph < 4.5) return 'extremadamente ácido';
  if (ph < 5.5) return 'muy ácido';
  if (ph < 6.5) return 'ligeramente ácido';
  if (ph < 7.4) return 'neutro';
  if (ph < 8.4) return 'alcalino';
  return 'muy alcalino';
}

/** Propiedades del suelo (SoilGrids). Se guardan en el navegador: el mapa de suelos no cambia. */
export async function fetchSoilProfile(lat, lng) {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = cached(key);
  if (hit) return hit;
  const [p, cls] = await Promise.all([
    get(`${SG}/properties/query?${qs({ lon: lng.toFixed(4), lat: lat.toFixed(4), 'property[]': PROPS, 'depth[]': DEPTHS, 'value[]': ['mean'] })}`),
    get(`${SG}/classification/query?${qs({ lon: lng.toFixed(4), lat: lat.toFixed(4), number_classes: 3 })}`).catch(() => null),
  ]);
  const layers = p?.properties?.layers || [];
  const val = {};
  for (const L of layers) {
    const d = L.unit_measure?.d_factor || 1;
    val[L.name] = DEPTHS.map((lab) => {
      const x = L.depths?.find((z) => z.label === lab)?.values?.mean;
      return x == null ? null : x / d;
    });
  }
  // promedio ponderado por espesor en la capa arable (0–30 cm) y en el subsuelo (30–100 cm)
  const avg = (arr, from, to) => {
    if (!arr) return null;
    let s = 0, w = 0;
    for (let i = from; i <= to; i++) if (arr[i] != null) { s += arr[i] * THICK[i]; w += THICK[i]; }
    return w ? s / w : null;
  };
  const top = {}, sub = {};
  for (const k of PROPS) { top[k] = avg(val[k], 0, 2); sub[k] = avg(val[k], 3, 4); }
  if (top.clay == null || top.sand == null) {
    const out = { none: true }; store(key, out); return out; // agua, ciudad, roca o fuera del mapa
  }
  const silt = top.silt ?? Math.max(0, 100 - top.clay - top.sand);
  const texture = textureClass(top.sand, silt, top.clay);
  // drenaje: 0 pobre … 3 excesivo
  let drainage = 2;
  if (top.clay >= 45 || (sub.clay ?? 0) >= 50) drainage = 0;
  else if (top.clay >= 35 || (sub.clay ?? 0) >= 42) drainage = 1;
  else if (top.sand >= 70) drainage = 3;
  const om = top.soc != null ? (top.soc * 1.724) / 10 : null; // g/kg de carbono → % de materia orgánica
  let wrb = null;
  if (cls?.wrb_class_name) {
    const [es, desc] = WRB_ES[cls.wrb_class_name] || [cls.wrb_class_name, ''];
    const prob = cls.wrb_class_probability?.find?.((x) => x[0] === cls.wrb_class_name)?.[1] ?? null;
    wrb = { name: es, en: cls.wrb_class_name, desc, prob };
  }
  const out = {
    ph: top.phh2o, phSub: sub.phh2o, clay: top.clay, sand: top.sand, silt, claySub: sub.clay,
    om, n: top.nitrogen, cec: top.cec, bd: top.bdod, texture, drainage, wrb, ...waterLimits(top.clay, top.sand),
  };
  store(key, out);
  return out;
}

export const DRAINAGE_TEXT = ['pobre (se encharca)', 'imperfecto', 'bueno', 'excesivo (muy arenoso)'];

/** Humedad del suelo hoy por capas y balance de agua (lluvia − evapotranspiración) de los próximos 16 días. */
export async function fetchSoilWater(lat, lng) {
  const layers = ['soil_moisture_0_to_1cm', 'soil_moisture_1_to_3cm', 'soil_moisture_3_to_9cm', 'soil_moisture_9_to_27cm', 'soil_moisture_27_to_81cm'];
  const r = await get(`${OM}?${qs({
    latitude: lat.toFixed(4), longitude: lng.toFixed(4), timezone: 'auto',
    hourly: [...layers, 'soil_temperature_6cm'], daily: ['et0_fao_evapotranspiration', 'precipitation_sum'], forecast_days: 16,
  })}`);
  const H = r.hourly || {}, D = r.daily || {};
  const nowKey = new Date(Date.now() + (r.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 13);
  let i = (H.time || []).findIndex((t) => t.startsWith(nowKey));
  if (i < 0) i = 0;
  const pick = (k) => H[k]?.[i] ?? null;
  const top = [pick(layers[0]), pick(layers[1]), pick(layers[2])].filter((v) => v != null);
  const days = (D.time || []).map((t, k) => ({ date: t, et0: D.et0_fao_evapotranspiration?.[k] ?? null, rain: D.precipitation_sum?.[k] ?? null }));
  const sum = (a, k) => a.reduce((s, d) => s + (d[k] ?? 0), 0);
  return {
    surface: top.length ? top.reduce((a, b) => a + b, 0) / top.length : null, // 0–9 cm
    root: pick(layers[3]), deep: pick(layers[4]), soilTemp: pick('soil_temperature_6cm'),
    days, rain7: sum(days.slice(0, 7), 'rain'), et07: sum(days.slice(0, 7), 'et0'), rain16: sum(days, 'rain'), et016: sum(days, 'et0'),
  };
}

/** Agua en el subsuelo (28–100 y 100–255 cm) la última semana disponible frente a la misma época de 8 años previos. */
export async function fetchDeepWater(lat, lng) {
  // 9 consultas al reanálisis: el resultado vale para todo el día
  const lsKey = `deepr.deep.v1.${lat.toFixed(3)},${lng.toFixed(3)},${new Date().toISOString().slice(0, 10)}`;
  const hit = lsGet(lsKey, 86400e3);
  if (hit) return hit;
  const out = await deepWaterFromApi(lat, lng);
  lsSet(lsKey, out);
  return out;
}
async function deepWaterFromApi(lat, lng) {
  const day = (n) => new Date(Date.now() - n * 86400e3);
  const end = day(6), start = day(13); // ERA5-Land llega con ~5 días de retraso
  const win = (y) => {
    const s = new Date(start), e = new Date(end);
    s.setUTCFullYear(s.getUTCFullYear() - y); e.setUTCFullYear(e.getUTCFullYear() - y);
    return [s.toISOString().slice(0, 10), e.toISOString().slice(0, 10)];
  };
  const one = async (y) => {
    const [s, e] = win(y);
    const r = await get(`${OM_ARCHIVE}?${qs({ latitude: lat.toFixed(3), longitude: lng.toFixed(3), hourly: ['soil_moisture_28_to_100cm', 'soil_moisture_100_to_255cm'], start_date: s, end_date: e })}`);
    const m = (k) => { const v = (r.hourly?.[k] || []).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    return { y, mid: m('soil_moisture_28_to_100cm'), deep: m('soil_moisture_100_to_255cm') };
  };
  const res = (await Promise.allSettled([0, 1, 2, 3, 4, 5, 6, 7, 8].map(one))).filter((x) => x.status === 'fulfilled').map((x) => x.value);
  const cur = res.find((x) => x.y === 0);
  const past = res.filter((x) => x.y > 0 && x.deep != null);
  if (!cur || cur.deep == null || past.length < 4) throw new Error('sin datos del subsuelo');
  const rank = (k) => { const below = past.filter((p) => p[k] != null && p[k] < cur[k]).length; return below / past.filter((p) => p[k] != null).length; };
  const mean = (k) => { const v = past.map((p) => p[k]).filter((x) => x != null); return v.reduce((a, b) => a + b, 0) / v.length; };
  return {
    deep: cur.deep, deepNormal: mean('deep'), deepRank: rank('deep'),
    mid: cur.mid, midNormal: mean('mid'), midRank: cur.mid != null ? rank('mid') : null,
    years: past.length, period: `${start.toISOString().slice(0, 10)} a ${end.toISOString().slice(0, 10)}`,
  };
}

export function wetnessText(rank) {
  if (rank == null) return '—';
  if (rank >= 0.85) return 'mucho más húmedo que lo normal';
  if (rank >= 0.6) return 'algo más húmedo que lo normal';
  if (rank > 0.4) return 'normal para la época';
  if (rank > 0.15) return 'algo más seco que lo normal';
  return 'mucho más seco que lo normal';
}
