// Light / dark theme. Loaded as a classic script in <head> so the page never flashes the wrong theme.
// No choice saved = follow the system setting. The toggle saves "light" or "dark" in this browser only.
(function () {
  var KEY = "quietproof.theme";
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* storage blocked: follow the system */ }
  if (saved === "light" || saved === "dark") root.dataset.theme = saved;
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function effective() { return root.dataset.theme || (mq && mq.matches ? "dark" : "light"); }
  function set(theme) {
    root.dataset.theme = theme;
    try { localStorage.setItem(KEY, theme); } catch (e) { /* not saved; still applied */ }
    document.dispatchEvent(new CustomEvent("themechange", { detail: theme }));
  }
  if (mq && mq.addEventListener) mq.addEventListener("change", function () {
    if (!root.dataset.theme) document.dispatchEvent(new CustomEvent("themechange", { detail: effective() }));
  });
  window.qpTheme = { effective: effective, set: set, toggle: function () { set(effective() === "dark" ? "light" : "dark"); } };
})();
