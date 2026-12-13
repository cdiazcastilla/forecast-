import './style.css';
import { createGlobe } from './ui/globe.js';
import { hourlyChart, dailyChart, modelsChart, tempChart } from './ui/charts.js';
import { CITIES, defaultCity } from './data/cities.js';
import { setWaitHandler } from './data/om.js';
import { fetchOverview, fetchGrid, fetchClimate, fetchSeasonal, geocode, reverseGeocode, MODEL_NAMES, setTzOffset, getTzOffset, guessTzOffset, localNow, localKey, MODEL_LABELS } from './data/api.js';
import { computeOutlook, ensoText } from './data/seasonal.js';
import { AUTH_ENABLED, GOOGLE_ENABLED, initAuth, onAuthChange, currentUser, signInWithGoogle, signOut, signUp, signInWithPassword, sendPasswordReset, updatePassword, resendConfirmation, authErrorText, authLinkResult, listPlaces, savePlace, deletePlace, findPlace, getProfile, updateName, renamePlace, deleteAccount, listAlerts, saveAlert, ALERT_KINDS } from './data/auth.js';
import { rankCrops, plantingMonths, climateZone, MESES } from './data/crops.js';
import { latestFrame, frameAt, valueAt, cellMean } from './data/imerg.js';
import { intensityLabel } from './ai/model.js';
import { getSite, renderSiteCard, createAnalysis } from './ui/analysis.js';
import { FARM_RISK } from './data/rivers.js';
import { analyzeDrought, RISK } from './data/drought.js';
import { droughtHTML } from './ui/drought.js';

const $ = (id) => document.getElementById(id);
const state = { loc: null, overview: null, result: null, tab: 'hourly', grid: null, gridTimes: [], t: 0, layer: 'forecast', imerg: null, imergFrame: null, imergErr: false, reqId: 0, slider: { forecast: 0, observed: 24 } };

// ---------- utilidades ----------
const WMO = {
  0: ['Despejado', '☀️', '🌙'], 1: ['Mayormente despejado', '🌤️', '🌙'], 2: ['Parcialmente nublado', '⛅', '☁️'], 3: ['Nublado', '☁️', '☁️'],
  45: ['Niebla', '🌫️'], 48: ['Niebla con escarcha', '🌫️'], 51: ['Llovizna ligera', '🌦️'], 53: ['Llovizna', '🌦️'], 55: ['Llovizna densa', '🌧️'],
  61: ['Lluvia ligera', '🌦️'], 63: ['Lluvia moderada', '🌧️'], 65: ['Lluvia fuerte', '🌧️'], 66: ['Lluvia helada', '🌧️'], 67: ['Lluvia helada fuerte', '🌧️'],
  71: ['Nieve ligera', '🌨️'], 73: ['Nieve', '🌨️'], 75: ['Nieve fuerte', '❄️'], 77: ['Granizo fino', '🌨️'],
  80: ['Chubascos ligeros', '🌦️'], 81: ['Chubascos', '🌧️'], 82: ['Chubascos violentos', '⛈️'], 85: ['Chubascos de nieve', '🌨️'], 86: ['Chubascos de nieve', '🌨️'],
  95: ['Tormenta eléctrica', '⛈️'], 96: ['Tormenta con granizo', '⛈️'], 99: ['Tormenta fuerte con granizo', '⛈️'],
};
const wx = (code, isDay = 1) => { const w = WMO[code] || ['—', '🌡️']; return { text: w[0], icon: (!isDay && w[2]) || w[1] }; };
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const parse = (t) => new Date(t + ':00');
const hh = (t) => t.slice(11, 16);
const todayKey = () => localNow().toISOString().slice(0, 10);
function dayWord(t) {
  const d = t.slice(0, 10), today = todayKey();
  const tomorrow = new Date(localNow().getTime() + 86400e3).toISOString().slice(0, 10);
  if (d === today) return 'Hoy';
  if (d === tomorrow) return 'Mañana';
  const dt = parse(t); return `${DIAS[dt.getDay()][0].toUpperCase()}${DIAS[dt.getDay()].slice(1)} ${dt.getDate()}`;
}
const fmtMM = (v) => (v < 0.1 ? '0' : v < 10 ? v.toFixed(1) : Math.round(v).toString());
function toast(msg, ms = 3500) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); }
function setLive(kind, text) { const l = document.querySelector('.live'); l.className = `live ${kind}`; $('live-text').textContent = text; }
const dist = (a, b) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111;

// ---------- lugar inicial: el del enlace o la ciudad de tu zona horaria ----------
const fromHash = (() => {
  const [lat, lng, name] = location.hash.slice(1).split(',');
  if (!lat || !lng || Number.isNaN(+lat) || Number.isNaN(+lng)) return null;
  return { lat: +lat, lng: +lng, name: decodeURIComponent(name || 'Ubicación'), dep: '' };
})();
const startLoc = fromHash || defaultCity();
const wantProfile = location.hash === '#perfil'; // enlace «tu perfil» de los correos de alerta

// ---------- globo ----------
const globe = await createGlobe($('globe'), { onPick: (p) => pickPoint(p), start: startLoc });
globe.onHdChange = (on) => { $('hd-info').hidden = !on; };
globe.onAltitude = (alt) => {
  const km = alt * 6371;
  $('hd-alt').textContent = km >= 100 ? `${Math.round(km / 10) * 10} km de altura` : `${km.toFixed(km < 10 ? 1 : 0)} km de altura`;
};
globe.onCloudStatus = (ok) => { if (!ok) { $('clouds').checked = false; $('clouds').disabled = true; } };
$('clouds').addEventListener('change', (e) => globe.setClouds(e.target.checked));

// controles del globo
$('zoom-in').onclick = () => globe.zoom(0.65);
$('zoom-out').onclick = () => globe.zoom(1.5);
$('center-co').onclick = () => globe.home();
$('fullscreen').onclick = () => {
  const card = $('globe-card');
  if (document.fullscreenElement) document.exitFullscreen();
  else card.requestFullscreen?.().catch(() => toast('Tu navegador no permite pantalla completa aquí.'));
};
document.addEventListener('fullscreenchange', () => { $('fullscreen').classList.toggle('on', !!document.fullscreenElement); setTimeout(() => globe.resize(), 50); });

// Cualquier punto del planeta: se nombra con geocodificación inversa (o coordenadas si no hay datos)
const coordName = (p) => `${Math.abs(p.lat).toFixed(2)}° ${p.lat >= 0 ? 'N' : 'S'}, ${Math.abs(p.lng).toFixed(2)}° ${p.lng >= 0 ? 'E' : 'O'}`;
async function pickPoint(p) {
  if (p.name) return selectLocation(p);
  const loc = { lat: p.lat, lng: p.lng, name: coordName(p), dep: '' };
  const near = CITIES.reduce((a, c) => (dist(c, p) < dist(a, p) ? c : a), CITIES[0]);
  if (dist(near, p) < 8) Object.assign(loc, { name: near.name, dep: near.dep });
  selectLocation(loc);
  if (dist(near, p) < 8) return;
  const r = await reverseGeocode(p.lat, p.lng);
  if (state.loc !== loc) return;
  if (r) loc.name = r.name, loc.dep = r.dep;
  else if (loc.country) loc.dep = loc.country;
  else return;
  $('loc-name').textContent = loc.dep ? `${loc.name} · ${loc.dep}` : loc.name;
  location.hash = `${loc.lat.toFixed(4)},${loc.lng.toFixed(4)},${encodeURIComponent(loc.name)}`;
}

