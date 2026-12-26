// A real 3D globe (WebGL, three.js) for the home page: NASA Blue Marble texture, ocean glints, clouds,
// a glowing atmosphere, a faint graticule, an orbit with small satellites and drifting dust.
// earth.js owns the spinning, the zones and the pop-ups; this file only draws the ball and handles zoom (buttons, +/- keys, Ctrl+wheel, pinch).
import * as THREE from './vendor/three.module.min.js';

const FIT = 0.86;                 // share of the canvas the ball fills at zoom 1 (the rest is the atmosphere)
const ZMIN = 0.7, ZMAX = 1.7;
const FOV = 30;
const SUN = new THREE.Vector3(-0.45, 0.5, 0.74).normalize();

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ocean mask for the glints: water is blue-dominant in the Blue Marble image
function oceanMask(img) {
  // measured on a small copy (averaging hides the JPEG blocks of the photo), then stretched smoothly, so the glints have soft edges
  const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const v = (0.22 + 0.78 * Math.max(0, Math.min(1, (p[i + 2] - p[i] - 4) / 36))) * 255;
    p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  const big = document.createElement('canvas'); big.width = 1024; big.height = 512;
  const bg = big.getContext('2d'); bg.imageSmoothingEnabled = true; bg.imageSmoothingQuality = 'high'; bg.drawImage(c, 0, 0, 1024, 512);
  const t = new THREE.CanvasTexture(big); t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}

// soft, horizontally seamless cloud cover (value noise, a few octaves); small on purpose, the clouds are blurry anyway
function cloudTexture() {
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), d = g.createImageData(W, H), p = d.data;
  const hash = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const smooth = (t) => t * t * (3 - 2 * t);
  const noise = (x, y, per, s) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = smooth(x - xi), fy = smooth(y - yi);
    const a = hash(((xi % per) + per) % per, yi, s), b = hash((((xi + 1) % per) + per) % per, yi, s);
    const c2 = hash(((xi % per) + per) % per, yi + 1, s), e = hash((((xi + 1) % per) + per) % per, yi + 1, s);
    return a + (b - a) * fx + (c2 - a) * fy + (a - b - c2 + e) * fx * fy;
  };
  for (let y = 0; y < H; y++) {
    const lat = Math.abs(y / H - 0.5) * 2;                 // 0 equator .. 1 pole
    for (let x = 0; x < W; x++) {
      let v = 0, amp = 0.55, f = 4, tot = 0;
      for (let o = 0; o < 5; o++) { v += amp * noise((x / W) * f, (y / H) * f * 0.5, f, o + 1); tot += amp; amp *= 0.5; f *= 2; }
      v /= tot;
      let a = Math.max(0, (v - 0.46) * 3.4);
      a *= 1 - 0.45 * Math.max(0, lat - 0.75) * 4;          // thinner over the poles
      const k = (y * W + x) * 4; p[k] = p[k + 1] = p[k + 2] = 255; p[k + 3] = Math.min(235, a * 255);
    }
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
}

function graticule() {
  const pts = [], seg = 96, r = 1.004;
  const ll = (lat, lon) => { const la = lat * Math.PI / 180, lo = lon * Math.PI / 180; return [r * Math.cos(la) * Math.sin(lo), r * Math.sin(la), r * Math.cos(la) * Math.cos(lo)]; };
  for (const lat of [-60, -30, 0, 30, 60]) for (let i = 0; i < seg; i++) pts.push(...ll(lat, (i / seg) * 360), ...ll(lat, ((i + 1) / seg) * 360));
  for (let lon = 0; lon < 360; lon += 30) for (let i = 0; i < seg / 2; i++) pts.push(...ll(-90 + (i / (seg / 2)) * 180, lon), ...ll(-90 + ((i + 1) / (seg / 2)) * 180, lon));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x7fd6ff, transparent: true, opacity: 0.09, depthWrite: false }));
}

const RIM_VERT = `varying vec3 vN; varying vec3 vV;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const RIM_FRAG = `varying vec3 vN; varying vec3 vV; uniform vec3 uSun;
void main(){
  float f = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 2.8);
  float lit = 0.3 + 0.7 * smoothstep(-0.35, 0.85, dot(normalize(vN), uSun));
  vec3 blue = vec3(0.22, 0.58, 1.0), teal = vec3(0.2, 0.95, 0.7);
  vec3 col = mix(teal, blue, smoothstep(-0.5, 0.6, dot(normalize(vN), uSun)));
  gl_FragColor = vec4(col * 1.25, clamp(f * 1.15 * lit, 0.0, 1.0));
  #include <colorspace_fragment>
}`;
const HALO_VERT = `varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const HALO_FRAG = `varying vec2 vP; uniform float uR; uniform float uAspect; uniform vec2 uSun;
void main(){
  vec2 q = vec2(vP.x * uAspect, vP.y);
  float r = length(q) / uR;
  float edge = 1.0 - smoothstep(0.72, 0.98, max(abs(vP.x), abs(vP.y)));   // fades out before the canvas edge, so no box shows
  float a = exp(-max(r - 1.0, 0.0) * 8.0) * smoothstep(0.9, 1.0, r) * 0.62 * edge;
  vec2 dir = normalize(q + 1e-5);
  float lit = 0.4 + 0.6 * smoothstep(-0.6, 0.9, dot(dir, uSun));
  vec3 blue = vec3(0.2, 0.55, 1.0), teal = vec3(0.15, 0.95, 0.7);
  vec3 col = mix(teal, blue, smoothstep(-0.7, 0.5, dot(dir, uSun)));
  gl_FragColor = vec4(col, a * lit);
  #include <colorspace_fragment>
}`;

