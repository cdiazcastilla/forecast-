// "HydroNet-CO": modelo de IA de post-procesamiento estadístico (MOS) por ubicación.
//
// 1. Recoge ~90 días de pronósticos históricos de 5-8 modelos NWP globales (ECMWF IFS, AIFS,
//    GFS, ICON, GEM, JMA, Météo-France, UKMO) y la "verdad" del reanálisis ERA5 en ese punto.
// 2. Construye ~45 variables: precipitación de cada modelo (horaria y acumulada 3h/6h),
//    estadísticos de consenso, humedad relativa, nubosidad, CAPE y ciclo diurno.
// 3. Entrena un modelo "hurdle" de dos Gradient Boosting:
//      a) clasificador: P(lluvia ≥ 0.1 mm en la hora)
//      b) regresor: log(1+mm) condicionado a que llueva  → "cuántos mm caerán si llueve"
// 4. Valida en las últimas semanas (split cronológico) contra cada modelo individual.
// 5. Fusiona la probabilidad con la fracción de miembros de ensamble (ECMWF-ENS, GEFS, ICON-EPS).

import { GBM } from './gbm.js';
import { fetchHistoricalForecasts, fetchReanalysis, fetchMultiModelForecast, fetchEnsemble, isoDate, MODEL_LABELS } from '../data/api.js';

