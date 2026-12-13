// Riesgo de sequía agrícola de un punto para los próximos meses, y riesgo por cultivo según el mes de siembra.
//
// Método (orientativo, escala mensual):
// · Demanda de agua: evapotranspiración de referencia mensual (Hargreaves con las máximas y mínimas normales
//   del lugar y la radiación según latitud), ajustada con la evapotranspiración pronosticada de los próximos 16 días.
// · Oferta: lluvia esperada mes a mes según cada escenario del pronóstico estacional (más allá de su alcance,
//   la lluvia normal del mes).
// · Balance del suelo (Thornthwaite-Mather): reserva útil según la textura del suelo; arranca con la humedad
//   del suelo de hoy. Índice de satisfacción hídrica = agua que la planta logra usar / agua que necesita.
// · Riesgo: alto si la planta obtiene menos de la mitad del agua que necesita; medio 50–70 %; bajo 70–85 %.
// Supone cultivo de secano (sin riego). No sustituye los boletines oficiales.

const MESES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const RISK = [
  { key: 'sin', name: 'Sin riesgo', short: 'sin', cls: 'ok' },
  { key: 'bajo', name: 'Riesgo bajo', short: 'bajo', cls: 'low' },
  { key: 'medio', name: 'Riesgo medio', short: 'medio', cls: 'mid' },
  { key: 'alto', name: 'Riesgo alto', short: 'alto', cls: 'high' },
];
export const riskOf = (r) => (r >= 0.85 ? 0 : r >= 0.7 ? 1 : r >= 0.5 ? 2 : 3);

// Demanda de agua por cultivo (coeficiente de cultivo por mes desde la siembra).
// Anuales: ciclo completo; sens = mes más sensible (floración / llenado), pesa el doble.
// Perennes: se evalúa el establecimiento (3 primeros meses tras sembrar).
// tol = tolerancia a la sequía (0 normal … 0,15 alta).
const CYCLE = {
  maiz: { kc: [0.5, 0.9, 1.15, 0.8], sens: 2 },
  arroz: { kc: [1.05, 1.1, 1.2, 0.9], sens: 2 },
  frijol: { kc: [0.5, 1.0, 0.8], sens: 1 },
  papa: { kc: [0.5, 0.8, 1.1, 1.1, 0.75], sens: 2 },
  yuca: { kc: [0.4, 0.6, 0.8, 0.9, 0.9, 0.9], sens: 1, tol: 0.12 },
  tomate: { kc: [0.6, 0.9, 1.15, 0.8], sens: 2 },
  soya: { kc: [0.5, 0.9, 1.15, 0.6], sens: 2 },
  girasol: { kc: [0.4, 0.8, 1.1, 0.6], sens: 2, tol: 0.05 },
  trigo: { kc: [0.4, 0.7, 1.15, 1.1, 0.4], sens: 2 },
  cebada: { kc: [0.4, 0.7, 1.15, 1.1, 0.4], sens: 2 },
  colza: { kc: [0.4, 0.7, 1.0, 1.1, 0.9, 0.4], sens: 3 },
  cana: { kc: [0.5, 0.8, 1.0], perennial: true },
  pina: { kc: [0.4, 0.4, 0.5], perennial: true, tol: 0.15 },
  mango: { kc: [0.5, 0.6, 0.7], perennial: true, tol: 0.1 },
  olivo: { kc: [0.5, 0.55, 0.6], perennial: true, tol: 0.15 },
  vid: { kc: [0.4, 0.5, 0.6], perennial: true, tol: 0.1 },
};
const PERENNIAL = { kc: [0.5, 0.6, 0.7], perennial: true };
export const cropCycle = (id) => CYCLE[id] || PERENNIAL;

// ---------- evapotranspiración de referencia ----------
function raMm(lat, m) {
  const J = Math.round(30.4 * m + 15);
  const dr = 1 + 0.033 * Math.cos((2 * Math.PI * J) / 365);
  const d = 0.409 * Math.sin((2 * Math.PI * J) / 365 - 1.39);
  const phi = (lat * Math.PI) / 180;
  const ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(d))));
  const Ra = ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.sin(ws));
  return 0.408 * Ra; // mm/día
}
const DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** ET0 de cada mes (mm/mes) y diaria (mm/día). */
export function et0Normals(clim, lat) {
  return DAYS.map((nd, m) => {
    const tx = clim.monthlyTmax?.[m] ?? (clim.temp + 5), tn = clim.monthlyTmin?.[m] ?? (clim.temp - 5);
    const day = 0.0023 * ((tx + tn) / 2 + 17.8) * Math.sqrt(Math.max(1, tx - tn)) * raMm(lat, m);
    return Math.max(0.5, day) * nd;
  });
}

