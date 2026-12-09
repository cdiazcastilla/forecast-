// Escena 3D de la página de ingreso: Tierra con terminador día/noche real, nubes vivas,
// atmósfera, retícula holográfica, Colombia resaltada, celdas de lluvia y satélites en órbita.
import * as THREE from 'three';
import { feature } from 'topojson-client';

const BASE = import.meta.env.BASE_URL;
const DEG = Math.PI / 180;

// Mismo mapeo que THREE.SphereGeometry + textura equirectangular
export function ll2v(lat, lng, r = 1) {
  const phi = (lng + 180) * DEG, theta = (90 - lat) * DEG;
  return new THREE.Vector3(-r * Math.cos(phi) * Math.sin(theta), r * Math.cos(theta), r * Math.sin(phi) * Math.sin(theta));
}

// Punto subsolar real (aprox. suficiente para el terminador)
function subsolar(date = new Date()) {
  const day = (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5;
  const decl = -23.44 * Math.cos((2 * Math.PI / 365) * (day + 10));
  const h = date.getUTCHours() + date.getUTCMinutes() / 60;
  return { lat: decl, lng: -(h - 12) * 15 };
}

const NOISE = /* glsl */`
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*snoise(p); p*=2.03; a*=0.5; } return s; }
`;

export function createScene(canvas, { reducedMotion = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x02050b, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 200);
  camera.position.set(0, 0, 14);

  const loader = new THREE.TextureLoader();
  const tex = (f, srgb = true) => { const t = loader.load(`${BASE}textures/${f}`); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

  // ---------- Estrellas ----------
  {
    const N = 5000, pos = new Float32Array(N * 3), size = new Float32Array(N), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(40 + Math.random() * 60);
      pos.set([v.x, v.y, v.z], i * 3); size[i] = Math.pow(Math.random(), 6) * 3 + 0.6; seed[i] = Math.random() * 100;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('size', new THREE.BufferAttribute(size, 1));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() } },
      vertexShader: `attribute float size; attribute float seed; uniform float uTime; uniform float uPR; varying float vA;
        void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv;
          vA=0.55+0.45*sin(uTime*1.3+seed); gl_PointSize=size*uPR; }`,
      fragmentShader: `varying float vA; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d)*vA; gl_FragColor=vec4(vec3(0.75,0.85,1.0)*a,a); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    var stars = new THREE.Points(g, m);
    scene.add(stars);
  }

  // ---------- Tierra ----------
  const earth = new THREE.Group();
  scene.add(earth);
  const sunLocal = new THREE.Vector3();
  const sunWorld = new THREE.Vector3();
  const uniforms = {
    uDay: { value: tex('earth-blue-marble.jpg') },
    uNight: { value: tex('earth-night.jpg') },
    uWater: { value: tex('earth-water.png', false) },
    uSun: { value: sunWorld },
    uTime: { value: 0 },
  };
  const earthMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 wp=modelMatrix*vec4(position,1.0);
        vView=normalize(cameraPosition-wp.xyz); gl_Position=projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: `uniform sampler2D uDay; uniform sampler2D uNight; uniform sampler2D uWater; uniform vec3 uSun;
      varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      void main(){
        vec3 n=normalize(vN); float l=dot(n,normalize(uSun));
        float dayMix=smoothstep(-0.12,0.22,l);
        vec3 day=texture2D(uDay,vUv).rgb;
        day=mix(vec3(dot(day,vec3(0.3,0.59,0.11))),day,0.85)*vec3(0.92,1.0,1.08); // tono frío
        vec3 night=texture2D(uNight,vUv).rgb; night=pow(night,vec3(1.4))*vec3(1.0,0.78,0.5)*2.2;
        float water=texture2D(uWater,vUv).r;
        vec3 h=normalize(normalize(uSun)+vView); float spec=pow(max(dot(n,h),0.0),60.0)*water*0.9;
        vec3 col=mix(night+day*0.035, day*(0.18+0.95*max(l,0.0))+spec*vec3(0.75,0.85,1.0), dayMix);
        float term=exp(-pow(l*9.0,2.0)); col+=vec3(1.0,0.45,0.15)*term*0.08; // borde del atardecer
        float rim=pow(1.0-max(dot(n,vView),0.0),3.0); col+=vec3(0.25,0.6,1.0)*rim*0.55;
        gl_FragColor=vec4(col,1.0);
        #include <colorspace_fragment>
      }`,
  });
  earth.add(new THREE.Mesh(new THREE.SphereGeometry(1, 160, 160), earthMat));

  // Nubes procedurales que se mueven
  const cloudMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vView;
      void main(){ vP=position; vN=normalize(mat3(modelMatrix)*normal); vec4 wp=modelMatrix*vec4(position,1.0);
        vView=normalize(cameraPosition-wp.xyz); gl_Position=projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: `uniform vec3 uSun; uniform float uTime; varying vec3 vP; varying vec3 vN; varying vec3 vView;
      ${NOISE}
      void main(){
        vec3 p=vP*2.2; float lat=vP.y;
        // bandas: más nubes en la zona de convergencia intertropical y latitudes medias
        float band=0.55+0.45*exp(-pow((lat-0.08)*5.0,2.0))+0.35*exp(-pow((abs(lat)-0.75)*5.0,2.0));
        float n=fbm(p+vec3(uTime*0.010,0.0,uTime*0.006))+0.35*fbm(p*2.5-vec3(0.0,uTime*0.02,0.0));
        float c=smoothstep(0.08,0.55,n*band);
        vec3 nn=normalize(vN); float l=dot(nn,normalize(uSun));
        float lit=smoothstep(-0.15,0.35,l);
        float edge=pow(max(dot(nn,vView),0.0),0.6);
        vec3 col=mix(vec3(0.05,0.08,0.14),vec3(1.0),lit);
        gl_FragColor=vec4(col, c*0.82*edge*(0.25+0.75*lit));
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(1.012, 128, 128), cloudMat);
  earth.add(clouds);

  // Retícula holográfica
  const gridMat = new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 wp=modelMatrix*vec4(position,1.0); vView=normalize(cameraPosition-wp.xyz); gl_Position=projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      float line(float x, float w){ float f=abs(fract(x)-0.5); return smoothstep(w, 0.0, 0.5-f); }
      void main(){
        float g=max(line(vUv.x*36.0,0.035), line(vUv.y*18.0,0.035));
        float scan=smoothstep(0.0,0.02,0.02-abs(fract(vUv.y*1.0-uTime*0.05)-0.5)+0.0);
        float rim=pow(1.0-max(dot(normalize(vN),vView),0.0),2.2);
        float a=g*(0.05+0.5*rim)+scan*0.15*rim;
        gl_FragColor=vec4(vec3(0.35,0.75,1.0)*a, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  earth.add(new THREE.Mesh(new THREE.SphereGeometry(1.02, 96, 96), gridMat));

  // Atmósfera
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.0, 96, 96), new THREE.ShaderMaterial({
    uniforms: { uSun: uniforms.uSun },
    vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(mat3(modelMatrix)*normal); vec4 wp=modelMatrix*vec4(position,1.0); vW=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 v=normalize(cameraPosition-vW); float x=clamp(-dot(vN,v)/0.5,0.0,1.0);
        float i=pow(x,3.0)*0.85;
        float s=0.3+0.7*smoothstep(-0.5,0.5,dot(vN,normalize(uSun)));
        gl_FragColor=vec4(vec3(0.3,0.62,1.0)*i*s, 1.0); }`,
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  atmo.scale.setScalar(1.16);
  scene.add(atmo);

  // ---------- Colombia ----------
  const colombia = new THREE.Group();
  earth.add(colombia);
  fetch(`${BASE}countries-50m.json`).then((r) => r.json()).then((topo) => {
    const co = feature(topo, topo.objects.countries).features.find((f) => f.id === '170');
    if (!co) return;
    const pts = [];
    const polys = co.geometry.type === 'Polygon' ? [co.geometry.coordinates] : co.geometry.coordinates;
    for (const poly of polys) for (const ring of poly) for (let i = 0; i < ring.length - 1; i++) {
      pts.push(ll2v(ring[i][1], ring[i][0], 1.004), ll2v(ring[i + 1][1], ring[i + 1][0], 1.004));
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    colombia.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x8fd0ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })));
  }).catch(() => {});

  // Celdas de lluvia (anillos que pulsan + haz vertical) en ciudades
  const cells = new THREE.Group();
  earth.add(cells);
  const ringTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(120,200,255,0.9)'); g.addColorStop(0.25, 'rgba(70,160,255,0.35)'); g.addColorStop(1, 'rgba(40,120,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
  })();
  const cellList = [];
  function setCells(list) {
    cells.clear(); cellList.length = 0;
    for (const c of list) {
      const p = ll2v(c.lat, c.lng, 1.005), n = p.clone().normalize();
      const k = Math.max(0.15, c.intensity);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 }));
      glow.position.copy(p); glow.lookAt(p.clone().multiplyScalar(2)); glow.scale.setScalar(0.02 + 0.035 * k);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48), new THREE.MeshBasicMaterial({ color: 0x66b3ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      ring.position.copy(p); ring.lookAt(p.clone().multiplyScalar(2));
      const h = 0.04 + 0.16 * k;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, h, 6, 1, true), new THREE.MeshBasicMaterial({ color: 0x7fc4ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      beam.position.copy(n.clone().multiplyScalar(1.005 + h / 2)); beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      cells.add(glow, ring, beam);
      cellList.push({ ring, k, phase: Math.random() * 3 });
    }
  }

  // ---------- Satélites en órbita ----------
  const sats = [];
  function addOrbit(name, radius, incl, node, speed, color) {
    const g = new THREE.Group(); g.rotation.set(incl * DEG, node * DEG, 0); scene.add(g);
    const curve = new THREE.EllipseCurve(0, 0, radius, radius, 0, Math.PI * 2);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(256).map((p) => new THREE.Vector3(p.x, 0, p.y))),
      new THREE.LineDashedMaterial({ color, transparent: true, opacity: 0.35, dashSize: 0.03, gapSize: 0.025, blending: THREE.AdditiveBlending }));
    line.computeLineDistances(); g.add(line);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 12), new THREE.MeshBasicMaterial({ color }));
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.12), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    dot.add(halo); g.add(dot);
    sats.push({ name, g, dot, halo, radius, speed, a: Math.random() * Math.PI * 2 });
  }
  addOrbit('GPM · lluvia', 1.32, 65, 20, 0.22, 0x8fd0ff);
  addOrbit('GOES-16 · nubes', 1.7, 8, -10, 0.07, 0xffc27a);
  addOrbit('IA · HydroNet', 1.5, -35, 60, 0.14, 0xa48cff);

  // ---------- Interacción ----------
  const SPIN = reducedMotion ? 0 : 0.012;
  const state = { rotY: 0, rotX: 0.12, velY: SPIN, dragging: false, lastX: 0, lastY: 0, mx: 0, my: 0, intro: 0, dive: null, offsetX: 0.95 };
  // Colombia al frente al terminar la intro
  const coYaw = -(-74 + 90) * DEG; // giro para dejar lng=-74 mirando a la cámara
  state.rotY = coYaw - 0.15; // quedará un poco al este para que Colombia cruce lentamente
  let introSpin = 1.4;

  canvas.addEventListener('pointerdown', (e) => { state.dragging = true; state.lastX = e.clientX; state.lastY = e.clientY; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    state.mx = (e.clientX / innerWidth) * 2 - 1; state.my = (e.clientY / innerHeight) * 2 - 1;
    if (!state.dragging) return;
    const dx = e.clientX - state.lastX, dy = e.clientY - state.lastY;
    state.rotY += dx * 0.005; state.rotX = Math.max(-0.6, Math.min(0.7, state.rotX + dy * 0.003));
    state.velY = dx * 0.3; state.lastX = e.clientX; state.lastY = e.clientY;
  });
  const end = () => { state.dragging = false; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    // escritorio: Tierra a la derecha; móvil: arriba
    state.offsetX = w > 900 ? Math.min(1.25, 0.55 + 0.35 * (w / h)) : 0; state.offsetY = w > 900 ? 0 : -0.62;
  }
  new ResizeObserver(resize).observe(canvas); resize();

  const clock = new THREE.Clock();
  const ease = (t) => 1 - Math.pow(1 - t, 4);
  const labels = [];
  const tmp = new THREE.Vector3();
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
    uniforms.uTime.value = t; stars.material.uniforms.uTime.value = t;

    // intro: acercamiento desde lejos
    state.intro = Math.min(1, t / 3.2);
    const k = ease(state.intro);
    const base = innerWidth > 900 ? 4.25 : 5.2;
    let dist = 14 - (14 - base) * k;

    if (!state.dragging) {
      state.velY += (SPIN - state.velY) * 0.02;
      state.rotY += state.velY * dt;
    }
    const introRot = -introSpin * (1 - k);
    // inmersión final hacia Colombia
    if (state.dive) {
      const d = Math.min(1, (performance.now() - state.dive.t0) / 1800), e = d * d * (3 - 2 * d);
      state.rotY += (coYaw - state.rotY) * 0.08; state.rotX += (0.08 - state.rotX) * 0.08;
      dist = base - (base - 1.2) * e; state.offsetX *= 0.9; state.offsetY *= 0.9;
      if (d >= 1 && !state.dive.done) { state.dive.done = true; state.dive.resolve(); }
    }
    earth.rotation.set(state.rotX, state.rotY + introRot, 0, 'XYZ');

    // sol real en coordenadas de la Tierra → mundo
    const s = subsolar(); sunLocal.copy(ll2v(s.lat, s.lng, 1)); sunWorld.copy(sunLocal).applyQuaternion(earth.quaternion);
    clouds.rotation.y = t * 0.004;

    // cámara con paralaje suave
    const px = state.mx * 0.12, py = -state.my * 0.08;
    camera.position.set(-state.offsetX + px, state.offsetY + py, dist);
    camera.lookAt(-state.offsetX, state.offsetY, 0);
    atmo.position.set(0, 0, 0);

    // pulsos de lluvia
    for (const c of cellList) {
      const f = ((t * 0.6 + c.phase) % 1.6) / 1.6;
      c.ring.scale.setScalar(0.008 + (0.025 + 0.04 * c.k) * f);
      c.ring.material.opacity = (1 - f) * 0.9;
    }
    // satélites
    for (const s2 of sats) {
      s2.a += s2.speed * dt;
      s2.dot.position.set(Math.cos(s2.a) * s2.radius, 0, Math.sin(s2.a) * s2.radius);
      s2.halo.quaternion.copy(camera.quaternion);
    }
    for (const L of labels) {
      L.sat.dot.getWorldPosition(tmp);
      // ¿la Tierra (radio 1) tapa al satélite desde la cámara?
      const d = tmp.clone().sub(camera.position), len = d.length(); d.divideScalar(len);
      const b = camera.position.dot(d), c = camera.position.lengthSq() - 1, disc = b * b - c;
      const behind = disc > 0 && -b - Math.sqrt(disc) > 0 && -b - Math.sqrt(disc) < len;
      tmp.project(camera);
      L.el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * innerWidth}px, ${(-tmp.y * 0.5 + 0.5) * innerHeight}px)`;
      L.el.style.opacity = behind || state.intro < 0.8 ? 0 : 1;
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    setCells,
    attachSatLabels(container) {
      for (const s2 of sats) {
        const el = document.createElement('div'); el.className = 'sat-label'; el.innerHTML = `<i></i>${s2.name}`;
        container.appendChild(el); labels.push({ el, sat: s2 });
      }
    },
    dive() { return new Promise((resolve) => { state.dive = { t0: performance.now(), resolve }; }); },
  };
}