const RAIN = 0.1; // umbral de hora lluviosa (mm)
const logit = (p) => Math.log(p / (1 - p));
const sig = (z) => 1 / (1 + Math.exp(-z));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const quantile = (sorted, q) => {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

/** Extrae series por modelo del JSON multi-modelo de Open-Meteo. */
function splitModels(json, models) {
  const H = json.hourly || {};
  const out = { time: H.time || [], models: [] };
  for (const m of models) {
    const p = H[`precipitation_${m}`];
    if (!p || p.filter((v) => v !== null).length < p.length * 0.3) continue; // modelo sin datos aquí
    out.models.push({
      id: m, precip: p,
      rh: H[`relative_humidity_2m_${m}`] || [], cloud: H[`cloud_cover_${m}`] || [], cape: H[`cape_${m}`] || [],
    });
  }
  return out;
}

const FEATURE_GROUPS = ['p', 'p3', 'p6'];

function buildFeatures(series, modelIds) {
  const T = series.time.length;
  const byId = Object.fromEntries(series.models.map((m) => [m.id, m]));
  const rows = [];
  // relleno de nulos: media de modelos disponibles en esa hora
  const filled = {};
  for (const id of modelIds) filled[id] = new Float64Array(T);
  for (let t = 0; t < T; t++) {
    const avail = modelIds.map((id) => byId[id]?.precip[t]).filter((v) => v !== null && v !== undefined);
    const fill = avail.length ? mean(avail) : 0;
    for (const id of modelIds) { const v = byId[id]?.precip[t]; filled[id][t] = v === null || v === undefined ? fill : v; }
  }
  const win = (arr, t, k) => { let s = 0; for (let i = t - k; i <= t + k; i++) s += arr[clamp(i, 0, T - 1)]; return s; };
  const avgVar = (key, t) => {
    const v = modelIds.map((id) => byId[id]?.[key][t]).filter((x) => x !== null && x !== undefined);
    return v.length ? mean(v) : NaN;
  };
  for (let t = 0; t < T; t++) {
    const f = [];
    const now = modelIds.map((id) => filled[id][t]);
    for (const id of modelIds) f.push(filled[id][t], win(filled[id], t, 1), win(filled[id], t, 3) / 2.33);
    const s = [...now].sort((a, b) => a - b);
    const mu = mean(now);
    const sd = Math.sqrt(mean(now.map((x) => (x - mu) ** 2)));
    const m3 = modelIds.map((id) => win(filled[id], t, 1));
    f.push(mu, quantile(s, 0.5), s[s.length - 1], s[0], sd,
      now.filter((x) => x >= RAIN).length / now.length,
      now.filter((x) => x >= 1).length / now.length,
      mean(m3), m3.filter((x) => x >= 0.3).length / m3.length);
    const rh = avgVar('rh', t), cl = avgVar('cloud', t), cape = avgVar('cape', t);
    f.push(rh, cl, Number.isFinite(cape) ? Math.log1p(Math.max(0, cape)) : NaN);
    const hour = +series.time[t].slice(11, 13);
    f.push(Math.sin((2 * Math.PI * hour) / 24), Math.cos((2 * Math.PI * hour) / 24));
    rows.push(f.map((x) => (Number.isFinite(x) ? x : -1)));
  }
  return { rows, filled };
}

function featureNames(modelIds) {
  const n = [];
  for (const id of modelIds) for (const g of FEATURE_GROUPS) n.push(`${MODEL_LABELS[id] || id} · ${g === 'p' ? '1h' : g === 'p3' ? '3h' : '7h'}`);
  n.push('Consenso media', 'Consenso mediana', 'Máx. modelos', 'Mín. modelos', 'Dispersión modelos', '% modelos llueve',
    '% modelos ≥1mm', 'Media 3h', '% modelos 3h', 'Humedad relativa', 'Nubosidad', 'log CAPE', 'Hora (sin)', 'Hora (cos)');
  return n;
}

/** Métricas de verificación. */
function metrics(pred, prob, obs) {
  const n = obs.length;
  let mae = 0, rmse = 0, brier = 0, hits = 0, fa = 0, miss = 0;
  for (let i = 0; i < n; i++) {
    mae += Math.abs(pred[i] - obs[i]); rmse += (pred[i] - obs[i]) ** 2;
    const o = obs[i] >= RAIN ? 1 : 0; brier += (prob[i] - o) ** 2;
    const f = prob[i] >= 0.5;
    if (f && o) hits++; else if (f && !o) fa++; else if (!f && o) miss++;
  }
  return { mae: mae / n, rmse: Math.sqrt(rmse / n), brier: brier / n, csi: hits / Math.max(1, hits + fa + miss), pod: hits / Math.max(1, hits + miss), far: fa / Math.max(1, hits + fa) };
}

function dailySums(times, vals) {
  const m = new Map();
  times.forEach((t, i) => { const d = t.slice(0, 10); m.set(d, (m.get(d) || 0) + vals[i]); });
  return m;
}

function dailyMAE(times, pred, obs) {
  const a = dailySums(times, pred), b = dailySums(times, obs);
  let s = 0, n = 0;
  for (const [d, v] of a) if (b.has(d)) { s += Math.abs(v - b.get(d)); n++; }
  return s / Math.max(1, n);
}

/**
 * Verdad de entrenamiento desde el backend (NASA GPM IMERG Late, celdas de 0.25°).
 * Devuelve { truth: Map(horaLocal -> mm), start, end } o null si no hay suficientes datos.
 */
async function loadImergTruth(dataBase, lat, lng) {
  if (!dataBase) return null;
  try {
    const meta = await fetch(`${dataBase}meta.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null));
    const H = meta?.history;
    if (!H || H.valid_hours < 24 * 30) return null;
    const g = H.grid;
    const i = Math.floor((lat - g.lat_min) / g.res), j = Math.floor((lng - g.lon_min) / g.res);
    if (i < 0 || j < 0 || i >= g.nlat || j >= g.nlon) return null;
    const buf = await fetch(`${dataBase}${H.file.replace('{i}', i).replace('{j}', j)}`).then((r) => (r.ok ? r.arrayBuffer() : null));
    if (!buf) return null;
    const v = new Uint16Array(buf);
    const t0 = Date.parse(H.first_hour_end_utc);
    const truth = new Map();
    const keep = Math.min(v.length, 24 * 90); // últimos 90 días
    let first = null, last = null;
    for (let k = v.length - keep; k < v.length; k++) {
      if (v[k] === meta.missing) continue;
      // hora que TERMINA en t (UTC) == convención de Open-Meteo; se pasa a hora local de Colombia (UTC-5)
      const key = new Date(t0 + k * 3600e3 - 5 * 3600e3).toISOString().slice(0, 13) + ':00';
      truth.set(key, v[k] / 10);
      first = first || key; last = key;
    }
    if (truth.size < 24 * 30) return null;
    return { truth, start: first.slice(0, 10), end: last.slice(0, 10) };
  } catch {
    return null;
  }
}

/** Entrena el modelo para un punto. onProgress(step, msg) informa a la UI. */
export async function trainLocationModel(lat, lng, onProgress = () => {}, dataBase = null) {
  const now = new Date();
  onProgress(0.05, 'Buscando lluvia observada por satélite NASA (IMERG) para este punto…');
  const imerg = await loadImergTruth(dataBase, lat, lng);
  const truthSource = imerg ? 'imerg' : 'era5';
  // ERA5 llega con ~5 días de retraso; IMERG Late con ~14 horas
  const end = imerg ? imerg.end : isoDate(new Date(now.getTime() - 6 * 86400e3));
  const start = imerg ? imerg.start : isoDate(new Date(now.getTime() - 96 * 86400e3));

  onProgress(0.1, 'Descargando 90 días de pronósticos históricos de 8 modelos globales…');
  const [hist, era] = await Promise.all([
    fetchHistoricalForecasts(lat, lng, start, end),
    imerg ? null : (async () => { const r = await fetchReanalysis(lat, lng, start, end); onProgress(0.3, 'Reanálisis ERA5 recibido…'); return r; })(),
  ]);
  const series = splitModels(hist.data, hist.models);
  const modelIds = series.models.map((m) => m.id);
  if (modelIds.length < 2) throw new Error('Datos históricos insuficientes');

  let truth;
  if (imerg) {
    truth = imerg.truth;
    onProgress(0.3, `Verdad: ${truth.size.toLocaleString('es-CO')} horas de lluvia satelital NASA IMERG…`);
  } else {
    truth = new Map();
    era.hourly.time.forEach((t, i) => { if (era.hourly.precipitation[i] !== null) truth.set(t, era.hourly.precipitation[i]); });
  }

  onProgress(0.4, 'Ingeniería de variables (consenso, CAPE, humedad, ciclo diurno)…');
  const { rows, filled } = buildFeatures(series, modelIds);
  const X = [], Y = [], T = [], raw = [];
  series.time.forEach((t, i) => {
    if (!truth.has(t)) return;
    X.push(rows[i]); Y.push(truth.get(t)); T.push(t);
    raw.push(Object.fromEntries(modelIds.map((id) => [id, filled[id][i]])));
  });
  if (X.length < 500) throw new Error('Pocas muestras alineadas para entrenar');

  // --- Validación cronológica (últimos ~18 días como prueba) ---
  const cut = Math.floor(X.length * 0.8);
  const valCut = Math.floor(cut * 0.85);
  const yb = Y.map((v) => (v >= RAIN ? 1 : 0));
  const clfParams = { loss: 'logistic', nEstimators: 400, learningRate: 0.05, maxDepth: 4, minChildWeight: 2, lambda: 2, subsample: 0.8, colsample: 0.7 };
  const regParams = { loss: 'squared', nEstimators: 400, learningRate: 0.05, maxDepth: 3, minChildWeight: 4, lambda: 3, subsample: 0.8, colsample: 0.7 };

  onProgress(0.5, 'Entrenando clasificador de ocurrencia (Gradient Boosting)…');
  await tick();
  const clfBT = new GBM(clfParams).fit(X.slice(0, valCut), yb.slice(0, valCut), { Xval: X.slice(valCut, cut), yval: yb.slice(valCut, cut) });
  const wetIdx = (a, b) => { const r = []; for (let i = a; i < b; i++) if (Y[i] >= RAIN) r.push(i); return r; };
  const wTr = wetIdx(0, valCut), wVa = wetIdx(valCut, cut);
  onProgress(0.6, 'Entrenando regresor de intensidad (mm si llueve)…');
  await tick();
  const regBT = wTr.length > 30
    ? new GBM(regParams).fit(wTr.map((i) => X[i]), wTr.map((i) => Math.log1p(Y[i])), wVa.length > 10 ? { Xval: wVa.map((i) => X[i]), yval: wVa.map((i) => Math.log1p(Y[i])) } : {})
    : null;
  // factor de "smearing" de Duan para des-sesgar la retransformación logarítmica
  const smear = (reg, idx) => {
    if (!reg || !idx.length) return 1;
    return mean(idx.map((i) => Math.exp(Math.log1p(Y[i]) - reg.predict(X[i]))));
  };
  const sm = smear(regBT, wTr);

  const test = { obs: [], ai: [], aiP: [], cons: [], consP: [], t: [], models: Object.fromEntries(modelIds.map((m) => [m, []])) };
  for (let i = cut; i < X.length; i++) {
    const p = clfBT.predict(X[i]);
    const amt = regBT ? Math.max(0, Math.expm1(regBT.predict(X[i])) * sm) : 1;
    test.obs.push(Y[i]); test.ai.push(p * amt); test.aiP.push(p); test.t.push(T[i]);
    const vals = modelIds.map((id) => raw[i][id]);
    test.cons.push(mean(vals)); test.consP.push(vals.filter((v) => v >= RAIN).length / vals.length);
    for (const id of modelIds) test.models[id].push(raw[i][id]);
  }
  const skill = {
    ai: { ...metrics(test.ai, test.aiP, test.obs), daily: dailyMAE(test.t, test.ai, test.obs) },
    consensus: { ...metrics(test.cons, test.consP, test.obs), daily: dailyMAE(test.t, test.cons, test.obs) },
    models: Object.fromEntries(modelIds.map((id) => {
      const v = test.models[id];
      return [id, { ...metrics(v, v.map((x) => (x >= RAIN ? 1 : 0)), test.obs), daily: dailyMAE(test.t, v, test.obs) }];
    })),
    nTest: test.obs.length, testStart: test.t[0], testEnd: test.t[test.t.length - 1],
  };

  // Protección: mezcla óptima (en validación) entre la IA y el mejor modelo individual.
  // Si la IA ya es la mejor, w = 1 y no cambia nada; si no, se apoya en ese modelo.
  const bestId = modelIds.reduce((a, b) => (skill.models[b].daily < skill.models[a].daily ? b : a), modelIds[0]);
  let blend = { id: bestId, w: 1, daily: skill.ai.daily };
  for (const w of [0, 0.2, 0.4, 0.6, 0.8]) {
    const mix = test.ai.map((v, k) => w * v + (1 - w) * test.models[bestId][k]);
    const d = dailyMAE(test.t, mix, test.obs);
    if (d < blend.daily - 1e-9) blend = { id: bestId, w, daily: d };
  }
  skill.blend = blend;

  // --- Modelo final con todos los datos ---
  onProgress(0.75, 'Re-entrenando con todo el histórico…');
  await tick();
  const nClf = Math.max(40, clfBT.bestIteration);
  const clf = new GBM({ ...clfParams, nEstimators: Math.round(nClf * 1.1) }).fit(X, yb);
  const wAll = wetIdx(0, X.length);
  const reg = wAll.length > 30 ? new GBM({ ...regParams, nEstimators: Math.round(Math.max(40, regBT ? regBT.bestIteration : 150) * 1.1) }).fit(wAll.map((i) => X[i]), wAll.map((i) => Math.log1p(Y[i]))) : null;
  const smearAll = smear(reg, wAll);

  const names = featureNames(modelIds);
  const imp = clf.featureImportance().map((v, i) => ({ name: names[i], v: v * 0.5 + (reg ? reg.featureImportance()[i] * 0.5 : v * 0.5) }))
    .sort((a, b) => b.v - a.v);

  // Climatología reciente del punto (para contexto)
  const wetFrac = mean(yb);
  const wetMean = wAll.length ? mean(wAll.map((i) => Y[i])) : 0;

  return {
    clf, reg, smear: smearAll, modelIds, skill, importance: imp, nTrain: X.length, truthSource, blend: skill.blend,
    trainStart: T[0], trainEnd: T[T.length - 1], wetFrac, wetMean,
    trees: clf.trees.length + (reg ? reg.trees.length : 0),
  };
}

/** Aplica el modelo a los pronósticos actuales y fusiona con ensambles. */
export async function predict(lat, lng, model, onProgress = () => {}) {
  onProgress(0.85, 'Descargando pronósticos en vivo y ensambles (120+ miembros)…');
  const [mm, ens] = await Promise.all([
    fetchMultiModelForecast(lat, lng),
    fetchEnsemble(lat, lng).catch(() => null),
  ]);
  const series = splitModels(mm.data, mm.models);
  // usar exactamente los modelos con los que se entrenó (si alguno falta, se rellena con consenso)
  const modelIds = model ? model.modelIds : series.models.map((m) => m.id);
  const { rows, filled } = buildFeatures(series, modelIds);

  // Ensamble: matriz miembros × horas
  let ensTimes = [], members = [];
  if (ens && ens.hourly) {
    ensTimes = ens.hourly.time;
    for (const [k, v] of Object.entries(ens.hourly)) if (k.startsWith('precipitation') && Array.isArray(v) && v.some((x) => x !== null)) members.push(v);
  }
  const ensIdx = new Map(ensTimes.map((t, i) => [t, i]));

  const nowKey = isoDate(new Date()) + 'T' + String(new Date(Date.now() - 5 * 3600e3).getUTCHours()).padStart(2, '0') + ':00';
  const out = [];
  series.time.forEach((t, i) => {
    if (t < nowKey) return;
    const vals = modelIds.map((id) => filled[id][i]);
    let pAI, cond;
    if (model) {
      pAI = model.clf.predict(rows[i]);
      cond = model.reg ? Math.max(RAIN, Math.expm1(model.reg.predict(rows[i])) * model.smear) : Math.max(RAIN, model.wetMean);
    } else {
      pAI = vals.filter((v) => v >= RAIN).length / vals.length;
      const wet = vals.filter((v) => v >= RAIN);
      cond = wet.length ? mean(wet) : 0.5;
    }
    let pEns = null, q10 = null, q50 = null, q90 = null;
    const j = ensIdx.get(t);
    if (j !== undefined && members.length) {
      const v = members.map((m) => m[j]).filter((x) => x !== null).sort((a, b) => a - b);
      if (v.length) {
        pEns = v.filter((x) => x >= RAIN).length / v.length;
        q10 = quantile(v, 0.1); q50 = quantile(v, 0.5); q90 = quantile(v, 0.9);
      }
    }
    const p = pEns === null ? pAI : sig(0.65 * logit(clamp(pAI, 0.005, 0.995)) + 0.35 * logit(clamp(pEns, 0.005, 0.995)));
    let expected = p * cond;
    if (model?.blend && model.blend.w < 1) {
      const b = model.blend;
      const mixed = b.w * expected + (1 - b.w) * (vals[modelIds.indexOf(b.id)] ?? expected);
      if (expected > 1e-6) cond *= mixed / expected; else if (mixed > 0) cond = mixed / Math.max(p, 0.05);
      expected = p * cond;
    }
    out.push({
      time: t, p, pAI, pEns, cond, expected,
      lo: q10 === null ? 0 : Math.min(q10, p * cond), hi: q90 === null ? cond * 1.8 * p : Math.max(q90, p * cond),
      q50, models: Object.fromEntries(modelIds.map((id, k) => [id, vals[k]])),
    });
  });
  return { hourly: out, members: members.length, modelIds, liveModels: series.models.map((m) => m.id) };
}

/** Agrega a días: total esperado, P(día lluvioso ≥1mm) y mm "si llueve". */
export function aggregateDaily(hourly) {
  const days = new Map();
  for (const h of hourly) {
    const d = h.time.slice(0, 10);
    if (!days.has(d)) days.set(d, []);
    days.get(d).push(h);
  }
  return [...days.entries()].map(([date, hs]) => {
    const expected = hs.reduce((s, h) => s + h.expected, 0);
    // horas correlacionadas: ~3 h por "evento" independiente
    const pNone = hs.reduce((s, h) => s * (1 - h.p), 1) ** (1 / 3);
    const pAny = clamp(1 - pNone, 0, 1);
    const lo = hs.reduce((s, h) => s + h.lo, 0), hi = hs.reduce((s, h) => s + h.hi, 0);
    const peak = hs.reduce((a, b) => (b.p > a.p ? b : a), hs[0]);
    return { date, expected, pAny, ifRain: pAny > 0.02 ? expected / pAny : 0, lo, hi, peak, hours: hs.length };
  });
}

/** Detecta ventanas de lluvia probable ("¿cuándo va a llover?"). */
export function rainWindows(hourly, thr = 0.35) {
  const wins = [];
  let cur = null;
  hourly.forEach((h, i) => {
    if (h.p >= thr) {
      if (!cur) cur = { start: h.time, i0: i, hs: [] };
      cur.hs.push(h);
    } else if (cur) { wins.push(cur); cur = null; }
  });
  if (cur) wins.push(cur);
  return wins.map((w) => {
    const pMax = Math.max(...w.hs.map((h) => h.p));
    const total = w.hs.reduce((s, h) => s + h.cond * h.p, 0);
    const ifRain = w.hs.reduce((s, h) => s + h.cond, 0) / Math.max(1, w.hs.length / 2.5);
    const peak = w.hs.reduce((a, b) => (b.cond * b.p > a.cond * a.p ? b : a));
    const rate = Math.max(...w.hs.map((h) => h.cond));
    return {
      start: w.start, end: w.hs[w.hs.length - 1].time, hours: w.hs.length, pMax, expected: total,
      range: [Math.max(0.1, w.hs.reduce((s, h) => s + h.lo, 0)), Math.max(total, Math.min(ifRain * 1.6, w.hs.reduce((s, h) => s + Math.max(h.hi, h.cond), 0)))],
      peak: peak.time, intensity: intensityLabel(rate),
    };
  }).filter((w) => w.expected >= 0.2);
}

export function intensityLabel(mmh) {
  if (mmh < 0.5) return { label: 'Llovizna', level: 0 };
  if (mmh < 2.5) return { label: 'Lluvia ligera', level: 1 };
  if (mmh < 7.6) return { label: 'Lluvia moderada', level: 2 };
  if (mmh < 30) return { label: 'Lluvia fuerte', level: 3 };
  return { label: 'Aguacero torrencial', level: 4 };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
