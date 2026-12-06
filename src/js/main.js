import { bindNav } from "./nav.js";
import { bindReveal } from "./reveal.js";

bindNav();
bindReveal();

const heroHost = document.querySelector("[data-effect='hero']");
if (heroHost && !staticReason()) {
  whenIdle(() => {
    import("./effects/hero-sky.js").then((mod) => mod.mountHero(heroHost));
  });
}

export function hasWebGL2() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2"));
  } catch {
    return false;
  }
}

/** Reason to keep the static plate, or null when an effect may start. */
export function staticReason() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return "reduced-motion";
  const connection = navigator.connection;
  if (connection && connection.saveData) return "save-data";
  const memory = navigator.deviceMemory;
  const cores = navigator.hardwareConcurrency;
  if (typeof memory === "number" && memory < 4 && typeof cores === "number" && cores < 4) return "low-power";
  if (window.innerWidth < 900) return "narrow";
  if (!hasWebGL2()) return "no-webgl2";
  return null;
}

export function whenIdle(fn) {
  const start = () => {
    if (window.requestIdleCallback) window.requestIdleCallback(() => fn(), { timeout: 1500 });
    else window.setTimeout(fn, 1);
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
