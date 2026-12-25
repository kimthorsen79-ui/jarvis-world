// Returknap til THOR COMMAND CENTER. Vises kun, naar JARVIS er aaben inde i Home Assistant.
(() => {
  const TARGET = '/thor-command-center/center', NAME = '/845f8603_jarvis_world';
  let ha;
  try { ha = window.parent; if (ha === window || !ha.location.pathname.startsWith(NAME)) return; } catch { return; }
  if (new URLSearchParams(location.search).get('skaerm') === 'tv') return;

  const css = document.createElement('style');
  css.textContent = `.retur{position:fixed;z-index:3;left:0;top:0;padding:9px 13px;border-radius:12px;border:1px solid #00e5ff47;background:#080f1f99;color:#bfeeff;font:500 11px Inter,-apple-system,'Segoe UI',sans-serif;letter-spacing:.1em;white-space:nowrap;cursor:pointer;opacity:.75;transition:opacity .2s,border-color .2s}
.retur:hover,.retur:focus-visible{opacity:1;border-color:#00e5ff99}.retur.skjul{visibility:hidden;opacity:0}`;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'retur skjul'; b.textContent = '\u2190 THOR COMMAND CENTER';
  b.onclick = () => {
    ha.history.pushState(null, '', TARGET);
    ha.dispatchEvent(new ha.CustomEvent('location-changed', { detail: { replace: false } }));
  };
  document.head.append(css); document.body.append(b);

  const rect = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && r.width ? r : null; };
  // Foerste ledige plads: til hoejre for uret, under uret eller ved siden af "Tilbage til JARVIS". Ellers skjules knappen.
  const place = () => {
    const c = rect('.clock'), back = rect('.back');
    let spot;
    if (c && !document.querySelector('.saver, iframe.on')) {
      const w = b.offsetWidth, h = b.offsetHeight, busy = ['aside', '.back', '.panel', '.fund-nyt'].map(rect).filter(Boolean);
      const tries = [[c.right + 22, c.top + 6], [c.left - 2, c.bottom + 10]];
      if (innerWidth < 700) tries.reverse();
      if (back) tries.push([back.right + 22, back.top + 4]);
      spot = tries.find(([x, y]) => x + w <= innerWidth - 8 && !busy.some((r) => x < r.right + 6 && x + w + 6 > r.left && y < r.bottom && y + h > r.top));
    }
    b.classList.toggle('skjul', !spot);
    if (spot) b.style.transform = `translate(${Math.round(spot[0])}px,${Math.round(spot[1])}px)`;
  };
  setInterval(place, 400); addEventListener('resize', place); place();
})();
