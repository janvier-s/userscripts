
// ==UserScript==
// @name         Théophile Catalogue
// @namespace    theophile.catalogue
// @version      2.0
// @match        https://boutiques-theophile.com/18-cartes-calendriers*
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  if (window.theophileCatalogue) return;
  window.theophileCatalogue = true;

  const btn = document.createElement('button');
  btn.textContent = 'Créer le catalogue visuel';
  btn.style.cssText = `
    position:fixed;bottom:20px;right:20px;z-index:999999;
    padding:14px 20px;background:#263b32;color:white;
    border:0;border-radius:8px;font-size:15px;cursor:pointer`;
  document.body.appendChild(btn);

  function extract(doc) {
    return [...doc.querySelectorAll(
      '.js-product-miniature, .product-miniature, article.product-miniature'
    )].map(card => {
      const a = card.querySelector(
        '.product-title a, h2 a, h3 a, a[href*=".html"]'
      );
      const img = card.querySelector('img');
      const title = card.querySelector(
        '.product-title, h2, h3, [itemprop="name"]'
      );

      return {
        name: title?.textContent.trim(),
        url: a?.href,
        image: img?.dataset.src ||
          img?.dataset.lazySrc ||
          img?.currentSrc ||
          img?.src,
        price: card.querySelector('.price')?.textContent.trim() || ''
      };
    }).filter(p => p.name && p.url);
  }

  function show(products) {
    const unique = [...new Map(
      products.map(p => [p.url, p])
    ).values()];

    const overlay = document.createElement('div');
    overlay.style.cssText = `
      position:fixed;inset:0;z-index:1000000;overflow:auto;
      background:#f5f4ef;padding:25px;font:14px system-ui;color:#222`;

    overlay.innerHTML = `
      <div style="max-width:1500px;margin:auto">
        <button id="close" style="float:right;padding:10px">Fermer ×</button>
        <h1>Catalogue Boutique de Théophile</h1>
        <p id="count">${unique.length} produits</p>
        <input id="search" placeholder="Rechercher..."
          style="padding:12px;width:100%;box-sizing:border-box;margin-bottom:20px">
        <div id="grid" style="
          display:grid;
          grid-template-columns:repeat(auto-fill,minmax(190px,1fr));
          gap:16px"></div>
      </div>`;

    document.body.appendChild(overlay);

    const grid = overlay.querySelector('#grid');
    const search = overlay.querySelector('#search');

    function render() {
      const q = search.value.toLowerCase();
      const filtered = unique.filter(p =>
        p.name.toLowerCase().includes(q)
      );

      grid.replaceChildren();

      filtered.forEach(p => {
        const card = document.createElement('a');
        card.href = p.url;
        card.target = '_blank';
        card.rel = 'noopener';
        card.style.cssText = `
          background:white;color:#222;text-decoration:none;
          border-radius:9px;overflow:hidden;padding-bottom:12px`;

        const img = document.createElement('img');
        img.src = p.image || '';
        img.alt = p.name;
        img.style.cssText =
          'width:100%;height:190px;object-fit:contain;background:white';

        const name = document.createElement('div');
        name.textContent = p.name;
        name.style.cssText = 'padding:10px;font-weight:600';

        const price = document.createElement('div');
        price.textContent = p.price;
        price.style.padding = '0 10px';

        card.append(img, name, price);
        grid.appendChild(card);
      });

      overlay.querySelector('#count').textContent =
        `${filtered.length} / ${unique.length} produits`;
    }

    search.addEventListener('input', render);
    overlay.querySelector('#close').onclick = () => overlay.remove();
    render();
  }

  btn.onclick = async () => {
    btn.disabled = true;
    const original = btn.textContent;

    try {
      const first = new DOMParser().parseFromString(
        document.documentElement.outerHTML, 'text/html'
      );

      let maxPage = 1;

      first.querySelectorAll('.pagination a, .page-list a')
        .forEach(a => {
          const n = Number(new URL(a.href).searchParams.get('page'));
          if (n > maxPage) maxPage = n;
        });

      let products = extract(first);

      for (let page = 2; page <= maxPage; page++) {
        btn.textContent = `Chargement ${page}/${maxPage}...`;

        const url = new URL(location.href);
        url.searchParams.set('page', page);

        const response = await fetch(url, {
          credentials: 'same-origin'
        });

        if (!response.ok) continue;

        const html = await response.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');

        products.push(...extract(doc));
      }

      show(products);
      btn.textContent = `Catalogue (${products.length})`;

    } catch (error) {
      console.error(error);
      alert('Erreur : ' + error.message);
      btn.textContent = original;
    } finally {
      btn.disabled = false;
    }
  };
})();
