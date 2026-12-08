import * as d3 from 'd3';

// Paleta categórica (pasos para superficie oscura, orden fijo validado) y tokens.
export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const INK = { primary: '#e8eef8', secondary: '#93a3bb', grid: 'rgba(255,255,255,0.07)', axis: 'rgba(255,255,255,0.18)' };
const RAIN = '#338ced', RAIN_SOFT = 'rgba(51,140,237,0.22)', PROB = '#6aabf1';

const fmtHour = d3.timeFormat('%H:%M');
const fmtDayHour = (d) => `${dias[d.getDay()]} ${d.getDate()} · ${fmtHour(d)}`;
const dias = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const parse = (t) => new Date(t + ':00');

function tooltip(el) {
  let tip = el.querySelector('.chart-tip');
  if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; el.appendChild(tip); }
  return {
    show(html, x, y) {
      tip.innerHTML = html; tip.style.opacity = 1;
      const w = tip.offsetWidth, W = el.clientWidth;
      tip.style.left = `${Math.min(W - w - 4, Math.max(4, x + 14))}px`; tip.style.top = `${Math.max(0, y - 10)}px`;
    },
    hide() { tip.style.opacity = 0; },
  };
}

function svgFor(el, h) {
  el.querySelectorAll('svg').forEach((s) => s.remove());
  const w = el.clientWidth || 600;
  const svg = d3.select(el).append('svg').attr('width', w).attr('height', h).attr('viewBox', `0 0 ${w} ${h}`);
  return { svg, w };
}

