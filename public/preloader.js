(() => {
  const root = document.documentElement;
  const previousBusy = root.getAttribute("aria-busy");
  const started = Date.now();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let finished = false;

  function finish() {
    if (finished) return;
    finished = true;
    window.clearTimeout(fallback);
    root.classList.add("qabila-loaded");
    window.setTimeout(() => {
      root.classList.remove("qabila-loading", "qabila-loaded");
      if (previousBusy === null) root.removeAttribute("aria-busy");
      else root.setAttribute("aria-busy", previousBusy);
    }, reducedMotion ? 0 : 300);
  }

  const fallback = window.setTimeout(finish, 2500);
  root.classList.add("qabila-loading");
  root.setAttribute("aria-busy", "true");
  window.addEventListener("load", () => {
    const remaining = reducedMotion ? 0 : Math.max(0, 400 - (Date.now() - started));
    window.setTimeout(finish, remaining);
  }, { once: true });
})();
