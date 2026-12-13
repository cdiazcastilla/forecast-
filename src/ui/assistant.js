// Asistente con IA dentro del «Análisis del lugar»: chat que conoce los datos del punto (clima, suelo,
// relieve, ríos, cultivos, ganado) y responde en streaming desde la Edge Function «asistente» (Claude).
import { droughtContext } from './drought.js';
import { AUTH_ENABLED, currentUser, askAssistant } from '../data/auth.js';
import { EXPOSURE_TEXT } from '../data/terrain.js';
import { RIVER_LEVELS, FARM_RISK } from '../data/rivers.js';
import { DRAINAGE_TEXT, phText, wetnessText } from '../data/soil.js';
import { THI_LEVELS } from '../data/livestock.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = (v) => (v == null || Number.isNaN(v) ? '?' : Math.round(v));
const r1 = (v) => (v == null || Number.isNaN(v) ? '?' : Math.round(v * 10) / 10);

/** Resumen en texto de todo lo que la web sabe del lugar, para dárselo a la IA como contexto. */
export function siteContext(D, ctx) {
  const L = [];
  const { loc } = ctx;
  // (vale aunque la función del servidor aún tenga la versión anterior de las instrucciones)
  L.push('Nota de estilo de Deepr Forecast: no nombres proveedores de datos, agencias ni modelos meteorológicos concretos; si preguntan de dónde salen los datos, di que se combinan modelos meteorológicos globales, observación satelital y mapas mundiales de suelo y relieve, con el detalle en la página «Fuentes de datos».');
  L.push(`Lugar: ${loc.name}${loc.dep ? ` (${loc.dep})` : ''} · lat ${loc.lat.toFixed(4)}, lon ${loc.lng.toFixed(4)} · fecha local ${ctx.todayKey}`);
  const c = ctx.climate;
  if (c) {
    L.push(`Clima normal (2015–2024): temperatura media ${r1(c.temp)} °C, lluvia ${r0(c.rain)} mm/año, ${c.dryMonths} meses secos (<60 mm)`
      + `${c.tminAbs != null ? `, mínima típica del año ${r1(c.tminAbs)} °C` : ''}${c.tmaxHot != null ? `, máxima media del mes más caluroso ${r1(c.tmaxHot)} °C` : ''}`
      + `${c.rainCV != null ? `, variabilidad de la lluvia entre años ${r0(c.rainCV * 100)} %` : ''}.`);
    if (c.monthly?.length === 12) L.push(`Lluvia normal por mes (ene→dic, mm): ${c.monthly.map((m) => r0(m.rain ?? m)).join(', ')}.`);
  }
  const d = ctx.daily;
  if (d?.time?.length) {
    L.push('Pronóstico diario (fecha: lluvia mm, prob. máx %, T mín–máx °C):');
    const i0 = Math.max(0, d.time.indexOf(ctx.todayKey));
    L.push(d.time.slice(i0, i0 + 10).map((t, k) => {
      const i = i0 + k, lo = d.temperature_2m_min?.[i], hi = d.temperature_2m_max?.[i];
      return `${t}: ${r1(d.precipitation_sum?.[i])} mm, ${r0(d.precipitation_probability_max?.[i])} %${lo != null && hi != null ? `, ${r0(lo)}–${r0(hi)} °C` : ''}`;
    }).join('; '));
  }
  const T = D.T;
  if (T) {
    L.push(`Relieve (modelo de elevación ~90 m): ${T.form}; altitud ${r0(T.elev)} m; pendiente ${r0(T.slope)} % en el punto y ${r0(T.slopeArea)} % de media en 1 km; `
      + `orientación ${T.slope < 2 ? 'plano' : T.aspect}; ${r0(T.hand)} m sobre el punto más bajo en 2,5 km; desnivel en 5 km ${r0(T.relief)} m (${r0(T.minWide)}–${r0(T.maxWide)} m); `
      + `exposición a inundación ${EXPOSURE_TEXT[T.floodExposure]}.`
      + (T.refuge ? ` Zona alta más cercana: ${r1(T.refuge.km)} km al ${T.refuge.dir}, ${r0(T.refuge.dz)} m más alta.` : ''));
  } else L.push('Relieve: sin datos.');
  const S = D.S;
  if (S) {
    L.push(`Suelo 0–30 cm (mapa mundial de suelos, 250 m): textura ${S.texture} (arcilla ${r0(S.clay)} %, arena ${r0(S.sand)} %, limo ${r0(S.silt)} %); pH ${r1(S.ph)} (${phText(S.ph)})`
      + `${S.phSub != null ? `, pH a 30–100 cm ${r1(S.phSub)}` : ''}; materia orgánica ${r1(S.om)} %; CIC ${r0(S.cec)} cmol/kg; drenaje ${DRAINAGE_TEXT[S.drainage]}`
      + `${S.claySub != null ? `; arcilla a 30–100 cm ${r0(S.claySub)} %` : ''}${S.fc != null ? `; capacidad de campo ${r0(S.fc * 100)} % vol., punto de marchitez ${r0(S.wp * 100)} % vol.` : ''}.`
      + (S.wrb ? ` Tipo de suelo (WRB): ${S.wrb.name}${S.wrb.desc ? ` – ${S.wrb.desc}` : ''}.` : ''));
  } else L.push(D.soil?.ok && D.soil.v?.none ? 'Suelo: el punto es agua, ciudad o roca en el mapa de suelos.' : 'Suelo: sin datos.');
  if (D.water?.ok) {
    const w = D.water.v;
    L.push(`Humedad del suelo ahora (m³/m³): superficie ${r1((w.surface ?? 0) * 100) / 100}, raíces 9–27 cm ${r1((w.root ?? 0) * 100) / 100}, 27–81 cm ${r1((w.deep ?? 0) * 100) / 100}; temperatura del suelo ${r0(w.soilTemp)} °C. `
      + `Próximos 7 días: lluvia ${r0(w.rain7)} mm vs evapotranspiración ${r0(w.et07)} mm; 16 días: ${r0(w.rain16)} vs ${r0(w.et016)} mm.`);
  }
  if (D.deep?.ok) {
    const p = D.deep.v;
    L.push(`Agua en el subsuelo (${p.period}): a 1–2,5 m está ${wetnessText(p.deepRank)} (percentil ${r0(p.deepRank * 100)} frente a ${p.years} años en la misma época)`
      + `${p.midRank != null ? `; a 0,3–1 m ${wetnessText(p.midRank)}` : ''}. Indicador de recarga, no medición de un acuífero.`);
  }
  if (D.river?.ok) {
    const R = D.river.v, st = R.stats;
    L.push(`Río más cercano (modelo hidrológico global): riesgo de inundación para el predio ${FARM_RISK[R.farmRisk].name}; nivel del río en 15 días: ${RIVER_LEVELS[R.riverLevel].name}`
      + `${R.first ? ` desde ${R.first.date}` : ''}. Caudal hoy ${r0(R.now?.med ?? R.now?.q)} m³/s, normal ${r0(st.median)}, pico pronosticado ${r0(R.peak?.med)} m³/s el ${R.peak?.date ?? '?'}; `
      + `crecientes de 2/5/20 años ${r0(st.q2)}/${r0(st.q5)}/${r0(st.q20)} m³/s; máximo desde 1984 ${r0(st.record)} m³/s${st.recordDate ? ` (${st.recordDate})` : ''}.`
      + `${R.small ? ' Es un río pequeño o quebrada: el modelo hidrológico es poco fiable aquí.' : ''}${R.rainNote ? ` ${R.rainNote}.` : ''}`);
  } else L.push('Río: sin datos del modelo hidrológico para este punto.');
  if (D.crops?.length) {
    L.push('Aptitud de cultivos (0–95 %, clima + suelo + terreno; factor que más limita):');
    L.push(D.crops.slice(0, 12).map((x) => `${x.name} ${x.score} % ${x.level.label}${x.limiting ? ` (limita: ${x.limiting.label})` : ''}`).join('; '));
  }
  if (D.forages?.length) {
    L.push('Pastos y forrajes más aptos:');
    L.push(D.forages.slice(0, 8).map((f) => `${f.name} ${f.score} % ${f.level.label} (carga ${f.carga} UGG/ha${f.notes?.[0] ? `; ${f.notes[0]}` : ''})`).join('; '));
  }
  if (D.heat?.length) L.push(`Estrés por calor del ganado (THI máximo por día): ${D.heat.map((h) => `${h.date} ${r0(h.thiMax)} ${THI_LEVELS[h.lv].name}${h.frost ? ', helada' : ''}`).join('; ')}.`);
  if (D.pasture) L.push(`Pasto en 2 semanas: ${D.pasture.state} (balance lluvia − evaporación ${r0(D.pasture.balance)} mm). ${D.pasture.tip || ''}`);
  if (ctx.drought) L.push(droughtContext(ctx.drought));
  if (ctx.places?.length) L.push(`Otras fincas guardadas por el usuario: ${ctx.places.map((p) => `${p.name} (${r1(p.km)} km)`).join('; ')}.`);
  return L.join('\n');
}