/** Próximas horas: panel de probabilidad + panel de mm (mismo eje X, escalas separadas). */
export function hourlyChart(el, hourly, hours = 72) {
  const data = hourly.slice(0, hours).map((d) => ({ ...d, date: parse(d.time) }));
  const H = el.clientHeight || 260;
  const { svg, w } = svgFor(el, H);
  const m = { l: 40, r: 14, t: 14, b: 22 };
  const gap = 28;
  const hP = Math.round((H - m.t - m.b - gap) * 0.36), hM = H - m.t - m.b - gap - hP;
  const x = d3.scaleTime().domain([data[0].date, d3.timeHour.offset(data[data.length - 1].date, 1)]).range([m.l, w - m.r]);
  const yP = d3.scaleLinear().domain([0, 1]).range([m.t + hP, m.t]);
  const maxMM = Math.max(1, d3.max(data, (d) => Math.max(d.hi || 0, d.expected)) * 1.1);
  const yM = d3.scaleLinear().domain([0, maxMM]).nice().range([m.t + hP + gap + hM, m.t + hP + gap]);
  const bw = Math.max(1.5, (w - m.l - m.r) / data.length - 2);

  // noches sombreadas (18h-6h)
  const g0 = svg.append('g');
  data.forEach((d) => { const h = d.date.getHours(); if (h >= 18 || h < 6) g0.append('rect').attr('x', x(d.date)).attr('width', (w - m.l - m.r) / data.length + 0.5).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'rgba(255,255,255,0.025)'); });

  // grids
  const gridY = (sc, ticks, fmt) => {
    const g = svg.append('g');
    sc.ticks(ticks).forEach((v) => {
      g.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', sc(v)).attr('y2', sc(v)).attr('stroke', INK.grid);
      g.append('text').attr('x', m.l - 6).attr('y', sc(v) + 3).attr('text-anchor', 'end').attr('class', 'tick').text(fmt(v));
    });
  };
  gridY(yP, 2, (v) => `${Math.round(v * 100)}%`);
  gridY(yM, 3, (v) => `${v}`);
  svg.append('text').attr('x', m.l).attr('y', m.t - 3).attr('class', 'panel-label').text('Probabilidad de lluvia');
  svg.append('text').attr('x', m.l).attr('y', m.t + hP + gap - 3).attr('class', 'panel-label').text('Precipitación (mm/h)');

  // prob area
  const area = d3.area().x((d) => x(d.date) + bw / 2).y0(yP(0)).y1((d) => yP(d.p)).curve(d3.curveMonotoneX);
  const defs = svg.append('defs');
  const grad = defs.append('linearGradient').attr('id', 'pgrad').attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
  grad.append('stop').attr('offset', '0%').attr('stop-color', PROB).attr('stop-opacity', 0.45);
  grad.append('stop').attr('offset', '100%').attr('stop-color', PROB).attr('stop-opacity', 0.02);
  svg.append('path').datum(data).attr('d', area).attr('fill', 'url(#pgrad)');
  svg.append('path').datum(data).attr('d', area.lineY1()).attr('fill', 'none').attr('stroke', PROB).attr('stroke-width', 2);

  // banda de ensamble P10-P90
  const band = d3.area().x((d) => x(d.date) + bw / 2).y0((d) => yM(d.lo || 0)).y1((d) => yM(d.hi || 0)).curve(d3.curveStepAfter);
  svg.append('path').datum(data).attr('d', band).attr('fill', RAIN_SOFT);

  // barras (esperado por IA)
  svg.append('g').selectAll('rect').data(data).join('rect')
    .attr('x', (d) => x(d.date) + 1).attr('width', bw)
    .attr('y', (d) => yM(d.expected)).attr('height', (d) => Math.max(0, yM(0) - yM(d.expected)))
    .attr('rx', Math.min(2, bw / 2)).attr('fill', RAIN);

  // eje x
  const gx = svg.append('g');
  x.ticks(d3.timeHour.every(data.length > 48 ? 12 : 6)).forEach((t) => {
    gx.append('text').attr('x', x(t)).attr('y', H - 6).attr('text-anchor', 'middle').attr('class', 'tick')
      .text(t.getHours() === 0 ? `${dias[t.getDay()]} ${t.getDate()}` : fmtHour(t));
    if (t.getHours() === 0) gx.append('line').attr('x1', x(t)).attr('x2', x(t)).attr('y1', m.t).attr('y2', H - m.b).attr('stroke', INK.axis).attr('stroke-dasharray', '2 3');
  });

  // crosshair
  const tip = tooltip(el);
  const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'rgba(255,255,255,0.4)').style('opacity', 0);
  svg.append('rect').attr('x', m.l).attr('y', 0).attr('width', w - m.l - m.r).attr('height', H).attr('fill', 'transparent')
    .on('mousemove', (ev) => {
      const [mx] = d3.pointer(ev);
      const t = x.invert(mx);
      const d = data[Math.max(0, Math.min(data.length - 1, d3.bisector((d) => d.date).right(data, t) - 1))];
      cross.attr('x1', x(d.date) + bw / 2).attr('x2', x(d.date) + bw / 2).style('opacity', 1);
      tip.show(`<b>${fmtDayHour(d.date)}</b>
        <div class="row"><span>Probabilidad</span><b>${Math.round(d.p * 100)}%</b></div>
        <div class="row"><span>Esperado (IA)</span><b>${d.expected.toFixed(2)} mm</b></div>
        <div class="row"><span>Si llueve</span><b>${d.cond.toFixed(1)} mm/h</b></div>
        ${d.hi ? `<div class="row"><span>Rango ensamble</span><b>${d.lo.toFixed(1)}–${d.hi.toFixed(1)}</b></div>` : ''}`, mx, 10);
    })
    .on('mouseleave', () => { cross.style('opacity', 0); tip.hide(); });
}

