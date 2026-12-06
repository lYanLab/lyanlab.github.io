import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
} from "three";
import { bindContextLoss, createRenderer, noteCalls, registerJob, trackQuality, watchBox } from "./core.js";

const VERT = `
attribute float aSeed;
attribute vec3 aColor;
uniform float uTime;
uniform float uDpr;
uniform vec2 uTilt;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float wob = 1.0 + 0.06 * sin(aSeed * 20.0 + uTime * 0.6);
  vec3 p = position * wob;
  float ay = uTime / 80.0 * 6.2831853;
  float cy = cos(ay);
  float sy = sin(ay);
  p = vec3(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy);
  float cx = cos(uTilt.x);
  float sx = sin(uTilt.x);
  p = vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
  float cty = cos(uTilt.y);
  float sty = sin(uTilt.y);
  p = vec3(p.x * cty + p.z * sty, p.y, -p.x * sty + p.z * cty);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float nearness = clamp((4.6 + mv.z) / 2.2, 0.0, 1.0);
  gl_PointSize = (0.6 + 1.3 * nearness) * uDpr;
  vColor = aColor;
  vAlpha = 0.22 + 0.78 * nearness;
}
`;

const FRAG = `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float disc = smoothstep(0.5, 0.1, d);
  if (disc < 0.02) discard;
  gl_FragColor = vec4(vColor, disc * vAlpha);
}
`;

function hex(value) {
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function fibonacci(count) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const ice = hex(0xdce3ff);
  const violet = hex(0xb58cff);
  const teal = hex(0x3df2b0);
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = i * Math.PI * (3 - Math.sqrt(5));
    positions[i * 3] = Math.cos(theta) * radius;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(theta) * radius;
    seeds[i] = (i % 97) / 97;
    const roll = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    const color = roll < 0.55 ? ice : roll < 0.9 ? violet : teal;
    colors[i * 3] = color[0];
    colors[i * 3 + 1] = color[1];
    colors[i * 3 + 2] = color[2];
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aSeed", new BufferAttribute(seeds, 1));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  return geometry;
}

function buildMind(count) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 1, 0.1, 20);
  camera.position.z = 3.4;
  const uniforms = {
    uTime: { value: 0 },
    uDpr: { value: 1 },
    uTilt: { value: { x: 0, y: 0 } },
  };
  const points = new Points(
    fibonacci(count),
    new ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  scene.add(points);
  return {
    scene,
    camera,
    uniforms,
    dispose() {
      points.geometry.dispose();
      points.material.dispose();
    },
  };
}

export function renderMindStill(canvas, width, height) {
  const { renderer } = createRenderer(canvas, 1, { preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  const mind = buildMind(900);
  mind.camera.aspect = width / height;
  mind.camera.updateProjectionMatrix();
  renderer.render(mind.scene, mind.camera);
  const calls = renderer.info.render.calls;
  mind.dispose();
  renderer.dispose();
  return calls;
}

export function mountMind(container) {
  const canvas = document.createElement("canvas");
  canvas.className = "fx-canvas";
  canvas.setAttribute("aria-hidden", "true");
  container.appendChild(canvas);
  const fx = createRenderer(canvas, 1.5);
  const mind = buildMind(900);
  let frozen = false;
  let elapsed = 0;
  let tiltX = 0;
  let tiltY = 0;
  let targetX = 0;
  let targetY = 0;

  function layout() {
    const size = fx.resize();
    mind.camera.aspect = size.width / Math.max(1, size.height);
    mind.camera.updateProjectionMatrix();
    mind.uniforms.uDpr.value = size.dpr;
  }
  layout();

  const quality = trackQuality(null, () => {
    mind.scene.children[0].geometry.setDrawRange(0, 450);
    fx.setDpr(1);
    layout();
  }, () => {
    frozen = true;
  });

  const onMove = (event) => {
    const rect = container.getBoundingClientRect();
    const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
    if (!inside || event.pointerType === "touch") {
      targetX = 0;
      targetY = 0;
      return;
    }
    targetY = ((event.clientX - rect.left) / rect.width * 2 - 1) * 0.1047;
    targetX = ((event.clientY - rect.top) / rect.height * 2 - 1) * -0.1047;
  };
  window.addEventListener("pointermove", onMove, { passive: true });

  const job = {
    visible: false,
    active: () => job.visible && !frozen,
    frame(_dt, _now, raw) {
      elapsed += Math.min(Math.max(raw, 0), 50) / 1000;
      tiltX += (targetX - tiltX) * 0.08;
      tiltY += (targetY - tiltY) * 0.08;
      mind.uniforms.uTime.value = elapsed;
      mind.uniforms.uTilt.value.x = tiltX;
      mind.uniforms.uTilt.value.y = tiltY;
      fx.renderer.render(mind.scene, mind.camera);
      noteCalls(fx.renderer);
      quality.sample(raw);
    },
  };
  const unwatch = watchBox(container, job);
  const unregister = registerJob(job);
  const unbind = bindContextLoss(canvas, () => fallback());
  const onResize = () => layout();
  window.addEventListener("resize", onResize);
  requestAnimationFrame(() => canvas.classList.add("is-on"));

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("resize", onResize);
    unbind();
    unwatch();
    unregister();
    mind.dispose();
    fx.renderer.dispose();
  }
  function fallback() {
    frozen = true;
    container.setAttribute("data-fallback", "static");
    canvas.remove();
    dispose();
  }
  return dispose;
}
