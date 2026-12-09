"""Alertas de lluvia por correo · Deepr Forecast.

Se ejecuta cada hora (GitHub Actions). Para cada alerta activa de cada usuario:
  1. Pide el pronóstico diario del lugar a Open-Meteo (en la zona horaria del lugar).
  2. Si en el lugar ya son entre las 17:00 y las 21:59, y la alerta no se envió hoy,
     evalúa la condición para mañana (lluvia ≥ X mm, probabilidad ≥ X %, X días secos,
     estrés por calor del ganado THI ≥ X) o para los próximos 10 días (río desbordado, nivel ≥ X).
  3. Envía UN correo por usuario con todas sus alertas cumplidas (Resend, remitente Deepr Labs)
     y marca last_sent_at para no repetir el mismo día.

Variables de entorno (GitHub → Settings → Secrets):
  SUPABASE_URL           https://<proyecto>.supabase.co
  SUPABASE_SERVICE_KEY   clave secreta (sb_secret_...) — sólo aquí, nunca en la web
  RESEND_API_KEY         clave de Resend (re_...) con permiso de envío
Opcionales: ALERTS_FROM ("Deepr Labs <alertas@deeprvoice.com>"), SITE_URL,
            ALERTS_DRY_RUN=1 (no envía ni marca; imprime lo que haría), ALERTS_FORCE_HOUR=1 (ignora la hora local).

Sólo usa la biblioteca estándar de Python.
"""
from __future__ import annotations

import html
import math
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone

SEND_FROM_HOUR, SEND_TO_HOUR = 17, 22  # ventana local de envío [17:00, 22:00)
UA = 'deepr-forecast-alerts/1.0'
OM = 'https://api.open-meteo.com/v1/forecast'
FLOOD = 'https://flood-api.open-meteo.com/v1/flood'
DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']


def env(name: str, default: str | None = None) -> str:
    v = os.environ.get(name, default)
    if v is None or v == '':
        sys.exit(f'Falta la variable {name}')
    return v


