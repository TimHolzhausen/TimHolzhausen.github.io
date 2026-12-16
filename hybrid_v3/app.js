// app.js – Oberfläche der Hybrid-Karten. Die Bildberechnung steckt in engine.js.

const E = window.HybridEngine;
const $ = id => document.getElementById(id);

const STORE_STATE = "hybrid3_state";
const STORE_SAVED = "hybrid3_saved";
const STORE_LANG = "hybrid_lang";          // gleicher Schlüssel wie in Version 2

const BACKGROUNDS = [
  "background_print.jpg", "background2.jpg", "background3.jpg",
  "background4.jpg", "background5.jpg", "background6.jpg"
];

// Regler je Effekt: Textschlüssel, Feldname in den Einstellungen, Grenzen
const SLIDERS = {
  dual: [
    { label: "size", key: "size", min: 50, max: 100 },
    { label: "farStrength", key: "farStrength", min: 20, max: 100 },
    { label: "nearStrength", key: "nearStrength", min: 20, max: 100 },
    { label: "farBlur", key: "farBlur", min: 30, max: 110 },
    { label: "nearWidth", key: "nearWidth", min: E.NEAR_WIDTH_MIN, max: E.NEAR_WIDTH_MAX, step: 0.1 }
  ],
  monkey: [
    { label: "size", key: "fontSize", min: 120, max: 340 },
    { label: "farBlur", key: "farBlur", min: 2, max: 20 },
    { label: "farHalo", key: "farHalo", min: 0, max: 100 },
    { label: "nearStrength", key: "nearStrength", min: 10, max: 80 },
    { label: "nearOpacity", key: "nearOpacity", min: 5, max: 70 },
    { label: "nearFill", key: "nearFill", min: 0, max: 100 }
  ]
};

const DEFAULTS = {
  mode: "monkey",
  nearText: "",                              // wird aus dem Publikumswort erzeugt
  farText: "Zauberstab",
  autoNear: true,
  background: "background_print.jpg",
  firstRow: 4,
  autoTune: true,
  twoLines: true,
  second: "far",
  dual: { font: "bold", uppercase: true, size: 100, farBlur: 60, farStrength: 65, nearWidth: 20, nearStrength: 75 },
  monkey: { font: "typewriter", fontSize: 230, farBlur: 15, farHalo: 60, nearStrength: 40, nearOpacity: 60, nearFill: 40 }
};

const clone = o => JSON.parse(JSON.stringify(o));
let state = clone(DEFAULTS);
let lang = "de";
let bgImage = null;

const t = (key, values) => window.I18N.get(lang, key, values);
const fmt = d => d.toLocaleString(lang, { maximumFractionDigits: d < 10 ? 1 : 0 });
const shown = s => (state.mode === "dual" && state.dual.uppercase ? s.trim().toLocaleUpperCase() : s.trim());
const same = (a, b) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

function el(tag, props = {}) {
  return Object.assign(document.createElement(tag), props);
}

// ---------- Speicher (kann im privaten Modus gesperrt sein) ----------

function load(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ohne Speicher weiterarbeiten */ }
}

// ---------- Einstellungen einlesen ----------

// Nimmt Presets aus Version 3 sowie aus Version 1 und 2 an und lässt nur gültige Werte durch.
function normalize(raw) {
  const s = clone(DEFAULTS);
  if (!raw || typeof raw !== "object") return s;
  if (!raw.mode) raw = { ...raw, mode: "monkey", monkey: raw };

  s.mode = raw.mode === "monkey" ? "monkey" : "dual";
  for (const k of ["nearText", "farText"]) if (typeof raw[k] === "string") s[k] = raw[k].slice(0, 40);
  for (const k of ["autoNear", "autoTune", "twoLines"]) if (typeof raw[k] === "boolean") s[k] = raw[k];
  if (BACKGROUNDS.includes(raw.background)) s.background = raw.background;
  if (["far", "near", "same"].includes(raw.second)) s.second = raw.second;
  if (Number.isFinite(raw.firstRow)) s.firstRow = E.clamp(raw.firstRow, 1.5, 10);

  for (const mode of ["dual", "monkey"]) {
    const part = raw[mode] || {};
    for (const { key, min, max } of SLIDERS[mode]) {
      if (Number.isFinite(part[key])) s[mode][key] = E.clamp(part[key], min, max);
    }
    if (Object.hasOwn(E.FONTS, part.font ?? "")) s[mode].font = part.font;
  }
  if (typeof raw.dual?.uppercase === "boolean") s.dual.uppercase = raw.dual.uppercase;
  return s;
}

