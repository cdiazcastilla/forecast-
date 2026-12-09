// Aptitud agroclimática orientativa de cultivos comunes (trópico y zonas templadas).
// Rangos aproximados de altitud (m s.n.m.), temperatura media anual (°C), lluvia anual (mm)
// y meses secos (< 60 mm) tolerados, a partir de referencias de FAO ECOCROP y AGROSAVIA/FEDECAFÉ.
// La altitud sólo cuenta en el trópico (|lat| ≤ 23,5°); fuera de él manda la temperatura.
// tropical: true = no tolera heladas (se penaliza lejos del trópico).
// opt = rango óptimo, abs = límites fuera de los cuales el cultivo no es viable.
// No considera suelos, pendiente, riego, plagas ni mercado: es una primera orientación.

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
  { id: 'pastos', name: 'Pastos para ganadería', emoji: '🐄', alt: { opt: [0, 2800], abs: [0, 3400] }, temp: { opt: [14, 30], abs: [8, 34] }, rain: { opt: [1000, 2500], abs: [600, 4000] }, dryMax: 5 },
];

/** 1 dentro del óptimo, decae linealmente hasta 0 en el límite absoluto. */
function fit(x, { opt, abs }) {
  if (x >= opt[0] && x <= opt[1]) return 1;
  if (x < opt[0]) return x <= abs[0] ? (opt[0] === abs[0] ? 1 : 0) : (x - abs[0]) / (opt[0] - abs[0]);
  return x >= abs[1] ? 0 : (abs[1] - x) / (abs[1] - opt[1]);
}

const TROPIC = 23.5;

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

/**
 * clim = { lat, alt, temp, rain, dryMonths }
 * Devuelve cultivos ordenados con { score 0–100, notes[] }.
 */
export function rankCrops(clim) {
  return CROPS.map((c) => {
    const tropics = Math.abs(clim.lat ?? 0) <= TROPIC;
    const fa = c.alt && tropics ? fit(clim.alt, c.alt) : 1;
    let ft = fit(clim.temp, c.temp);
    const fr = fit(clim.rain, c.rain);
    // heladas: los cultivos tropicales no prosperan lejos del trópico aunque la media anual sea templada
    const frost = c.tropical && Math.abs(clim.lat ?? 0) > 30;
    if (frost) ft = Math.min(ft, 0.25);
    let fd = 1;
    if (clim.dryMonths > c.dryMax) fd = Math.max(0, 1 - (clim.dryMonths - c.dryMax) * 0.25);
    if (c.dryMin && clim.dryMonths < c.dryMin) fd = Math.max(0.4, 1 - (c.dryMin - clim.dryMonths) * 0.3);
    const f = [ft, fr, fd, fa];
    const min = Math.min(...f), meanv = f.reduce((a, b) => a + b, 0) / f.length;
    const score = Math.round(100 * (0.6 * min + 0.4 * meanv));
    const notes = [];
    const side = (x, r) => (x < r.opt[0] ? 'low' : 'high');
    if (frost) notes.push('riesgo de heladas para un cultivo tropical');
    else if (ft < 0.95) notes.push(side(clim.temp, c.temp) === 'low' ? 'clima frío para este cultivo' : 'clima caliente para este cultivo');
    if (fr < 0.95) notes.push(side(clim.rain, c.rain) === 'low' ? 'poca lluvia: necesitaría riego' : 'exceso de lluvia: riesgo de hongos');
    if (fd < 0.95) notes.push(c.dryMin && clim.dryMonths < c.dryMin ? 'le falta una temporada seca para florecer' : 'temporada seca muy larga');
    if (fa < 0.95 && ft >= 0.95) notes.push(side(clim.alt, c.alt) === 'low' ? 'altitud algo baja' : 'altitud algo alta');
    if (!notes.length) notes.push(c.alt && tropics ? 'condiciones ideales de clima y altitud' : 'condiciones ideales de clima');
    return { ...c, score, notes };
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
