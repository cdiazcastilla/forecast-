# Supabase · cuentas de usuario y datos por usuario

Cada usuario tiene su propio "universo": sus lugares guardados (fincas, lotes,
municipios), su perfil y sus alertas por correo. Nadie puede ver ni tocar los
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
4. **Auth → Sign In / Providers → Email**: activado, *Confirm email* activado, longitud mínima de contraseña 8.
   Google (opcional): OAuth Client tipo *Web* en Google Cloud con redirect URI
   `https://<proyecto>.supabase.co/auth/v1/callback`; pegar Client ID y Secret en Supabase.
5. **Correos de Deepr Labs (SMTP propio con Resend)**
   1. resend.com → Domains → Add domain → `deeprvoice.com`.
   2. Copiar los registros DNS que da Resend (DKIM `resend._domainkey`, MX y SPF de `send`) en
      Cloudflare → DNS, con la nube **gris** (DNS only). No tocan el correo actual del dominio. Esperar *Verified*.
   3. Resend → API Keys → crear una con permiso *Sending access*. Pegarla **directo en Supabase**, nunca en el chat ni en el repo.
   4. Supabase → Auth → **SMTP Settings** → Enable custom SMTP:
      host `smtp.resend.com`, puerto `465`, usuario `resend`, contraseña = API key de Resend,
      remitente `no-reply@deeprvoice.com`, nombre `Deepr Labs`.
   5. Auth → **Rate Limits**: subir "emails per hour" (p. ej. 100).
   6. Auth → **Email Templates**: pegar las plantillas de `supabase/templates/` con estos asuntos:

      | Plantilla en Supabase | Archivo | Asunto |
      |---|---|---|
      | Confirm signup | `confirm-signup.html` | Confirma tu correo · Deepr Forecast |
      | Reset password | `reset-password.html` | Crea una nueva contraseña · Deepr Forecast |
      | Magic link | `magic-link.html` | Tu enlace para ingresar · Deepr Forecast |
      | Change email address | `change-email.html` | Confirma tu nuevo correo · Deepr Forecast |

      Las plantillas usan `token_hash`, así el enlace funciona aunque se abra en otro navegador o en el celular.
6. **Conectar la web**: la Project URL y la clave *publishable* (`sb_publishable_...`) van en
   `.env.production` (son públicas). La clave secreta (`sb_secret_...`) **nunca** va en el repo ni en la web;
   sólo en GitHub → Settings → Secrets, para el backend de alertas.

7. **Alertas por correo y borrar cuenta**: SQL Editor → pegar `migrations/20261210000000_alerts_profile.sql` → Run.
   Crea `alert_targets()` (sólo la puede usar la clave secreta) y `delete_my_account()` (cada usuario borra la suya).
8. **Alertas de ríos y de calor para el ganado**: SQL Editor → pegar `migrations/20261211000000_farm_alerts.sql` → Run.
9. **Secretos del backend de alertas** (GitHub → Settings → Secrets and variables → Actions → New repository secret):
   - `SUPABASE_SERVICE_KEY`: Supabase → Project Settings → API Keys → *Secret keys* → crear una nueva (`sb_secret_...`).
   - `RESEND_API_KEY`: Resend → API Keys → crear una con *Sending access* (puede ser distinta a la del SMTP).
   Nunca en el chat ni en el repo. Para probar sin enviar: Actions → *Alertas de lluvia por correo* → Run workflow
   (con *Prueba* marcada sólo muestra lo que enviaría).

10. **Asistente con IA** (pestaña *🤖 Asistente IA* del análisis del lugar):
   - SQL Editor → pegar `migrations/20261212000000_ai_assistant.sql` → Run (cupo diario de preguntas por usuario).
   - Clave de Claude: en [console.anthropic.com](https://console.anthropic.com) → API Keys → crear una. Guardarla en
     Supabase → Edge Functions → Secrets → `ANTHROPIC_API_KEY`. Nunca en el chat, el repo ni la web.
     Conviene poner un límite de gasto mensual en la consola de Anthropic (Settings → Limits).
   - Publicar la función: crear un token en Supabase → Account → Access Tokens y guardarlo en GitHub → Settings →
     Secrets → `SUPABASE_ACCESS_TOKEN`; luego Actions → *Publicar asistente IA* → Run workflow (y se vuelve a publicar
     sola con cada cambio en `supabase/functions/`).
   - Opcionales (Edge Functions → Secrets): `ASSISTANT_DAILY_LIMIT` (preguntas por usuario y día, 25 por defecto),
     `ASSISTANT_MODEL` (`claude-opus-5-5` por defecto), `ASSISTANT_EFFORT` (`low` por defecto; `medium` razona más).
   - El consumo por usuario y día (preguntas y tokens) queda en la tabla `ai_usage`.

## Desarrollo local

```bash
cp .env.example .env.local   # y rellenar
npm run dev
```

## Probar la seguridad

El SQL se probó sobre Postgres 16 con dos usuarios: B no ve, edita ni borra lugares de A,
no puede crear filas a nombre de A ni colgar alertas en lugares ajenos, y `anon` no tiene permiso.
