// ==UserScript==
// @name         Axelor – Éditeur de code amélioré
// @namespace    axelor-codeeditor-plus
// @version      1.7.1
// @license      MIT
// @description  Monaco pour Axelor : Groovy, JavaScript, XML et domaines JPQL, coloration des paramètres, autocomplétion des champs, relations, alias et méthodes, aide et aperçu des données à la demande.
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// Ajoutez une ligne @match par site Axelor utilisé (par ex. https://axelor.entreprise.com/*),
// ou une « correspondance utilisateur » dans les paramètres Tampermonkey du script.
"use strict";
(() => {
  // userscript/src/jpql.js
  var JPQL_LANG = "axelor-jpql";
  var jpqlGrammar = {
    ignoreCase: true,
    tokenPostfix: ".jpql",
    tokenizer: {
      root: [
        [/\s+/, ""],
        [/--.*$/, "comment"],
        [/\/\*/, "comment", "@comment"],
        [/'(?:''|[^'])*(?:'|$)/, "string"],
        [/"(?:""|[^"])*(?:"|$)/, "string"],
        [/:[a-z_]\w*|\?\d+/, "variable"],
        [/\b(?:select|distinct|from|as|where|join|inner|left|outer|right|fetch|on|group|by|having|order|asc|desc|and|or|not|is|null|empty|true|false|in|like|escape|between|exists|all|any|some|member|of|case|when|then|else|end|new|update|set|delete|current_date|current_time|current_timestamp)\b/, "keyword"],
        [/[a-z_]\w*(?=\s*\()/, "type"],
        [/[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?/, "number"],
        [/<>|!=|<=|>=|[=<>+*/%-]/, "operator"],
        [/[(),.]/, "delimiter"],
        [/[a-z_]\w*/, "identifier"]
      ],
      comment: [[/\*\//, "comment", "@pop"], [/[^*]+/, "comment"], [/\*/, "comment"]]
    }
  };
  function mask(query) {
    return query.replace(/'(?:''|[^'])*(?:'|$)|"(?:""|[^"])*(?:"|$)|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, " ");
  }
  function domainPath(source, owner) {
    const start = source.lastIndexOf("<![CDATA[");
    if (start < 0) return;
    const query = mask(source.slice(start + 9));
    const tail = query.match(/(?<![\w$.:])([a-z_]\w*)\.((?:[a-z_]\w*\.)*)(\w*)$/i);
    if (!tail) return;
    const scopes = [/* @__PURE__ */ new Map([["self", { name: owner, path: [] }]])];
    function lookup(key) {
      for (let i = scopes.length - 1; i >= 0; i--) {
        const match = scopes[i].get(key.toLowerCase());
        if (match) return match;
      }
    }
    const declarations = /[()]|\b(from|join)\s+(?:fetch\s+)?([a-z_]\w*(?:\.[a-z_]\w*)*)\s+(?:as\s+)?([a-z_]\w*)\b/gi;
    for (const match of query.slice(0, tail.index).matchAll(declarations)) {
      if (match[0] === "(") scopes.push(/* @__PURE__ */ new Map());
      else if (match[0] === ")") {
        if (scopes.length > 1) scopes.pop();
      } else {
        const [, verb, entity, alias] = match;
        const [base, ...path] = entity.split(".");
        const parent = verb.toLowerCase() === "join" && path.length && lookup(base);
        const type2 = parent ? { name: parent.name, path: [...parent.path, ...path] } : { name: entity, path: [] };
        if (alias.toLowerCase() !== "self") scopes.at(-1).set(alias.toLowerCase(), type2);
      }
    }
    const type = lookup(tail[1]);
    if (type?.name) return { type, trail: tail[2], prefix: tail[3] };
  }

  // userscript/src/engine.js
  var GROOVY_LANG = "groovy";
  var ACTION_XML_LANG = "axelor-action-xml";
  var GROOVY_KEYWORDS = [
    "abstract",
    "as",
    "assert",
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "def",
    "default",
    "do",
    "else",
    "enum",
    "extends",
    "final",
    "finally",
    "for",
    "goto",
    "if",
    "implements",
    "import",
    "in",
    "instanceof",
    "interface",
    "native",
    "new",
    "package",
    "permits",
    "private",
    "protected",
    "public",
    "record",
    "return",
    "sealed",
    "static",
    "strictfp",
    "super",
    "switch",
    "synchronized",
    "threadsafe",
    "throw",
    "throws",
    "trait",
    "transient",
    "try",
    "var",
    "volatile",
    "while",
    "yield"
  ];
  var GROOVY_LITERALS = ["true", "false", "null"];
  var GROOVY_TYPES = [
    "boolean",
    "byte",
    "char",
    "double",
    "float",
    "int",
    "long",
    "short",
    "void"
  ];
  var attrs = [
    [/\s+/, ""],
    [/"/, "attribute.value", "dq"],
    [/'/, "attribute.value", "sq"],
    [/[\w:.-]+/, "attribute.name"],
    [/=/, "delimiter"],
    [/\/>/, "delimiter", "root"]
  ];
  var rules = {
    root: [
      [/<!--/, "comment", "comment"],
      [/<!\[CDATA\[/, "delimiter.cdata", "plain"],
      [/<script(?=[\s/>]|$)/, "tag", "script"],
      [/<[!?\/]?[\w:.-]+/, "tag", "tag"],
      [/&[\w#]+;/, "string.escape"],
      [/[^<&]+/, ""]
    ],
    tag: [...attrs, [/\??>/, "delimiter", "root"]],
    script: [
      [/language\s*=\s*(?:"groovy"|'groovy')/, "attribute.value", "groovyTag"],
      ...attrs,
      [/>/, "delimiter", "other"]
    ],
    groovyTag: [...attrs, [/>/, "delimiter", "body"]],
    body: [
      [/<!\[CDATA\[/, "delimiter.cdata", "groovy"],
      [/<!--/, "comment", "comment"],
      [/<\/script\s*>/, "tag", "root"],
      [/[^<]+/, ""]
    ],
    other: [
      [/<!\[CDATA\[/, "delimiter.cdata", "plain"],
      [/<!--/, "comment", "comment"],
      [/<\/script\s*>/, "tag", "root"],
      [/[^<]+/, ""]
    ],
    groovy: [[/\]\]>/, "delimiter.cdata", "body"]],
    plain: [[/\]\]>/, "delimiter.cdata", "back"], [/[^\]]+/, "string"]],
    comment: [[/-->/, "comment", "back"], [/[^-]+/, "comment"]],
    dq: [[/"/, "attribute.value", "back"], [/[^"]+/, "attribute.value"]],
    sq: [[/'/, "attribute.value", "back"], [/[^']+/, "attribute.value"]]
  };
  var nested = /* @__PURE__ */ new Set(["plain", "comment", "dq", "sq"]);
  var tokenizer = {};
  var scanners = {};
  var embedded = { groovy: GROOVY_LANG };
  function compileState(state, entries) {
    tokenizer[state] = entries.map(([re, token, to]) => {
      if (!to) return [re, token];
      const a = { token };
      if (to === "back" || embedded[state]) a.next = "@pop";
      else if (nested.has(to) || embedded[to]) a.next = "@" + to;
      else a.switchTo = "@" + to;
      if (embedded[to]) a.nextEmbedded = embedded[to];
      if (embedded[state]) a.nextEmbedded = "@pop";
      return [re, a];
    });
    scanners[state] = entries.map(([re, , to]) => [new RegExp(re.source, "iy"), to]);
  }
  for (const [state, entries] of Object.entries(rules)) compileState(state, entries);
  function enableEditorLanguages(jpqlLanguage) {
    embedded.javascript = "javascript";
    compileState("script", [
      [/language\s*=\s*(?:"(?:js|javascript)"|'(?:js|javascript)')/, "attribute.value", "javascriptTag"],
      ...rules.script
    ]);
    compileState("javascriptTag", [...attrs, [/>/, "delimiter", "javascriptBody"]]);
    compileState("javascriptBody", [
      [/<!\[CDATA\[/, "delimiter.cdata", "javascript"],
      ...rules.body.slice(1)
    ]);
    compileState("javascript", [[/\]\]>/, "delimiter.cdata", "javascriptBody"]]);
    embedded.jpql = jpqlLanguage;
    compileState("root", [[/<(?:[\w.-]+:)?domain(?=[\s/>]|$)/, "tag", "domainTag"], ...rules.root]);
    compileState("domainTag", [...attrs, [/>/, "delimiter", "domainBody"]]);
    compileState("domainBody", [
      [/<!\[CDATA\[/, "delimiter.cdata", "jpql"],
      [/<!--/, "comment", "comment"],
      [/<\/(?:[\w.-]+:)?domain\s*>/, "tag", "root"],
      [/[^<]+/, ""]
    ]);
    compileState("jpql", [[/\]\]>/, "delimiter.cdata", "domainBody"]]);
  }
  var indexes = /* @__PURE__ */ new WeakMap();
  function scan(text, input) {
    let [state, parent] = input.split(":");
    let pos = 0, found = false;
    const marks = [[0, state]];
    while (pos < text.length) {
      if (embedded[state]) {
        const start = pos;
        pos = text.indexOf("]]>", pos);
        if (!found && /\S/.test(text.slice(start, pos < 0 ? text.length : pos))) found = true;
        if (pos < 0) break;
      }
      let matched = false;
      for (const [re, to] of scanners[state]) {
        re.lastIndex = pos;
        if (!re.test(text)) continue;
        if (state === "body" && !to && /\S/.test(text.slice(pos, re.lastIndex))) found = true;
        pos = re.lastIndex;
        matched = true;
        if (to) {
          if (nested.has(to)) parent = state;
          if (to === "back") {
            state = parent;
            parent = "";
          } else state = to;
          marks.push([pos, state]);
        }
        break;
      }
      if (!matched) pos++;
    }
    return { input, end: parent ? state + ":" + parent : state, marks, found };
  }
  function index(model) {
    let idx = indexes.get(model);
    if (!idx) {
      idx = { rows: [], first: 1, last: Infinity, count: 0 };
      indexes.set(model, idx);
    }
    if (!idx.first) return idx;
    const n = model.getLineCount();
    if (idx.rows.length > n) {
      for (const old of idx.rows.splice(n)) if (old?.found) idx.count--;
    }
    for (let i = idx.first - 1; i < n; i++) {
      const input = idx.rows[i - 1]?.end || "root";
      const old = idx.rows[i];
      if (i + 1 > idx.last && old?.input === input) break;
      const row = scan(model.getLineContent(i + 1), input);
      idx.count += Number(row.found) - Number(old?.found || false);
      idx.rows[i] = row;
    }
    idx.first = idx.last = 0;
    return idx;
  }
  function context(model, p) {
    if (model.getLanguageId() === GROOVY_LANG) return "groovy";
    const row = index(model).rows[p.lineNumber - 1];
    let state = "root";
    for (const [offset, s] of row.marks) {
      if (offset >= p.column) break;
      state = s;
    }
    return state;
  }
  function xmlTitle(model) {
    const rows = index(model).rows;
    const has = (language) => rows.some((row) => row.marks.some(([, state]) => state === language));
    return ["XML", has("groovy") && "Groovy", has("javascript") && "JavaScript", has("jpql") && "JPQL"].filter(Boolean).join(" + ");
  }
  var watched = /* @__PURE__ */ new WeakSet();
  function watch(m, model) {
    if (!model || watched.has(model)) return;
    watched.add(model);
    let timer;
    function classify() {
      if (model.isDisposed?.()) return;
      const id = model.getLanguageId();
      if (id !== "xml" && id !== ACTION_XML_LANG) {
        indexes.delete(model);
        return;
      }
      const target = index(model).count ? ACTION_XML_LANG : "xml";
      if (id !== target) m.editor.setModelLanguage(model, target);
    }
    model.onDidChangeContent((e) => {
      if (e.isFlush || !e.changes?.length || e.changes.some((c) => c.range.startLineNumber < recent.get(model)?.line)) recent.delete(model);
      const idx = indexes.get(model);
      if (!idx) return;
      if (e.isFlush || !e.changes?.length) {
        idx.first = 1;
        idx.last = Infinity;
      } else if (e.changes.length === 1 && !idx.first) {
        const { range: r } = e.changes[0];
        const from = r.startLineNumber, removed = r.endLineNumber - from + 1;
        const added = removed + model.getLineCount() - idx.rows.length;
        idx.first = from;
        idx.last = from + added - 1;
        if (added !== removed) {
          const start = from - 1;
          for (let i = start; i < start + removed; i++) if (idx.rows[i].found) idx.count--;
          idx.rows = idx.rows.slice(0, start).concat(new Array(added), idx.rows.slice(start + removed));
        }
      } else {
        for (const { range: r, text } of e.changes) {
          idx.first = Math.min(idx.first || Infinity, r.startLineNumber);
          idx.last = r.startLineNumber !== r.endLineNumber || /[\r\n]/.test(text) ? Infinity : Math.max(idx.last, r.endLineNumber);
        }
      }
      clearTimeout(timer);
      timer = setTimeout(classify, 140);
    });
    model.onDidChangeLanguage?.(classify);
    model.onWillDispose?.(() => clearTimeout(timer));
    classify();
  }
  var GROOVY_SNIPPETS = [
    ["if", "if (${1:condition}) {\n	${2}\n}"],
    ["ife", "if (${1:condition}) {\n	${2}\n} else {\n	${3}\n}"],
    ["for", "for (${1:item} in ${2:collection}) {\n	${3}\n}"],
    ["each", "${1:collection}.each { ${2:item} ->\n	${3}\n}"],
    ["def", "def ${1:name} = ${2:value}"],
    ["closure", "{ ${1:args} ->\n	${2}\n}"],
    ["try", "try {\n	${1}\n} catch (${2:Exception} e) {\n	${3}\n}"],
    ["switch", "switch (${1:value}) {\n	case ${2}:\n		${3}\n		break\n	default:\n		${4}\n}"],
    ["repoFind", "__repo__(#1).find(#2)"],
    ["repoOne", '__repo__(#1).all().filter("self.#2 = ?", #3).fetchOne()'],
    ["repoList", '__repo__(#1).all().filter("self.#2 = ?", #3).fetch(#4)'],
    ["repoCount", "__repo__(#1).all().count()"],
    ["currentUser", "$request.getUser()"],
    ["collect", "#1.collect { #2 -> #0 }"],
    ["findAll", "#1.findAll { #2 -> #0 }"],
    ["guard", "if (!(#1)) return"],
    ["log", 'log.info("#1")'],
    ["query", '$em.createQuery("#1").getResultList()'],
    ["nativeSelect", '$em.createNativeQuery("SELECT #1 FROM #2 WHERE #3 = :param").setParameter("param", #4).getResultList()'],
    ["nativeUpdate", '$em.createNativeQuery("UPDATE #1 SET #2 = :val WHERE #3 = :crit").setParameter("val", #4).setParameter("crit", #5).executeUpdate()'],
    ["find", "$em.find(#1.class, #2)"],
    ["save", "$em.merge(#1)"],
    ["remove", "$em.remove(#1)"],
    ["setValue", '$response.setValue("#1", #2)'],
    ["setAttr", '$response.setAttr("#1", "#2", #3)'],
    ["error", '$response.setError("#1")'],
    ["notify", '$response.setNotify("#1")']
  ];
  var xmlSnippets = [
    ["action-script", '<action-script name="#1">\n	<script language="groovy"><![CDATA[\n		#0\n	]]><\/script>\n</action-script>'],
    ["action-group", '<action-group name="#1">\n	<action name="#2"/>\n</action-group>'],
    ["action-attrs", '<action-attrs name="#1">\n	<attribute name="#2" for="#3" expr="#4"/>\n</action-attrs>'],
    ["action-record", '<action-record name="#1" model="#2">\n	<field name="#3" expr="#4"/>\n</action-record>'],
    ["action-view", '<action-view name="#1" title="#2" model="#3">\n	<view type="grid" name="#4"/>\n	<view type="form" name="#5"/>\n</action-view>'],
    ["action-condition", '<action-condition name="#1">\n	<check field="#2" error="#3"/>\n</action-condition>'],
    ["cdata", "<![CDATA[\n	#0\n]]>"],
    ["context", '<context name="#1" expr="#2"/>'],
    ["attribute", '<attribute name="#1" for="#2" expr="#3"/>']
  ];
  var help = {
    $request: "Requête du script et contexte du formulaire.",
    $response: "Réponse du script envoyée au formulaire.",
    $em: 'Gestionnaire JPA. Nécessite transactional="true" dans un script Axelor.',
    $json: "Dépôt des enregistrements JSON.",
    log: "Journal, si une variable log est définie dans le contexte."
  };
  var methods = {
    $response: [
      ["setValue", '"#1", #2', "Modifie la valeur d’un champ."],
      ["setValues", "#1", "Applique plusieurs valeurs au formulaire."],
      ["setAttr", '"#1", "#2", #3', "Modifie un attribut du champ."],
      ["setError", '"#1"', "Affiche une erreur."],
      ["setInfo", '"#1"', "Affiche une information."],
      ["setNotify", '"#1"', "Affiche une notification."],
      ["setAlert", '"#1"', "Affiche une alerte."],
      ["setReload", "#1", "Demande le rechargement si vrai."],
      ["setColor", '"#1", "#2"', "Définit la couleur du champ."],
      ["setHidden", '"#1", #2', "Masque le champ si vrai."],
      ["setReadonly", '"#1", #2', "Passe le champ en lecture seule si vrai."],
      ["setRequired", '"#1", #2', "Rend le champ obligatoire si vrai."]
    ],
    $request: [
      ["getContext", "", "Renvoie le contexte du formulaire."],
      ["getUser", "", "Renvoie l’utilisateur connecté."],
      ["getModel", "", "Renvoie le nom du modèle."],
      ["getData", "", "Renvoie les données de la requête."],
      ["getAction", "", "Renvoie le nom de l’action."]
    ],
    $em: [
      ["find", "#1.class, #2", "Recherche une entité par classe et identifiant."],
      ["createQuery", '"#1"', "Prépare une requête JPQL."],
      ["createNativeQuery", '"#1"', "Prépare une requête SQL native."],
      ["persist", "#1", "Rend une nouvelle entité persistante."],
      ["merge", "#1", "Renvoie une copie gérée de l’entité."],
      ["remove", "#1", "Supprime une entité gérée."],
      ["flush", "", "Synchronise les modifications avec la base."]
    ]
  };
  var alt = false;
  async function userHover(contents, token) {
    const controller = new AbortController();
    const sub = token?.onCancellationRequested?.(() => controller.abort());
    try {
      const { user } = await api("public/app/info", null, controller.signal);
      if (token?.isCancellationRequested || !alt) return { contents };
      if (!user?.login) throw Error("Aucun utilisateur connecté.");
      const text = [user.name, user.login, user.id].filter((x) => x != null).join(" · ").replace(/[\x60\r\n]/g, " ").slice(0, 200);
      contents.push({ value: "Session Axelor  \n`" + text + "`", isTrusted: false });
    } catch {
      if (alt && !token?.isCancellationRequested) contents.push({ value: "Session indisponible." });
    } finally {
      sub?.dispose();
    }
    return { contents };
  }
  var USER = "com.axelor.auth.db.User";
  var simple = (name) => name.split(".").pop();
  var catalog = /* @__PURE__ */ new Map();
  var ttl = 12e4;
  function clearCatalog() {
    catalog.clear();
  }
  async function api(path, body, signal) {
    const headers = { Accept: "application/json" };
    if (body) {
      const csrf = document.cookie.match(/(?:^|;\s*)CSRF-TOKEN=([^;]*)/)?.[1] || "";
      headers["X-CSRF-Token"] = decodeURIComponent(csrf);
      headers["Content-Type"] = "application/json";
    }
    const timeout = new AbortController();
    const abort = () => timeout.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 12e3);
    try {
      const res = await fetch(new URL("ws/" + path, new URL(".", location.href)), {
        method: body ? "POST" : "GET",
        credentials: "same-origin",
        mode: "same-origin",
        cache: "no-store",
        headers,
        body: body ? JSON.stringify(body) : void 0,
        signal: timeout.signal
      });
      if (res.status === 401 || res.status === 403) clearCatalog();
      if (res.status === 403) throw Error("Accès refusé par Axelor.");
      if (res.status === 401 || !res.headers.get("content-type")?.includes("json"))
        throw Error("Session indisponible. Reconnectez-vous à Axelor.");
      if (!res.ok) throw Error("Erreur Axelor (" + res.status + ").");
      const j = await res.json();
      if (path !== "public/app/info" && j.status !== 0) throw Error("Axelor a refusé la demande.");
      return j;
    } catch (e) {
      if (e.name === "AbortError") throw Error("Délai dépassé ou demande annulée.");
      if (e instanceof TypeError || e instanceof SyntaxError) throw Error("Réponse Axelor indisponible.");
      throw e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  function cached(key, load) {
    const old = catalog.get(key);
    if (old?.until > Date.now()) return old.promise;
    const entry = { until: Date.now() + ttl };
    entry.promise = load().catch((e) => {
      if (catalog.get(key) === entry) catalog.delete(key);
      throw e;
    });
    if (catalog.size >= 80) catalog.delete(catalog.keys().next().value);
    catalog.set(key, entry);
    return entry.promise;
  }
  function models() {
    return cached("models", async () => {
      const { data } = await api("meta/models");
      if (!Array.isArray(data)) throw Error("Catalogue des modèles indisponible.");
      return [...new Set(data.filter((n) => typeof n === "string" && /^(?:[A-Za-z_]\w*\.)+[A-Za-z_]\w*$/.test(n)))];
    });
  }
  function resolveModel(names, raw) {
    const name = raw.replace(/\.class$/, "");
    if (names.includes(name)) return name;
    const matches = names.filter((n) => simple(n) === name);
    return matches.length === 1 ? matches[0] : null;
  }
  async function fields(name) {
    const names = await models();
    const model = resolveModel(names, name);
    if (!model) return [];
    return cached(model, async () => {
      const { data } = await api("meta/fields/" + encodeURIComponent(model));
      if (!Array.isArray(data?.fields)) throw Error("Champs indisponibles pour ce modèle.");
      return data.fields.filter((f) => f && typeof f.name === "string" && /^[a-zA-Z_]\w*$/.test(f.name) && !f.password && !f.encrypted && !f.hidden && !f.sensitive && !/password|passwd|secret|token|apikey|privatekey|credential|salt|authentication/i.test(f.name.replaceAll("_", ""))).map((f) => ({
        name: f.name,
        type: String(f.type || "").toUpperCase().replace(/[- ]/g, "_"),
        label: String(f.title || f.name),
        target: typeof f.target === "string" ? f.target : null,
        options: Array.isArray(f.selectionList) ? f.selectionList.filter((o) => o && o.value != null).map((o) => ({ value: o.value, title: String(o.title || o.value) })) : [],
        protected: !!(f.readonly || f.readOnly || f.virtual || f.transient || f.name === "id" || f.name === "version"),
        virtual: !!(f.virtual || f.transient),
        primary: !!f.nameColumn,
        large: !!(f.large || f.json || f.virtual)
      }));
    });
  }
  async function previewFields(name) {
    return (await fields(name)).filter((f) => f.name !== "id" && !f.large && !f.target && /^(STRING|BOOLEAN|INTEGER|LONG|DOUBLE|DECIMAL|DATE|TIME|DATETIME|ENUM)$/.test(f.type));
  }
  async function previewRows(name, key, raw = "", offset = 0, signal) {
    if (!(await models()).includes(name) || key && !(await previewFields(name)).some((f) => f.name === key)) {
      throw Error("Modèle ou champ inaccessible.");
    }
    const names = key ? ["id", key] : ["id"];
    const data = raw ? { _domain: "self.id = :axpId", _domainContext: { axpId: Number(raw) } } : {};
    const result = await api("rest/" + encodeURIComponent(name) + "/search", {
      fields: names,
      limit: raw ? 1 : 10,
      offset,
      sortBy: ["id"],
      data
    }, signal);
    if (!Array.isArray(result.data ?? [])) throw Error("Format de résultat inattendu.");
    const rows = (result.data || []).slice(0, 10).filter((r) => r && (!raw || String(r.id) === raw));
    const scalar = (value) => ["number", "string", "boolean"].includes(typeof value) ? String(value).slice(0, 240) : "–";
    return { names, total: result.total, rows: rows.map((r) => names.map((k) => scalar(r[k]))) };
  }
  var variables = {
    __user__: "Utilisateur connecté. Dans un action-script, utilisez $request.getUser().",
    __id__: "Identifiant courant, si le contexte le fournit.",
    __ids__: "Identifiants sélectionnés dans le contexte.",
    __this__: "Enregistrement du formulaire avec les modifications en cours.",
    __self__: "Référence persistante de l’enregistrement courant, si disponible.",
    __parent__: "Contexte du formulaire parent.",
    __ref__: "Première référence du contexte de recherche, si disponible.",
    __date__: "Date locale du serveur (LocalDate).",
    __time__: "Date et heure locales du serveur (LocalDateTime).",
    __datetime__: "Date et heure avec fuseau (ZonedDateTime).",
    __config__: "Configuration accessible dans ce contexte."
  };
  var repoHint = "Dépôt JPA du modèle. Utilisez find(id) pour un enregistrement ou all() pour préparer une requête.";
  var previewHint = "Ouvrez « Aperçu des données » dans la barre pour consulter les valeurs autorisées.";
  var USER_PATH = /(?:__user__|\$request\??\.getUser\s*\(\s*\)|\$request\??\.user)((?:\??\.\w+)*)\??\.(\w*)$/;
  function preceding(model, p, left) {
    let tail = left.slice(-1200);
    if (!tail.includes("__repo__") && !USER_PATH.test(tail)) {
      for (let i = p.lineNumber - 1; i >= Math.max(1, p.lineNumber - 8) && tail.length < 1200; i--) {
        const prev = model.getLineContent(i).slice(-1200);
        if (!prev.includes("__repo__") && /[;{}]\s*$/.test(prev)) break;
        tail = prev + "\n" + tail;
        if (tail.includes("__repo__")) break;
      }
    }
    return tail.slice(-1200);
  }
  function repository(tail) {
    const from = tail.lastIndexOf("__repo__");
    if (from < 0) return null;
    return tail.slice(from).match(/^__repo__\s*\(\s*([\w.]+)\s*\)([\s\S]*)$/);
  }
  var contexts = /* @__PURE__ */ new WeakMap();
  var recent = /* @__PURE__ */ new WeakMap();
  function beforeCursor(model, p, left) {
    let entry = recent.get(model);
    if (!entry || entry.line !== p.lineNumber) {
      const lines = [];
      let size = 0;
      for (let i = p.lineNumber - 1; i >= Math.max(1, p.lineNumber - 250) && size < 32768; i--) {
        const part = model.getLineContent(i).slice(-32768);
        lines.push(part);
        size += part.length + 1;
      }
      entry = { line: p.lineNumber, text: lines.length ? lines.reverse().join("\n") + "\n" : "" };
      recent.set(model, entry);
    }
    return (entry.text + left).slice(-32768);
  }
  var repositories = [
    ["find", "Long id", "T", "Recherche par identifiant. Renvoie null si la fiche est absente."],
    ["findByIds", "List<Long> ids", "List<T>", "Recherche plusieurs fiches par leurs identifiants."],
    ["all", "", "Query<T>", "Prépare une requête sur ce modèle."],
    ["create", "Map valeurs", "T", "Construit une fiche à partir des valeurs fournies."],
    ["copy", "T fiche, boolean profond", "T", "Copie la fiche. Le second argument active la copie profonde."],
    ["save", "T fiche", "T", "Enregistre la fiche si le script est exécuté."],
    ["merge", "T fiche", "T", "Fusionne les changements et renvoie la fiche gérée."],
    ["persist", "T fiche", "void", "Rend une nouvelle fiche persistante."],
    ["refresh", "T fiche", "void", "Recharge la fiche et écrase ses modifications locales."],
    ["flush", "", "void", "Synchronise les modifications en attente avec la base."],
    ["remove", "T fiche", "void", "Supprime cette fiche si le script est exécuté."]
  ];
  var queries = [
    ["filter", "String condition, Object... valeurs", "Query<T>", "Filtre paramétré sur les champs de self.", 'filter("self.#1 = ?", #2)'],
    ["order", "String tri", "Query<T>", "Trie par champ. Préfixez le nom par - pour inverser le tri.", 'order("#1")'],
    ["bind", "String nom, Object valeur", "Query<T>", "Affecte un paramètre nommé du filtre.", 'bind("#1", #2)'],
    ["select", "String... champs", "Selector", "Choisit les colonnes à lire.", 'select("#1")'],
    ["fetchOne", "[int décalage]", "T", "Renvoie le premier résultat ou null.", "fetchOne()"],
    ["fetch", "[int limite, int décalage]", "List<T>", "Lit les résultats avec une limite et un décalage facultatifs.", "fetch(#1)"],
    ["fetchStream", "[int limite]", "Stream<T>", "Ouvre un flux de résultats à fermer après utilisation."],
    ["count", "", "long", "Compte les résultats."],
    ["update", "String champ, Object valeur", "int", "Modifie les fiches ciblées et renvoie le nombre de fiches affectées.", 'update("#1", #2)'],
    ["readOnly", "", "Query<T>", "Active la lecture seule pour les résultats."],
    ["cacheable", "", "Query<T>", "Autorise la mise en cache des résultats."],
    ["autoFlush", "boolean actif", "Query<T>", "Règle la synchronisation automatique avant lecture."],
    ["translate", "[boolean actif]", "Query<T>", "Active ou désactive la traduction des résultats.", "translate()"]
  ];
  var collections = [
    ["size", "", "int", "Compte les éléments."],
    ["isEmpty", "", "boolean", "Teste si la collection est vide."],
    ["contains", "T élément", "boolean", "Teste la présence de cet élément."],
    ["first", "", "T", "Lit le premier élément. La collection doit être non vide."],
    ["last", "", "T", "Lit le dernier élément. La collection doit être non vide."],
    ["each", "Closure traitement", "C", "Parcourt les éléments et renvoie la collection initiale.", "each { #1 -> #2 }"],
    ["eachWithIndex", "Closure traitement", "C", "Parcourt les éléments avec leur indice.", "eachWithIndex { #1, #2 -> #3 }"],
    ["collect", "Closure transformation", "List<?>", "Transforme chaque élément.", "collect { #1 -> #2 }"],
    ["find", "Closure condition", "T", "Cherche le premier élément correspondant ou renvoie null.", "find { #1 -> #2 }"],
    ["findAll", "Closure condition", "C", "Garde les éléments qui vérifient la condition.", "findAll { #1 -> #2 }"],
    ["any", "Closure condition", "boolean", "Teste si au moins un élément convient.", "any { #1 -> #2 }"],
    ["every", "Closure condition", "boolean", "Teste si tous les éléments conviennent.", "every { #1 -> #2 }"]
  ];
  var lists = [...collections, ["get", "int indice", "T", "Lit un élément par son indice à partir de zéro."]];
  var numeric = [
    ["intValue", "", "int", "Convertit en entier."],
    ["longValue", "", "long", "Convertit en entier long."],
    ["doubleValue", "", "double", "Convertit en nombre à virgule flottante."],
    ["abs", "", "T", "Renvoie la valeur absolue."]
  ];
  var dates = [
    ["getYear", "", "int", "Lit l’année."],
    ["getMonthValue", "", "int", "Lit le mois de 1 à 12."],
    ["getDayOfMonth", "", "int", "Lit le jour du mois."],
    ["getDayOfWeek", "", "DayOfWeek", "Lit le jour de la semaine."],
    ...["Days", "Months", "Years"].flatMap((unit, i) => ["plus", "minus"].map((op, j) => [op + unit, "long nombre", "T", (j ? "Retire" : "Ajoute") + " un nombre de " + ["jours", "mois", "années"][i] + "."])),
    ["isBefore", "T autre", "boolean", "Teste si cette date précède l’autre."],
    ["isAfter", "T autre", "boolean", "Teste si cette date suit l’autre."],
    ["format", "DateTimeFormatter format", "String", "Formate la date."]
  ];
  var times = [
    ["plusHours", "long heures", "T", "Ajoute des heures."],
    ["plusMinutes", "long minutes", "T", "Ajoute des minutes."],
    ["getHour", "", "int", "Lit l’heure."],
    ["getMinute", "", "int", "Lit les minutes."]
  ];
  var dateTimes = [...dates, ...times, ["toLocalDate", "", "LocalDate", "Extrait la date."], ["toLocalTime", "", "LocalTime", "Extrait l’heure."]];
  var scalars = new Map(Object.entries({
    String: [
      ["trim", "", "String", "Retire les espaces aux extrémités."],
      ["toUpperCase", "", "String", "Convertit en majuscules."],
      ["toLowerCase", "", "String", "Convertit en minuscules."],
      ["length", "", "int", "Compte les unités de texte UTF-16."],
      ["isEmpty", "", "boolean", "Teste si le texte est vide."],
      ["isBlank", "", "boolean", "Teste si le texte est vide ou ne contient que des espaces."],
      ["contains", "CharSequence texte", "boolean", "Recherche un fragment."],
      ["startsWith", "String préfixe", "boolean", "Teste le début du texte."],
      ["endsWith", "String suffixe", "boolean", "Teste la fin du texte."],
      ["substring", "int début, int fin", "String", "Extrait le texte entre ces indices, fin exclue."],
      ["replace", "String ancien, String nouveau", "String", "Remplace les occurrences du texte."],
      ["equalsIgnoreCase", "String autre", "boolean", "Compare sans tenir compte de la casse."]
    ],
    BigDecimal: [
      ...numeric,
      ["add", "BigDecimal valeur", "BigDecimal", "Additionne deux nombres."],
      ["subtract", "BigDecimal valeur", "BigDecimal", "Soustrait la valeur."],
      ["multiply", "BigDecimal facteur", "BigDecimal", "Multiplie par le facteur."],
      ["divide", "BigDecimal diviseur, int échelle, RoundingMode arrondi", "BigDecimal", "Divise avec une précision et un arrondi explicites."],
      ["setScale", "int échelle, RoundingMode arrondi", "BigDecimal", "Règle le nombre de décimales."],
      ["compareTo", "BigDecimal autre", "int", "Renvoie un entier négatif, nul ou positif selon la comparaison."],
      ["toPlainString", "", "String", "Écrit le nombre sans exposant."]
    ],
    Integer: numeric,
    Long: numeric,
    Double: numeric,
    Float: numeric,
    BigInteger: numeric,
    Boolean: [["booleanValue", "", "boolean", "Lit le booléen."]],
    LocalDate: dates,
    LocalTime: times,
    LocalDateTime: dateTimes,
    ZonedDateTime: dateTimes
  }));
  var common = [
    ["toString", "", "String", "Renvoie une représentation textuelle."],
    ["equals", "Object autre", "boolean", "Teste l’égalité avec un autre objet."]
  ];
  var fieldTypes = {
    STRING: "String",
    TEXT: "String",
    LONG: "Long",
    INTEGER: "Integer",
    DOUBLE: "Double",
    DECIMAL: "BigDecimal",
    BOOLEAN: "Boolean",
    DATE: "LocalDate",
    TIME: "LocalTime",
    DATETIME: "LocalDateTime"
  };
  var boxed = { int: "Integer", long: "Long", double: "Double", boolean: "Boolean", float: "Float" };
  var upperFirst = (s) => s[0].toUpperCase() + s.slice(1);
  var isMany = (f) => /_TO_MANY$/.test(f.type);
  function fieldType(f) {
    if (!f.target) return fieldTypes[f.type] || f.type || "Object";
    const name = simple(f.target);
    return isMany(f) ? (f.type === "MANY_TO_MANY" ? "Set" : "List") + "<" + name + ">" : name;
  }
  function analyse(source, chosen) {
    let env = /* @__PURE__ */ new Map(), current = chosen;
    const blocks = [], calls = [];
    let line = [], quote = null, comment = false;
    const type = (kind, name) => name ? { kind, name, path: [] } : null;
    const classOf = (args) => {
      const name = args.filter((x) => typeof x === "string").join("").replace(/\.class$/, "");
      return /^(?:[a-zA-Z_]\w*\.)*[A-Z]\w*$/.test(name) ? name : "";
    };
    function element(t) {
      if (t?.kind === "list" || t?.kind === "set" || t?.path?.length) return { ...t, path: [...t.path, { index: true }] };
      return null;
    }
    function infer(parts) {
      let i = 0;
      for (let n = 0; n < parts.length; n++) {
        if (["=", ",", "return", "->", "in", ";", ":"].includes(parts[n])) i = n + 1;
      }
      const root = parts[i++], args = parts[i]?.args;
      let t = env.get(root);
      if (root?.literal != null) t = type("record", "String");
      else if (root === "new" && /^[A-Z]\w*$/.test(parts[i]) && parts[i + 1]?.args) {
        t = type("record", parts[i]);
        i += 2;
      } else if (root === "__repo__" && args) {
        t = type("repo", classOf(args));
        i++;
      } else if (root === "__user__") t = type("record", USER);
      else if (["__this__", "__self__", "self"].includes(root)) t = type("record", current);
      else if (root === "$request") t = type("request", USER);
      else if (root === "$em") t = type("em", USER);
      else if (root === "Query" || root === "JPA") t = type("factory", USER);
      else if (root === "context") t = type("context", current || "?");
      while (t && i < parts.length) {
        if (t.path.length >= 48) return null;
        const dot2 = parts[i++];
        if (dot2?.index) {
          t = element(t);
          continue;
        }
        if (dot2 !== ".") return null;
        const key = parts[i++], call = parts[i]?.args;
        if (call) i++;
        if (t.kind === "request") {
          if (["getUser", "user"].includes(key)) t = type("record", USER);
          else if (["getContext", "context"].includes(key)) t = type("context", current || "?");
          else return null;
        } else if (t.kind === "context" && key === "asType" && call) {
          t = type("record", classOf(call));
        } else if (t.kind === "factory" && ["of", "all"].includes(key) && call) {
          t = type("query", classOf(call));
        } else if (t.kind === "em" && key === "find" && call) {
          t = type("record", classOf(call.slice(0, call.indexOf(","))));
        } else if (t.kind === "repo" && call) {
          const returns = repositories.find((row) => row[0] === key)?.[2];
          if (!returns || returns === "void") return null;
          t = { ...t, kind: returns === "Query<T>" ? "query" : returns === "List<T>" ? "list" : "record" };
        } else if (t.kind === "query" && call) {
          if (key === "filter") t = { ...t, filter: call[0]?.literal || "" };
          else if (key === "bind") t = { ...t, bound: [...t.bound || [], call[0]?.literal] };
          else if (key === "fetchOne") t = { ...t, kind: "record" };
          else if (key === "fetch") t = { ...t, kind: "list" };
          else if (key === "select") t = { ...t, kind: "selector" };
          else if (key === "count" || key === "update") t = type("record", key === "count" ? "Long" : "Integer");
          else if (!["order", "readOnly", "cacheable", "translate", "autoFlush"].includes(key)) return null;
        } else if (["record", "context", "list", "set"].includes(t.kind) && typeof key === "string") {
          t = { ...t, path: [...t.path, call ? { method: key, empty: !call.length } : key] };
        } else return null;
      }
      return t;
    }
    function assign() {
      const eq = line.indexOf("=");
      const n = eq < 0 ? line.length : eq;
      const variable = line[n - 1];
      let declared = null;
      if (typeof variable === "string" && /^[a-zA-Z_$][\w$]*$/.test(variable)) {
        if (n === 2 && typeof line[0] === "string" && (/^[A-Z]\w*$/.test(line[0]) || Object.hasOwn(boxed, line[0])))
          declared = type("record", boxed[line[0]] || line[0]);
        else if (n === 5 && ["List", "Set"].includes(line[0]) && line[1] === "<" && line[3] === ">" && typeof line[2] === "string")
          declared = type(line[0].toLowerCase(), line[2]);
      }
      if (eq < 0 && declared) env.set(variable, declared);
      else if (eq > 0 && typeof variable === "string") {
        const rhs = line.slice(eq + 1);
        const t = declared && scalars.has(declared.name) && declared.kind === "record" ? declared : infer(rhs) || declared;
        if (t && !chosen && rhs[0] === "$request" && rhs.includes("asType") && t.kind === "record" && !t.path.length) current = t.name;
        env.set(variable, t);
      } else if (env.get(line[0])?.kind === "query") {
        const t = infer(line);
        if (t?.kind === "query") env.set(line[0], t);
      }
      line = [];
    }
    function enter() {
      let item, key = "it";
      const loop = line.at(-1)?.args;
      if (line[0] === "for" && loop && loop.includes("in")) {
        const n = loop.indexOf("in");
        key = loop[n - 1];
        item = element(infer(loop.slice(n + 1)));
      } else if (["each", "eachWithIndex", "collect", "findAll", "find", "any", "every"].includes(line.at(-1))) {
        item = element(infer(line.slice(0, -2)));
      }
      blocks.push({ env, current, item, head: line });
      env = new Map(env);
      if (item) env.set(key, item);
      line = [];
    }
    for (let i = 0; i < source.length; ) {
      const c = source[i], pair = source.slice(i, i + 2);
      if (pair === "//" || pair === "/*") {
        const end = source.indexOf(pair === "//" ? "\n" : "*/", i + 2);
        if (end < 0) {
          comment = true;
          break;
        }
        i = pair === "//" ? end : end + 2;
        continue;
      }
      if (c === "'" || c === '"') {
        const delim = source.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
        i += delim.length;
        const from = i;
        while (i < source.length && !source.startsWith(delim, i)) i += source[i] === "\\" ? 2 : 1;
        const literal = source.slice(from, i);
        if (i >= source.length) {
          quote = literal;
          break;
        }
        line.push({ literal });
        i += delim.length;
        continue;
      }
      if (c === "(" || c === "[") {
        calls.push({ head: line, bracket: c });
        line = [];
        i++;
        continue;
      }
      if (c === ")" || c === "]") {
        const group = calls.pop();
        if (group) {
          const args = line;
          line = group.head;
          line.push(group.bracket === "(" ? { args } : { index: args });
        }
        i++;
        continue;
      }
      if (c === "{") {
        enter();
        i++;
        continue;
      }
      if (c === "}") {
        const scope = blocks.pop();
        if (scope) {
          env = scope.env;
          current = scope.current;
        }
        line = scope?.item && scope.head[0] !== "for" ? [...scope.head, { args: ["closure"] }] : [];
        i++;
        continue;
      }
      if (pair === "->") {
        const scope = blocks.at(-1);
        if (scope) {
          env = new Map(scope.env);
          const key = line[line.includes(",") ? line.indexOf(",") - 1 : line.length - 1];
          if (key) env.set(key, scope.item);
        }
        line = [];
        i += 2;
        continue;
      }
      if (c === ";" || c === "\n") {
        if (!calls.length && line.length && (c === ";" || ![".", "="].includes(line.at(-1)) && !/^\s*\??\./.test(source.slice(i + 1, i + 130)))) assign();
        i++;
        continue;
      }
      if (/\s/.test(c)) {
        i++;
        continue;
      }
      if (pair === "?." || pair === "*.") {
        line.push(".");
        i += 2;
        continue;
      }
      if (/[\w$]/.test(c)) {
        const start = i++;
        while (i < source.length && /[\w$]/.test(source[i])) i++;
        line.push(source.slice(start, i));
      } else {
        line.push(c);
        i++;
      }
    }
    const head = calls.at(-1)?.head || [];
    const dot = line.at(-1) === "." ? line.length - 1 : line.length - 2;
    return {
      quote,
      comment,
      current,
      env,
      method: head.at(-1),
      owner: head.at(-3),
      arg: line.filter((v) => v === ",").length,
      first: line[0]?.literal,
      receiver: head.at(-2) === "." ? infer(head.slice(0, -2)) : null,
      target: line[dot] === "." ? infer(line.slice(0, dot)) : null
    };
  }
  function xmlScope(source, model, p) {
    const stack = [];
    const tags = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<(\/?)([\w:.-]+)((?:[^<>"']|"[^"]*"|'[^']*')*)(?:"([^"]*)$|'([^']*)$|(>)|$)/g;
    for (const match of source.matchAll(tags)) {
      if (!match[2]) continue;
      const name = match[2].split(":").pop().toLowerCase();
      if (match[1]) {
        const i = stack.map((t) => t.name).lastIndexOf(name);
        if (i >= 0) stack.length = i;
        continue;
      }
      const attrs2 = /* @__PURE__ */ Object.create(null);
      let text = match[3];
      if (!match[6] && (match[4] != null || match[5] != null)) {
        const quote = match[4] != null ? '"' : "'";
        let rest = model.getLineContent(p.lineNumber).slice(p.column - 1);
        for (let n = p.lineNumber + 1; n <= Math.min(model.getLineCount(), p.lineNumber + 12) && !/[<>]/.test(rest); n++)
          rest += "\n" + model.getLineContent(n);
        const end = rest.indexOf(quote);
        if (end >= 0 && !rest.slice(0, end).includes("<"))
          text += '"" ' + rest.slice(end + 1).split(/[<>]/, 1)[0];
      }
      for (const a of text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs2[a[1]] = a[2] ?? a[3];
      if (!match[6]) {
        const attr = match[3].match(/([\w:.-]+)\s*=\s*$/)?.[1];
        return { stack, name, attrs: attrs2, attr, value: match[4] ?? match[5] ?? "" };
      }
      if (!/\/\s*$/.test(match[3])) stack.push({ name, attrs: attrs2 });
    }
    return { stack, name: stack.at(-1)?.name, attrs: stack.at(-1)?.attrs || {} };
  }
  var ATTRS = {
    hidden: "Masquer le champ",
    readonly: "Lecture seule",
    required: "Champ obligatoire",
    title: "Libellé",
    domain: "Filtre de relation",
    color: "Couleur",
    "value:set": "Définir la valeur",
    "value:add": "Ajouter un élément",
    "value:del": "Retirer un élément"
  };
  var pathEnd = /^((?:[a-zA-Z_]\w*(?:\[\])?\.)*)(\w*)$/;
  function filterPath(text) {
    const clean = text.replace(/'(?:''|[^'])*(?:'|$)/g, "#");
    return clean.match(/(?<![\w$.])self\.((?:[a-zA-Z_]\w*(?:\[\])?\.)*)(\w*)$/);
  }
  function parameters(t) {
    const clean = (t.filter || "").replace(/'(?:''|[^'])*(?:'|$)/g, " ");
    return [...new Set([...clean.matchAll(/(?<!:):([A-Za-z_]\w*)/g)].map((m) => m[1]))].filter((k) => !t.bound?.includes(k));
  }
  async function pathFields(type, trail, token, query = false) {
    if (!type?.name || type.name === "?") return [];
    let list = await fields(type.name);
    const path = [...type.path || [], ...trail.split(".").filter(Boolean)];
    for (const step of path) {
      if (token?.isCancellationRequested) return [];
      const field = list.find((f) => f.name === step.replace(/\[\]$/, ""));
      if (!field?.target) return [];
      if (/_TO_MANY$/.test(field.type) && !query) return [];
      list = await fields(field.target);
    }
    return list;
  }
  function details(f) {
    return [f.label, f.type, f.target, f.options?.length ? f.options.slice(0, 6).map((o) => o.value + " = " + o.title).join(", ") + (f.options.length > 6 ? "…" : "") : ""].filter(Boolean).join(" · ");
  }
  async function metaNames(views, prefix, owner, viewType, stale) {
    if (!/^[\w.-]{0,150}$/.test(prefix)) return [];
    const ref = views ? "MetaView" : "MetaAction";
    const model = views && owner ? resolveModel(await models(), owner) : null;
    const type = views && /^[a-z-]+$/.test(viewType || "") ? viewType : null;
    const q = prefix.toLowerCase();
    const key = JSON.stringify([ref, model, type, q]);
    if (!catalog.has(key)) await new Promise((resolve) => setTimeout(resolve, 150));
    if (stale()) return [];
    return cached(key, async () => {
      const tests = [], args = {};
      if (q) {
        tests.push("LOWER(self.name) LIKE :prefix");
        args.prefix = q + "%";
      }
      if (views) {
        tests.push("COALESCE(self.extension, FALSE) = FALSE", "COALESCE(self.computed, FALSE) = FALSE");
        if (model) {
          tests.push("self.model = :modelName");
          args.modelName = model;
        }
        if (type) {
          tests.push("self.type = :viewType");
          args.viewType = type;
        }
      }
      const { data } = await api("rest/com.axelor.meta.db." + ref + "/search", {
        fields: ["name", "type", "module", "model"],
        sortBy: ["name"],
        limit: 80,
        offset: 0,
        data: tests.length ? { _domain: tests.join(" AND "), _domainContext: args } : {}
      });
      const names = /* @__PURE__ */ new Map();
      for (const r of data || []) {
        if (typeof r.name !== "string" || !/^[\w.-]+$/.test(r.name) || !r.name.toLowerCase().startsWith(q)) continue;
        if (!names.has(r.name)) names.set(r.name, [r.type, r.module, r.model].filter(Boolean).join(" · "));
      }
      return [...names];
    });
  }
  function cursorRepo(ed) {
    const model = ed.getModel(), p = ed.getPosition?.();
    if (!p || !model) return "";
    const line = model.getLineContent(p.lineNumber);
    if (/__user__|\$request\??\.(?:getUser|user)/.test(line) && !line.includes("__repo__")) return "";
    const match = repository(preceding(model, p, line));
    return match && !/\n\s*[^.\s?]/.test(match[2]) ? match[1] : "";
  }
  function createProvider(L, bridge = false, domainPath2) {
    const K = L.CompletionItemKind;
    function snippet(label, body, detail, kind = K.Snippet) {
      return {
        label,
        kind,
        detail,
        insertText: body.replace(/\$(?=[a-zA-Z_])/g, "\\$").replace(/#(\d+)/g, (_, n) => "$" + n),
        insertTextRules: L.CompletionItemInsertTextRule.InsertAsSnippet
      };
    }
    const xml = xmlSnippets.map(([k, v]) => snippet(k, v, "Extrait XML Axelor"));
    const groovy = [
      ...GROOVY_SNIPPETS.map(([k, v]) => snippet(k, v, v.startsWith("$em") ? help.$em : "Extrait Groovy")),
      ...Object.entries(help).map(([label, detail]) => ({ label, detail, kind: K.Variable, insertText: label })),
      ...[...GROOVY_KEYWORDS, ...GROOVY_LITERALS, ...GROOVY_TYPES].map((label) => ({ label, kind: K.Keyword, insertText: label }))
    ];
    const member = {};
    for (const [k, rows] of Object.entries(methods)) {
      member[k] = rows.map(([name, args, desc]) => snippet(name, name + "(" + args + ")", desc + (k === "$em" ? " " + help.$em : ""), K.Method));
    }
    const fieldItem = (f) => ({ label: f.name, kind: K.Field, insertText: f.name, detail: details(f) });
    const triggers = /* @__PURE__ */ new Set(["order", "filter", "select", "bind", "update", "setAttr", "setValue", "setHidden", "setRequired", "setReadonly", "setColor"]);
    const suggest = { id: "editor.action.triggerSuggest", title: "Proposer des champs" };
    for (const item of member.$response) if (triggers.has(item.label)) item.command = suggest;
    function methodItem([name, params, returns, help2, body], type, container = "") {
      const expand = (s) => s.replace(/\bT\b/g, type).replace(/\bC\b/g, container);
      const args = params ? params.split(",").map((_, i) => "#" + (i + 1)).join(", ") : "";
      const detail = name + "(" + expand(params) + ") → " + expand(returns);
      const item = snippet(name, body || name + "(" + args + ")", detail, K.Method);
      item.documentation = help2;
      if (triggers.has(name)) item.command = suggest;
      return item;
    }
    async function membersFor(target, stale) {
      let { kind, name } = target;
      if (!name || name === "?" || target.path.length > 48) return [];
      if (kind === "repo" || kind === "query" || kind === "selector") {
        const rows = kind === "repo" ? repositories : kind === "selector" ? [["fetch", "int limite, int décalage", "List<Map>", "Lit les colonnes sélectionnées avec une limite et un décalage."]] : queries;
        return rows.filter((r) => r[0] !== "filter" || target.filter == null).map((r) => methodItem(r, simple(name)));
      }
      for (let i = 0; i <= target.path.length; i++) {
        if (stale()) return [];
        const step = target.path[i], many = kind === "list" || kind === "set";
        const element = simple(name), container = (kind === "set" ? "Set" : "List") + "<" + element + ">";
        const rows = many ? kind === "list" ? lists : collections : scalars.get(name);
        if (step?.index) {
          if (!many) return [];
          kind = "record";
          continue;
        }
        if (step?.method) {
          const method = rows?.find((r) => r[0] === step.method) || common.find((r) => r[0] === step.method);
          if (method) {
            const result = method[2];
            if (result === "C") continue;
            if (result === "T") {
              kind = "record";
              continue;
            }
            if (result === "List<?>") {
              kind = "list";
              name = "?";
              continue;
            }
            name = boxed[result] || result;
            if (!scalars.has(name)) return [];
            kind = "record";
            continue;
          }
        }
        if (rows) {
          if (step) return [];
          return [...rows, ...common].map((row) => methodItem(row, element, container));
        }
        if (name === "?" || stale()) return [];
        const list = await fields(name);
        if (!list.length || stale()) return [];
        if (step) {
          const f = step.method ? list.find((f2) => step.empty && !f2.virtual && step.method === "get" + upperFirst(f2.name)) : list.find((f2) => f2.name === step);
          if (!f) return [];
          name = f.target || fieldTypes[f.type];
          if (!name) return [];
          kind = isMany(f) ? f.type === "MANY_TO_MANY" ? "set" : "list" : "record";
          continue;
        }
        const items = list.map(fieldItem);
        if (kind === "context") return items;
        for (const f of list) {
          if (f.virtual) continue;
          const suffix = upperFirst(f.name), value = fieldType(f);
          items.push(methodItem(["get" + suffix, "", value, "Lit le champ « " + f.label + " » de " + element + "."], element));
          if (!f.protected) items.push(methodItem([
            "set" + suffix,
            value + " " + f.name,
            "void",
            "Affecte le champ « " + f.label + " » de " + element + " en mémoire."
          ], element));
        }
        return items.concat(common.map((row) => methodItem(row, element)));
      }
      return [];
    }
    const repoItem = {
      ...snippet("__repo__", "__repo__(#1)#0", repoHint, K.Function),
      command: { id: "editor.action.triggerSuggest", title: "Choisir le modèle" }
    };
    function special(script) {
      const items = script ? [
        {
          label: "__user__ → $request.getUser()",
          filterText: "__user__",
          insertText: "$request.getUser()",
          kind: K.Variable,
          detail: variables.__user__
        }
      ] : Object.entries(variables).map(([label, detail]) => ({ label, kind: K.Variable, insertText: label, detail }));
      return [repoItem, ...items];
    }
    const attrItems = Object.entries(ATTRS).map(([label, detail]) => ({
      label,
      detail,
      insertText: label,
      kind: K.Property
    }));
    const responseFields = /* @__PURE__ */ new Set(["setValue", "setAttr", "setHidden", "setRequired", "setReadonly", "setColor"]);
    const empty = { suggestions: [] };
    const provider = {
      triggerCharacters: [".", "$", "<", "(", "_", '"', "'", "-", ",", ":"],
      provideCompletionItems(model, p, ctx, token) {
        const xmlState = context(model, p), line = model.getLineContent(p.lineNumber);
        const mode = xmlState === "domainBody" ? "root" : xmlState;
        const left = line.slice(0, p.column - 1), word = left.match(/\$?\w*$/)[0];
        const version = model.getVersionId?.();
        const stale = () => token?.isCancellationRequested || model.isDisposed?.() || version !== model.getVersionId?.();
        function result(items, prefix = "", extra = 0, incomplete = false) {
          if (stale() || prefix.length >= p.column) return empty;
          const range = {
            startLineNumber: p.lineNumber,
            endLineNumber: p.lineNumber,
            startColumn: p.column - prefix.length,
            endColumn: p.column + extra
          };
          return { incomplete, suggestions: items.map((item) => ({ ...item, range })) };
        }
        const safe = (fn) => fn().catch(() => empty);
        const modelNames = (prefix) => safe(async () => {
          const qualified = prefix.includes(".");
          return result((await models()).map((n) => ({
            label: qualified ? n : simple(n),
            filterText: qualified ? n : simple(n),
            insertText: n,
            kind: K.Class,
            detail: n
          })), prefix);
        });
        const paths2 = (type, match, kind = "field") => safe(async () => {
          if (!match || !type || kind === "update" && match[1]) return empty;
          const list = await pathFields(type, match[1], token, ["filter", "order", "select"].includes(kind));
          const usable = list.filter((f) => {
            if (kind === "update") return !f.protected && !/_TO_MANY$/.test(f.type);
            if (kind === "order" || kind === "select") return f.type !== "BINARY" && !f.virtual;
            return true;
          });
          return result(usable.map(fieldItem), match[2]);
        });
        const path = (type, text, kind) => paths2(type, text.match(pathEnd), kind);
        const picked = contexts.get(model);
        if (mode === "jpql" && domainPath2) {
          const source2 = beforeCursor(model, p, left);
          const scope = xmlScope(source2, model, p);
          const parent = [...scope.stack].reverse().find((t2) => t2.attrs.model);
          const ref = domainPath2(source2, parent?.attrs.model || picked);
          return ref ? path(ref.type, ref.trail + ref.prefix, "filter") : empty;
        }
        const script = mode === "groovy" && model.getLanguageId() !== GROOVY_LANG;
        const markup = mode === "sq" || mode === "dq";
        let source, owner = picked, expression = false;
        if (markup || mode === "root" && /(?:self\.|<domain>)/.test(left)) {
          source = beforeCursor(model, p, left);
          const x = xmlScope(source, model, p);
          const a = x.attr, v = x.value || "";
          const parent = [...x.stack].reverse().find((t2) => t2.attrs.model);
          owner = x.attrs.model || parent?.attrs.model || picked;
          const type = { name: owner };
          if (a === "model" && /^[\w.]*$/.test(v)) return modelNames(v);
          if (a === "name" && x.name === "field" || a === "for" && x.name === "attribute") {
            return path(type, v.split(",").pop().trimStart());
          }
          if (a === "name" && x.name === "attribute") return result(attrItems, v);
          if (a === "domain" || x.name === "domain" && !a) {
            const domain = a ? v : source.slice(source.lastIndexOf(">") + 1);
            const match = filterPath(domain);
            if (!match) return empty;
            if (a && x.name === "field" && x.attrs.name) type.path = x.attrs.name.split(".");
            return paths2(type, match, "filter");
          }
          const view = a === "name" && x.name === "view";
          if (view || a === "name" && x.name === "action" || /^on(?:Click|Change|Load|New|Save|Select|TabSelect|Search|Open|Refresh|Focus|Blur)$/.test(a || "")) {
            const prefix = v.split(",").pop().trimStart();
            return safe(async () => {
              const entries = await metaNames(view, prefix, owner, x.attrs.type, stale);
              return result(entries.map(([label, detail]) => ({ label, detail, kind: K.Reference, insertText: label })), prefix, 0, true);
            });
          }
          if (markup) {
            if (!/^\s*eval:\s*/.test(v)) return empty;
            expression = true;
            source = v.replace(/^\s*eval:\s*/, "");
          }
        }
        if (mode !== "groovy" && !expression) {
          const match = left.match(/<?[\w-]*$/)[0];
          if (mode !== "root" && mode !== "body" && !(mode === "tag" && match.startsWith("<"))) return empty;
          if (!match && ctx?.triggerCharacter) return empty;
          return result(xml, match, match.startsWith("<") && line[p.column - 1] === ">" ? 1 : 0);
        }
        const obj = left.match(/(\$(?:request|response|em))\??\.(\w*)$/);
        if (obj) return result(member[obj[1]], obj[2]);
        if (word.startsWith("__")) {
          const items = special(script);
          if (line[p.column - 1] === "(") items[0] = { ...repoItem, insertText: "__repo__", command: void 0 };
          return result(items, word);
        }
        source ?? (source = beforeCursor(model, p, left));
        const start = source.lastIndexOf("<![CDATA[");
        if (start > source.lastIndexOf("]]>")) source = source.slice(start + 9);
        const state = analyse(source, owner);
        if (state.comment) return empty;
        const { method, receiver: t, arg, quote, target, current } = state;
        if (quote !== null) {
          if (state.owner === "$response" && responseFields.has(method)) {
            if (arg === 0) return path({ name: current }, quote);
            if (method === "setAttr" && arg === 1) return result(attrItems, quote);
            if (method === "setValue" && arg === 1 && current && state.first) return safe(async () => {
              const f = (await fields(current)).find((f2) => f2.name === state.first);
              return result((f?.options || []).map((o) => ({
                label: String(o.value),
                insertText: String(o.value),
                detail: o.title,
                kind: K.EnumMember
              })), quote);
            });
          }
          if (t?.kind !== "query") return empty;
          if (method === "filter" && arg === 0) return paths2(t, filterPath(quote), "filter");
          if (method === "order" && arg === 0) {
            const value = quote.replace(/^-/, "");
            if (value.startsWith("self.")) return empty;
            return path(t, value, "order");
          }
          if (method === "select") return path(t, quote, "select");
          if (method === "update" && arg === 0) return path(t, quote.replace(/^self\./, ""), "update");
          if (method === "bind" && arg === 0) return result(parameters(t).map((label) => ({
            label,
            insertText: label,
            kind: K.Variable,
            detail: "Paramètre du filtre"
          })), quote);
          return empty;
        }
        const inside = source.match(/__repo__\s*\(\s*([\w.]*)$/);
        if (inside) return modelNames(inside[1]);
        if (/\.\w*$/.test(left)) {
          if (!target) return empty;
          return safe(async () => {
            const items = await membersFor(target, stale);
            if (/^\s*[({]/.test(line.slice(p.column - 1))) {
              for (const item of items) if (item.kind === K.Method) {
                item.insertText = item.label;
                delete item.command;
              }
            }
            return result(items, word);
          });
        }
        if (ctx?.triggerCharacter && !["_", "$"].includes(ctx.triggerCharacter)) return empty;
        const vars = [...state.env].filter(([, t2]) => t2).map(([label, t2]) => ({
          label,
          insertText: label,
          kind: K.Variable,
          detail: t2.name
        }));
        const basic = [...vars, ...special(script), ...groovy];
        if (expression && current) return safe(async () => {
          const names = await pathFields({ name: current }, "", token);
          return result([...names.map((f) => ({ label: f.name, insertText: f.name, kind: K.Field, detail: details(f) })), ...basic], word);
        });
        return result(basic, word);
      },
      provideHover(model, p, token) {
        const line = model.getLineContent(p.lineNumber);
        const mode = context(model, p);
        if (mode !== "groovy" && !(["sq", "dq"].includes(mode) && line.includes("eval:"))) return;
        for (const a of line.matchAll(/(__\w+__|\$(?:response|request|em|json)|\blog\b)(?:\??\.(\w+))?/g)) {
          if (p.column <= a.index || p.column > a.index + a[0].length + 1) continue;
          const name = a[1], item = member[name]?.find((i) => i.label === a[2]);
          const desc = name === "__repo__" ? repoHint : variables[name] || item?.detail || help[name];
          if (!desc) continue;
          const note = name === "__repo__" || name === "__user__" || a[2] === "getUser" ? previewHint : variables[name] && mode === "groovy" && model.getLanguageId() !== GROOVY_LANG ? "Variable de contexte non garantie dans un action-script." : "";
          const live = name === "__user__" || name === "$request" && ["user", "getUser"].includes(a[2]);
          const hint = bridge ? note === previewHint ? "Utilisez la commande Axelor Bridge : Aperçu des données." : note : live ? "Maintenez Alt avant le survol pour voir votre session." : note;
          const contents = [{ value: "`" + a[0] + "`\n\n" + desc + (hint ? "\n\n" + hint : "") }];
          if (live && alt) return userHover(contents, token);
          return { contents };
        }
      }
    };
    return provider;
  }
  function providers(m, domainPath2) {
    const L = m.languages, provider = createProvider(L, false, domainPath2);
    for (const id of [GROOVY_LANG, ACTION_XML_LANG, "xml"]) {
      L.registerCompletionItemProvider(id, provider);
      L.registerHoverProvider(id, provider);
    }
  }
  function setAlt(value) {
    alt = value;
  }

  // userscript/src/editor.js
  var ENHANCED_OPTIONS = {
    lineNumbers: "on",
    folding: true,
    renderLineHighlight: "line",
    renderWhitespace: "trailing",
    quickSuggestions: { other: true, comments: false, strings: false },
    parameterHints: { enabled: true },
    inlineSuggest: { enabled: true },
    suggestOnTriggerCharacters: true,
    acceptSuggestionOnEnter: "smart",
    acceptSuggestionOnCommitCharacter: false,
    snippetSuggestions: "top",
    wordBasedSuggestions: "currentDocument",
    hover: { enabled: true },
    contextmenu: true,
    scrollBeyondLastLine: false,
    minimap: { enabled: false },
    stickyScroll: { enabled: false },
    bracketPairColorization: { enabled: true },
    guides: { bracketPairs: true, indentation: true, highlightActiveIndentation: true },
    fixedOverflowWidgets: true
  };
  var groovyGrammar = {
    defaultToken: "",
    tokenPostfix: ".groovy",
    ignoreCase: false,
    keywords: GROOVY_KEYWORDS,
    typeKeywords: GROOVY_TYPES,
    literals: GROOVY_LITERALS,
    operators: [
      "~",
      "!",
      "@",
      "%",
      "^",
      "*",
      "-",
      "+",
      "=",
      "<",
      ">",
      "|",
      "&",
      "$",
      "/",
      "?",
      ":",
      "+=",
      "-=",
      "*=",
      "/=",
      "%=",
      "&=",
      "|=",
      "^=",
      ">>=",
      ">>>=",
      "<<=",
      "==",
      "!=",
      "===",
      "!==",
      "<=",
      ">=",
      "&&",
      "||",
      "++",
      "--",
      "<<",
      ">>",
      ">>>",
      "<=>",
      "=~",
      "==~",
      "**",
      "**=",
      "->",
      ".&",
      ".@",
      "*.",
      "..",
      "..<",
      "<..",
      "?:",
      "?.",
      "*",
      "?"
    ],
    brackets: [
      { open: "{", close: "}", token: "delimiter.curly" },
      { open: "[", close: "]", token: "delimiter.square" },
      { open: "(", close: ")", token: "delimiter.parenthesis" }
    ],
    tokenizer: {
      root: [
        // shebang
        { regex: /^#!.*$/, action: { token: "comment" } },
        // annotations
        { regex: /@[a-zA-Z_]\w*/, action: { token: "annotation" } },
        // comments
        { regex: /\/\/.*$/, action: { token: "comment" } },
        { regex: /\/\*/, action: { token: "comment", next: "@blockComment" } },
        // strings
        { regex: /'''/, action: { token: "string", next: "@tripleSingle" } },
        { regex: /"""/, action: { token: "string", next: "@tripleDouble" } },
        { regex: /'/, action: { token: "string", next: "@single" } },
        { regex: /"/, action: { token: "string", next: "@double" } },
        { regex: /~\//, action: { token: "regexp", next: "@regexp" } },
        // numbers
        { regex: /\b0[xX][0-9a-fA-F](?:[0-9a-fA-F_]*[0-9a-fA-F])?[lLgG]?\b/, action: { token: "number.hex" } },
        { regex: /\b0[bB][01](?:[01_]*[01])?[lLgG]?\b/, action: { token: "number.binary" } },
        { regex: /\b\d(?:[\d_]*\d)?(?:\.\d(?:[\d_]*\d)?)?(?:[eE][+-]?\d+)?(?:[fFdDgGlLiI])?\b/, action: { token: "number" } },
        // Axelor script variables ($em, $request, $response, ...)
        { regex: /\$[a-zA-Z_]\w*/, action: { token: "variable" } },
        // properties / labels / named args (`case x:` / `default:` stay keywords)
        {
          regex: /\b[a-zA-Z_]\w*(?=\s*:)/,
          action: { cases: { "@keywords": "keyword", "@default": "type.identifier" } }
        },
        // class names (keywords are all lowercase, so this must come first)
        { regex: /[A-Z]\w*/, action: { token: "type.identifier" } },
        // identifiers, keywords, types
        {
          regex: /[a-zA-Z_]\w*/,
          action: {
            cases: {
              "@keywords": "keyword",
              "@typeKeywords": "keyword",
              "@literals": "constant.language",
              "@default": "identifier"
            }
          }
        },
        // whitespace
        { regex: /\s+/, action: { token: "white" } },
        // delimiters
        { regex: /[{}()\[\]]/, action: { token: "@brackets" } },
        // operators (match whole runs so multi-char operators like ?. ?: <=> resolve)
        {
          regex: /[~!@%^&*\-+=<>|/?.:]+/,
          action: { cases: { "@operators": "operator", "@default": "" } }
        },
        { regex: /[,;]/, action: { token: "" } }
      ],
      blockComment: [
        { regex: /.*?\*\//, action: { token: "comment", next: "@pop" } },
        { regex: /.*/, action: { token: "comment" } }
      ],
      single: [
        { regex: /[^\\']+/, action: { token: "string" } },
        { regex: /\\[^\n]/, action: { token: "string.escape" } },
        { regex: /'/, action: { token: "string", next: "@pop" } },
        { regex: /./, action: { token: "string" } }
      ],
      double: [
        { regex: /\$\{[^}]*\}/, action: { token: "variable" } },
        { regex: /\$[a-zA-Z_]\w*/, action: { token: "variable" } },
        { regex: /[^\\"$]+/, action: { token: "string" } },
        { regex: /\\[^\n]/, action: { token: "string.escape" } },
        { regex: /"/, action: { token: "string", next: "@pop" } },
        { regex: /./, action: { token: "string" } }
      ],
      tripleSingle: [
        { regex: /[^\\']+/, action: { token: "string" } },
        { regex: /\\[^\n]/, action: { token: "string.escape" } },
        { regex: /'''/, action: { token: "string", next: "@pop" } },
        { regex: /'/, action: { token: "string" } }
      ],
      tripleDouble: [
        { regex: /\$\{[^}]*\}/, action: { token: "variable" } },
        { regex: /\$[a-zA-Z_]\w*/, action: { token: "variable" } },
        { regex: /[^\\"$]+/, action: { token: "string" } },
        { regex: /\\[^\n]/, action: { token: "string.escape" } },
        { regex: /"""/, action: { token: "string", next: "@pop" } },
        { regex: /"/, action: { token: "string" } }
      ],
      regexp: [
        { regex: /[^\\/]+/, action: { token: "regexp" } },
        { regex: /\\[^\n]/, action: { token: "regexp.escape" } },
        { regex: /\//, action: { token: "regexp", next: "@pop" } },
        { regex: /./, action: { token: "regexp" } }
      ]
    }
  };
  var storeKey = "axelor.editor.v1:" + location.pathname;
  var font = 14;
  var wrap = false;
  try {
    const s = JSON.parse(localStorage[storeKey]);
    if (Number.isInteger(s.font) && s.font >= 10 && s.font <= 28) font = s.font;
    wrap = s.wrap === true;
  } catch {
  }
  var paths = {
    data: "M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0M3 6v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0",
    code: "M7 6l-5 6 5 6m10-12 5 6-5 6M14 4l-4 16",
    less: "M5 12h14",
    more: "M5 12h14M12 5v14",
    wrap: "M3 5h18M3 11h13a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M3 17h4",
    reset: "M3 10a9 9 0 1 1 2 8M3 4v6h6",
    full: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
    exit: "M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6",
    info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6m0-10v.4",
    close: "M6 6l12 12M6 18 18 6",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6"
  };
  function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const path = document.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", paths[name]);
    svg.append(path);
    return svg;
  }
  function el(tag, cls = "", text = "") {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    node.textContent = text;
    if (tag === "button") node.type = "button";
    return node;
  }
  function tool(name, title, fn) {
    const b = el("button");
    b.title = title;
    b.setAttribute("aria-label", title);
    b.append(icon(name));
    b.onclick = (e) => {
      e.stopPropagation();
      fn();
    };
    return b;
  }
  function about(panel, trigger) {
    const dlg = el("dialog", "axp-about");
    dlg.setAttribute("aria-label", "À propos de l’éditeur de code amélioré");
    const head = el("header");
    head.append(
      icon("code"),
      el("strong", "", "Éditeur de code amélioré"),
      el("small", "", "v1.7.1"),
      tool("close", "Fermer", () => dlg.close())
    );
    const guide = el("div", "axp-guide");
    function entry(title, description) {
      guide.append(el("strong", "", title), el("p", "", description));
    }
    entry(
      "Ce que l’extension ajoute à Axelor",
      'La coloration suit la balise XML. Les blocs CDATA des scripts utilisent Groovy ou JavaScript (language="js" ou language="javascript"). Les blocs CDATA des domaines utilisent JPQL.'
    );
    entry(
      "Domaines JPQL",
      "Dans le CDATA de <domain>, tapez un point après self, une relation ou un alias déclaré avec FROM ou JOIN. Les paramètres comme :critere restent distincts des noms de champs. Ctrl + Espace relance les suggestions."
    );
    entry(
      "Aide à la rédaction",
      'Après $response, $request ou $em, tapez un point pour afficher les méthodes proposées. Survolez un nom pour lire son aide. Dans une action Axelor, $em nécessite transactional="true".'
    );
    entry(
      "Variables et dépôts",
      'Tapez __ pour découvrir les variables de contexte. Dans un action-script, la proposition __user__ insère $request.getUser(). Après __repo__(, choisissez une classe. Dans .all().filter("self.…"), tapez un point après self ou une relation pour afficher ses champs. Ctrl + Espace relance les suggestions. Les modèles et champs sont fournis par Axelor selon vos droits. Après une fiche, tapez un point pour proposer ses champs, ses getters et ses setters. Les signatures sont déduites des métadonnées. Les méthodes Java personnalisées ne sont pas recensées.'
    );
    entry(
      "Aperçu des données",
      "Maintenez Alt et survolez __user__ ou $request.getUser() pour lire votre session. Placez le curseur sur __repo__(…) et cliquez sur le cylindre de la barre ou utilisez le menu contextuel. Choisissez le champ et cliquez sur Afficher. L’onglet Utilisateur connecté présente votre session. Aucun extrait ni filtre du code n’est exécuté."
    );
    entry(
      "Complétion des requêtes",
      "Utilisez self. dans filter, un nom de champ sans self. dans select et order, et le préfixe - pour un tri décroissant. bind propose les paramètres nommés du filtre. update propose les champs directs. Après fetch(), les suggestions concernent une liste. Après fetchOne(), elles concernent une fiche. Les appels simples sont suivis selon leur type de retour, par exemple getName().trim(). Les variables locales et les boucles simples sont reconnues dans les 250 dernières lignes."
    );
    entry(
      "Modèle du contexte",
      "Pour préciser le modèle de $response ou d’une action sans modèle, ouvrez le bouton de données, puis Dépôt. Choisissez un modèle et cliquez sur Utiliser pour les suggestions. Effacer rétablit la détection automatique. Le choix reste en mémoire pour cet éditeur."
    );
    entry(
      "Champs et actions XML",
      "Dans les attributs de modèle, champ, action ou vue, utilisez Ctrl + Espace. Les recherches d’actions et de vues envoient le début du nom à cette instance Axelor et proposent jusqu’à 80 résultats. Précisez le nom pour affiner la liste."
    );
    entry(
      "Réglages de l’éditeur",
      "Ajustez la police de 10 à 28 px, activez le retour à la ligne ou passez en plein écran. La réinitialisation rétablit 14 px et désactive le retour automatique."
    );
    guide.append(el("strong", "", "Raccourcis utiles dans Monaco"));
    for (const [key, label] of [["Ctrl + Espace", "Afficher les suggestions"], ["Tab", "Passer au paramètre suivant dans un extrait"], ["Échap", "Quitter le plein écran ou fermer cette fenêtre"]]) {
      const row = el("div", "axp-key");
      row.append(el("kbd", "", key), el("span", "", label));
      guide.append(row);
    }
    guide.append(el("p", "axp-private", "L’extension enregistre uniquement la taille de police et le retour à la ligne dans ce navigateur. Elle ne transmet aucun code à un service externe et ne lance aucun script."));
    const library = el("div", "axp-library");
    const field = el("label", "axp-search");
    const input = el("input");
    input.type = "search";
    input.placeholder = "Rechercher un extrait…";
    input.setAttribute("aria-label", "Rechercher un extrait");
    field.append(icon("search"), input);
    const status = el("p", "axp-status");
    status.setAttribute("aria-live", "polite");
    library.append(field, status);
    const normalize = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const rows = [];
    for (const [lang, templates] of [["Groovy", GROOVY_SNIPPETS], ["XML", xmlSnippets]]) {
      for (const [name, body] of templates) {
        const d = el("details");
        const summary = el("summary");
        summary.append(el("code", "", name), el("small", "", lang));
        const preview = body.replace(
          /\$\{(\d+)(?::([^}]*))?\}|#(\d+)/g,
          (_, a2, label, b2) => label || ((a2 || b2) === "0" ? "▏" : "‹" + (a2 || b2) + "›")
        );
        d.append(summary, el("pre", "", preview));
        if (body.startsWith("$em")) d.append(el("p", "", help.$em));
        library.append(d);
        rows.push([d, normalize(lang + " " + name + " " + preview)]);
      }
    }
    function filter() {
      const terms = normalize(input.value).trim().split(/\s+/);
      let n = 0;
      for (const [row, text] of rows) {
        row.hidden = !terms.every((t) => text.includes(t));
        if (!row.hidden) n++;
      }
      status.textContent = n ? n + " extrait" + (n > 1 ? "s" : "") + " · Tapez le nom dans Monaco puis utilisez Ctrl + Espace. Les numéros indiquent l’ordre de saisie avec Tab." : "Aucun extrait trouvé. Essayez « XML » ou « query ».";
    }
    input.oninput = filter;
    filter();
    const tabs = el("div", "axp-tabs");
    const a = el("button", "", "À propos"), b = el("button", "", "Extraits (" + rows.length + ")");
    tabs.append(a, b);
    const content = el("div", "axp-content");
    content.append(guide, library);
    function show(list) {
      guide.hidden = list;
      library.hidden = !list;
      a.setAttribute("aria-pressed", String(!list));
      b.setAttribute("aria-pressed", String(list));
      content.scrollTop = 0;
      if (list) input.focus();
    }
    a.onclick = () => show(false);
    b.onclick = () => show(true);
    show(false);
    dlg.append(head, tabs, content);
    dlg.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        dlg.close();
      }
      if (e.key === "Enter" && e.target === input) e.preventDefault();
    });
    dlg.addEventListener("click", (e) => e.stopPropagation());
    dlg.onclose = () => {
      dlg.remove();
      trigger.focus();
    };
    panel.append(dlg);
    dlg.showModal();
  }
  function inspectData(panel, trigger, ed) {
    if (panel.querySelector("dialog[open]")) return;
    const hint = cursorRepo(ed) || contexts.get(ed.getModel()) || "";
    const dlg = el("dialog", "axp-about axp-inspect");
    dlg.setAttribute("aria-label", "Aperçu des données Axelor");
    const head = el("header");
    head.append(
      icon("data"),
      el("strong", "", "Aperçu des données"),
      el("small", "", "Lecture seule"),
      tool("close", "Fermer", () => dlg.close())
    );
    const tabs = el("div", "axp-tabs");
    const me = el("button", "", "Utilisateur connecté");
    const repo = el("button", "", "Dépôt");
    tabs.append(me, repo);
    const body = el("div", "axp-content");
    const note = el("p", "axp-status");
    note.setAttribute("aria-live", "polite");
    const results = el("div", "axp-results");
    const picker = el("div", "axp-picker");
    function control(tag, label) {
      const field2 = el("label", "", label);
      const input = el(tag);
      input.setAttribute("aria-label", label);
      field2.append(input);
      picker.append(field2);
      return input;
    }
    const filter = control("input", "Rechercher un modèle");
    filter.type = "search";
    filter.autocomplete = "off";
    filter.placeholder = "Nom ou package";
    const model = control("select", "Modèle");
    const sourceModel = ed.getModel();
    const contextBar = el("div", "axp-context");
    const apply = el("button", "", "Utiliser pour les suggestions");
    const clear = el("button", "", "Effacer");
    apply.dataset.axpContext = "1";
    clear.dataset.axpClear = "1";
    const current = el("span");
    contextBar.append(current, apply, clear);
    function contextState() {
      const active = contexts.get(sourceModel);
      current.textContent = active ? "Contexte : " + active : "Contexte automatique";
      apply.disabled = !sourceModel || !model.value || !list.includes(model.value) || active === model.value;
      clear.hidden = !active;
    }
    function selectContext(value) {
      if (!sourceModel || ed.getModel() !== sourceModel) return;
      if (value) contexts.set(sourceModel, value);
      else contexts.delete(sourceModel);
      for (const [editor, refresh] of bars) if (editor.getModel() === sourceModel) refresh();
      contextState();
    }
    apply.onclick = () => {
      if (list.includes(model.value)) selectContext(model.value);
    };
    clear.onclick = () => selectContext(null);
    picker.append(contextBar);
    const field = control("select", "Champ affiché avec l’identifiant");
    const id = control("input", "Identifiant facultatif");
    id.inputMode = "numeric";
    id.autocomplete = "off";
    id.placeholder = "Tous";
    const run = el("button", "axp-run", "Afficher");
    picker.append(run);
    const footer = el("div", "axp-pages");
    const prev = el("button", "", "Précédent");
    const next = el("button", "", "Suivant");
    footer.append(prev, next);
    const info = el("p", "axp-private", "Les données proviennent de votre session Axelor. Les filtres et les expressions de l’éditeur ne sont jamais exécutés.");
    body.append(picker, note, results, footer, info);
    dlg.append(head, tabs, body);
    let list = [], columns = [], generation = 0, controller, offset = 0;
    function reset(text = "") {
      generation++;
      controller?.abort();
      results.replaceChildren();
      note.textContent = text;
      footer.hidden = true;
    }
    function table(headers, rows) {
      const table2 = el("table");
      const tr = table2.createTHead().insertRow();
      for (const h of headers) tr.append(el("th", "", h));
      const tbody = table2.createTBody();
      for (const values of rows) {
        const row = tbody.insertRow();
        for (const value of values) {
          const s = value == null || typeof value === "object" ? "–" : String(value);
          row.insertCell().textContent = s.length > 240 ? s.slice(0, 240) + "…" : s;
        }
      }
      results.replaceChildren(table2);
    }
    function option(value, title) {
      const opt = el("option", "", title);
      opt.value = value;
      return opt;
    }
    async function choose() {
      const name = model.value;
      contextState();
      reset();
      run.disabled = true;
      id.disabled = field.disabled = true;
      columns = [];
      field.replaceChildren(option("", "Identifiant seul"));
      if (!name || !list.includes(name)) return;
      const seq = generation;
      note.textContent = "Chargement des champs…";
      try {
        const available = await previewFields(name);
        if (generation !== seq) return;
        columns = available;
        for (const f of columns) field.append(option(f.name, f.name + " · " + f.label));
        field.value = columns.find((f) => f.primary)?.name || "";
        note.textContent = "Cliquez sur Afficher pour lire jusqu’à 10 lignes.";
        id.disabled = field.disabled = run.disabled = false;
      } catch (e) {
        if (seq === generation) note.textContent = e.message;
      }
    }
    function populate(preferred = "") {
      const q = filter.value.trim().toLowerCase();
      const names = list.filter((n) => n.toLowerCase().includes(q));
      model.replaceChildren(option("", names.length ? "Choisir un modèle…" : "Aucun modèle"));
      const frag = document.createDocumentFragment();
      for (const n of names) frag.append(option(n, simple(n) + " · " + n));
      model.append(frag);
      model.value = names.includes(preferred) ? preferred : q && names.length === 1 ? names[0] : "";
      choose();
    }
    async function load(start) {
      const name = model.value, key = field.value, raw = id.value.trim();
      if (run.disabled || !list.includes(name) || key && !columns.some((f) => f.name === key)) return;
      reset("Lecture en cours…");
      if (raw && (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)))) {
        note.textContent = "Saisissez un identifiant entier positif.";
        return;
      }
      const seq = generation;
      controller = new AbortController();
      try {
        const { names, rows, total } = await previewRows(name, key, raw, start, controller.signal);
        if (generation !== seq || !dlg.open) return;
        offset = start;
        note.textContent = rows.length ? "Lignes " + (start + 1) + " à " + (start + rows.length) + (Number.isFinite(total) ? " sur " + total : "") : "Aucun enregistrement accessible.";
        if (rows.length) table(names, rows);
        prev.disabled = !start;
        next.disabled = raw !== "" || (Number.isFinite(total) ? start + 10 >= total : rows.length < 10);
        footer.hidden = prev.disabled && next.disabled;
      } catch (e) {
        if (generation === seq) note.textContent = e.message;
      }
    }
    async function show(isRepo) {
      reset("Chargement…");
      const seq = generation;
      me.setAttribute("aria-pressed", String(!isRepo));
      repo.setAttribute("aria-pressed", String(isRepo));
      picker.hidden = !isRepo;
      run.disabled = true;
      try {
        if (isRepo) {
          filter.value = "";
          id.value = "";
          list = [];
          contextState();
          model.replaceChildren();
          field.replaceChildren();
          filter.disabled = model.disabled = id.disabled = field.disabled = true;
          const all = await models();
          if (seq !== generation) return;
          filter.disabled = model.disabled = false;
          list = all;
          const chosen = resolveModel(list, hint);
          populate(chosen);
          if (!chosen) note.textContent = hint ? "Modèle ambigu ou inaccessible. Choisissez un modèle." : "Choisissez un modèle accessible.";
        } else {
          controller = new AbortController();
          const { user } = await api("public/app/info", null, controller.signal);
          if (seq !== generation || !dlg.open) return;
          if (!user?.login) throw Error("Aucun utilisateur connecté.");
          note.textContent = "Utilisateur de cette session. Dans un action-script, utilisez $request.getUser().";
          table(["Propriété", "Valeur"], [
            ["Identifiant", user.id],
            ["Nom", user.name],
            ["Connexion", user.login],
            ["Groupe", user.group],
            ["Langue", user.lang]
          ].filter(([, v]) => v != null));
        }
      } catch (e) {
        if (generation === seq) note.textContent = e.message;
      }
    }
    filter.oninput = () => populate();
    model.onchange = choose;
    field.onchange = id.oninput = () => reset();
    run.onclick = () => load(0);
    prev.onclick = () => load(Math.max(0, offset - 10));
    next.onclick = () => load(offset + 10);
    me.onclick = () => show(false);
    repo.onclick = () => show(true);
    function close() {
      if (dlg.open) dlg.close();
    }
    function visibility() {
      if (document.hidden) close();
    }
    function cleanup() {
      reset();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("hashchange", close);
      window.removeEventListener("pagehide", close);
      dlg.remove();
      if (trigger.isConnected) trigger.focus();
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("hashchange", close);
    window.addEventListener("pagehide", close);
    dlg.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
      if (e.key === "Enter" && e.target.tagName === "INPUT") {
        e.preventDefault();
        if (e.target === id) load(0);
      }
    });
    dlg.addEventListener("click", (e) => e.stopPropagation());
    dlg.onclose = cleanup;
    panel.append(dlg);
    dlg.showModal();
    show(!!hint);
  }
  var bars = /* @__PURE__ */ new Map();
  function preferences() {
    try {
      localStorage[storeKey] = JSON.stringify({ font, wrap });
    } catch {
    }
    for (const update of bars.values()) update();
  }
  function toolbar(m, ed) {
    if (bars.has(ed) || ed.isDisposed?.()) return;
    const host = ed.getContainerDomNode?.() || ed.getDomNode()?.parentElement;
    const panel = host?.parentElement;
    if (!panel || panel.tagName !== "SECTION") return;
    const bar = el("div", "axp-tools");
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Éditeur de code");
    const label = el("strong");
    const lang = el("div", "axp-lang");
    lang.append(icon("code"), label);
    const zoom = el("div", "axp-zoom"), value = el("span");
    const minus = tool("less", "Réduire la police", () => {
      font = Math.max(10, font - 1);
      preferences();
    });
    const plus = tool("more", "Agrandir la police", () => {
      font = Math.min(28, font + 1);
      preferences();
    });
    zoom.append(minus, value, plus);
    const toggle = tool("wrap", "Retour automatique à la ligne", () => {
      wrap = !wrap;
      preferences();
    });
    const reset = tool("reset", "Rétablir les réglages", () => {
      font = 14;
      wrap = false;
      preferences();
    });
    const full = tool("full", "Plein écran", async () => {
      try {
        if (document.fullscreenElement === panel) await document.exitFullscreen();
        else await panel.requestFullscreen();
        ed.focus();
      } catch {
        full.title = "Plein écran indisponible dans ce navigateur";
      }
    });
    const info = tool("info", "À propos et extraits", () => about(panel, info));
    info.setAttribute("aria-haspopup", "dialog");
    const inspect = tool("data", "Aperçu des données", () => inspectData(panel, inspect, ed));
    inspect.dataset.axpInspect = "1";
    inspect.setAttribute("aria-haspopup", "dialog");
    bar.append(lang, zoom, toggle, reset, el("span", "axp-divider"), full, inspect, info);
    const action = ed.addAction?.({
      id: "axelor.plus.inspect",
      label: "Axelor · Aperçu des données",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 10,
      run: () => inspectData(panel, inspect, ed)
    });
    panel.classList.add("axp-panel");
    host.classList.add("axp-host");
    host.before(bar);
    function layout() {
      requestAnimationFrame(() => {
        if (bars.has(ed)) ed.layout();
      });
    }
    function size() {
      const active = document.fullscreenElement === panel;
      full.replaceChildren(icon(active ? "exit" : "full"));
      full.title = active ? "Quitter le plein écran" : "Plein écran";
      full.setAttribute("aria-label", full.title);
      layout();
    }
    function title() {
      const id = ed.getModel()?.getLanguageId();
      label.textContent = id === ACTION_XML_LANG ? xmlTitle(ed.getModel()) : id === "groovy" ? "Groovy" : id === "xml" ? "XML" : id || "Code";
      const selected = contexts.get(ed.getModel());
      if (selected) label.textContent += " · " + simple(selected);
      lang.title = selected || label.textContent;
    }
    function update() {
      ed.updateOptions({ fontSize: font, wordWrap: wrap ? "on" : "off" });
      value.textContent = font + " px";
      toggle.setAttribute("aria-pressed", String(wrap));
      minus.disabled = font <= 10;
      plus.disabled = font >= 28;
      title();
      layout();
    }
    bars.set(ed, update);
    document.addEventListener("fullscreenchange", size);
    ed.onDidDispose(() => {
      document.removeEventListener("fullscreenchange", size);
      action?.dispose?.();
      panel.querySelector(".axp-about[open]")?.close();
      bars.delete(ed);
      bar.remove();
      host.classList.remove("axp-host");
      panel.classList.remove("axp-panel");
    });
    ed.onDidChangeModel?.(() => {
      watch(m, ed.getModel());
      title();
    });
    ed.onDidChangeModelLanguage?.(title);
    watch(m, ed.getModel());
    ed.updateOptions(ENHANCED_OPTIONS);
    update();
  }
  function setup(m) {
    if (!m?.editor?.onDidCreateEditor || !m.languages || m.__axelorPlusInit) return;
    const L = m.languages;
    const has = (id) => L.getLanguages().some((l) => l.id === id);
    const pairs = ["{}", "[]", "()", "''", '""'].map((s) => ({ open: s[0], close: s[1] }));
    if (!has(GROOVY_LANG)) {
      L.register({ id: GROOVY_LANG, aliases: ["Groovy"], extensions: [".groovy", ".gvy", ".gy", ".gsh"] });
      L.setMonarchTokensProvider(GROOVY_LANG, groovyGrammar);
      L.setLanguageConfiguration(GROOVY_LANG, {
        comments: { lineComment: "//", blockComment: ["/*", "*/"] },
        brackets: [["{", "}"], ["[", "]"], ["(", ")"]],
        autoClosingPairs: [...pairs, { open: "/*", close: "*/" }],
        surroundingPairs: pairs,
        indentationRules: { increaseIndentPattern: /[({[]\s*$/, decreaseIndentPattern: /^\s*[)\]}]/ }
      });
    }
    enableEditorLanguages(JPQL_LANG);
    if (!has(JPQL_LANG)) L.register({ id: JPQL_LANG, aliases: ["JPQL Axelor"] });
    L.setMonarchTokensProvider(JPQL_LANG, jpqlGrammar);
    if (!has(ACTION_XML_LANG)) L.register({ id: ACTION_XML_LANG, aliases: ["XML Axelor"] });
    L.setMonarchTokensProvider(ACTION_XML_LANG, { tokenPostfix: ".xml", ignoreCase: true, tokenizer });
    L.setLanguageConfiguration(ACTION_XML_LANG, {
      comments: { blockComment: ["<!--", "-->"] },
      brackets: [["<", ">"], ["{", "}"], ["[", "]"], ["(", ")"]],
      autoClosingPairs: [...pairs, { open: "<", close: ">" }],
      surroundingPairs: pairs,
      indentationRules: {
        increaseIndentPattern: /(?:<[\w:.-]+(?:\s[^>]*)?(?<!\/)>|[({[])\s*$/,
        decreaseIndentPattern: /^\s*(?:<\/|[)\]}])/
      }
    });
    providers(m, domainPath);
    const css = document.createElement("style");
    css.textContent = `
    .axp-panel{
      --axp-ink:var(--bs-body-color,CanvasText); --axp-bg:var(--bs-body-bg,Canvas);
      --axp-line:var(--bs-border-color,color-mix(in srgb,var(--axp-ink) 20%,var(--axp-bg)));
      --axp-soft:color-mix(in srgb,var(--axp-ink) 5%,var(--axp-bg));
      --axp-accent:color-mix(in srgb,var(--bs-primary,#337ae0) 58%,var(--axp-ink));
      flex-direction:column!important;min-width:0;box-sizing:border-box;
      border:1px solid var(--axp-line);border-radius:var(--bs-border-radius,6px);
      container-type:inline-size;background:var(--axp-bg);
    }
    .axp-panel .axp-host{flex:1 1 0%!important;min-height:0;width:100%!important;
      box-sizing:border-box;border-radius:0 0 5px 5px;border-color:transparent}
    .axp-panel .axp-host[class*="_invalid_"]{border-color:var(--bs-danger,currentColor)}
    .axp-panel:focus-within{border-color:var(--axp-accent)}
    .axp-panel:fullscreen{width:100vw!important;height:100vh!important;border-radius:0}
    .axp-tools,.axp-about{color:var(--axp-ink);font:13px/1.45 system-ui,sans-serif;text-align:left}
    .axp-tools,.axp-lang,.axp-zoom,.axp-about header,.axp-tabs,.axp-search,.axp-key{
      display:flex;align-items:center;gap:6px}
    .axp-tools{flex:none;width:100%;padding:4px 8px;gap:3px;box-sizing:border-box;
      white-space:nowrap;overflow-x:auto;background:var(--axp-soft);
      border-bottom:1px solid var(--axp-line);border-radius:inherit;border-bottom-left-radius:0;border-bottom-right-radius:0}
    .axp-lang{margin-right:auto;min-width:0;padding:0 6px 0 3px}
    .axp-lang strong{font-weight:600;overflow:hidden;text-overflow:ellipsis}
    .axp-tools svg,.axp-about svg{width:16px;height:16px;fill:none;stroke:currentColor;
      stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round;flex:none}
    .axp-lang svg,.axp-about header>svg{color:var(--axp-accent);width:19px;height:19px}
    .axp-tools button,.axp-about button{display:inline-grid;place-items:center;flex:none;
      width:28px;height:28px;padding:0;cursor:pointer;background:transparent;
      border:0;border-radius:4px;color:inherit;font:inherit}
    .axp-zoom{flex:none;gap:0;box-shadow:0 0 0 1px var(--axp-line);border-radius:5px;
      margin:0 6px 0 2px;background:var(--axp-bg);font-size:12px;font-variant-numeric:tabular-nums}
    .axp-zoom span{text-align:center;width:40px}
    .axp-divider{height:18px;border-left:1px solid var(--axp-line);margin:0 4px}
    .axp-tools button:hover,.axp-about button:hover,.axp-about summary:hover{background:color-mix(in srgb,currentColor 9%,transparent)}
    .axp-tools button[aria-pressed=true]{color:var(--axp-accent);
      background:color-mix(in srgb,var(--axp-accent) 15%,var(--axp-bg));box-shadow:inset 0 0 0 1px currentColor}
    .axp-tools button:disabled{opacity:.42;cursor:default}
    .axp-tools button:focus-visible,.axp-about :focus-visible{outline:2px solid var(--axp-accent);outline-offset:-2px}
    @container(max-width:445px){
      .axp-tools{gap:1px;padding:4px}.axp-lang svg,.axp-divider{display:none}
      .axp-tools button{width:26px}.axp-zoom{margin-right:3px}.axp-lang{font-size:12px}
    }
    @container(max-width:355px){.axp-tools{flex-wrap:wrap}.axp-lang{flex-basis:100%}}
    .axp-about{position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(560px,94vw);
      max-width:94vw;max-height:88vh;max-height:88dvh;overflow:hidden;padding:0;
      border-radius:12px;border:1px solid var(--axp-line);background:var(--axp-bg);
      box-shadow:0 18px 70px #0004;font-size:14px;white-space:normal}
    .axp-about[open]{display:flex;flex-direction:column}
    .axp-about::backdrop{background:rgb(10 18 30 / .45)}
    .axp-about header{padding:16px 18px 8px;gap:10px;font-size:17px}
    .axp-about header small,.axp-about summary small{font-size:12px;font-weight:400}
    .axp-about header button{margin-left:auto}
    .axp-tabs{padding:0 18px;border-bottom:1px solid var(--axp-line);gap:18px}
    .axp-tabs button{width:auto;height:38px;border-radius:0;padding:0 3px;border-bottom:2px solid transparent}
    .axp-tabs button[aria-pressed=true]{color:var(--axp-accent);font-weight:600;border-color:currentColor}
    .axp-content{padding:18px 21px;overflow:auto;overscroll-behavior:contain}
    .axp-about p{margin:4px 0 16px}
    .axp-key{margin:6px 0;gap:10px}
    .axp-key kbd{background:var(--axp-soft);border:1px solid var(--axp-line);padding:2px 6px;
      border-radius:4px;color:inherit;white-space:nowrap;font-size:12px}
    .axp-about .axp-private{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--axp-line);font-size:13px}
    .axp-search{position:sticky;top:-18px;margin:0 0 10px;padding:0 10px;gap:8px;
      background:var(--axp-bg);border-radius:6px;border:1px solid var(--axp-line);z-index:1}
    .axp-search:focus-within{border-color:var(--axp-accent)}
    .axp-search input{font:inherit;color:inherit;background:transparent;border:0;min-width:0;width:100%;padding:9px 0;outline:none!important}
    .axp-search input::placeholder{color:color-mix(in srgb,var(--axp-ink) 72%,var(--axp-bg))}
    .axp-status{font-size:13px}
    .axp-about details{border-top:1px solid var(--axp-line)}
    .axp-about summary{display:list-item;padding:9px 4px;cursor:pointer}
    .axp-about summary small{float:right}
    .axp-about code,.axp-about pre{font:13px/1.55 Consolas,monospace;color:inherit}
    .axp-about pre{background:var(--axp-soft);border-radius:6px;padding:10px;margin:0 0 10px;
      white-space:pre-wrap;overflow-wrap:anywhere;tab-size:2}
    .axp-inspect{width:min(670px,94vw)}
    .axp-inspect :is(.axp-picker,.axp-pages)[hidden]{display:none}
    .axp-inspect .axp-picker{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px}
    .axp-inspect label{font-size:13px;font-weight:600;min-width:0}
    .axp-inspect label:nth-child(-n+2){grid-column:1/-1}
    .axp-inspect input,.axp-inspect select{display:block;width:100%;height:36px;margin-top:5px;
      border:1px solid var(--axp-line);border-radius:5px;box-sizing:border-box;font:400 14px system-ui;
      padding:0 9px;color:inherit;background:var(--axp-bg)}
    .axp-inspect input::placeholder{color:color-mix(in srgb,var(--axp-ink) 70%,var(--axp-bg))}
    .axp-inspect .axp-pages{display:flex;justify-content:space-between;margin-top:12px}
    .axp-inspect .axp-content button{width:auto;min-width:92px;height:34px;padding:0 14px;
      justify-self:start;border:1px solid var(--axp-line)}
    .axp-inspect .axp-content button:disabled{opacity:.5;cursor:default}
    .axp-context{display:flex;align-items:center;gap:7px;flex-wrap:wrap;grid-column:1/-1;
      font-size:13px;border-bottom:1px solid var(--axp-line);padding:0 0 12px}
    .axp-context span{margin-right:auto;overflow-wrap:anywhere;min-width:0}
    .axp-inspect .axp-context button{font-size:13px;min-width:0;height:auto;padding:6px 9px}
    .axp-inspect .axp-context button[hidden]{display:none}
    .axp-inspect .axp-run{font-weight:600;color:var(--axp-accent);background:var(--axp-soft)}
    .axp-inspect table{border-collapse:collapse;width:100%;font-size:13px;text-align:left;color:inherit}
    .axp-inspect th{background:var(--axp-soft)}
    .axp-inspect td,.axp-inspect th{padding:8px 10px;border-bottom:1px solid var(--axp-line);
      white-space:pre-wrap;overflow-wrap:anywhere;vertical-align:top}
    .axp-results{max-width:100%;overflow:auto}
    .axp-inspect .axp-tabs{flex-wrap:wrap;row-gap:0}
    @media(max-width:480px){.axp-inspect .axp-picker{grid-template-columns:1fr}}
    @media print{
      .axp-panel .axp-tools,.axp-panel .axp-about[open],.axp-about::backdrop{display:none!important}
      .axp-panel{border:0;background:transparent;container-type:normal}
    }
  `;
    document.head.append(css);
    m.__axelorPlusInit = true;
    document.addEventListener("keydown", (e) => {
      if (e.key === "Alt") setAlt(true);
    }, true);
    document.addEventListener("keyup", (e) => {
      if (e.key === "Alt") setAlt(false);
    }, true);
    window.addEventListener("blur", () => {
      setAlt(false);
    });
    window.addEventListener("pageshow", clearCatalog);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) clearCatalog();
    });
    const attach = (ed) => {
      try {
        toolbar(m, ed);
      } catch (err) {
        console.warn("[Axelor CodeEditor+] Barre indisponible", err);
      }
    };
    m.editor.onDidCreateModel((model) => watch(m, model));
    m.editor.onDidCreateEditor((ed) => queueMicrotask(() => attach(ed)));
    m.editor.getModels?.().forEach((model) => watch(m, model));
    m.editor.getEditors?.().forEach(attach);
  }
  function init(m) {
    try {
      setup(m);
    } catch (err) {
      console.warn("[Axelor CodeEditor+] Initialisation impossible", err);
    }
  }
  function boot() {
    if (!document.querySelector('link[href*="ws/public/app/icon"]')) return;
    if (window.monaco?.editor?.onDidCreateEditor) return init(window.monaco);
    const d = Object.getOwnPropertyDescriptor(window, "monaco");
    if (!d || d.configurable && d.writable && d.value === void 0) {
      Object.defineProperty(window, "monaco", {
        configurable: true,
        enumerable: true,
        get: () => void 0,
        set(value) {
          Object.defineProperty(window, "monaco", {
            value,
            writable: true,
            configurable: true,
            enumerable: true
          });
          init(value);
        }
      });
    }
    document.addEventListener("load", (e) => {
      if (e.target.tagName === "SCRIPT" && window.monaco) init(window.monaco);
    }, true);
  }
  if (document.querySelector('link[href*="ws/public/app/icon"]')) boot();
  else if (document.readyState === "loading") {
    document.addEventListener("readystatechange", boot, { once: true });
  } else boot();
})();
