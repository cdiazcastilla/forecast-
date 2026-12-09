// Ganadería según el tiempo, el suelo y el relieve:
// · Forrajes recomendados (pastos y arbustivas) para el clima, el suelo y el riesgo de encharcamiento del punto.
// · Estrés por calor del ganado (índice de temperatura y humedad, THI) y heladas en los próximos días.
// · Crecimiento del pasto según el balance de agua (lluvia − evapotranspiración).
// · Trashumancia: cuándo y hacia dónde mover el ganado si el río se desborda (tierras altas, otras fincas).
// Rangos orientativos de FAO, CIAT/Alliance Bioversity, AGROSAVIA y literatura de pasturas tropicales.

import { fit, MAX_SCORE, TROPIC, aptLevel } from './crops.js';

// drought / flood: tolerancia a sequía y a encharcamiento o inundación (0 nula … 3 alta)
// frost: 'sens' | 'mod' | 'tol' · carga = animales (UGG de 450 kg) por hectárea con buen manejo
export const FORAGES = [
  { id: 'humidicola', name: 'Humidícola (pasto llanero)', sci: 'Urochloa humidicola', alt: { opt: [0, 1000], abs: [0, 1800] }, temp: { opt: [22, 30], abs: [18, 35] }, rain: { opt: [1500, 4000], abs: [1000, 5500] }, ph: [4, 6.5, 3.5, 8], drought: 2, flood: 3, frost: 'sens', carga: '1,5–2,5', use: 'pastoreo; suelos ácidos y pobres, aguanta encharcamiento' },
  { id: 'decumbens', name: 'Braquiaria decumbens', sci: 'Urochloa decumbens', alt: { opt: [0, 1500], abs: [0, 1900] }, temp: { opt: [20, 30], abs: [17, 34] }, rain: { opt: [1500, 3500], abs: [1000, 4500] }, ph: [4.5, 6.5, 4, 8], drought: 2, flood: 1, frost: 'sens', carga: '2–3', use: 'pastoreo; suelos ácidos de ladera y sabana' },
  { id: 'brizantha', name: 'Braquiaria brizantha (Toledo, Marandú)', sci: 'Urochloa brizantha', alt: { opt: [0, 1200], abs: [0, 1700] }, temp: { opt: [22, 32], abs: [18, 36] }, rain: { opt: [1200, 3500], abs: [800, 4500] }, ph: [5, 7, 4.5, 8], drought: 2, flood: 1, frost: 'sens', carga: '2,5–3,5', use: 'pastoreo y ceba; buena producción con fertilidad media' },
  { id: 'mulato', name: 'Mulato II (híbrido)', sci: 'Urochloa híbrido', alt: { opt: [0, 1400], abs: [0, 1800] }, temp: { opt: [22, 32], abs: [18, 36] }, rain: { opt: [1000, 3000], abs: [700, 4000] }, ph: [4.5, 7, 4.2, 8], drought: 3, flood: 0, frost: 'sens', carga: '2,5–4', use: 'pastoreo intensivo; aguanta sequía, no encharcamiento' },
  { id: 'mombasa', name: 'Guinea Mombasa', sci: 'Megathyrsus maximus', alt: { opt: [0, 1000], abs: [0, 1500] }, temp: { opt: [24, 32], abs: [19, 36] }, rain: { opt: [1000, 3000], abs: [700, 4000] }, ph: [5.5, 7.5, 5, 8.5], drought: 2, flood: 0, frost: 'sens', carga: '3–4,5', use: 'pastoreo rotacional y corte; exige suelo fértil' },
  { id: 'estrella', name: 'Estrella africana', sci: 'Cynodon nlemfuensis', alt: { opt: [0, 1500], abs: [0, 2000] }, temp: { opt: [20, 30], abs: [16, 34] }, rain: { opt: [1000, 2500], abs: [700, 3500] }, ph: [5.5, 7.5, 5, 8.5], drought: 1, flood: 1, frost: 'sens', carga: '3–4', use: 'lechería de trópico bajo y medio' },
  { id: 'angleton', name: 'Angleton', sci: 'Dichanthium aristatum', alt: { opt: [0, 800], abs: [0, 1200] }, temp: { opt: [24, 32], abs: [20, 36] }, rain: { opt: [700, 1800], abs: [500, 2600] }, ph: [5.5, 8, 5, 8.8], drought: 3, flood: 2, frost: 'sens', carga: '1,5–2,5', use: 'sabanas secas del Caribe; aguanta sequía e inundación temporal' },
  { id: 'para', name: 'Pará', sci: 'Urochloa mutica', alt: { opt: [0, 800], abs: [0, 1200] }, temp: { opt: [22, 30], abs: [19, 34] }, rain: { opt: [1500, 4000], abs: [1000, 5000] }, ph: [5, 7.5, 4.5, 8.5], drought: 0, flood: 3, frost: 'sens', carga: '2–3', use: 'bajos y vegas inundables' },
  { id: 'aleman', name: 'Pasto alemán', sci: 'Echinochloa polystachya', alt: { opt: [0, 500], abs: [0, 1000] }, temp: { opt: [24, 32], abs: [20, 35] }, rain: { opt: [1500, 5000], abs: [1000, 6000] }, ph: [5, 7.5, 4.5, 8.5], drought: 0, flood: 3, frost: 'sens', carga: '2–3', use: 'ciénagas y playones: crece con agua' },
  { id: 'kikuyo', name: 'Kikuyo', sci: 'Cenchrus clandestinus', alt: { opt: [2000, 2800], abs: [1500, 3300] }, temp: { opt: [12, 18], abs: [8, 22] }, rain: { opt: [1000, 2000], abs: [700, 3000] }, ph: [5.5, 7, 5, 8], drought: 1, flood: 0, frost: 'mod', carga: '2–4', use: 'lechería de tierra fría; se quema con heladas' },
  { id: 'raigras', name: 'Raigrás (ryegrass)', sci: 'Lolium spp.', alt: { opt: [2300, 3200], abs: [1900, 3600] }, temp: { opt: [8, 16], abs: [4, 20] }, rain: { opt: [800, 1500], abs: [600, 2500] }, ph: [5.8, 7.5, 5.3, 8], drought: 0, flood: 0, frost: 'tol', carga: '2,5–4', use: 'lechería de clima frío y templado; alta calidad' },
  { id: 'festuca', name: 'Festuca alta', sci: 'Festuca arundinacea', temperate: true, temp: { opt: [6, 16], abs: [2, 22] }, rain: { opt: [600, 1200], abs: [400, 2000] }, ph: [5.5, 8, 5, 8.8], drought: 2, flood: 2, frost: 'tol', carga: '2–3', use: 'clima templado; aguanta sequía y encharcamiento' },
  { id: 'alfalfa', name: 'Alfalfa', sci: 'Medicago sativa', temperate: true, temp: { opt: [10, 24], abs: [5, 30] }, rain: { opt: [500, 900], abs: [350, 1500] }, ph: [6.5, 7.5, 6, 8.5], drought: 2, flood: 0, frost: 'tol', carga: '3–5 (corte)', use: 'heno y corte de alta proteína; pide suelo neutro y bien drenado' },
  { id: 'trebol', name: 'Trébol blanco (asociado)', sci: 'Trifolium repens', alt: { opt: [1800, 3200], abs: [1400, 3600] }, temp: { opt: [8, 18], abs: [4, 22] }, rain: { opt: [800, 1600], abs: [600, 2500] }, ph: [5.8, 7, 5.3, 8], drought: 0, flood: 1, frost: 'tol', carga: 'asociado a gramíneas', use: 'leguminosa: aporta nitrógeno y proteína al potrero' },
  { id: 'bermuda', name: 'Bermuda / Tifton', sci: 'Cynodon dactylon', temperate: true, temp: { opt: [15, 28], abs: [10, 34] }, rain: { opt: [600, 1500], abs: [400, 2200] }, ph: [5.5, 7.5, 5, 8.5], drought: 3, flood: 1, frost: 'mod', carga: '2,5–4', use: 'pastoreo y heno en climas cálidos y subtropicales' },
  { id: 'leucaena', name: 'Leucaena (silvopastoreo)', sci: 'Leucaena leucocephala', alt: { opt: [0, 1000], abs: [0, 1500] }, temp: { opt: [22, 30], abs: [16, 34] }, rain: { opt: [600, 1800], abs: [500, 2500] }, ph: [6, 7.5, 5.5, 8.5], drought: 3, flood: 0, frost: 'sens', carga: '+30–50 % con gramínea', use: 'arbusto forrajero de alta proteína; sombra y ramoneo' },
  { id: 'titonia', name: 'Botón de oro (silvopastoreo)', sci: 'Tithonia diversifolia', alt: { opt: [0, 2000], abs: [0, 2600] }, temp: { opt: [16, 28], abs: [12, 32] }, rain: { opt: [800, 3000], abs: [600, 4000] }, ph: [4.5, 7.5, 4, 8.5], drought: 2, flood: 0, frost: 'sens', carga: 'banco forrajero', use: 'arbustiva de corte y ramoneo, tolera suelos ácidos' },
];

