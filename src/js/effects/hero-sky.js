import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  NormalBlending,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Points,
} from "three";
import { bindContextLoss, createRenderer, ensureLoop, noteCalls, registerJob, trackQuality, watchBox } from "./core.js";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  const u = Math.max(rng(), 1e-6);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * v);
}

const STAR_VERT = `
attribute float aSize;
attribute float aPhase;
attribute float aShell;
attribute vec3 aColor;
uniform float uTime;
uniform float uDpr;
uniform vec2 uPointer;
uniform float uScroll;
uniform float uOpacity;
uniform vec2 uResolution;
varying vec3 vColor;
varying float vAlpha;
varying float vBig;
void main() {
  vec3 p = vec3(position.x * uResolution.x, (1.0 - position.y) * uResolution.y, 0.0);
  p.xy += uPointer * (aShell * 4.0);
  p.y += uScroll * uResolution.y * 0.06;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = aSize * uDpr / aShell;
  float tw = 0.75 + 0.25 * sin(uTime * 0.0012 * (0.7 + aShell * 0.15) + aPhase);
  vAlpha = tw * uOpacity;
  vColor = aColor;
  vBig = step(1.2, aSize);
}
`;

const STAR_FRAG = `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
varying float vBig;
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float d = length(pc);
  float disc = smoothstep(0.5, 0.12, d);
  float halo = smoothstep(0.5, 0.0, d) * 0.28 * vBig;
  float alpha = max(disc, halo) * vAlpha;
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(vColor, alpha);
}
`;

