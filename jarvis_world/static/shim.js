/* Originalen bruger adresser fra webstedets rod. Under Home Assistants ingress skal de have appens sti foran. */
(() => {
  const base = document.currentScript.dataset.base || '';
  window.__JWC_BASE = base;
  // Inde i JARVIS-kernen er det kernen, der lytter. Ellers ville to mikrofoner svare på samme ord.
  try {
    if (window.parent !== window && window.parent.__JARVIS_CORE) {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k) { return k === 'jwc.wake' ? 'false' : get.call(this, k); };
    }
  } catch { /* fremmed ramme */ }
  try {
    const k = 'gev:library:v1', id = 'nasa-black-marble', s = JSON.parse(localStorage.getItem(k) || '{}');
    const added = Array.isArray(s.added) ? s.added : [], on = Array.isArray(s.on) ? s.on.filter((x) => x !== id) : [];
    localStorage.setItem(k, JSON.stringify({ added: added.includes(id) ? added : [...added, id], on }));
  } catch { /* privat vindue: natkortet kan så ikke vises */ }
  if (!base) return;
  const fix = (u) => {
    if (typeof u !== 'string' && !(u instanceof URL)) return u;
    const s = String(u);
    if (s.startsWith('/') && !s.startsWith('//')) return s === base || s.startsWith(base + '/') ? s : base + s;
    if (s.startsWith(location.origin + '/')) { const p = s.slice(location.origin.length); return p.startsWith(base + '/') ? s : location.origin + base + p; }
    return u;
  };
  const f = window.fetch;
  window.fetch = function (i, o) { return f.call(this, i instanceof Request ? (fix(i.url) === i.url ? i : new Request(fix(i.url), i)) : fix(i), o); };
  const beacon = navigator.sendBeacon?.bind(navigator);
  if (beacon) navigator.sendBeacon = (u, d) => beacon(fix(u), d);
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u, ...r) { return open.call(this, m, fix(u), ...r); };
  for (const n of ['EventSource', 'Worker', 'SharedWorker']) {
    const C = window[n]; if (!C) continue;
    window[n] = new Proxy(C, { construct: (T, [u, ...r]) => new T(fix(u), ...r) });
  }
  const WS = window.WebSocket;
  window.WebSocket = new Proxy(WS, { construct: (T, [u, ...r]) => { let s = String(u); try { const x = new URL(s, location.href); if (x.host === location.host && !x.pathname.startsWith(base + '/')) { x.pathname = base + x.pathname; s = x.href.replace(/^http/, 'ws'); } } catch { /* uændret */ } return new T(s, ...r); } });
  const prop = (C, k) => { const d = C && Object.getOwnPropertyDescriptor(C.prototype, k); if (d?.set) Object.defineProperty(C.prototype, k, { ...d, set(v) { d.set.call(this, fix(v)); } }); };
  prop(window.HTMLImageElement, 'src'); prop(window.HTMLMediaElement, 'src'); prop(window.HTMLSourceElement, 'src'); prop(window.HTMLScriptElement, 'src'); prop(window.HTMLLinkElement, 'href'); prop(window.HTMLIFrameElement, 'src');
  const set = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (k, v) { return set.call(this, k, /^(src|href|poster|xlink:href)$/i.test(k) && this.localName !== 'a' ? fix(v) : v); };
  new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) for (const e of [n, ...n.querySelectorAll('img[src^="/"],source[src^="/"],video[src^="/"]')]) { const s = e.getAttribute?.('src'); if (s && fix(s) !== s && e.localName !== 'a') e.setAttribute('src', s); } }).observe(document, { childList: true, subtree: true });
})();
