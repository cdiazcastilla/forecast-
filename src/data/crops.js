// Aptitud agroclimática orientativa de cultivos comunes (trópico y zonas templadas).
// Rangos aproximados de altitud (m s.n.m.), temperatura media anual (°C), lluvia anual (mm)
// y meses secos (< 60 mm) tolerados, a partir de referencias de FAO ECOCROP y AGROSAVIA/FEDECAFÉ.
// La altitud sólo cuenta en el trópico (|lat| ≤ 23,5°); fuera de él manda la temperatura.
// tropical: true = no tolera heladas (se penaliza lejos del trópico).
// opt = rango óptimo, abs = límites fuera de los cuales el cultivo no es viable.
// Además: suelo (pH, drenaje, textura; SoilGrids), pendiente e inundación (relieve), heladas y calor
// (temperaturas extremas de 10 años) y variabilidad de la lluvia entre años.
// No considera plagas, manejo, riego ni mercado: es una orientación, no una garantía.

export const CROPS = [
  { id: 'cafe', tropical: true, name: 'Café', emoji: '☕', alt: { opt: [1200, 1800], abs: [800, 2200] }, temp: { opt: [18, 22], abs: [15, 26] }, rain: { opt: [1800, 2800], abs: [1100, 3800] }, dryMax: 3 },
  { id: 'cacao', tropical: true, name: 'Cacao', emoji: '🍫', alt: { opt: [0, 1000], abs: [0, 1300] }, temp: { opt: [24, 28], abs: [21, 32] }, rain: { opt: [1500, 2500], abs: [1100, 3800] }, dryMax: 3 },
  { id: 'aguacate', name: 'Aguacate Hass', emoji: '🥑', alt: { opt: [1800, 2500], abs: [1500, 2800] }, temp: { opt: [15, 20], abs: [12, 24] }, rain: { opt: [1200, 1800], abs: [900, 2600] }, dryMax: 4 },
  { id: 'platano', tropical: true, name: 'Plátano', emoji: '🍌', alt: { opt: [0, 1400], abs: [0, 2000] }, temp: { opt: [24, 30], abs: [18, 34] }, rain: { opt: [1800, 2600], abs: [1100, 3800] }, dryMax: 2 },
  { id: 'banano', tropical: true, name: 'Banano', emoji: '🍌', alt: { opt: [0, 500], abs: [0, 1000] }, temp: { opt: [25, 30], abs: [20, 34] }, rain: { opt: [1800, 2600], abs: [1100, 3800] }, dryMax: 2 },
  { id: 'papa', name: 'Papa', emoji: '🥔', alt: { opt: [2500, 3200], abs: [2000, 3600] }, temp: { opt: [10, 15], abs: [7, 18] }, rain: { opt: [800, 1300], abs: [600, 1800] }, dryMax: 4 },
  { id: 'maiz', name: 'Maíz', emoji: '🌽', alt: { opt: [0, 2400], abs: [0, 3000] }, temp: { opt: [20, 28], abs: [12, 33] }, rain: { opt: [700, 1300], abs: [450, 2200] }, dryMax: 6 },
  { id: 'arroz', tropical: true, name: 'Arroz', emoji: '🌾', alt: { opt: [0, 800], abs: [0, 1200] }, temp: { opt: [24, 30], abs: [20, 35] }, rain: { opt: [1300, 2200], abs: [900, 3500] }, dryMax: 4 },
  { id: 'palma', tropical: true, name: 'Palma de aceite', emoji: '🌴', alt: { opt: [0, 500], abs: [0, 800] }, temp: { opt: [25, 30], abs: [22, 33] }, rain: { opt: [1800, 2600], abs: [1400, 3800] }, dryMax: 2 },
  { id: 'cana', name: 'Caña de azúcar / panelera', emoji: '🎋', alt: { opt: [0, 1500], abs: [0, 2000] }, temp: { opt: [22, 30], abs: [18, 34] }, rain: { opt: [1200, 1900], abs: [900, 2800] }, dryMax: 4 },
  { id: 'yuca', name: 'Yuca', emoji: '🌿', alt: { opt: [0, 1800], abs: [0, 2200] }, temp: { opt: [24, 30], abs: [18, 34] }, rain: { opt: [1000, 1600], abs: [600, 2600] }, dryMax: 5 },
  { id: 'frijol', name: 'Fríjol', emoji: '🫘', alt: { opt: [1000, 2200], abs: [500, 2800] }, temp: { opt: [17, 24], abs: [14, 28] }, rain: { opt: [800, 1300], abs: [500, 2000] }, dryMax: 5 },
  { id: 'mango', tropical: true, name: 'Mango', emoji: '🥭', alt: { opt: [0, 800], abs: [0, 1200] }, temp: { opt: [24, 30], abs: [20, 35] }, rain: { opt: [800, 1500], abs: [500, 2500] }, dryMin: 2, dryMax: 6 },
  { id: 'citricos', name: 'Cítricos (naranja, limón)', emoji: '🍊', alt: { opt: [0, 1600], abs: [0, 2000] }, temp: { opt: [22, 28], abs: [16, 33] }, rain: { opt: [1000, 1700], abs: [700, 2600] }, dryMax: 4 },
  { id: 'pina', tropical: true, name: 'Piña', emoji: '🍍', alt: { opt: [0, 1200], abs: [0, 1700] }, temp: { opt: [24, 30], abs: [19, 33] }, rain: { opt: [1000, 1600], abs: [650, 2600] }, dryMax: 4 },
  { id: 'maracuya', tropical: true, name: 'Maracuyá', emoji: '🟡', alt: { opt: [0, 1300], abs: [0, 1600] }, temp: { opt: [24, 28], abs: [20, 32] }, rain: { opt: [900, 1600], abs: [700, 2500] }, dryMax: 3 },
  { id: 'mora', name: 'Mora', emoji: '🫐', alt: { opt: [1800, 2400], abs: [1400, 3000] }, temp: { opt: [12, 18], abs: [10, 21] }, rain: { opt: [1500, 2500], abs: [1000, 3200] }, dryMax: 3 },
  { id: 'lulo', tropical: true, name: 'Lulo', emoji: '🟠', alt: { opt: [1600, 2300], abs: [1300, 2600] }, temp: { opt: [16, 20], abs: [13, 23] }, rain: { opt: [1500, 2500], abs: [1000, 3200] }, dryMax: 3 },
  { id: 'tomate', name: 'Tomate (campo abierto)', emoji: '🍅', alt: { opt: [500, 1800], abs: [0, 2200] }, temp: { opt: [18, 25], abs: [15, 30] }, rain: { opt: [600, 1200], abs: [400, 1900] }, dryMax: 6 },
  { id: 'trigo', name: 'Trigo', emoji: '🌾', temperate: true, temp: { opt: [8, 16], abs: [4, 22] }, rain: { opt: [450, 900], abs: [300, 1400] }, dryMax: 7 },
  { id: 'cebada', name: 'Cebada', emoji: '🌾', temperate: true, temp: { opt: [7, 15], abs: [3, 21] }, rain: { opt: [400, 800], abs: [250, 1300] }, dryMax: 7 },
  { id: 'soya', name: 'Soya', emoji: '🫛', temperate: true, temp: { opt: [16, 26], abs: [11, 30] }, rain: { opt: [600, 1200], abs: [450, 1900] }, dryMax: 6 },
  { id: 'girasol', name: 'Girasol', emoji: '🌻', temperate: true, temp: { opt: [13, 24], abs: [9, 29] }, rain: { opt: [500, 900], abs: [350, 1500] }, dryMax: 7 },
  { id: 'vid', name: 'Vid (uva)', emoji: '🍇', temperate: true, temp: { opt: [12, 18], abs: [9, 24] }, rain: { opt: [400, 800], abs: [250, 1300] }, dryMin: 3, dryMax: 9 },
  { id: 'olivo', name: 'Olivo', emoji: '🫒', temperate: true, temp: { opt: [14, 19], abs: [11, 23] }, rain: { opt: [400, 700], abs: [220, 1100] }, dryMin: 3, dryMax: 9 },
  { id: 'manzana', name: 'Manzana', emoji: '🍎', temperate: true, temp: { opt: [7, 13], abs: [4, 17] }, rain: { opt: [700, 1100], abs: [450, 1700] }, dryMax: 5 },
  { id: 'colza', name: 'Colza (canola)', emoji: '🌼', temperate: true, temp: { opt: [6, 13], abs: [3, 18] }, rain: { opt: [450, 800], abs: [300, 1200] }, dryMax: 6 },
];