// ---------- worker de IA ----------
// datos del backend (GitHub Actions + NASA Earthdata), publicados junto a la página
const DATA_BASE = new URL('data/imerg/', location.href.split('#')[0]).href;
const worker = new Worker(new URL('./ai/worker.js', import.meta.url), { type: 'module' });
worker.onmessage = (e) => {
  const m = e.data;
  if (m.id !== state.reqId) return;
  if (m.type === 'progress') { $('progress-bar').style.width = `${Math.round(m.p * 100)}%`; $('progress-msg').textContent = m.msg; }
  else if (m.type === 'wait') { $('progress-msg').textContent = WAIT_MSG; }
  else if (m.type === 'result') { state.result = m.result; renderAI(); logSkill(m.result); }
  else if (m.type === 'error') {
    const busy = /demasiadas consultas/i.test(m.error);
    $('progress-msg').textContent = busy ? m.error : 'No se pudo calcular el pronóstico. Reintenta en un momento.';
    setLive('err', busy ? 'Servicio ocupado' : 'Error de datos');
    toast(busy ? m.error : 'No se pudo obtener el pronóstico. Reintenta en un momento.');
  }
};

// Si el servicio de datos pide esperar, se reintenta solo; aquí sólo se avisa (una vez por espera).
const WAIT_MSG = 'Hay muchas consultas en este momento. Reintentando en 1 minuto…';
let lastWaitToast = 0;
setWaitHandler(() => { if (Date.now() - lastWaitToast > 50000) { lastWaitToast = Date.now(); toast(WAIT_MSG); } });

// Precisión de cada modelo en este punto: SOLO uso interno (consola), nunca en la interfaz.
// Se activa una vez con ?debug=1 en la dirección (y se apaga con ?debug=0).
{
  const q = new URLSearchParams(location.search).get('debug');
  try { if (q === '1') localStorage.setItem('deepr.debug', '1'); else if (q === '0') localStorage.removeItem('deepr.debug'); } catch { /* nada */ }
}
function logSkill(r) {
  let on = false; try { on = localStorage.getItem('deepr.debug') === '1'; } catch { /* nada */ }
  const sk = r?.model?.skill; if (!on || !sk) return;
  const row = (name, m) => ({ modelo: name, 'error diario (mm)': +m.daily.toFixed(2), 'error horario (mm)': m.mae != null ? +m.mae.toFixed(3) : null, 'acierto lluvia (CSI)': m.csi != null ? +m.csi.toFixed(2) : null, ...(m.brier != null ? { brier: +m.brier.toFixed(3) } : {}) });
  const rows = [row('IA Deepr', sk.ai), row('Consenso', sk.consensus), ...Object.entries(sk.models).map(([id, m]) => row(MODEL_NAMES[id] || id, m))]
    .sort((a, b) => a['error diario (mm)'] - b['error diario (mm)']);
  window.__deeprSkill = { lugar: state.loc?.name, prueba: `${sk.testStart} → ${sk.testEnd}`, horas: sk.nTest, verdad: r.model.truthSource, mezcla: sk.blend, ranking: rows };
  console.info(`[Deepr] Precisión por modelo en ${state.loc?.name} (${sk.testStart} → ${sk.testEnd}, ${sk.nTest} h, verdad: ${r.model.truthSource}). Menor error = mejor.`);
  console.table(rows);
}

// ---------- carga de ubicación ----------
async function selectLocation(loc, { fly = true } = {}) {
  state.loc = loc;
  state.result = null;
  const id = ++state.reqId;
  location.hash = `${loc.lat.toFixed(4)},${loc.lng.toFixed(4)},${encodeURIComponent(loc.name)}`;
  $('loc-name').textContent = loc.dep ? `${loc.name} · ${loc.dep}` : loc.name;
  refreshStar();
  const country = globe.setSelected(loc);
  if (!loc.country) loc.country = country;
  if (globe.setRegion(loc)) loadGrid();
  renderSatObs();
  if (fly) globe.flyTo(loc);
  resetAI();
  // la hora local del lugar se estima por la longitud hasta que Open-Meteo devuelve su zona horaria
  setTzOffset(guessTzOffset(loc.lng)); state.tzAbbr = '';
  setLive('', 'Actualizando…');
  let ov = null;
  try { ov = await fetchOverview(loc.lat, loc.lng); } catch { /* se informa abajo */ }
  if (id !== state.reqId) return;
  if (ov) { setTzOffset(ov.utc_offset_seconds); state.tzAbbr = ov.timezone_abbreviation || ''; }
  tickClock();
  startSite(loc, ov, id);
  loadAgro(loc, id);
  worker.postMessage({ id, lat: loc.lat, lng: loc.lng, dataBase: DATA_BASE, tzOffset: getTzOffset() });
  if (!ov) {
    setLive('err', 'Sin conexión a datos');
    toast('No se pudieron cargar las condiciones actuales.');
    return;
  }
  state.overview = ov;
  renderNow();
  setLive('ok', `En vivo · ${hh(ov.current.time)}`);
  if (state.tab === 'temp' || state.tab === 'daily') renderDock();
}

function renderNow() {
  const c = state.overview.current;
  const w = wx(c.weather_code, c.is_day);
  $('now-temp').textContent = Math.round(c.temperature_2m);
  $('now-icon').textContent = w.icon;
  $('now-text').textContent = w.text;
  $('now-feels').textContent = `Sensación ${Math.round(c.apparent_temperature)}°`;
  $('now-rain').textContent = `${c.precipitation.toFixed(1)} mm`;
  $('now-rh').textContent = `${c.relative_humidity_2m}%`;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  $('now-wind').textContent = `${Math.round(c.wind_speed_10m)} km/h ${dirs[Math.round(c.wind_direction_10m / 45) % 8]}`;
  $('now-p').textContent = `${Math.round(c.pressure_msl)} hPa`;
  $('now-cloud').textContent = `${c.cloud_cover}%`;
  $('now-dew').textContent = `${Math.round(c.dew_point_2m)}°`;
}

function resetAI() {
  $('ai-badge').textContent = 'entrenando…'; $('ai-badge').className = 'badge';
  $('progress').classList.remove('hidden');
  $('progress-bar').style.width = '3%'; $('progress-msg').textContent = 'Preparando…';
  $('next-when').textContent = 'Calculando…'; $('next-mm').textContent = '--'; $('next-detail').innerHTML = '&nbsp;';
  $('p24').textContent = '--'; $('ring-fg').style.strokeDashoffset = 314;
  ['tot-0', 'tot-1', 'tot-7'].forEach((k) => ($(k).textContent = '--'));
  $('windows').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
  $('chart').innerHTML = '<div class="skeleton" style="height:100%"></div>';
}

