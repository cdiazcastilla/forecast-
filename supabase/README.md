# Supabase · cuentas de usuario y datos por usuario

Cada usuario tiene su propio "universo": sus lugares guardados (fincas, lotes,
municipios), su perfil y, más adelante, sus alertas. Nadie puede ver ni tocar los
datos de otro: lo garantiza Postgres con **Row Level Security (RLS)**, no el frontend.

## Modelo de datos

| Tabla | Qué guarda | Regla |
|---|---|---|
| `profiles` | nombre y preferencias (`prefs` jsonb) | se crea sola al registrarse (trigger); cada quien lee/edita el suyo |
| `places` | lugares guardados: nombre, departamento, lat/lng, cultivos, notas, orden | sólo el dueño; máx. 100 por usuario |
| `alerts` | alertas por lugar (lluvia diaria ≥ X mm, prob. ≥ X %, días secos) | sólo el dueño; el lugar debe ser suyo (FK compuesta); `last_sent_at` sólo lo escribe el backend |

Visitantes sin sesión (`anon`) no tienen acceso a ninguna tabla. Sin sesión, la app
guarda los lugares en el navegador y los sube a la cuenta al iniciar sesión.

## Puesta en marcha (una vez)

1. **Crear el proyecto** en supabase.com → New project (región: `South America (São Paulo)` para menor latencia desde Colombia).
2. **Crear las tablas**: SQL Editor → New query → pegar `migrations/20261209000000_init.sql` → Run.
3. **Auth → URL Configuration**
   - Site URL: `https://forecast.deeprvoice.com`
   - Redirect URLs: `https://forecast.deeprvoice.com/**` y `http://localhost:5173/**` (desarrollo)
4. **Auth → Providers**
   - Email: activado (enlace mágico). Recomendado: *Confirm email* activado.
   - Google (opcional): crear un OAuth Client en Google Cloud Console (tipo *Web*), con
     redirect URI `https://<tu-proyecto>.supabase.co/auth/v1/callback`; pegar Client ID y Secret en Supabase.
5. **Correo** (recomendado): Auth → SMTP Settings con un proveedor propio (p. ej. Resend) y remitente
   `no-reply@deeprvoice.com`. El correo de prueba de Supabase sólo permite unos pocos envíos por hora.
   Opcional: traducir las plantillas en Auth → Email Templates (Magic Link).
6. **Conectar la web**: en GitHub → repo → Settings → Secrets and variables → Actions → pestaña **Variables**:
   - `SUPABASE_URL` = Project URL (Settings → API)
   - `SUPABASE_ANON_KEY` = anon / publishable key (¡nunca la `service_role`!)
   - `AUTH_GOOGLE` = `1` sólo si activaste Google
   Luego relanzar el despliegue.

## Desarrollo local

```bash
cp .env.example .env.local   # y rellenar
npm run dev
```

## Probar la seguridad

El SQL se probó sobre Postgres 16 con dos usuarios: B no ve, edita ni borra lugares de A,
no puede crear filas a nombre de A ni colgar alertas en lugares ajenos, y `anon` no tiene permiso.
