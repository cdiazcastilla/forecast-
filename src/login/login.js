import './login.css';
import { createScene } from './scene.js';
import { CITIES } from '../data/cities.js';
import {
  AUTH_ENABLED, GOOGLE_ENABLED, initAuth, currentUser, signUp, signInWithPassword, signInWithGoogle,
  sendPasswordReset, resendConfirmation, signOut, authErrorText,
} from '../data/auth.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Destino tras ingresar: sólo anclas internas (#lat,lng,nombre) para evitar redirecciones abiertas
const nextParam = new URLSearchParams(location.search).get('next') || '';
const NEXT = `./${nextParam.startsWith('#') ? nextParam : ''}`;
$('skip').href = NEXT;

// ---------- Escena ----------
let scene = null;
try {
  scene = createScene($('space'), { reducedMotion: reduced });
  scene.attachSatLabels($('sat-labels'));
} catch (e) {
  console.warn('WebGL no disponible', e);
  document.body.classList.add('no-webgl');
}

// ---------- Reloj UTC ----------
const tick = () => { $('utc').textContent = `${new Date().toISOString().slice(11, 19)} UTC`; };
tick(); setInterval(tick, 1000);

// ---------- Consola de arranque ----------
const BOOT = [
  ['Enlazando constelación GPM · NASA', 'ok'],
  ['Infrarrojo GOES-16 · nubes', 'ok'],
  ['Modelos ECMWF · GFS · ICON · AIFS', '8/8'],
  ['IA HydroNet-CO por ubicación', 'lista'],
  ['Pacífico · índice Niño 3.4', 'ok'],
];
(async function boot() {
  const box = $('console');
  await new Promise((r) => setTimeout(r, reduced ? 0 : 1400));
  for (const [txt, st] of BOOT) {
    const line = document.createElement('div'); line.className = 'cursor'; box.appendChild(line);
    for (let i = 0; i <= txt.length; i++) {
      line.innerHTML = `<span class="c">›</span> ${esc(txt.slice(0, i))}`;
      if (!reduced) await new Promise((r) => setTimeout(r, 14));
    }
    await new Promise((r) => setTimeout(r, reduced ? 0 : 160));
    line.className = ''; line.innerHTML = `<span class="c">›</span> ${esc(txt)} <b>[${st}]</b>`;
    while (box.children.length > 4) box.firstChild.remove();
  }
})();

