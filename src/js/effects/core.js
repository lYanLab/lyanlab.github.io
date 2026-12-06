import { WebGLRenderer } from "three";

const jobs = new Set();
let raf = 0;
let running = false;
let last = 0;
let rafCount = 0;

const debug = new URLSearchParams(location.search).has("fxdebug");
if (debug) {
  window.__lyanFx = { raf: 0, calls: 0 };
}

function anyActive() {
  for (const job of jobs) {
    if (job.active()) return true;
  }
  return false;
}

function stopLoop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  running = false;
}

function tick(now) {
  if (document.hidden || !anyActive()) {
    stopLoop();
    return;
  }
  raf = requestAnimationFrame(tick);
  rafCount += 1;
  if (debug) window.__lyanFx.raf = rafCount;
  const raw = now - last;
  last = now;
  const dt = Math.min(Math.max(raw, 0), 50);
  for (const job of jobs) {
    if (job.active()) job.frame(dt, now, raw);
  }
}

export function ensureLoop() {
  if (running || document.hidden || !anyActive()) return;
  running = true;
  last = performance.now();
  raf = requestAnimationFrame(tick);
}

export function registerJob(job) {
  jobs.add(job);
  const onVis = () => {
    if (document.hidden) stopLoop();
    else ensureLoop();
  };
  document.addEventListener("visibilitychange", onVis);
  ensureLoop();
  return () => {
    jobs.delete(job);
    document.removeEventListener("visibilitychange", onVis);
    job.dispose?.();
    if (!jobs.size) stopLoop();
  };
}

export function watchBox(el, job) {
  const observer = new IntersectionObserver(
    (entries) => {
      job.visible = entries.some((entry) => entry.isIntersecting);
      if (job.visible) ensureLoop();
    },
    { threshold: 0 },
  );
  observer.observe(el);
  return () => observer.disconnect();
}

export function createRenderer(canvas, dprCap, { preserveDrawingBuffer = false } = {}) {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    alpha: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.sortObjects = false;
  let dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  const resize = () => {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    return { width, height, dpr };
  };
  return {
    renderer,
    resize,
    setDpr(value) {
      dpr = value;
      return resize();
    },
    getDpr: () => dpr,
  };
}

export function bindContextLoss(canvas, onLost) {
  const onLoss = (event) => {
    event.preventDefault();
    onLost();
  };
  canvas.addEventListener("webglcontextlost", onLoss);
  return () => canvas.removeEventListener("webglcontextlost", onLoss);
}

export function trackQuality(sample, onHalf, onFreeze) {
  let frames = 0;
  let total = 0;
  let tier = 0;
  return {
    reset() {
      frames = 0;
      total = 0;
    },
    sample(rawDt) {
      if (tier >= 2 || rawDt > 50 || rawDt <= 0) return;
      total += rawDt;
      frames += 1;
      if (frames < 90) return;
      const average = total / frames;
      frames = 0;
      total = 0;
      if (average <= 20) return;
      if (tier === 0) {
        tier = 1;
        onHalf();
        return;
      }
      tier = 2;
      onFreeze();
    },
  };
}

export function noteCalls(renderer) {
  if (debug) window.__lyanFx.calls = renderer.info.render.calls;
}
