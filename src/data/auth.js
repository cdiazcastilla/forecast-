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
