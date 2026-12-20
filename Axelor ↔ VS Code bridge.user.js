// ==UserScript==
// @name         Axelor ↔ VS Code bridge
// @namespace    axelor-vscode-bridge
// @version      0.2.0
// @description  Modifier les champs de code Axelor (éditeurs Monaco) dans VS Code. Nécessite l'extension VS Code compagnon "Axelor Bridge".
// @license      MIT
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @match        https://*.aos.pok.biz/*
// @match        https://*.aos.pok.mobi/*
// @match        https://aos.pok.biz/*
// @match        https://aos.pok.mobi/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
//
// Talks to the extension with the GhostText protocol; the extension is based on
// GhostText for VS Code by Federico Brigante (MIT).
"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // src/axelor.ts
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
  function findEditors(root) {
    return [...root.querySelectorAll(EDITOR)];
  }
  function editorInfo(element) {
    const uri = element.dataset.uri;
    const wrapper = element.closest(FIELD_WRAPPER);
    if (!uri || !wrapper) {
      return void 0;
    }
    const field = wrapper.getAttribute("data-testid").slice("field:".length);
    const container = element.closest("[data-mode-id]") ?? element.querySelector("[data-mode-id]");
    const language = container?.getAttribute("data-mode-id") ?? "plaintext";
    const readonly = (container?.className ?? "").includes(READONLY_CLASS);
    return { uri, field, language, readonly };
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
  async function fetchRecord(model, id, field) {
    const response = await fetch(`/ws/rest/${model}/${id}`, { credentials: "same-origin", headers: jsonHeaders() });
    const body = await readJson(response);
    const record = body.data?.[0];
    if (!record) {
      throw new Error(`Fiche ${model}/${id} introuvable`);
    }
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
      if (node.querySelector(TOOLBAR_ANY)) {
        return node;
      }
    }
    return document;
  }
  function toolbarButton(name, root) {
    const item = root.querySelector(TOOLBAR_ITEM(name));
    if (item) {
      return item.matches("button") ? item : item.querySelector("button") ?? item;
    }
    const icon = TOOLBAR_ICONS[name] ?? name;
    return [...root.querySelectorAll(TOOLBAR_BUTTON)].find((button) => button.textContent?.trim() === icon);
  }
  function innerButton(item) {
    if (!item) {
      return void 0;
    }
    return item.matches("button") ? item : item.querySelector("button") ?? item;
  }
  function clickToolbar(icon, root = document) {
    if (icon === "refresh") {
      let item = root.querySelector(TOOLBAR_ITEM("refresh"));
      if (!item) {
        toolbarButton(MORE_MENU_ITEM, root)?.click();
        item = root.querySelector(TOOLBAR_ITEM("refresh")) ?? document.querySelector("[data-popper-placement] " + TOOLBAR_ITEM("refresh")) ?? null;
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
    const item = await waitFor(() => root.querySelector(TOOLBAR_ITEM("refresh")) ?? document.querySelector("[data-popper-placement] " + TOOLBAR_ITEM("refresh")) ?? void 0, timeout);
    innerButton(item)?.click();
    return Boolean(item);
  }
  function openDialogs() {
    return [...document.querySelectorAll(DIALOG)];
  }
  function isConflictDialog(dialog) {
    return CONFLICT_PATTERN.test(dialog.textContent ?? "");
  }
  function isDiscardChangesDialog(dialog) {
    return DISCARD_CHANGES_PATTERN.test(dialog.textContent ?? "");
  }
  function dialogText(dialog) {
    const body = dialog.querySelector('[data-testid="body"]') ?? dialog;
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

  // ../shared/protocol.ts
  var isObj = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  var isString = (value) => typeof value === "string";
  var isNumber = (value) => typeof value === "number";
  var isBoolean = (value) => typeof value === "boolean";
  var isOptional = (value, check) => value === void 0 || check(value);
  var isSelection = (value) => isObj(value) && isNumber(value.start) && isNumber(value.end);
  var isAxelorMeta = (value) => isObj(value) && isString(value.origin) && isString(value.model) && isNumber(value.id) && isString(value.field) && isNumber(value.version) && isString(value.language) && isString(value.recordName);
  var isTextMessage = (value) => isOptional(value.title, isString) && isOptional(value.url, isString) && isOptional(value.syntax, isString) && isString(value.text) && Array.isArray(value.selections) && value.selections.every(isSelection) && isOptional(value.axelor, isAxelorMeta);
  var SAVE_ERRORS = ["conflict", "readonly", "other"];
  function isTypedMessage(value) {
    switch (value.type) {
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

  // ../shared/rules.ts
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

  // src/diagnostics.ts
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

  // src/log.ts
  var LOG_PREFIX = "[Axelor ↔ VS Code]";
  var BUILD_ID = true ? "0.2.0 2026-12-20T15:24:14.829Z" : "dev";
  function log(...parts) {
    console.info(LOG_PREFIX, ...parts);
  }
  function excerpt(text, length = 80) {
    return (text ?? "").replaceAll(/\s+/g, " ").trim().slice(0, length);
  }

  // src/ui.ts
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

  // src/session.ts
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
      const replacement = findEditors(document).find((element) => editorInfo(element)?.field === this.field);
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
        title: document.title,
        url: window.location.href,
        syntax: detectLanguage(this.currentText(), this.info?.language ?? "plaintext"),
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
      if (!toolbarRoot(this.element).querySelector(TOOLBAR_ITEM("save"))) {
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
            conflict.querySelector(DIALOG_CANCEL)?.click();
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
            log("dialog", dialog.dataset.testid ?? "?", `"${excerpt(dialogText(dialog))}"`, `matched=${discard}`, `confirm=${discard && Boolean(dialog.querySelector(DIALOG_CONFIRM))}`);
          }
        }
        const question = dialogs.find((dialog) => isDiscardChangesDialog(dialog) && dialog.querySelector(DIALOG_CONFIRM));
        leftOpen = question;
        if (question) {
          if (!confirmed.has(question)) {
            confirmed.add(question);
            question.querySelector(DIALOG_CONFIRM).click();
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

  // src/bridge.ts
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
    return info && target ? `${target.action}/${target.id}/${info.field}` : void 0;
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
        scan();
      };
      sessions.set(key, session);
      scan();
      void session.start();
    }
    function scan() {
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
        scan();
      }, SCAN_DELAY_MS));
    }
    const observer = new MutationObserver((records) => {
      if (!records.every((record) => isOwnMutation(record))) {
        scheduleScan();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("hashchange", scheduleScan);
    scan();
    return () => {
      observer.disconnect();
      window.removeEventListener("hashchange", scheduleScan);
      clearTimeout(scanTimer);
      for (const session of sessions.values()) {
        session.stop();
      }
    };
  }

  // src/main.ts
  log("build", BUILD_ID);
  startBridge();
})();
