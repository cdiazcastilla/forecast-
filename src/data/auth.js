// Cuentas de usuario y "Mis lugares" (Supabase).
// Sin configuración de Supabase la app funciona igual y guarda los lugares en este navegador.
const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const AUTH_ENABLED = Boolean(URL_ && KEY);
export const GOOGLE_ENABLED = import.meta.env.VITE_AUTH_GOOGLE === '1';

const LOCAL_KEY = 'deepr.places.v1';
let sb = null;
let user = null;
const listeners = new Set();

async function client() {
  if (!AUTH_ENABLED) return null;
  if (!sb) {
    const { createClient } = await import('@supabase/supabase-js');
    sb = createClient(URL_, KEY, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  }
  return sb;
}

export function currentUser() { return user; }
export function onAuthChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach((fn) => fn(user));

// Resultado de abrir un enlace del correo: 'signup' | 'recovery' | 'email_change' | 'error' | null
let linkResult = null;
export const authLinkResult = () => linkResult;

export async function initAuth() {
  const c = await client();
  if (!c) { emit(); return null; }
  // Enlaces de los correos (plantillas con token_hash: funcionan aunque se abran en otro navegador)
  const q = new URLSearchParams(location.search);
  const tokenHash = q.get('token_hash'), type = q.get('type');
  if (tokenHash && type) {
    const { error } = await c.auth.verifyOtp({ token_hash: tokenHash, type });
    linkResult = error ? 'error' : type;
  } else if (q.get('error_description')) linkResult = 'error';
  if (q.has('code') || tokenHash || q.has('error_description')) history.replaceState(null, '', location.pathname + location.hash);

  const { data } = await c.auth.getSession();
  user = data.session?.user ?? null;
  c.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') linkResult = 'recovery';
    const prev = user?.id;
    user = session?.user ?? null;
    if (user && user.id !== prev) migrateLocalPlaces().finally(emit);
    else if (!user && prev) emit();
  });
  if (user) await migrateLocalPlaces();
  emit();
  return user;
}

const redirectTo = () => location.origin + location.pathname;

// Traduce los errores de Supabase Auth a mensajes claros
export function authErrorText(e) {
  const m = `${e?.code || ''} ${e?.message || e || ''}`;
  if (/invalid_credentials|Invalid login/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/email_not_confirmed|not confirmed/i.test(m)) return 'Aún no confirmas tu correo. Revisa tu bandeja (y spam).';
  if (/user_already_exists|already registered/i.test(m)) return 'Ya existe una cuenta con ese correo. Ingresa o recupera tu contraseña.';
  if (/weak_password|at least|Password should/i.test(m)) return 'La contraseña es muy débil: usa al menos 8 caracteres, con letras y números.';
  if (/same_password|different from the old/i.test(m)) return 'La nueva contraseña debe ser distinta a la anterior.';
  if (/rate|seconds|too many/i.test(m)) return 'Demasiados intentos. Espera un minuto y vuelve a intentar.';
  if (/valid email|invalid.*email/i.test(m)) return 'Ese correo no parece válido.';
  if (/sending.*(confirmation|recovery|magic|email)|smtp/i.test(m)) return 'No pudimos enviar el correo de confirmación. Intenta de nuevo en unos minutos; si sigue, avísanos.';
  if (/Database error/i.test(m)) return 'No pudimos crear la cuenta por un error del servidor. Intenta de nuevo en unos minutos.';
  if (/fetch|network/i.test(m)) return 'Sin conexión con el servidor. Revisa tu internet.';
  return e?.message || 'Algo salió mal. Intenta de nuevo.';
}

export async function signUp(email, password, fullName) {
  const c = await client();
  const { data, error } = await c.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo(), data: fullName ? { full_name: fullName } : {} } });
  if (error) throw error;
  return { needsConfirm: !data.session };
}

