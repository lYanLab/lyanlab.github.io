export function bindReveal() {
  const nodes = [...document.querySelectorAll(".reveal")];
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || !nodes.length || !("IntersectionObserver" in window)) {
    nodes.forEach((node) => node.classList.add("is-in"));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target;
        const delay = Number(el.getAttribute("data-delay") || 0);
        if (delay) el.style.transitionDelay = `${delay}ms`;
        el.classList.add("is-in");
        observer.unobserve(el);
      }
    },
    { threshold: 0.15 },
  );
  nodes.forEach((node) => observer.observe(node));
}