// Für Links und Text nur das mitgeben, was der gewählte Effekt braucht – hält den QR-Code klein.
function exportState() {
  const { mode, nearText, farText, background, twoLines } = state;
  const base = { mode, nearText, farText, background, twoLines, [mode]: state[mode] };
  return mode === "dual"
    ? { ...base, firstRow: state.firstRow, autoTune: state.autoTune }
    : { ...base, autoNear: state.autoNear };
}

function encodeToken(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return encodeURIComponent(btoa(String.fromCharCode(...bytes)));
}

function decodeToken(token) {
  try {
    const binary = atob(token.replace(/ /g, "+"));
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return JSON.parse(binary);           // Links aus Version 1 und 2 (Latin-1)
    }
  } catch {
    return null;
  }
}

function presetLink() {
  return `${location.href.split(/[?#]/)[0]}?preset=${encodeToken(exportState())}`;
}

// ---------- Buchstabensalat (aus Version 2) ----------

const SIMILAR = {
  a: "e", b: "h", c: "e", d: "cl", e: "c", f: "t", g: "q", h: "n", i: "l", j: "i", k: "h", l: "i", m: "rn",
  n: "m", o: "a", p: "q", q: "p", r: "n", s: "z", t: "f", u: "v", v: "u", w: "vv", x: "k", y: "v", z: "s",
  ä: "a", ö: "o", ü: "u",
  A: "E", B: "H", C: "E", D: "Cl", E: "C", F: "T", G: "Q", H: "N", I: "L", J: "I", K: "H", L: "I", M: "RN",
  N: "M", O: "A", P: "Q", Q: "P", R: "N", S: "Z", T: "F", U: "V", V: "U", W: "VV", X: "K", Y: "V", Z: "S",
  Ä: "A", Ö: "O", Ü: "U"
};

function scramble(text) {
  return text.split(/(\s+)/).map(token => {
    const chars = Array.from(token);
    if (chars.length <= 2 || !token.trim()) return token;
    return chars[0] + chars.slice(1, -1).map(c => SIMILAR[c] || c).join("") + chars.at(-1);
  }).join("");
}

// ---------- Zeichnen ----------

const card = $("cardCanvas");
const farView = $("farCanvas");

// Reglerposition 0…1000 ↔ Meter; quadratisch, damit der Nahbereich genug Platz hat
const DIST_MIN = 0.4;
const DIST_MAX = 15;
const toMetres = v => DIST_MIN + (DIST_MAX - DIST_MIN) * (v / 1000) ** 2;
const toSlider = d => Math.sqrt(E.clamp((d - DIST_MIN) / (DIST_MAX - DIST_MIN), 0, 1)) * 1000;