export async function signInWithPassword(email, password) {
  const c = await client();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function sendPasswordReset(email) {
  const c = await client();
  const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
  if (error) throw error;
}

export async function updatePassword(password) {
  const c = await client();
  const { error } = await c.auth.updateUser({ password });
  if (error) throw error;
  linkResult = null;
}

export async function resendConfirmation(email) {
  const c = await client();
  const { error } = await c.auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirectTo() } });
  if (error) throw error;
}

export async function signInWithGoogle() {
  const c = await client();
  const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo() } });
  if (error) throw error;
}

export async function signOut() {
  const c = await client();
  await c?.auth.signOut();
  user = null;
  emit();
}

// ---------- Mis lugares ----------
const readLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || []; } catch { return []; } };
const writeLocal = (arr) => localStorage.setItem(LOCAL_KEY, JSON.stringify(arr));
const same = (a, b) => Math.abs(a.lat - b.lat) < 1e-3 && Math.abs(a.lng - b.lng) < 1e-3;

export async function listPlaces() {
  if (!user) return readLocal();
  const { data, error } = await sb.from('places').select('id,name,department,lat,lng,crops,notes').order('position').order('created_at');
  if (error) throw error;
  return data.map((p) => ({ ...p, dep: p.department || '' }));
}

export async function savePlace(p) {
  const row = { name: (p.name || 'Mi lugar').slice(0, 80), department: p.dep || null, lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) };
  if (!user) {
    const arr = readLocal();
    if (arr.some((x) => same(x, row))) return;
    arr.push({ ...row, id: crypto.randomUUID(), dep: row.department || '' });
    writeLocal(arr);
    return;
  }
  const existing = await listPlaces();
  if (existing.some((x) => same(x, row))) return;
  const { error } = await sb.from('places').insert({ ...row, position: existing.length });
  if (error) throw error;
}

export async function deletePlace(id) {
  if (!user) { writeLocal(readLocal().filter((p) => p.id !== id)); return; }
  const { error } = await sb.from('places').delete().eq('id', id);
  if (error) throw error;
}

export async function findPlace(p) {
  const arr = await listPlaces();
  return arr.find((x) => same(x, p)) || null;
}

// Al iniciar sesión, los lugares guardados sin cuenta pasan a la cuenta.
let migrating = null;
function migrateLocalPlaces() {
  migrating = migrating || (async () => {
    const local = readLocal();
    if (!local.length || !user) return;
    try {
      for (const p of local) await savePlace(p);
      writeLocal([]);
    } catch (e) {
      console.warn('No se pudieron migrar los lugares locales', e);
    }
  })().finally(() => { migrating = null; });
  return migrating;
}

// ---------- Perfil ----------
export async function getProfile() {
  if (!user) return null;
  const { data, error } = await sb.from('profiles').select('full_name,prefs').eq('id', user.id).maybeSingle();
  if (error) throw error;
  return { full_name: data?.full_name ?? user.user_metadata?.full_name ?? '', prefs: data?.prefs || {} };
}

export async function updateName(fullName) {
  const name = String(fullName || '').trim().slice(0, 120);
  const { error } = await sb.from('profiles').update({ full_name: name || null }).eq('id', user.id);
  if (error) throw error;
  // también en los metadatos de la sesión, para mostrarlo sin consultar la tabla
  const { data, error: e2 } = await sb.auth.updateUser({ data: { full_name: name } });
  if (e2) throw e2;
  user = data.user || user;
  emit();
}

export async function renamePlace(id, name) {
  const { error } = await sb.from('places').update({ name: String(name).trim().slice(0, 80) || 'Mi lugar' }).eq('id', id);
  if (error) throw error;
}

/** Borra la cuenta y todos sus datos (lugares, alertas, perfil). No se puede deshacer. */
export async function deleteAccount() {
  const { error } = await sb.rpc('delete_my_account');
  if (error) throw error;
  await sb.auth.signOut({ scope: 'local' }).catch(() => {});
  user = null;
  try { localStorage.removeItem(LOCAL_KEY); } catch { /* nada */ }
  emit();
}

