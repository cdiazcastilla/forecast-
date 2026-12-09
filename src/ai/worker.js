// Ejecuta el entrenamiento y la inferencia fuera del hilo principal para que el globo siga fluido.
import { trainLocationModel, predict, aggregateDaily, rainWindows } from './model.js';
import { setTzOffset } from '../data/api.js';

self.onmessage = async (e) => {
  const { id, lat, lng, dataBase, tzOffset } = e.data;
  setTzOffset(tzOffset);
  const progress = (p, msg) => self.postMessage({ id, type: 'progress', p, msg });
  let model = null, trainError = null;
  try {
    model = await trainLocationModel(lat, lng, progress, dataBase);
  } catch (err) {
    trainError = String(err.message || err);
    progress(0.8, 'Entrenamiento no disponible; usando consenso multi-modelo…');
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