// ---------- terreno, suelo, subsuelo y ríos ----------
const analysis = createAnalysis({ listPlaces, onGo: (p) => pickPoint(p), onLogin: () => goLogin() });
function rain72Of(ov) {
  const H = ov?.hourly; if (!H) return null;
  const now = ov.current?.time?.slice(0, 13) || '';
  let s = 0, n = 0;
  H.time.forEach((t, i) => { if (t.slice(0, 13) >= now && n < 72) { s += H.precipitation?.[i] || 0; n++; } });
  return n ? s : null;
}
function startSite(loc, ov, id) {
  state.siteVals = null;
  const site = state.site = getSite(loc, rain72Of(ov));
  $('site-badge').textContent = 'analizando…'; $('site-badge').className = 'badge';
  renderSiteCard($('site-body'), site, { onOpen: openAnalysis });
  site.river.then((r) => { if (id === state.reqId) { $('site-badge').textContent = `inundación: ${FARM_RISK[r.farmRisk].name.toLowerCase()}`; $('site-badge').className = `badge ${['ok', 'ok', 'warn', 'bad', 'bad'][r.farmRisk]}`; } })
    .catch(() => { if (id === state.reqId) $('site-badge').textContent = 'listo'; });
  // en cuanto haya relieve y suelo, el ranking de cultivos los incluye
  Promise.allSettled([site.terrain, site.soil]).then(([t, s]) => {
    if (id !== state.reqId) return;
    state.siteVals = { terrain: t.status === 'fulfilled' ? t.value : null, soil: s.status === 'fulfilled' && !s.value.none ? s.value : null };
    if (state.climate) renderAgro(state.climate);
  });
}
$('agro-more').onclick = () => openAnalysis('cultivos');
$('drought-more').onclick = () => openAnalysis('sequia');
function openAnalysis(tab = 'resumen') {
  if (!state.loc || !state.site) return;
  analysis.open({ loc: state.loc, site: state.site, climate: state.climate, drought: state.drought, hourly: state.overview?.hourly, daily: state.overview?.daily, todayKey: todayKey() }, tab);
}

// ---------- ¿Qué sembrar aquí? ----------
async function loadAgro(loc, id) {
  $('agro-badge').textContent = 'analizando…'; $('agro-badge').className = 'badge';
  $('agro-list').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
  $('agro-months').innerHTML = '';
  ['ag-piso', 'ag-alt', 'ag-temp', 'ag-rain'].forEach((k) => ($(k).textContent = '--'));
  state.climate = null; state.sea = null; state.drought = null;
  $('drought-badge').textContent = 'calculando…'; $('drought-badge').className = 'badge';
  $('drought-body').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
  try {
    const c = await fetchClimate(loc.lat, loc.lng);
    if (id !== state.reqId) return;
    state.climate = c;
    renderAgro(c);
    loadSeasonal(loc, id, c);
  } catch {
    if (id !== state.reqId) return;
    $('agro-badge').textContent = 'sin datos';
    $('agro-list').innerHTML = '<div class="empty">No se pudo obtener el clima histórico de este punto. Intenta de nuevo en un momento.</div>';
    $('season-badge').textContent = 'sin datos';
    $('season-months').innerHTML = '<div class="empty">Sin clima histórico no se puede comparar con lo normal.</div>';
    $('drought-badge').textContent = 'sin datos';
    $('drought-body').innerHTML = '<div class="empty">Sin clima histórico no se puede calcular el riesgo de sequía.</div>';
  }
}

// ---------- Riesgo de sequía ----------
// Se calcula cuando hay clima normal y pronóstico estacional (o su ausencia); usa la humedad y el tipo de suelo.
async function updateDrought(loc, id) {
  const c = state.climate; if (!c || !state.site) return;
  const site = state.site;
  const [w, s, t] = await Promise.allSettled([site.water, site.soil, site.terrain]);
  if (id !== state.reqId) return;
  const soil = s.status === 'fulfilled' && !s.value.none ? s.value : null;
  const terrain = t.status === 'fulfilled' ? t.value : null;
  const crops = rankCrops({ lat: loc.lat, alt: terrain?.elev ?? c.elevation ?? 0, temp: c.temp, rain: c.rain, dryMonths: c.dryMonths, tminAbs: c.tminAbs, tmaxHot: c.tmaxHot, rainCV: c.rainCV }, { soil, terrain });
  try {
    const d = analyzeDrought({ clim: c, sea: state.sea, water: w.status === 'fulfilled' ? w.value : null, soil, lat: loc.lat, crops, local: localNow() });
    state.drought = d;
    const lv = d.tri.lv;
    $('drought-badge').textContent = RISK[lv].name.toLowerCase();
    $('drought-badge').className = `badge ${['ok', 'ok', 'warn', 'bad'][lv]}`;
    $('drought-body').innerHTML = droughtHTML(d, { maxCrops: 5 });
  } catch (e) {
    $('drought-badge').textContent = 'no disponible';
    $('drought-body').innerHTML = '<div class="empty">No se pudo calcular el riesgo de sequía. Intenta más tarde.</div>';
  }
}

