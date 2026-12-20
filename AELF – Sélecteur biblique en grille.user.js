// ==UserScript==
// @name         AELF – Sélecteur biblique en grille
// @namespace    https://greasyfork.org/users/
// @version      1.11
// @description  Transforme les menus de sélection des livres et chapitres de la Traduction Officielle Liturgique de la Bible sur AELF.org en une interface plus lisible.
// @author       Un laïc
// @match        https://www.aelf.org/*
// @grant        GM_addStyle
// @run-at       document-idle
// @license      MIT
// @downloadURL https://update.greasyfork.org/scripts/589479/AELF%20%E2%80%93%20S%C3%A9lecteur%20biblique%20en%20grille.user.js
// @updateURL https://update.greasyfork.org/scripts/589479/AELF%20%E2%80%93%20S%C3%A9lecteur%20biblique%20en%20grille.meta.js
// ==/UserScript==

(function () {
    'use strict';

    const bookNames = {
        // Old Testament
        'Gn': 'Genèse', 'Ex': 'Exode', 'Lv': 'Lévitique', 'Nb': 'Nombres',
        'Dt': 'Deutéronome', 'Jos': 'Josué', 'Jg': 'Juges', 'Rt': 'Ruth',
        '1S': '1 Samuel', '2S': '2 Samuel', '1R': '1 Rois', '2R': '2 Rois',
        '1Ch': '1 Chroniques', '2Ch': '2 Chroniques', 'Esd': 'Esdras', 'Ne': 'Néhémie',
        'Tb': 'Tobie', 'Jdt': 'Judith', 'Est': 'Esther',
        '1M': '1 Maccabées', '2M': '2 Maccabées',
        'Jb': 'Job', 'Pr': 'Proverbes', 'Qo': 'Ecclésiaste',
        'Ct': 'Cantique des cantiques', 'Sg': 'Sagesse', 'Si': 'Ben Sira le Sage',
        'Is': 'Isaïe', 'Jr': 'Jérémie', 'Lm': 'Lamentations de Jérémie',
        'Ba': 'Baruch', 'XXX': 'Lettre de Jérémie',
        'Ez': 'Ézékiel', 'Dn': 'Daniel',
        'Os': 'Osée', 'Jl': 'Joël', 'Am': 'Amos', 'Ab': 'Abdias',
        'Jon': 'Jonas', 'Mi': 'Michée', 'Na': 'Nahum', 'Ha': 'Habaquq',
        'So': 'Sophonie', 'Ag': 'Aggée', 'Za': 'Zacharie', 'Ml': 'Malachie',

        // New Testament
        'Mt': 'Matthieu', 'Mc': 'Marc', 'Lc': 'Luc', 'Jn': 'Jean',
        'Ac': 'Actes', 'Rm': 'Romains',
        '1Co': '1 Corinthiens', '2Co': '2 Corinthiens',
        'Ga': 'Galates', 'Ep': 'Éphésiens', 'Ph': 'Philippiens',
        'Col': 'Colossiens',
        '1Th': '1 Thessaloniciens', '2Th': '2 Thessaloniciens',
        '1Tm': '1 Timothée', '2Tm': '2 Timothée',
        'Tt': 'Tite', 'Phm': 'Philémon',
        'He': 'Hébreux', 'Jc': 'Jacques',
        '1P': '1 Pierre', '2P': '2 Pierre',
        '1Jn': '1 Jean', '2Jn': '2 Jean', '3Jn': '3 Jean',
        'Jude': 'Jude', 'Ap': 'Apocalypse'
    };


    // Divisions of the canon, in AELF's own running order. These are not
    // decoration: the lists are already in canonical sequence, so the labels
    // simply name the sections the reader is scrolling through.
    const canonSections = [
        { label: 'Pentateuque', books: ['Gn', 'Ex', 'Lv', 'Nb', 'Dt'] },
        { label: 'Livres historiques', books: ['Jos', 'Jg', 'Rt', '1S', '2S', '1R', '2R', '1Ch', '2Ch', 'Esd', 'Ne', 'Tb', 'Jdt', 'Est', '1M', '2M'] },
        { label: 'Livres sapientiaux', books: ['Jb', 'Pr', 'Qo', 'Ct', 'Sg', 'Si'] },
        { label: 'Prophètes', books: ['Is', 'Jr', 'Lm', 'Ba', 'XXX', 'Ez', 'Dn', 'Os', 'Jl', 'Am', 'Ab', 'Jon', 'Mi', 'Na', 'Ha', 'So', 'Ag', 'Za', 'Ml'] },

        { label: 'Évangiles', books: ['Mt', 'Mc', 'Lc', 'Jn'] },
        { label: 'Actes des Apôtres', books: ['Ac'] },
        { label: 'Lettres de saint Paul', books: ['Rm', '1Co', '2Co', 'Ga', 'Ep', 'Ph', 'Col', '1Th', '2Th', '1Tm', '2Tm', 'Tt', 'Phm', 'He'] },
        { label: 'Lettres catholiques', books: ['Jc', '1P', '2P', '1Jn', '2Jn', '3Jn', 'Jude'] },
        { label: 'Apocalypse', books: ['Ap'] }
    ];

    const sectionOf = {};
    canonSections.forEach(section => {
        section.books.forEach(code => {
            sectionOf[code] = section.label;
        });
    });


    function bookCode(link) {
        return link.getAttribute('href')?.match(/\/bible\/([^/]+)\//)?.[1] || null;
    }


    // Writing textContent always destroys and recreates the text node, which the
    // MutationObserver sees as a childList change — that is what made the script
    // re-trigger itself endlessly. Only write on a real change.
    function setText(el, value) {
        if (el.textContent !== value) {
            el.textContent = value;
        }
    }


    // Sticky headings need an opaque backdrop, and the dropdown's colour is set
    // several levels up. Walk the ancestors for the first non-transparent one.
    function resolvedBackground(el) {
        let node = el;

        while (node && node !== document.documentElement) {
            const bg = getComputedStyle(node).backgroundColor;

            if (bg && bg !== 'transparent' && !/rgba\(0,\s*0,\s*0,\s*0\)/.test(bg)) {
                return bg;
            }

            node = node.parentElement;
        }

        return 'rgb(255, 255, 255)';
    }


    function isLight(color) {
        const [r, g, b] = (color.match(/[\d.]+/g) || [255, 255, 255]).map(Number);

        // Rec. 601 luma is accurate enough to pick a palette.
        return (0.299 * r + 0.587 * g + 0.114 * b) > 140;
    }


    // The toolbar dropdown can be light or dark depending on the site's theme
    // (and on any custom CSS), so the accents are derived from whatever the list
    // actually sits on rather than assumed.
    function applyPalette(list) {
        const backdrop = resolvedBackground(list);
        const light = isLight(backdrop);
        const s = list.style;

        s.setProperty('--sel-backdrop', backdrop);

        if (light) {
            s.setProperty('--sel-accent', '#b22222');
            s.setProperty('--sel-heading', '#b22222');
            s.setProperty('--sel-rule', 'rgba(178,34,34,.18)');
            s.setProperty('--sel-hover', 'rgba(178,34,34,.07)');
            s.setProperty('--sel-current', 'rgba(178,34,34,.12)');
        } else {
            s.setProperty('--sel-accent', '#f3d9d9');
            s.setProperty('--sel-heading', '#f3d9d9');
            s.setProperty('--sel-rule', 'rgba(255,255,255,.25)');
            s.setProperty('--sel-hover', 'rgba(255,255,255,.12)');
            s.setProperty('--sel-current', 'rgba(255,255,255,.16)');
        }

        return backdrop;
    }


    // Width actually available to the list. The psalms index lives in a narrow
    // col-md-3 sidebar, so the viewport is the wrong thing to measure against.
    // Hidden ancestors report 0, so the walk continues past them.
    function availableWidth(list) {
        let node = list.parentElement;

        while (node && node !== document.body) {
            if (node.clientWidth > 0) return node.clientWidth;
            node = node.parentElement;
        }

        return document.documentElement.clientWidth;
    }


    // Columns that fit the container, capped by maxCols and never below 4.
    function fittingColumns(list, cell, gap, maxCols) {
        const usable = availableWidth(list) - 12 - 4; // grid padding, plus slack
        const fits = Math.floor((usable + gap) / (cell + gap));

        return Math.max(4, Math.min(maxCols, fits));
    }


    // Fallback for the dropdowns, which may be measured while still hidden.
    function viewportColumns(max) {
        const w = document.documentElement.clientWidth;

        if (w < 350) return 4;
        if (w < 500) return 5;
        if (w < 700) return 7;

        return max;
    }


    // Layout is written inline with !important. Inline !important outranks every
    // stylesheet rule, so AELF's own id-based list styling cannot override it.
    function applyGrid(list, cell, row, maxCols, fitToContainer) {
        const gap = 5;
        const cols = fitToContainer
            ? fittingColumns(list, cell, gap, maxCols)
            : viewportColumns(maxCols);

        const s = list.style;

        s.setProperty('display', 'grid', 'important');
        s.setProperty('grid-template-columns', `repeat(${cols}, ${cell}px)`, 'important');
        s.setProperty('grid-auto-rows', `${row}px`, 'important');
        s.setProperty('gap', `${gap}px`, 'important');
        s.setProperty('width', 'max-content', 'important');
        s.setProperty('min-width', '0', 'important');
        s.setProperty('max-width', '100%', 'important');
        s.setProperty('padding', '6px', 'important');
        s.setProperty('margin', 'auto', 'important');
        s.setProperty('list-style', 'none', 'important');
        s.setProperty('float', 'none', 'important');
        s.setProperty('column-count', 'auto', 'important');
        s.setProperty('columns', 'auto', 'important');

        list.querySelectorAll(':scope > li').forEach(li => {
            const ls = li.style;

            ls.setProperty('display', 'block', 'important');
            ls.setProperty('width', `${cell}px`, 'important');
            ls.setProperty('height', `${row}px`, 'important');
            ls.setProperty('float', 'none', 'important');
            ls.setProperty('margin', '0', 'important');
            ls.setProperty('padding', '0', 'important');
            ls.setProperty('list-style', 'none', 'important');
        });
    }


    // The scrolling book list must be a single column: the sticky headings and
    // the "(suite)" labels below both assume one continuous run of books. AELF's
    // own CSS puts ul.scroll in two half-width columns (the sidebar
    // .block-bible-navigation especially), which strands each heading in one
    // 50% cell and shuffles the books around it. Neutralise every layout the
    // site might be using — float, multicol, grid, flex — with the same inline
    // !important trick applyGrid() uses.
    //
    // `display` is deliberately NOT among them: AELF opens and closes this
    // panel by toggling the list's own display (see the `visible` class), and
    // an inline !important display would outrank that and pin the panel open.
    // Each property below is inert under the layout modes it doesn't belong to,
    // so one column comes out whichever mode the site is actually using.
    function applySingleColumn(list) {
        const s = list.style;

        s.setProperty('column-count', 'auto', 'important');   // multicol
        s.setProperty('columns', 'auto', 'important');        // multicol
        s.setProperty('grid-template-columns', '1fr', 'important'); // grid
        s.setProperty('flex-direction', 'column', 'important');     // flex
        s.setProperty('flex-wrap', 'nowrap', 'important');           // flex
        s.setProperty('float', 'none', 'important');

        // Only the *list's* display is off-limits; the items' is safe to set,
        // and is what breaks up an inline-block two-column layout.
        list.querySelectorAll(':scope > li').forEach(li => {
            const ls = li.style;

            ls.setProperty('display', 'block', 'important');
            ls.setProperty('width', 'auto', 'important');
            ls.setProperty('float', 'none', 'important');
            ls.setProperty('clear', 'both', 'important');
        });
    }


    // Inserts the canonical section headings into a book list. Works for the
    // two-column tabs and for the single scrolling column in the toolbar.
    // A section split across a column break is picked up again with "(suite)",
    // so a column never opens on an unlabelled run of books.
    function labelCanonSections(container, sticky) {
        if (container.dataset.canonLabelled === '1') return;

        const lists = container.matches('ul, ol')
            ? [container]
            : [...container.querySelectorAll('ol, ul')];

        if (!lists.length) return;

        let previous = null;

        lists.forEach(list => {
            let firstOfColumn = true;

            [...list.children].forEach(li => {
                if (li.classList.contains('canon-section')) return;

                const link = li.querySelector('a[href*="/bible/"]');
                if (!link) return;

                const section = sectionOf[bookCode(link)];
                if (!section) return;

                const isNew = section !== previous;

                if (isNew || firstOfColumn) {
                    const heading = document.createElement('li');

                    heading.className = 'canon-section';
                    heading.textContent = isNew ? section : `${section} (suite)`;

                    if (!isNew) {
                        heading.classList.add('canon-section--continued');
                    }

                    if (sticky) {
                        heading.classList.add('canon-section--sticky');
                    }

                    list.insertBefore(heading, li);
                }

                previous = section;
                firstOfColumn = false;
            });
        });

        container.dataset.canonLabelled = '1';
    }


    // Marks the book currently being read, so the selector shows where you are.
    function markCurrentBook() {
        const current = location.pathname.match(/\/bible\/([^/]+)\//)?.[1];
        if (!current) return;

        document.querySelectorAll('#ancien li a, #nouveau li a, ul.scroll li a').forEach(link => {
            link.classList.toggle('book-current', bookCode(link) === current);
        });
    }


    // --- Verse-number toggle ---------------------------------------------
    // Preference is kept in localStorage (not GM_setValue) so no extra @grant
    // is needed, and it survives AELF's normal page-to-page navigation
    // (this site is not a single-page app, so the script re-runs on every
    // chapter change — localStorage is what carries the setting across that).
    const VERSE_KEY = 'aelf-hide-verse-numbers';

    function versesHidden() {
        return localStorage.getItem(VERSE_KEY) === '1';
    }

    function setVersesHidden(hidden) {
        localStorage.setItem(VERSE_KEY, hidden ? '1' : '0');
        document.documentElement.classList.toggle('aelf-hide-verses', hidden);
    }

    // Applied as early as possible so numbers don't flash before the toggle
    // is wired up.
    setVersesHidden(versesHidden());

    function addVerseToggle() {
        if (document.getElementById('aelf-verse-toggle')) return;

        const zoom = document.getElementById('zoom');
        if (!zoom) return;

        const wrapper = document.createElement('span');
        wrapper.className = 'btn-toolbar pull-right aelf-verse-toggle';
        wrapper.id = 'aelf-verse-toggle';

        wrapper.innerHTML = `
            <label class="aelf-switch" title="Afficher ou masquer les numéros de verset">
                <input type="checkbox" id="aelf-verse-toggle-input">
                <span class="aelf-switch__track"><span class="aelf-switch__thumb"></span></span>
            </label>
            <span class="text">Numéros<br>de verset</span>
        `;

        // float:right stacks first-in-DOM elements rightmost, so inserting
        // this *after* #zoom (rather than before it) is what places it to
        // #zoom's left on screen.
        zoom.insertAdjacentElement('afterend', wrapper);

        const input = wrapper.querySelector('#aelf-verse-toggle-input');
        input.checked = !versesHidden();

        input.addEventListener('change', () => {
            setVersesHidden(!input.checked);
        });
    }


    function enhanceBibleMenu() {

        // --- Book names -------------------------------------------------
        // Toolbar dropdown (ul.scroll) + the tabbed selector (#ancien / #nouveau),
        // which ships full titles like "Livre de la Genèse".
        // The two <ol> columns in the tabs are deliberately left untouched.
        document.querySelectorAll('ul.scroll li a, #ancien li a, #nouveau li a').forEach(link => {
            const code = link.getAttribute('href')
                ?.match(/\/bible\/([^/]+)\/\d+/)?.[1];

            if (code && bookNames[code]) {
                setText(link, bookNames[code]);
            }
        });


        // --- Canonical sections in the book lists -----------------------
        document.querySelectorAll('#ancien, #nouveau').forEach(tab => {
            tab.classList.add('book-list');
            applyPalette(tab);
            labelCanonSections(tab, false);
        });

        // The toolbar list and the sidebar block are one long scrolling column
        // (forced, see applySingleColumn), so their headings stick.
        document.querySelectorAll('ul.scroll').forEach(list => {
            list.classList.add('book-list', 'book-list--scroll');
            applyPalette(list);
            applySingleColumn(list);
            labelCanonSections(list, true);
        });

        markCurrentBook();


        // --- Verse-number toggle -----------------------------------------
        addVerseToggle();


        // --- Chapter / psalm grids --------------------------------------
        // #menu3 / #menu4          : toolbar chapter dropdowns (split <ul>s)
        // #psaumes                 : psalms tab in the book selector
        // .container-list-psaumes  : psalms index in the page sidebar
        document.querySelectorAll('#menu3, #menu4, #psaumes, .container-list-psaumes').forEach(menu => {

            const isSidebar = menu.classList.contains('container-list-psaumes');
            const isPsalms = menu.id === 'psaumes' || isSidebar;
            const lists = menu.querySelectorAll('ul, ol');

            if (lists.length > 1) {
                const [main, ...extras] = lists;

                extras.forEach(list => {
                    while (list.firstElementChild) {
                        main.appendChild(list.firstElementChild);
                    }
                    list.remove();
                });
            }


            const chapterMenu = menu.querySelector('ul, ol');
            if (!chapterMenu) return;

            chapterMenu.classList.add('chapter-grid');


            chapterMenu.querySelectorAll('li a').forEach(link => {
                // \d+[A-Za-z]? keeps psalm letter suffixes (9A, 9B, 113A, 113B)
                const chapter =
                    link.getAttribute('href')
                        ?.match(/\/bible\/[^/]+\/(\d+[A-Za-z]?)/)?.[1]
                    || link.textContent.match(/\d+[A-Za-z]?/)?.[0];

                if (chapter) {
                    setText(link, chapter);
                }
            });


            chapterMenu.querySelectorAll('li span').forEach(span => {
                const chapter = span.textContent.match(/\d+[A-Za-z]?/)?.[0];

                if (chapter) {
                    setText(span, chapter);
                }
            });


            if (isPsalms) {
                chapterMenu.classList.add('chapter-grid--psalms');

                if (isSidebar) {
                    // The sidebar column is narrow: smaller cells, and the
                    // column count is measured against the column itself.
                    chapterMenu.classList.add('chapter-grid--sidebar');
                    applyGrid(chapterMenu, 34, 32, 8, true);
                } else {
                    // Wider cells: psalm labels reach four characters (113A).
                    applyGrid(chapterMenu, 40, 36, 8, false);
                }
            } else {
                applyGrid(chapterMenu, 33, 33, 7, false);
            }

        });
    }


    // Only appearance is left to the stylesheet; all grid layout is inline (see applyGrid).
    GM_addStyle(`
        /* --- Toolbar dropdown ------------------------------------------ */
        .container-toolbar .dropdown.selector .dropdown-menu {
            background: hsl(0deg 0% 100%);
        }

        .container-toolbar .dropdown.selector .dropdown-menu ul:last-child a {
            background-color: rgb(48 48 48 / 8%);
        }

        /* --- Verse-number toggle ----------------------------------------- */
        .aelf-hide-verses .verse_number {
            display: none !important;
        }

        .aelf-verse-toggle {
            display: flex;
            align-items: center;
            gap: 7px;
            margin-right: 14px;
            float: right;
        }

        .aelf-switch {
            position: relative;
            display: inline-block;
            width: 34px;
            height: 20px;
            flex: none;
            cursor: pointer;
        }

        .aelf-switch input {
            position: absolute;
            inset: 0;
            margin: 0;
            opacity: 0;
            cursor: pointer;
        }

        .aelf-switch__track {
            position: absolute;
            inset: 0;
            background: rgba(48,48,48,.28);
            border-radius: 999px;
            transition: background-color .15s ease;
        }

        .aelf-switch__thumb {
            position: absolute;
            top: 2px;
            left: 2px;
            width: 16px;
            height: 16px;
            background: #fff;
            border-radius: 50%;
            box-shadow: 0 1px 2px rgba(0,0,0,.3);
            transition: transform .15s ease;
        }

        .aelf-switch input:checked + .aelf-switch__track {
            background: #b22222;
        }

        .aelf-switch input:checked + .aelf-switch__track .aelf-switch__thumb {
            transform: translateX(14px);
        }

        .aelf-switch input:focus-visible + .aelf-switch__track {
            outline: 2px solid #b22222;
            outline-offset: 2px;
        }

        .aelf-verse-toggle .text {
            font-size: .78rem;
            line-height: 1.15;
        }

        label.aelf-switch {
             margin-bottom: 0 !important;
             margin-left: 5px;
        }

        .container-toolbar .toolbar .btn-toolbar span.text {
             padding: 5px 10px 5px 3px;
        }

        /* --- Book lists ------------------------------------------------ */
        /* Accents come from --sel-*, set by applyPalette() from the measured
           background, so the list stays legible on light or dark surfaces. */
        .book-list {
            --sel-accent: #b22222;
            --sel-heading: #b22222;
            --sel-rule: rgba(178,34,34,.18);
            --sel-hover: rgba(178,34,34,.07);
            --sel-current: rgba(178,34,34,.12);
            --sel-backdrop: #fff;
        }

        .book-list li {
            list-style: none !important;
        }

        /* Belt and braces for the single scrolling column: if the site ever
           lays ul.scroll out as a grid, a heading must still span the row
           rather than sit in one cell. (The inline rules in
           applySingleColumn() normally settle this first.) */
        .book-list--scroll li {
            grid-column: 1 / -1 !important;
        }

        .book-list li > a {
            display: block !important;
            padding: 5px 10px !important;
            border-left: 2px solid transparent;
            border-radius: 0 4px 4px 0;
            text-decoration: none;
            transition: background-color .15s ease,
                        border-color .15s ease,
                        padding-left .15s ease;
        }

        .book-list li > a:hover,
        .book-list li > a:focus-visible {
            background-color: var(--sel-hover);
            border-left-color: var(--sel-accent);
            padding-left: 14px !important;
        }

        .book-list li > a:focus-visible {
            outline: 2px solid var(--sel-accent);
            outline-offset: -2px;
        }

        .book-list li > a.book-current,
        .book-list li > a.active {
            border-left-color: var(--sel-accent);
            background-color: var(--sel-current);
            font-weight: 700;
        }

        /* Section headings: the canon's own divisions, set quietly. */
        .book-list li.canon-section {
            margin: 14px 0 4px !important;
            padding: 0 0 3px 10px !important;
            border-bottom: 1px solid var(--sel-rule);
            color: var(--sel-heading);
            font-size: .78em;
            font-weight: 700;
            letter-spacing: .09em;
            text-transform: uppercase;
        }

        .book-list li.canon-section:first-child {
            margin-top: 0 !important;
        }

        .book-list li.canon-section--continued {
            opacity: .6;
            font-weight: 500;
        }

        /* The toolbar list scrolls, so each division stays visible while its
           own books are on screen. */
        .book-list--scroll li.canon-section--sticky {
            position: sticky;
            top: 0;
            z-index: 3;
            margin: 10px 0 2px !important;
            padding: 5px 10px 4px !important;
            background-color: var(--sel-backdrop);
        }

        /* --- Chapter and psalm grids ----------------------------------- */
        .chapter-grid > li::before,
        .chapter-grid > li::marker {
            content: none !important;
        }

        .chapter-grid > li > a,
        .chapter-grid > li > span {
            display: flex !important;
            align-items: center;
            justify-content: center;
            width: 100% !important;
            height: 100% !important;
            padding: 0 !important;
            border-radius: 4px;
            font-size: 1.4rem;
            font-weight: 500;
            text-decoration: none;
            transition: background-color .15s ease,
                        color .15s ease,
                        transform .1s ease;
        }

        /* Chapter dropdowns, on white */
        #menu3 .chapter-grid > li > a,
        #menu4 .chapter-grid > li > a {
            background-color: rgb(48 48 48 / 8%);
            color: #000000;
        }

        #menu3 .chapter-grid > li > a:hover,
        #menu4 .chapter-grid > li > a:hover {
            background-color: #b22222;
            color: #fff !important;
        }

        #menu3 .chapter-grid > li > span,
        #menu4 .chapter-grid > li > span {
            background-color: #b22222;
            color: #fff !important;
            font-weight: 700;
            box-shadow: 0 0 0 2px rgba(178,34,34,.3);
        }

        /* Psalm grids sit on the light page background. */
        .chapter-grid--psalms > li > a {
            background-color: rgb(48 48 48 / 8%);
            font-size: 1.2rem;
        }

        .chapter-grid--psalms > li > a:hover {
            background-color: #b22222;
            color: #fff !important;
        }

        .chapter-grid--psalms > li > a.active,
        .chapter-grid--psalms > li > span {
            background-color: #b22222;
            color: #fff !important;
            font-weight: 700;
            font-size: 1.2rem;
            box-shadow: 0 0 0 2px rgba(178,34,34,.3);
        }

        /* Narrow sidebar: smaller type so three digits and a letter still fit. */
        .chapter-grid--sidebar > li > a,
        .chapter-grid--sidebar > li > a.active,
        .chapter-grid--sidebar > li > span {
            font-size: 1.05rem;
        }

        .dropdown-menu:has(> .chapter-grid) {
            width: max-content !important;
        }

        @media (prefers-reduced-motion: reduce) {
            .book-list li > a,
            .chapter-grid > li > a,
            .chapter-grid > li > span,
            .aelf-switch__track,
            .aelf-switch__thumb {
                transition: none !important;
            }
        }

        /*Fix search bar width*/
        .container-toolbar .toolbar form {
            width: 45%;
            margin: 0 15px;
        }
        @media (max-width: 1199px) {
        .container-toolbar .toolbar form {
            width: 33%;
        }
}
    `);


    // Initial run
    enhanceBibleMenu();


    // Recompute column counts when the viewport changes (replaces the old
    // media queries, since the track definition now lives inline).
    window.addEventListener('resize', enhanceBibleMenu);

    // The sidebar list is collapsible; re-measure once it has been opened,
    // since a hidden container reports no width.
    document.addEventListener('click', () => {
        requestAnimationFrame(enhanceBibleMenu);
    }, true);


    // Handle dynamically loaded menus (Bootstrap dropdowns often do this).
    // The observer is disconnected while the script edits the DOM, and the work
    // is coalesced into one frame, so the script cannot re-trigger itself.
    let scheduled = false;

    const observer = new MutationObserver(() => {
        if (scheduled) return;
        scheduled = true;

        requestAnimationFrame(() => {
            scheduled = false;
            observer.disconnect();
            try {
                enhanceBibleMenu();
            } finally {
                observer.observe(document.body, { childList: true, subtree: true });
            }
        });
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true
    });

})();