const AURORA_FRAG = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec2 uShift;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p){ return noise(p) * 0.65 + noise(p * 2.0) * 0.35; }
vec4 ribbon(vec2 uv, float t, float x0, float x1, float base, float amp, float freq, float height, float alpha, float speed, float phase, float violet){
  if (uv.x < x0 || uv.x > x1) return vec4(0.0);
  float u = (uv.x - x0) / (x1 - x0);
  float env = pow(max(sin(3.14159265 * u), 0.0), 1.4);
  float y = base + amp * (sin(uv.x * freq + t * speed + phase) + 0.35 * sin(uv.x * freq * 2.7 + t * speed * 0.6 + phase));
  float dist = y - uv.y;
  if (dist <= -0.02) return vec4(0.0);
  float curtain = smoothstep(0.0, 0.02, dist) * exp(-dist / height);
  float rays = 0.55 + 0.45 * fbm(vec2(uv.x * 40.0, t * 0.05));
  float a = alpha * env * rays * curtain;
  float h = clamp(dist / height, 0.0, 1.0);
  vec3 teal = vec3(0.239, 0.949, 0.690);
  vec3 icev = vec3(0.616, 0.482, 1.0);
  vec3 vio = vec3(0.482, 0.302, 1.0);
  vec3 ramp = mix(mix(teal, icev, smoothstep(0.0, 0.55, h)), vio, smoothstep(0.45, 1.0, h));
  ramp = mix(ramp, mix(icev, vio, h), violet);
  a *= 1.0 - smoothstep(0.62, 1.0, h);
  return vec4(ramp * a, a);
}
void main(){
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y) + uShift;
  float t = uTime / 1000.0;
  vec4 r1 = ribbon(uv, t, 0.30, 1.02, 0.40, 0.08, 5.2, 0.34, 0.16, 0.12, 1.1, 0.0);
  vec4 r2 = ribbon(uv, t, 0.48, 1.05, 0.30, 0.06, 4.1, 0.26, 0.12, 0.07, 2.6, 1.0);
  vec4 r3 = ribbon(uv, t, 0.10, 0.62, 0.22, 0.05, 3.3, 0.18, 0.06, 0.05, 4.0, 1.0);
  float raw = r1.a + r2.a + r3.a;
  float a = min(raw, 0.35);
  vec3 col = r1.rgb + r2.rgb + r3.rgb;
  vec3 straight = raw > 0.0 ? col / raw : vec3(0.0);
  float breath = 0.925 + 0.075 * sin(t * 6.2831853 / 24.0);
  float boost = uIntensity * breath;
  gl_FragColor = vec4(straight * boost, a * boost);
}
`;

const GLOW_FRAG = `
precision highp float;
varying vec2 vUv;
void main(){
  vec2 p = vUv - vec2(0.5, 0.62);
  p = mat2(0.891, -0.454, 0.454, 0.891) * p;
  p.y *= 6.0;
  float d = length(p);
  float a = smoothstep(0.55, 0.0, d) * 0.10;
  gl_FragColor = vec4(vec3(0.47, 0.43, 0.78), a);
}
`;

const GRAD_FRAG = `
precision highp float;
varying vec2 vUv;
void main(){
  vec3 top = vec3(0.027, 0.039, 0.118);
  vec3 mid = vec3(0.039, 0.051, 0.149);
  vec3 bot = vec3(0.020, 0.024, 0.051);
  float y = 1.0 - vUv.y;
  vec3 col = mix(top, mid, smoothstep(0.0, 0.55, y));
  col = mix(col, bot, smoothstep(0.55, 1.0, y));
  gl_FragColor = vec4(col, 1.0);
}
`;

function hex(value) {
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function makePoints(aspect, count, seed, kind, density) {
  const rng = mulberry32(seed);
  const n = Math.max(1, Math.round(count * density));
  const positions = new Float32Array(n * 3);
  const sizes = new Float32Array(n);
  const phases = new Float32Array(n);
  const shells = new Float32Array(n);
  const colors = new Float32Array(n * 3);
  const ice = hex(0xcfe9ff);
  const violet = hex(0xe2d4ff);
  const milk = hex(0xdcd6ff);
  const ang = (27 * Math.PI) / 180;
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  for (let i = 0; i < n; i++) {
    let x;
    let y;
    let size;
    let shell = 1;
    let color = [1, 1, 1];
    if (kind === "band") {
      const t = rng() * 2.4 - 1.2;
      const g = gauss(rng);
      x = 0.5 + t * 0.72 * dx + (g * 0.06 * -dy) / aspect;
      y = 0.42 + t * 0.55 * dy + g * 0.06 * dx;
      size = 0.3 + rng() * 0.5;
      color = milk;
      shells[i] = 1;
    } else {
      shell = 1 + (i % 3);
      x = rng();
      y = rng();
      const big = rng() < 0.08;
      size = big ? 1.2 + rng() * 1.1 : 0.5 + rng() * 0.6;
      const roll = rng();
      if (roll < 0.18) color = ice;
      else if (roll < 0.3) color = violet;
      shells[i] = shell;
    }
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = 0;
    sizes[i] = size;
    phases[i] = rng() * Math.PI * 2;
    colors[i * 3] = color[0];
    colors[i * 3 + 1] = color[1];
    colors[i * 3 + 2] = color[2];
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new BufferAttribute(phases, 1));
  geometry.setAttribute("aShell", new BufferAttribute(shells, 1));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  return { geometry, count: n };
}

function pointsMaterial(uniforms) {
  return new ShaderMaterial({
    uniforms,
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
  });
}

function buildSky(width, height, { aurora = true, density = 1, gradient = false } = {}) {
  const scene = new Scene();
  const camera = new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 20);
  camera.position.set(width / 2, height / 2, 10);
  camera.lookAt(width / 2, height / 2, 0);
  const uniforms = {
    uTime: { value: 0 },
    uDpr: { value: 1 },
    uPointer: { value: { x: 0, y: 0 } },
    uScroll: { value: 0 },
    uOpacity: { value: 1 },
    uResolution: { value: { x: width, y: height } },
    uIntensity: { value: 1 },
    uShift: { value: { x: 0, y: 0 } },
  };
  const setPointer = (x, y) => {
    uniforms.uPointer.value.x = x;
    uniforms.uPointer.value.y = y;
  };
  const setShift = (x, y) => {
    uniforms.uShift.value.x = x;
    uniforms.uShift.value.y = y;
  };
  const meshes = [];
  if (gradient) {
    const mat = new ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: GRAD_FRAG,
      depthWrite: false,
      depthTest: false,
    });
    const mesh = new Mesh(new PlaneGeometry(width, height), mat);
    mesh.position.set(width / 2, height / 2, 0);
    scene.add(mesh);
    meshes.push(mesh);
  }
  const glowMat = new ShaderMaterial({
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: NormalBlending,
  });
  const glow = new Mesh(new PlaneGeometry(width, height), glowMat);
  glow.position.set(width / 2, height / 2, 0);
  scene.add(glow);
  meshes.push(glow);

  const band = makePoints(width / height, 2500, 11, "band", density);
  const bandMat = pointsMaterial(uniforms);
  const bandPoints = new Points(band.geometry, bandMat);
  scene.add(bandPoints);
  meshes.push(bandPoints);

  const stars = makePoints(width / height, 6000, 7, "stars", density);
  const starMat = pointsMaterial(uniforms);
  const starPoints = new Points(stars.geometry, starMat);
  scene.add(starPoints);
  meshes.push(starPoints);

  let auroraMesh = null;
  if (aurora) {
    const mat = new ShaderMaterial({
      uniforms,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: AURORA_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
    });
    auroraMesh = new Mesh(new PlaneGeometry(width, height), mat);
    auroraMesh.position.set(width / 2, height / 2, 0);
    scene.add(auroraMesh);
    meshes.push(auroraMesh);
  }

  function resize(w, h, dpr) {
    camera.left = -w / 2;
    camera.right = w / 2;
    camera.top = h / 2;
    camera.bottom = -h / 2;
    camera.position.set(w / 2, h / 2, 10);
    camera.lookAt(w / 2, h / 2, 0);
    camera.updateProjectionMatrix();
    uniforms.uResolution.value.x = w;
    uniforms.uResolution.value.y = h;
    uniforms.uDpr.value = dpr;
    for (const mesh of [glow, auroraMesh]) {
      if (!mesh) continue;
      mesh.geometry.dispose();
      mesh.geometry = new PlaneGeometry(w, h);
      mesh.position.set(w / 2, h / 2, 0);
    }
    if (gradient) {
      const first = meshes[0];
      first.geometry.dispose();
      first.geometry = new PlaneGeometry(w, h);
      first.position.set(w / 2, h / 2, 0);
    }
  }

  function halve() {
    band.geometry.setDrawRange(0, Math.floor(band.count / 2));
    stars.geometry.setDrawRange(0, Math.floor(stars.count / 2));
  }

  function dispose() {
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  return { scene, camera, uniforms, resize, halve, dispose, setPointer, setShift };
}

export function renderHeroStill(canvas, width, height, options = {}) {
  const { renderer } = createRenderer(canvas, 1, { preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  const sky = buildSky(width, height, { gradient: true, aurora: options.aurora !== false, density: options.density || 1 });
  sky.uniforms.uDpr.value = 1;
  renderer.render(sky.scene, sky.camera);
  const calls = renderer.info.render.calls;
  sky.dispose();
  renderer.dispose();
  return calls;
}

export function mountHero(container) {
  const canvas = document.createElement("canvas");
  canvas.className = "fx-canvas";
  canvas.setAttribute("aria-hidden", "true");
  container.appendChild(canvas);
  const fx = createRenderer(canvas, 1.5);
  let sky = null;
  let frozen = false;
  let pointerX = 0;
  let pointerY = 0;
  let targetX = 0;
  let targetY = 0;
  let elapsed = 0;
  const fine = window.matchMedia("(pointer: fine)").matches;

  function layout() {
    const size = fx.resize();
    if (!sky) sky = buildSky(size.width, size.height, { gradient: false, aurora: true, density: 1 });
    sky.resize(size.width, size.height, size.dpr);
    return size;
  }
  layout();

  const quality = trackQuality(
    null,
    () => {
      sky.halve();
      fx.setDpr(1);
      layout();
    },
    () => {
      frozen = true;
    },
  );

  const onMove = (event) => {
    if (!fine || event.pointerType === "touch") return;
    const rect = container.getBoundingClientRect();
    targetX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    targetY = ((event.clientY - rect.top) / rect.height) * 2 - 1;
  };
  window.addEventListener("pointermove", onMove, { passive: true });

  const job = {
    visible: true,
    active: () => job.visible && !frozen,
    frame(_dt, _now, raw) {
      if (!sky) return;
      elapsed += Math.min(raw, 50);
      pointerX += (targetX - pointerX) * 0.04;
      pointerY += (targetY - pointerY) * 0.04;
      const rect = container.getBoundingClientRect();
      const progress = Math.min(1, Math.max(0, -rect.top / (rect.height || 1)));
      sky.setPointer(pointerX, pointerY);
      const height = sky.uniforms.uResolution.value.y || 1;
      sky.setShift((pointerX * 6) / (container.clientWidth || 1), (pointerY * 6) / height);
      sky.uniforms.uScroll.value = progress;
      sky.uniforms.uOpacity.value = 1 - 0.3 * progress;
      sky.uniforms.uIntensity.value = 1 - 0.4 * progress;
      sky.uniforms.uTime.value = elapsed;
      fx.renderer.render(sky.scene, sky.camera);
      noteCalls(fx.renderer);
      quality.sample(raw);
    },
  };
  const unwatch = watchBox(container, job);
  const unregister = registerJob(job);
  const unbind = bindContextLoss(canvas, () => fallback());
  const onHide = () => fallback();
  window.addEventListener("pagehide", onHide);
  const onResize = () => {
    layout();
    quality.reset();
    ensureLoop();
  };
  window.addEventListener("resize", onResize);
  requestAnimationFrame(() => canvas.classList.add("is-on"));

  function fallback() {
    frozen = true;
    container.setAttribute("data-fallback", "static");
    canvas.remove();
    dispose();
  }

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pagehide", onHide);
    window.removeEventListener("resize", onResize);
    unbind();
    unwatch();
    unregister();
    sky?.dispose();
    fx.renderer.dispose();
  }
  return dispose;
}