// ---------- Tendencia 3 meses ----------
let ensoPromise = null;
function loadEnso() {
  ensoPromise = ensoPromise || fetch(new URL('data/enso.json', location.href.split('#')[0]), { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return ensoPromise;
}
async function loadSeasonal(loc, id, clim) {
  $('season-badge').textContent = 'calculando…'; $('season-badge').className = 'badge';
  $('season-months').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
  loadEnso().then((e) => {
    const t = ensoText(e, loc);
    $('enso').className = `enso ${t ? t.cls : ''}`;
    $('enso').innerHTML = t
      ? `<span class="enso-i">${t.icon}</span><div><div class="enso-t">${t.title}<span>Niño 3.4: ${t.anom > 0 ? '+' : ''}${t.anom.toFixed(1)} °C</span></div><small>${t.text}</small></div>`
      : '<span class="enso-i">🌊</span><div><div class="enso-t">El Niño / La Niña</div><small>Estado del Pacífico no disponible en este momento.</small></div>';
  });
  try {
    const sea = await fetchSeasonal(loc.lat, loc.lng);
    if (id !== state.reqId) return;
    state.sea = sea;
    updateDrought(loc, id);
    const months = computeOutlook(sea, clim.monthly);
    if (!months.length) throw new Error('sin meses');
    const wet = months.filter((m) => m.cat === 'wet').length, dry = months.filter((m) => m.cat === 'dry').length;
    $('season-badge').textContent = wet > dry ? 'más lluvioso' : dry > wet ? 'más seco' : wet ? 'mixta' : 'cerca de lo normal';
    $('season-badge').className = 'badge ok';
    const max = Math.max(...months.flatMap((m) => [m.mean, m.normal]), 1);
    $('season-months').innerHTML = months.map((m) => {
      const pct = Math.round((m.ratio - 1) * 100);
      const tag = m.cat === 'wet' ? `Más lluvioso (+${pct}%)` : m.cat === 'dry' ? `Más seco (${pct}%)` : `Normal (${pct >= 0 ? '+' : ''}${pct}%)`;
      return `<div class="sm" data-cat="${m.cat}">
        <div class="sm-h"><b>${m.longLabel}</b><span class="sm-tag">${tag}</span></div>
        <div class="sm-bars">
          <span>Normal</span><span class="tr"><i class="n" style="width:${(m.normal / max) * 100}%"></i></span><b>${Math.round(m.normal)} mm</b>
          <span>Esperado</span><span class="tr"><i class="f" style="width:${(m.mean / max) * 100}%"></i></span><b>${Math.round(m.mean)} mm</b>
        </div>
        <small>${m.agree} de ${m.members} escenarios del modelo coinciden</small>
      </div>`;
    }).join('');
  } catch {
    if (id !== state.reqId) return;
    if (!state.sea) updateDrought(loc, id); // sin pronóstico estacional: con la lluvia normal
    $('season-badge').textContent = 'no disponible';
    $('season-months').innerHTML = '<div class="empty">El pronóstico estacional no respondió. Intenta más tarde.</div>';
  }
}
function renderAgro(c) {
  const alt = Math.round(c.elevation ?? state.loc.elev ?? 0);
  const zone = climateZone(state.loc.lat, alt, c.temp);
  $('ag-piso-l').textContent = zone.label;
  $('ag-piso').textContent = zone.name;
  $('ag-alt').textContent = `${alt.toLocaleString('es-CO')} m`;
  $('ag-temp').textContent = `${c.temp.toFixed(1)} °C`;
  $('ag-rain').textContent = `${Math.round(c.rain).toLocaleString('es-CO')} mm`;
  const plant = plantingMonths(c.monthly);
  const max = Math.max(...c.monthly, 1);
  const cur = localNow().getUTCMonth();
  $('agro-months').innerHTML = c.monthly.map((v, m) => `
    <div class="am${plant.includes(m) ? ' plant' : ''}${m === cur ? ' cur' : ''}" title="${MESES[m]}: ${Math.round(v)} mm${plant.includes(m) ? ' · buen mes para sembrar' : ''}">
      <span class="am-v">${Math.round(v)}</span>
      <span class="am-bar"><i style="height:${Math.max(3, (v / max) * 100)}%"></i></span>
      <span class="am-m">${plant.includes(m) ? '▲' : ''}${MESES[m][0]}</span>
    </div>`).join('');
  const sv = state.siteVals || {};
  const ranked = rankCrops({ lat: state.loc.lat, alt: sv.terrain?.elev ?? alt, temp: c.temp, rain: c.rain, dryMonths: c.dryMonths, tminAbs: c.tminAbs, tmaxHot: c.tmaxHot, rainCV: c.rainCV }, sv);
  const good = ranked.filter((x) => x.score >= 45).slice(0, 7);
  const list = good.length ? good : ranked.slice(0, 3);
  const nTop = ranked.filter((x) => x.score >= 75).length;
  $('agro-badge').textContent = nTop ? `${nTop} muy aptos` : `${ranked.filter((x) => x.score >= 55).length} aptos`;
  $('agro-badge').className = 'badge ok';
  $('agro-note').textContent = `Aptitud 0–95 % según clima de 10 años, heladas, calor y regularidad de la lluvia${sv.terrain ? ', pendiente e inundación' : ''}${sv.soil ? ', pH y drenaje del suelo' : ''}. No considera plagas, manejo ni mercado: confírmalo con un agrónomo.`;
  $('agro-list').innerHTML = list.map((x) => {
    const lv = x.level.key === 'nula' ? 'baja' : x.level.key;
    return `<div class="crop" data-lv="${lv}">
      <span class="crop-e">${x.emoji}</span>
      <div class="crop-b"><div class="crop-t"><b>${x.name}</b><span>${x.score}% · ${x.level.label}</span></div>
        <span class="crop-track"><i style="width:${x.score}%"></i></span>
        <small>${x.notes.join(' · ')}</small></div>
    </div>`;
  }).join('') + (good.length ? '' : '<div class="empty">Clima difícil para cultivos comunes (por ejemplo, alta montaña, desierto o frío polar).</div>');
}

// ---------- render de IA ----------
function renderAI() {
  const r = state.result;
  const H = r.hourly;
  setTimeout(() => $('progress').classList.add('hidden'), 400);

  // anillo: P(lluvia en próximas 24 h)
  const next24 = H.slice(0, 24);
  const p24 = 1 - next24.reduce((s, h) => s * (1 - h.p), 1) ** (1 / 3);
  $('p24').textContent = `${Math.round(p24 * 100)}%`;
  $('ring-fg').style.strokeDashoffset = 314 * (1 - p24);

  const w0 = r.windows[0];
  if (w0) {
    const sameDay = w0.start.slice(0, 10) === w0.end.slice(0, 10);
    $('next-when').textContent = `${dayWord(w0.start)} ${hh(w0.start)}–${sameDay ? '' : dayWord(w0.end) + ' '}${String((+hh(w0.end).slice(0, 2) + 1) % 24).padStart(2, '0')}:00`;
    $('next-mm').textContent = `${fmtMM(w0.range[0])}–${fmtMM(w0.range[1])}`;
    $('next-detail').textContent = `${w0.intensity.label} · prob. máx. ${Math.round(w0.pMax * 100)}% · pico ${hh(w0.peak)}`;
  } else {
    $('next-when').textContent = 'Sin lluvia significativa prevista en 7 días';
    $('next-mm').textContent = '0';
    $('next-detail').textContent = 'Ninguna hora supera 35% de probabilidad';
  }
  const D = r.daily;
  const tk = todayKey();
  const today = D.find((d) => d.date === tk), tomorrow = D.find((d) => d.date > tk);
  $('tot-0').textContent = today ? `${fmtMM(today.expected)} mm · ${Math.round(today.pAny * 100)}%` : '--';
  $('tot-1').textContent = tomorrow ? `${fmtMM(tomorrow.expected)} mm · ${Math.round(tomorrow.pAny * 100)}%` : '--';
  $('tot-7').textContent = `${fmtMM(D.reduce((s, d) => s + d.expected, 0))} mm`;

  // ventanas
  const wl = $('windows');
  wl.innerHTML = r.windows.length ? '' : '<div class="empty">No se detectan ventanas de lluvia con probabilidad ≥ 35% en los próximos 7 días. 🌤️</div>';
  r.windows.slice(0, 6).forEach((w) => {
    const el = document.createElement('div');
    el.className = 'win'; el.dataset.lv = w.intensity.level;
    el.innerHTML = `<span class="bar"></span><div><div class="win-t">${dayWord(w.start)} · ${hh(w.start)}–${String((+hh(w.end).slice(0, 2) + 1) % 24).padStart(2, '0')}:00</div>
      <div class="win-s">${w.intensity.label} · ${w.hours} h · pico ${hh(w.peak)}</div></div>
      <div class="win-r"><b>${Math.round(w.pMax * 100)}%</b><small>${fmtMM(w.range[0])}–${fmtMM(w.range[1])} mm</small></div>`;
    el.onclick = () => { setTab('hourly'); };
    wl.appendChild(el);
  });

  // panel IA
  if (r.model) {
    $('ai-badge').textContent = `IA · ${r.modelIds.length} modelos + ${r.members} miembros`; $('ai-badge').className = 'badge ok';
  } else {
    $('ai-badge').textContent = 'consenso de modelos'; $('ai-badge').className = 'badge';
  }
  $('dock-note').textContent = `IA entrenada con ${r.modelIds.length} modelos · ensamble de ${r.members} escenarios`;
  renderDock();
}

// ---------- dock ----------
function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.dock-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  renderDock();
}
document.querySelectorAll('.dock-tabs button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));

function renderDock() {
  const el = $('chart');
  const r = state.result;
  el.innerHTML = '';
  if (state.tab === 'temp') { if (state.overview) tempChart(el, state.overview); return; }
  if (!r) { el.innerHTML = '<div class="skeleton" style="height:100%"></div>'; return; }
  if (state.tab === 'hourly') hourlyChart(el, r.hourly);
  else if (state.tab === 'daily') dailyChart(el, r.daily, state.overview?.daily);
  else if (state.tab === 'models') modelsChart(el, r.hourly, r.modelIds, MODEL_LABELS);
  else if (state.tab === 'table') {
    const wrap = document.createElement('div'); wrap.className = 'table-wrap';
    wrap.innerHTML = `<table class="data"><thead><tr><th>Hora</th><th>Prob.</th><th>Prob. IA</th><th>Prob. ensamble</th><th>Esperado mm</th><th>Si llueve mm/h</th><th>Rango mm</th><th>Intensidad</th></tr></thead><tbody>${
      r.hourly.slice(0, 120).map((h) => `<tr><td>${dayWord(h.time)} ${hh(h.time)}</td><td>${Math.round(h.p * 100)}%</td><td>${Math.round(h.pAI * 100)}%</td><td>${h.pEns == null ? '—' : Math.round(h.pEns * 100) + '%'}</td><td>${h.expected.toFixed(2)}</td><td>${h.cond.toFixed(1)}</td><td>${h.lo.toFixed(1)}–${h.hi.toFixed(1)}</td><td>${h.p >= 0.35 ? intensityLabel(h.cond).label : '—'}</td></tr>`).join('')
    }</tbody></table>`;
    el.appendChild(wrap);
  }
}
let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(renderDock, 150); });

