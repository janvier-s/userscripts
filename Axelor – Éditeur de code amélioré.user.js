// ==UserScript==
// @name         Axelor – Éditeur de code amélioré
// @namespace    axelor-codeeditor-plus
// @version      1.2.5
// @description  Coloration Groovy (champs seuls et dans le CDATA des actions XML), extraits de code et réglages Monaco confortables pour les champs CodeEditor d'Axelor.
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @match        *://*.aos.pok.biz/*
// @match        *://*.aos.pok.mobi/*
// @match        *://aos.pok.biz/*
// @match        *://aos.pok.mobi/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// Add one @match line per Axelor origin you use (e.g. https://axelor.company.com/*).

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Options applied to every Monaco editor created by Axelor's CodeEditor.
  // Edit freely; values are merged with editor.updateOptions().
  // ---------------------------------------------------------------------------
  const ENHANCED_OPTIONS = {
    lineNumbers: 'on',
    folding: true,
    renderLineHighlight: 'line',
    quickSuggestions: { other: true, comments: true, strings: true },
    parameterHints: { enabled: true },
    inlineSuggest: { enabled: true },
    suggestOnTriggerCharacters: true,
    acceptSuggestionOnEnter: 'on',
    acceptSuggestionOnCommitCharacter: true,
    snippetSuggestions: 'top',
    wordBasedSuggestions: 'currentDocument',
    hover: { enabled: true },
    contextmenu: true,
    scrollBeyondLastLine: false,
    minimap: { enabled: false },
    stickyScroll: { enabled: false },
    bracketPairColorization: { enabled: true },
    guides: { bracketPairs: true },
    fixedOverflowWidgets: true,
  };

  const GROOVY_LANG = 'groovy';
  const ACTION_XML_LANG = 'axelor-action-xml';

  // ---------------------------------------------------------------------------
  // Groovy Monarch grammar (Monaco ships no Groovy language).
  // ---------------------------------------------------------------------------
  const GROOVY_KEYWORDS = [
    'abstract', 'as', 'assert', 'break', 'case', 'catch', 'class', 'const',
    'continue', 'def', 'default', 'do', 'else', 'enum', 'extends', 'final',
    'finally', 'for', 'goto', 'if', 'implements', 'import', 'in', 'instanceof',
    'interface', 'native', 'new', 'package', 'permits', 'private', 'protected',
    'public', 'record', 'return', 'sealed', 'static', 'strictfp', 'super',
    'switch', 'synchronized', 'threadsafe', 'throw', 'throws', 'trait',
    'transient', 'try', 'var', 'volatile', 'while', 'yield',
  ];

  const GROOVY_LITERALS = ['true', 'false', 'null'];

  const GROOVY_TYPES = [
    'boolean', 'byte', 'char', 'double', 'float', 'int', 'long', 'short', 'void',
  ];

  const groovyGrammar = {
    defaultToken: '',
    tokenPostfix: '.groovy',
    ignoreCase: false,

    keywords: GROOVY_KEYWORDS,
    typeKeywords: GROOVY_TYPES,
    literals: GROOVY_LITERALS,

    operators: [
      '~', '!', '@', '%', '^', '*', '-', '+', '=', '<', '>', '|', '&', '$',
      '/', '?', ':', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '>>=',
      '>>>=', '<<=', '==', '!=', '===', '!==', '<=', '>=', '&&', '||', '++',
      '--', '<<', '>>', '>>>', '<=>', '=~', '==~', '**', '**=', '->', '.&',
      '.@', '*.', '..', '..<', '<..', '?:', '?.', '*', '?',
    ],

    brackets: [
      { open: '{', close: '}', token: 'delimiter.curly' },
      { open: '[', close: ']', token: 'delimiter.square' },
      { open: '(', close: ')', token: 'delimiter.parenthesis' },
    ],

    tokenizer: {
      root: [
        // shebang
        { regex: /^#!.*$/, action: { token: 'comment' } },

        // annotations
        { regex: /@[a-zA-Z_]\w*/, action: { token: 'annotation' } },

        // comments
        { regex: /\/\/.*$/, action: { token: 'comment' } },
        { regex: /\/\*/, action: { token: 'comment', next: '@blockComment' } },

        // strings
        { regex: /'''/, action: { token: 'string', next: '@tripleSingle' } },
        { regex: /"""/, action: { token: 'string', next: '@tripleDouble' } },
        { regex: /'/, action: { token: 'string', next: '@single' } },
        { regex: /"/, action: { token: 'string', next: '@double' } },
        { regex: /~\//, action: { token: 'regexp', next: '@regexp' } },

        // numbers
        { regex: /\b0[xX][0-9a-fA-F](?:[0-9a-fA-F_]*[0-9a-fA-F])?[lLgG]?\b/, action: { token: 'number.hex' } },
        { regex: /\b0[bB][01](?:[01_]*[01])?[lLgG]?\b/, action: { token: 'number.binary' } },
        { regex: /\b\d(?:[\d_]*\d)?(?:\.\d(?:[\d_]*\d)?)?(?:[eE][+-]?\d+)?(?:[fFdDgGlLiI])?\b/, action: { token: 'number' } },

        // Axelor script variables ($em, $request, $response, ...)
        { regex: /\$[a-zA-Z_]\w*/, action: { token: 'variable' } },

        // properties / labels / named args (`case x:` / `default:` stay keywords)
        {
          regex: /\b[a-zA-Z_]\w*(?=\s*:)/,
          action: { cases: { '@keywords': 'keyword', '@default': 'type.identifier' } },
        },

        // class names (keywords are all lowercase, so this must come first)
        { regex: /[A-Z]\w*/, action: { token: 'type.identifier' } },

        // identifiers, keywords, types
        {
          regex: /[a-zA-Z_]\w*/,
          action: {
            cases: {
              '@keywords': 'keyword',
              '@typeKeywords': 'keyword',
              '@literals': 'constant.language',
              '@default': 'identifier',
            },
          },
        },

        // whitespace
        { regex: /\s+/, action: { token: 'white' } },

        // delimiters
        { regex: /[{}()\[\]]/, action: { token: '@brackets' } },

        // operators (match whole runs so multi-char operators like ?. ?: <=> resolve)
        {
          regex: /[~!@%^&*\-+=<>|/?.:$]+/,
          action: { cases: { '@operators': 'operator', '@default': '' } },
        },
        { regex: /[,;]/, action: { token: '' } },
      ],

      blockComment: [
        { regex: /.*?\*\//, action: { token: 'comment', next: '@pop' } },
        { regex: /.*/, action: { token: 'comment' } },
      ],

      single: [
        { regex: /[^\\']+/, action: { token: 'string' } },
        { regex: /\\[^\n]/, action: { token: 'string.escape' } },
        { regex: /'/, action: { token: 'string', next: '@pop' } },
        { regex: /./, action: { token: 'string' } },
      ],

      double: [
        { regex: /\$\{[^}]*\}/, action: { token: 'variable' } },
        { regex: /\$[a-zA-Z_]\w*/, action: { token: 'variable' } },
        { regex: /[^\\"$]+/, action: { token: 'string' } },
        { regex: /\\[^\n]/, action: { token: 'string.escape' } },
        { regex: /"/, action: { token: 'string', next: '@pop' } },
        { regex: /./, action: { token: 'string' } },
      ],

      tripleSingle: [
        { regex: /[^\\']+/, action: { token: 'string' } },
        { regex: /\\[^\n]/, action: { token: 'string.escape' } },
        { regex: /'''/, action: { token: 'string', next: '@pop' } },
        { regex: /'/, action: { token: 'string' } },
      ],

      tripleDouble: [
        { regex: /\$\{[^}]*\}/, action: { token: 'variable' } },
        { regex: /\$[a-zA-Z_]\w*/, action: { token: 'variable' } },
        { regex: /[^\\"$]+/, action: { token: 'string' } },
        { regex: /\\[^\n]/, action: { token: 'string.escape' } },
        { regex: /"""/, action: { token: 'string', next: '@pop' } },
        { regex: /"/, action: { token: 'string' } },
      ],

      regexp: [
        { regex: /[^\\/]+/, action: { token: 'regexp' } },
        { regex: /\\[^\n]/, action: { token: 'regexp.escape' } },
        { regex: /\//, action: { token: 'regexp', next: '@pop' } },
        { regex: /./, action: { token: 'regexp' } },
      ],
    },
  };

  // ---------------------------------------------------------------------------
  // XML grammar for Axelor action definitions: same as Monaco's built-in XML
  // tokenizer, except <![CDATA[...]]> is tokenized as embedded Groovy.
  // ---------------------------------------------------------------------------
  const actionXmlGrammar = {
    defaultToken: '',
    tokenPostfix: '.xml',
    ignoreCase: true,

    qualifiedName: /(?:[\w\.\-]+:)?[\w\.\-]+/,

    tokenizer: {
      root: [
        [/[^<&]+/, ''],
        { include: '@whitespace' },
        [/(<)(@qualifiedName)/, [{ token: 'delimiter' }, { token: 'tag', next: '@tag' }]],
        [/(<\/)(@qualifiedName)(\s*)(>)/, [{ token: 'delimiter' }, { token: 'tag' }, '', { token: 'delimiter' }]],
        [/(<\?)(@qualifiedName)/, [{ token: 'delimiter' }, { token: 'metatag', next: '@tag' }]],
        [/(<\!)(@qualifiedName)/, [{ token: 'delimiter' }, { token: 'metatag', next: '@tag' }]],
        [/<!\[CDATA\[/, { token: 'delimiter.cdata', next: '@cdata', nextEmbedded: GROOVY_LANG }],
        [/&\w+;/, 'string.escape'],
      ],

      // The embedded Groovy tokenizer handles everything until `]]>`.
      cdata: [
        [/\]\]>/, { token: 'delimiter.cdata', next: '@pop', nextEmbedded: '@pop' }],
      ],

      tag: [
        [/[ \t\r\n]+/, ''],
        [/(@qualifiedName)(\s*=\s*)("[^"]*"|'[^']*')/, ['attribute.name', '', 'attribute.value']],
        [/(@qualifiedName)(\s*=\s*)("[^">?\/]*|'[^'>?\/]*)(?=[\?\/]\>)/, ['attribute.name', '', 'attribute.value']],
        [/(@qualifiedName)(\s*=\s*)("[^">]*|'[^'>]*)/, ['attribute.name', '', 'attribute.value']],
        [/@qualifiedName/, 'attribute.name'],
        [/\?>/, { token: 'delimiter', next: '@pop' }],
        [/(\/)(>)/, [{ token: 'tag' }, { token: 'delimiter', next: '@pop' }]],
        [/>/, { token: 'delimiter', next: '@pop' }],
      ],

      whitespace: [
        [/[ \t\r\n]+/, ''],
        [/<!--/, { token: 'comment', next: '@comment' }],
      ],

      comment: [
        [/[^<\-]+/, 'comment.content'],
        [/-->/, { token: 'comment', next: '@pop' }],
        [/<!--/, 'comment.content.invalid'],
        [/[<\-]/, 'comment.content'],
      ],
    },
  };

  const GROOVY_SNIPPETS = [
    ['if', 'if (${1:condition}) {\n\t${2}\n}'],
    ['ife', 'if (${1:condition}) {\n\t${2}\n} else {\n\t${3}\n}'],
    ['for', 'for (${1:item} in ${2:collection}) {\n\t${3}\n}'],
    ['each', '${1:collection}.each { ${2:item} ->\n\t${3}\n}'],
    ['def', 'def ${1:name} = ${2:value}'],
    ['closure', '{ ${1:args} ->\n\t${2}\n}'],
    ['try', 'try {\n\t${1}\n} catch (${2:Exception} e) {\n\t${3}\n}'],
    ['switch', 'switch (${1:value}) {\n\tcase ${2}:\n\t\t${3}\n\t\tbreak\n\tdefault:\n\t\t${4}\n}'],
    ['log', 'log.info ${1:"..."}'],
    ['nativeQuery', '$em.createNativeQuery("${1:SELECT ...}")${2:.setParameter("${3:name}", ${4:value})}.executeUpdate()'],
    ['query', '$em.all(${1:Model}.class).filter("${2:self.field = ?}", ${3:value}).fetch()'],
    ['find', '$em.find(${1:Model}.class, ${2:id})'],
    ['save', '$em.save(${1:record})'],
    ['remove', '$em.remove(${1:record})'],
  ];

  // Common identifiers available in Axelor Groovy scripts.
  const AXELOR_SCRIPT_HELPERS = [
    ['$em', 'Gestionnaire d\'entités'],
    ['$request', 'Requête du script / contexte'],
    ['$response', 'Réponse du script'],
    ['log', 'Journal'],
  ];

  // ---------------------------------------------------------------------------
  // Bootstrap.
  //
  // IMPORTANT: Monaco silently converts an unknown language id to "plaintext"
  // at model-creation time (createModel(value, 'groovy') => 'plaintext' when
  // no Groovy language is registered yet). So we must register Groovy BEFORE
  // @monaco-editor/react creates the first model. We do that by trapping
  // window.monaco assignment, which happens while the AMD bundle is still
  // evaluating and before the app's loader promise resolves.
  // ---------------------------------------------------------------------------
  const LOG_PREFIX = '[Axelor CodeEditor+]';
  // Declared before the first handleMonaco() call: Monaco may already be on the page.
  const watchedModels = new WeakSet();
  // Marker on the Monaco instance: one setup per instance, even if this script
  // is injected twice (e.g. Tampermonkey + manual console paste).
  const INIT_FLAG = '__axelorPlusInit';
  const RECLASSIFY_DELAY_MS = 200;

  function isMonaco(m) {
    return !!(m && m.editor && m.languages);
  }

  function handleMonaco(m) {
    if (!isMonaco(m) || m[INIT_FLAG]) return;
    m[INIT_FLAG] = true;
    try {
      setup(m);
    } catch (e) {
      console.warn(LOG_PREFIX, 'échec de l\'initialisation :', e);
    }
  }

  // Whatever the page assigned; returned untouched by the getter.
  let pageMonaco = window.monaco;
  let trapped = false;
  try {
    Object.defineProperty(window, 'monaco', {
      configurable: true,
      enumerable: true,
      get() {
        return pageMonaco;
      },
      set(value) {
        pageMonaco = value;
        handleMonaco(value);
      },
    });
    trapped = true;
  } catch (e) {
    console.warn(LOG_PREFIX, 'impossible d\'intercepter window.monaco :', e);
  }
  handleMonaco(pageMonaco);

  // Fallback only when the trap could not be installed.
  if (!trapped) {
    const poll = setInterval(() => {
      const m = window.monaco;
      if (isMonaco(m)) {
        clearInterval(poll);
        handleMonaco(m);
      }
    }, 250);
    // Safety stop after 5 minutes without Monaco (e.g. page without CodeEditor).
    setTimeout(() => clearInterval(poll), 5 * 60 * 1000);
  }

  function setup(m) {
    // Synchronous and first: must happen before any model is created.
    registerGroovy(m);
    registerActionXml(m);

    try {
      m.editor.onDidCreateEditor((editor) => applyEnhancements(m, editor, false));
      m.editor.onDidCreateModel((model) => watchModel(m, model));
      // Existing editors / models created before we got hold of monaco.
      (m.editor.getEditors?.() || []).forEach((ed) => applyEnhancements(m, ed, false));
      (m.editor.getModels?.() || []).forEach((model) => watchModel(m, model));
    } catch (e) {
      console.warn(LOG_PREFIX, 'échec du branchement sur l\'éditeur :', e);
    }

    // Handy for debugging/tweaking from the console.
    window.__axelorMonacoPlus = {
      monaco: m,
      ENHANCED_OPTIONS,
      apply: () => (m.editor.getEditors?.() || []).forEach((ed) => applyEnhancements(m, ed, true)),
      retag: () => (m.editor.getModels?.() || []).forEach((model) => classifyModel(m, model)),
    };
  }

  function hasLanguage(m, id) {
    return m.languages.getLanguages().some((l) => l.id === id);
  }

  function registerGroovy(m) {
    const langs = m.languages;
    if (!hasLanguage(m, GROOVY_LANG)) {
      langs.register({
        id: GROOVY_LANG,
        aliases: ['Groovy', 'groovy'],
        extensions: ['.groovy', '.gvy', '.gy', '.gsh'],
        mimetypes: ['text/x-groovy'],
      });
    }

    langs.setMonarchTokensProvider(GROOVY_LANG, groovyGrammar);

    langs.setLanguageConfiguration?.(GROOVY_LANG, {
      comments: { lineComment: '//', blockComment: ['/*', '*/'] },
      brackets: [
        ['{', '}'],
        ['[', ']'],
        ['(', ')'],
      ],
      autoClosingPairs: [
        { open: '{', close: '}' },
        { open: '[', close: ']' },
        { open: '(', close: ')' },
        { open: "'", close: "'" },
        { open: '"', close: '"' },
        { open: '/*', close: '*/' },
      ],
      surroundingPairs: [
        { open: '{', close: '}' },
        { open: '[', close: ']' },
        { open: '(', close: ')' },
        { open: "'", close: "'" },
        { open: '"', close: '"' },
      ],
      indentationRules: {
        increaseIndentPattern: /^((?!\/\/).)*(\{[^}"']*|\([^)"']*|\[[^\]"']*)$/,
        decreaseIndentPattern: /^\s*[)\]}].*$/,
      },
    });

    langs.registerCompletionItemProvider(
      GROOVY_LANG,
      makeGroovyCompletionProvider(m, { onlyInsideCdata: false })
    );
  }

  function registerActionXml(m) {
    const langs = m.languages;
    if (!hasLanguage(m, ACTION_XML_LANG)) {
      langs.register({
        id: ACTION_XML_LANG,
        aliases: ['Axelor Action XML', 'action-xml'],
        extensions: [],
      });
    }

    langs.setMonarchTokensProvider(ACTION_XML_LANG, actionXmlGrammar);

    const IndentAction = langs.IndentAction || {};
    langs.setLanguageConfiguration?.(ACTION_XML_LANG, {
      comments: { blockComment: ['<!--', '-->'] },
      brackets: [
        ['<', '>'],
        ['{', '}'],
        ['[', ']'],
        ['(', ')'],
      ],
      autoClosingPairs: [
        { open: '<', close: '>' },
        { open: "'", close: "'" },
        { open: '"', close: '"' },
        { open: '{', close: '}' },
        { open: '[', close: ']' },
        { open: '(', close: ')' },
      ],
      surroundingPairs: [
        { open: '<', close: '>' },
        { open: "'", close: "'" },
        { open: '"', close: '"' },
        { open: '{', close: '}' },
        { open: '[', close: ']' },
        { open: '(', close: ')' },
      ],
      onEnterRules: [
        {
          beforeText: /<([_:\w][_:\w-.\d]*)([^\/>]*(?!\/)>)[^<]*$/i,
          afterText: /^<\/([_:\w][_:\w-.\d]*)\s*>$/i,
          action: { indentAction: IndentAction.IndentOutdent },
        },
        {
          beforeText: /<(\w[\w\d]*)([^\/>]*(?!\/)>)[^<]*$/i,
          action: { indentAction: IndentAction.Indent },
        },
      ],
      indentationRules: {
        increaseIndentPattern: /^((?!\/\/).)*(\{[^}"']*|\([^)"']*|\[[^\]"']*)$/,
        decreaseIndentPattern: /^\s*[)\]}].*$/,
      },
    });

    langs.registerCompletionItemProvider(
      ACTION_XML_LANG,
      makeGroovyCompletionProvider(m, { onlyInsideCdata: true })
    );
  }

  // Range-less suggestion templates, built once per Monaco instance.
  function buildStaticSuggestions(m) {
    const Kind = m.languages.CompletionItemKind;
    const InsertRule = m.languages.CompletionItemInsertTextRule;
    const items = [];

    for (const kw of [...GROOVY_KEYWORDS, ...GROOVY_TYPES, ...GROOVY_LITERALS]) {
      items.push({ label: kw, kind: Kind.Keyword, insertText: kw });
    }
    for (const [label, body] of GROOVY_SNIPPETS) {
      items.push({
        label,
        kind: Kind.Snippet,
        insertText: body,
        insertTextRules: InsertRule.InsertAsSnippet,
        detail: 'Extrait Groovy',
      });
    }
    for (const [label, detail] of AXELOR_SCRIPT_HELPERS) {
      items.push({ label, kind: Kind.Variable, insertText: label, detail });
    }
    return items;
  }

  function makeGroovyCompletionProvider(m, options) {
    let templates = null;
    return {
      provideCompletionItems(model, position) {
        if (options.onlyInsideCdata && !isInsideCdata(model, position)) {
          return { suggestions: [] };
        }
        const word = model.getWordUntilPosition(position);
        let startColumn = word.startColumn;
        // Monaco's word range does not include `$`; keep it when suggesting $em etc.
        if (
          startColumn > 1 &&
          model.getLineContent(position.lineNumber).charAt(startColumn - 2) === '$'
        ) {
          startColumn -= 1;
        }
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn,
          endColumn: word.endColumn,
        };

        if (!templates) templates = buildStaticSuggestions(m);
        return { suggestions: templates.map((item) => ({ ...item, range })) };
      },
    };
  }

  function isInsideCdata(model, position) {
    try {
      const before = model.getValueInRange({
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });
      const open = before.lastIndexOf('<![CDATA[');
      if (open === -1) return false;
      return before.lastIndexOf(']]>') < open;
    } catch (_) {
      return false;
    }
  }

  const ACTION_SCRIPT_RE = /<action-script\b/i;
  const GROOVY_SCRIPT_RE = /<script\b[^>]*\blanguage\s*=\s*["']groovy["']/i;

  function isActionScriptXml(text) {
    return !!text && (ACTION_SCRIPT_RE.test(text) || GROOVY_SCRIPT_RE.test(text));
  }

  function watchModel(m, model) {
    if (!model) return;
    classifyModel(m, model);
    if (watchedModels.has(model)) return;
    watchedModels.add(model);
    try {
      // Debounced: re-checking the full text on every keystroke is wasteful,
      // and switching language synchronously inside a content event is risky.
      let timer = 0;
      model.onDidChangeContent(() => {
        clearTimeout(timer);
        timer = setTimeout(() => classifyModel(m, model), RECLASSIFY_DELAY_MS);
      });
      model.onWillDispose?.(() => clearTimeout(timer));
    } catch (_) {
      /* ignore */
    }
  }

  function classifyModel(m, model) {
    try {
      if (!model || !model.getLanguageId || model.isDisposed?.()) return;
      const id = model.getLanguageId();

      if (id === ACTION_XML_LANG) {
        if (!isActionScriptXml(model.getValue())) m.editor.setModelLanguage(model, 'xml');
      } else if (id === 'xml') {
        if (isActionScriptXml(model.getValue())) m.editor.setModelLanguage(model, ACTION_XML_LANG);
      }
    } catch (_) {
      /* ignore */
    }
  }

  function applyEnhancements(m, editor, force) {
    try {
      if (!editor.__axelorPlusApplied) {
        editor.__axelorPlusApplied = true;

        // @monaco-editor/react calls editor.updateOptions(props.options) on every
        // re-render (Axelor passes a fresh options object each time), which would
        // silently revert our options. Re-merge them on every call.
        const origUpdateOptions = editor.updateOptions;
        editor.updateOptions = function (opts) {
          return origUpdateOptions.call(
            this,
            opts && typeof opts === 'object' ? { ...opts, ...ENHANCED_OPTIONS } : opts
          );
        };

        // If the field's model is swapped later (e.g. record change), retag it.
        // Disposed together with the editor.
        editor.onDidChangeModel?.(() => watchModel(m, editor.getModel?.()));
      } else if (!force) {
        return;
      }

      editor.updateOptions(ENHANCED_OPTIONS);
      watchModel(m, editor.getModel?.());
    } catch (e) {
      console.warn(LOG_PREFIX, 'échec de l\'application :', e);
    }
  }
})();