/** Días: total esperado con bigotes de rango y chip de probabilidad. */
export function dailyChart(el, daily, overviewDaily) {
  const data = daily.map((d) => ({ ...d, date: new Date(d.date + 'T12:00:00') }));
  // días más allá del horizonte de la IA (7 d): usar best-match de Open-Meteo hasta 16 días
  if (overviewDaily) {
    const have = new Set(daily.map((d) => d.date));
    overviewDaily.time.forEach((t, i) => {
      if (have.has(t) || t < daily[0]?.date) return;
      const s = overviewDaily.precipitation_sum[i] ?? 0, p = (overviewDaily.precipitation_probability_max[i] ?? 0) / 100;
      data.push({ date: new Date(t + 'T12:00:00'), expected: s, pAny: p, lo: s * 0.3, hi: s * 2.2, ext: true });
    });
  }
  const H = el.clientHeight || 260;
  const { svg, w } = svgFor(el, H);
  const m = { l: 40, r: 10, t: 34, b: 38 };
  const x = d3.scaleBand().domain(data.map((d) => +d.date)).range([m.l, w - m.r]).padding(0.28);
  const y = d3.scaleLinear().domain([0, Math.max(2, d3.max(data, (d) => Math.max(d.hi, d.expected)) * 1.05)]).nice().range([H - m.b, m.t]);
  y.ticks(4).forEach((v) => {
    svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(v)).attr('y2', y(v)).attr('stroke', INK.grid);
    svg.append('text').attr('x', m.l - 6).attr('y', y(v) + 3).attr('text-anchor', 'end').attr('class', 'tick').text(v);
  });
  svg.append('text').attr('x', m.l).attr('y', 12).attr('class', 'panel-label').text('Lluvia diaria (mm) · bigote = rango probable · % = prob. de día lluvioso');
  const g = svg.append('g').selectAll('g').data(data).join('g');
  g.append('line').attr('x1', (d) => x(+d.date) + x.bandwidth() / 2).attr('x2', (d) => x(+d.date) + x.bandwidth() / 2)
    .attr('y1', (d) => y(d.lo)).attr('y2', (d) => y(d.hi)).attr('stroke', 'rgba(157,200,247,0.55)').attr('stroke-width', 2);
  g.append('rect').attr('x', (d) => x(+d.date)).attr('width', x.bandwidth())
    .attr('y', (d) => y(d.expected)).attr('height', (d) => Math.max(0, y(0) - y(d.expected))).attr('rx', 4)
    .attr('fill', (d) => (d.ext ? 'rgba(51,140,237,0.45)' : RAIN));
  g.append('text').attr('x', (d) => x(+d.date) + x.bandwidth() / 2).attr('y', m.t - 8).attr('text-anchor', 'middle')
    .attr('class', 'chip-text').text((d) => `${Math.round(d.pAny * 100)}%`);
  g.append('text').attr('x', (d) => x(+d.date) + x.bandwidth() / 2).attr('y', H - m.b + 14).attr('text-anchor', 'middle').attr('class', 'tick')
    .text((d) => dias[d.date.getDay()]);
  g.append('text').attr('x', (d) => x(+d.date) + x.bandwidth() / 2).attr('y', H - m.b + 27).attr('text-anchor', 'middle').attr('class', 'tick dim')
    .text((d) => d.date.getDate());
  const tip = tooltip(el);
  g.append('rect').attr('x', (d) => x(+d.date) - 3).attr('width', x.bandwidth() + 6).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
    .on('mousemove', (ev, d) => {
      const [mx, my] = d3.pointer(ev, el);
      tip.show(`<b>${dias[d.date.getDay()]} ${d.date.getDate()}</b>${d.ext ? '<div class="row dim">extendido (sin IA)</div>' : ''}
        <div class="row"><span>Prob. día lluvioso</span><b>${Math.round(d.pAny * 100)}%</b></div>
        <div class="row"><span>Esperado</span><b>${d.expected.toFixed(1)} mm</b></div>
        ${d.ifRain ? `<div class="row"><span>Si llueve</span><b>${d.ifRain.toFixed(1)} mm</b></div>` : ''}
        <div class="row"><span>Rango</span><b>${d.lo.toFixed(1)}–${d.hi.toFixed(1)} mm</b></div>`, mx, my);
    })
    .on('mouseleave', () => tip.hide());
}