/** Forrajes ordenados por aptitud. clim/site igual que rankCrops. */
export function rankForages(clim, site = {}) {
  const tropics = Math.abs(clim.lat ?? 0) <= TROPIC;
  const soil = site.soil || null, ter = site.terrain || null;
  return FORAGES.map((f) => {
    const F = [], notes = [];
    const add = (label, v, note) => { v = Math.max(0, Math.min(1, v)); F.push({ label, v }); if (note && v < 0.8) notes.push(note); };
    const side = (x, r) => (x < r.opt[0] ? 'low' : 'high');
    add('Temperatura', fit(clim.temp, f.temp), side(clim.temp, f.temp) === 'low' ? 'clima frío para este pasto' : 'clima caliente para este pasto');
    let fr = fit(clim.rain, f.rain);
    if (clim.rain < f.rain.opt[0] && f.drought >= 3) fr = Math.max(fr, 0.75);
    add('Lluvia', fr, side(clim.rain, f.rain) === 'low' ? 'poca lluvia' : 'exceso de lluvia');
    if (clim.dryMonths > 3) add('Sequía', 1 - Math.max(0, clim.dryMonths - 3 - f.drought * 1.5) * 0.2, 'temporada seca larga: se seca');
    if (f.alt && tropics) add('Altitud', fit(clim.alt, f.alt), side(clim.alt, f.alt) === 'low' ? 'altitud baja' : 'altitud alta');
    if (clim.tminAbs != null) {
      const t = clim.tminAbs;
      const v = f.frost === 'tol' ? 1 : f.frost === 'mod' ? (t < -2 ? 0.45 : t < 1 ? 0.75 : 1) : (t < 0 ? 0.15 : t < 3 ? 0.5 : 1);
      add('Heladas', v, 'las heladas lo queman');
    } else if (!f.temperate && Math.abs(clim.lat ?? 0) > 30) add('Heladas', 0.3, 'pasto tropical: no aguanta inviernos fríos');
    if (soil?.ph != null) {
      const [o0, o1, a0, a1] = f.ph;
      add('pH', fit(soil.ph, { opt: [o0, o1], abs: [a0, a1] }), soil.ph < o0 ? 'suelo muy ácido para este pasto' : 'suelo alcalino para este pasto');
    }
    const wet = Math.max(ter?.floodExposure ?? 0, soil?.drainage === 0 ? 2 : soil?.drainage === 1 ? 1 : 0);
    const dw = Math.max(0, wet - f.flood);
    if (ter || soil) add('Encharcamiento', 1 - dw * 0.3, dw >= 2 ? 'el potrero se encharca o inunda: este pasto se pudre' : 'sufre en épocas de encharcamiento');
    const vals = F.map((x) => x.v), min = Math.min(...vals);
    const geo = Math.exp(vals.reduce((a, v) => a + Math.log(Math.max(v, 0.01)), 0) / vals.length);
    const score = Math.round(MAX_SCORE * (0.55 * min + 0.45 * geo));
    if (!notes.length) notes.push(f.use);
    return { ...f, score, level: aptLevel(score), notes };
  }).sort((a, b) => b.score - a.score);
}

