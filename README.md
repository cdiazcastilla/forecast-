# Deepr Forecast — Predicción de lluvia con IA para todo el planeta

Un producto de **Deepr Labs** · https://forecast.deeprvoice.com

Plataforma web con un **globo 3D interactivo** que muestra el estado del tiempo y la predicción de lluvia en cualquier lugar del planeta: **cuándo** va a llover, con **qué probabilidad** y **cuántos milímetros** caerían si llueve. Todo con datos en tiempo real.

## Qué incluye

- **Globo 3D** (Three.js / globe.gl): Tierra con relieve, ciudades de todo el mundo, frontera del país del lugar elegido y columnas 3D de lluvia pronosticada en una región de ~900 × 900 km alrededor del lugar (≈225 puntos), con línea de tiempo animada de 72 h. Al acercarse, imágenes satelitales en alta definición.
- **Capas en vivo**: imagen infrarroja del satélite **GOES-East** (NASA GIBS) con los topes nubosos, y **lluvia observada por satélite NASA GPM IMERG** (cada 30 min, ~10 km, últimas 24 h animadas). Los colores de la imagen se convierten de vuelta a mm/h con la paleta oficial de NASA, así que se ven los valores en el mapa y en tu ubicación.
- **Clic en cualquier punto del planeta** (se nombra con geocodificación inversa) o búsqueda de cualquier ciudad o pueblo del mundo. Todas las horas se muestran en la **hora local del lugar** (zona horaria detectada por Open-Meteo). El lugar inicial es la ciudad de referencia de la zona horaria del usuario.
- **¿Qué sembrar aquí?**: ranking de 27 cultivos tropicales y de clima templado (café, cacao, aguacate Hass, papa, arroz, trigo, vid, olivo, soya…) con un puntaje de aptitud realista (nunca 100 %; *muy apto*, *apto*, *marginal*, *no apto*) que combina clima (temperatura, lluvia, meses secos, altitud en el trópico, heladas, calor extremo y variabilidad de la lluvia entre años, ERA5-Land 2015–2024) con el **suelo** (pH, drenaje) y el **terreno** (pendiente, riesgo de inundación). Muestra el factor que más limita cada cultivo y los mejores meses para sembrar. No incluye mercado.
- **Análisis del lugar** (suelo, subsuelo y atmósfera): tarjeta en el panel y ventana completa con preguntas directas (*¿qué puedo sembrar?*, *tengo ganado: ¿cómo están mis tierras?*, *¿se puede desbordar el río?*, *¿hay agua en el subsuelo?*, *¿es tierra alta o baja?*):
  - **Ríos e inundación**: caudal del río más cercano (GloFAS de Copernicus, ~5 km): historia desde 1984, crecientes de 2, 5 y 20 años (Gumbel), pronóstico de 30 días con 50 escenarios y riesgo de desbordamiento para el predio según su relieve y la lluvia de las próximas 72 h.
  - **Terreno**: 97 puntos de elevación (Copernicus GLO-90) alrededor del lugar → pendiente, orientación, posición (cima, ladera, valle, vega inundable), altura sobre el punto más bajo cercano y la **zona alta más cercana** como refugio.
  - **Suelo y subsuelo**: textura, pH, materia orgánica, drenaje y agua útil hasta 1 m (ISRIC SoilGrids 2.0, 250 m) y tipo de suelo WRB; humedad actual por capas y balance lluvia − evapotranspiración de 16 días; humedad del subsuelo profundo (1–2,5 m, ERA5-Land) comparada con los mismos días de 8 años anteriores, como indicador de recarga del agua subterránea (los satélites GRACE de la NASA miden el agua subterránea pero con ~300 km de resolución, demasiado gruesa para una finca).
  - **Ganadería**: trashumancia (si el predio se inunda, a qué zona alta o a cuál de tus otras fincas guardadas mover el ganado), estrés por calor del ganado (índice THI) 7 días, estado del pasto y 17 pastos y forrajes recomendados (braquiarias, kikuyo, pará, raigrás, leucaena, botón de oro…).
