// ==UserScript==
// @name         Axelor ↔ pont VS Code
// @namespace    axelor-vscode-bridge
// @version      0.3.1
// @description  Modifier les champs de code Axelor (éditeurs Monaco) dans VS Code. Nécessite l'extension VS Code compagnon "Axelor Bridge".
// @license      MIT
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
//
// Ajoutez une ligne @match par site Axelor utilisé (par ex. https://axelor.entreprise.com/*),
// ou une « correspondance utilisateur » dans les paramètres Tampermonkey du script.
//
// Dialogue avec l'extension via le protocole GhostText ; l'extension est basée sur
// GhostText for VS Code de Federico Brigante (MIT).
"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // shared/rules.ts
  function checkChange(previous, next) {
    if (previous.trim() === "") {
      return "apply";
    }
    if (next.trim() === "") {
      return "block";
    }
    if (next.length * 2 < previous.length) {
      return "confirm";
    }
    return "apply";
  }
  function withEol(text, eol) {
    const lf = text.replaceAll("\r\n", "\n");
    return eol === "\n" ? lf : lf.replaceAll("\n", "\r\n");
  }
  function sameText(a, b) {
    return a === b || withEol(a, "\n") === withEol(b, "\n");
  }
  function textRevision(text) {
    const normalized = withEol(text, "\n");
    let checksum = 2166136261;
    for (let i = 0; i < normalized.length; i++) {
      checksum = Math.imul(checksum ^ normalized.charCodeAt(i), 16777619);
    }
    return checksum >>> 0;
  }

  // userscript/src/axelor.ts
  var TOOLBAR_ITEM = (name) => `[data-testid="item:${name}"]`;
  var TOOLBAR_BUTTON = 'button[data-testid="button"]';
  var TOOLBAR_ICONS = { edit: "edit", save: "save", more: "arrow_drop_down" };
  var MORE_MENU_ITEM = "more";
  var DIALOG = '[role="dialog"][data-testid^="dialog:"]';
  var DIALOG_CANCEL = '[data-testid="btn-cancel"]';
  var DIALOG_CONFIRM = '[data-testid="btn-confirm"]';
  var CONFLICT_PATTERN = /modification concurrente|optimisticlock|concurren/i;
  var DISCARD_CHANGES_PATTERN = /modifications en cours seront perdues|changes will be lost/i;
  var EDITOR = ".monaco-editor[data-uri]";
  var FIELD_WRAPPER = '[data-testid^="field:"]';
  var READONLY_CLASS = "_readonly_";
  var TOOLBAR_BUTTON_857 = '[class*="_toolbar_"] button';
  var TOOLBAR_ROOT_ICONS = /* @__PURE__ */ new Set(["edit", "save", "arrow_drop_down"]);
  var MENU_REFRESH_ITEM_857 = '[data-popper-placement] [role="menu"] button';
  var MENU_REFRESH_LABEL = /^(rafra[iî]chir|actualiser|refresh)$/i;
  var DIALOG_857 = '[data-dialog="true"]';
  var DIALOG_BODY_857 = '[class*="modal-body"]';
  var DIALOG_BUTTONS_857 = { confirm: '[class*="modal-footer"] button[class*="btn-primary"]', cancel: '[class*="modal-footer"] button[class*="btn-secondary"]' };
  function findEditors(root) {
    return [...root.querySelectorAll(EDITOR)];
  }
  function editorInfo(element) {
    const uri = element.dataset.uri;
    const wrapper = element.closest(FIELD_WRAPPER);
    const container = element.closest("[data-mode-id]") ?? element.querySelector("[data-mode-id]");
    if (!uri || !wrapper && !container) {
      return void 0;
    }
    const field = wrapper ? wrapper.getAttribute("data-testid").slice("field:".length) : "";
    const language = container?.getAttribute("data-mode-id") ?? "plaintext";
    const readonly = (container?.className ?? "").includes(READONLY_CLASS) || monacoReadonly(element);
    return { uri, field, language, readonly };
  }
  function monacoReadonly(element) {
    const api2 = window.monaco?.editor;
    const option = api2?.EditorOption?.readOnly;
    if (option === void 0) {
      return false;
    }
    const editor = api2?.getEditors?.().find((candidate) => candidate.getDomNode() === element);
    return editor?.getOption(option) === true;
  }
  function matchField(record, text) {
    if (text.trim() === "") {
      return [];
    }
    return Object.keys(record).filter((key) => {
      const value = record[key];
      return typeof value === "string" && sameText(value, text);
    });
  }
  var SCRIPT_LANGUAGES = { groovy: "groovy", js: "javascript", javascript: "javascript", sql: "sql" };
  function detectLanguage(text, monacoLanguage) {
    if (monacoLanguage !== "xml" && monacoLanguage !== "axelor-action-xml") {
      return monacoLanguage;
    }
    const declared = /<script\b[^>]*\blanguage\s*=\s*["']([\w-]+)["']/i.exec(text)?.[1]?.toLowerCase();
    return declared && SCRIPT_LANGUAGES[declared] || monacoLanguage;
  }
  function parseHash(hash) {
    const match = /^#\/ds\/([^/]+)\/edit\/(\d+)(?:[/?]|$)/.exec(hash);
    return match ? { action: decodeURIComponent(match[1]), id: Number(match[2]) } : void 0;
  }
  function csrfToken() {
    const cookie = document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("CSRF-TOKEN="));
    return cookie ? decodeURIComponent(cookie.slice("CSRF-TOKEN=".length)) : void 0;
  }
  function jsonHeaders() {
    const headers = { "Content-Type": "application/json", Accept: "application/json" };
    const token = csrfToken();
    if (token) {
      headers["X-CSRF-Token"] = token;
    }
    return headers;
  }
  async function readJson(response) {
    if (!response.ok) {
      throw new Error(`Axelor a répondu HTTP ${response.status}`);
    }
    const body = await response.json();
    if (body?.status !== 0) {
      throw new Error(`Erreur Axelor : ${body?.data?.message ?? JSON.stringify(body?.data ?? body)}`);
    }
    return body;
  }
  var models = /* @__PURE__ */ new Map();
  async function resolveModel(action) {
    let pending = models.get(action);
    if (!pending) {
      pending = (async () => {
        const response = await fetch("/ws/action", {
          method: "POST",
          credentials: "same-origin",
          headers: jsonHeaders(),
          // The `model` parameter must be present; any value works.
          body: JSON.stringify({ action, model: "com.axelor.meta.db.MetaAction", data: { context: {} } })
        });
        const body = await readJson(response);
        const model = body.data?.[0]?.view?.model;
        if (typeof model !== "string") {
          throw new TypeError(`Aucun modèle trouvé pour l'action ${action}`);
        }
        return model;
      })();
      models.set(action, pending);
      pending.catch(() => models.delete(action));
    }
    return pending;
  }
  async function fetchRecordFields(model, id) {
    const response = await fetch(`/ws/rest/${model}/${id}`, { credentials: "same-origin", headers: jsonHeaders() });
    const body = await readJson(response);
    const record = body.data?.[0];
    if (!record) {
      throw new Error(`Fiche ${model}/${id} introuvable`);
    }
    return record;
  }
  async function fetchRecord(model, id, field) {
    const record = await fetchRecordFields(model, id);
    const text = record[field];
    return {
      version: Number(record.version ?? 0),
      updatedBy: String(record.updatedBy?.fullName ?? record.updatedBy?.code ?? ""),
      updatedOn: String(record.updatedOn ?? ""),
      text: typeof text === "string" ? text : "",
      name: typeof record.name === "string" && record.name !== "" ? record.name : String(id)
    };
  }
  var TOOLBAR_ANY = ["more", "refresh", "save", "edit"].map((name) => TOOLBAR_ITEM(name)).join(",");
  function toolbarRoot(editor) {
    for (let node = editor?.parentElement; node; node = node.parentElement) {
      if (node.querySelector(TOOLBAR_ANY) || iconButtons(node).some((button) => TOOLBAR_ROOT_ICONS.has(button.textContent?.trim() ?? ""))) {
        return node;
      }
    }
    return document;
  }
  function iconButtons(root) {
    return [...root.querySelectorAll(`${TOOLBAR_BUTTON}, ${TOOLBAR_BUTTON_857}`)];
  }
  function toolbarButton(name, root) {
    const item = root.querySelector(TOOLBAR_ITEM(name));
    if (item) {
      return item.matches("button") ? item : item.querySelector("button") ?? item;
    }
    const icon = TOOLBAR_ICONS[name] ?? name;
    return iconButtons(root).find((button) => button.textContent?.trim() === icon);
  }
  var staleMenuItems = /* @__PURE__ */ new Set();
  function menuRefreshItems() {
    return [...document.querySelectorAll(MENU_REFRESH_ITEM_857)].filter((item) => MENU_REFRESH_LABEL.test(item.textContent?.trim() ?? ""));
  }
  function refreshItem(root) {
    return root.querySelector(TOOLBAR_ITEM("refresh")) ?? document.querySelector("[data-popper-placement] " + TOOLBAR_ITEM("refresh")) ?? menuRefreshItems().find((item) => !staleMenuItems.has(item));
  }
  function innerButton(item) {
    if (!item) {
      return void 0;
    }
    return item.matches("button") ? item : item.querySelector("button") ?? item;
  }
  function clickToolbar(icon, root = document) {
    if (icon === "refresh") {
      let item = root.querySelector(TOOLBAR_ITEM("refresh")) ?? void 0;
      if (!item) {
        staleMenuItems = new Set(menuRefreshItems());
        toolbarButton(MORE_MENU_ITEM, root)?.click();
        item = refreshItem(root);
      }
      innerButton(item)?.click();
      return Boolean(item);
    }
    const button = toolbarButton(icon, root);
    button?.click();
    return Boolean(button);
  }
  async function clickToolbarAsync(icon, root = document, timeout = 1e3) {
    if (clickToolbar(icon, root)) {
      return true;
    }
    if (icon !== "refresh") {
      return false;
    }
    const item = await waitFor(() => refreshItem(root), timeout);
    innerButton(item)?.click();
    return Boolean(item);
  }
  function openDialogs() {
    const dialogs = [...document.querySelectorAll(DIALOG)];
    return dialogs.length > 0 ? dialogs : [...document.querySelectorAll(DIALOG_857)];
  }
  function dialogButton(dialog, kind) {
    return dialog.querySelector(kind === "confirm" ? DIALOG_CONFIRM : DIALOG_CANCEL) ?? dialog.querySelector(DIALOG_BUTTONS_857[kind]) ?? void 0;
  }
  function isConflictDialog(dialog) {
    return CONFLICT_PATTERN.test(dialog.textContent ?? "");
  }
  function isDiscardChangesDialog(dialog) {
    return DISCARD_CHANGES_PATTERN.test(dialog.textContent ?? "");
  }
  function dialogText(dialog) {
    const body = dialog.querySelector('[data-testid="body"]') ?? dialog.querySelector(DIALOG_BODY_857) ?? dialog;
    return (body.textContent ?? "").replaceAll(/\s+/g, " ").trim().slice(0, 120);
  }
  async function waitForVisible(check, timeout, { interval = 50, maxWait = 5 * 6e4 } = {}) {
    const start = Date.now();
    let remaining = timeout;
    let last = start;
    const restart = () => {
      remaining = timeout;
      last = Date.now();
    };
    for (; ; ) {
      const value = check(restart);
      if (value !== void 0) {
        return value;
      }
      const now = Date.now();
      if (document.visibilityState !== "hidden") {
        remaining -= now - last;
      }
      last = now;
      if (remaining <= 0 || now - start >= maxWait) {
        return void 0;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, interval);
      });
    }
  }
  async function waitFor(check, timeout, interval = 50) {
    const deadline = Date.now() + timeout;
    for (; ; ) {
      const value = check();
      if (value !== void 0) {
        return value;
      }
      if (Date.now() >= deadline) {
        return void 0;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, interval);
      });
    }
  }

  // shared/protocol.ts
  var isObj = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  var isString = (value) => typeof value === "string";
  var isNumber = (value) => typeof value === "number";
  var isBoolean = (value) => typeof value === "boolean";
  var isOptional = (value, check) => value === void 0 || check(value);
  var isSelection = (value) => isObj(value) && isNumber(value.start) && isNumber(value.end);
  var isAxelorMeta = (value) => isObj(value) && isString(value.origin) && isString(value.model) && isNumber(value.id) && isString(value.field) && isNumber(value.version) && isString(value.language) && isString(value.recordName);
  var isTextMessage = (value) => isOptional(value.title, isString) && isOptional(value.url, isString) && isOptional(value.syntax, isString) && isString(value.text) && Array.isArray(value.selections) && value.selections.every(isSelection) && isOptional(value.axelor, isAxelorMeta);
  var SAVE_ERRORS = ["conflict", "readonly", "other"];
  var coordinate = (n) => isNumber(n) && Number.isSafeInteger(n) && n >= 0;
  var validModel = (name) => isString(name) && /^(?:[A-Za-z_]\w*\.)+[A-Za-z_]\w*$/.test(name);
  var validItem = (item) => isObj(item) && isString(item.label) && ["kind", "insertText", "detail", "documentation", "filterText"].every((k) => isOptional(item[k], isString)) && ["snippet", "suggest"].every((k) => isOptional(item[k], isBoolean)) && ["start", "end"].every((k) => isOptional(item[k], coordinate));
  function isTypedMessage(value) {
    switch (value.type) {
      case "assist":
        if (!coordinate(value.id)) return false;
        switch (value.op) {
          case "complete":
          case "hover":
            return coordinate(value.revision) && coordinate(value.line) && coordinate(value.column) && value.line !== 0 && value.column !== 0;
          case "models":
            return true;
          case "fields":
            return validModel(value.model);
          case "preview":
            return validModel(value.model) && isString(value.key) && /^(?:[A-Za-z_]\w*)?$/.test(value.key);
          default:
            return false;
        }
      case "assisted":
        return coordinate(value.id) && Array.isArray(value.items) && value.items.every(validItem) && isOptional(value.incomplete, isBoolean) && isOptional(value.failed, isBoolean);
      case "remoteVersion":
        return isNumber(value.version) && isString(value.updatedBy) && isString(value.updatedOn) && isString(value.serverText);
      case "saveResult":
        return isBoolean(value.ok) && isOptional(value.version, isNumber) && isOptional(value.serverText, isString) && (value.error === void 0 || isString(value.error) && SAVE_ERRORS.includes(value.error)) && isOptional(value.message, isString);
      case "reloaded":
        return isNumber(value.version) && isString(value.text);
      case "confirmDeclined":
        return true;
      case "save":
        return true;
      case "reloadAndApply":
        return isString(value.text);
      case "config":
        return isBoolean(value.saveToAxelor) && isNumber(value.pollSeconds);
      case "focus":
        return true;
      default:
        return false;
    }
  }
  function parseMessage(raw) {
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      return void 0;
    }
    if (!isObj(value)) {
      return void 0;
    }
    if ("type" in value) {
      return isTypedMessage(value) ? value : void 0;
    }
    return isTextMessage(value) ? value : void 0;
  }

  // userscript/src/diagnostics.ts
  var ORIGIN_REJECTED_CODE = 4003;
  var NotBridgeError = class extends Error {
  };
  var LocalNetworkBlockedError = class extends Error {
  };
  var MonacoMissingError = class extends Error {
    constructor() {
      super("Aucune API d'éditeur de code trouvée sur cette page.");
    }
  };
  function diagnose(error, stage, { port: port2 = 4001, origin = window.location.origin } = {}) {
    if (stage === "monaco" || error instanceof MonacoMissingError) {
      return { code: "monaco-missing", message: "Aucune API d'éditeur de code trouvée sur cette page." };
    }
    if (stage === "socket" && error?.code !== ORIGIN_REJECTED_CODE) {
      return { code: "vscode-not-running", message: notRunning(port2) };
    }
    if (stage === "socket") {
      return { code: "origin-rejected", message: `VS Code a refusé cette page. Ajoutez ${origin} à axelorBridge.allowedOrigins.` };
    }
    if (error instanceof LocalNetworkBlockedError) {
      return { code: "local-network-blocked", message: "Le navigateur a bloqué l'accès à VS Code. Autorisez l'accès au réseau local pour ce site." };
    }
    if (error instanceof NotBridgeError || error instanceof SyntaxError) {
      return {
        code: "not-axelor-bridge",
        message: `Autre chose répond sur le port ${port2} (peut-être l'extension officielle GhostText). Désactivez-la ou modifiez axelorBridge.serverPort. Puis définissez localStorage['axelorBridge.port'] sur le même port pour ce site.`
      };
    }
    return { code: "vscode-not-running", message: notRunning(port2) };
  }
  var notRunning = (port2) => `VS Code est injoignable sur le port ${port2}.
VS Code est-il ouvert avec l'extension Axelor Bridge ?`;
  async function localNetworkDenied() {
    try {
      const status = await navigator.permissions.query({ name: "local-network-access" });
      return status.state === "denied";
    } catch {
      return false;
    }
  }

  // userscript/src/engine.js
  var GROOVY_LANG = "groovy";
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
  function models2() {
    return cached("models", async () => {
      const { data } = await api("meta/models");
      if (!Array.isArray(data)) throw Error("Catalogue des modèles indisponible.");
      return [...new Set(data.filter((n) => typeof n === "string" && /^(?:[A-Za-z_]\w*\.)+[A-Za-z_]\w*$/.test(n)))];
    });
  }
  function resolveModel2(names, raw) {
    const name = raw.replace(/\.class$/, "");
    if (names.includes(name)) return name;
    const matches = names.filter((n) => simple(n) === name);
    return matches.length === 1 ? matches[0] : null;
  }
  async function fields(name) {
    const names = await models2();
    const model = resolveModel2(names, name);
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
    if (!(await models2()).includes(name) || key && !(await previewFields(name)).some((f) => f.name === key)) {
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
    const model = views && owner ? resolveModel2(await models2(), owner) : null;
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
  function createProvider(L, bridge = false, domainPath2) {
    const K = L.CompletionItemKind;
    function snippet(label2, body, detail, kind = K.Snippet) {
      return {
        label: label2,
        kind,
        detail,
        insertText: body.replace(/\$(?=[a-zA-Z_])/g, "\\$").replace(/#(\d+)/g, (_, n) => "$" + n),
        insertTextRules: L.CompletionItemInsertTextRule.InsertAsSnippet
      };
    }
    const xml = xmlSnippets.map(([k, v]) => snippet(k, v, "Extrait XML Axelor"));
    const groovy = [
      ...GROOVY_SNIPPETS.map(([k, v]) => snippet(k, v, v.startsWith("$em") ? help.$em : "Extrait Groovy")),
      ...Object.entries(help).map(([label2, detail]) => ({ label: label2, detail, kind: K.Variable, insertText: label2 })),
      ...[...GROOVY_KEYWORDS, ...GROOVY_LITERALS, ...GROOVY_TYPES].map((label2) => ({ label: label2, kind: K.Keyword, insertText: label2 }))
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
      ] : Object.entries(variables).map(([label2, detail]) => ({ label: label2, kind: K.Variable, insertText: label2, detail }));
      return [repoItem, ...items];
    }
    const attrItems = Object.entries(ATTRS).map(([label2, detail]) => ({
      label: label2,
      detail,
      insertText: label2,
      kind: K.Property
    }));
    const responseFields = /* @__PURE__ */ new Set(["setValue", "setAttr", "setHidden", "setRequired", "setReadonly", "setColor"]);
    const empty = { suggestions: [] };
    const provider2 = {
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
          return result((await models2()).map((n) => ({
            label: qualified ? n : simple(n),
            filterText: qualified ? n : simple(n),
            insertText: n,
            kind: K.Class,
            detail: n
          })), prefix);
        });
        const paths = (type, match, kind = "field") => safe(async () => {
          if (!match || !type || kind === "update" && match[1]) return empty;
          const list = await pathFields(type, match[1], token, ["filter", "order", "select"].includes(kind));
          const usable = list.filter((f) => {
            if (kind === "update") return !f.protected && !/_TO_MANY$/.test(f.type);
            if (kind === "order" || kind === "select") return f.type !== "BINARY" && !f.virtual;
            return true;
          });
          return result(usable.map(fieldItem), match[2]);
        });
        const path = (type, text, kind) => paths(type, text.match(pathEnd), kind);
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
            return paths(type, match, "filter");
          }
          const view = a === "name" && x.name === "view";
          if (view || a === "name" && x.name === "action" || /^on(?:Click|Change|Load|New|Save|Select|TabSelect|Search|Open|Refresh|Focus|Blur)$/.test(a || "")) {
            const prefix = v.split(",").pop().trimStart();
            return safe(async () => {
              const entries = await metaNames(view, prefix, owner, x.attrs.type, stale);
              return result(entries.map(([label2, detail]) => ({ label: label2, detail, kind: K.Reference, insertText: label2 })), prefix, 0, true);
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
          if (method === "filter" && arg === 0) return paths(t, filterPath(quote), "filter");
          if (method === "order" && arg === 0) {
            const value = quote.replace(/^-/, "");
            if (value.startsWith("self.")) return empty;
            return path(t, value, "order");
          }
          if (method === "select") return path(t, quote, "select");
          if (method === "update" && arg === 0) return path(t, quote.replace(/^self\./, ""), "update");
          if (method === "bind" && arg === 0) return result(parameters(t).map((label2) => ({
            label: label2,
            insertText: label2,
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
        const vars = [...state.env].filter(([, t2]) => t2).map(([label2, t2]) => ({
          label: label2,
          insertText: label2,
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
    return provider2;
  }

  // userscript/src/jpql.js
  var JPQL_LANG = "axelor-jpql";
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

  // userscript/src/assistance.ts
  enableEditorLanguages(JPQL_LANG);
  var provider = createProvider({
    CompletionItemKind: new Proxy({}, { get: (_, name) => String(name) }),
    CompletionItemInsertTextRule: { InsertAsSnippet: 1 }
  }, true, domainPath);
  async function assist(request, text, language) {
    const reply = { type: "assisted", id: request.id, items: [] };
    switch (request.op) {
      case "models":
        reply.items = (await models2()).map((label2) => ({ label: label2 }));
        return reply;
      case "fields":
        reply.items = (await previewFields(request.model)).map((f) => ({ label: f.name, detail: f.label }));
        return reply;
      case "preview": {
        const { rows } = await previewRows(request.model, request.key);
        reply.items = rows.map(([label2, detail]) => ({ label: label2, detail }));
        return reply;
      }
    }
    if (request.revision !== textRevision(text)) return reply;
    const lines = text.split(/\r\n?|\n/);
    const { line, column } = request;
    if (line > lines.length || column > lines[line - 1].length + 1) return reply;
    const model = {
      getLineContent: (number) => lines[number - 1],
      getLineCount: () => lines.length,
      getLanguageId: () => language
    };
    const position = { lineNumber: line, column };
    if (request.op === "hover") {
      const hover = await provider.provideHover(model, position);
      reply.items = hover?.contents.map(({ value }) => ({ label: value })) ?? [];
    } else {
      const result = await provider.provideCompletionItems(model, position);
      reply.incomplete = result.incomplete;
      reply.items = result.suggestions.map((item) => ({
        label: item.label,
        kind: item.kind,
        insertText: item.insertText,
        filterText: item.filterText,
        detail: item.detail,
        documentation: item.documentation,
        snippet: item.insertTextRules === 1,
        suggest: item.command?.id === "editor.action.triggerSuggest",
        start: item.range.startColumn - 1,
        end: item.range.endColumn - 1
      }));
    }
    return reply;
  }

  // userscript/src/log.ts
  var LOG_PREFIX = "[Axelor ↔ VS Code]";
  var BUILD_ID = true ? "0.3.1 2026-12-22T09:50:56.563Z" : "dev";
  function log(...parts) {
    console.info(LOG_PREFIX, ...parts);
  }
  function excerpt(text, length = 80) {
    return (text ?? "").replaceAll(/\s+/g, " ").trim().slice(0, length);
  }

  // userscript/src/ui.ts
  var BUTTON_LABEL = "Modifier dans VS Code";
  var CONNECTED_LABEL = "Connecté à VS Code (cliquer pour arrêter)";
  var CONNECTING_LABEL = "Connexion à VS Code…";
  var ATTRIBUTE = "data-axelor-bridge";
  function toastHost() {
    let host = document.querySelector(`[${ATTRIBUTE}="toasts"]`);
    if (!host) {
      host = document.createElement("div");
      host.setAttribute(ATTRIBUTE, "toasts");
      Object.assign(host.style, {
        position: "fixed",
        right: "16px",
        bottom: "16px",
        zIndex: "2147483647",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        maxWidth: "420px"
      });
      document.body.append(host);
    }
    return host;
  }
  function toast(message, kind = "info", timeout = kind === "error" ? 15e3 : 5e3) {
    const element = document.createElement("div");
    element.setAttribute(ATTRIBUTE, "toast");
    element.dataset.kind = kind;
    element.setAttribute("role", kind === "error" ? "alert" : "status");
    element.textContent = `Axelor ↔ VS Code : ${message}`;
    element.title = "Cliquer pour fermer";
    Object.assign(element.style, {
      padding: "10px 14px",
      borderRadius: "6px",
      font: "13px/1.4 system-ui, sans-serif",
      whiteSpace: "pre-line",
      color: "#fff",
      background: kind === "error" ? "#b3261e" : "#1f6feb",
      boxShadow: "0 2px 8px rgba(0,0,0,.3)",
      cursor: "pointer"
    });
    element.addEventListener("click", () => {
      element.remove();
    });
    toastHost().append(element);
    setTimeout(() => {
      element.remove();
    }, timeout);
    return element;
  }
  function showDiagnostic(message) {
    console.warn(`Axelor ↔ VS Code: ${message}`);
    return toast(message, "error");
  }
  function isBridgeNode(node) {
    const element = node instanceof Element ? node : node.parentElement;
    return Boolean(element?.closest(`[${ATTRIBUTE}]`));
  }
  function addButton(editor, onClick) {
    const container = editor.parentElement ?? editor;
    const header = panelHeader(container);
    const host = header ?? container;
    const existing = host.querySelector(`:scope > [${ATTRIBUTE}="button"]`);
    if (existing) {
      return existing;
    }
    if (getComputedStyle(host).position === "static") {
      host.style.position = "relative";
    }
    ensureStyles();
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute(ATTRIBUTE, "button");
    button.dataset.state = "idle";
    Object.assign(button.style, {
      position: "absolute",
      zIndex: "20",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      width: "30px",
      height: "30px",
      padding: "0",
      borderRadius: "var(--bs-border-radius, 4px)",
      font: `${ICON_SIZE}px/1 "Material Symbols Outlined"`,
      fontFeatureSettings: '"liga"',
      cursor: "pointer",
      boxShadow: "0 1px 3px rgba(0,0,0,.25)"
    });
    label(button, "idle");
    paint(button, "idle");
    place(button, Boolean(header));
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const current = container.querySelector(":scope > .monaco-editor[data-uri]") ?? container.querySelector(".monaco-editor[data-uri]");
      if (current) {
        onClick(current);
      }
    });
    host.append(button);
    return button;
  }
  var STYLE_ID = "style";
  var BUTTON_SELECTOR = `[${ATTRIBUTE}="button"]`;
  function ensureStyles() {
    if (document.querySelector(`[${ATTRIBUTE}="${STYLE_ID}"]`)) {
      return;
    }
    const style = document.createElement("style");
    style.setAttribute(ATTRIBUTE, STYLE_ID);
    style.textContent = `
${BUTTON_SELECTOR}[data-state="idle"]:is(:hover, :focus-visible) { background: color-mix(in srgb, var(--bs-body-color, #888) 14%, var(--bs-body-bg, transparent)) !important; }
${BUTTON_SELECTOR}[data-state="connected"]:is(:hover, :focus-visible) { filter: brightness(.9); }
${BUTTON_SELECTOR}:not(:disabled):active { filter: brightness(.94); }
${BUTTON_SELECTOR}:focus-visible { outline: 2px solid var(--bs-body-color, currentColor); outline-offset: 2px; }
${BUTTON_SELECTOR}[data-state="connecting"] { cursor: progress !important; }
`;
    document.head.append(style);
  }
  var ICON_SIZE = 20;
  var BUTTON_SIZE = 30;
  var ICONS = { idle: "code", connecting: "sync", connected: "link" };
  function label(button, state) {
    const text = state === "connected" ? CONNECTED_LABEL : state === "connecting" ? CONNECTING_LABEL : BUTTON_LABEL;
    button.textContent = ICONS[state];
    button.title = text;
    button.setAttribute("aria-label", text);
  }
  function panelHeader(container) {
    return container.closest('[class*="_panel_"]')?.querySelector(':scope > [class*="_header_"]') ?? void 0;
  }
  function place(button, hostIsHeader) {
    button.style.top = hostIsHeader ? `calc(50% - ${BUTTON_SIZE / 2}px)` : "6px";
    button.style.right = hostIsHeader ? "8px" : "18px";
  }
  function paint(button, state) {
    const connected = state === "connected";
    Object.assign(button.style, {
      border: `1px solid ${connected ? "var(--bs-primary, #3c8dbc)" : "var(--bs-border-color, #ccc)"}`,
      background: connected ? "var(--bs-primary, #3c8dbc)" : "var(--bs-body-bg, transparent)",
      color: connected ? "#fff" : "var(--bs-body-color, inherit)",
      opacity: state === "connecting" ? "0.6" : "1"
    });
  }
  function setButtonState(button, state) {
    if (button.dataset.state === state) {
      return;
    }
    button.dataset.state = state;
    paint(button, state);
    label(button, state);
    button.disabled = state === "connecting";
  }

  // userscript/src/session.ts
  var SocketClosedError = class extends Error {
    constructor(code, reason) {
      super(`VS Code closed the connection (code ${code}${reason ? `: ${reason}` : ""})`);
      this.code = code;
      this.reason = reason;
    }
  };
  var THROTTLE_MS = 50;
  var EDIT_MODE_TIMEOUT = 3e3;
  var SAVE_TIMEOUT = 15e3;
  var SAVE_POLL_MS = 100;
  var SAVE_NOOP_AFTER = 1500;
  var RELOAD_TIMEOUT = 5e3;
  var RELOAD_SETTLE_MS = 400;
  var HOST = "127.0.0.1";
  var sleep = async (ms) => new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
  var errorText = (error) => error instanceof Error ? error.message : String(error);
  function monacoApi() {
    return window.monaco;
  }
  var Session = class {
    constructor(element, port2) {
      this.element = element;
      this.port = port2;
      __publicField(this, "state", "connecting");
      /** Notified on every state change (main.ts refreshes the buttons). */
      __publicField(this, "onStateChange");
      /** Stage reached by `start()`; the failing stage when it reports a diagnostic. */
      __publicField(this, "stage", "monaco");
      /** Record field edited; `''` until `resolveField` finds it when the page does not name it (AOS 8.5.7). */
      __publicField(this, "field");
      __publicField(this, "info");
      __publicField(this, "model");
      __publicField(this, "subscription");
      __publicField(this, "socket");
      __publicField(this, "observer");
      __publicField(this, "pollTimer");
      __publicField(this, "sendTimer");
      __publicField(this, "recordId", 0);
      __publicField(this, "modelName", "");
      __publicField(this, "recordName", "");
      __publicField(this, "version", 0);
      __publicField(this, "pollSeconds", 30);
      __publicField(this, "gotReply", false);
      __publicField(this, "stopped", false);
      __publicField(this, "saving", false);
      __publicField(this, "polling", false);
      /** True while reloadAndApply refreshes the form (its edits are Axelor's, not the user's). */
      __publicField(this, "reloading", false);
      /** Latest VS Code text waiting for the form to become editable. */
      __publicField(this, "pendingText");
      /** The text VS Code holds as far as this page knows: last sent to it or applied from it. */
      __publicField(this, "syncedText");
      /**
       * Server texts of a Reload & apply that gave up: a throttled Axelor may still load them later. That
       * edit is Axelor's, not the user's, so it is not sent to VS Code (it would overwrite the VS Code text).
       */
      __publicField(this, "staleReloadTexts", []);
      __publicField(this, "queue", Promise.resolve());
      /** How long reloadAndApply waits for Axelor to show the server text (tests shorten it). */
      __publicField(this, "reloadTimeout", RELOAD_TIMEOUT);
      this.info = editorInfo(element);
      this.field = this.info?.field ?? "";
    }
    /** Connects to VS Code. Failures are reported in the page (never thrown) and end the session. */
    async start() {
      try {
        this.stage = "monaco";
        const target = parseHash(window.location.hash);
        if (!this.info || !target) {
          throw new Error("Ouvrez la fiche dans sa vue formulaire pour modifier ce champ dans VS Code.");
        }
        this.attach(this.element);
        if (!this.model) {
          throw new MonacoMissingError();
        }
        this.stage = "record";
        this.recordId = target.id;
        this.modelName = await resolveModel(target.action);
        if (this.field === "") {
          this.field = await this.resolveField();
        }
        const record = await fetchRecord(this.modelName, this.recordId, this.field);
        this.version = record.version;
        this.recordName = record.name;
        this.stage = "ping";
        const ping = await this.ping();
        this.stage = "socket";
        await this.connect(ping.WebSocketPort ?? this.port);
        if (this.stopped) {
          return;
        }
        this.observe();
        this.restartPolling();
        this.setState("connected");
      } catch (error) {
        if (!this.stopped) {
          this.report(this.stage, error);
          this.stop();
        }
      }
    }
    stop() {
      if (this.stopped) {
        return;
      }
      this.stopped = true;
      this.observer?.disconnect();
      this.subscription?.dispose();
      this.subscription = void 0;
      clearInterval(this.pollTimer);
      clearTimeout(this.sendTimer);
      const { socket } = this;
      this.socket = void 0;
      if (socket && socket.readyState !== WebSocket.CLOSED) {
        socket.close();
      }
      clearCatalog();
      this.setState("closed");
    }
    // ---- Connection -------------------------------------------------------------------------
    async ping() {
      let response;
      try {
        response = await fetch(`http://${HOST}:${this.port}/`);
      } catch (error) {
        throw await localNetworkDenied() ? new LocalNetworkBlockedError(errorText(error)) : error;
      }
      if (!response.ok) {
        throw new NotBridgeError(`HTTP ${response.status} from port ${this.port}`);
      }
      let body;
      try {
        body = await response.json();
      } catch {
        throw new NotBridgeError("Ping reply is not JSON");
      }
      if (body?.Axelor !== true) {
        throw new NotBridgeError('Ping reply lacks "Axelor": true');
      }
      return body;
    }
    /** Opens the socket and sends the first text message; resolves once it is sent. */
    async connect(port2) {
      return new Promise((resolve, reject) => {
        const socket = new WebSocket(`ws://${HOST}:${port2}`);
        this.socket = socket;
        let opened = false;
        socket.onopen = () => {
          opened = true;
          this.sendText();
          resolve();
        };
        socket.onmessage = (event) => {
          this.gotReply = true;
          this.handle(String(event.data));
        };
        socket.onerror = () => {
          if (!opened) {
            reject(new Error(`Impossible d'ouvrir un WebSocket vers ${HOST}:${port2}`));
          }
        };
        socket.onclose = (event) => {
          if (this.socket !== socket || this.stopped) {
            return;
          }
          const error = new SocketClosedError(event.code, event.reason);
          if (!opened) {
            reject(error);
            return;
          }
          if (this.gotReply) {
            toast("Déconnecté de VS Code.");
          } else {
            this.report("socket", error);
          }
          this.socket = void 0;
          this.stop();
        };
      });
    }
    /** The record field holding the editor's text, when the page does not name it (AOS 8.5.7). Refuses unless exactly one matches. */
    async resolveField() {
      const fields2 = matchField(await fetchRecordFields(this.modelName, this.recordId), this.currentText());
      if (fields2.length === 1) {
        return fields2[0];
      }
      throw new Error(fields2.length === 0 ? "Champ introuvable : le texte de l'éditeur ne correspond à aucun champ de la fiche. Enregistrez ou actualisez la fiche, puis réessayez." : `Champ ambigu : le texte de l'éditeur correspond à plusieurs champs (${fields2.join(", ")}). Modification dans VS Code impossible sur cette version d'Axelor.`);
    }
    /** Single place where failures become page diagnostics. */
    report(stage, error) {
      if (stage === "record") {
        showDiagnostic(`${errorText(error)} [${stage}]`);
        return;
      }
      if (stage === "monaco" && !(error instanceof MonacoMissingError)) {
        showDiagnostic(errorText(error));
        return;
      }
      showDiagnostic(diagnose(error, stage, { port: this.port, origin: window.location.origin }).message);
    }
    setState(state) {
      this.state = state;
      this.onStateChange?.(state);
    }
    send(message) {
      if (this.socket?.readyState === WebSocket.OPEN) {
        this.socket.send(JSON.stringify(message));
      }
    }
    // ---- Editor attachment ------------------------------------------------------------------
    modelFor(uri) {
      const monaco = monacoApi();
      if (!monaco) {
        return void 0;
      }
      return monaco.editor.getModel(monaco.Uri ? monaco.Uri.parse(uri) : uri) ?? void 0;
    }
    /** Listens to the editor's model; used at start and after Axelor re-renders the field. */
    attach(element) {
      const info = editorInfo(element);
      const model = info && this.modelFor(info.uri);
      if (!info || !model) {
        return false;
      }
      this.subscription?.dispose();
      this.element = element;
      this.info = info;
      this.model = model;
      this.subscription = model.onDidChangeContent((event) => {
        if (!event.isFlush && !this.reloading) {
          this.scheduleSend();
        }
      });
      return true;
    }
    /** Re-attaches silently when Axelor replaces the editor or its model; stops if the record changed. */
    observe() {
      this.observer = new MutationObserver(() => {
        this.reattachIfNeeded();
      });
      this.observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-uri"] });
    }
    reattachIfNeeded() {
      if (this.stopped) {
        return;
      }
      if (this.element.isConnected && this.element.dataset.uri === this.info?.uri) {
        return;
      }
      const target = parseHash(window.location.hash);
      if (target?.id !== this.recordId) {
        toast(`Modification de ${this.recordName} dans VS Code arrêtée (le formulaire a changé).`);
        this.stop();
        return;
      }
      const named = findEditors(document).filter((element) => editorInfo(element)?.field === this.field);
      const unnamed = findEditors(document).filter((element) => editorInfo(element)?.field === "");
      const replacement = named[0] ?? (unnamed.length === 1 ? unnamed[0] : void 0);
      if (replacement && this.attach(replacement) && this.pendingText !== void 0) {
        this.enqueue(async () => {
          if (this.pendingText !== void 0) {
            await this.applyIncoming(this.pendingText);
          }
        });
      }
    }
    editorPresent() {
      return Boolean(this.model) && this.element.isConnected;
    }
    currentText() {
      return this.model?.getValue() ?? "";
    }
    selections() {
      try {
        const editor = monacoApi()?.editor.getEditors?.().find((candidate) => candidate.getModel() === this.model);
        const model = this.model;
        if (!editor?.getSelections || !model?.getOffsetAt) {
          return [];
        }
        return (editor.getSelections() ?? []).map((selection) => ({
          start: model.getOffsetAt(selection.getStartPosition()),
          end: model.getOffsetAt(selection.getEndPosition())
        }));
      } catch {
        return [];
      }
    }
    meta() {
      return {
        origin: window.location.origin,
        model: this.modelName,
        id: this.recordId,
        field: this.field,
        version: this.version,
        language: detectLanguage(this.currentText(), this.info?.language ?? "plaintext"),
        recordName: this.recordName
      };
    }
    scheduleSend() {
      this.sendTimer ?? (this.sendTimer = setTimeout(() => {
        this.flushSend();
      }, THROTTLE_MS));
    }
    /** Sends the edit scheduled by `scheduleSend` now, unless it is a late reload by Axelor. */
    flushSend() {
      clearTimeout(this.sendTimer);
      this.sendTimer = void 0;
      const current = this.currentText();
      if (this.staleReloadTexts.some((text) => sameText(text, current))) {
        this.staleReloadTexts = [];
        log("late Axelor reload (after giving up) not sent to VS Code");
        return;
      }
      this.sendText();
    }
    /** Every text message carries the Axelor meta, so VS Code always learns the latest version. */
    sendText() {
      this.syncedText = this.currentText();
      this.send({
        assistance: true,
        title: document.title,
        url: window.location.href,
        // Keep meta.language for the history path. Syntax describes the whole document.
        syntax: this.info?.language ?? "plaintext",
        text: this.currentText(),
        selections: this.selections(),
        axelor: this.meta()
      });
    }
    // ---- Messages from VS Code --------------------------------------------------------------
    handle(raw) {
      const message = parseMessage(raw);
      if (!message) {
        return;
      }
      if (!("type" in message)) {
        const { text } = message;
        this.enqueue(async () => this.applyIncoming(text));
        return;
      }
      this.handleTyped(message);
    }
    handleTyped(message) {
      switch (message.type) {
        case "assist": {
          const socket = this.socket;
          void this.queue.then(async () => {
            if (socket !== this.socket || this.state !== "connected") return;
            const text = this.currentText();
            const result = await assist(message, text, this.info?.language ?? "plaintext").catch(() => ({ type: "assisted", id: message.id, items: [], failed: true }));
            if (socket === this.socket && this.state === "connected" && text === this.currentText()) this.send(result);
          });
          break;
        }
        case "config": {
          this.pollSeconds = message.pollSeconds;
          if (this.state === "connected") {
            this.restartPolling();
          }
          break;
        }
        case "focus": {
          void this.poll();
          break;
        }
        case "save": {
          this.enqueue(async () => this.save());
          break;
        }
        case "reloadAndApply": {
          const { text } = message;
          this.enqueue(async () => this.reloadAndApply(text));
          break;
        }
        default: {
          break;
        }
      }
    }
    enqueue(task) {
      this.queue = this.queue.then(task).catch((error) => {
        console.error("Axelor ↔ VS Code:", error);
      });
    }
    /** Applies VS Code text: never empties the editor, asks before large removals, needs edit mode. */
    async applyIncoming(text) {
      const current = this.currentText();
      if (text === current) {
        this.pendingText = void 0;
        this.syncedText = text;
        return;
      }
      const decision = checkChange(current, text);
      if (decision === "block") {
        console.warn(`Axelor ↔ VS Code: ignored empty text from VS Code for field "${this.field}".`);
        return;
      }
      if (decision === "confirm" && !window.confirm(`VS Code a envoyé une version de « ${this.field} » qui supprime plus de la moitié du code. L'appliquer ?`)) {
        this.send({ type: "confirmDeclined" });
        return;
      }
      if (this.info?.readonly || editorInfo(this.element)?.readonly) {
        const waiting = this.pendingText !== void 0;
        this.pendingText = text;
        if (waiting) {
          return;
        }
        if (!await this.ensureEditable()) {
          showDiagnostic(`Le formulaire est en lecture seule : le texte de VS Code n'a pas été appliqué à « ${this.field} ». Cliquez sur Modifier dans Axelor ; la prochaine modification de VS Code sera appliquée.`);
          this.pendingText = void 0;
          return;
        }
        if (this.pendingText === void 0) {
          return;
        }
        text = this.pendingText;
      }
      this.pendingText = void 0;
      this.staleReloadTexts = [];
      this.syncedText = text;
      this.model?.setValue(text);
    }
    /** Switches the form to edit mode if needed; true once the field's editor is editable. */
    async ensureEditable() {
      if (!editorInfo(this.element)?.readonly) {
        return true;
      }
      if (!clickToolbar("edit", toolbarRoot(this.element))) {
        return false;
      }
      const editable = await waitFor(() => {
        this.reattachIfNeeded();
        const info = editorInfo(this.element);
        return info && !info.readonly ? info : void 0;
      }, EDIT_MODE_TIMEOUT);
      if (editable) {
        this.info = editable;
      }
      return Boolean(editable) && !this.stopped;
    }
    // ---- Record version, save and reload ----------------------------------------------------
    restartPolling() {
      clearInterval(this.pollTimer);
      this.pollTimer = void 0;
      if (this.pollSeconds > 0) {
        this.pollTimer = setInterval(() => {
          void this.poll();
        }, this.pollSeconds * 1e3);
      }
    }
    async readRecord() {
      return fetchRecord(this.modelName, this.recordId, this.field);
    }
    /** Tells VS Code when someone else saved a newer version of the record. */
    async poll() {
      if (this.polling || this.saving || this.reloading || this.stopped || !this.modelName) {
        return;
      }
      this.polling = true;
      try {
        if (this.sendTimer !== void 0) {
          this.flushSend();
        }
        const record = await this.readRecord();
        if (record.version <= this.version || this.saving || this.reloading) {
          return;
        }
        this.version = record.version;
        const current = this.currentText();
        if (sameText(record.text, current) && sameText(current, this.syncedText ?? current)) {
          this.send({ type: "saveResult", ok: true, version: record.version, serverText: record.text });
          return;
        }
        this.sendRemoteVersion(record);
      } catch (error) {
        console.warn("Axelor ↔ VS Code: could not check the record version", error);
      } finally {
        this.polling = false;
      }
    }
    sendRemoteVersion(record) {
      log("remote version", `v${record.version}`);
      this.send({
        type: "remoteVersion",
        version: record.version,
        updatedBy: record.updatedBy,
        updatedOn: record.updatedOn,
        serverText: record.text
      });
    }
    /** Clicks Axelor's save and reports the outcome: new version, conflict, or failure. */
    async save() {
      if (!toolbarButton("save", toolbarRoot(this.element))) {
        const readonly = Boolean(editorInfo(this.element)?.readonly);
        this.send({
          type: "saveResult",
          ok: false,
          error: readonly ? "readonly" : "other",
          message: readonly ? "the form is in read-only mode" : "Axelor's Save button was not found"
        });
        return;
      }
      this.saving = true;
      try {
        const before = this.version;
        const dialogsBefore = new Set(openDialogs());
        const started = Date.now();
        let last;
        clickToolbar("save", toolbarRoot(this.element));
        while (Date.now() - started < SAVE_TIMEOUT && !this.stopped) {
          await sleep(SAVE_POLL_MS);
          const dialogs = openDialogs().filter((dialog) => !dialogsBefore.has(dialog));
          const conflict = dialogs.find((dialog) => isConflictDialog(dialog));
          if (conflict) {
            dialogButton(conflict, "cancel")?.click();
            const server = await this.readRecord();
            this.send({ type: "saveResult", ok: false, error: "conflict", serverText: server.text, message: "quelqu'un d'autre a enregistré cette fiche" });
            return;
          }
          if (dialogs.length > 0) {
            this.send({ type: "saveResult", ok: false, error: "other", message: dialogs[0].textContent?.trim() ?? "Axelor a affiché une erreur" });
            return;
          }
          const record = await this.readRecord();
          last = record;
          const ours = sameText(record.text, this.currentText());
          if (ours && (record.version > before || Date.now() - started > SAVE_NOOP_AFTER)) {
            this.version = Math.max(this.version, record.version);
            this.send({ type: "saveResult", ok: true, version: this.version, serverText: record.text });
            return;
          }
        }
        if (last && last.version > before) {
          this.send({ type: "saveResult", ok: false, error: "conflict", serverText: last.text, message: "quelqu'un d'autre a enregistré cette fiche" });
          return;
        }
        this.send({ type: "saveResult", ok: false, error: "other", message: "Axelor n'a pas confirmé l'enregistrement à temps" });
      } finally {
        this.saving = false;
      }
    }
    /** Reloads the record in Axelor (discarding browser edits), then applies `text` from VS Code. */
    async reloadAndApply(text) {
      this.reloading = true;
      try {
        await this.reloadAndApplyNow(text);
      } finally {
        this.reloading = false;
      }
    }
    async reloadAndApplyNow(text) {
      this.staleReloadTexts = [];
      log(
        "reloadAndApply received",
        `visibility=${document.visibilityState}`,
        `form=vscode? ${sameText(this.currentText(), this.syncedText ?? "")}`,
        `edit=${this.info ? !editorInfo(this.element)?.readonly : "no editor"}`,
        `known=v${this.version}`
      );
      const server = await this.readRecord();
      const before = this.currentText();
      log("server", `v${server.version}`, `form=server? ${sameText(before, server.text)}`);
      const dialogsBefore = new Set(openDialogs());
      const clicked = await clickToolbarAsync("refresh", toolbarRoot(this.element));
      log("refresh clicked", clicked ? "ok" : "not found");
      const clickedAt = performance.now();
      const item = toolbarRoot(this.element).querySelector('[data-testid="item:refresh"]');
      log("refresh item", item ? `${item.tagName} html=${item.outerHTML.slice(0, 250)}` : "gone");
      const netSince = () => performance.getEntriesByType("resource").filter((e) => e.startTime >= clickedAt && /ws\//.test(e.name)).map((e) => e.name.replace(/^.*\/ws\//, "")).join(",");
      if (!clicked) {
        showDiagnostic("Action Actualiser d'Axelor introuvable ; rechargez la fiche manuellement. [raison : actualiser introuvable]");
        return;
      }
      let unexpected;
      let leftOpen;
      let latest = server;
      let fetching = false;
      let fetchedAt = 0;
      const refreshLatest = () => {
        if (fetching || Date.now() - fetchedAt < 1e3) {
          return;
        }
        fetching = true;
        fetchedAt = Date.now();
        void this.readRecord().then((record) => {
          if (record.version > latest.version) {
            latest = record;
          }
        }).catch(() => void 0).finally(() => {
          fetching = false;
        });
      };
      const confirmed = /* @__PURE__ */ new WeakSet();
      const seen = /* @__PURE__ */ new WeakSet();
      let visibleMs = 0;
      let lastCheck = Date.now();
      let loggedSecond = -1;
      let loggedAt = 0;
      let retries = 0;
      let dialogsSeen = 0;
      let retryAtMs = 1500;
      const ready = async () => waitForVisible((restart) => {
        const now = Date.now();
        if (document.visibilityState !== "hidden") {
          visibleMs += now - lastCheck;
        }
        lastCheck = now;
        const dialogs = openDialogs().filter((dialog) => !dialogsBefore.has(dialog));
        for (const dialog of dialogs) {
          if (!seen.has(dialog)) {
            seen.add(dialog);
            dialogsSeen++;
            const discard = isDiscardChangesDialog(dialog);
            log("dialog", dialog.dataset.testid ?? "?", `"${excerpt(dialogText(dialog))}"`, `matched=${discard}`, `confirm=${discard && Boolean(dialogButton(dialog, "confirm"))}`);
          }
        }
        const question = dialogs.find((dialog) => isDiscardChangesDialog(dialog) && dialogButton(dialog, "confirm"));
        leftOpen = question;
        if (question) {
          if (!confirmed.has(question)) {
            confirmed.add(question);
            dialogButton(question, "confirm").click();
            log("dialog confirmed (Ok)");
            restart();
          }
          return void 0;
        }
        unexpected = dialogs.find((dialog) => !isDiscardChangesDialog(dialog));
        if (unexpected) {
          return "dialog";
        }
        this.reattachIfNeeded();
        const current = this.currentText();
        if (sameText(current, server.text)) {
          return true;
        }
        if (latest !== server && sameText(current, latest.text)) {
          return "newer";
        }
        if (!sameText(current, before)) {
          refreshLatest();
        } else if (retries < 2 && dialogsSeen === 0 && visibleMs >= retryAtMs && document.visibilityState !== "hidden") {
          retries++;
          retryAtMs = visibleMs + 1500;
          log("refresh retry", `#${retries}`);
          void clickToolbarAsync("refresh", toolbarRoot(this.element));
        }
        const second = Math.floor(visibleMs / 1e3);
        if (second !== loggedSecond || now - loggedAt >= 1e3) {
          loggedSecond = second;
          loggedAt = now;
          log(
            "wait",
            `visible=${second}s`,
            `hidden=${document.visibilityState === "hidden"}`,
            `editor=${this.editorPresent()}`,
            `equal=${current === server.text}`,
            `normalised=${sameText(current, server.text)}`,
            `changed=${!sameText(current, before)}`,
            `latest=v${latest.version}`,
            `net=[${netSince()}]`
          );
        }
        return void 0;
      }, this.reloadTimeout);
      let outcome = await ready();
      if (outcome === true) {
        await sleep(RELOAD_SETTLE_MS);
        outcome = await ready();
      }
      if (this.stopped) {
        log("give up: session stopped");
        return;
      }
      if (outcome === void 0 && !leftOpen?.isConnected) {
        const record = await this.readRecord().catch(() => void 0);
        if (record && record.version > latest.version) {
          latest = record;
        }
        if (latest !== server && sameText(this.currentText(), latest.text)) {
          outcome = "newer";
        }
      }
      if (outcome === "newer") {
        log("give up: version plus récente", `v${latest.version}`);
        this.version = Math.max(this.version, latest.version);
        this.sendRemoteVersion(latest);
        showDiagnostic(`${latest.updatedBy || "Quelqu'un"} a enregistré une nouvelle version (v${latest.version}) pendant le rechargement : le texte de VS Code n'a pas été appliqué à « ${this.field} ». Comparez dans VS Code, puis utilisez à nouveau Recharger et appliquer. [raison : version plus récente]`);
        return;
      }
      if (outcome !== true) {
        this.staleReloadTexts = latest === server ? [server.text] : [server.text, latest.text];
      }
      if (outcome === "dialog") {
        log("give up: dialogue inattendu");
        showDiagnostic(`Axelor a demandé « ${unexpected?.textContent?.trim().slice(0, 120) ?? ""} » pendant le rechargement ; répondez, puis utilisez à nouveau Recharger et appliquer. Le texte de VS Code n'a pas été appliqué à « ${this.field} ». [raison : dialogue inattendu]`);
        return;
      }
      if (outcome !== true && leftOpen?.isConnected) {
        log("give up: dialogue non confirmé");
        showDiagnostic(`Axelor n'a pas rechargé la fiche : la question « ${dialogText(leftOpen)} » est restée ouverte. Répondez-y dans Axelor, puis utilisez à nouveau Recharger et appliquer. Le texte de VS Code n'a pas été appliqué à « ${this.field} ». [raison : dialogue non confirmé]`);
        return;
      }
      if (outcome !== true) {
        const current = this.currentText();
        const reason = this.editorPresent() ? sameText(current, before) ? "délai" : "texte différent" : "éditeur absent";
        log(`give up: ${reason}`, `visible=${Math.round(visibleMs / 1e3)}s`, `changed=${!sameText(current, before)}`, `latest=v${latest.version}`);
        showDiagnostic(`Axelor n'a pas fini de recharger la fiche : le texte de VS Code n'a pas été appliqué à « ${this.field} ». Rechargez la fiche, puis utilisez à nouveau Recharger et appliquer. [raison : ${reason}]`);
        return;
      }
      log("reloaded", `v${server.version}`);
      this.version = Math.max(this.version, server.version);
      let declined = false;
      const decision = checkChange(this.currentText(), text);
      if (decision === "block") {
        console.warn("Axelor ↔ VS Code: ignored empty text from VS Code after reload.");
      } else if (decision === "confirm" && !window.confirm(`VS Code a envoyé une version de « ${this.field} » qui supprime plus de la moitié du code. L'appliquer ?`)) {
        declined = true;
      } else if (await this.ensureEditable()) {
        this.syncedText = text;
        this.model?.setValue(text);
        log("VS Code text applied");
      } else {
        showDiagnostic(`Le formulaire est en lecture seule : le texte de VS Code n'a pas été appliqué à « ${this.field} » après le rechargement.`);
      }
      this.syncedText = this.currentText();
      this.send({ type: "reloaded", version: this.version, text: this.currentText() });
      if (declined) {
        this.send({ type: "confirmDeclined" });
      }
    }
  };

  // userscript/src/bridge.ts
  var DEFAULT_PORT = 4001;
  var PORT_KEY = "axelorBridge.port";
  var SCAN_DELAY_MS = 250;
  function port() {
    let value = Number.NaN;
    try {
      value = Number(globalThis.localStorage?.getItem(PORT_KEY));
    } catch {
    }
    return Number.isInteger(value) && value > 0 && value < 65536 ? value : DEFAULT_PORT;
  }
  function keyFor(element) {
    const info = editorInfo(element);
    const target = parseHash(window.location.hash);
    return info && target ? `${target.action}/${target.id}/${info.field || info.uri}` : void 0;
  }
  function isOwnMutation(record) {
    if (isBridgeNode(record.target)) {
      return true;
    }
    const nodes = [...record.addedNodes, ...record.removedNodes];
    return nodes.length > 0 && nodes.every((node) => isBridgeNode(node));
  }
  function startBridge() {
    const sessions = /* @__PURE__ */ new Map();
    function toggle(element) {
      const key = keyFor(element);
      if (!key) {
        return;
      }
      const existing = sessions.get(key);
      if (existing) {
        existing.stop();
        return;
      }
      const session = new Session(element, port());
      session.onStateChange = (state) => {
        if (state === "closed" && sessions.get(key) === session) {
          sessions.delete(key);
        }
        scan2();
      };
      sessions.set(key, session);
      scan2();
      void session.start();
    }
    function scan2() {
      for (const element of findEditors(document)) {
        const key = keyFor(element);
        if (!key) {
          continue;
        }
        const button = addButton(element, toggle);
        const session = sessions.get(key);
        setButtonState(button, session?.state === "connected" ? "connected" : session ? "connecting" : "idle");
      }
    }
    let scanTimer;
    function scheduleScan() {
      scanTimer ?? (scanTimer = setTimeout(() => {
        scanTimer = void 0;
        scan2();
      }, SCAN_DELAY_MS));
    }
    const observer = new MutationObserver((records) => {
      if (!records.every((record) => isOwnMutation(record))) {
        scheduleScan();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("hashchange", scheduleScan);
    scan2();
    return () => {
      observer.disconnect();
      window.removeEventListener("hashchange", scheduleScan);
      clearTimeout(scanTimer);
      for (const session of sessions.values()) {
        session.stop();
      }
    };
  }

  // userscript/src/main.ts
  log("build", BUILD_ID);
  startBridge();
})();