/** Acumulado por modelo vs IA (líneas). */
export function modelsChart(el, hourly, modelIds, labels, hours = 72) {
  const data = hourly.slice(0, hours);
  const H = el.clientHeight || 260;
  const { svg, w } = svgFor(el, H);
  const m = { l: 40, r: 190, t: 22, b: 22 };
  const series = modelIds.map((id, k) => {
    let acc = 0;
    return { id, name: labels[id] || id, color: SERIES[k % SERIES.length], vals: data.map((d) => ({ date: parse(d.time), v: (acc += d.models[id] || 0) })) };
  });
  let accAI = 0;
  const ai = { id: 'ai', name: 'IA (esperado)', color: '#ffffff', vals: data.map((d) => ({ date: parse(d.time), v: (accAI += d.expected) })) };
  const all = [...series, ai];
  const x = d3.scaleTime().domain(d3.extent(ai.vals, (d) => d.date)).range([m.l, w - m.r]);
  const y = d3.scaleLinear().domain([0, Math.max(1, d3.max(all, (s) => s.vals[s.vals.length - 1].v))]).nice().range([H - m.b, m.t]);
  y.ticks(4).forEach((v) => {
    svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(v)).attr('y2', y(v)).attr('stroke', INK.grid);
    svg.append('text').attr('x', m.l - 6).attr('y', y(v) + 3).attr('text-anchor', 'end').attr('class', 'tick').text(v);
  });
  x.ticks(d3.timeHour.every(12)).forEach((t) => svg.append('text').attr('x', x(t)).attr('y', H - 6).attr('text-anchor', 'middle').attr('class', 'tick').text(t.getHours() === 0 ? `${dias[t.getDay()]} ${t.getDate()}` : fmtHour(t)));
  svg.append('text').attr('x', m.l).attr('y', 12).attr('class', 'panel-label').text('Lluvia acumulada próximas 72 h (mm) por modelo');
  const line = d3.line().x((d) => x(d.date)).y((d) => y(d.v)).curve(d3.curveMonotoneX);
  all.forEach((s) => svg.append('path').datum(s.vals).attr('d', line).attr('fill', 'none').attr('stroke', s.color)
    .attr('stroke-width', s.id === 'ai' ? 3 : 1.6).attr('stroke-dasharray', s.id === 'ai' ? null : null).attr('opacity', s.id === 'ai' ? 1 : 0.85));
  // etiquetas directas al final, separadas para que no choquen
  const ends = all.map((s) => ({ s, y: y(s.vals[s.vals.length - 1].v) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 11) ends[i].y = ends[i - 1].y + 11;
  ends.forEach(({ s, y: yy }) => {
    svg.append('circle').attr('cx', w - m.r + 8).attr('cy', yy - 3).attr('r', 3.5).attr('fill', s.color);
    svg.append('text').attr('x', w - m.r + 15).attr('y', yy).attr('class', s.id === 'ai' ? 'tick strong' : 'tick').text(`${s.name} ${s.vals[s.vals.length - 1].v.toFixed(1)}`);
  });
  const tip = tooltip(el);
  const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'rgba(255,255,255,0.4)').style('opacity', 0);
  svg.append('rect').attr('x', m.l).attr('y', 0).attr('width', w - m.l - m.r).attr('height', H).attr('fill', 'transparent')
    .on('mousemove', (ev) => {
      const [mx] = d3.pointer(ev);
      const i = Math.max(0, Math.min(ai.vals.length - 1, d3.bisector((d) => d.date).left(ai.vals, x.invert(mx))));
      cross.attr('x1', x(ai.vals[i].date)).attr('x2', x(ai.vals[i].date)).style('opacity', 1);
      const rows = [...all].sort((a, b) => b.vals[i].v - a.vals[i].v).map((s) => `<div class="row"><span><i style="background:${s.color}"></i>${s.name}</span><b>${s.vals[i].v.toFixed(1)}</b></div>`).join('');
      tip.show(`<b>${fmtDayHour(ai.vals[i].date)}</b>${rows}`, mx, 0);
    })
    .on('mouseleave', () => { cross.style('opacity', 0); tip.hide(); });
}