function drawFarView() {
  const d = toMetres(+$("distance").value);
  const text = t("metres", { d: fmt(d) });
  $("farDistance").textContent = text;
  $("distance").setAttribute("aria-valuetext", text);

  const { width: w, height: h } = farView;
  const ctx = farView.getContext("2d");
  const sigma = E.eyeSigma(d) * w / E.CARD_W;
  ctx.clearRect(0, 0, w, h);
  if ("filter" in ctx) {
    ctx.filter = `blur(${sigma}px)`;
    ctx.drawImage(card, 0, 0, w, h);
    ctx.filter = "none";
    return;
  }
  // Safari ohne ctx.filter: schrittweise verkleinern und geglättet wieder vergrößern
  const target = w / Math.max(1, sigma * 1.8);
  let src = card;
  let cw = w;
  while (cw > target) {
    cw = Math.max(target, cw / 2);
    const c = E.makeCanvas(Math.max(1, Math.round(cw)), Math.max(1, Math.round(cw * h / w)));
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    src = c;
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
}

let frame = 0;
let evalTimer = 0;

function draw() {
  E.render(card.getContext("2d"), card.width, card.height, state, bgImage);
  drawFarView();
}

// Nach jeder Änderung: sofort zeichnen, kurz danach abstimmen und bewerten
function update() {
  if (state.mode === "monkey" && state.autoNear) {
    state.nearText = scramble(state.farText);
    $("nearText").value = state.nearText;
  }
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
  clearTimeout(evalTimer);
  evalTimer = setTimeout(assess, 160);
}

// Nah-Kanten an die erste Reihe anpassen; true, wenn sich etwas geändert hat
function tune() {
  if (state.mode !== "dual" || !state.autoTune) return false;
  const value = E.tuneNearWidth(state, state.firstRow);
  const changed = value !== state.dual.nearWidth;
  state.dual.nearWidth = value;
  return changed;
}

function assess() {
  clearTimeout(evalTimer);
  if (tune()) {
    syncSliders();
    draw();
  }
  const result = E.evaluate(state);
  showVerdict(result);
  showZones(result);
  showFits();
  markIdea();
  store(STORE_STATE, state);
}

// ---------- Bewertung ----------

function showVerdict(r) {
  const list = [];
  const near = shown(state.nearText);
  const far = shown(state.farText);
  const reach = fmt(Math.floor(r.readableTo));

  if (!near || !far) {
    list.push(["warn", t("warnEmpty")]);
  } else if (state.mode === "monkey") {
    list.push(["info", t("okMonkey", { r: reach })]);
  } else {
    const row = state.firstRow;
    if (r.farStart === Infinity) list.push(["warn", t("warnNever")]);
    else if (r.farStart > row + 0.3) list.push(["warn", t("warnClose", { a: fmt(r.farStart) })]);
    if (r.nearEnd < 0.6) list.push(["warn", t("warnNear")]);
    if (r.L.far.lines.length !== r.L.near.lines.length) list.push(["warn", t("warnLines")]);
    if (r.L.lengthRatio < 0.7) list.push(["warn", t("warnLength")]);
    if (r.readableTo < row + 2) list.push(["warn", t("warnSmall", { r: reach })]);
    if (!list.length) {
      list.push(["ok", t("okDual", { a: fmt(r.farStart), f: far, n: fmt(r.nearEnd), w: near })]);
      list.push(["info", t("infoReach", { r: reach })]);
    }
  }
  $("verdict").replaceChildren(...list.map(([cls, text]) => el("li", { className: cls, textContent: text })));
}

function showZones(r) {
  const [a, b, c] = $("zones").children;
  const complete = state.nearText.trim() && state.farText.trim();
  const p1 = complete ? toSlider(r.nearEnd) / 10 : 0;
  const p2 = complete ? Math.max(p1, toSlider(Math.min(r.farStart, DIST_MAX)) / 10) : 100;
  a.style.width = `${p1}%`;
  b.style.width = `${p2 - p1}%`;
  c.style.width = `${100 - p2}%`;
  a.textContent = t("zoneNear", { w: shown(state.nearText) });
  b.textContent = t("zoneMix");
  c.textContent = t("zoneFar", { w: shown(state.farText) });
}

// ---------- Wortvorschläge ----------

const ideaGroups = () => window.HYBRID_IDEAS[lang] || window.HYBRID_IDEAS.de;
const ideaPairs = () => ideaGroups().flatMap(([, pairs]) => pairs);

// Bühnenwörter, die zum Publikumswort passen: erst feste Partner, dann ähnlich lange Wörter
function showFits() {
  if (state.mode !== "dual") return;
  const far = state.farText.trim();
  const usable = w => !same(w, far) && !same(w, state.nearText);
  const pairs = ideaPairs();
  const partners = pairs.flatMap(([n, f]) => (same(f, far) ? [n] : same(n, far) ? [f] : []));
  const similar = pairs.flatMap(([n, f]) => [n, f])
    .map(w => ({ w, ratio: E.widthRatio(w, far, state.dual.font) }))
    .filter(({ ratio }) => ratio > 0.78)
    .sort((a, b) => b.ratio - a.ratio)
    .map(({ w }) => w);
  const words = far ? [...new Set([...partners, ...similar])].filter(usable).slice(0, 5) : [];

  $("fits").hidden = !words.length;
  $("fitsLabel").textContent = t("fits", { w: far });
  $("fitsChips").replaceChildren(...words.map(w => el("button", {
    type: "button",
    textContent: w,
    onclick: () => setWords(w, state.farText)
  })));
}

function setWords(near, far) {
  state.nearText = near;
  state.farText = far;
  $("nearText").value = near;
  $("farText").value = far;
  update();
}

function buildIdeas() {
  $("ideas").replaceChildren(...ideaGroups().map(([name, pairs]) => {
    const ul = el("ul");
    for (const [near, far, hook] of pairs) {
      const b = el("button", { type: "button", onclick: () => setWords(near, far) });
      b.dataset.near = near;
      b.dataset.far = far;
      b.append(
        el("span", { className: "sr", textContent: `${t("ideaStage")}: ` }),
        el("span", { className: "n", textContent: near }),
        " / ",
        el("span", { className: "sr", textContent: `${t("ideaAudience")}: ` }),
        el("span", { className: "f", textContent: far }),
        el("small", { textContent: hook })
      );
      const li = el("li");
      li.append(b);
      ul.append(li);
    }
    const box = el("div");
    box.append(el("h3", { textContent: name }), ul);
    return box;
  }));
  markIdea();
}

function markIdea() {
  for (const b of $("ideas").querySelectorAll("button")) {
    b.setAttribute("aria-pressed", same(b.dataset.near, state.nearText) && same(b.dataset.far, state.farText));
  }
}

// ---------- Oberfläche aufbauen und abgleichen ----------

function buildSliders() {
  $("sliders").replaceChildren(...SLIDERS[state.mode].map(({ label, key, min, max, step = 1 }) => {
    const box = el("div", { className: "slider" });
    const input = el("input", { type: "range", id: `s-${key}`, min, max, step });
    const out = el("output");
    input.dataset.key = key;
    input.addEventListener("input", () => {
      state[state.mode][key] = +input.value;
      if (key === "nearWidth") setAutoTune(false);   // von Hand gewählt
      out.textContent = Math.round(input.value);
      update();
    });
    box.append(el("label", { htmlFor: input.id, textContent: t(label) }), input, out);
    return box;
  }));
  syncSliders();
}

function syncSliders() {
  for (const input of $("sliders").querySelectorAll("input")) {
    input.value = state[state.mode][input.dataset.key];
    input.nextElementSibling.textContent = Math.round(input.value);
  }
}

function syncRoom() {
  $("firstRow").value = state.firstRow;
  const text = t("metres", { d: fmt(state.firstRow) });
  $("firstRowVal").textContent = text;
  $("firstRow").setAttribute("aria-valuetext", text);
  for (const b of $("rooms").children) b.setAttribute("aria-pressed", +b.dataset.row === state.firstRow);
}

function setAutoTune(on) {
  state.autoTune = on;
  $("autoTune").checked = on;
}

function setAutoNear(on) {
  state.autoNear = on;
  $("autoNear").checked = on;
}

function syncAll() {
  document.body.dataset.mode = state.mode;
  document.querySelector(`[name="mode"][value="${state.mode}"]`).checked = true;
  $("modeHelp").textContent = t(state.mode === "dual" ? "modeDualHelp" : "modeMonkeyHelp");
  $("nearText").value = state.nearText;
  $("farText").value = state.farText;
  $("uppercase").checked = state.dual.uppercase;
  $("font").value = state[state.mode].font;
  $("second").value = state.second;
  $("twoLines").checked = state.twoLines;
  setAutoNear(state.autoNear);
  setAutoTune(state.autoTune);
  for (const b of $("backgrounds").children) b.setAttribute("aria-pressed", b.dataset.file === state.background);
  buildSliders();
  syncRoom();
}

function applyState(next) {
  state = next;
  syncAll();
  $("distance").value = toSlider(state.firstRow);
  loadBackground();
  update();
}

function fetchImage(file) {
  return new Promise(done => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = file;
  });
}