def http(method: str, url: str, headers: dict | None = None, body=None, timeout=40):
    data = None if body is None else json.dumps(body).encode()
    h = {'User-Agent': UA, 'Accept': 'application/json', **(headers or {})}
    if data is not None:
        h['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        msg = e.read().decode(errors='replace')[:400]
        raise RuntimeError(f'{method} {url.split("?")[0]} → HTTP {e.code}: {msg}') from None


# ---------------- Supabase ----------------
class Supabase:
    def __init__(self, url: str, key: str):
        self.base = url.rstrip('/')
        self.h = {'apikey': key}
        if key.startswith('eyJ'):  # clave service_role antigua (JWT)
            self.h['Authorization'] = f'Bearer {key}'

    def targets(self) -> list[dict]:
        return http('POST', f'{self.base}/rest/v1/rpc/alert_targets', self.h, {}) or []

    def mark_sent(self, ids: list[str], when: datetime):
        if not ids:
            return
        q = urllib.parse.quote(f'in.({",".join(ids)})')
        http('PATCH', f'{self.base}/rest/v1/alerts?id={q}', {**self.h, 'Prefer': 'return=minimal'},
             {'last_sent_at': when.isoformat()})


# ---------------- Open-Meteo ----------------
def forecasts(points: list[tuple[float, float]]) -> dict:
    """Pronóstico diario de 8 días para muchos puntos (peticiones de 50)."""
    out = {}
    for i in range(0, len(points), 50):
        chunk = points[i:i + 50]
        qs = urllib.parse.urlencode({
            'latitude': ','.join(f'{p[0]:.3f}' for p in chunk),
            'longitude': ','.join(f'{p[1]:.3f}' for p in chunk),
            'timezone': 'auto', 'forecast_days': 8,
            'daily': 'precipitation_sum,precipitation_probability_max',
            'hourly': 'temperature_2m,relative_humidity_2m',
        })
        r = http('GET', f'{OM}?{qs}')
        r = r if isinstance(r, list) else [r]
        for p, fc in zip(chunk, r):
            out[p] = fc
    return out


# ---------------- Ríos (GloFAS) ----------------
RIVER_NAMES = {2: 'desbordamiento posible', 3: 'desbordamiento probable', 4: 'creciente extrema'}


def river(lat: float, lng: float, today: str) -> dict | None:
    """Caudal del río más cercano: crecientes de 2/5/20 años (Gumbel, desde 1984) y pronóstico de 10 días.
    Misma regla que la web (src/data/rivers.js). None si no hay río representable."""
    end = (datetime.fromisoformat(today) - timedelta(days=2)).date().isoformat()
    h = http('GET', f"{FLOOD}?{urllib.parse.urlencode({'latitude': f'{lat:.3f}', 'longitude': f'{lng:.3f}', 'daily': 'river_discharge', 'start_date': '1984-01-01', 'end_date': end})}", timeout=90)
    t, q = h['daily']['time'], h['daily']['river_discharge']
    by_year: dict[str, float] = {}
    vals = []
    for d, v in zip(t, q):
        if v is None:
            continue
        vals.append(v)
        by_year[d[:4]] = max(by_year.get(d[:4], 0), v)
    if len(vals) < 3650:
        return None
    maxima = [v for y, v in by_year.items() if y != end[:4]]
    mu = sum(maxima) / len(maxima)
    sd = (sum((v - mu) ** 2 for v in maxima) / len(maxima)) ** 0.5
    beta = sd * 6 ** 0.5 / 3.141592653589793
    u = mu - 0.5772 * beta
    rp = lambda T: u - beta * math.log(-math.log(1 - 1 / T))
    vals.sort()
    median = vals[len(vals) // 2]
    if median < 2:  # quebrada: GloFAS no es fiable, no se alerta
        return None
    q2, q5, q20 = rp(2), rp(5), rp(20)
    lvl = lambda v: 0 if v is None else 4 if v >= q20 else 3 if v >= q5 else 2 if v >= q2 else 0
    f = http('GET', f"{FLOOD}?{urllib.parse.urlencode({'latitude': f'{lat:.3f}', 'longitude': f'{lng:.3f}', 'daily': 'river_discharge_median,river_discharge_max', 'forecast_days': 10})}")
    D = f['daily']
    days = [(d, lvl(m), lvl(x), m) for d, m, x in zip(D['time'], D['river_discharge_median'], D['river_discharge_max']) if d >= today]
    if not days:
        return None
    level = max(max(d[1] for d in days), max(d[2] for d in days) - 1)
    first = next((d for d in days if d[1] >= 2), None) or next((d for d in days if d[2] >= 2), None)
    peak = max(days, key=lambda d: d[3] or 0)
    return {'level': level, 'first': first[0] if first else None, 'peak': peak[3] or 0, 'q2': q2, 'median': median}


def max_thi(fc: dict, day: str) -> tuple[float, float] | None:
    """THI máximo (índice temperatura-humedad del ganado) y temperatura máxima del día, del pronóstico horario."""
    H = fc.get('hourly') or {}
    best = None
    for t, T, rh in zip(H.get('time', []), H.get('temperature_2m', []), H.get('relative_humidity_2m', [])):
        if not t.startswith(day) or T is None or rh is None:
            continue
        v = (1.8 * T + 32) - (0.55 - 0.0055 * rh) * (1.8 * T - 26)
        if best is None or v > best[0]:
            best = (v, T)
    return best


THI_TIPS = [(79, 'estrés leve: agua fresca a voluntad y sombra'),
            (89, 'estrés moderado: pastorear temprano y al atardecer, no mover ganado al mediodía'),
            (99, 'estrés severo: sombra obligatoria, agua extra y no transportar animales'),
            (999, 'emergencia: riesgo de muerte por calor, refrescar a los animales y suspender manejos')]


# ---------------- Reglas ----------------
def evaluate(t: dict, fc: dict, now_utc: datetime, river_of=None) -> dict | None:
    """Devuelve el mensaje si la alerta se cumple y toca enviarla ahora; si no, None."""
    off = timedelta(seconds=fc.get('utc_offset_seconds', 0))
    local = now_utc + off
    force = os.environ.get('ALERTS_FORCE_HOUR') == '1'
    if not force and not (SEND_FROM_HOUR <= local.hour < SEND_TO_HOUR):
        return None
    last = t.get('last_sent_at')
    if last:
        last_local = datetime.fromisoformat(last.replace('Z', '+00:00')) + off
        if last_local.date() == local.date():
            return None  # ya se envió hoy
    D = fc.get('daily') or {}
    days = D.get('time') or []
    tomorrow = (local + timedelta(days=1)).date().isoformat()
    if tomorrow not in days:
        return None
    i = days.index(tomorrow)
    mm = [v or 0 for v in D.get('precipitation_sum', [])]
    pr = [v or 0 for v in D.get('precipitation_probability_max', [])]
    thr = float(t['threshold'])
    place = t['place_name']
    wd = DIAS[datetime.fromisoformat(tomorrow).weekday()]
    k = t['kind']
    if k == 'rain_day_mm' and mm[i] >= thr:
        return {'icon': '🌧️', 'title': f'Mañana caerán ~{fmt(mm[i])} mm en {place}',
                'detail': f'{wd.capitalize()}: probabilidad de lluvia {round(pr[i])}%. Tu alerta: ≥ {fmt(thr)} mm.',
                'mm': mm[i]}
    if k == 'rain_prob' and pr[i] >= thr:
        return {'icon': '☔', 'title': f'Mañana hay {round(pr[i])}% de probabilidad de lluvia en {place}',
                'detail': f'{wd.capitalize()}: se esperan ~{fmt(mm[i])} mm. Tu alerta: ≥ {round(thr)}%.',
                'mm': mm[i]}
    if k == 'heat_stress':
        m = max_thi(fc, tomorrow)
        if m and m[0] >= thr:
            tip = next(x for lim, x in THI_TIPS if m[0] < lim)
            return {'icon': '🐄', 'title': f'Mañana calor fuerte para el ganado en {place} (THI {round(m[0])})',
                    'detail': f'{wd.capitalize()}: hasta {round(m[1])} °C. Índice temperatura-humedad {round(m[0])}, {tip}. Tu alerta: THI ≥ {round(thr)}.',
                    'mm': 50 + m[0]}
        return None
    if k == 'flood_risk':
        # un aviso cada 2 días mientras dure la creciente
        if last and (now_utc - datetime.fromisoformat(last.replace('Z', '+00:00'))).total_seconds() < 40 * 3600:
            return None
        r = river_of(t['lat'], t['lng'], local.date().isoformat()) if river_of else None
        if r and r['level'] >= thr:
            when = 'desde hoy' if r['first'] == local.date().isoformat() else (
                f"desde el {DIAS[datetime.fromisoformat(r['first']).weekday()]} {r['first'][8:10]}/{r['first'][5:7]}" if r['first'] else 'en los próximos días')
            return {'icon': '🌊', 'title': f"Río cerca de {place}: {RIVER_NAMES[min(4, r['level'])]}",
                    'detail': f"El caudal pronosticado supera la creciente que se da cada {'20' if r['level'] >= 4 else '5' if r['level'] == 3 else '2'} años, {when} "
                              f"(pico ~{fmt(r['peak'])} m³/s; normal ~{fmt(r['median'])} m³/s). Si tu finca está en tierra baja junto al cauce, "
                              f"considera mover el ganado a potreros altos. Revisa el análisis del lugar.",
                    'mm': 1000 + r['level']}
        return None
    if k == 'dry_spell_days':
        n = 0
        for v in mm[i:]:
            if v >= 1:
                break
            n += 1
        # para rachas secas, no repetir más de una vez cada `thr` días
        if last and (now_utc - datetime.fromisoformat(last.replace('Z', '+00:00'))).days < max(1, int(thr)):
            return None
        if n >= thr:
            more = '+' if n == len(mm) - i else ''
            return {'icon': '☀️', 'title': f'Se vienen {n}{more} días sin lluvia en {place}',
                    'detail': f'Desde mañana no se espera lluvia significativa (< 1 mm/día). Planea riego. Tu alerta: ≥ {int(thr)} días.',
                    'mm': 0}
    return None


def fmt(v: float) -> str:
    return f'{v:.1f}' if v < 10 else f'{round(v)}'


# ---------------- Correo ----------------
def email_html(name: str, items: list[dict], site: str) -> str:
    e = html.escape
    rows = ''.join(f'''
          <tr><td style="padding:12px 14px;border:1px solid #e3e8ef;border-radius:10px;background:#f8fafd;">
            <div style="font-size:16px;font-weight:700;color:#0b1424;line-height:1.35;">{it['icon']} {e(it['title'])}</div>
            <div style="font-size:13px;color:#5f6f86;line-height:1.5;margin-top:4px;">{e(it['detail'])}</div>
            <a href="{e(it['link'])}" style="display:inline-block;margin-top:8px;font-size:13px;color:#338ced;text-decoration:none;font-weight:600;">{'Ver análisis del lugar →' if it['icon'] in ('🌊', '🐄') else 'Ver pronóstico hora a hora →'}</a>
          </td></tr><tr><td style="height:10px;"></td></tr>''' for it in items)
    hello = f'Hola {e(name)},' if name else 'Hola,'
    pre = e(items[0]['title'])
    return f'''<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>Alerta Deepr Forecast</title></head>
<body style="margin:0;padding:0;background:#eef2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c2636;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">{pre}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 4px 18px rgba(12,24,44,0.08);">
        <tr><td style="background:#0b1424;padding:22px 28px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="font-size:15px;font-weight:700;letter-spacing:2px;color:#ffffff;">DEEPR <span style="color:#66b3ff;">FORECAST</span></td>
            <td align="right"><img src="{site}/deepr-labs.png" width="110" alt="Deepr Labs" style="display:block;border:0;height:auto;"></td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:28px 28px 6px;">
          <p style="margin:0 0 6px;font-size:12px;letter-spacing:1.5px;color:#338ced;font-weight:700;">{'ALERTA DE RÍO' if any(i['icon'] == '🌊' for i in items) else 'ALERTA DEL TIEMPO'}</p>
          <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#33415a;">{hello} esto es lo que viene para tus lugares:</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows}</table>
          <p style="margin:12px 0 24px;font-size:12px;line-height:1.5;color:#7a879a;">Pronóstico con 8 modelos globales e IA; ríos con GloFAS (Copernicus). Es una estimación: revisa el panel antes de tomar decisiones importantes.</p>
        </td></tr>
        <tr><td style="padding:18px 28px;background:#f6f8fb;border-top:1px solid #e3e8ef;font-size:11.5px;line-height:1.6;color:#7a879a;">
          Recibes este correo porque activaste alertas en Deepr Forecast. Puedes cambiarlas o apagarlas en
          <a href="{site}/#perfil" style="color:#338ced;text-decoration:none;">tu perfil</a>.<br>
          Deepr Forecast · Pronóstico de lluvia con IA · Un producto de <a href="https://deeprvoice.com" style="color:#338ced;text-decoration:none;">Deepr Labs</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>'''


def email_text(name: str, items: list[dict], site: str) -> str:
    lines = [f'Hola {name},' if name else 'Hola,', '', 'Esto es lo que viene para tus lugares:', '']
    for it in items:
        lines += [f'{it["icon"]} {it["title"]}', f'   {it["detail"]}', f'   {it["link"]}', '']
    lines += ['Cambia o apaga tus alertas en tu perfil: ' + site + '/#perfil', '', 'Deepr Forecast · Deepr Labs']
    return '\n'.join(lines)


def send_email(key: str, sender: str, to: str, subject: str, html_body: str, text: str):
    return http('POST', 'https://api.resend.com/emails', {'Authorization': f'Bearer {key}'}, {
        'from': sender, 'to': [to], 'subject': subject, 'html': html_body, 'text': text,
        'headers': {'X-Entity-Ref-ID': f'deepr-alert-{datetime.now(timezone.utc):%Y%m%d%H}-{abs(hash(to)) % 10**8}'},
    })


# ---------------- Principal ----------------
def main() -> int:
    dry = os.environ.get('ALERTS_DRY_RUN') == '1'
    site = os.environ.get('SITE_URL', 'https://forecast.deeprvoice.com').rstrip('/')
    sender = os.environ.get('ALERTS_FROM', 'Deepr Labs <alertas@deeprvoice.com>')
    if not os.environ.get('SUPABASE_SERVICE_KEY') or not os.environ.get('SUPABASE_URL'):
        print('Alertas: faltan SUPABASE_URL / SUPABASE_SERVICE_KEY en los secretos; no se envía nada.')
        return 0
    sb = Supabase(env('SUPABASE_URL'), env('SUPABASE_SERVICE_KEY'))
    resend_key = os.environ.get('RESEND_API_KEY', '')
    if not resend_key and not dry:
        print('Alertas: falta RESEND_API_KEY en los secretos; no se envía nada.')
        return 0

    targets = sb.targets()
    print(f'Alertas activas: {len(targets)}')
    if not targets:
        return 0
    pts = sorted({(round(t['lat'], 3), round(t['lng'], 3)) for t in targets})
    fcs = forecasts(pts)
    now = datetime.now(timezone.utc)
    rivers: dict = {}

    def river_of(lat, lng, today):  # una consulta por lugar y por ejecución
        key = (round(lat, 2), round(lng, 2))
        if key not in rivers:
            try:
                rivers[key] = river(lat, lng, today)
            except Exception as e:
                print(f'Río no disponible en {key}: {e}', file=sys.stderr)
                rivers[key] = None
        return rivers[key]

    by_user: dict[str, dict] = defaultdict(lambda: {'items': [], 'ids': []})
    for t in targets:
        fc = fcs.get((round(t['lat'], 3), round(t['lng'], 3)))
        if not fc:
            continue
        msg = evaluate(t, fc, now, river_of)
        if not msg:
            continue
        msg['link'] = f"{site}/#{t['lat']:.4f},{t['lng']:.4f},{urllib.parse.quote(t['place_name'])}"
        u = by_user[t['user_id']]
        u.update(email=t['email'], name=(t.get('full_name') or '').split(' ')[0])
        # un mismo lugar con varias alertas cumplidas: se muestran todas, una vez cada una
        u['items'].append(msg)
        u['ids'].append(t['alert_id'])

    sent = failed = 0
    for uid, u in by_user.items():
        items = sorted(u['items'], key=lambda x: -x['mm'])
        subject = items[0]['title'] if len(items) == 1 else f"{items[0]['title']} (+{len(items) - 1} {'alerta' if len(items) == 2 else 'alertas'})"
        if dry:
            masked = u['email'][:2] + '***@' + u['email'].split('@')[-1]  # los registros de Actions pueden ser públicos
            print(f'[prueba] {masked}: {subject}')
            continue
        try:
            send_email(resend_key, sender, u['email'], subject, email_html(u['name'], items, site), email_text(u['name'], items, site))
            sb.mark_sent(u['ids'], now)
            sent += 1
        except Exception as e:  # un fallo con un usuario no detiene a los demás
            failed += 1
            print(f'Error enviando a usuario {uid[:8]}…: {e}', file=sys.stderr)
    print(f'Correos enviados: {sent} · fallidos: {failed} · usuarios con alertas cumplidas: {len(by_user)}')
    return 1 if failed and not sent else 0


if __name__ == '__main__':
    sys.exit(main())
