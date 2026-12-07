export function bindRealmToggle() {
  const group = document.querySelector("[data-bg-toggle]");
  if (!group) return;
  const buttons = [...group.querySelectorAll("[data-bg-option]")];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function apply(mode, persist) {
    const next = mode === "stars" ? "stars" : "cinematic";
    document.documentElement.dataset.bg = next;
    for (const button of buttons) {
      const on = button.dataset.bgOption === next;
      button.setAttribute("aria-checked", on ? "true" : "false");
      button.tabIndex = on ? 0 : -1;
    }
    if (persist) {
      try {
        localStorage.setItem("lyanlab.er.bg", next);
      } catch {
        /* storage can be blocked */
      }
    }
    document.dispatchEvent(new CustomEvent("er-bg", { detail: next }));
  }

  apply(document.documentElement.dataset.bg || "cinematic", false);

  for (const button of buttons) {
    button.addEventListener("click", () => apply(button.dataset.bgOption, true));
  }

  group.addEventListener("keydown", (event) => {
    const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
    const back = event.key === "ArrowLeft" || event.key === "ArrowUp";
    if (!forward && !back && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const index = Math.max(0, buttons.findIndex((button) => button.getAttribute("aria-checked") === "true"));
    let next = index;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttons.length - 1;
    else next = forward ? (index + 1) % buttons.length : (index - 1 + buttons.length) % buttons.length;
    buttons[next].focus();
    apply(buttons[next].dataset.bgOption, true);
  });

  if (reduced) document.documentElement.style.setProperty("--dur-5", "0ms");
}
