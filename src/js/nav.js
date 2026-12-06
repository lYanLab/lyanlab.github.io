export function bindNav() {
  const header = document.querySelector(".nav");
  if (header && !header.classList.contains("solid")) {
    const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  const button = document.querySelector(".menu-btn");
  const sheet = document.querySelector(".nav-sheet");
  if (!button || !sheet) return;

  const focusable = () => [...sheet.querySelectorAll("a, button")].filter((el) => !el.hasAttribute("disabled"));

  function close() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.focus();
  }

  function open() {
    sheet.hidden = false;
    button.setAttribute("aria-expanded", "true");
    focusable()[0]?.focus();
  }

  button.addEventListener("click", () => {
    if (sheet.hidden) open();
    else close();
  });
  sheet.querySelector(".sheet-close")?.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (sheet.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const items = focusable();
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
}