// ---------- estrés térmico del ganado ----------
/** Índice de temperatura y humedad (NRC 1971). T en °C, HR en %. */
export const thi = (t, rh) => (1.8 * t + 32) - (0.55 - 0.0055 * rh) * (1.8 * t - 26);
export const THI_LEVELS = [
  { max: 72, name: 'Sin estrés', cls: 'ok', tip: 'condiciones cómodas' },
  { max: 79, name: 'Estrés leve', cls: 'watch', tip: 'agua fresca a voluntad y sombra; baja algo la leche' },
  { max: 89, name: 'Estrés moderado', cls: 'warn', tip: 'pastorear temprano y al atardecer, sombra y agua; evitar mover ganado al mediodía' },
  { max: 99, name: 'Estrés severo', cls: 'high', tip: 'riesgo para vacas de leche y animales pesados: sombra obligatoria, agua extra, no transportar' },
  { max: 999, name: 'Emergencia', cls: 'ext', tip: 'riesgo de muerte por calor: refrescar a los animales y suspender manejos' },
];
export const thiLevel = (v) => THI_LEVELS.findIndex((l) => v < l.max);

/** Días siguientes con THI máximo y temperatura mínima, a partir del pronóstico horario (overview). */
export function heatStress(hourly, todayKey) {
  const byDay = new Map();
  (hourly?.time || []).forEach((t, i) => {
    const d = t.slice(0, 10);
    if (d < todayKey) return;
    const T = hourly.temperature_2m?.[i], RH = hourly.relative_humidity_2m?.[i];
    if (T == null || RH == null) return;
    const e = byDay.get(d) || { date: d, thiMax: -1, tmin: 99, tmax: -99, hours: 0 };
    const v = thi(T, RH);
    e.thiMax = Math.max(e.thiMax, v); e.tmin = Math.min(e.tmin, T); e.tmax = Math.max(e.tmax, T);
    if (v >= 79) e.hours++;
    byDay.set(d, e);
  });
  return [...byDay.values()].slice(0, 7).map((d) => ({ ...d, lv: thiLevel(d.thiMax), frost: d.tmin <= 1 }));
}