/** Temperatura y humedad (dos paneles). */
export function tempChart(el, overview, hours = 72) {
  const H0 = overview.hourly;
  const now = Date.now();
  const idx = H0.time.map((t, i) => i).filter((i) => parse(H0.time[i]).getTime() >= now - 3600e3).slice(0, hours);
  const data = idx.map((i) => ({ date: parse(H0.time[i]), t: H0.temperature_2m[i], rh: H0.relative_humidity_2m[i] }));
  const H = el.clientHeight || 260;
  const { svg, w } = svgFor(el, H);
  const m = { l: 40, r: 14, t: 16, b: 22 }, gap = 18;
  const hT = Math.round((H - m.t - m.b - gap) * 0.6), hR = H - m.t - m.b - gap - hT;
  const x = d3.scaleTime().domain(d3.extent(data, (d) => d.date)).range([m.l, w - m.r]);
  const yT = d3.scaleLinear().domain(d3.extent(data, (d) => d.t)).nice().range([m.t + hT, m.t]);
  const yR = d3.scaleLinear().domain([0, 100]).range([H - m.b, H - m.b - hR]);
  [[yT, 3, '°'], [yR, 2, '%']].forEach(([sc, n, u]) => sc.ticks(n).forEach((v) => {
    svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', sc(v)).attr('y2', sc(v)).attr('stroke', INK.grid);
    svg.append('text').attr('x', m.l - 6).attr('y', sc(v) + 3).attr('text-anchor', 'end').attr('class', 'tick').text(v + u);
  }));
  svg.append('text').attr('x', m.l).attr('y', m.t - 4).attr('class', 'panel-label').text('Temperatura (°C)');
  svg.append('text').attr('x', m.l).attr('y', H - m.b - hR - 4).attr('class', 'panel-label').text('Humedad relativa (%)');
  svg.append('path').datum(data).attr('d', d3.line().x((d) => x(d.date)).y((d) => yT(d.t)).curve(d3.curveMonotoneX)).attr('fill', 'none').attr('stroke', SERIES[1]).attr('stroke-width', 2);
  svg.append('path').datum(data).attr('d', d3.area().x((d) => x(d.date)).y0(yR(0)).y1((d) => yR(d.rh)).curve(d3.curveMonotoneX)).attr('fill', 'rgba(0,168,136,0.18)');
  svg.append('path').datum(data).attr('d', d3.line().x((d) => x(d.date)).y((d) => yR(d.rh)).curve(d3.curveMonotoneX)).attr('fill', 'none').attr('stroke', SERIES[2]).attr('stroke-width', 2);
  x.ticks(d3.timeHour.every(12)).forEach((t) => svg.append('text').attr('x', x(t)).attr('y', H - 6).attr('text-anchor', 'middle').attr('class', 'tick').text(t.getHours() === 0 ? `${dias[t.getDay()]} ${t.getDate()}` : fmtHour(t)));
  const tip = tooltip(el);
  const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'rgba(255,255,255,0.4)').style('opacity', 0);
  svg.append('rect').attr('x', m.l).attr('y', 0).attr('width', w - m.l - m.r).attr('height', H).attr('fill', 'transparent')
    .on('mousemove', (ev) => {
      const [mx] = d3.pointer(ev);
      const i = Math.max(0, Math.min(data.length - 1, d3.bisector((d) => d.date).left(data, x.invert(mx))));
      const d = data[i];
      cross.attr('x1', x(d.date)).attr('x2', x(d.date)).style('opacity', 1);
      tip.show(`<b>${fmtDayHour(d.date)}</b><div class="row"><span>Temperatura</span><b>${d.t.toFixed(1)}°C</b></div><div class="row"><span>Humedad</span><b>${d.rh}%</b></div>`, mx, 0);
    })
    .on('mouseleave', () => { cross.style('opacity', 0); tip.hide(); });
}

/** Barras horizontales simples (skill / importancia). */
export function hbars(el, rows, { fmt = (v) => v.toFixed(2), highlight = () => false, max } = {}) {
  el.innerHTML = '';
  const M = max ?? Math.max(...rows.map((r) => r.v), 1e-9);
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'hbar' + (highlight(r) ? ' hl' : '');
    row.innerHTML = `<span class="hbar-name">${r.name}</span><span class="hbar-track"><span class="hbar-fill" style="width:${Math.max(1.5, (r.v / M) * 100)}%"></span></span><span class="hbar-val">${fmt(r.v)}</span>`;
    el.appendChild(row);
  }
}