// ---------- Datos en vivo (Open-Meteo) ----------
const TICK_CITIES = CITIES.slice(0, 14);
async function loadLive() {
  const lat = TICK_CITIES.map((c) => c.lat.toFixed(3)).join(','), lng = TICK_CITIES.map((c) => c.lng.toFixed(3)).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation,cloud_cover&hourly=precipitation_probability&forecast_hours=6&timezone=America%2FBogota`;
  const r = await fetch(url); if (!r.ok) throw new Error(r.status);
  const arr = [].concat(await r.json());
  return TICK_CITIES.map((c, i) => {
    const d = arr[i] || {}; const cur = d.current || {}; const pp = d.hourly?.precipitation_probability || [];
    const prob = pp.length ? Math.max(...pp.filter((x) => x != null)) : null;
    return { ...c, temp: cur.temperature_2m, mm: cur.precipitation ?? 0, cloud: cur.cloud_cover, prob, intensity: Math.max((prob ?? 0) / 100, Math.min(1, (cur.precipitation ?? 0) / 4)) };
  });
}
function runTicker(list) {
  const live = list.filter((c) => c.temp != null);
  if (!live.length) return;
  $('tk-count').textContent = `${live.length} ciudades`;
  live.sort((a, b) => b.intensity - a.intensity);
  let i = 0;
  const show = () => {
    const c = live[i % live.length]; i++;
    $('tk-body').innerHTML = `<div class="lg-tk">
      <div class="lg-tk-city"><b>${esc(c.name)}</b><span>${Math.round(c.temp)}°</span></div>
      <div class="lg-tk-dep">${esc(c.dep)}</div>
      <div class="lg-tk-row"><span>Prob. de lluvia · 6 h</span><b>${c.prob != null ? `${c.prob}%` : '—'}</b>
        <span class="lg-tk-prob"><i style="width:${c.prob ?? 0}%"></i></span>
        <span>Lluvia ahora</span><b>${(c.mm ?? 0).toFixed(1)} mm</b></div></div>`;
    const bar = $('tk-progress'); bar.style.transition = 'none'; bar.style.width = '0';
    requestAnimationFrame(() => { bar.style.transition = 'width 4.6s linear'; bar.style.width = '100%'; });
  };
  show(); setInterval(show, 4800);
}
loadLive().then((list) => { scene?.setCells(list); runTicker(list); }).catch(() => {
  // sin conexión a datos: celdas decorativas en las capitales
  scene?.setCells(TICK_CITIES.map((c, k) => ({ ...c, intensity: 0.25 + ((k * 37) % 60) / 100 })));
  $('tk-body').innerHTML = '<div class="lg-tk-dep">Datos en vivo no disponibles ahora.</div>';
});

// ---------- Tarjeta: brillo que sigue al cursor ----------
$('card').addEventListener('pointermove', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--gx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--gy', `${e.clientY - r.top}px`);
});

// ---------- Vistas ----------
function view(id) {
  document.querySelectorAll('.lg-view').forEach((v) => { v.hidden = v.id !== id; v.classList.toggle('in', v.id === id); });
  document.querySelectorAll('.lg-err').forEach((e) => { e.textContent = ''; });
}
let mode = 'login';
function setMode(m) {
  mode = m;
  const su = m === 'signup';
  document.querySelector('.lg-tabs').classList.toggle('signup', su);
  document.querySelectorAll('.lg-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  $('f-name').hidden = !su; $('meter').hidden = !su;
  $('submit').querySelector('span').textContent = su ? 'Crear cuenta' : 'Ingresar';
  $('pass-label').textContent = su ? 'Contraseña (mín. 8 caracteres)' : 'Contraseña';
  $('pass').autocomplete = su ? 'new-password' : 'current-password';
  $('forgot').style.visibility = su ? 'hidden' : '';
  $('err').textContent = ''; $('resend').hidden = true;
}
document.querySelectorAll('.lg-tabs button').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
document.querySelectorAll('[data-back]').forEach((a) => { a.onclick = () => view('v-auth'); });
$('eye').onclick = () => { const p = $('pass'); p.type = p.type === 'password' ? 'text' : 'password'; };

// Medidor de fuerza de contraseña
$('pass').addEventListener('input', () => {
  if (mode !== 'signup') return;
  const v = $('pass').value;
  let s = 0; if (v.length >= 8) s++; if (/[a-z]/.test(v) && /[A-Z]/.test(v)) s++; if (/\d/.test(v)) s++; if (/[^\w]/.test(v) || v.length >= 14) s++;
  if (v.length < 8) s = Math.min(s, 1);
  $('meter').dataset.s = v ? Math.max(1, s) : 0;
  $('meter-txt').textContent = v ? ['', 'Débil', 'Aceptable', 'Buena', 'Excelente'][Math.max(1, s)] : '';
});

const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
function fail(errEl, msg) {
  errEl.textContent = msg;
  const card = $('card'); card.classList.remove('lg-shake'); void card.offsetWidth; card.classList.add('lg-shake');
}
async function withBusy(btn, fn) {
  btn.disabled = true; btn.classList.add('loading');
  try { await fn(); } finally { btn.disabled = false; btn.classList.remove('loading'); }
}
function sent(title, html) { $('sent-title').textContent = title; $('sent-text').innerHTML = html; view('v-sent'); }

async function enter() {
  document.body.classList.add('diving');
  if (scene && !reduced) {
    await scene.dive();
    $('flash').classList.add('on');
    await new Promise((r) => setTimeout(r, 450));
  }
  location.href = NEXT;
}

$('form').onsubmit = (e) => {
  e.preventDefault();
  const email = $('email').value.trim().toLowerCase(), pass = $('pass').value, name = $('name').value.trim();
  $('resend').hidden = true;
  if (!validEmail(email)) return fail($('err'), 'Escribe un correo válido.');
  if (!pass) return fail($('err'), 'Escribe tu contraseña.');
  if (mode === 'signup' && pass.length < 8) return fail($('err'), 'La contraseña debe tener al menos 8 caracteres.');
  withBusy($('submit'), async () => {
    try {
      if (mode === 'signup') {
        const { needsConfirm } = await signUp(email, pass, name);
        if (needsConfirm) return sent('Confirma tu correo', `Te enviamos un correo de <b>Deepr Labs</b> a <b>${esc(email)}</b>. Toca <b>“Confirmar mi correo”</b> y quedarás dentro.`);
      } else {
        await signInWithPassword(email, pass);
      }
      await enter();
    } catch (ex) {
      fail($('err'), authErrorText(ex));
      if (/not confirmed|email_not_confirmed/i.test(`${ex.code} ${ex.message}`)) $('resend').hidden = false;
    }
  });
};
$('resend').onclick = async () => {
  const email = $('email').value.trim().toLowerCase();
  try { await resendConfirmation(email); sent('Correo reenviado', `Revisa <b>${esc(email)}</b> y toca “Confirmar mi correo”.`); }
  catch (ex) { fail($('err'), authErrorText(ex)); }
};
$('forgot').onclick = () => { $('forgot-email').value = $('email').value; view('v-forgot'); $('forgot-email').focus(); };
$('forgot-form').onsubmit = (e) => {
  e.preventDefault();
  const email = $('forgot-email').value.trim().toLowerCase();
  if (!validEmail(email)) return fail($('forgot-err'), 'Escribe un correo válido.');
  withBusy(e.submitter || $('forgot-form').querySelector('button'), async () => {
    try { await sendPasswordReset(email); sent('Revisa tu correo', `Si existe una cuenta con <b>${esc(email)}</b>, te llegará un correo de <b>Deepr Labs</b> para crear una nueva contraseña.`); }
    catch (ex) { fail($('forgot-err'), authErrorText(ex)); }
  });
};
$('google').hidden = !GOOGLE_ENABLED; $('or').hidden = !GOOGLE_ENABLED;
$('google').onclick = () => signInWithGoogle().catch((ex) => fail($('err'), authErrorText(ex)));
$('enter').onclick = () => enter();
$('logout').onclick = async () => { await signOut(); view('v-auth'); };

// ---------- Estado inicial ----------
if (!AUTH_ENABLED) view('v-off');
else {
  view('v-auth');
  if (new URLSearchParams(location.search).get('mode') === 'signup') setMode('signup');
  initAuth().then((u) => {
    if (!u) return;
    const name = u.user_metadata?.full_name || (u.email || '').split('@')[0];
    $('me-title').textContent = `Hola, ${name}`;
    $('me-mail').textContent = `Sesión iniciada como ${u.email}`;
    $('me-ini').textContent = (name[0] || '·').toUpperCase();
    view('v-me');
  }).catch(() => {});
}
if (matchMedia('(min-width: 901px)').matches && AUTH_ENABLED) setTimeout(() => { if (!currentUser() && !$('v-auth').hidden) $('email').focus({ preventScroll: true }); }, 1600);