async function loadBackground() {
  const file = state.background;
  const img = await fetchImage(file);
  if (file !== state.background) return;     // inzwischen anderes Motiv gewählt
  bgImage = img;
  update();
}

function setLanguage(next) {
  lang = Object.hasOwn(window.I18N.translations, next) ? next : window.I18N.defaultLang;
  document.documentElement.lang = lang;
  document.title = t("title");
  $("langSelect").value = lang;
  for (const n of document.querySelectorAll("[data-i18n]")) n.textContent = t(n.dataset.i18n);
  for (const n of document.querySelectorAll("[data-i18n-label]")) {
    n.setAttribute("aria-label", t(n.dataset.i18nLabel));
    if (n.tagName === "BUTTON") n.title = t(n.dataset.i18nLabel);
  }
  $("tips").innerHTML = t("tipsHtml");
  $("manualLink").href = `Hybridkarten_Anleitung_${lang}.pdf`;
  $("nearDistance").textContent = t("metres", { d: fmt(DIST_MIN) });
  [...$("backgrounds").children].forEach((b, i) => {
    b.title = t("bg", { n: i + 1 });
    b.setAttribute("aria-label", b.title);
  });
  buildIdeas();
  showSaved();
  syncAll();
}

let toastTimer = 0;
function toast(text) {
  $("toast").textContent = text;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2600);
}

