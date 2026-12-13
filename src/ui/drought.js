// Presentación del riesgo de sequía (tarjeta del panel y pestaña del análisis).
import { RISK, droughtText } from '../data/drought.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (r) => `${Math.round(Math.min(1, r) * 100)} %`;
const CELL = ['✓', 'bajo', 'medio', 'alto'];

/** HTML del riesgo de sequía. full = versión completa (análisis); si no, resumen para la tarjeta. */
export function droughtHTML(d, { full = false, maxCrops = 5 } = {}) {
  const tx = droughtText(d);
  const months = `<div class="dr-months">${d.months.map((m) => `
    <div class="dr-m" data-lv="${m.lv}" title="${esc(`${m.long}: las plantas obtendrían ~${pct(m.r)} del agua que necesitan · lluvia esperada ${Math.round(m.rain)} mm (normal ${Math.round(m.normal)} mm)${m.fromForecast ? '' : ' · sin pronóstico: lluvia normal'}`)}">
      <small>${m.label}${m.fromForecast ? '' : '*'}</small><i></i><b>${RISK[m.lv].short}</b><span>${pct(m.r)}</span>
    </div>`).join('')}</div>
    <p class="dr-legend dim">% = agua que lograrían usar las plantas frente a la que necesitan (sin riego).${d.months.some((m) => !m.fromForecast) ? ' * lluvia normal (fuera del pronóstico).' : ''}</p>`;

  const list = d.crops.filter((c) => c.score >= (full ? 40 : 55)).slice(0, full ? 14 : maxCrops);
  const crops = list.length ? `
    <div class="sub-head">¿Cuándo sembrar sin riego? <span class="dim small">riesgo de sequía según el mes de siembra</span></div>
    <div class="dr-wrap"><table class="dr-crops">
      <thead><tr><th></th>${d.sow.map((s) => `<th>${s.label}</th>`).join('')}</tr></thead>
      <tbody>${list.map((c) => `<tr><th title="${esc(c.perennial ? 'Se evalúa el establecimiento: 3 primeros meses tras sembrar' : `Ciclo de ~${c.months} meses`)}"><span>${c.emoji}</span>${esc(c.name)}</th>${c.byMonth.map((b) => `<td data-lv="${b.lv}"${b.key === c.best.key ? ' class="best"' : ''} title="${esc(`${c.name} sembrado en ${b.long}: ${RISK[b.lv].name.toLowerCase()} (${pct(b.r)} del agua que necesita)`)}">${CELL[b.lv]}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    ${full ? `<ul class="dr-best">${list.map((c) => `<li><b>${c.emoji} ${esc(c.name)}:</b> ${c.best.lv >= 2 ? `en los próximos 6 meses ningún mes es seguro sin riego (el menos malo: ${c.best.long}).` : `mejor sembrar en <b>${c.best.long}</b> (${RISK[c.best.lv].name.toLowerCase()}).`}${c.perennial ? ' <span class="dim">(establecimiento)</span>' : ''}</li>`).join('')}</ul>` : '<p class="dr-legend dim">El recuadro marcado es el mejor mes para sembrar cada cultivo.</p>'}` : '';

  const tips = `<ul class="dr-tips">${tx.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
  const note = full ? `<p class="an-note">Cómo se calcula: un balance mensual del agua en el suelo de tu finca. Parte de la humedad que tiene hoy, suma la lluvia esperada de cada escenario del pronóstico estacional y resta lo que evaporan el suelo y las plantas según la temperatura de cada mes. Para cada cultivo se usa su demanda de agua en cada etapa, y la floración pesa el doble. Supone cultivos sin riego. Es una orientación: los boletines agroclimáticos oficiales de tu región mandan.</p>` : '';
  return `<div class="dr-head" data-lv="${d.tri.lv}"><b>${esc(tx.title)}</b>${tx.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>${months}${crops}${full || d.tri.lv >= 1 ? tips : ''}${note}`;
}

/** Resumen en texto para el asistente de IA. */
export function droughtContext(d) {
  const tx = droughtText(d);
  const L = [`Riesgo de sequía (balance de agua del suelo, cultivos sin riego): ${tx.title}. ${tx.lines.join(' ')}`];
  L.push(`Por mes: ${d.months.map((m) => `${m.long} ${RISK[m.lv].short} (las plantas obtendrían ~${Math.round(Math.min(1, m.r) * 100)} % del agua que necesitan; lluvia esperada ${Math.round(m.rain)} mm vs normal ${Math.round(m.normal)} mm)`).join('; ')}`);
  const cs = d.crops.filter((c) => c.score >= 40).slice(0, 10);
  if (cs.length) L.push(`Riesgo de sequía por mes de siembra: ${cs.map((c) => `${c.name}: ${c.byMonth.map((b) => `${b.label} ${RISK[b.lv].short}`).join(', ')} → mejor ${c.best.long}`).join(' | ')}`);
  return L.join('\n');
}
