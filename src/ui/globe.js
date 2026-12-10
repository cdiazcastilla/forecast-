import Globe from 'globe.gl';
import * as THREE from 'three';
import { feature } from 'topojson-client';
import { geoContains } from 'd3';
import { LABEL_CITIES } from '../data/cities.js';
import { goesCloudUrl } from '../data/api.js';

const BASE = import.meta.env.BASE_URL;

// Imágenes satelitales en alta definición (teselas Esri World Imagery) al acercarse.
const HD_URL = (x, y, l) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${l}/${y}/${x}`;
const HD_ON = 0.7;   // altitud (radios terrestres) por debajo de la cual se activa
const HD_OFF = 0.85; // histéresis para no parpadear

export { rainColor, RAIN_STOPS } from './colors.js';
import { rainColor } from './colors.js';

export async function createGlobe(el, { onPick, start = { lat: 6, lng: -72 } }) {
  const topo = await fetch(`${BASE}countries-50m.json`).then((r) => r.json());
  const countries = feature(topo, topo.objects.countries).features;
  const countryAt = (lat, lng) => countries.find((f) => geoContains(f, [lng, lat])) || null;

  const globe = new Globe(el, { animateIn: true })
    .width(el.clientWidth).height(el.clientHeight)
    .globeImageUrl(`${BASE}textures/earth-blue-marble.jpg`)
    .bumpImageUrl(`${BASE}textures/earth-topology.png`)
    .backgroundImageUrl(`${BASE}textures/night-sky.png`)
    .showAtmosphere(true).atmosphereColor('#4da3ff').atmosphereAltitude(0.22)
    .polygonsData([])
    .polygonCapColor(() => 'rgba(77,163,255,0.06)')
    .polygonSideColor(() => 'rgba(77,163,255,0.05)')
    .polygonStrokeColor(() => 'rgba(140,200,255,0.95)')
    .polygonAltitude(0.006)
    .polygonLabel(() => '')
    .onPolygonClick((f, ev, { lat, lng }) => onPick({ lat, lng }))
    .onGlobeClick(({ lat, lng }) => onPick({ lat, lng }))
    .labelsData(LABEL_CITIES)
    .labelLat('lat').labelLng('lng')
    // la fuente vectorial del globo no trae tildes: se normalizan sólo para la etiqueta 3D
    .labelText((d) => d.name.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    .labelSize(0.32).labelDotRadius(0.12).labelAltitude(0.012)
    .labelColor(() => 'rgba(230,240,255,0.85)').labelResolution(2)
    .onLabelClick((d) => onPick(d))
    .ringsData([]).ringColor(() => (t) => `rgba(120,200,255,${1 - t})`)
    .ringMaxRadius(2.4).ringPropagationSpeed(1.6).ringRepeatPeriod(900)
    .pointLat('lat').pointLng('lng').pointRadius('r').pointsMerge(false)
    .pointsTransitionDuration(500)
    .onPointClick((d) => onPick(d));

  const mat = globe.globeMaterial();
  mat.bumpScale = 6;
  mat.shininess = 8;
  new THREE.TextureLoader().load(`${BASE}textures/earth-water.png`, (tex) => {
    mat.specularMap = tex; mat.specular = new THREE.Color('#2a4b70'); mat.shininess = 18; mat.needsUpdate = true;
  });
  // luz algo más fría y teatral
  const lights = globe.lights();
  lights.forEach((l) => { if (l.type === 'DirectionalLight') l.intensity = 2.6; if (l.type === 'AmbientLight') l.intensity = 0.9; });

  const ctrl = globe.controls();
  ctrl.autoRotate = false; // el usuario mueve el globo a su gusto
  ctrl.enableDamping = true;
  ctrl.maxDistance = 650; // minDistance: el que fija globe.gl (a pocos km del suelo)


  globe.pointOfView({ lat: 22, lng: -40, altitude: 3.2 });
  let home = { lat: start.lat, lng: start.lng, altitude: 1.8 }; // planeta completo con el lugar al frente
  setTimeout(() => globe.pointOfView(home, 3200), 600);

  // Capa de nubes: infrarrojo GOES-East (tiempo casi real, NASA GIBS)
  let clouds = null, rainMesh = null;
  const R = globe.getGlobeRadius();
  new THREE.TextureLoader().setCrossOrigin('anonymous').load(goesCloudUrl(), (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    clouds = new THREE.Mesh(
      new THREE.SphereGeometry(R * 1.012, 96, 96),
      new THREE.MeshPhongMaterial({ map: tex, alphaMap: tex, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    clouds.rotation.y = -Math.PI / 2;
    clouds.visible = state.clouds;
    globe.scene().add(clouds);
    state.cloudsLoaded = true;
    api.onCloudStatus?.(true);
  }, undefined, () => api.onCloudStatus?.(false));

  // Grilla regional de lluvia: ~900 × 900 km alrededor del lugar seleccionado.
  // Paso de 0,75° (12 × 12 = 144 puntos): cada punto cuenta como una consulta al servicio de datos.
  const GRID_STEP = 0.75, BAR = 0.22 * (GRID_STEP / 0.6);
  function gridAround(p, half = 4.2, step = GRID_STEP) {
    const out = [];
    const lat0 = Math.round(p.lat / step) * step, lng0 = Math.round(p.lng / step) * step;
    const kx = 1 / Math.max(0.35, Math.cos((p.lat * Math.PI) / 180)); // misma distancia en km hacia los polos
    for (let lat = lat0 - half; lat <= lat0 + half + 1e-6; lat += step) {
      if (Math.abs(lat) > 89) continue;
      for (let lng = lng0 - half * kx; lng <= lng0 + half * kx + 1e-6; lng += step * kx) {
        const L = ((lng + 540) % 360) - 180;
        out.push({ lat: +lat.toFixed(2), lng: +L.toFixed(2) });
      }
    }
    return out;
  }
  let grid = []; // se llena con setRegion() al elegir el primer lugar

  let barRadius = BAR;
  const state = { clouds: true, mode: 'forecast', cloudsLoaded: false };

  const api = {
    globe, countryAt,
    get grid() { return grid; },
    /** Recalcula la grilla de lluvia alrededor de p; devuelve true si cambió. */
    setRegion(p) {
      const g = gridAround(p);
      if (grid.length && grid.length === g.length && grid[0].lat === g[0].lat && grid[0].lng === g[0].lng) return false;
      grid = g; return true;
    },
    setSelected(p) {
      globe.ringsData([{ lat: p.lat, lng: p.lng }]);
      home = { lat: p.lat, lng: p.lng, altitude: 1.8 };
      const c = countryAt(p.lat, p.lng);
      globe.polygonsData(c ? [c] : []);
      return c ? c.properties.name : '';
    },
    flyTo(p, alt = 1.15) { globe.pointOfView({ lat: p.lat, lng: p.lng, altitude: alt }, 1600); },
    home() { globe.pointOfView(home, 1200); },
    zoom(factor) {
      const pov = globe.pointOfView();
      globe.pointOfView({ ...pov, altitude: Math.min(5.5, Math.max(0.0008, pov.altitude * factor)) }, 450);
    },
    setClouds(v) { state.clouds = v; if (clouds) clouds.visible = v; },
    showForecast(cells) {
      globe.pointsData(cells)
        .pointAltitude((d) => Math.min(0.18, 0.004 + Math.sqrt(d.v) * 0.022))
        .pointColor((d) => rainColor(d.v))
        .pointRadius(() => barRadius)
        .pointLabel((d) => `<div class="gl-tip"><b>${d.v.toFixed(1)} mm</b><span>${d.p != null ? `prob. ${Math.round(d.p)}%` : ''}</span><em>${d.lat.toFixed(2)}, ${d.lng.toFixed(2)}</em></div>`);
    },
    showObserved(cells) {
      globe.pointsData(cells)
        .pointAltitude((d) => Math.min(0.18, 0.004 + Math.sqrt(d.v) * 0.03))
        .pointColor((d) => rainColor(d.v))
        .pointRadius(() => barRadius)
        .pointLabel((d) => `<div class="gl-tip"><b>${d.v.toFixed(1)} mm/h</b><span>máx. en la celda ${d.max.toFixed(1)} mm/h</span><em>NASA GPM IMERG · ${d.lat.toFixed(2)}, ${d.lng.toFixed(2)}</em></div>`);
    },
    /** Capa de lluvia satelital como textura sobre toda la esfera (null = ocultar). */
    setRainTexture(canvas) {
      if (!canvas) { if (rainMesh) rainMesh.visible = false; return; }
      if (!rainMesh) {
        rainMesh = new THREE.Mesh(
          new THREE.SphereGeometry(R * 1.004, 128, 128),
          new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.95 }),
        );
        rainMesh.rotation.y = -Math.PI / 2;
        globe.scene().add(rainMesh);
      }
      if (rainMesh.material.map) rainMesh.material.map.dispose();
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      rainMesh.material.map = tex;
      rainMesh.material.needsUpdate = true;
      rainMesh.visible = true;
    },
    clearPoints() { globe.pointsData([]); },
    resize() { globe.width(el.clientWidth).height(el.clientHeight); },
  };
  // Cambio automático entre Blue Marble (lejos) y teselas HD (cerca)
  let hd = false, labelBucket = null;
  globe.globeTileEngineMaxLevel(17).onZoom((pov) => {
    const want = hd ? pov.altitude < HD_OFF : pov.altitude < HD_ON;
    if (want !== hd) {
      hd = want;
      globe.globeTileEngineUrl(hd ? HD_URL : null);
      api.onHdChange?.(hd);
    }
    // nubes y lluvia se desvanecen al bajar mucho para no tapar el terreno
    const fade = Math.min(1, Math.max(0, (pov.altitude - 0.02) / 0.1));
    if (clouds) clouds.material.opacity = 0.75 * fade;
    if (rainMesh) rainMesh.material.opacity = 0.95 * Math.max(0.35, fade);
    // etiquetas de ciudades: tamaño constante en pantalla (si no, crecen al acercarse)
    const bucket = Math.round(Math.log(Math.min(pov.altitude, 1.15)) / Math.log(1.3));
    if (bucket !== labelBucket) {
      labelBucket = bucket;
      const k = Math.pow(1.3, bucket) / 1.15;
      const size = 0.32 * Math.pow(k, 0.6);
      globe.labelSize(size).labelDotRadius(size * 0.38);
      barRadius = BAR * Math.pow(k, 0.75); // columnas de lluvia más delgadas de cerca
      globe.pointRadius(() => barRadius);
    }
    api.onAltitude?.(pov.altitude);
  });

  new ResizeObserver(() => api.resize()).observe(el);
  return api;
}
