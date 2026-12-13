// «Análisis del lugar»: atmósfera, suelo, subsuelo, relieve, ríos, cultivos y ganadería de un punto.
// Carga cada fuente por separado (si una falla, el resto se muestra igual) y arma recomendaciones.
import { analyzeTerrain, EXPOSURE_TEXT } from '../data/terrain.js';
import { analyzeRiver, RIVER_LEVELS, FARM_RISK } from '../data/rivers.js';
import { fetchSoilProfile, fetchSoilWater, fetchDeepWater, DRAINAGE_TEXT, phText, wetnessText } from '../data/soil.js';
import { rankCrops } from '../data/crops.js';
import { rankForages, heatStress, pastureOutlook, transhumance, THI_LEVELS } from '../data/livestock.js';
import { siteContext, mountChat } from './assistant.js';
import { droughtHTML } from './drought.js';
import { mountSimulator } from './simulator.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n0 = (v) => Math.round(v).toLocaleString('es');
const n1 = (v) => v.toLocaleString('es', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const fmtQ = (v) => (v == null ? '—' : v >= 100 ? n0(v) : v >= 10 ? n1(v) : v.toLocaleString('es', { maximumFractionDigits: 2 }));
const dayName = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' });
const km = (a, b) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;

// ---------- datos por lugar (con caché) ----------
const sites = new Map();
const keyOf = (l) => `${l.lat.toFixed(4)},${l.lng.toFixed(4)}`;
/** Arranca (o reutiliza) la carga de todas las fuentes del lugar. rain72 = lluvia pronosticada 72 h (mm) o null. */
export function getSite(loc, rain72 = null) {
  const k = keyOf(loc);
  if (sites.has(k)) return sites.get(k);
  const s = { loc };
  s.terrain = analyzeTerrain(loc.lat, loc.lng);
  s.soil = fetchSoilProfile(loc.lat, loc.lng);
  s.water = fetchSoilWater(loc.lat, loc.lng);
  s.deep = fetchDeepWater(loc.lat, loc.lng);
  s.river = s.terrain.catch(() => null).then((t) => analyzeRiver(loc.lat, loc.lng, { terrain: t, rain72 }));
  Object.values(s).forEach((p) => p?.catch?.(() => {})); // los errores se muestran donde se usan
  sites.set(k, s);
  if (sites.size > 30) sites.delete(sites.keys().next().value);
  return s;
}
const settle = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));

// ---------- tarjeta resumen del panel ----------
export async function renderSiteCard(el, site, { onOpen }) {
  const tile = (id, label) => `<button class="st-tile" data-tab="${id}"><small>${label}</small><b class="st-v">…</b><span class="st-s dim"></span></button>`;
  el.innerHTML = `<div class="st-grid">${tile('rios', '🌊 Inundación')}${tile('terreno', '⛰️ Terreno')}${tile('suelo', '🟤 Suelo')}${tile('suelo', '💧 Subsuelo')}</div>
    <button class="btn wide st-open">🔬 Abrir análisis completo · cultivos, ganado, ríos y suelo</button>`;
  const tiles = el.querySelectorAll('.st-tile');
  tiles.forEach((b) => (b.onclick = () => onOpen(b.dataset.tab)));
  el.querySelector('.st-open').onclick = () => onOpen('resumen');
  const set = (i, v, s, cls = '') => { const t = tiles[i]; t.querySelector('.st-v').textContent = v; t.querySelector('.st-s').textContent = s; t.dataset.cls = cls; };
  site.river.then((r) => set(0, FARM_RISK[r.farmRisk].name, `río: ${RIVER_LEVELS[r.riverLevel].name.toLowerCase()}`, FARM_RISK[r.farmRisk].cls))
    .catch(() => site.terrain.then((t) => set(0, `Exposición ${EXPOSURE_TEXT[t.floodExposure]}`, 'sin datos del río', ['ok', 'watch', 'warn', 'high'][t.floodExposure])).catch(() => set(0, '—', 'sin datos')));
  site.terrain.then((t) => set(1, t.form.replace(/ \(.*\)/, ''), `${n0(t.elev)} m · pendiente ${n0(t.slope)} %`, t.low ? 'watch' : '')).catch(() => set(1, '—', 'sin datos'));
  site.soil.then((s) => (s.none ? set(2, '—', 'agua, ciudad o roca') : set(2, s.texture, `pH ${n1(s.ph)} · ${phText(s.ph)}`, s.ph < 5 ? 'watch' : ''))).catch(() => set(2, '—', 'mapa de suelos sin respuesta'));
  site.deep.then((d) => set(3, wetnessText(d.deepRank).replace(' que lo normal', '').replace('normal para la época', 'normal'), '1–2,5 m vs. años previos', d.deepRank < 0.2 ? 'watch' : d.deepRank > 0.85 ? 'watch' : 'ok')).catch(() => set(3, '—', 'sin datos'));
}