export async function createGlobe({ canvas, stage, textureUrl, onWake, force = false }) {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: true, powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: !force,       // software rendering would be slower than the plain 2D globe
  });
  if (!renderer.getContext()) throw new Error('no webgl');
  renderer.setClearColor(0x000000, 0);

  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('texture')); i.src = textureUrl; });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
  const tanHalf = Math.tan((FOV / 2) * Math.PI / 180);
  let dist = 1 / (FIT * tanHalf);

  // ---- sky behind the ball: atmosphere halo (screen space), dust, orbit ----
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, transparent: true, depthTest: false, depthWrite: false,
    uniforms: { uR: { value: 1 }, uAspect: { value: 1 }, uSun: { value: new THREE.Vector2(SUN.x, SUN.y).normalize() } },
  }));
  halo.frustumCulled = false; halo.renderOrder = -10; scene.add(halo);

  const glow = glowTexture();
  const dustN = 240, dpos = new Float32Array(dustN * 3), dcol = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN; i++) {
    const r = 2.1 + Math.random() * 2.2, th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    dpos[i * 3] = r * Math.sin(ph) * Math.cos(th); dpos[i * 3 + 1] = r * Math.cos(ph); dpos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th) - 1.2;
    const k = Math.random(), c = k < 0.6 ? [0.7, 0.88, 1] : k < 0.85 ? [0.5, 1, 0.85] : [1, 1, 1];
    dcol.set(c, i * 3);
  }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3)); dg.setAttribute('color', new THREE.BufferAttribute(dcol, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ size: 0.07, map: glow, vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false, sizeAttenuation: true }));
  scene.add(dust);

  const tilt = new THREE.Group(); tilt.rotation.x = 22 * Math.PI / 180; scene.add(tilt);

  const orbit = new THREE.Group(); orbit.rotation.set(1.1, 0.4, 0.2); tilt.add(orbit);
  const ringPts = []; for (let i = 0; i <= 160; i++) { const a = (i / 160) * Math.PI * 2; ringPts.push(new THREE.Vector3(Math.cos(a) * 1.32, 0, Math.sin(a) * 1.32)); }
  orbit.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ringPts), new THREE.LineBasicMaterial({ color: 0x5fc8ff, transparent: true, opacity: 0.2, depthWrite: false })));
  const sats = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)),
    new THREE.PointsMaterial({ size: 0.11, map: glow, color: 0x9be8ff, transparent: true, depthWrite: false, sizeAttenuation: true }));
  sats.frustumCulled = false; orbit.add(sats);

  // ---- the ball ----
  const map = new THREE.Texture(img); map.colorSpace = THREE.SRGBColorSpace; map.needsUpdate = true;
  map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); map.wrapS = THREE.RepeatWrapping;
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshPhongMaterial({
    map, bumpMap: map, bumpScale: 0.012, specularMap: oceanMask(img), specular: 0x436fa6, shininess: 46,
  }));
  tilt.add(earth);
  earth.add(graticule());
  const rim = new THREE.Mesh(new THREE.SphereGeometry(1.025, 64, 48), new THREE.ShaderMaterial({
    vertexShader: RIM_VERT, fragmentShader: RIM_FRAG, transparent: true, depthWrite: false,
    uniforms: { uSun: { value: SUN.clone() } },
  }));
  tilt.add(rim);

  scene.add(new THREE.AmbientLight(0x2a4a86, 1.25));
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.1); sun.position.copy(SUN).multiplyScalar(5); scene.add(sun);
  const blueFill = new THREE.DirectionalLight(0x2f8cff, 1.1); blueFill.position.set(2.5, -0.6, -2.4); scene.add(blueFill);
  const greenFill = new THREE.PointLight(0x30ffb4, 9, 7, 1.6); greenFill.position.set(1.8, -1.5, 2.2); scene.add(greenFill);

  // clouds come a moment later so the first picture is not delayed
  let clouds = null;
  const addClouds = () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1.012, 64, 48), new THREE.MeshPhongMaterial({ map: cloudTexture(), transparent: true, opacity: 0.55, depthWrite: false, shininess: 4 }));
    tilt.add(m); clouds = m; onWake?.();
  };
  (window.requestIdleCallback || ((f) => setTimeout(f, 400)))(addClouds, { timeout: 1500 });

  // ---- size + zoom ----
  let zoom = 1, zoomTo = 1, w = 0, h = 0;
  const pr = () => Math.min(window.devicePixelRatio || 1, 1.75);
  function resize() {
    const cw = canvas.clientWidth || 300, ch = canvas.clientHeight || cw;
    if (cw === w && ch === h) return;
    w = cw; h = ch; renderer.setPixelRatio(pr()); renderer.setSize(cw, ch, false);
    camera.aspect = cw / ch; camera.updateProjectionMatrix();
    halo.material.uniforms.uAspect.value = cw / ch;
  }
  function place() {
    dist = 1 / (FIT * tanHalf) / zoom;
    camera.position.set(0, 0, dist); camera.lookAt(0, 0, 0);
    halo.material.uniforms.uR.value = Math.tan(Math.asin(Math.min(0.99, 1 / dist))) / tanHalf;
  }
  const setZoom = (z) => { zoomTo = Math.max(ZMIN, Math.min(ZMAX, z)); onWake?.(); };
  const zoomBy = (f) => setZoom(zoomTo * f);

  // pinch (two pointers), Ctrl+wheel (also a trackpad pinch), +/- keys
  const ptr = new Map(); let pinch0 = 0, zoom0 = 1, pinching = false;
  const dist2 = () => { const [a, b] = [...ptr.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  stage.addEventListener('pointerdown', (e) => {
    ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptr.size === 2) { pinching = true; pinch0 = dist2() || 1; zoom0 = zoomTo; }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!ptr.has(e.pointerId)) return;
    ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinching && ptr.size >= 2) setZoom(zoom0 * dist2() / pinch0);
  });
  const up = (e) => { ptr.delete(e.pointerId); if (ptr.size < 2) setTimeout(() => { if (ptr.size < 2) pinching = false; }, 120); };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZoom(zoomTo * Math.exp(-e.deltaY * 0.0022)); }, { passive: false });
  stage.addEventListener('keydown', (e) => {
    if (e.key === '+' || e.key === '=') { zoomBy(1.15); e.preventDefault(); }
    else if (e.key === '-' || e.key === '_') { zoomBy(1 / 1.15); e.preventDefault(); }
  });

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); api.lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { api.lost = false; onWake?.(); });

  // the sun leans toward the pointer (dir: -1..1 across the globe), eased so it feels like light, not a cursor
  const light = { x: 0, y: 0, tx: 0, ty: 0 }, sunDir = new THREE.Vector3();
  const setLight = (nx, ny) => { light.tx = Math.max(-1, Math.min(1, nx)); light.ty = Math.max(-1, Math.min(1, ny)); onWake?.(); };
  const lightMoving = () => Math.abs(light.tx - light.x) > 0.003 || Math.abs(light.ty - light.y) > 0.003;
  function applyLight() {
    light.x += (light.tx - light.x) * 0.12; light.y += (light.ty - light.y) * 0.12;
    sunDir.set(SUN.x + light.x * 0.55, SUN.y - light.y * 0.45, SUN.z).normalize();
    sun.position.copy(sunDir).multiplyScalar(5); rim.material.uniforms.uSun.value.copy(sunDir);
    halo.material.uniforms.uSun.value.set(sunDir.x, sunDir.y).normalize();
  }

  const sp = new Float32Array(9);
  function render(angleDeg, now = performance.now()) {
    if (api.lost) return;
    resize(); applyLight();
    zoom += (zoomTo - zoom) * 0.2; if (Math.abs(zoomTo - zoom) < 0.002) zoom = zoomTo;
    place();
    const t = now / 1000;
    earth.rotation.y = -Math.PI / 2 + (angleDeg * Math.PI) / 180;
    if (clouds) clouds.rotation.y = earth.rotation.y + t * 0.004;
    dust.rotation.y = t * 0.02; dust.rotation.x = Math.sin(t * 0.05) * 0.05;
    for (let i = 0; i < 3; i++) { const a = t * 0.35 + (i * Math.PI * 2) / 3; sp[i * 3] = Math.cos(a) * 1.32; sp[i * 3 + 1] = 0; sp[i * 3 + 2] = Math.sin(a) * 1.32; }
    sats.geometry.attributes.position.array.set(sp); sats.geometry.attributes.position.needsUpdate = true;
    renderer.render(scene, camera);
  }

  const api = {
    lost: false, render, resize: () => { w = h = 0; },
    zoomBy, setLight, animating: () => zoom !== zoomTo || !clouds || lightMoving(), pinching: () => pinching,
    dispose() { renderer.dispose(); },
  };
  return api;
}
