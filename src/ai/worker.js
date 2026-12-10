// Ejecuta el entrenamiento y la inferencia fuera del hilo principal para que el globo siga fluido.
import { trainLocationModel, predict, aggregateDaily, rainWindows } from './model.js';
import { setTzOffset } from '../data/api.js';
import { setWaitHandler } from '../data/om.js';

// El modelo entrenado de cada punto se reutiliza unas horas: entrenar es lo lento (y lo que más
// consultas gasta). Las actualizaciones periódicas y las visitas repetidas sólo vuelven a predecir.
const MODEL_TTL = 6 * 3600e3;
const models = new Map(); // "lat,lng" → { t, model, trainError }
let current = 0;

self.onmessage = async (e) => {
  const { id, lat, lng, dataBase, tzOffset } = e.data;
  setTzOffset(tzOffset);
  current = id;
  const progress = (p, msg) => self.postMessage({ id, type: 'progress', p, msg });
  setWaitHandler(() => { if (current === id) self.postMessage({ id, type: 'wait' }); });
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const hit = models.get(key);
  let model = null, trainError = null;
  if (hit && Date.now() - hit.t < MODEL_TTL && hit.model) {
    ({ model } = hit);
  } else {
    try {
      model = await trainLocationModel(lat, lng, progress, dataBase);
      models.set(key, { t: Date.now(), model });
      if (models.size > 12) models.delete(models.keys().next().value);
    } catch (err) {
      trainError = String(err.message || err);
      progress(0.8, 'Usando consenso de modelos…');
    }
  }
  try {
    const pred = await predict(lat, lng, model, progress);
    progress(1, 'Listo');
    self.postMessage({
      id, type: 'result',
      result: {
        hourly: pred.hourly, daily: aggregateDaily(pred.hourly), windows: rainWindows(pred.hourly),
        members: pred.members, modelIds: pred.modelIds, trainError,
        model: model && {
          skill: model.skill, importance: model.importance.slice(0, 10), nTrain: model.nTrain, trees: model.trees,
          trainStart: model.trainStart, trainEnd: model.trainEnd, truthSource: model.truthSource, wetFrac: model.wetFrac, wetMean: model.wetMean,
        },
      },
    });
  } catch (err) {
    self.postMessage({ id, type: 'error', error: String(err.message || err) });
  }
};
