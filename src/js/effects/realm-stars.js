import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
} from "three";
import { bindContextLoss, createRenderer, noteCalls, registerJob, trackQuality } from "./core.js";

const STAR_VERT = `
attribute float aSize;
attribute float aPhase;
attribute float aShell;
uniform float uTime;
uniform float uDpr;
uniform vec2 uPointer;
uniform vec2 uResolution;
varying float vAlpha;
void main() {
  float span = 20.0;
  float z = mod(position.z - uTime * 0.02, span);
  float depth = z / span;
  vec3 moved = vec3(position.xy, -1.0 - z);
  moved.xy += uPointer * (0.08 + depth * 0.12);
  vec4 mv = modelViewMatrix * vec4(moved, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uDpr * (0.45 + depth * 1.4) / aShell;
  float tw = 0.75 + 0.25 * sin(uTime * 1.2 + aPhase);
  vAlpha = tw * (0.35 + depth * 0.65);
}
`;

const STAR_FRAG = `
precision highp float;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float disc = smoothstep(0.5, 0.12, d);
  if (disc < 0.03) discard;
  gl_FragColor = vec4(vec3(0.93, 0.95, 1.0), disc * vAlpha);
}
`;

const AURORA_FRAG = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  float a = hash(i); float b = hash(i+vec2(1.0,0.0)); float c = hash(i+vec2(0.0,1.0)); float d = hash(i+vec2(1.0,1.0));
  vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
void main(){
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float t = uTime;
  float y = 0.34 + 0.05 * sin(uv.x * 4.2 + t * 0.08);
  float dist = y - uv.y;
  float curtain = dist > -0.02 ? smoothstep(0.0, 0.02, dist) * exp(-dist / 0.28) : 0.0;
  float env = pow(max(sin(3.14159 * clamp(uv.x, 0.0, 1.0)), 0.0), 1.2);
  float a = min(0.16 * curtain * env * (0.55 + 0.45 * noise(vec2(uv.x * 30.0, t * 0.05))), 0.35);
  vec3 col = mix(vec3(0.239, 0.949, 0.690), vec3(0.616, 0.482, 1.0), clamp(dist / 0.28, 0.0, 1.0));
  gl_FragColor = vec4(col * uIntensity, a * uIntensity);
}
`;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeField(count) {
  const rng = mulberry32(19);
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const shells = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const shell = 1 + (i % 3);
    positions[i * 3] = (rng() * 2 - 1) * 18;
    positions[i * 3 + 1] = (rng() * 2 - 1) * 10;
    positions[i * 3 + 2] = rng() * 20;
    sizes[i] = rng() < 0.08 ? 1.4 + rng() : 0.7 + rng() * 0.5;
    phases[i] = rng() * Math.PI * 2;
    shells[i] = shell;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new BufferAttribute(phases, 1));
  geometry.setAttribute("aShell", new BufferAttribute(shells, 1));
  return geometry;
}

function build() {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 0.1, 40);
  const uniforms = {
    uTime: { value: 0 },
    uDpr: { value: 1 },
    uPointer: { value: { x: 0, y: 0 } },
    uResolution: { value: { x: 1, y: 1 } },
    uIntensity: { value: 0.5 },
  };
  const points = new Points(
    makeField(9000),
    new ShaderMaterial({
      uniforms,
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  scene.add(points);
  const aurora = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: AURORA_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  scene.add(aurora);
  return {
    scene,
    camera,
    uniforms,
    halve() {
      points.geometry.setDrawRange(0, 4500);
    },
    dispose() {
      points.geometry.dispose();
      points.material.dispose();
      aurora.geometry.dispose();
      aurora.material.dispose();
    },
  };
}

export function mountRealm(container, { still = false } = {}) {
  const canvas = document.createElement("canvas");
  canvas.className = "fx-canvas";
  canvas.setAttribute("aria-hidden", "true");
  container.appendChild(canvas);
  const fx = createRenderer(canvas, 1.25);
  const field = build();
  let frozen = false;
  let elapsed = 0;
  let px = 0;
  let py = 0;
  let tx = 0;
  let ty = 0;
  const fine = window.matchMedia("(pointer: fine)").matches;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function layout() {
    const size = fx.resize();
    field.camera.aspect = size.width / Math.max(1, size.height);
    field.camera.updateProjectionMatrix();
    field.uniforms.uDpr.value = size.dpr;
    field.uniforms.uResolution.value.x = size.width;
    field.uniforms.uResolution.value.y = size.height;
  }
  layout();

  const quality = trackQuality(null, () => {
    field.halve();
    fx.setDpr(1);
    layout();
  }, () => {
    frozen = true;
  });

  const onMove = (event) => {
    if (!fine || event.pointerType === "touch") return;
    tx = (event.clientX / window.innerWidth) * 2 - 1;
    ty = (event.clientY / window.innerHeight) * 2 - 1;
  };
  window.addEventListener("pointermove", onMove, { passive: true });

  let leaving = 0;
  const job = {
    active() {
      if (frozen) return false;
      const stars = document.documentElement.dataset.bg === "stars";
      if (stars) {
        leaving = 0;
        return true;
      }
      return leaving > 0;
    },
    frame(_dt, _now, raw) {
      const step = Math.min(Math.max(raw, 0), 50) / 1000;
      if (!still) elapsed += step;
      if (leaving > 0) leaving = Math.max(0, leaving - raw);
      px += (tx - px) * 0.04;
      py += (ty - py) * 0.04;
      field.uniforms.uPointer.value.x = px;
      field.uniforms.uPointer.value.y = py;
      field.uniforms.uTime.value = elapsed;
      fx.renderer.render(field.scene, field.camera);
      noteCalls(fx.renderer);
      if (!still) quality.sample(raw);
      if (still) frozen = true;
    },
  };
  const unregister = registerJob(job);
  const onMode = () => {
    if (document.documentElement.dataset.bg !== "stars") leaving = reduced ? 0 : 1400;
  };
  document.addEventListener("er-bg", onMode);
  const unbind = bindContextLoss(canvas, () => {
    frozen = true;
    container.setAttribute("data-fallback", "static");
    canvas.remove();
    dispose();
  });
  window.addEventListener("resize", layout);
  requestAnimationFrame(() => canvas.classList.add("is-on"));

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("resize", layout);
    document.removeEventListener("er-bg", onMode);
    unbind();
    unregister();
    field.dispose();
    fx.renderer.dispose();
  }
  return dispose;
}