// Suelo y relieve por cultivo:
// ph = [óptimo mín, óptimo máx, límite mín, límite máx] · wl = tolerancia al encharcamiento (0 nula … 3 alta)
// slope = pendiente máxima recomendable (%) · frost = 'sens' (muere con helada), 'mod' (aguanta helada leve), 'tol'
// heat = temperatura máxima media del mes más caliente a partir de la cual baja el rendimiento (°C)
const REQ = {
  cafe: { ph: [5, 6, 4.5, 7], wl: 1, slope: 60, frost: 'sens', heat: 30 },
  cacao: { ph: [6, 7, 4.5, 8], wl: 1, slope: 30, frost: 'sens', heat: 35 },
  aguacate: { ph: [5.5, 6.5, 4.5, 7.5], wl: 0, slope: 45, frost: 'sens', heat: 33 },
  platano: { ph: [5.5, 7, 4.5, 8], wl: 1, slope: 30, frost: 'sens', heat: 36 },
  banano: { ph: [5.5, 7, 4.5, 8], wl: 1, slope: 8, frost: 'sens', heat: 36 },
  papa: { ph: [5, 6.5, 4.5, 7.5], wl: 0, slope: 30, frost: 'mod', heat: 26 },
  maiz: { ph: [5.5, 7.5, 4.8, 8.5], wl: 1, slope: 15, frost: 'sens', heat: 36 },
  arroz: { ph: [5, 7, 4, 8.5], wl: 3, slope: 2, frost: 'sens', heat: 37 },
  palma: { ph: [4.5, 6.5, 4, 8], wl: 2, slope: 12, frost: 'sens', heat: 36 },
  cana: { ph: [5.5, 7.5, 4.5, 8.5], wl: 2, slope: 15, frost: 'sens', heat: 38 },
  yuca: { ph: [5, 7, 4, 8], wl: 0, slope: 30, frost: 'sens', heat: 37 },
  frijol: { ph: [5.5, 7, 4.8, 8], wl: 0, slope: 30, frost: 'sens', heat: 30 },
  mango: { ph: [5.5, 7.5, 4.5, 8.5], wl: 1, slope: 20, frost: 'sens', heat: 40 },
  citricos: { ph: [5.5, 7, 4.5, 8], wl: 0, slope: 30, frost: 'mod', heat: 37 },
  pina: { ph: [4.5, 5.5, 3.8, 7], wl: 0, slope: 20, frost: 'sens', heat: 35 },
  maracuya: { ph: [5.5, 7, 4.5, 8], wl: 0, slope: 30, frost: 'sens', heat: 34 },
  mora: { ph: [5.2, 6.7, 4.5, 7.5], wl: 0, slope: 45, frost: 'mod', heat: 27 },
  lulo: { ph: [5, 6.5, 4.5, 7.5], wl: 0, slope: 45, frost: 'sens', heat: 27 },
  tomate: { ph: [5.8, 7, 5, 8], wl: 0, slope: 15, frost: 'sens', heat: 32 },
  trigo: { ph: [6, 7.5, 5, 8.5], wl: 0, slope: 15, frost: 'tol', heat: 32 },
  cebada: { ph: [6, 7.8, 5.2, 8.8], wl: 0, slope: 15, frost: 'tol', heat: 31 },
  soya: { ph: [6, 7, 4.8, 8], wl: 1, slope: 10, frost: 'sens', heat: 35 },
  girasol: { ph: [6, 7.5, 5, 8.5], wl: 0, slope: 15, frost: 'mod', heat: 36 },
  vid: { ph: [6, 7.5, 5, 8.5], wl: 0, slope: 30, frost: 'tol', heat: 36 },
  olivo: { ph: [6.5, 8, 5.5, 8.7], wl: 0, slope: 35, frost: 'mod', heat: 40 },
  manzana: { ph: [6, 7, 5, 8], wl: 0, slope: 25, frost: 'tol', heat: 32 },
  colza: { ph: [6, 7.5, 5.5, 8.3], wl: 0, slope: 15, frost: 'tol', heat: 30 },
};