// ---------- markdown mínimo y seguro ----------
function md(src) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  const out = []; let list = null;
  const flush = () => { if (list) { out.push(`<${list.t}>${list.items.map((i) => `<li>${i}</li>`).join('')}</${list.t}>`); list = null; } };
  for (const raw of src.split('\n')) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { if (list?.t !== 'ul') { flush(); list = { t: 'ul', items: [] }; } list.items.push(inline(m[1])); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list?.t !== 'ol') { flush(); list = { t: 'ol', items: [] }; } list.items.push(inline(m[1])); continue; }
    flush();
    if (!line.trim()) continue;
    if ((m = line.match(/^#{1,4}\s+(.*)/))) out.push(`<p class="h">${inline(m[1])}</p>`);
    else out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('');
}

const SUGGEST = [
  '¿Qué me conviene sembrar aquí este semestre y cuándo?',
  'Tengo 40 vacas: ¿debo moverlas a tierras altas en los próximos días?',
  '¿Qué pasto me recomiendas para estos potreros y por qué?',
  '¿Cómo mejoro este suelo antes de sembrar?',
  '¿Cómo viene el agua en el subsuelo? ¿Me conviene hacer un pozo o un reservorio?',
];

const chats = new Map(); // conversación por lugar (se conserva mientras la página está abierta)

/** Monta el chat en `el`. getContext() devuelve el texto del contexto del lugar. */
export function mountChat(el, { loc, getContext, onLogin }) {
  const key = `${loc.lat.toFixed(4)},${loc.lng.toFixed(4)}`;
  if (!chats.has(key)) chats.set(key, { msgs: [], busy: false, left: null });
  const chat = chats.get(key);
  if (!AUTH_ENABLED || !currentUser()) {
    el.innerHTML = `<div class="ai-gate"><span>🤖</span><b>Asistente agropecuario con IA</b>
      <p>Pregúntale en tus palabras qué sembrar, cómo manejar tu ganado o qué hacer ante una creciente. Conoce el clima, el suelo, el relieve y los ríos de este punto.</p>
      ${AUTH_ENABLED ? '<button class="btn" data-login>Inicia sesión para usarlo</button>' : '<p class="dim">Disponible con una cuenta de Deepr Forecast.</p>'}</div>`;
    el.querySelector('[data-login]')?.addEventListener('click', onLogin);
    return;
  }
  el.innerHTML = `<div class="ai-chat">
    <div class="ai-log" aria-live="polite"></div>
    <div class="ai-sug">${SUGGEST.map((s) => `<button>${esc(s)}</button>`).join('')}</div>
    <form class="ai-form"><textarea rows="2" maxlength="2000" placeholder="Escribe tu pregunta sobre esta finca…"></textarea><button class="btn" type="submit">Enviar</button></form>
    <small class="ai-foot dim">Respuestas generadas por IA con los datos de esta página. Pueden equivocarse: confirma lo importante con un agrónomo o un veterinario.<span class="ai-left"></span></small>
  </div>`;
  const log = el.querySelector('.ai-log'), form = el.querySelector('form'), ta = form.querySelector('textarea'), btn = form.querySelector('button');
  const sug = el.querySelector('.ai-sug');
  const bubble = (m) => `<div class="ai-msg ${m.role}${m.err ? ' err' : ''}">${m.role === 'user' ? `<p>${esc(m.content)}</p>` : md(m.content) || '<p class="dim">Pensando…</p>'}</div>`;
  const draw = () => {
    log.innerHTML = chat.msgs.length ? chat.msgs.map(bubble).join('')
      : '<div class="ai-msg assistant"><p>Hola 👋 Soy el asistente de Deepr Forecast. Ya tengo los datos de este lugar: clima, suelo, relieve, ríos, cultivos y pastos. ¿En qué te ayudo?</p></div>';
    sug.hidden = chat.msgs.length > 0;
    btn.disabled = chat.busy; ta.disabled = chat.busy;
    el.querySelector('.ai-left').textContent = chat.left != null ? ` · Te quedan ${chat.left} preguntas hoy.` : '';
    log.scrollTop = log.scrollHeight;
  };
  async function send(text) {
    text = text.trim();
    if (!text || chat.busy) return;
    chat.msgs.push({ role: 'user', content: text });
    const ans = { role: 'assistant', content: '' };
    chat.msgs.push(ans);
    chat.busy = true; ta.value = ''; draw();
    try {
      const history = chat.msgs.filter((m) => m !== ans && !m.err).map(({ role, content }) => ({ role, content }));
      const res = await askAssistant({
        messages: history, context: await getContext(),
        onText: (t) => { ans.content += t; chat.view?.update(ans); },
      });
      chat.left = res.left;
    } catch (e) {
      ans.content = e.message || 'Algo falló. Intenta de nuevo.'; ans.err = true;
      // la pregunta que falló no se cuenta en el historial que se envía la próxima vez
      chat.msgs[chat.msgs.length - 2].err = true;
    }
    chat.busy = false;
    chat.view?.draw();
  }
  // la vista activa (si el usuario cambia de pestaña y vuelve, la respuesta sigue llegando aquí)
  let pending = false;
  chat.view = {
    draw: () => { if (log.isConnected) draw(); },
    update: (ans) => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        const last = log.lastElementChild;
        if (log.isConnected && last) { last.innerHTML = md(ans.content); log.scrollTop = log.scrollHeight; }
      });
    },
  };
  form.onsubmit = (e) => { e.preventDefault(); send(ta.value); };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(ta.value); } };
  sug.querySelectorAll('button').forEach((b) => (b.onclick = () => send(b.textContent)));
  draw();
  if (!chat.busy) ta.focus({ preventScroll: true });
}
