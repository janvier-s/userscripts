// ==UserScript==
// @name         Axelor – Restaurer les onglets après actualisation
// @namespace    axelor-poc
// @version      0.12
// @description  Mémorise les onglets Axelor ouverts et les affiche de nouveau après une actualisation de la page ; chacun se charge au clic
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @match        https://*.aos.pok.biz/*
// @match        https://*.aos.pok.mobi/*
// @match        https://aos.pok.biz/*
// @match        https://aos.pok.mobi/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==
// Add an @match per Axelor host (e.g. https://erp.example.com/*); idle on non-Axelor pages.
//
// After a refresh only the current tab is loaded. The other saved tabs come back as
// placeholders at the end of the tab bar and open (load) when clicked.
(() => {
  'use strict';
  const NAV = '[data-testid="nav-tabs"]', TAB = '[role="tab"][data-tab-id]';
  const PREFIX = 'axTabs.v2:', LEGACY = 'axTabs.v1';
  const TTL = 14 * 864e5;            // forget saved state older than 14 days
  const OPEN_MS = 5000, RETRY_MS = 400;
  let key = null, timer = 0, last = '', meta = {};
  let ghosts = [];                   // placeholders: { id, el }, in tab-bar order

  const tabEls = () => [...document.querySelectorAll(`${NAV} ${TAB}`)];
  const ids = () => tabEls().map(e => e.dataset.tabId);
  const activeEl = () => tabEls().find(e => e.getAttribute('aria-selected') === 'true');
  const parse = v => { try { return JSON.parse(v) || null; } catch { return null; } };

  // Resolve with fn()'s first truthy value, re-checked on DOM changes; ms = 0: no timeout.
  const waitFor = (fn, ms) => new Promise(res => {
    let v = fn(), to = 0;
    if (v) return res(v);
    const done = x => { mo.disconnect(); clearTimeout(to); res(x); };
    const mo = new MutationObserver(() => { if ((v = fn())) done(v); });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected'] });
    if (ms) to = setTimeout(() => done(fn() || null), ms);
  });

  // sessionStorage = this window (survives refresh); localStorage = last window, for new windows.
  const load = () => {
    const s = parse(sessionStorage.getItem(key)) || parse(localStorage.getItem(key));
    return s && Array.isArray(s.order) && Date.now() - (s.ts || 0) < TTL ? s : null;
  };

  // Title and icon of each real tab, so placeholders look like the tab they stand for.
  const readMeta = () => {
    for (const el of tabEls()) {
      const t = el.querySelector('[data-testid="title"]')?.textContent, i = el.querySelector('[data-testid="icon"]')?.outerHTML;
      if (t) meta[el.dataset.tabId] = { t, i };
    }
  };

  function save() {
    if (!key) return;
    const real = ids(), order = [...real, ...ghosts.map(g => g.id).filter(id => !real.includes(id))];
    if (!real.length && !ghosts.length && location.hash.length > 2) return;  // transient empty tab bar
    readMeta();
    const prev = load() || {}, a = activeEl(), hashes = {}, m = {};
    for (const id of order) {
      if (prev.hashes?.[id]) hashes[id] = prev.hashes[id];
      if (meta[id]) m[id] = meta[id];
    }
    if (a && location.hash.includes(a.dataset.tabId)) hashes[a.dataset.tabId] = location.hash;
    const json = JSON.stringify({ order, hashes, meta: m, active: a?.dataset.tabId ?? null });
    if (json === last) return;                       // unchanged: skip storage writes
    last = json;
    const v = `{"ts":${Date.now()},${json.slice(1)}`;
    try { sessionStorage.setItem(key, v); localStorage.setItem(key, v); } catch { /* quota */ }
  }
  const saveSoon = () => { timer ||= setTimeout(() => { timer = 0; save(); }, 150); };

  // Drop the v1 key and expired states of any host/user.
  const cleanup = () => Object.keys(localStorage).forEach(k => {
    if (k === LEGACY || (k.startsWith(PREFIX) && !(Date.now() - (parse(localStorage.getItem(k))?.ts || 0) < TTL))) localStorage.removeItem(k);
  });

  // Tab ids are action names, so a tab with no recorded hash reopens at its default view.
  let hashes = {};
  const hashOf = id => hashes[id] || `#/ds/${id}`;

  // Open a tab by route. If Axelor drops the request (another view grabbing focus at the
  // same moment), re-send the route (popstate) until the tab appears.
  const go = async (h, id = h.split('/')[2]) => {
    location.hash = h;
    for (let end = Date.now() + OPEN_MS; Date.now() < end;) {
      if (await waitFor(() => ids().includes(id), RETRY_MS)) return true;
      if (location.hash !== h) location.hash = h;
      else dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    }
    return false;
  };

  // ---- Placeholders ------------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = `.axr-ghost{opacity:.5;cursor:pointer}.axr-ghost:hover{opacity:.85}
    .axr-ghost.axr-opening{opacity:.85;cursor:progress}`;

  // Build a placeholder from a real tab: same classes and layout, none of React's wiring
  // (cloneNode copies no event handlers), and no ids or roles the app or this script use.
  const makeGhost = (id, tpl) => {
    const el = tpl.cloneNode(true);
    for (const n of [el, ...el.querySelectorAll('*')]) {
      for (const a of ['id', 'role', 'tabindex', 'aria-selected', 'aria-controls', 'aria-labelledby', 'data-tab-id', 'data-tab']) n.removeAttribute(a);
      if (n.className && typeof n.className === 'string') n.className = n.className.replace(/\S*_active_\S*/g, '').trim();
    }
    el.removeAttribute('data-testid');
    el.classList.add('axr-ghost');
    el.dataset.axrGhost = id;
    const m = meta[id], title = m?.t || id;
    el.title = `${title} (cliquer pour charger)`;
    const t = el.querySelector('[data-testid="title"]');
    if (t) t.textContent = title;
    const icon = el.querySelector('[data-testid="icon"]');
    if (icon) {
      if (m?.i) { const tmp = document.createElement('div'); tmp.innerHTML = m.i; icon.replaceWith(tmp.firstElementChild || icon); }
      else icon.style.visibility = 'hidden';
    }
    el.querySelector('[data-testid="btn-close"]')?.setAttribute('aria-label', `Fermer ${title}`);
    // Keep clicks away from Axelor's own (delegated) handlers.
    for (const ev of ['pointerdown', 'mousedown', 'mouseup', 'pointerup']) el.addEventListener(ev, e => e.stopPropagation());
    el.addEventListener('click', e => {
      e.stopPropagation();
      const g = ghosts.find(x => x.el === el);
      if (!g) return;
      if (e.target.closest('[data-testid="btn-close"]')) { drop(g); saveSoon(); return; }
      if (el.classList.contains('axr-opening')) return;
      el.classList.add('axr-opening');
      go(hashOf(id), id).then(ok => { if (ok) drop(g); else el.classList.remove('axr-opening'); saveSoon(); });
    });
    return el;
  };
  const drop = g => { ghosts = ghosts.filter(x => x !== g); g.el?.remove(); };

  // Keep placeholders as the last children of the tab container, in order. React only
  // moves its own nodes, so a newly opened tab may land after them: move them back.
  let placing = false;
  const place = () => {
    if (placing || !ghosts.length) return;
    for (const g of ghosts) if (ids().includes(g.id)) drop(g);   // opened some other way
    const tpl = tabEls()[0], box = tpl?.parentElement;
    if (!box || !ghosts.length) return;
    for (const g of ghosts) g.el ||= makeGhost(g.id, tpl);
    const kids = box.children, n = kids.length, k = ghosts.length;
    if (n >= k && ghosts.every((g, i) => kids[n - k + i] === g.el)) return;
    placing = true;
    try { box.append(...ghosts.map(g => g.el)); } finally { placing = false; }
    scrollable(box.parentElement);
    box.parentElement?.dispatchEvent(new Event('scroll'));  // makes Axelor re-check for its arrows
  };

  // Axelor shows its scroll arrows only when its own tabs overflow, so placeholders can
  // be pushed out of sight: let the strip scroll with the wheel or trackpad instead.
  const scrollable = strip => {
    if (!strip || strip.dataset.axrScroll) return;
    strip.dataset.axrScroll = '1';
    Object.assign(strip.style, { overflowX: 'auto', scrollbarWidth: 'none' });
    strip.addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || strip.scrollWidth <= strip.clientWidth) return;
      strip.scrollLeft += e.deltaY;
      e.preventDefault();
    }, { passive: false });
  };

  (async () => {
    const user = () => fetch('ws/public/app/info', { headers: { Accept: 'application/json' } })
      .then(r => r.json()).then(j => j.user?.login).catch(() => null);
    let login = await user();
    if (!login) {                                    // login page or not Axelor: wait for the app
      await waitFor(() => document.querySelector(NAV), 0);
      login = await user();
    }
    if (location.hash.length > 2) await waitFor(() => tabEls().length, 4000);  // tab of the landing URL
    key = `${PREFIX}${location.host}${location.pathname}:${login || '-'}`;
    const s = load() || parse(localStorage.getItem(LEGACY));  // one-time v1 migration
    cleanup();
    document.head.append(style);
    if (s?.order?.length) {
      hashes = s.hashes || {};
      meta = s.meta || {};
      // No deep link (plain home page): load the tab that was active, like Axelor would.
      if (!ids().length && s.active && location.hash.length <= 2) await go(hashOf(s.active), s.active);
      ghosts = s.order.filter(id => !ids().includes(id)).map(id => ({ id, el: null }));
      place();
    }
    new MutationObserver(() => { place(); saveSoon(); })
      .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected'] });
    addEventListener('hashchange', () => {
      const a = activeEl();
      if (a && location.hash.includes(a.dataset.tabId)) hashes[a.dataset.tabId] = location.hash;
      saveSoon();
    });
    addEventListener('pagehide', save);              // flush changes made <150 ms before refresh
  })();
})();
