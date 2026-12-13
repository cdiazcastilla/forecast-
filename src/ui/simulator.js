// Simulador de mejoras con fotos: el usuario sube una foto de su lote, potrero, animal o instalación;
// la IA propone trabajos y genera una imagen de cómo se vería después. Nada se guarda en el servidor:
// la foto sólo vive en esta página y la imagen resultante se descarga en el dispositivo del usuario.
import { AUTH_ENABLED, currentUser, callSimulator } from '../data/auth.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_SIDE = 1536;
const TIPOS = { lote: 'Lote', potrero: 'Potrero', cultivo: 'Cultivo', animal: 'Animal', instalacion: 'Instalación', agua: 'Fuente de agua', bosque: 'Bosque', otro: 'Finca', no_agro: 'Foto' };

const sims = new Map(); // estado por lugar (sólo en memoria, se borra al cerrar la página)

/** Reduce la foto (máx. 1536 px), la endereza y la pasa a JPEG; quita los metadatos (GPS, cámara). */
async function loadPhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('Ese archivo no es una imagen.');
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    bmp = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('No se pudo abrir la foto. Prueba con una foto JPG o PNG.')); i.src = URL.createObjectURL(file); });
  }
  const w0 = bmp.width, h0 = bmp.height;
  if (w0 < 256 || h0 < 256) throw new Error('La foto es muy pequeña. Usa una de al menos 512 px.');
  const k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const w = Math.round(w0 * k), h = Math.round(h0 * k);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const url = cv.toDataURL('image/jpeg', 0.86);
  return { url, b64: url.slice(url.indexOf(',') + 1), w, h };
}

const loadImg = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });

/** Dibuja «antes | después» lado a lado, con etiquetas, para descargar. */
async function comparison(beforeUrl, afterUrl, title) {
  const [a, b] = await Promise.all([loadImg(beforeUrl), loadImg(afterUrl)]);
  const H = 1024, wa = Math.round(a.width * H / a.height), wb = Math.round(b.width * H / b.height), gap = 12, foot = 56;
  const cv = document.createElement('canvas'); cv.width = wa + gap + wb; cv.height = H + foot;
  const g = cv.getContext('2d');
  g.fillStyle = '#0b1220'; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(a, 0, 0, wa, H); g.drawImage(b, wa + gap, 0, wb, H);
  const tag = (x, t) => { g.font = '600 30px Inter, system-ui, sans-serif'; const w = g.measureText(t).width + 28; g.fillStyle = 'rgba(6,12,24,0.72)'; g.fillRect(x + 16, 16, w, 48); g.fillStyle = '#fff'; g.fillText(t, x + 30, 50); };
  tag(0, 'Antes'); tag(wa + gap, 'Después (simulación)');
  g.fillStyle = '#c9d4e5'; g.font = '500 22px Inter, system-ui, sans-serif';
  g.fillText(`${title} · imagen ilustrativa generada con IA · Deepr Forecast`, 18, H + 36);
  return cv.toDataURL('image/jpeg', 0.9);
}

function download(url, name) {
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}
const slug = (t) => String(t || 'simulacion').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'simulacion';