// ---------- lluvia mensual por escenario ----------
/** Próximos n meses: { y, m, key, normal, members[], fromForecast } (el mes en curso no entra). */
export function monthlyScenarios(sea, monthlyNormal, local, n = 9) {
  let y = local.getUTCFullYear(), m = local.getUTCMonth();
  const out = [];
  const nMem = sea?.members?.length || 0;
  for (let k = 0; k < n; k++) {
    m += 1; if (m > 11) { m = 0; y += 1; }
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    const normal = monthlyNormal[m];
    let members = null;
    if (nMem) {
      const idx = sea.time.map((t, i) => (t.startsWith(key) ? i : -1)).filter((i) => i >= 0);
      const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      if (idx.length >= dim * 0.8) {
        members = sea.members.map((v) => {
          const vals = idx.map((i) => v[i]).filter((x) => x != null);
          return vals.length ? (vals.reduce((a, b) => a + b, 0) * dim) / vals.length : null;
        }).filter((x) => x != null);
        if (!members.length) members = null;
      }
    }
    out.push({ y, m, key, normal, members, fromForecast: !!members });
  }
  return out;
}

// ---------- balance de agua ----------
function step(S, P, pet, awc) {
  const pe = P * 0.9; // parte de la lluvia escurre
  if (pe >= pet) { const S2 = Math.min(awc, S + pe - pet); return { S: S2, aet: pet }; }
  const S2 = S * Math.exp(-(pet - pe) / awc);
  return { S: S2, aet: pe + (S - S2) };
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

/**
 * clim: climatología (monthly, monthlyTmax/Tmin, temp) · sea: pronóstico estacional { time, members } o null
 * water: humedad del suelo hoy + 16 días (fetchSoilWater) o null · soil: perfil del suelo (fc, wp) o null
 * crops: ranking de cultivos (rankCrops) · local: fecha local del lugar
 */
export function analyzeDrought({ clim, sea, water, soil, lat, crops = [], local }) {
  const fc = soil?.fc ?? 0.3, wp = soil?.wp ?? 0.14;
  const AWC = Math.max(40, Math.min(200, (fc - wp) * 700)); // reserva útil en ~70 cm de raíces (mm)
  let et0 = et0Normals(clim, lat);
  const curM = local.getUTCMonth();
  // ajuste con la evapotranspiración pronosticada de los próximos días (corrige el sesgo de Hargreaves)
  let k = 1;
  if (water?.days?.length >= 7) {
    const v = water.days.map((d) => d.et0).filter((x) => x != null);
    if (v.length >= 7) k = Math.max(0.7, Math.min(1.3, mean(v) / (et0[curM] / DAYS[curM])));
  }
  et0 = et0.map((v) => v * k);

  // reserva de agua del suelo hoy (capa de raíces), y resto del mes en curso con el pronóstico diario
  const th = [water?.root, water?.deep].filter((x) => x != null);
  let frac = th.length ? (mean(th) - wp) / Math.max(0.03, fc - wp) : 0.5;
  frac = Math.max(0, Math.min(1, frac));
  const todayKey = local.toISOString().slice(0, 10);
  const monthKey = todayKey.slice(0, 7);
  let S0 = frac * AWC;
  const rest = (water?.days || []).filter((d) => d.date >= todayKey && d.date.startsWith(monthKey));
  for (const d of rest) S0 = step(S0, d.rain ?? 0, (d.et0 ?? et0[curM] / DAYS[curM]) * 0.6, AWC).S; // suelo con rastrojo o pasto
  const dimCur = new Date(Date.UTC(local.getUTCFullYear(), curM + 1, 0)).getUTCDate();
  const left = dimCur - local.getUTCDate() - rest.length;
  if (left > 0) S0 = step(S0, (clim.monthly[curM] / dimCur) * left, (et0[curM] / DAYS[curM]) * left * 0.6, AWC).S;

  const months = monthlyScenarios(sea, clim.monthly, local, 12);
  const nMem = Math.max(1, ...months.map((x) => x.members?.length || 0));
  const rainOf = (mi, j) => (months[mi].members ? months[mi].members[j % months[mi].members.length] : months[mi].normal);

  // ---- riesgo general (pasto / cultivo de referencia, Kc = 1) para los próximos 6 meses ----
  const runRef = (rain) => { let S = S0; return months.slice(0, 6).map((mo, i) => { const pet = et0[mo.m]; const r = step(S, rain(i), pet, AWC); S = r.S; return r.aet / pet; }); };
  const scen = Array.from({ length: nMem }, (_, j) => runRef((i) => rainOf(i, j)));
  const normalRun = runRef((i) => months[i].normal);
  const monthsOut = months.slice(0, 6).map((mo, i) => {
    const rs = scen.map((s) => s[i]);
    const r = median(rs);
    const rain = mo.members ? median(mo.members) : mo.normal;
    return {
      key: mo.key, m: mo.m, label: MESES_C[mo.m], long: MESES_L[mo.m], r, lv: riskOf(r), rNormal: normalRun[i], lvNormal: riskOf(normalRun[i]),
      rain, normal: mo.normal, et0: et0[mo.m], ratio: mo.normal > 5 ? rain / mo.normal : 1, fromForecast: mo.fromForecast,
      pHigh: rs.filter((x) => x < 0.5).length / rs.length,
    };
  });
  const tri = monthsOut.slice(0, 3);
  const rTri = mean(tri.map((x) => x.r)), rTriN = mean(tri.map((x) => x.rNormal));
  const lvTri = riskOf(rTri);
  const highMonths = monthsOut.filter((x) => x.lv === 3);
  const rainTri = tri.reduce((a, x) => a + x.rain, 0), normTri = tri.reduce((a, x) => a + x.normal, 0);

  // ---- riesgo por cultivo según el mes de siembra (6 opciones: próximos 6 meses) ----
  const sowOpts = months.slice(0, 6).map((x) => ({ key: x.key, m: x.m, label: MESES_C[x.m], long: MESES_L[x.m] }));
  const cropRisk = crops.map((c) => {
    const cy = cropCycle(c.id);
    const tol = cy.tol || 0;
    const byMonth = sowOpts.map((so, s) => {
      const vals = Array.from({ length: nMem }, (_, j) => {
        let S = S0;
        for (let i = 0; i < s; i++) S = step(S, rainOf(i, j), et0[months[i].m] * 0.6, AWC).S; // antes de sembrar
        let num = 0, den = 0;
        cy.kc.forEach((kc, t) => {
          const mi = s + t; const mo = months[Math.min(mi, months.length - 1)];
          const pet = et0[mo.m] * kc;
          const r = step(S, mi < months.length ? rainOf(mi, j) : mo.normal, pet, AWC); S = r.S;
          const w = kc * (cy.sens === t ? 2 : 1);
          num += w * Math.min(1, r.aet / pet + tol); den += w;
        });
        return num / den;
      });
      const r = median(vals);
      return { ...so, r, lv: riskOf(r) };
    });
    // el mes más próximo entre los de menor riesgo (empates de ±3 puntos)
    const top = Math.max(...byMonth.map((b) => b.r));
    const best = byMonth.find((b) => b.r >= top - 0.03);
    const span = cy.kc.length;
    return { id: c.id, name: c.name, emoji: c.emoji, score: c.score, perennial: !!cy.perennial, months: span, byMonth, best };
  });

  return {
    awc: Math.round(AWC), soilNow: frac, et0k: k, months: monthsOut, tri: { r: rTri, lv: lvTri, rNormal: rTriN, lvNormal: riskOf(rTriN), rain: rainTri, normal: normTri, from: tri[0]?.long, to: tri[tri.length - 1]?.long },
    highMonths: highMonths.map((x) => x.long), crops: cropRisk, sow: sowOpts, members: nMem, hasForecast: months.some((x) => x.fromForecast),
  };
}

/** Titular y explicación en palabras sencillas. */
export function droughtText(d) {
  const t = d.tri, R = RISK[t.lv];
  const range = t.from === t.to ? t.from : `${t.from} a ${t.to}`;
  const pct = t.normal > 5 ? Math.round((t.rain / t.normal - 1) * 100) : 0;
  const vsRain = !d.hasForecast ? 'Sin pronóstico estacional: se usó la lluvia normal de cada mes.'
    : pct <= -15 ? `Se espera ${Math.abs(pct)} % menos lluvia de lo normal en esos meses.`
      : pct >= 15 ? `Se espera ${pct} % más lluvia de lo normal en esos meses.` : 'La lluvia esperada es parecida a lo normal en esos meses.';
  let ctx = '';
  if (t.lv >= 2 && t.lvNormal >= 2) ctx = 'Es la temporada seca de este lugar: aun en un año normal falta agua para los cultivos sin riego.';
  else if (t.lv > t.lvNormal) ctx = 'Este año viene más seco que un año normal para esta época.';
  else if (t.lv < t.lvNormal) ctx = 'Este año viene mejor que un año normal para esta época.';
  const soil = d.soilNow < 0.3 ? 'El suelo ya está seco hoy.' : d.soilNow > 0.75 ? 'Hoy el suelo tiene buena reserva de agua.' : '';
  const tips = [];
  if (t.lv >= 2 || d.highMonths.length) {
    tips.push('Guarda agua ahora: reservorios, jagüeyes o tanques, y revisa bombas y mangueras.');
    tips.push('Prepara forraje de reserva (ensilaje, heno o caña) y ajusta la carga de animales por potrero.');
    tips.push('Cubre el suelo (rastrojo o mulch) y evita quemas: conserva la humedad y previene incendios.');
    tips.push('Si vas a sembrar sin riego, elige el mes marcado para cada cultivo en la tabla.');
  } else if (t.lv === 1) {
    tips.push('Aprovecha la humedad para sembrar, pero ten un plan de riego para las semanas secas.');
  } else {
    tips.push('Buen panorama de agua: es buen momento para sembrar cultivos de secano.');
  }
  return { title: `${R.name} de sequía de ${range}`, lines: [vsRain, ctx, soil].filter(Boolean), tips };
}