/**
 * Ajuste a un rango: 1 en el centro del óptimo, 0,85 en sus bordes y 0 en el límite absoluto.
 * Así sólo un lugar realmente ideal se acerca al máximo.
 */
export function fit(x, { opt, abs }) {
  if (x >= opt[0] && x <= opt[1]) {
    const c = (opt[0] + opt[1]) / 2, h = (opt[1] - opt[0]) / 2 || 1;
    return 1 - 0.15 * Math.abs(x - c) / h;
  }
  if (x < opt[0]) return x <= abs[0] ? (opt[0] === abs[0] ? 0.85 : 0) : 0.85 * (x - abs[0]) / (opt[0] - abs[0]);
  return x >= abs[1] ? (opt[1] === abs[1] ? 0.85 : 0) : 0.85 * (abs[1] - x) / (abs[1] - opt[1]);
}

export const TROPIC = 23.5;
export const MAX_SCORE = 95; // ningún lugar garantiza la cosecha: plagas, manejo y mercado siempre pesan

/** Zona climática del lugar: piso térmico en el trópico, clima por temperatura media fuera de él. */
export function climateZone(lat, alt, temp) {
  if (Math.abs(lat) <= TROPIC) return { label: 'Piso térmico', ...pisoTermico(alt) };
  const name = temp >= 18 ? 'Subtropical' : temp >= 10 ? 'Templado' : temp >= 3 ? 'Frío' : temp >= -3 ? 'Boreal' : 'Polar';
  return { label: 'Clima', name };
}