// ---------- mapa regional de lluvia (alrededor del lugar) ----------
let gridReq = 0;
async function loadGrid() {
  const req = ++gridReq, pts = globe.grid;
  try {
    const res = await fetchGrid(pts, { hours: 72 });
    if (req !== gridReq) return;
    state.grid = res.map((r, i) => ({ ...pts[i], pr: r.hourly.precipitation, pp: r.hourly.precipitation_probability }));
    // la grilla llega en UTC: se muestra en la hora local del lugar
    state.gridTimes = res[0].hourly.time.map((t) => localKey(new Date(`${t}:00Z`)));
    $('time').max = state.gridTimes.length - 3;
    renderGrid();
  } catch (e) {
    if (req === gridReq) toast('No se pudo cargar el mapa de lluvia de la región.');
  }
}
function renderGrid() {
  if (state.layer !== 'forecast' || !state.grid) return;
  const i = +$('time').value;
  const cells = state.grid.map((g) => ({
    lat: g.lat, lng: g.lng,
    v: (g.pr[i] || 0) + (g.pr[i + 1] || 0) + (g.pr[i + 2] || 0),
    p: Math.max(g.pp?.[i] ?? 0, g.pp?.[i + 1] ?? 0, g.pp?.[i + 2] ?? 0),
  }));
  globe.showForecast(cells);
  const t = state.gridTimes[i];
  $('time-label').textContent = `${dayWord(t)} ${hh(t)}`;
  $('time-mode').textContent = 'pronóstico · lluvia acumulada 3 h';
}