// ---------- Gemerkte Karten ----------

function savedCards() {
  const list = load(STORE_SAVED);
  return Array.isArray(list) ? list : [];
}

function showSaved() {
  const list = savedCards();
  $("savedEmpty").hidden = list.length > 0;
  $("savedPrint").hidden = !list.length;
  $("savedList").replaceChildren(...list.map((item, i) => {
    const open = el("button", { type: "button", className: "open", onclick: () => applyState(normalize(item)) });
    open.append(
      el("span", { className: "n", textContent: item.nearText }),
      " / ",
      el("span", { className: "f", textContent: item.farText })
    );
    const del = el("button", {
      type: "button",
      textContent: "✕",
      title: t("remove", { w: `${item.nearText} / ${item.farText}` }),
      onclick: () => {
        store(STORE_SAVED, savedCards().filter((_, j) => j !== i));
        showSaved();
      }
    });
    del.setAttribute("aria-label", del.title);
    const li = el("li");
    li.append(open, del);
    return li;
  }));
}

function saveCard() {
  assess();
  const isSame = c => c.mode === state.mode && c.nearText === state.nearText && c.farText === state.farText;
  store(STORE_SAVED, [clone(state), ...savedCards().filter(c => !isSame(c))]);
  showSaved();
  toast(t("savedMsg"));
}

async function shareLink() {
  assess();
  const url = presetLink();
  try {
    await navigator.clipboard.writeText(url);
    toast(t("copied"));
  } catch {
    prompt(t("copyManually"), url);
  }
}

// ---------- Export ----------

const A4_W = 2480;
const A4_H = 3508;

function fullCard(p, bg = bgImage) {
  const c = E.makeCanvas(E.CARD_W, E.CARD_H);
  E.render(c.getContext("2d"), c.width, c.height, p, bg);
  return c;
}

function cardBack(bg = bgImage) {
  const c = E.makeCanvas(E.CARD_W, E.CARD_H);
  E.drawBackground(c.getContext("2d"), c.width, c.height, bg);
  return c;
}

function a4Sheet(top, bottom) {
  const c = E.makeCanvas(A4_W, A4_H);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, A4_W, A4_H);
  ctx.drawImage(top, 0, 0);
  if (bottom) ctx.drawImage(bottom, 0, A4_H - E.CARD_H);
  return c;
}

function frontSheet() {
  const top = fullCard(state);
  if (state.second === "same") return a4Sheet(top, top);
  const word = state.second === "near" ? state.nearText : state.farText;
  return a4Sheet(top, fullCard({ ...state, farText: word, nearText: word }));
}

function fileName(prefix, ext) {
  const clean = s => s.trim().replace(/\s+/g, "-").replace(/[^\p{L}\p{N}-]/gu, "").slice(0, 25);
  const words = state.mode === "dual" ? [state.farText, state.nearText] : [state.farText];
  return [prefix, ...words.map(clean).filter(Boolean)].join("-") + ext;
}

function downloadPng(canvas, name) {
  return new Promise((done, fail) => {
    canvas.toBlob(blob => {
      if (!blob) return fail(new Error("PNG konnte nicht erzeugt werden"));
      const a = el("a", { download: name, href: URL.createObjectURL(blob) });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      done();
    }, "image/png");
  });
}

const newPdf = () => new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