/** Monta el simulador en `el`. getContext() devuelve el texto con los datos del lugar. */
export function mountSimulator(el, { loc, getContext, onLogin }) {
  const key = `${loc.lat.toFixed(4)},${loc.lng.toFixed(4)}`;
  if (!sims.has(key)) sims.set(key, { photo: null, an: null, pick: 0, custom: '', results: [], busy: '', err: '', leftImg: null });
  const S = sims.get(key);
  if (!AUTH_ENABLED || !currentUser()) {
    el.innerHTML = `<div class="ai-gate"><span>📸</span><b>Simula mejoras con una foto</b>
      <p>Sube una foto de un lote, un potrero, un animal o cualquier área de tu finca. La IA te dice qué trabajos convienen y te muestra cómo se vería después de hacerlos.</p>
      ${AUTH_ENABLED ? '<button class="btn" data-login>Inicia sesión para usarlo</button>' : '<p class="dim">Disponible con una cuenta de Deepr Forecast.</p>'}</div>`;
    el.querySelector('[data-login]')?.addEventListener('click', onLogin);
    return;
  }

  const draw = () => {
    if (!el.isConnected) return;
    const jobs = S.an?.trabajos || [];
    const res = S.results;
    el.innerHTML = `<div class="sim">
      ${!S.photo ? `<label class="sim-drop"><input type="file" accept="image/*" hidden>
          <span>📸</span><b>Sube una foto de tu finca</b>
          <small>Un lote, un potrero, un cultivo, una vaca o un toro, un corral, una quebrada… Toma la foto de día y de frente al área.</small>
          <span class="btn primary">Elegir o tomar foto</span></label>`
        : `<div class="sim-top">
          <img class="sim-photo" src="${S.photo.url}" alt="Tu foto">
          <div class="sim-side">
            ${S.an ? `<div class="sim-an"><span class="eyebrow">${esc(TIPOS[S.an.tipo] || 'Finca')}</span><b>${esc(S.an.que_se_ve)}</b><p>${esc(S.an.diagnostico)}</p></div>`
              : `<p class="dim">La IA mira la foto junto con el clima, el suelo y el relieve de este lugar, y te propone trabajos.</p>
                 <button class="btn primary" data-an ${S.busy ? 'disabled' : ''}>🔍 Analizar foto</button>`}
            <button class="link-btn" data-new ${S.busy ? 'disabled' : ''}>Cambiar foto</button>
          </div></div>`}
      ${S.busy ? `<div class="sim-busy"><i class="spin"></i><span>${esc(S.busy)}</span></div>` : ''}
      ${S.err ? `<div class="sim-err">${esc(S.err)}</div>` : ''}
      ${S.an && S.an.tipo !== 'no_agro' ? `<div class="sub-head">¿Qué trabajo quieres ver?</div>
        <div class="sim-jobs">${jobs.map((j, i) => `<label class="sim-job ${S.pick === i ? 'on' : ''}"><input type="radio" name="sim-job" value="${i}" ${S.pick === i ? 'checked' : ''}>
            <b>${esc(j.titulo)}</b><span>${esc(j.descripcion)}</span>
            <details><summary>Cómo hacerlo</summary><ol>${(j.pasos || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ol></details></label>`).join('')}
          <label class="sim-job ${S.pick === -1 ? 'on' : ''}"><input type="radio" name="sim-job" value="-1" ${S.pick === -1 ? 'checked' : ''}>
            <b>✏️ Otra idea</b><span>Describe el trabajo que quieres ver.</span>
            <textarea rows="2" maxlength="400" placeholder="Ej.: sembrar maíz en todo el lote con surcos en curvas de nivel">${esc(S.custom)}</textarea></label>
        </div>
        <div class="sim-go"><button class="btn primary" data-sim ${S.busy ? 'disabled' : ''}>✨ Ver cómo quedaría</button>
          <small class="dim">${S.leftImg != null ? `Te quedan ${S.leftImg} simulaciones hoy.` : 'Hasta 3 simulaciones por día.'} Puede tardar hasta 1 minuto.</small></div>` : ''}
      ${res.map((r, i) => `<div class="sim-res" data-i="${i}">
          <div class="sub-head">${esc(r.title)}</div>
          <div class="sim-ba" style="aspect-ratio:${r.ratio}">
            <img src="${S.photo?.url || r.before}" alt="Antes"><div class="sim-after" style="clip-path:inset(0 0 0 ${r.pos}%)"><img src="${r.url}" alt="Después"></div>
            <div class="sim-bar" style="left:${r.pos}%"></div><span class="sim-tag l">Antes</span><span class="sim-tag r">Después</span>
            <input type="range" min="0" max="100" value="${r.pos}" aria-label="Comparar antes y después">
          </div>
          <div class="sim-dl"><button class="btn primary" data-dl>⬇️ Descargar imagen</button><button class="btn" data-cmp>⬇️ Descargar antes y después</button></div>
        </div>`).reverse().join('')}
      <small class="ai-foot dim">Las imágenes son ilustrativas, generadas con IA: muestran una idea de cómo podría verse, no una promesa de resultado. Tus fotos no se guardan: sólo se usan para responderte y las imágenes se descargan en tu dispositivo.</small>
    </div>`;
    wire();
  };

  // si el usuario cambia de pestaña y vuelve, la respuesta que llegue se dibuja en la vista activa
  S.redraw = draw;
  const fail = (e) => { S.busy = ''; S.err = e?.message || 'Algo falló. Intenta de nuevo.'; S.redraw(); };

  function wire() {
    const inp = el.querySelector('input[type=file]');
    if (inp) inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      S.err = ''; S.busy = 'Preparando la foto…'; draw();
      try { S.photo = await loadPhoto(f); S.an = null; S.results = []; S.pick = 0; S.busy = ''; draw(); }
      catch (e) { S.photo = null; fail(e); }
    };
    el.querySelector('[data-new]')?.addEventListener('click', () => { Object.assign(S, { photo: null, an: null, results: [], err: '', busy: '', pick: 0, custom: '' }); draw(); });
    el.querySelector('[data-an]')?.addEventListener('click', async () => {
      S.err = ''; S.busy = 'Mirando tu foto con los datos de este lugar…'; draw();
      const photo = S.photo;
      try {
        const r = await callSimulator({ action: 'analizar', image: photo.b64, context: await getContext().catch(() => '') });
        if (S.photo !== photo) return;
        S.an = r; S.pick = r.trabajos?.length ? 0 : -1; S.busy = '';
        S.redraw();
      } catch (e) { if (S.photo === photo) fail(e); }
    });
    el.querySelectorAll('input[name=sim-job]').forEach((r) => (r.onchange = () => { S.pick = +r.value; el.querySelectorAll('.sim-job').forEach((l) => l.classList.toggle('on', l.contains(r))); }));
    const ta = el.querySelector('.sim-job textarea');
    if (ta) {
      ta.oninput = () => { S.custom = ta.value; };
      ta.onfocus = () => { const r = ta.closest('label').querySelector('input'); r.checked = true; r.onchange(); };
    }
    el.querySelector('[data-sim]')?.addEventListener('click', async () => {
      const job = S.pick >= 0 ? S.an.trabajos[S.pick] : null;
      const custom = S.custom.trim();
      if (!job && custom.length < 4) { S.err = 'Escribe tu idea o elige uno de los trabajos.'; draw(); return; }
      const change = job ? job.prompt : `The farmer's idea (in Spanish): "${custom}". Show that work done on the area in the photo.`;
      const title = job ? job.titulo : custom;
      const photo = S.photo;
      const wide = photo.w >= photo.h * 1.15 ? true : photo.h >= photo.w * 1.15 ? false : null;
      S.err = ''; S.busy = 'Generando la imagen… puede tardar hasta 1 minuto.'; draw();
      try {
        const r = await callSimulator({ action: 'simular', image: photo.b64, change, wide });
        if (S.photo !== photo) return;
        const url = `data:${r.mime || 'image/jpeg'};base64,${r.image}`;
        const im = await loadImg(url);
        S.results.push({ title, url, pos: 50, ratio: `${im.width} / ${im.height}` });
        S.leftImg = r.left; S.busy = ''; S.redraw();
        document.querySelector('.sim-res')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (e) { if (S.photo === photo) fail(e); }
    });
    el.querySelectorAll('.sim-res').forEach((box) => {
      const r = S.results[+box.dataset.i];
      const range = box.querySelector('input[type=range]'), after = box.querySelector('.sim-after'), bar = box.querySelector('.sim-bar');
      range.oninput = () => { r.pos = +range.value; after.style.clipPath = `inset(0 0 0 ${r.pos}%)`; bar.style.left = `${r.pos}%`; };
      const ext = r.url.startsWith('data:image/png') ? 'png' : 'jpg';
      box.querySelector('[data-dl]').onclick = () => download(r.url, `deepr-${slug(r.title)}.${ext}`);
      box.querySelector('[data-cmp]').onclick = async () => {
        try { download(await comparison(S.photo.url, r.url, r.title), `deepr-antes-despues-${slug(r.title)}.jpg`); }
        catch { S.err = 'No se pudo armar la comparación.'; draw(); }
      };
    });
  }
  draw();
}