// ---------- gráfica del río ----------
function riverChart(days, st) {
  if (!days.length) return '';
  const W = 680, H = 210, L = 44, R = 10, T = 10, B = 26;
  const vals = days.flatMap((d) => [d.max, d.p75, d.med, d.q]).filter((v) => v != null);
  const dataMax = Math.max(...vals, st.median);
  let yMax = dataMax * 1.15;
  for (const q of [st.q2, st.q5, st.q20]) if (q < dataMax * 1.8) yMax = Math.max(yMax, q * 1.08);
  const x = (i) => L + (i / Math.max(1, days.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - v / yMax) * (H - T - B);
  const path = (k) => days.map((d, i) => (d[k] == null ? null : `${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`)).filter(Boolean);
  const band = days.every((d) => d.p25 != null && d.p75 != null)
    ? `<path class="rc-band" d="M${days.map((d, i) => `${x(i)},${y(d.p75)}`).join('L')}L${[...days].reverse().map((d, j) => `${x(days.length - 1 - j)},${y(d.p25)}`).join('L')}Z"/>` : '';
  const line = (k, cls) => { const p = path(k); return p.length > 1 ? `<polyline class="${cls}" points="${p.join(' ')}"/>` : ''; };
  const thr = [['q2', 'Creciente de 2 años', 'rc-q2'], ['q5', '5 años', 'rc-q5'], ['q20', '20 años', 'rc-q20']]
    .filter(([k]) => st[k] < yMax).map(([k, lab, cls]) => `<line class="${cls}" x1="${L}" x2="${W - R}" y1="${y(st[k])}" y2="${y(st[k])}"/><text class="rc-tl" x="${W - R - 4}" y="${y(st[k]) - 3}" text-anchor="end">${lab}</text>`).join('');
  const ti = days.findIndex((d) => d.future);
  const today = ti > 0 ? `<line class="rc-today" x1="${x(ti)}" x2="${x(ti)}" y1="${T}" y2="${H - B}"/><text class="rc-tl" x="${x(ti) + 4}" y="${T + 10}">hoy</text>` : '';
  const ticks = [0, 0.5, 1].map((f) => `<text class="rc-ax" x="${L - 6}" y="${y(yMax * f * 0.92) + 3}" text-anchor="end">${fmtQ(yMax * f * 0.92)}</text>`).join('');
  const xt = days.map((d, i) => (i % 7 === 0 ? `<text class="rc-ax" x="${x(i)}" y="${H - 8}" text-anchor="middle">${dayName(d.date)}</text>` : '')).join('');
  return `<svg class="river-chart" viewBox="0 0 ${W} ${H}">
    <line class="rc-norm" x1="${L}" x2="${W - R}" y1="${y(st.median)}" y2="${y(st.median)}"/><text class="rc-tl" x="${L + 4}" y="${y(st.median) - 3}">caudal normal</text>
    ${band}${thr}${line('max', 'rc-max')}${line('med', 'rc-med')}${today}${ticks}${xt}</svg>
    <div class="rc-leg"><span><i class="l-med"></i>pronóstico (mediana)</span><span><i class="l-band"></i>50 % de los escenarios</span><span><i class="l-max"></i>escenario más alto</span><span class="dim">m³/s</span></div>`;
}

// ---------- modal ----------
const TABS = [
  ['resumen', '📋 Resumen'], ['rios', '🌊 Ríos e inundación'], ['terreno', '⛰️ Terreno'],
  ['suelo', '🟤 Suelo y subsuelo'], ['cultivos', '🌱 Cultivos'], ['sequia', '☀️ Sequía'], ['ganado', '🐄 Ganadería'], ['asistente', '🤖 Asistente IA'], ['fotos', '📸 Simular mejoras'],
];
const QUESTIONS = [
  ['cultivos', '🌱 ¿Qué puedo sembrar aquí?'], ['sequia', '☀️ ¿Viene sequía? ¿Cuándo sembrar?'], ['ganado', '🐄 Tengo ganado: ¿cómo están mis tierras?'],
  ['rios', '🌊 ¿Se puede desbordar el río?'], ['suelo', '💧 ¿Hay agua en el subsuelo?'], ['terreno', '⛰️ ¿Es tierra alta o baja?'],
  ['asistente', '🤖 Pregúntale a la IA'], ['fotos', '📸 Sube una foto: ¿cómo quedaría?'],
];

export function createAnalysis({ listPlaces, onGo, onLogin }) {
  const root = document.createElement('div');
  root.className = 'modal an-modal'; root.hidden = true;
  root.innerHTML = `<div class="an-box glass">
    <div class="an-head"><div><span class="eyebrow">🔬 Análisis del lugar</span><h2 id="an-title"></h2><small class="dim" id="an-sub"></small></div><button class="modal-x" data-x title="Cerrar">×</button></div>
    <div class="an-q">${QUESTIONS.map(([t, q]) => `<button data-q="${t}">${q}</button>`).join('')}</div>
    <div class="an-tabs">${TABS.map(([t, l]) => `<button data-t="${t}">${l}</button>`).join('')}</div>
    <div class="an-body" id="an-body"></div>
    <p class="an-foot">Orientativo, calculado con modelos globales de clima, ríos, suelo y relieve (<a href="fuentes.html" target="_blank" rel="noopener">fuentes de datos</a>). Confirma decisiones importantes con un agrónomo, un veterinario o las autoridades de gestión del riesgo.</p>
  </div>`;
  document.body.appendChild(root);
  const body = root.querySelector('#an-body');
  let ctx = null, tab = 'resumen', req = 0;
  const close = () => { root.hidden = true; };
  root.querySelector('[data-x]').onclick = close;
  root.onclick = (e) => { if (e.target === root) close(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden) close(); });
  const go = (t) => { tab = t; root.querySelectorAll('.an-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); render(); };
  root.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => go(b.dataset.t)));
  root.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => go(b.dataset.q)));

  /** ctx = { loc, site, climate, hourly, todayKey } */
  function open(c, t = 'resumen') {
    ctx = c;
    root.querySelector('#an-title').textContent = c.loc.name;
    root.querySelector('#an-sub').textContent = `${c.loc.dep ? `${c.loc.dep} · ` : ''}${c.loc.lat.toFixed(4)}, ${c.loc.lng.toFixed(4)}`;
    root.hidden = false;
    go(t);
  }

  async function render() {
    const id = ++req;
    const s = ctx.site;
    body.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    const [ter, soil, water, deep, river] = await Promise.all([s.terrain, s.soil, s.water, s.deep, s.river].map(settle));
    if (id !== req || root.hidden) return;
    const T = ter.ok ? ter.v : null, S = soil.ok && !soil.v.none ? soil.v : null;
    const site = { terrain: T, soil: S };
    const clim = ctx.climate ? { lat: ctx.loc.lat, alt: T?.elev ?? ctx.climate.elevation ?? 0, temp: ctx.climate.temp, rain: ctx.climate.rain, dryMonths: ctx.climate.dryMonths, tminAbs: ctx.climate.tminAbs, tmaxHot: ctx.climate.tmaxHot, rainCV: ctx.climate.rainCV } : null;
    const crops = clim ? rankCrops(clim, site) : [];
    const forages = clim ? rankForages(clim, site) : [];
    const heat = ctx.hourly ? heatStress(ctx.hourly, ctx.todayKey) : [];
    const pasture = water.ok ? pastureOutlook(water.v, S) : null;
    const D = { ter, soil, water, deep, river, T, S, crops, forages, heat, pasture, clim };
    body.innerHTML = VIEWS[tab](D);
    if (tab === 'ganado' || tab === 'rios') fillTranshumance(D, id);
    if (tab === 'asistente') {
      const c = ctx;
      mountChat(body.querySelector('#an-ai'), {
        loc: c.loc, onLogin: () => { close(); onLogin?.(); },
        getContext: async () => {
          const places = (await listPlaces().catch(() => [])).map((p) => ({ name: p.name, km: km(p, c.loc) })).filter((p) => p.km > 0.5 && p.km < 150).slice(0, 8);
          return siteContext(D, { ...c, places });
        },
      });
    }
    if (tab === 'fotos') {
      const c = ctx;
      mountSimulator(body.querySelector('#an-sim'), {
        loc: c.loc, onLogin: () => { close(); onLogin?.(); },
        getContext: async () => siteContext(D, { ...c, places: [] }),
      });
    }
    body.querySelectorAll('[data-goto]').forEach((b) => (b.onclick = () => go(b.dataset.goto)));
  }

  // compara con las otras fincas guardadas (≤ 150 km) para recomendar a dónde mover el ganado
  async function fillTranshumance(D, id) {
    const box = body.querySelector('#an-trans');
    if (!box) return;
    const here = { river: D.river.ok ? D.river.v : null, terrain: D.T };
    let others = [];
    if ((here.river?.farmRisk ?? 0) >= 2) {
      box.innerHTML = '<div class="skeleton"></div>';
      const places = (await listPlaces().catch(() => [])).map((p) => ({ ...p, km: km(p, ctx.loc) })).filter((p) => p.km > 0.5 && p.km < 150).slice(0, 8);
      others = (await Promise.all(places.map(async (p) => {
        const t = await analyzeTerrain(p.lat, p.lng).catch(() => null);
        const r = await analyzeRiver(p.lat, p.lng, { terrain: t }).catch(() => null);
        return { ...p, terrain: t, river: r };
      })));
      if (id !== req) return;
    }
    const tr = transhumance(here, others);
    box.innerHTML = `<div class="an-alert" data-cls="${tr.level}"><b>${tr.title}</b><p>${esc(tr.text)}</p>${tr.options.length ? `<ul>${tr.options.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}
      ${(here.river?.farmRisk ?? 0) >= 2 && !others.length ? '<small class="dim">Guarda tus otras fincas (☆) para que te digamos a cuál mover el ganado.</small>' : ''}</div>`;
  }

  // ---------- vistas ----------
  const fail = (what, r) => `<div class="empty">No se pudo obtener ${what}${r?.e?.message ? ` (${esc(r.e.message)})` : ''}. Intenta de nuevo en un momento.</div>`;
  const VIEWS = {
    asistente: () => '<div id="an-ai"></div>',
    fotos: () => '<div id="an-sim"></div>',
    sequia: () => (ctx.drought ? droughtHTML(ctx.drought, { full: true }) : `<div class="empty">${ctx.climate ? 'Calculando el riesgo de sequía… vuelve a abrir esta pestaña en unos segundos.' : 'Cargando el clima del lugar…'}</div>`),
    resumen(D) {
      const recs = recommendations(D);
      const card = (t, icon, title, val, sub, cls = '') => `<button class="an-card" data-goto="${t}" data-cls="${cls}"><span class="an-ci">${icon}</span><div><small>${title}</small><b>${val}</b><span class="dim">${sub}</span></div></button>`;
      const R = D.river.ok ? D.river.v : null;
      const best = D.crops[0], bestF = D.forages[0];
      const hmax = D.heat.reduce((a, d) => (d.lv > (a?.lv ?? -1) ? d : a), null);
      return `<div class="an-cards">
        ${card('rios', '🌊', 'Riesgo de inundación (15 días)', R ? FARM_RISK[R.farmRisk].name : D.T ? `Exposición ${EXPOSURE_TEXT[D.T.floodExposure]}` : '—', R ? `río ${RIVER_LEVELS[R.riverLevel].name.toLowerCase()}` : 'sin datos del río', R ? FARM_RISK[R.farmRisk].cls : '')}
        ${card('terreno', '⛰️', 'Terreno', D.T ? D.T.form : '—', D.T ? `${n0(D.T.elev)} m s. n. m. · pendiente ${n0(D.T.slope)} %` : 'sin datos', D.T?.low ? 'watch' : '')}
        ${card('suelo', '🟤', 'Suelo', D.S ? D.S.texture : '—', D.S ? `pH ${n1(D.S.ph)} (${phText(D.S.ph)}) · drenaje ${DRAINAGE_TEXT[D.S.drainage].split(' ')[0]}` : 'sin datos de suelo')}
        ${card('suelo', '💧', 'Agua en el subsuelo (1–2,5 m)', D.deep.ok ? wetnessText(D.deep.v.deepRank) : '—', D.deep.ok ? `frente a ${D.deep.v.years} años en la misma época` : 'sin datos')}
        ${card('cultivos', best?.emoji || '🌱', 'Cultivo más apto', best ? best.name : '—', best ? `${best.score} % · ${best.level.label}` : '')}
        ${card('ganado', '🐄', 'Pasto más apto', bestF ? bestF.name : '—', bestF ? `${bestF.score} % · ${bestF.level.label}` : '')}
        ${card('ganado', '🌡️', 'Estrés por calor del ganado (7 días)', hmax ? THI_LEVELS[hmax.lv].name : '—', hmax ? `peor día: ${dayName(hmax.date)} (THI ${n0(hmax.thiMax)})` : '', hmax ? THI_LEVELS[hmax.lv].cls : '')}
        ${card('ganado', '🌾', 'Pasto en 2 semanas', D.pasture ? D.pasture.state : '—', D.pasture ? `lluvia − evaporación: ${D.pasture.balance > 0 ? '+' : ''}${n0(D.pasture.balance)} mm` : '', D.pasture?.cls)}
      </div>
      <div class="sub-head">Qué hacer</div>
      <ul class="an-recs">${recs.map((r) => `<li data-cls="${r.cls || ''}">${r.t}</li>`).join('') || '<li>Sin alertas para este lugar.</li>'}</ul>`;
    },

    rios(D) {
      if (!D.river.ok) return `${fail('el caudal del río', D.river)}${D.T ? `<p class="an-p">Por el relieve, la exposición del terreno a inundación es <b>${EXPOSURE_TEXT[D.T.floodExposure]}</b>.</p>` : ''}`;
      const R = D.river.v, st = R.stats;
      const lv = RIVER_LEVELS[R.riverLevel];
      return `<div class="an-row">
        <div class="an-big" data-cls="${FARM_RISK[R.farmRisk].cls}"><small>Riesgo de inundación para este predio</small><b>${FARM_RISK[R.farmRisk].name}</b><span>Río: ${lv.name.toLowerCase()}${R.first ? ` · desde el ${dayName(R.first.date)}` : ''}</span></div>
        <div class="an-kv">
          <div><small>Caudal hoy</small><b>${fmtQ(R.now?.med ?? R.now?.q)} m³/s</b></div>
          <div><small>Normal</small><b>${fmtQ(st.median)} m³/s</b></div>
          <div><small>Pico pronosticado</small><b>${fmtQ(R.peak?.med)} m³/s</b><span class="dim">${R.peak ? dayName(R.peak.date) : ''}</span></div>
          <div><small>Creciente de 2 / 5 / 20 años</small><b>${fmtQ(st.q2)} / ${fmtQ(st.q5)} / ${fmtQ(st.q20)}</b></div>
          <div><small>Máximo desde 1984</small><b>${fmtQ(st.record)} m³/s</b><span class="dim">${st.recordDate ? new Date(`${st.recordDate}T12:00:00`).toLocaleDateString('es', { month: 'short', year: 'numeric' }) : ''}</span></div>
          <div><small>Exposición del terreno</small><b>${D.T ? EXPOSURE_TEXT[D.T.floodExposure] : '—'}</b><span class="dim">${D.T ? `${n0(D.T.hand)} m sobre lo más bajo cercano` : ''}</span></div>
        </div></div>
      <div class="rc-scroll">${riverChart(R.days, st)}</div>
      ${R.rainNote ? `<div class="an-alert" data-cls="warn"><b>Lluvia fuerte</b><p>${esc(R.rainNote)}.</p></div>` : ''}
      ${R.small ? '<div class="an-alert" data-cls="watch"><b>Río pequeño o quebrada</b><p>El modelo hidrológico representa bien los ríos medianos y grandes; para quebradas su señal es débil. En estos casos manda la lluvia fuerte de los próximos días.</p></div>' : ''}
      <div class="sub-head">Ganado y trashumancia</div><div id="an-trans"></div>
      <p class="an-note">Cómo se calcula: un modelo hidrológico global simula el caudal del río más cercano (~5 km) con 50 escenarios a 30 días. Con su historia desde 1984 calculamos las crecientes de 2, 5 y 20 años (distribución de Gumbel). Una creciente de 2 años suele llenar el cauce hasta la orilla; por encima, el río se sale. El riesgo del predio combina eso con el relieve: una vega a pocos metros del cauce se inunda primero.</p>`;
    },

    terreno(D) {
      if (!D.T) return fail('la elevación del terreno', D.ter);
      const T = D.T;
      const handTxt = T.hand < 3 ? 'prácticamente al nivel del cauce o la ciénaga más cercana' : T.hand < 8 ? 'pocos metros sobre lo más bajo del entorno: zona baja' : T.hand < 25 ? 'algo elevado respecto a los bajos cercanos' : 'bien por encima de los cauces cercanos';
      return `<div class="an-row">
        <div class="an-big" data-cls="${T.low ? 'watch' : T.high ? 'ok' : ''}"><small>Forma del terreno</small><b>${T.form}</b><span>${T.low ? 'Tierra baja: fértil por los sedimentos, pero recibe el agua de las crecientes.' : T.high ? 'Tierra alta: refugio seguro en crecientes; más expuesta a viento y sequía.' : 'Terreno intermedio.'}</span></div>
        <div class="an-kv">
          <div><small>Altitud</small><b>${n0(T.elev)} m s. n. m.</b></div>
          <div><small>Pendiente en el punto</small><b>${n0(T.slope)} %</b><span class="dim">media en 1 km: ${n0(T.slopeArea)} %</span></div>
          <div><small>Orientación de la ladera</small><b>${T.slope < 2 ? 'plano' : T.aspect}</b></div>
          <div><small>Altura sobre lo más bajo (2,5 km)</small><b>${n0(T.hand)} m</b><span class="dim">${handTxt}</span></div>
          <div><small>Desnivel en 5 km</small><b>${n0(T.relief)} m</b><span class="dim">${n0(T.minWide)}–${n0(T.maxWide)} m</span></div>
          <div><small>Exposición a inundación</small><b>${EXPOSURE_TEXT[T.floodExposure]}</b></div>
        </div></div>
      ${T.refuge ? `<div class="an-alert" data-cls="ok"><b>Zona alta más cercana</b><p>A ${n1(T.refuge.km)} km al ${T.refuge.dir}, unos ${n0(T.refuge.dz)} m más alta. Útil como refugio del ganado en crecientes. <a data-go="${T.refuge.lat},${T.refuge.lng}">Ver en el mapa</a></p></div>` : ''}
      <ul class="an-recs">
        ${T.slope > 25 ? '<li data-cls="warn">Pendiente fuerte: siembra en curvas de nivel, con barreras vivas o cultivos permanentes (café, frutales, silvopastoreo) para evitar la erosión. Evita arar a favor de la pendiente.</li>' : ''}
        ${T.slope > 45 ? '<li data-cls="high">Pendiente muy fuerte (> 45 %): mejor dejar bosque o cobertura permanente; riesgo de deslizamientos con lluvias intensas.</li>' : ''}
        ${T.low ? '<li data-cls="watch">Tierra baja: abre drenajes, siembra en camellones y evita dejar el ganado de noche en los potreros junto al agua en temporada de lluvias.</li>' : ''}
        ${T.slope < 3 && !T.low ? '<li>Terreno plano y no inundable: apto para mecanizar y para cultivos anuales.</li>' : ''}
      </ul>
      <p class="an-note">Relieve calculado con 97 puntos de un modelo digital de elevación (resolución ~90 m) alrededor del punto: pendiente con la ventana de Horn, posición topográfica y altura sobre el punto más bajo cercano (aproximación del método HAND).</p>`;
    },

    suelo(D) {
      const S = D.S;
      let soilHtml;
      if (!D.soil.ok) soilHtml = fail('el mapa de suelos', D.soil);
      else if (!S) soilHtml = '<div class="empty">Sin datos de suelo en este punto (agua, zona urbana o roca).</div>';
      else {
        const fert = S.cec == null ? '—' : S.cec < 10 ? 'baja' : S.cec < 25 ? 'media' : 'alta';
        soilHtml = `${S.wrb ? `<div class="an-big"><small>Tipo de suelo (clasificación WRB)</small><b>${esc(S.wrb.name)}</b><span>${esc(S.wrb.desc)}${S.wrb.prob ? ` · probabilidad ${S.wrb.prob} %` : ''}</span></div>` : ''}
        <div class="an-kv">
          <div><small>Textura (0–30 cm)</small><b>${S.texture}</b><span class="tex"><i style="width:${S.sand}%" class="s"></i><i style="width:${S.silt}%" class="l"></i><i style="width:${S.clay}%" class="c"></i></span><span class="dim">arena ${n0(S.sand)} · limo ${n0(S.silt)} · arcilla ${n0(S.clay)} %</span></div>
          <div><small>pH</small><b>${n1(S.ph)}</b><span class="dim">${phText(S.ph)}${S.phSub != null ? ` · subsuelo ${n1(S.phSub)}` : ''}</span></div>
          <div><small>Materia orgánica</small><b>${S.om != null ? `${n1(S.om)} %` : '—'}</b><span class="dim">${S.om == null ? '' : S.om < 2 ? 'baja' : S.om < 5 ? 'media' : 'alta'}</span></div>
          <div><small>Fertilidad (CIC)</small><b>${fert}</b><span class="dim">${S.cec != null ? `${n0(S.cec)} cmol/kg` : ''}</span></div>
          <div><small>Drenaje</small><b>${DRAINAGE_TEXT[S.drainage]}</b></div>
          <div><small>Nitrógeno</small><b>${S.n != null ? `${n1(S.n)} g/kg` : '—'}</b></div>
        </div>
        <ul class="an-recs">
          ${S.ph < 5.5 ? `<li data-cls="watch">Suelo ácido: la mayoría de cultivos rinde más con <b>encalado</b> (cal agrícola o dolomita) según un análisis de suelo.</li>` : ''}
          ${S.ph > 8 ? '<li data-cls="watch">Suelo alcalino: vigila la falta de hierro y zinc; prefiere cultivos tolerantes.</li>' : ''}
          ${S.drainage === 0 ? '<li data-cls="watch">Suelo pesado que se encharca: necesita drenajes o cultivos tolerantes (arroz, pastos de bajos).</li>' : ''}
          ${S.drainage === 3 ? '<li>Suelo arenoso: retiene poca agua y nutrientes; abona en varias dosis y usa coberturas.</li>' : ''}
          ${S.om != null && S.om < 2 ? '<li>Poca materia orgánica: incorpora abonos verdes, compost o estiércol.</li>' : ''}
        </ul>`;
      }
      const W = D.water.ok ? D.water.v : null;
      const aw = (v) => (S && v != null ? Math.round(Math.max(0, Math.min(1.3, (v - S.wp) / (S.fc - S.wp))) * 100) : null);
      const pct = (v) => (v == null ? '—' : `${n0(v * 100)} %`);
      const waterHtml = W ? `<div class="an-kv">
          <div><small>Superficie (0–9 cm)</small><b>${pct(W.surface)}</b><span class="dim">${aw(W.surface) != null ? `${aw(W.surface)} % del agua útil` : 'humedad volumétrica'}</span></div>
          <div><small>Raíces (9–27 cm)</small><b>${pct(W.root)}</b><span class="dim">${aw(W.root) != null ? `${aw(W.root)} % del agua útil` : ''}</span></div>
          <div><small>Profundo (27–81 cm)</small><b>${pct(W.deep)}</b><span class="dim">${aw(W.deep) != null ? `${aw(W.deep)} % del agua útil` : ''}</span></div>
          <div><small>Lluvia − evaporación 7 días</small><b>${W.rain7 - W.et07 > 0 ? '+' : ''}${n0(W.rain7 - W.et07)} mm</b><span class="dim">lluvia ${n0(W.rain7)} · ET₀ ${n0(W.et07)} mm</span></div>
          <div><small>Lluvia − evaporación 16 días</small><b>${W.rain16 - W.et016 > 0 ? '+' : ''}${n0(W.rain16 - W.et016)} mm</b></div>
          <div><small>Temperatura del suelo (6 cm)</small><b>${W.soilTemp != null ? `${n1(W.soilTemp)} °C` : '—'}</b></div>
        </div>` : fail('la humedad del suelo', D.water);
      const deep = D.deep.ok ? D.deep.v : null;
      const deepHtml = deep ? `<div class="an-big" data-cls="${deep.deepRank < 0.2 || deep.deepRank > 0.85 ? 'watch' : 'ok'}"><small>Agua en el subsuelo (1–2,5 m de profundidad)</small><b>${wetnessText(deep.deepRank)}</b>
          <span>${n0(deep.deep * 100)} % de humedad frente a ${n0(deep.deepNormal * 100)} % normal en esta época (${deep.years} años) · capa 28–100 cm: ${wetnessText(deep.midRank)}</span></div>
        <p class="an-note">El agua del subsuelo profundo cambia despacio: refleja meses de lluvia. Si está más seca de lo normal, los pozos y aljibes pueden bajar y los cultivos de raíz profunda sufren antes. Lo estimamos con la humedad de la capa profunda del suelo (1–2,5 m) en una cuadrícula de ~9 km, comparada con años anteriores en la misma época. Para ubicar un pozo hace falta un estudio hidrogeológico en campo.</p>` : fail('la humedad del subsuelo', D.deep);
      return `${soilHtml}<div class="sub-head">Humedad del suelo hoy y en las próximas semanas</div>${waterHtml}<div class="sub-head">Subsuelo</div>${deepHtml}
        <p class="an-note">Suelo: mapa mundial de suelos (250 m), estimado con aprendizaje automático a partir de perfiles de suelo de todo el mundo; puede no reflejar abonos o encalados recientes. Para decidir fertilización, haz un análisis de laboratorio.</p>`;
    },

    cultivos(D) {
      if (!D.crops.length) return '<div class="empty">Cargando el clima del lugar…</div>';
      const used = ['clima de 10 años', D.T && 'pendiente e inundación', D.S && 'pH y drenaje del suelo'].filter(Boolean).join(', ');
      return `<p class="an-p">Aptitud de cada cultivo (0–95 %) considerando: ${used}. El máximo es 95 % porque ningún lugar garantiza la cosecha: el manejo, las plagas y el mercado siempre pesan.</p>
      <div class="an-list">${D.crops.map((c) => `<div class="an-item" data-lv="${c.level.key}">
        <span class="crop-e">${c.emoji}</span>
        <div><div class="crop-t"><b>${c.name}</b><span>${c.score} % · ${c.level.label}</span></div>
          <span class="crop-track"><i style="width:${c.score}%"></i></span>
          <div class="an-factors">${c.factors.map((f) => `<span data-v="${f.v >= 0.8 ? 'ok' : f.v >= 0.5 ? 'mid' : 'bad'}" title="${Math.round(f.v * 100)} %">${f.label}</span>`).join('')}</div>
          <small>${c.notes.join(' · ')}</small></div></div>`).join('')}</div>
      ${!D.S ? '<p class="an-note">Sin datos de suelo: el puntaje sólo usa clima y relieve.</p>' : ''}`;
    },

    ganado(D) {
      const heat = D.heat.length ? `<div class="an-heat">${D.heat.map((d) => `<div data-cls="${THI_LEVELS[d.lv].cls}"><small>${dayName(d.date)}</small><b>${n0(d.thiMax)}</b><span>${THI_LEVELS[d.lv].name}</span>${d.frost ? '<em>❄️ helada</em>' : ''}</div>`).join('')}</div>` : '<div class="empty">Sin pronóstico horario.</div>';
      const worst = D.heat.reduce((a, d) => (d.lv > (a?.lv ?? -1) ? d : a), null);
      const frost = D.heat.find((d) => d.frost);
      return `<div class="sub-head">Inundación y trashumancia</div><div id="an-trans"></div>
        <div class="sub-head">Estrés por calor del ganado · próximos 7 días <span class="dim small">(índice THI máximo del día)</span></div>${heat}
        ${worst && worst.lv >= 1 ? `<div class="an-alert" data-cls="${THI_LEVELS[worst.lv].cls}"><b>${THI_LEVELS[worst.lv].name} el ${dayName(worst.date)}</b><p>${THI_LEVELS[worst.lv].tip}.</p></div>` : ''}
        ${frost ? `<div class="an-alert" data-cls="warn"><b>Helada el ${dayName(frost.date)} (${n1(frost.tmin)} °C)</b><p>Protege terneros recién nacidos; el kikuyo y los pastos tropicales se queman. Ten forraje de reserva.</p></div>` : ''}
        <div class="sub-head">Pasto en las próximas 2 semanas</div>
        ${D.pasture ? `<div class="an-alert" data-cls="${D.pasture.cls}"><b>${D.pasture.state}</b><p>${D.pasture.tip}. Balance de agua: ${D.pasture.balance > 0 ? '+' : ''}${n0(D.pasture.balance)} mm en 16 días.</p></div>` : fail('la humedad del suelo', D.water)}
        <div class="sub-head">Forrajes más aptos para este lugar</div>
        <div class="an-list">${D.forages.slice(0, 8).map((f) => `<div class="an-item" data-lv="${f.level.key}"><span class="crop-e">🌿</span>
          <div><div class="crop-t"><b>${f.name} <i class="dim">${f.sci}</i></b><span>${f.score} % · ${f.level.label}</span></div>
          <span class="crop-track"><i style="width:${f.score}%"></i></span>
          <small>${f.notes.join(' · ')} · carga orientativa ${f.carga} UGG/ha</small></div></div>`).join('')}</div>
        <p class="an-note">THI = índice de temperatura y humedad (NRC). Por encima de 72 las vacas de leche empiezan a perder producción; por encima de 79 el estrés es serio. Carga orientativa en unidades de gran ganado (450 kg) por hectárea con buen manejo y fertilización.</p>`;
    },
  };

  body.addEventListener('click', (e) => {
    const a = e.target.closest('[data-go]');
    if (!a) return;
    const [lat, lng] = a.dataset.go.split(',').map(Number);
    close(); onGo?.({ lat, lng });
  });

  return { open, isOpen: () => !root.hidden };
}

// ---------- recomendaciones del resumen ----------
function recommendations(D) {
  const out = [];
  const R = D.river.ok ? D.river.v : null;
  if (R && R.farmRisk >= 3) out.push({ cls: 'high', t: `<b>Riesgo ${FARM_RISK[R.farmRisk].name.toLowerCase()} de inundación${R.first ? ` desde el ${dayName(R.first.date)}` : ''}.</b> Saca el ganado de los bajos y protege insumos y maquinaria. <a data-goto="rios">Ver el río</a>` });
  else if (R && R.farmRisk === 2) out.push({ cls: 'warn', t: `El río puede crecer en los próximos días: ten listo el traslado del ganado. <a data-goto="rios">Ver el río</a>` });
  if (R?.rainNote) out.push({ cls: 'warn', t: `${R.rainNote}.` });
  const hmax = D.heat.reduce((a, d) => (d.lv > (a?.lv ?? -1) ? d : a), null);
  if (hmax && hmax.lv >= 2) out.push({ cls: 'warn', t: `Calor fuerte para el ganado el ${dayName(hmax.date)}: sombra, agua y manejo sólo temprano. <a data-goto="ganado">Ver ganadería</a>` });
  const frost = D.heat.find((d) => d.frost);
  if (frost) out.push({ cls: 'warn', t: `Posible helada el ${dayName(frost.date)} (${n1(frost.tmin)} °C): protege cultivos sensibles y terneros.` });
  if (D.pasture && D.pasture.cls !== 'ok') out.push({ cls: D.pasture.cls, t: `${D.pasture.state}: ${D.pasture.tip}.` });
  if (D.S && D.S.ph < 5.3) out.push({ cls: 'watch', t: 'Suelo muy ácido: considera encalar antes de sembrar (según análisis de suelo).' });
  if (D.T && D.T.slope > 30) out.push({ cls: 'watch', t: 'Ladera empinada: cultivos permanentes o silvopastoreo y siembra en curvas de nivel.' });
  if (D.deep.ok && D.deep.v.deepRank < 0.15) out.push({ cls: 'watch', t: 'El subsuelo está mucho más seco que lo normal: cuida el agua de pozos y aljibes.' });
  const good = D.crops.filter((c) => c.score >= 70).slice(0, 4).map((c) => c.name);
  if (good.length) out.push({ cls: 'ok', t: `Cultivos más prometedores: ${good.join(', ')}. <a data-goto="cultivos">Ver todos</a>` });
  else if (D.crops.length) out.push({ cls: '', t: `Ningún cultivo común llega a «muy apto» aquí; el mejor es ${D.crops[0].name} (${D.crops[0].score} %). <a data-goto="cultivos">Ver por qué</a>` });
  const gf = D.forages.slice(0, 3).map((f) => f.name.split(' (')[0]);
  if (gf.length) out.push({ cls: 'ok', t: `Para el ganado, los pastos que mejor se adaptan son: ${gf.join(', ')}. <a data-goto="ganado">Ver ganadería</a>` });
  return out;
}
