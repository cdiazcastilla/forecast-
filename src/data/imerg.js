// Lluvia observada por satélite: NASA GPM IMERG (Early Run, cada 30 min, ~0.1°), servida por NASA GIBS.
//
// GIBS entrega la capa como imagen coloreada. Con la paleta oficial de la capa (colormap XML)
// convertimos cada píxel de vuelta a mm/h, así que tenemos valores numéricos en el navegador
// sin backend ni cuentas. Luego repintamos los píxeles con la rampa azul de la app.

import { rainColorRGBA } from '../ui/colors.js';

const WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi';
const COLORMAPS = 'https://gibs.earthdata.nasa.gov/colormaps/v1.3/';
const LAYERS = ['IMERG_Precipitation_Rate', 'IMERG_Precipitation_Rate_30min'];
const W = 2880, H = 1440; // 0.125° por píxel, cubre todo el globo

let layer = null;      // nombre de capa que funcionó
let colormap = null;   // Map "r,g,b" -> mm/h
const frames = new Map(); // iso -> Promise<frame>

const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const iso = (d) => d.toISOString().slice(0, 19) + 'Z';

function url(lyr, time) {
  return `${WMS}?${qs({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: lyr, STYLES: '', FORMAT: 'image/png',
    TRANSPARENT: 'true', CRS: 'EPSG:4326', BBOX: '-90,-180,90,180', WIDTH: W, HEIGHT: H, TIME: iso(time),
  })}`;
}

/** Lee la paleta oficial de GIBS: cada color corresponde a un intervalo de mm/h. */
async function loadColormap(lyr) {
  const txt = await fetch(`${COLORMAPS}${lyr}.xml`).then((r) => { if (!r.ok) throw new Error('colormap'); return r.text(); });
  const doc = new DOMParser().parseFromString(txt, 'application/xml');
  const map = new Map();
  for (const e of doc.querySelectorAll('ColorMapEntry')) {
    if (e.getAttribute('transparent') === 'true' || e.getAttribute('nodata') === 'true') continue;
    const rgb = e.getAttribute('rgb');
    const val = e.getAttribute('value') || '';
    const nums = (val.match(/-?\d+(\.\d+)?(e-?\d+)?/gi) || []).map(Number).filter((n) => Number.isFinite(n));
    if (!rgb || !nums.length) continue;
    // intervalo [a,b) -> punto medio; extremo abierto -> el límite
    const v = nums.length >= 2 ? (nums[0] + nums[1]) / 2 : nums[0];
    map.set(rgb.replace(/\s/g, ''), v);
  }
  if (map.size < 5) throw new Error('colormap vacío');
  return map;
}

function lookup(r, g, b) {
  const k = `${r},${g},${b}`;
  let v = colormap.get(k);
  if (v !== undefined) return v;
  // color intermedio (suavizado): el más parecido de la paleta
  let best = Infinity;
  for (const [key, val] of colormap) {
    const [R, G, B] = key.split(',').map(Number);
    const d = (R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2;
    if (d < best) { best = d; v = val; }
  }
  colormap.set(k, v);
  return v;
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('imagen'));
    img.src = src;
  });
}

/** Descarga un fotograma y lo convierte en {canvas repintado, valores mm/h, nº píxeles con dato}. */
async function buildFrame(lyr, time) {
  const img = await loadImage(url(lyr, time));
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H);
  const px = data.data;
  const values = new Float32Array(W * H);
  let wet = 0;
  for (let i = 0, p = 0; p < px.length; i++, p += 4) {
    if (px[p + 3] < 8) { px[p + 3] = 0; continue; }
    const v = colormap ? lookup(px[p], px[p + 1], px[p + 2]) : 1;
    values[i] = v;
    wet++;
    if (colormap) {
      const c = rainColorRGBA(v);
      px[p] = c[0]; px[p + 1] = c[1]; px[p + 2] = c[2]; px[p + 3] = Math.round(c[3] * 255);
    }
  }
  ctx.putImageData(data, 0, 0);
  return { time, canvas, values, wet, decoded: !!colormap };
}

/** Hora del fotograma más reciente probable (IMERG Early llega con ~4 h de retraso). */
function candidateTimes() {
  const t = new Date(Date.now() - 4 * 3600e3);
  t.setUTCMinutes(t.getUTCMinutes() < 30 ? 0 : 30, 0, 0);
  return Array.from({ length: 8 }, (_, k) => new Date(t.getTime() - k * 30 * 60e3));
}

/** Encuentra el último fotograma disponible. Devuelve el fotograma o lanza error. */
export async function latestFrame() {
  for (const lyr of layer ? [layer] : LAYERS) {
    if (!colormap) colormap = await loadColormap(lyr).catch(() => null);
    for (const t of candidateTimes()) {
      try {
        const f = await buildFrame(lyr, t);
        if (f.wet > 500) { layer = lyr; frames.set(iso(t), Promise.resolve(f)); return f; }
      } catch (e) {
        if (String(e.message) === 'imagen') break; // capa inexistente: probar la siguiente
        throw e; // p. ej. canvas bloqueado por CORS
      }
    }
    if (!layer) colormap = null;
  }
  throw new Error('IMERG no disponible');
}

/** Fotograma k horas antes del último (para la animación de 24 h). */
export function frameAt(latest, hoursBack) {
  const t = new Date(latest.time.getTime() - hoursBack * 3600e3);
  const key = iso(t);
  if (!frames.has(key)) {
    const p = buildFrame(layer, t);
    p.catch(() => frames.delete(key));
    frames.set(key, p);
  }
  return frames.get(key);
}

/** mm/h en un punto (máximo en un radio de ~1 píxel para no perder celdas convectivas pequeñas). */
export function valueAt(frame, lat, lng, radius = 1) {
  if (!frame?.decoded) return null;
  const x0 = Math.floor(((lng + 180) / 360) * W), y0 = Math.floor(((90 - lat) / 180) * H);
  let m = 0;
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
    const x = (x0 + dx + W) % W, y = Math.min(H - 1, Math.max(0, y0 + dy));
    m = Math.max(m, frame.values[y * W + x]);
  }
  return m;
}

/** Media de mm/h en una celda (para las columnas del mapa regional). */
export function cellMean(frame, lat, lng, halfDeg) {
  if (!frame?.decoded) return null;
  const r = Math.max(1, Math.round((halfDeg / 180) * H));
  const x0 = Math.floor(((lng + 180) / 360) * W), y0 = Math.floor(((90 - lat) / 180) * H);
  let s = 0, n = 0, mx = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const v = frame.values[Math.min(H - 1, Math.max(0, y0 + dy)) * W + ((x0 + dx + W) % W)];
    s += v; n++; mx = Math.max(mx, v);
  }
  return { mean: s / n, max: mx };
}