// ---------- Alertas por correo ----------
// kind: 'rain_day_mm' (lluvia de mañana ≥ X mm) · 'rain_prob' (prob. ≥ X %) · 'dry_spell_days' (≥ X días sin lluvia)
export const ALERT_KINDS = {
  rain_day_mm: { label: 'Lluvia mañana ≥', unit: 'mm', def: 20, min: 1, max: 300 },
  rain_prob: { label: 'Probabilidad mañana ≥', unit: '%', def: 80, min: 10, max: 100 },
  dry_spell_days: { label: 'Días seguidos sin lluvia ≥', unit: 'días', def: 5, min: 2, max: 7 },
  flood_risk: { label: 'Río cercano:', unit: '', def: 2, min: 2, max: 4, options: [[2, 'desbordamiento posible'], [3, 'desbordamiento probable'], [4, 'creciente extrema']] },
  heat_stress: { label: 'Calor para el ganado, THI ≥', unit: 'THI', def: 79, min: 68, max: 99 },
};

export async function listAlerts() {
  if (!user) return [];
  const { data, error } = await sb.from('alerts').select('id,place_id,kind,threshold,enabled,last_sent_at');
  if (error) throw error;
  return data;
}

export async function saveAlert(placeId, kind, threshold, enabled) {
  const { error } = await sb.from('alerts').upsert(
    { place_id: placeId, kind, threshold: +threshold, enabled: !!enabled },
    { onConflict: 'place_id,kind' },
  );
  if (error) throw error;
}

// ---------- Asistente con IA (Supabase Edge Function «asistente») ----------
/**
 * Envía la conversación y el contexto del lugar; llama onText(trozo) a medida que llega la respuesta.
 * Devuelve { left } (preguntas que quedan hoy). Lanza Error con un mensaje para mostrar al usuario.
 */
export async function askAssistant({ messages, context, onText, signal }) {
  const c = await client();
  if (!c) throw new Error('El asistente necesita las cuentas de usuario activadas.');
  const { data } = await c.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Inicia sesión para usar el asistente.');
  let r;
  try {
    r = await fetch(`${URL_}/functions/v1/${import.meta.env.VITE_AI_FUNCTION || 'asistente'}`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: KEY },
      body: JSON.stringify({ messages, context }),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('No hay conexión con el asistente. Revisa tu internet.');
  }
  if (!r.ok || !r.body) {
    const b = await r.json().catch(() => null);
    throw new Error(b?.error || (r.status === 404 ? 'El asistente aún no está publicado.' : `El asistente no respondió (HTTP ${r.status}).`));
  }
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', left = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 2);
      if (!line.startsWith('data:')) continue;
      const ev = JSON.parse(line.slice(5));
      if (ev.error) throw new Error(ev.error);
      if (ev.t) onText(ev.t);
      if (ev.done) left = ev.left;
    }
  }
  return { left };
}

// ---------- Simulador de mejoras con fotos (Supabase Edge Function «simulador») ----------
/**
 * body = { action: 'analizar', image, context } | { action: 'simular', image, change, wide }
 * image: JPEG en base64 (sin el prefijo data:). Las fotos no se guardan en ningún lado.
 */
export async function callSimulator(body, { signal } = {}) {
  const c = await client();
  if (!c) throw new Error('El simulador necesita las cuentas de usuario activadas.');
  const { data } = await c.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Inicia sesión para usar el simulador.');
  let r;
  try {
    r = await fetch(`${URL_}/functions/v1/${import.meta.env.VITE_SIM_FUNCTION || 'simulador'}`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: KEY },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('No hay conexión con el simulador. Revisa tu internet.');
  }
  const b = await r.json().catch(() => null);
  if (!r.ok || !b) throw new Error(b?.error || (r.status === 404 ? 'El simulador aún no está publicado.' : `El simulador no respondió (HTTP ${r.status}).`));
  return b;
}