function addSheet(pdf, sheet) {
  pdf.addImage(sheet.toDataURL("image/jpeg", 0.97), "JPEG", 0, 0, 210, 297);
}

function exportPdf() {
  const back = cardBack();
  const pdf = newPdf();
  addSheet(pdf, frontSheet());
  pdf.addPage();
  addSheet(pdf, a4Sheet(back, back));
  pdf.save(fileName("Hybrid", ".pdf"));
}

// Alle gemerkten Karten: je Blatt zwei Karten, danach die Seite mit ihren Rückseiten
async function exportSaved() {
  const cards = savedCards().map(normalize);
  const images = new Map();
  for (const { background } of cards) {
    if (!images.has(background)) images.set(background, await fetchImage(background));
  }
  const pdf = newPdf();
  for (let i = 0; i < cards.length; i += 2) {
    const pair = cards.slice(i, i + 2);
    if (i) pdf.addPage();
    addSheet(pdf, a4Sheet(...pair.map(c => fullCard(c, images.get(c.background)))));
    pdf.addPage();
    addSheet(pdf, a4Sheet(...pair.map(c => cardBack(images.get(c.background)))));
    await new Promise(r => setTimeout(r));   // Browser zwischen den Blättern reagieren lassen
  }
  pdf.save(`Hybrid-${cards.length}.pdf`);
}

function qrImage(text) {
  for (const level of ["M", "L"]) {
    try {
      const box = el("div");
      new QRCode(box, { text, width: 600, height: 600, correctLevel: QRCode.CorrectLevel[level] });
      const c = E.makeCanvas(600, 600);
      c.getContext("2d").drawImage(box.querySelector("canvas"), 0, 0);
      return c.toDataURL("image/png");
    } catch { /* Link zu lang für diese Stufe – nächste probieren */ }
  }
  throw new Error("QR-Code konnte nicht erzeugt werden");
}

function exportTest() {
  const pdf = newPdf();
  const w = 210;                            // Originalgröße A5, sonst stimmen die Entfernungen nicht
  const h = w * E.CARD_H / E.CARD_W;
  pdf.addImage(fullCard(state).toDataURL("image/jpeg", 0.97), "JPEG", 0, 0, w, h);
  pdf.addImage(qrImage(presetLink()), "PNG", 140, h + 18, 55, 55);

  let y = h + 22;
  const line = (text, size = 10) => {
    pdf.setFontSize(size);
    for (const part of pdf.splitTextToSize(text, 115)) {
      pdf.text(part, 15, y);
      y += size * 0.48;
    }
    y += 2;
  };
  line(t("pdfTitle"), 15);
  line(`${t("near")}: ${shown(state.nearText)}`);
  line(`${t("far")}: ${shown(state.farText)}`);
  if (state.mode === "dual") line(`${t("room")} ${t("metres", { d: fmt(state.firstRow) })}`);
  line(SLIDERS[state.mode].map(({ label, key }) => `${t(label)}: ${Math.round(state[state.mode][key])}`).join(", "), 9);
  line(t("pdfScan"), 9);
  line(t("estimate"), 9);
  pdf.save(fileName("Hybrid-Test", ".pdf"));
}

const EXPORTS = {
  pdf: exportPdf,
  test: exportTest,
  saved: exportSaved,
  png: () => downloadPng(fullCard(state), fileName("Hybrid", ".png")),
  a4png: () => downloadPng(frontSheet(), fileName("Hybrid-A4", ".png"))
};

async function runExport(button) {
  const all = document.querySelectorAll("[data-export]");
  all.forEach(b => { b.disabled = true; });
  button.textContent = t("working");
  await new Promise(r => setTimeout(r, 40));  // Beschriftung anzeigen, bevor gerechnet wird
  try {
    assess();
    await EXPORTS[button.dataset.export]();
  } catch (e) {
    console.error(e);
    alert(t("exportError"));
  } finally {
    all.forEach(b => { b.disabled = false; });
    button.textContent = t(button.dataset.i18n);
  }
}

// ---------- Ereignisse ----------

function setFirstRow(d) {
  state.firstRow = d;
  setAutoTune(true);
  $("distance").value = toSlider(d);
  syncRoom();
  update();
}

