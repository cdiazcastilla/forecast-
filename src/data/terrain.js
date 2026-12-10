// Análisis del relieve alrededor de un punto con el modelo digital de elevación Copernicus GLO-90
// (vía Open-Meteo Elevation API, ~90 m de resolución, global).
// Calcula: pendiente, forma del terreno (vega, planicie, ladera, loma), altura sobre el punto más bajo
// del entorno (aprox. altura sobre el cauce, «HAND»), exposición a inundación y la loma segura más cercana.

import { omFetch, lsGet, lsSet } from './om.js';

const ELEV = 'https://api.open-meteo.com/v1/elevation';
const M_PER_DEG = 111320;

async function elevations(points) {
  const out = [];
  for (let i = 0; i < points.length; i += 100) {
    const c = points.slice(i, i + 100);
    const url = `${ELEV}?latitude=${c.map((p) => p.lat.toFixed(5)).join(',')}&longitude=${c.map((p) => p.lng.toFixed(5)).join(',')}`;
    const r = await omFetch(url);
    if (!Array.isArray(r.elevation)) throw new Error('sin elevación');
    out.push(...r.elevation);
  }
  return out;
}

const off = (lat, lng, dx, dy) => ({ lat: lat + dy / M_PER_DEG, lng: lng + dx / (M_PER_DEG * Math.cos((lat * Math.PI) / 180)) });
const ring = (lat, lng, r, n) => Array.from({ length: n }, (_, k) => {
  const a = (2 * Math.PI * k) / n;
  return { ...off(lat, lng, r * Math.sin(a), r * Math.cos(a)), r, az: (a * 180) / Math.PI };
});
const DIRS = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];
export const dirName = (az) => DIRS[Math.round((((az % 360) + 360) % 360) / 45) % 8];

const cache = new Map();

/** Analiza el relieve. Una sola petición de 97 puntos (bloque 7×7 a 150 m + anillos a 1, 2,5 y 5 km). */
export async function analyzeTerrain(lat, lng) {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (cache.has(key)) return cache.get(key);
  const S = 150; // separación del bloque central (m)
  const block = [];
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) block.push({ ...off(lat, lng, i * S, j * S), i, j });
  const r1 = ring(lat, lng, 1000, 12), r2 = ring(lat, lng, 2500, 16), r5 = ring(lat, lng, 5000, 20);
  const all = [...block, ...r1, ...r2, ...r5];
  // el relieve no cambia: las elevaciones se guardan en el navegador (90 días)
  const lsKey = `deepr.elev.v1.${key}`;
  let z = lsGet(lsKey, 90 * 86400e3);
  if (!Array.isArray(z) || z.length !== all.length) { z = await elevations(all); lsSet(lsKey, z); }
  const bz = z.slice(0, 49), z1 = z.slice(49, 61), z2 = z.slice(61, 77), z5 = z.slice(77, 97);
  const at = (i, j) => bz[(j + 3) * 7 + (i + 3)];
  const elev = at(0, 0);
  if (elev == null || Number.isNaN(elev)) throw new Error('sin elevación');

  // pendiente en el punto (Horn, ventana 3×3) y pendiente media del bloque de ~1 km
  const slopeAt = (i, j) => {
    const g = (a, b) => at(i + a, j + b);
    const dzdx = ((g(1, -1) + 2 * g(1, 0) + g(1, 1)) - (g(-1, -1) + 2 * g(-1, 0) + g(-1, 1))) / (8 * S);
    const dzdy = ((g(-1, 1) + 2 * g(0, 1) + g(1, 1)) - (g(-1, -1) + 2 * g(0, -1) + g(1, -1))) / (8 * S);
    // az = hacia dónde baja el terreno (orientación de la ladera)
    return { pct: 100 * Math.hypot(dzdx, dzdy), az: (Math.atan2(-dzdx, -dzdy) * 180) / Math.PI };
  };
  const s0 = slopeAt(0, 0);
  let sSum = 0, sN = 0;
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { sSum += slopeAt(i, j).pct; sN++; }
  const slopeArea = sSum / sN;

  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const near = [...bz, ...z1, ...z2], wide = [...near, ...z5];
  const minNear = Math.min(...near), minWide = Math.min(...wide), maxWide = Math.max(...wide);
  const tpi1 = elev - mean(z1), tpi5 = elev - mean(z5);
  // altura sobre lo más bajo del entorno (aprox. altura sobre el cauce o la ciénaga cercana)
  const hand = elev - minNear; // a ≤ 2,5 km: el cauce o la ciénaga más cercanos
  const relief = maxWide - minWide;

  // forma del terreno
  let form, low = false, high = false;
  if (s0.pct > 30) form = 'Ladera empinada';
  else if (tpi5 > 40 || (tpi1 > 15 && s0.pct > 4)) { form = 'Loma o cerro (tierra alta)'; high = true; }
  else if (hand < 6 && slopeArea < 3) { form = 'Vega o llanura inundable (tierra baja)'; low = true; }
  else if (tpi5 < -20 || tpi1 < -8) { form = 'Valle o hondonada (tierra baja)'; low = true; }
  else if (slopeArea < 3 && relief < 40) form = 'Planicie';
  else if (s0.pct > 12) form = 'Ladera';
  else form = 'Terreno ondulado';

  // exposición del terreno a inundación (0 muy baja … 3 alta), sólo por relieve
  let floodExposure = 0;
  if (hand < 3 && slopeArea < 5) floodExposure = 3;
  else if (hand < 8 && slopeArea < 5) floodExposure = 2;
  else if (hand < 20 && tpi1 < 0) floodExposure = 1;

  // refugio: el punto más alto a 1–2,5 km (para mover el ganado en una creciente)
  const cands = [...r1.map((p, k) => ({ ...p, z: z1[k] })), ...r2.map((p, k) => ({ ...p, z: z2[k] }))].filter((p) => p.z != null);
  const best = cands.reduce((a, b) => (b.z > a.z ? b : a), cands[0]);
  const refuge = best && best.z - elev >= 5 ? { lat: best.lat, lng: best.lng, km: best.r / 1000, dir: dirName(best.az), dz: best.z - elev } : null;

  const out = {
    elev, slope: s0.pct, slopeArea, aspect: dirName(s0.az), tpi1, tpi5, hand, relief,
    minWide, maxWide, form, low, high, floodExposure, refuge,
  };
  cache.set(key, out);
  return out;
}

export const EXPOSURE_TEXT = ['muy baja', 'baja', 'media', 'alta'];
