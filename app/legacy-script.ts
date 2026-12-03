/**
 * Runs inline at the top of <head>, before any app code, so old browser engines can run the app.
 * Many smart TVs (e.g. Android 9 TVs) ship a WebView around Chrome 66 that can't be updated.
 * Written in ES5 on purpose: it must parse on engines that know nothing newer.
 */
export const LEGACY_SCRIPT = `(function () {
  var w = window, d = document, html = d.documentElement;
  function def(obj, name, fn) {
    if (obj && !(name in obj)) Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true });
  }

  if (typeof globalThis === "undefined") w.globalThis = w;
  def(w, "queueMicrotask", function (f) { Promise.resolve().then(f); });
  if (w.AbortSignal) def(AbortSignal, "timeout", function (ms) {
    var c = new AbortController();
    setTimeout(function () { c.abort(); }, ms);
    return c.signal;
  });
  def(Object, "fromEntries", function (it) {
    var o = {};
    Array.from(it).forEach(function (p) { o[p[0]] = p[1]; });
    return o;
  });
  def(Object, "hasOwn", function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); });
  def(Promise, "allSettled", function (ps) {
    return Promise.all(Array.from(ps).map(function (p) {
      return Promise.resolve(p).then(
        function (value) { return { status: "fulfilled", value: value }; },
        function (reason) { return { status: "rejected", reason: reason }; });
    }));
  });
  def(Array.prototype, "flat", function (depth) {
    depth = depth === undefined ? 1 : depth;
    return depth < 1 ? this.slice() : this.reduce(function (a, v) {
      return a.concat(Array.isArray(v) ? v.flat(depth - 1) : v);
    }, []);
  });
  def(Array.prototype, "flatMap", function (f, t) { return this.map(f, t).flat(); });
  def(Array.prototype, "at", function (n) {
    n = Math.trunc(n) || 0;
    if (n < 0) n += this.length;
    return this[n];
  });
  def(String.prototype, "at", Array.prototype.at);
  def(String.prototype, "matchAll", function (re) {
    var r = new RegExp(re.source, re.flags.indexOf("g") < 0 ? re.flags + "g" : re.flags), out = [], m;
    while ((m = r.exec(this))) { out.push(m); if (m[0] === "") r.lastIndex++; }
    return out[Symbol.iterator]();
  });
  def(String.prototype, "replaceAll", function (a, b) {
    return typeof a === "string" ? this.split(a).join(b) : this.replace(a, b);
  });

  // Fullscreen API: Chrome before 71 only has the webkit-prefixed version.
  var E = Element.prototype;
  if (!E.requestFullscreen && E.webkitRequestFullscreen) {
    def(E, "requestFullscreen", function () { this.webkitRequestFullscreen(); return Promise.resolve(); });
    def(d, "exitFullscreen", function () { d.webkitExitFullscreen(); return Promise.resolve(); });
    Object.defineProperty(Document.prototype, "fullscreenElement", {
      configurable: true,
      get: function () { return this.webkitFullscreenElement || null; }
    });
    d.addEventListener("webkitfullscreenchange", function () { d.dispatchEvent(new Event("fullscreenchange")); });
  }

  // Flags for app/legacy.css, which adds fallbacks for CSS this engine lacks.
  try {
    var t = d.createElement("div");
    t.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden";
    t.appendChild(d.createElement("div"));
    t.appendChild(d.createElement("div"));
    html.appendChild(t);
    var cls = [];
    if (t.scrollHeight !== 1) cls.push("no-flexgap");
    html.removeChild(t);
    try { d.querySelector(":focus-visible"); } catch (e) { cls.push("no-focus-visible"); }
    if (!(w.CSS && CSS.supports && CSS.supports("aspect-ratio", "1"))) cls.push("no-aspect");
    if (cls.length) html.className += " legacy " + cls.join(" ");
  } catch (e) {}
})();`;