function setMode(mode) {
  const wasScrambled = state.mode === "monkey" && state.autoNear;
  state.mode = mode;
  if (mode === "dual" && wasScrambled) {      // Buchstabensalat ist kein sinnvolles Bühnenwort
    if (same(state.farText, DEFAULTS.farText)) {
      [state.nearText, state.farText] = ideaPairs()[0];   // noch nichts eingegeben: Beispielpaar zeigen
    } else {
      const match = ideaPairs().find(([, f]) => same(f, state.farText));
      state.nearText = match ? match[0] : "";
    }
  }
  syncAll();
  update();
}

function bind() {
  $("langSelect").addEventListener("change", e => {
    try { localStorage.setItem(STORE_LANG, e.target.value); } catch { /* ohne Speicher weiterarbeiten */ }
    setLanguage(e.target.value);
    update();
  });
  for (const radio of document.querySelectorAll('[name="mode"]')) {
    radio.addEventListener("change", () => setMode(radio.value));
  }

  $("nearText").addEventListener("input", e => {
    state.nearText = e.target.value;
    if (state.mode === "monkey") setAutoNear(false);
    update();
  });
  $("farText").addEventListener("input", e => { state.farText = e.target.value; update(); });
  $("swapBtn").addEventListener("click", () => {
    if (state.mode === "monkey") setAutoNear(false);
    setWords(state.farText, state.nearText);
  });
  $("autoNear").addEventListener("change", e => { state.autoNear = e.target.checked; update(); });

  $("twoLines").addEventListener("change", e => { state.twoLines = e.target.checked; update(); });

  $("firstRow").addEventListener("input", e => setFirstRow(+e.target.value));
  for (const b of $("rooms").children) b.addEventListener("click", () => setFirstRow(+b.dataset.row));

  $("font").addEventListener("change", e => { state[state.mode].font = e.target.value; update(); });
  $("uppercase").addEventListener("change", e => { state.dual.uppercase = e.target.checked; update(); });
  $("autoTune").addEventListener("change", e => { state.autoTune = e.target.checked; update(); });
  $("second").addEventListener("change", e => { state.second = e.target.value; update(); });
  $("resetBtn").addEventListener("click", () => {
    state[state.mode] = clone(DEFAULTS[state.mode]);
    state.autoTune = true;
    syncAll();
    update();
  });
  $("distance").addEventListener("input", drawFarView);

  $("randomBtn").addEventListener("click", () => {
    const others = ideaPairs().filter(([n, f]) => !(same(n, state.nearText) && same(f, state.farText)));
    const [n, f] = others[Math.floor(Math.random() * others.length)];
    setWords(n, f);
  });

  $("saveBtn").addEventListener("click", saveCard);
  $("shareBtn").addEventListener("click", shareLink);
  $("exportPresetBtn").addEventListener("click", () => {
    assess();
    $("presetText").value = JSON.stringify(exportState());
    $("presetText").select();
  });
  $("importPresetBtn").addEventListener("click", () => {
    let raw = null;
    try { raw = JSON.parse($("presetText").value); } catch { /* Meldung folgt */ }
    if (!raw || typeof raw !== "object") return toast(t("badPreset"));
    applyState(normalize(raw));
    toast(t("loaded"));
  });

  for (const b of document.querySelectorAll("[data-export]")) b.addEventListener("click", () => runExport(b));
}

function buildBackgrounds() {
  $("backgrounds").replaceChildren(...BACKGROUNDS.map(file => {
    const b = el("button", {
      type: "button",
      onclick: () => {
        state.background = file;
        for (const x of $("backgrounds").children) x.setAttribute("aria-pressed", x === b);
        loadBackground();
      }
    });
    b.dataset.file = file;
    b.append(el("img", { src: `thumbs/${file}`, alt: "" }));
    return b;
  }));
}

// ---------- Start ----------

(() => {
  const token = new URLSearchParams(location.search).get("preset");
  const shared = token ? decodeToken(token) : null;
  let storedLang = null;
  try { storedLang = localStorage.getItem(STORE_LANG); } catch { /* ohne Speicher weiterarbeiten */ }

  state = normalize(shared || load(STORE_STATE) || DEFAULTS);
  buildBackgrounds();
  bind();
  setLanguage(shared?.lang || storedLang || "de");
  applyState(state);
})();
