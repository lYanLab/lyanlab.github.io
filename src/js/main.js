import { bindNav } from "./nav.js";
import { bindRealmToggle } from "./realm-toggle.js";
import { bindReveal } from "./reveal.js";

bindNav();
bindReveal();
bindRealmToggle();

function mountWhenVisible(host, load) {
  if (!host || staticReason()) return;
  const start = () => {
    whenIdle(() => {
      load().then((mod) => mod.mount(host));
    });
  };
  if (!("IntersectionObserver" in window)) {
    start();
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    start();
  }, { threshold: 0 });
  observer.observe(host);
}

mountWhenVisible(document.querySelector("[data-effect='hero']"), () =>
  import("./effects/hero-sky.js").then((mod) => ({ mount: mod.mountHero })),
);
mountWhenVisible(document.querySelector("[data-effect='mind']"), () =>
  import("./effects/mind-sphere.js").then((mod) => ({ mount: mod.mountMind })),
);

const realmHost = document.querySelector("[data-effect='realm']");
if (realmHost) {
  let started = false;
  const startRealm = () => {
    if (started || document.documentElement.dataset.bg !== "stars") return;
    const reason = staticReason();
    const reducedOnly = reason === "reduced-motion" && hasWebGL2() && window.innerWidth >= 900;
    if (reason && !reducedOnly) return;
    const memory = navigator.deviceMemory;
    const cores = navigator.hardwareConcurrency;
    if (typeof memory === "number" && memory < 4 && typeof cores === "number" && cores < 4) return;
    if (navigator.connection?.saveData) return;
    if (window.innerWidth < 900) return;
    if (!hasWebGL2()) return;
    started = true;
    whenIdle(() => {
      import("./effects/realm-stars.js").then((mod) => mod.mountRealm(realmHost, { still: Boolean(reason) }));
    });
  };
  document.addEventListener("er-bg", startRealm);
  startRealm();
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
