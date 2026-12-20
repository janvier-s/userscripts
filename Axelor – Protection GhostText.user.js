// ==UserScript==
// @name         Axelor – Protection GhostText
// @namespace    axelor-ghosttext-guard
// @version      1.0.3
// @description  Empêche GhostText d'effacer l'éditeur de code Axelor quand l'onglet VS Code est enregistré, fermé ou que VS Code se ferme.
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @match        *://*.aos.pok.biz/*
// @match        *://*.aos.pok.mobi/*
// @match        *://aos.pok.biz/*
// @match        *://aos.pok.mobi/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// Why: GhostText for VS Code sends an empty text right before it disconnects
// (VS Code empties the untitled tab on save/close). GhostText's page script then
// calls monaco model.setValue(''). It does so on a 'gt:transfer' event fired on
// the .monaco-editor element with the new text in its 'gt-value' attribute.
// A capture listener on window runs before that, so we can veto empty writes.

(function () {
  'use strict';

  function currentValue(el) {
    try {
      const model = window.monaco?.editor?.getModel(el.dataset.uri);
      return model ? model.getValue() : null;
    } catch {
      return null;
    }
  }

  window.addEventListener('gt:transfer', (event) => {
    const el = event.target;
    if (!(el instanceof Element) || el.getAttribute('gt-value') !== '') return;

    const before = currentValue(el);
    // Unknown current value: block anyway, losing code is worse than ignoring a clear.
    if (before === null || before.trim() !== '') {
      event.stopImmediatePropagation();
      console.warn('[Protection GhostText] Mise à jour vide de GhostText bloquée (onglet VS Code enregistré ou fermé ?). Contenu de l\'éditeur conservé.');
    }
  }, true);
})();