- **Tendencia próximos 3 meses**: para cada uno de los próximos 3 meses, lluvia esperada por el modelo estacional NOAA CFSv2 (vía Open-Meteo Seasonal) frente a la lluvia normal del lugar (ERA5 2015–2024): *más lluvioso*, *normal* o *más seco* (umbral ±20 %), con cuántos escenarios coinciden. Incluye el estado actual de **El Niño / La Niña** (anomalía Niño 3.4 de NOAA CPC, actualizada cada hora por el backend en `data/enso.json`) con su efecto típico en la región del lugar. Es una tendencia, no un pronóstico diario.
- **Riesgo de sequía (próximos 6 meses)**: balance mensual del agua del suelo (Thornthwaite-Mather) con la reserva útil según la textura del suelo, la humedad del suelo de hoy, la lluvia de cada escenario del pronóstico estacional y la evapotranspiración mensual (Hargreaves con las máximas/mínimas normales, ajustada con la ET0 pronosticada a 16 días). Nivel por mes (sin/bajo/medio/alto según el agua que obtendrían las plantas frente a la que necesitan), comparación con un año normal y **riesgo por cultivo según el mes de siembra** (coeficiente de cultivo por etapa; la floración pesa el doble; perennes: establecimiento). Supone secano. Código: `src/data/drought.js`, `src/ui/drought.js`; pestaña ☀️ Sequía del análisis y contexto del asistente.
- **Cuentas y "Mis lugares"**: cada usuario guarda sus fincas y lugares (☆ junto al nombre del lugar) y los ve en cualquier dispositivo. Ingreso con correo y contraseña (confirmación y recuperación por correo de Deepr Labs) o con Google, vía **Supabase**. Los datos de cada usuario están aislados con Row Level Security. Sin cuenta, los lugares se guardan en el navegador y se suben al iniciar sesión. Configuración en [`supabase/README.md`](supabase/README.md).
- **Perfil**: cambiar el nombre, ver, renombrar y quitar los lugares guardados, cambiar la contraseña y borrar la cuenta (con todos sus datos).
- **Alertas por correo**: en cada lugar guardado, el usuario activa avisos como *lluvia de mañana ≥ 20 mm*, *probabilidad ≥ 80 %*, *≥ 5 días seguidos sin lluvia*, *río cercano con desbordamiento posible/probable/extremo* (GloFAS, próximos 10 días) o *calor para el ganado THI ≥ 79* (mañana). Cada hora, `backend/send_alerts.py` (dentro de `deploy.yml`) revisa el pronóstico de Open-Meteo y, entre las 17:00 y las 22:00 hora local del lugar, envía un correo de Deepr Labs vía **Resend** (máx. uno al día por usuario): *«Mañana caerán ~25 mm en La Esperanza»*.
- **Asistente con IA** (🤖 en el análisis del lugar): chat en lenguaje natural que responde con los datos reales del punto —clima, pronóstico, suelo, subsuelo, relieve, río, aptitud de cultivos y pastos, estrés por calor— ( *¿qué siembro este semestre?*, *¿muevo las vacas a tierras altas?*, *¿cómo mejoro este suelo?*). Corre en una Supabase Edge Function (`supabase/functions/asistente`) con Claude de Anthropic, en streaming, sólo para usuarios con sesión y con un cupo diario de preguntas.
- **Simulador de mejoras con fotos** (📸 en el análisis del lugar): el usuario sube una foto de un lote, potrero, cultivo, animal o instalación; Claude la analiza junto con los datos del punto y propone 3–4 trabajos (con pasos), y OpenAI edita la foto para mostrar cómo se vería después del trabajo elegido (o de una idea propia). Comparación antes/después con deslizador y descarga de la imagen o del «antes y después». **No se guardan fotos**: la web reduce la foto a 1536 px y le quita los metadatos (GPS), la Edge Function (`supabase/functions/simulador`) sólo la tiene en memoria y devuelve la imagen al navegador. Cupo: 3 imágenes por usuario y día (`supabase/migrations/20261213000000_image_quota.sql`; el análisis cuenta como una pregunta del asistente). Secretos: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`; opcionales `SIM_DAILY_LIMIT`, `IMAGE_MODEL` (gpt-image-1), `IMAGE_QUALITY` (medium), `SIM_EFFORT`. Si la función se publica con otro nombre, `VITE_SIM_FUNCTION` en `.env.production`.
- **Página de ingreso** (`login.html`): Tierra 3D propia en three.js con el terminador día/noche real de la hora actual, luces nocturnas (NASA Black Marble), nubes procedurales animadas, atmósfera, satélites en órbita (GPM, GOES-16), lluvia en vivo en 18 ciudades del mundo y una animación de inmersión al ingresar. El planeta gira hacia la región del usuario según su zona horaria.
- **Dashboard**: condiciones actuales, anillo de probabilidad de lluvia en 24 h, próxima ventana de lluvia con rango de mm, totales hoy/mañana/7 días, lista de "¿cuándo lloverá?", gráficas de 72 h (probabilidad + mm con banda de incertidumbre), 16 días, comparación de modelos, temperatura/humedad y tabla de datos.

## El modelo de IA (HydroNet-CO)

Un post-procesamiento estadístico tipo MOS con *machine learning*, entrenado **para cada ubicación, en el navegador** (Web Worker):

1. Descarga ~90 días de pronósticos históricos de hasta **8 modelos globales**: ECMWF IFS, **ECMWF AIFS** (modelo de IA del ECMWF), NOAA GFS, DWD ICON, CMC GEM, JMA, Météo-France y UK Met Office.
2. Como "verdad" usa la lluvia **observada por satélite NASA GPM IMERG** (Late Run, celdas de 0.25°) que procesa el backend; si el backend aún no tiene datos, usa el reanálisis **ERA5/ERA5-Land**.
3. Construye ~45 variables: lluvia de cada modelo (1 h, 3 h, 7 h), consenso (media, mediana, máx., dispersión, % de modelos que dan lluvia), humedad relativa, nubosidad, CAPE (energía convectiva) y ciclo diurno.
4. Entrena un modelo *hurdle* con **Gradient Boosting** (implementado desde cero, con histogramas, regularización L2, submuestreo y *early stopping*):
   - clasificador → probabilidad de lluvia por hora;
   - regresor (log) → mm que caerían **si llueve**, con corrección de sesgo de Duan.
5. **Valida** en las últimas ~3 semanas (datos no vistos) contra cada modelo individual. Si la IA no supera al mejor modelo en ese lugar, mezcla sus predicciones con las de ese modelo en la proporción que mejor funcionó en la validación.
6. Aplica el modelo a los pronósticos actuales y **fusiona** la probabilidad con >100 miembros de ensambles (ECMWF-ENS, GEFS, ICON-EPS), que también dan la banda de incertidumbre P10–P90.

Si algún servicio no responde, la app degrada con elegancia (por ejemplo, a consenso multi-modelo).

> Nota honesta sobre la exactitud: la lluvia tropical convectiva (la de Colombia) es de las variables más difíciles de predecir. El modelo mejora a los modelos crudos sobre todo en sesgo y calibración de probabilidad; la verificación que se muestra en pantalla es real y se calcula en cada ubicación. IMERG es una estimación satelital, no un pluviómetro: en zonas montañosas también tiene error, aunque es mucho más cercana a la lluvia real que el reanálisis ERA5.

## Fuentes de datos (gratuitas, sin API key)

| Fuente | Uso |
|---|---|
| [Open-Meteo](https://open-meteo.com) Forecast / Historical Forecast / Ensemble / Archive (ERA5) / Seasonal (CFSv2) / Geocoding | modelos NWP, ensambles, entrenamiento, tendencia a 3 meses |
| [Esri World Imagery](https://www.esri.com) | imágenes satelitales HD del globo al acercarse |
| [NOAA CPC](https://www.cpc.ncep.noaa.gov) ONI y Niño 3.4 semanal | estado de El Niño / La Niña |
| [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) — GOES-East ABI banda 13 | nubes en tiempo casi real |
| [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) — GPM IMERG Early Run | lluvia observada por satélite (mm/h) |
| [Open-Meteo Flood API](https://open-meteo.com/en/docs/flood-api) — GloFAS (Copernicus) | caudal de ríos: historia desde 1984 y pronóstico de 30 días |
| [Open-Meteo Elevation](https://open-meteo.com/en/docs/elevation-api) — Copernicus GLO-90 | relieve, pendiente, tierras altas y bajas |
| [ISRIC SoilGrids 2.0](https://soilgrids.org) | textura, pH, materia orgánica y tipo de suelo (250 m) |
| [BigDataCloud](https://www.bigdatacloud.com) | nombre del lugar al hacer clic en el globo |

## Backend (GitHub Actions + NASA Earthdata)

`backend/imerg_ingest.py` corre **cada hora** en GitHub Actions (mismo workflow del despliegue) y publica en `data/imerg/`:

| Archivo | Contenido |
|---|---|
| `meta.json` | metadatos de las rejillas y fechas |
| `cells/{i}_{j}.bin` | lluvia horaria IMERG **Late** (≈14 h de retraso) en celdas de 0.25°, últimos ~100 días — verdad para entrenar la IA |
| `early_latest.bin` | última media hora IMERG **Early** (≈4 h de retraso), 0.1° |
| `early_24h.bin` | acumulado de 24 h IMERG Early, 0.1° |

Formato: `uint16` little-endian, valor = mm × 10, `65535` = sin dato. El estado se conserva entre ejecuciones con `actions/cache`; la primera ejecución rellena ~100 días de historia (puede tardar 1–3 h).

### Configuración (una sola vez)

1. Crea una cuenta gratuita en [NASA Earthdata](https://urs.earthdata.nasa.gov/users/new).
2. En tu perfil de Earthdata → **Applications → Authorized Apps → Approve More Applications**, autoriza **NASA GESDISC DATA ARCHIVE** (sin esto, la descarga de IMERG falla).
3. En GitHub: *Settings → Secrets and variables → Actions → New repository secret*, crea `EARTHDATA_USERNAME` y `EARTHDATA_PASSWORD`.
4. En *Actions → Deploy a GitHub Pages → Run workflow* lánzalo una vez para el relleno inicial.

Sin credenciales el backend se omite y la app sigue funcionando con ERA5 y la imagen satelital de GIBS.

## Ejecutar

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # genera dist/
```