// ---------- lluvia observada por satélite (NASA GPM IMERG) ----------
async function loadImerg() {
  try {
    state.imerg = await latestFrame();
    state.imergErr = false;
    renderSatObs();
    if (state.layer === 'observed') renderObserved();
  } catch (e) {
    state.imergErr = true;
    renderSatObs();
    if (state.layer === 'observed') { toast('No se pudo cargar la lluvia satelital en este momento.'); setLayer('forecast'); }
  }
}
// Backend: valores exactos de IMERG Early (0.1°) — última media hora y acumulado 24 h
async function loadBackend() {
  try {
    const meta = await fetch(`${DATA_BASE}meta.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null));
    if (!meta?.early) return;
    const E = meta.early;
    const [latest, sum24] = await Promise.all([E.latest_file, E.sum24_file].map((f) => fetch(`${DATA_BASE}${f}`, { cache: 'no-cache' }).then((r) => r.arrayBuffer()).then((b) => new Uint16Array(b))));
    state.backend = { meta, E, latest, sum24 };
    renderSatObs();
  } catch { /* sin backend: se usa la imagen satelital directa */ }
}
function backendAt(arr, lat, lng) {
  const g = state.backend.E.grid, miss = state.backend.meta.missing;
  const i0 = Math.floor((lat - g.lat_min) / g.res), j0 = Math.floor((lng - g.lon_min) / g.res);
  if (i0 < 0 || j0 < 0 || i0 >= g.nlat || j0 >= g.nlon) return null;
  // media de la celda y sus vecinas (~30 km) para suavizar errores de posición del satélite
  let s = 0, n = 0;
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
    const i = i0 + di, j = j0 + dj;
    if (i < 0 || j < 0 || i >= g.nlat || j >= g.nlon) continue;
    const v = arr[i * g.nlon + j];
    if (v !== miss) { s += v / 10; n++; }
  }
  return n ? s / n : null;
}
function renderSatObs() {
  const el = $('sat-obs');
  if (!el) return;
  if (state.backend && state.loc) {
    const now = backendAt(state.backend.latest, state.loc.lat, state.loc.lng);
    const d24 = backendAt(state.backend.sum24, state.loc.lat, state.loc.lng);
    if (now !== null || d24 !== null) {
      const t = new Date(Date.parse(state.backend.E.latest_start_utc) + 30 * 60e3); // fin de la media hora
      const ago = Math.round((Date.now() - t.getTime()) / 3600e3);
      el.innerHTML = `<span>🛰️ Satélite · últimas 24 h<br><small class="dim">a las ${hh(localKey(t))} (hace ~${ago} h): ${now === null ? '—' : now < 0.1 ? 'sin lluvia' : now.toFixed(1) + ' mm/h'}</small></span><b>${d24 === null ? '—' : fmtMM(d24) + ' mm'}</b>`;
      return;
    }
  }
  const f = state.imergFrame || state.imerg;
  if (state.imergErr) { el.innerHTML = '<span class="dim">Satélite no disponible ahora</span>'; return; }
  if (!f || !state.loc) { el.innerHTML = '<span class="dim">Consultando satélite…</span>'; return; }
  const v = valueAt(state.imerg, state.loc.lat, state.loc.lng);
  const ago = Math.round((Date.now() - state.imerg.time.getTime()) / 3600e3);
  const k = localKey(state.imerg.time);
  el.innerHTML = v === null
    ? `<span>🛰️ Capa satelital lista (${hh(k)})</span>`
    : `<span>🛰️ Satélite (${hh(k)}, hace ~${ago} h)</span><b>${v < 0.1 ? 'sin lluvia' : v.toFixed(1) + ' mm/h'}</b>`;
}
let obsReq = 0;
async function renderObserved() {
  if (state.layer !== 'observed') return;
  const latest = state.imerg;
  if (!latest) { $('time-label').textContent = 'Cargando…'; $('time-mode').textContent = 'satélite'; return; }
  const back = 24 - +$('time').value;
  const req = ++obsReq;
  $('time-mode').textContent = 'satélite · mm/h observados';
  const t = new Date(latest.time.getTime() - back * 3600e3);
  $('time-label').textContent = `${dayWord(localKey(t))} ${hh(localKey(t))}`;
  let f;
  try { f = await frameAt(latest, back); } catch { if (req === obsReq) $('time-label').textContent += ' · sin dato'; return; }
  if (req !== obsReq || state.layer !== 'observed') return;
  state.imergFrame = f;
  globe.setRainTexture(f.canvas);
  if (f.decoded) {
    const cells = [];
    for (const g of globe.grid) {
      const c = cellMean(f, g.lat, g.lng, 0.3);
      if (c && c.max >= 0.1) cells.push({ lat: g.lat, lng: g.lng, v: c.mean, max: c.max });
    }
    globe.showObserved(cells);
  } else globe.clearPoints();
}

$('time').addEventListener('input', () => {
  state.slider[state.layer] = +$('time').value;
  if (state.layer === 'observed') renderObserved(); else renderGrid();
});
let playH = null;
function stopPlay() { clearInterval(playH); playH = null; $('play').textContent = '▶'; }
$('play').onclick = () => {
  if (playH) return stopPlay();
  if (state.layer === 'none') setLayer('forecast');
  $('play').textContent = '❚❚';
  playH = setInterval(() => {
    const el = $('time');
    el.value = (+el.value + 1) % (+el.max + 1);
    state.slider[state.layer] = +el.value;
    if (state.layer === 'observed') renderObserved(); else renderGrid();
  }, state.layer === 'observed' ? 900 : 650);
};

async function setLayer(layer) {
  if (playH) stopPlay();
  state.layer = layer;
  document.querySelectorAll('#layer-seg button').forEach((b) => b.classList.toggle('on', b.dataset.layer === layer));
  $('timeline').style.opacity = layer === 'none' ? 0.35 : 1;
  $('legend-unit').textContent = layer === 'observed' ? 'mm/h' : 'mm';
  if (layer !== 'observed') globe.setRainTexture(null);
  if (layer === 'none') return globe.clearPoints();
  if (layer === 'forecast') {
    $('time').max = Math.max(0, state.gridTimes.length - 3);
    $('time').value = state.slider.forecast;
    return renderGrid();
  }
  $('time').max = 24;
  $('time').value = state.slider.observed;
  globe.clearPoints();
  if (!state.imerg && !state.imergErr) toast('Descargando lluvia satelital…', 2500);
  if (state.imergErr) { state.imergErr = false; loadImerg(); }
  renderObserved();
}
document.querySelectorAll('#layer-seg button').forEach((b) => (b.onclick = () => setLayer(b.dataset.layer)));

// ---------- búsqueda ----------
const sInput = $('search'), sRes = $('search-results');
let sTimer, sItems = [], sActive = -1;
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function showResults(items) {
  sItems = items; sActive = -1;
  sRes.innerHTML = items.map((c, i) => `<button data-i="${i}"><span>${c.name}</span><small>${c.dep || ''}</small></button>`).join('') || '<div class="empty">Sin resultados</div>';
  sRes.classList.toggle('open', sInput.value.length > 0);
  sRes.querySelectorAll('button').forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); choose(sItems[+b.dataset.i]); }));
}
function choose(c) { sInput.value = ''; sRes.classList.remove('open'); sInput.blur(); selectLocation(c); }
sInput.addEventListener('input', () => {
  const q = norm(sInput.value.trim());
  const local = CITIES.filter((c) => norm(c.name).startsWith(q) || norm(c.dep).includes(q)).slice(0, 5);
  showResults(local);
  clearTimeout(sTimer);
  if (q.length >= 3) sTimer = setTimeout(async () => {
    try {
      const remote = await geocode(sInput.value.trim());
      const near = (a, b) => norm(a.name) === norm(b.name) && dist(a, b) < 30;
      showResults([...local, ...remote.filter((r) => !local.some((c) => near(c, r)))].slice(0, 10));
    } catch { /* sin red */ }
  }, 280);
});
sInput.addEventListener('keydown', (e) => {
  const btns = sRes.querySelectorAll('button');
  if (e.key === 'ArrowDown') sActive = Math.min(btns.length - 1, sActive + 1);
  else if (e.key === 'ArrowUp') sActive = Math.max(0, sActive - 1);
  else if (e.key === 'Enter' && sItems.length) { choose(sItems[Math.max(0, sActive)]); return; }
  else if (e.key === 'Escape') { sRes.classList.remove('open'); return; }
  btns.forEach((b, i) => b.classList.toggle('active', i === sActive));
});
sInput.addEventListener('blur', () => setTimeout(() => sRes.classList.remove('open'), 120));

$('locate').onclick = () => {
  if (!navigator.geolocation) return toast('Tu navegador no permite geolocalización.');
  navigator.geolocation.getCurrentPosition((pos) => pickPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude }), () => toast('No se pudo obtener tu ubicación.'));
};

// ---------- reloj y refresco ----------
function tickClock() {
  $('clock').textContent = localNow().toISOString().slice(11, 16);
  const off = getTzOffset() / 3600, abbr = state.tzAbbr && !/^[+-]?\d/.test(state.tzAbbr) ? state.tzAbbr : `UTC${off >= 0 ? '+' : '−'}${Math.abs(off)}`;
  $('clock-tz').textContent = `Hora local · ${abbr}`;
}
tickClock(); setInterval(tickClock, 10000);
setInterval(() => { if (state.loc) selectLocation(state.loc, { fly: false }); loadGrid(); loadImerg(); loadBackend(); }, 20 * 60 * 1000);

// ---------- arranque ----------
selectLocation(startLoc, { fly: false });
initAuth().then(async (u) => {
  // el panel es sólo para usuarios registrados
  if (AUTH_ENABLED && !u) { goLogin(authLinkResult() === 'error' ? 'expired' : ''); return; }
  // con sesión y sin un lugar en el enlace, abre el primer lugar guardado
  if (u && !fromHash) { const [first] = await listPlaces().catch(() => []); if (first) selectLocation(first); }
  if (u && wantProfile) openProfile();
});
loadImerg();
loadBackend();

// ---------- Cuenta y Mis lugares ----------
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
var starPlace = null; // var: se usa antes de esta línea durante el arranque
async function refreshStar() {
  const loc = state.loc;
  starPlace = loc ? await findPlace(loc).catch(() => null) : null;
  if (loc !== state.loc) return;
  $('save-place').classList.toggle('on', !!starPlace);
  $('save-place').textContent = starPlace ? '★' : '☆';
  $('save-place').title = starPlace ? 'Quitar de Mis lugares' : 'Guardar en Mis lugares';
}
$('save-place').onclick = async () => {
  try {
    if (starPlace) { await deletePlace(starPlace.id); toast('Lugar quitado de Mis lugares', 1800); }
    else {
      await savePlace(state.loc);
      toast(currentUser() || !AUTH_ENABLED ? `★ ${state.loc.name} guardado en Mis lugares` : `★ Guardado en este navegador. Ingresa para tenerlo en todos tus dispositivos.`, 3000);
    }
  } catch (e) { toast(`No se pudo guardar: ${e.message}`); }
  refreshStar(); if (!$('places-pop').hidden) renderPlaces();
};

async function renderPlaces() {
  const list = $('places-list');
  $('places-where').textContent = currentUser() ? 'en tu cuenta' : 'en este navegador';
  let arr = [];
  try { arr = await listPlaces(); } catch { list.innerHTML = '<div class="empty">No se pudieron cargar tus lugares.</div>'; return; }
  const login = AUTH_ENABLED && !currentUser() ? '<div class="hint"><a data-login>Ingresa</a> para guardarlos en tu cuenta y verlos en cualquier dispositivo.</div>'
    : currentUser() && arr.length ? '<div class="hint"><a data-profile>🔔 Alertas por correo y nombres →</a></div>' : '';
  list.innerHTML = (arr.length
    ? arr.map((p) => `<div class="pl" data-id="${esc(p.id)}"><div><b>${esc(p.name)}</b><small>${p.dep ? `${esc(p.dep)} · ` : ''}${p.lat.toFixed(2)}, ${p.lng.toFixed(2)}</small></div><button data-del="${esc(p.id)}" title="Quitar">×</button></div>`).join('')
    : '<div class="empty">Aún no tienes lugares. Toca la ☆ junto al nombre del lugar para guardarlo.</div>') + login;
  list.querySelectorAll('.pl').forEach((el) => {
    el.onclick = (ev) => {
      const del = ev.target.closest('[data-del]');
      const p = arr.find((x) => x.id === el.dataset.id);
      if (del) { ev.stopPropagation(); deletePlace(p.id).then(() => { renderPlaces(); refreshStar(); }).catch((e) => toast(e.message)); return; }
      $('places-pop').hidden = true;
      selectLocation({ name: p.name, dep: p.dep, lat: p.lat, lng: p.lng });
    };
  });
  list.querySelector('[data-login]')?.addEventListener('click', () => { $('places-pop').hidden = true; goLogin(); });
  list.querySelector('[data-profile]')?.addEventListener('click', () => { $('places-pop').hidden = true; openProfile(); });
}
$('places-btn').onclick = (e) => { e.stopPropagation(); const pop = $('places-pop'); pop.hidden = !pop.hidden; if (!pop.hidden) renderPlaces(); };
document.addEventListener('click', (e) => { if (!e.target.closest('.pop-wrap')) $('places-pop').hidden = true; });

// ----- Modal de cuenta -----
let authMode = 'login';
function showView(id) {
  document.querySelectorAll('#auth-modal .av').forEach((v) => { v.hidden = v.id !== id; });
  document.querySelectorAll('#auth-modal .auth-err').forEach((e) => { e.textContent = ''; });
  document.querySelector('#auth-modal .modal-box').classList.toggle('wide', id === 'auth-me');
  $('auth-modal').hidden = false;
}
function setMode(mode) {
  authMode = mode;
  document.querySelectorAll('.auth-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  const signup = mode === 'signup';
  $('auth-title').textContent = signup ? 'Crea tu cuenta' : 'Ingresa a Deepr Forecast';
  $('auth-name').hidden = !signup;
  $('auth-submit').textContent = signup ? 'Crear cuenta' : 'Ingresar';
  $('auth-pass').placeholder = signup ? 'Contraseña (mínimo 8 caracteres)' : 'Contraseña';
  $('auth-pass').autocomplete = signup ? 'new-password' : 'current-password';
  $('auth-forgot-link').parentElement.style.visibility = signup ? 'hidden' : '';
  $('auth-err').textContent = '';
}
function openAuth(mode) {
  if (currentUser()) { openProfile(); return; }
  if (mode) setMode(mode);
  showView('auth-in');
  setTimeout(() => $(authMode === 'signup' ? 'auth-name' : 'auth-email').focus(), 50);
}
function showSent(title, html) { $('auth-sent-title').textContent = title; $('auth-sent-text').innerHTML = html; showView('auth-sent'); }
const closeAuth = () => { $('auth-modal').hidden = true; };
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
async function busy(form, fn) {
  const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
}

document.querySelectorAll('.auth-tabs button').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
document.querySelectorAll('#auth-modal [data-back]').forEach((a) => { a.onclick = () => openAuth(); });
document.querySelectorAll('.pw-eye').forEach((b) => { b.onclick = () => { const i = $(b.dataset.eye); i.type = i.type === 'password' ? 'text' : 'password'; }; });
$('auth-close').onclick = closeAuth;
$('auth-modal').onclick = (e) => { if (e.target === $('auth-modal')) closeAuth(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeAuth(); $('places-pop').hidden = true; } });
function goLogin(reason = '') {
  const q = new URLSearchParams();
  if (location.hash) q.set('next', location.hash);
  if (reason) q.set('m', reason);
  location.replace(`login.html${q.toString() ? `?${q}` : ''}`);
}
$('account-btn').onclick = () => (currentUser() ? openAuth() : goLogin());
$('auth-google').hidden = !GOOGLE_ENABLED; $('auth-or').hidden = !GOOGLE_ENABLED;
$('auth-google').onclick = () => signInWithGoogle().catch((e) => { $('auth-err').textContent = authErrorText(e); });

$('auth-form').onsubmit = (e) => {
  e.preventDefault();
  const email = $('auth-email').value.trim().toLowerCase(), pass = $('auth-pass').value, name = $('auth-name').value.trim();
  const err = $('auth-err'); err.textContent = ''; $('auth-resend-wrap').hidden = true;
  if (!validEmail(email)) { err.textContent = 'Escribe un correo válido.'; return; }
  if (authMode === 'signup' && pass.length < 8) { err.textContent = 'La contraseña debe tener al menos 8 caracteres.'; return; }
  if (!pass) { err.textContent = 'Escribe tu contraseña.'; return; }
  busy($('auth-form'), async () => {
    try {
      if (authMode === 'signup') {
        const { needsConfirm } = await signUp(email, pass, name);
        if (needsConfirm) showSent('Confirma tu correo 📬', `Te enviamos un correo de <b>Deepr Labs</b> a <b>${esc(email)}</b>. Toca <b>“Confirmar mi correo”</b> y quedarás dentro. Después podrás entrar con tu correo y contraseña.`);
        else { closeAuth(); toast('¡Bienvenido a Deepr Forecast!', 2500); }
      } else {
        await signInWithPassword(email, pass);
        closeAuth(); toast('Sesión iniciada', 1500);
      }
      $('auth-pass').value = '';
    } catch (ex) {
      err.textContent = authErrorText(ex);
      if (/not confirmed|email_not_confirmed/i.test(`${ex.code} ${ex.message}`)) $('auth-resend-wrap').hidden = false;
    }
  });
};
$('auth-resend').onclick = async () => {
  const email = $('auth-email').value.trim().toLowerCase();
  try { await resendConfirmation(email); showSent('Correo reenviado 📬', `Revisa <b>${esc(email)}</b> y toca “Confirmar mi correo”.`); }
  catch (ex) { $('auth-err').textContent = authErrorText(ex); }
};
$('auth-forgot-link').onclick = () => { $('forgot-email').value = $('auth-email').value; showView('auth-forgot'); $('forgot-email').focus(); };
$('forgot-form').onsubmit = (e) => {
  e.preventDefault();
  const email = $('forgot-email').value.trim().toLowerCase();
  if (!validEmail(email)) { $('forgot-err').textContent = 'Escribe un correo válido.'; return; }
  busy($('forgot-form'), async () => {
    try {
      await sendPasswordReset(email);
      showSent('Revisa tu correo 📬', `Si existe una cuenta con <b>${esc(email)}</b>, te llegará un correo de <b>Deepr Labs</b> con un enlace para crear una nueva contraseña.`);
    } catch (ex) { $('forgot-err').textContent = authErrorText(ex); }
  });
};
$('newpass-form').onsubmit = (e) => {
  e.preventDefault();
  const a = $('newpass-1').value, b = $('newpass-2').value, err = $('newpass-err');
  if (a.length < 8) { err.textContent = 'La contraseña debe tener al menos 8 caracteres.'; return; }
  if (a !== b) { err.textContent = 'Las contraseñas no coinciden.'; return; }
  busy($('newpass-form'), async () => {
    try { await updatePassword(a); $('newpass-1').value = $('newpass-2').value = ''; closeAuth(); toast('Contraseña guardada ✔', 2500); }
    catch (ex) { err.textContent = authErrorText(ex); }
  });
};
$('auth-chpass').onclick = () => { showView('auth-newpass'); $('newpass-1').focus(); };

// ----- Perfil: nombre, lugares con alertas por correo, borrar cuenta -----
function paintProfileHead(name) {
  const u = currentUser();
  const label = name || (u?.email || '').split('@')[0];
  $('pf-avatar').textContent = (label[0] || '?').toUpperCase();
  $('pf-title').textContent = name ? name : 'Tu perfil';
  $('auth-me-email').textContent = u?.email || '';
}
async function openProfile() {
  const u = currentUser();
  paintProfileHead(u?.user_metadata?.full_name || '');
  $('pf-name').value = u?.user_metadata?.full_name || '';
  showView('auth-me');
  getProfile().then((p) => { if (p) { $('pf-name').value = p.full_name || ''; paintProfileHead(p.full_name); } }).catch(() => {});
  renderProfilePlaces();
}
$('pf-name-form').onsubmit = (e) => {
  e.preventDefault();
  busy($('pf-name-form'), async () => {
    try { await updateName($('pf-name').value); paintProfileHead($('pf-name').value.trim()); toast('Nombre guardado ✔', 1800); }
    catch (ex) { $('pf-name-err').textContent = authErrorText(ex); }
  });
};

async function renderProfilePlaces() {
  const box = $('pf-places');
  box.innerHTML = '<div class="skeleton"></div>';
  let places = [], alerts = [];
  try { [places, alerts] = await Promise.all([listPlaces(), listAlerts()]); }
  catch { box.innerHTML = '<div class="empty">No se pudieron cargar tus lugares.</div>'; return; }
  if (!places.length) { box.innerHTML = '<div class="empty">Aún no tienes lugares. Busca uno y toca la ☆ junto a su nombre para guardarlo.</div>'; return; }
  box.innerHTML = places.map((p) => {
    const mine = alerts.filter((a) => a.place_id === p.id);
    const on = mine.some((a) => a.enabled);
    const rows = Object.entries(ALERT_KINDS).map(([k, d]) => {
      const a = mine.find((x) => x.kind === k);
      const val = a ? +a.threshold : d.def;
      const inp = d.options
        ? `<select data-t="${k}">${d.options.map(([v, t]) => `<option value="${v}"${v === val ? ' selected' : ''}>${t}</option>`).join('')}</select>`
        : `<input type="number" data-t="${k}" min="${d.min}" max="${d.max}" step="1" value="${val}" /><span class="u">${d.unit}</span>`;
      return `<label><input type="checkbox" data-k="${k}" ${a?.enabled ? 'checked' : ''} /> ${d.label} ${inp}</label>`;
    }).join('');
    const last = mine.map((a) => a.last_sent_at).filter(Boolean).sort().pop();
    return `<div class="pf-pl" data-id="${esc(p.id)}">
      <div class="pf-pl-h">
        <div class="nm" title="Ver pronóstico"><b>${esc(p.name)}</b><small>${p.dep ? `${esc(p.dep)} · ` : ''}${p.lat.toFixed(2)}, ${p.lng.toFixed(2)}</small></div>
        <button class="ic${on ? ' on' : ''}" data-act="bell" title="Alertas por correo">${on ? '🔔' : '🔕'}</button>
        <button class="ic" data-act="ren" title="Cambiar nombre">✎</button>
        <button class="ic del" data-act="del" title="Quitar lugar">×</button>
      </div>
      <div class="pf-al" hidden>${rows}<span class="st">${last ? `Último aviso: ${new Date(last).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Los cambios se guardan solos.'}</span></div>
    </div>`;
  }).join('');
  box.querySelectorAll('.pf-pl').forEach((el) => {
    const p = places.find((x) => x.id === el.dataset.id);
    const panel = el.querySelector('.pf-al'), bell = el.querySelector('[data-act=bell]');
    el.querySelector('.nm').onclick = () => { closeAuth(); selectLocation({ name: p.name, dep: p.dep, lat: p.lat, lng: p.lng }); };
    bell.onclick = () => {
      panel.hidden = !panel.hidden;
      // al abrir un lugar sin alertas, se propone la de lluvia (el usuario la confirma con la casilla)
      if (!panel.hidden && !panel.querySelector('input:checked')) panel.querySelector('[data-k=rain_day_mm]').focus();
    };
    el.querySelector('[data-act=del]').onclick = async () => {
      if (!confirm(`¿Quitar «${p.name}» de tus lugares? También se borran sus alertas.`)) return;
      try { await deletePlace(p.id); refreshStar(); renderProfilePlaces(); } catch (ex) { toast(ex.message); }
    };
    el.querySelector('[data-act=ren]').onclick = () => {
      const nm = el.querySelector('.nm');
      nm.innerHTML = `<input value="${esc(p.name)}" maxlength="80" />`;
      const inp = nm.querySelector('input'); inp.focus(); inp.select();
      nm.onclick = null;
      let done = false;
      const finish = async (save) => {
        if (done) return; done = true;
        const v = inp.value.trim();
        if (save && v && v !== p.name) {
          try { await renamePlace(p.id, v); if (state.loc && dist(state.loc, p) < 0.2) { state.loc.name = v; $('loc-name').textContent = p.dep ? `${v} · ${p.dep}` : v; } }
          catch (ex) { toast(ex.message); }
        }
        renderProfilePlaces();
      };
      inp.onkeydown = (ev) => { if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') { ev.stopPropagation(); finish(false); } };
      inp.onblur = () => finish(true);
    };
    const save = async (k) => {
      const d = ALERT_KINDS[k];
      const cb = panel.querySelector(`[data-k=${k}]`), num = panel.querySelector(`[data-t=${k}]`);
      const v = Math.min(d.max, Math.max(d.min, Math.round(+num.value || d.def)));
      num.value = v;
      try {
        await saveAlert(p.id, k, v, cb.checked);
        const any = !!panel.querySelector('input[type=checkbox]:checked');
        bell.classList.toggle('on', any); bell.textContent = any ? '🔔' : '🔕';
        panel.querySelector('.st').textContent = cb.checked ? '✔ Guardado. Te avisaremos por correo.' : '✔ Guardado.';
      } catch (ex) { panel.querySelector('.st').textContent = `No se pudo guardar: ${ex.message}`; }
    };
    Object.keys(ALERT_KINDS).forEach((k) => {
      panel.querySelector(`[data-k=${k}]`).onchange = () => save(k);
      panel.querySelector(`[data-t=${k}]`).onchange = () => { panel.querySelector(`[data-k=${k}]`).checked = true; save(k); };
    });
  });
}

$('pf-delete').onclick = () => { $('delete-confirm').value = ''; showView('auth-delete'); $('delete-confirm').focus(); };
$('delete-form').onsubmit = (e) => {
  e.preventDefault();
  if ($('delete-confirm').value.trim().toUpperCase() !== 'BORRAR') { $('delete-err').textContent = 'Escribe BORRAR para confirmar.'; return; }
  busy($('delete-form'), async () => {
    try { await deleteAccount(); history.replaceState(null, '', location.pathname); goLogin('deleted'); }
    catch (ex) { $('delete-err').textContent = authErrorText(ex); }
  });
};
$('auth-out').onclick = async () => { await signOut(); goLogin('bye'); };

// Al volver de un enlace del correo
let linkHandled = false;
function handleAuthLink() {
  const r = authLinkResult();
  if (!r || linkHandled) return;
  linkHandled = true;
  if (r === 'recovery') { showView('auth-newpass'); setTimeout(() => $('newpass-1').focus(), 50); }
  else if (r === 'signup' || r === 'email') toast('¡Correo confirmado! Bienvenido a Deepr Forecast', 3500);
  else if (r === 'email_change') toast('Correo actualizado', 2500);
  else if (r === 'error') showSent('El enlace expiró o ya se usó', 'Los enlaces del correo sirven una sola vez y vencen en 1 hora. Ingresa con tu correo y contraseña, o pide uno nuevo.');
}

$('account-btn').hidden = !AUTH_ENABLED;
onAuthChange((u) => {
  const b = $('account-btn');
  b.classList.toggle('in', !!u);
  b.textContent = u ? `● ${u.user_metadata?.full_name || (u.email || '').split('@')[0]}` : 'Ingresar';
  b.title = u ? `Sesión iniciada: ${u.email}` : 'Ingresa para guardar tus lugares';
  refreshStar();
  if (!$('places-pop').hidden) renderPlaces();
  handleAuthLink();
});