/** Crecimiento del pasto en las próximas 2 semanas según la humedad del suelo y el balance de agua. */
export function pastureOutlook(water, soil) {
  if (!water) return null;
  const bal = water.rain16 - water.et016;
  const fc = soil?.fc ?? 0.3, wp = soil?.wp ?? 0.12;
  const aw = water.root != null ? (water.root - wp) / (fc - wp) : null; // agua aprovechable en la zona de raíces (0–1)
  let state, cls, tip;
  if (aw != null && aw > 1.05 && water.rain7 > 40) { state = 'Suelo saturado'; cls = 'warn'; tip = 'riesgo de encharcamiento y pisoteo (el ganado daña el potrero): rota a potreros más altos o mejor drenados'; }
  else if (bal < -40 && (aw == null || aw < 0.4)) { state = 'Se viene sequía'; cls = 'high'; tip = 'el pasto va a crecer poco: ajusta la carga, guarda forraje (heno, ensilaje) y asegura agua de bebida'; }
  else if (bal < -15) { state = 'Crecimiento lento'; cls = 'watch'; tip = 'la evaporación supera la lluvia: no sobrepastorees y deja descansar los potreros'; }
  else { state = 'Buen crecimiento'; cls = 'ok'; tip = 'buena humedad: buen momento para fertilizar o sembrar pasto'; }
  return { state, cls, tip, balance: bal, aw };
}

/**
 * Recomendación de trashumancia: ¿hay que mover el ganado y hacia dónde?
 * here = { name, river, terrain } del punto actual; others = [{ name, lat, lng, river, terrain, km }] de las otras fincas.
 */
export function transhumance(here, others = []) {
  const risk = here.river?.farmRisk ?? 0;
  const safe = others
    .filter((o) => o.river ? o.river.farmRisk <= 1 : (o.terrain?.floodExposure ?? 3) <= 1)
    .sort((a, b) => a.km - b.km);
  if (risk >= 3) {
    return {
      level: 'high', title: 'Mover el ganado a tierras altas',
      text: `Hay riesgo ${risk >= 4 ? 'muy alto' : 'alto'} de inundación en este predio${here.river?.first ? ` desde el ${fmtDate(here.river.first.date)}` : ''}.`,
      options: [
        ...safe.slice(0, 3).map((o) => `Trasladar a «${o.name}» (${Math.round(o.km)} km, ${o.terrain ? o.terrain.form.toLowerCase() : 'sin riesgo de río'}).`),
        here.terrain?.refuge ? `Zona alta más cercana: a ${f1(here.terrain.refuge.km)} km al ${here.terrain.refuge.dir}, ${Math.round(here.terrain.refuge.dz)} m más alta.` : null,
        'Mueve primero terneros, vacas preñadas y animales débiles; hazlo de día y antes de que suba el agua.',
      ].filter(Boolean),
    };
  }
  if (risk === 2) {
    return {
      level: 'warn', title: 'Prepara el traslado',
      text: 'El río puede crecer. Ten listo el plan para sacar el ganado de los bajos.',
      options: [
        safe[0] ? `Finca más cercana sin riesgo: «${safe[0].name}» (${Math.round(safe[0].km)} km).` : null,
        here.terrain?.refuge ? `Loma más cercana: ${f1(here.terrain.refuge.km)} km al ${here.terrain.refuge.dir} (+${Math.round(here.terrain.refuge.dz)} m).` : null,
        'Revisa cercas y pasos de quebrada; evita dejar animales en potreros junto al río por la noche.',
      ].filter(Boolean),
    };
  }
  return { level: 'ok', title: 'No hace falta mover el ganado', text: 'Sin riesgo de desbordamiento importante en los próximos 15 días.', options: [] };
}

const f1 = (v) => v.toLocaleString('es', { maximumFractionDigits: 1 });
const fmtDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' });