## Publicar

El workflow `.github/workflows/deploy.yml` publica en **GitHub Pages** al hacer push a `main` (y cada hora). Dominio propio: `forecast.deeprvoice.com` (archivo `public/CNAME` + registro CNAME en el DNS apuntando a `cdiazcastilla.github.io` + *Settings → Pages → Custom domain*).

## Estructura

```
src/
  main.js            orquestación de la UI
  style.css          estilos (glassmorphism oscuro)
  data/api.js        acceso a Open-Meteo y GIBS (GOES)
  data/imerg.js      capa satelital NASA GPM IMERG desde GIBS (decodificación a mm/h)
  data/crops.js      aptitud de cultivos (clima + suelo + terreno)
  data/terrain.js    relieve: pendiente, posición, exposición a inundación, zona alta cercana
  data/rivers.js     ríos: crecientes de retorno y pronóstico de desbordamiento (GloFAS)
  data/soil.js       suelo (SoilGrids), humedad por capas y subsuelo profundo
  data/livestock.js  pastos, estrés por calor (THI) y trashumancia
  ui/analysis.js     tarjeta y ventana de análisis del lugar
  ui/simulator.js    simulador de mejoras con fotos (antes/después, descargas)
  ui/assistant.js    chat del asistente con IA y resumen de datos del lugar que recibe
backend/
  imerg_ingest.py    ingesta horaria de IMERG (GitHub Actions + NASA Earthdata)
  send_alerts.py     alertas por correo: lluvia, sequía, ríos y calor (Supabase + Open-Meteo + Resend)
  ui/colors.js       rampa de color de lluvia
  data/cities.js     ciudades de referencia del mundo (etiquetas, búsqueda, lugar inicial)
  ai/gbm.js          Gradient Boosting desde cero
  ai/model.js        variables, entrenamiento, validación, inferencia
  ai/worker.js       Web Worker
  ui/globe.js        globo 3D y capas
  ui/charts.js       gráficas SVG (d3)
```