export function pisoTermico(alt) {
  if (alt < 1000) return { name: 'Cálido', range: '0–1.000 m' };
  if (alt < 2000) return { name: 'Templado', range: '1.000–2.000 m' };
  if (alt < 3000) return { name: 'Frío', range: '2.000–3.000 m' };
  return { name: 'Páramo', range: '> 3.000 m' };
}

export function aptLevel(score) {
  if (score >= 75) return { key: 'alta', label: 'muy apto' };
  if (score >= 55) return { key: 'media', label: 'apto' };
  if (score >= 35) return { key: 'baja', label: 'marginal' };
  return { key: 'nula', label: 'no apto' };
}

/**
 * clim = { lat, alt, temp, rain, dryMonths, tminAbs?, tmaxHot?, rainCV? }
 * site = { soil?: { ph, clay, sand, drainage (0 malo … 3 excesivo) }, terrain?: { slope, floodExposure 0–3 } }
 * Devuelve cultivos ordenados con { score 0–95, level, factors[{k,label,v}], notes[] }.
 */
export function rankCrops(clim, site = {}) {
  const tropics = Math.abs(clim.lat ?? 0) <= TROPIC;
  const soil = site.soil || null, ter = site.terrain || null;
  return CROPS.map((c) => {
    const r = REQ[c.id] || {};
    const F = [], notes = [];
    const add = (k, label, v, note) => { F.push({ k, label, v: Math.max(0, Math.min(1, v)) }); if (note && v < 0.8) notes.push(note); };
    const side = (x, rr) => (x < rr.opt[0] ? 'low' : 'high');

    // clima
    const ft = fit(clim.temp, c.temp);
    add('temp', 'Temperatura', ft, side(clim.temp, c.temp) === 'low' ? 'clima frío para este cultivo' : 'clima caliente para este cultivo');
    const fr = fit(clim.rain, c.rain);
    add('rain', 'Lluvia', fr, side(clim.rain, c.rain) === 'low' ? 'poca lluvia: necesitaría riego' : 'exceso de lluvia: riesgo de hongos y pudriciones');
    let fd = 1;
    if (clim.dryMonths > c.dryMax) fd = 1 - (clim.dryMonths - c.dryMax) * 0.25;
    if (c.dryMin && clim.dryMonths < c.dryMin) fd = Math.max(0.4, 1 - (c.dryMin - clim.dryMonths) * 0.3);
    add('dry', 'Temporada seca', fd, c.dryMin && clim.dryMonths < c.dryMin ? 'le falta una temporada seca para florecer' : 'temporada seca muy larga');
    if (c.alt && tropics) add('alt', 'Altitud', fit(clim.alt, c.alt), side(clim.alt, c.alt) === 'low' ? 'altitud baja para este cultivo' : 'altitud alta para este cultivo');

    // extremos: heladas y calor
    if (clim.tminAbs != null && r.frost) {
      const t = clim.tminAbs;
      const fF = r.frost === 'tol' ? (t < -15 ? 0.5 : 1) : r.frost === 'mod' ? (t < -3 ? 0.2 : t < 0 ? 0.65 : 1) : (t < -1 ? 0.05 : t < 2 ? 0.45 : 1);
      add('frost', 'Heladas', fF, t < 0 ? `heladas en los inviernos fríos (mín. ${t.toFixed(0)} °C)` : 'riesgo de frío extremo');
    } else if (c.tropical && Math.abs(clim.lat ?? 0) > 30) add('frost', 'Heladas', 0.25, 'riesgo de heladas para un cultivo tropical');
    if (clim.tmaxHot != null && r.heat) {
      const over = clim.tmaxHot - r.heat;
      add('heat', 'Calor extremo', over <= 0 ? 1 : 1 - over * 0.12, `calor fuerte en el mes más caliente (máx. media ${clim.tmaxHot.toFixed(0)} °C)`);
    }
    // lluvia poco confiable entre años
    if (clim.rainCV != null) add('cv', 'Regularidad de la lluvia', clim.rainCV <= 0.15 ? 1 : 1 - (clim.rainCV - 0.15) * 1.2, 'la lluvia cambia mucho de un año a otro');

    // suelo
    if (soil?.ph != null && r.ph) {
      const [o0, o1, a0, a1] = r.ph;
      add('ph', 'pH del suelo', fit(soil.ph, { opt: [o0, o1], abs: [a0, a1] }), soil.ph < o0 ? `suelo ácido (pH ${soil.ph.toFixed(1)}): necesitaría encalado` : `suelo alcalino (pH ${soil.ph.toFixed(1)})`);
    }
    if (soil?.drainage != null && r.wl != null) {
      // drainage: 0 pobre (se encharca), 1 imperfecto, 2 bueno, 3 excesivo (arenoso)
      const need = r.wl >= 2 ? 0 : r.wl === 1 ? 1 : 2; // drenaje mínimo: sensibles al encharcamiento piden «bueno»
      let fdr = 1;
      if (soil.drainage < need) fdr = 1 - (need - soil.drainage) * 0.3;
      if (soil.drainage === 3 && r.wl >= 2) fdr = 0.6; // arroz/palma en arena: no retiene agua
      add('drain', 'Drenaje del suelo', fdr, soil.drainage < need ? 'el suelo se encharca: riesgo de pudrición de raíces' : 'suelo muy arenoso: retiene poca agua');
    }
    // relieve
    if (ter?.slope != null && r.slope) {
      const s = ter.slope;
      add('slope', 'Pendiente', s <= r.slope ? 1 : 1 - (s - r.slope) / (r.slope * 1.5), `pendiente fuerte (${Math.round(s)} %): erosión y difícil mecanizar`);
    }
    if (ter?.floodExposure != null && r.wl != null) {
      const e = ter.floodExposure; // 0 muy baja … 3 alta
      const fi = r.wl >= 3 ? 1 : 1 - Math.max(0, e - r.wl) * 0.28;
      add('flood', 'Inundación', fi, 'tierra baja que se inunda en crecientes');
    }

    const vals = F.map((f) => f.v);
    const min = Math.min(...vals);
    const geo = Math.exp(vals.reduce((a, v) => a + Math.log(Math.max(v, 0.01)), 0) / vals.length);
    const score = Math.round(MAX_SCORE * (0.55 * min + 0.45 * geo));
    if (!notes.length) notes.push('sin factores limitantes importantes');
    const limit = [...F].sort((a, b) => a.v - b.v)[0];
    return { ...c, score, level: aptLevel(score), factors: F, limiting: limit && limit.v < 0.8 ? limit : null, notes };
  }).sort((a, b) => b.score - a.score);
}

/**
 * Meses recomendados para sembrar: inicio de cada temporada de lluvias
 * (el mes en que la lluvia supera ~100 mm después de un mes más seco).
 */
export function plantingMonths(monthly) {
  const thr = Math.max(100, Math.min(...monthly) + 0.35 * (Math.max(...monthly) - Math.min(...monthly)));
  const out = [];
  for (let m = 0; m < 12; m++) {
    const prev = monthly[(m + 11) % 12];
    if (monthly[m] >= thr && prev < thr) out.push(m);
  }
  if (!out.length) { // lluvia todo el año o muy seco: el mes más lluvioso tras el más seco
    const minM = monthly.indexOf(Math.min(...monthly));
    out.push((minM + 1) % 12);
  }
  return out;
}

export const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
