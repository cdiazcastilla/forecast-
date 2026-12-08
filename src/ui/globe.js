import Globe from 'globe.gl';
import * as THREE from 'three';
import { feature } from 'topojson-client';
import { geoContains } from 'd3';
import { CITIES } from '../data/cities.js';
import { goesCloudUrl } from '../data/api.js';

const BASE = import.meta.env.BASE_URL;

// Rampa secuencial de un solo tono (azul) que va de "recede en el fondo oscuro" a "brilla".
export const RAIN_STOPS = [
  [0, [120, 150, 190, 0.12]],
  [0.2, [45, 95, 170, 0.55]],
  [1, [37, 125, 224, 0.75]],
  [3, [51, 140, 237, 0.85]],
  [8, [106, 171, 241, 0.92]],
  [20, [157, 200, 247, 0.96]],
  [40, [204, 227, 253, 1]],
];
export function rainColor(mm, alphaMul = 1) {
  let a = RAIN_STOPS[0], b = RAIN_STOPS[RAIN_STOPS.length - 1];
  for (let i = 0; i < RAIN_STOPS.length - 1; i++) if (mm >= RAIN_STOPS[i][0] && mm <= RAIN_STOPS[i + 1][0]) { a = RAIN_STOPS[i]; b = RAIN_STOPS[i + 1]; break; }
  if (mm > b[0]) a = b;
  const t = a === b ? 0 : (mm - a[0]) / (b[0] - a[0]);
  const c = a[1].map((v, k) => v + (b[1][k] - v) * t);
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${(c[3] * alphaMul).toFixed(3)})`;
}

export async function createGlobe(el, { onPick }) {
  const topo = await fetch(`${BASE}countries-50m.json`).then((r) => r.json());
  const countries = feature(topo, topo.objects.countries).features;
  const colombia = countries.find((f) => f.id === '170' || f.properties.name === 'Colombia');
  const neighbors = countries.filter((f) => ['218', '604', '076', '862', '591', '188', '558', '340'].includes(f.id));

  const globe = new Globe(el, { animateIn: true })
    .width(el.clientWidth).height(el.clientHeight)
    .globeImageUrl(`${BASE}textures/earth-blue-marble.jpg`)
    .bumpImageUrl(`${BASE}textures/earth-topology.png`)
    .backgroundImageUrl(`${BASE}textures/night-sky.png`)
    .showAtmosphere(true).atmosphereColor('#4da3ff').atmosphereAltitude(0.22)
    .polygonsData([colombia, ...neighbors])
    .polygonCapColor((f) => (f === colombia ? 'rgba(77,163,255,0.06)' : 'rgba(0,0,0,0)'))
    .polygonSideColor(() => 'rgba(77,163,255,0.05)')
    .polygonStrokeColor((f) => (f === colombia ? 'rgba(140,200,255,0.95)' : 'rgba(255,255,255,0.18)'))
    .polygonAltitude((f) => (f === colombia ? 0.006 : 0.002))
    .polygonLabel(() => '')
    .onPolygonClick((f, ev, { lat, lng }) => onPick({ lat, lng }))
    .onGlobeClick(({ lat, lng }) => onPick({ lat, lng }))
    .labelsData(CITIES.slice(0, 32))
    .labelLat('lat').labelLng('lng')
    // la fuente vectorial del globo no trae tildes: se normalizan sólo para la etiqueta 3D
    .labelText((d) => d.name.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    .labelSize(0.32).labelDotRadius(0.14).labelAltitude(0.012)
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
  ctrl.autoRotate = false; ctrl.autoRotateSpeed = 0.35; ctrl.enableDamping = true; ctrl.minDistance = 125; ctrl.maxDistance = 650;

  // Rotación automática: sólo cuando el usuario lleva un rato sin tocar el globo.
  const IDLE_MS = 12000;
  let rotateEnabled = true, idleTimer = null;
  const armIdle = () => {
    ctrl.autoRotate = false;
    clearTimeout(idleTimer);
    if (rotateEnabled) idleTimer = setTimeout(() => { ctrl.autoRotate = true; }, IDLE_MS);
  };
  ctrl.addEventListener('start', armIdle);
  armIdle();

  globe.pointOfView({ lat: 22, lng: -40, altitude: 3.2 });
  const HOME = { lat: 6, lng: -72, altitude: 1.8 }; // planeta completo con Colombia al frente
  setTimeout(() => globe.pointOfView(HOME, 3200), 600);

  // Capa de nubes: infrarrojo GOES-East (tiempo casi real, NASA GIBS)
  let clouds = null;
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

  // Puntos de grilla dentro de Colombia
  const grid = [];
  const step = 0.6;
  for (let lat = -4.2; lat <= 12.6; lat += step) {
    for (let lng = -79.2; lng <= -66.9; lng += step) {
      if (geoContains(colombia, [lng, lat])) grid.push({ lat: +lat.toFixed(2), lng: +lng.toFixed(2) });
    }
  }
  grid.push({ lat: 12.55, lng: -81.72 }); // San Andrés

  const state = { clouds: true, mode: 'forecast', cloudsLoaded: false };

  const api = {
    globe, grid, colombia,
    setSelected(p) {
      globe.ringsData([{ lat: p.lat, lng: p.lng }]);
    },
    flyTo(p, alt = 1.15) { armIdle(); globe.pointOfView({ lat: p.lat, lng: p.lng, altitude: alt }, 1600); },
    home() { armIdle(); globe.pointOfView(HOME, 1200); },
    zoom(factor) {
      armIdle();
      const pov = globe.pointOfView();
      globe.pointOfView({ ...pov, altitude: Math.min(5.5, Math.max(0.25, pov.altitude * factor)) }, 450);
    },
    setAutoRotate(v) { rotateEnabled = v; if (!v) { ctrl.autoRotate = false; clearTimeout(idleTimer); } else ctrl.autoRotate = true; },
    setClouds(v) { state.clouds = v; if (clouds) clouds.visible = v; },
    showForecast(cells) {
      globe.pointsData(cells)
        .pointAltitude((d) => Math.min(0.18, 0.004 + Math.sqrt(d.v) * 0.022))
        .pointColor((d) => rainColor(d.v))
        .pointRadius(() => 0.22)
        .pointLabel((d) => `<div class="gl-tip"><b>${d.v.toFixed(1)} mm</b><span>${d.p != null ? `prob. ${Math.round(d.p)}%` : ''}</span><em>${d.lat.toFixed(2)}, ${d.lng.toFixed(2)}</em></div>`);
    },
    showObserved(stations) {
      globe.pointsData(stations)
        .pointAltitude((d) => Math.min(0.2, 0.004 + Math.sqrt(d.mm) * 0.02))
        .pointColor((d) => (d.mm < 0.1 ? 'rgba(180,190,210,0.45)' : rainColor(d.mm)))
        .pointRadius(() => 0.16)
        .pointLabel((d) => `<div class="gl-tip"><b>${d.mm.toFixed(1)} mm · 24 h</b><span>${d.name}</span><em>${d.mun || ''} ${d.dep ? '· ' + d.dep : ''}<br>IDEAM ${d.last ? d.last.slice(0, 16).replace('T', ' ') : ''}</em></div>`);
    },
    clearPoints() { globe.pointsData([]); },
    resize() { globe.width(el.clientWidth).height(el.clientHeight); },
  };
  new ResizeObserver(() => api.resize()).observe(el);
  return api;
}
