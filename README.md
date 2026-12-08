# Deepr Forecast — Predicción de lluvia con IA para Colombia

Plataforma web con un **globo 3D interactivo** que muestra el estado del tiempo y la predicción de lluvia en Colombia: **cuándo** va a llover, con **qué probabilidad** y **cuántos milímetros** caerían si llueve. Todo con datos en tiempo real.

## Qué incluye

- **Globo 3D** (Three.js / globe.gl): Tierra con relieve, frontera de Colombia, ciudades, columnas 3D de lluvia pronosticada sobre todo el país (≈330 puntos) con línea de tiempo animada de 72 h.
- **Capas en vivo**: imagen infrarroja del satélite **GOES-East** (NASA GIBS) con los topes nubosos, y **lluvia observada por satélite NASA GPM IMERG** (cada 30 min, ~10 km, últimas 24 h animadas). Los colores de la imagen se convierten de vuelta a mm/h con la paleta oficial de NASA, así que se ven los valores en el mapa y en tu ubicación.
- **Clic en cualquier punto de Colombia** o búsqueda de cualquier municipio (geocodificación) para obtener su predicción.
- **Dashboard**: condiciones actuales, anillo de probabilidad de lluvia en 24 h, próxima ventana de lluvia con rango de mm, totales hoy/mañana/7 días, lista de "¿cuándo lloverá?", gráficas de 72 h (probabilidad + mm con banda de incertidumbre), 16 días, comparación de modelos, temperatura/humedad y tabla de datos.

## El modelo de IA (HydroNet-CO)

Un post-procesamiento estadístico tipo MOS con *machine learning*, entrenado **para cada ubicación, en el navegador** (Web Worker):

1. Descarga ~90 días de pronósticos históricos de hasta **8 modelos globales**: ECMWF IFS, **ECMWF AIFS** (modelo de IA del ECMWF), NOAA GFS, DWD ICON, CMC GEM, JMA, Météo-France y UK Met Office.
2. Como "verdad" usa el reanálisis **ERA5/ERA5-Land** en ese punto.
3. Construye ~45 variables: lluvia de cada modelo (1 h, 3 h, 7 h), consenso (media, mediana, máx., dispersión, % de modelos que dan lluvia), humedad relativa, nubosidad, CAPE (energía convectiva) y ciclo diurno.
4. Entrena un modelo *hurdle* con **Gradient Boosting** (implementado desde cero, con histogramas, regularización L2, submuestreo y *early stopping*):
   - clasificador → probabilidad de lluvia por hora;
   - regresor (log) → mm que caerían **si llueve**, con corrección de sesgo de Duan.
5. **Valida** en las últimas ~3 semanas (datos no vistos) y muestra el error frente a cada modelo individual.
6. Aplica el modelo a los pronósticos actuales y **fusiona** la probabilidad con >100 miembros de ensambles (ECMWF-ENS, GEFS, ICON-EPS), que también dan la banda de incertidumbre P10–P90.

Si algún servicio no responde, la app degrada con elegancia (por ejemplo, a consenso multi-modelo).

> Nota honesta sobre la exactitud: la lluvia tropical convectiva (la de Colombia) es de las variables más difíciles de predecir. El modelo mejora a los modelos crudos sobre todo en sesgo y calibración de probabilidad; la verificación que se muestra en pantalla es real y se calcula en cada ubicación. ERA5 es un reanálisis, no un pluviómetro, así que en zonas montañosas la "verdad" también tiene error.

## Fuentes de datos (gratuitas, sin API key)

| Fuente | Uso |
|---|---|
| [Open-Meteo](https://open-meteo.com) Forecast / Historical Forecast / Ensemble / Archive (ERA5) / Geocoding | modelos NWP, ensambles, entrenamiento |
| [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) — GOES-East ABI banda 13 | nubes en tiempo casi real |
| [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) — GPM IMERG Early Run | lluvia observada por satélite (mm/h) |

## Ejecutar

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # genera dist/
```

## Publicar

El workflow `.github/workflows/deploy.yml` publica en **GitHub Pages** al hacer push a `main`. Activa *Settings → Pages → Source: GitHub Actions* en el repositorio.

## Estructura

```
src/
  main.js            orquestación de la UI
  style.css          estilos (glassmorphism oscuro)
  data/api.js        acceso a Open-Meteo y GIBS (GOES)
  data/imerg.js      lluvia satelital NASA GPM IMERG (decodificación a mm/h)
  ui/colors.js       rampa de color de lluvia
  data/cities.js     ciudades de Colombia
  ai/gbm.js          Gradient Boosting desde cero
  ai/model.js        variables, entrenamiento, validación, inferencia
  ai/worker.js       Web Worker
  ui/globe.js        globo 3D y capas
  ui/charts.js       gráficas SVG (d3)
```
