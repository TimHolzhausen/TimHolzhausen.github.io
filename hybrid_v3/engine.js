// engine.js – Bildberechnung der Hybrid-Karten (ohne DOM-Abhängigkeit zur Oberfläche)
//
// Zwei Verfahren:
//  "dual"   – zwei echte Wörter. Das Fern-Wort enthält nur grobe Strukturen (Tiefpass),
//             das Nah-Wort nur feine Kanten (Hochpass mit hellen UND dunklen Anteilen).
//             Weil sich helle und dunkle Kanten aus der Entfernung ausgleichen,
//             verschwindet das Nah-Wort dort.
//  "monkey" – das Verfahren aus Version 2 (verfremdetes Nah-Wort, "100th Monkey").
//
// Alle Längenangaben beziehen sich auf die Druckgröße 2480 × 1748 px (A5 quer, 300 dpi).
// Die Weichzeichnung ist selbst gerechnet, weil Safari ctx.filter nicht überall unterstützt.

window.HybridEngine = (() => {
  const CARD_W = 2480;
  const CARD_H = 1748;
  const MM_PER_PX = 210 / CARD_W;
  const MAX_TEXT_W = 2200;
  const MAX_FONT = 760;

  const FONTS = {
    bold: '"Arial Black","Helvetica Neue",Arial,sans-serif',
    round: '"Verdana","DejaVu Sans",Geneva,sans-serif',
    typewriter: '"American Typewriter","Courier Prime","Courier New",monospace'
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  const measureCtx = makeCanvas(8, 8).getContext("2d");

  // ---------- Weichzeichnung: drei Box-Durchgänge ≈ Gauß ----------

  function boxSizes(sigma) {
    const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
    let lower = Math.floor(ideal);
    if (lower % 2 === 0) lower--;
    const m = Math.round((12 * sigma * sigma - 3 * lower * lower - 12 * lower - 9) / (-4 * lower - 4));
    return [0, 1, 2].map(i => (i < m ? lower : lower + 2));
  }

  // Zeilenweise filtern und dabei transponieren – so laufen beide Richtungen cache-freundlich.
  function boxTranspose(src, dst, w, h, r) {
    const norm = 1 / (2 * r + 1);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const first = src[row];
      const last = src[row + w - 1];
      let sum = first * (r + 1);
      for (let i = 0; i < r; i++) sum += src[row + Math.min(i, w - 1)];
      for (let x = 0; x < w; x++) {
        const add = x + r < w ? src[row + x + r] : last;
        const sub = x - r - 1 >= 0 ? src[row + x - r - 1] : first;
        sum += add - (x === 0 ? first : sub);
        dst[x * h + y] = sum * norm;
      }
    }
  }

  function blur(src, w, h, sigma) {
    if (sigma < 0.3) return Float32Array.from(src);
    let a = Float32Array.from(src);
    let b = new Float32Array(src.length);
    for (const size of boxSizes(sigma)) {
      const r = (size - 1) / 2;
      if (r < 1) continue;
      boxTranspose(a, b, w, h, r);
      boxTranspose(b, a, h, w, r);
    }
    return a;
  }

  // ---------- Text ----------

  function fontCss(size, font) {
    return `900 ${size}px ${FONTS[font] || FONTS.bold}`;
  }

  function widthPerPx(text, font) {
    measureCtx.font = fontCss(100, font);
    return measureCtx.measureText(text).width / 100;
  }

  function prepareText(text, p) {
    const s = (text || "").trim();
    return p.mode === "dual" && p.dual.uppercase ? s.toLocaleUpperCase() : s;
  }

  // Mögliche Zeilenumbrüche: an Leerzeichen und nach Bindestrichen
  function splits(text) {
    const result = [];
    for (const m of text.matchAll(/\s+|-(?=\S)/g)) {
      const end = m.index + (m[0] === "-" ? 1 : 0);
      const first = text.slice(0, end).trim();
      const second = text.slice(m.index + m[0].length).trim();
      if (first && second) result.push([first, second]);
    }
    return result;
  }

  const widest = (lines, font) => Math.max(...lines.map(l => widthPerPx(l, font)), 0.01);

  // Umbruch mit den gleichmäßigsten Zeilen, sonst null
  function bestSplit(text, font) {
    return splits(text).sort((x, y) => widest(x, font) - widest(y, font))[0] || null;
  }

  // Zeilen + Schriftgröße + Streckung je Zeile (kurze Zeilen werden bis 35 % verbreitert)
  function block(lines, size, font, refWidth = widest(lines, font)) {
    return {
      lines,
      size,
      stretch: lines.map(l => clamp(refWidth / (widthPerPx(l, font) || refWidth), 1, 1.35))
    };
  }

  // Zweizeilig nur, wenn die Schrift dadurch spürbar größer wird
  const TWO_LINE_GAIN = 1.15;

  function layoutDual(p, far, near) {
    const { font, size } = p.dual;
    const fit = lines => Math.min(MAX_FONT, MAX_TEXT_W / widest(lines, font));
    const options = (text) => {
      const two = p.twoLines ? bestSplit(text, font) : null;
      return two ? [[text], two] : [[text]];
    };
    let best = null;
    for (const f of options(far)) {
      for (const n of options(near)) {
        // Bei gleicher Zeilenzahl gleiche Schriftgröße, damit die Wörter sich überdecken
        const common = f.length === n.length ? Math.min(fit(f), fit(n)) : 0;
        const sizes = [common || fit(f), common || fit(n)];
        const score = Math.min(...sizes);
        if (!best || score > best.score * TWO_LINE_GAIN) best = { f, n, sizes, score, common };
      }
    }
    const { f, n, sizes, common } = best;
    const ref = common ? Math.max(widest(f, font), widest(n, font)) : undefined;
    const wf = widest(f, font) * sizes[0];
    const wn = widest(n, font) * sizes[1];
    return {
      far: block(f, sizes[0] * size / 100, font, ref),
      near: block(n, sizes[1] * size / 100, font, ref),
      lengthRatio: far && near ? Math.min(wf, wn) / Math.max(wf, wn) : 1
    };
  }

  function layoutMonkey(p, far, near) {
    const { font, fontSize } = p.monkey;
    const fit = (f, n) => Math.min(fontSize, (CARD_W - 80) / Math.max(widest(f, font), widest(n, font)));
    let lines = [[far], [near]];
    // Version-2-Größe beibehalten; umbrechen nur, wenn der Text sonst verkleinert werden müsste
    if (p.twoLines && fit(...lines) < fontSize) {
      const two = [bestSplit(far, font), bestSplit(near, font)];
      if (two[0] && (two[1] || !near) && fit(two[0], two[1] || [near]) > fit(...lines) * TWO_LINE_GAIN) {
        lines = [two[0], two[1] || [near]];
      }
    }
    const size = fit(...lines);
    const plain = l => ({ lines: l, size, stretch: l.map(() => 1) });
    return { far: plain(lines[0]), near: plain(lines[1]), lengthRatio: 1 };
  }

  // Zeilen, Schriftgrößen und Breitenausgleich für beide Wörter
  function layout(p) {
    const far = prepareText(p.farText, p);
    const near = prepareText(p.nearText, p);
    const L = p.mode === "dual" ? layoutDual(p, far, near) : layoutMonkey(p, far, near);
    return { ...L, complete: Boolean(far && near) };
  }

  // Textmaske 0…1; shift = optischer Ausgleich nach unten, Anteil der Schriftgröße
  function textMask(blk, font, w, h, shift, upper) {
    const c = makeCanvas(w, h);
    const x = c.getContext("2d", { willReadFrequently: true });
    const s = w / CARD_W;
    const lineHeight = blk.size * (upper ? 0.92 : 1.08);
    x.font = fontCss(blk.size, font);
    x.textAlign = "center";
    x.textBaseline = "middle";
    blk.lines.forEach((line, i) => {
      const dy = blk.size * shift + (i - (blk.lines.length - 1) / 2) * lineHeight;
      x.setTransform(s * blk.stretch[i], 0, 0, s, w / 2, h / 2 + dy * s);
      x.fillText(line, 0, 0);
    });
    const d = x.getImageData(0, 0, w, h).data;
    const out = new Float32Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] / 255;
    return out;
  }

  // ---------- Ebenen berechnen ----------

  function dualLayers(p, w, h) {
    const L = layout(p);
    const s = w / CARD_W;
    const { font, uppercase } = p.dual;
    const farMask = textMask(L.far, font, w, h, 0.06, uppercase);
    const nearMask = textMask(L.near, font, w, h, 0.06, uppercase);

    const far = blur(farMask, w, h, L.far.size * p.dual.farBlur / 1000 * s);
    const low = blur(nearMask, w, h, L.near.size * p.dual.nearWidth / 1000 * s);
    const near = new Float32Array(far.length);
    for (let i = 0; i < near.length; i++) near[i] = nearMask[i] - low[i];

    // weicher Nebel hinter beiden Wörtern: beruhigt den Hintergrund und schafft
    // Helligkeitsreserve für die hellen Kanten
    const union = new Float32Array(far.length);
    for (let i = 0; i < union.length; i++) union[i] = Math.max(farMask[i], nearMask[i]);
    const veil = blur(union, w, h, Math.max(L.far.size, L.near.size) * 0.2 * s);
    for (let i = 0; i < veil.length; i++) veil[i] = Math.min(1, veil[i] * 2.2);

    return { L, far, near, veil };
  }

  const VEIL_TONE = 0.80;
  const VEIL_ALPHA = 0.85;

  // Helligkeit (0…1) und Deckung der Textebene für "dual"
  function dualTone(layers, p, i) {
    const farC = p.dual.farStrength / 100 * 0.62;
    const nearC = p.dual.nearStrength / 100 * 0.75;
    return VEIL_TONE - farC * layers.far[i] - nearC * layers.near[i];
  }

  function drawBackground(ctx, w, h, bg) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    if (bg) {
      ctx.globalAlpha = 0.8;
      ctx.drawImage(bg, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = "overlay";
    ctx.globalAlpha = 0.12;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function putLayer(ctx, w, h, fill) {
    const c = makeCanvas(w, h);
    const x = c.getContext("2d");
    const img = x.createImageData(w, h);
    fill(img.data);
    x.putImageData(img, 0, 0);
    ctx.drawImage(c, 0, 0);
  }

  function renderDual(ctx, w, h, p) {
    const layers = dualLayers(p, w, h);
    putLayer(ctx, w, h, d => {
      for (let i = 0, j = 0; j < d.length; i++, j += 4) {
        const g = clamp(dualTone(layers, p, i), 0, 1) * 255;
        d[j] = g;
        d[j + 1] = g * 0.985;
        d[j + 2] = g * 0.99;
        const ink = Math.max(layers.veil[i] * VEIL_ALPHA, Math.abs(layers.near[i]));
        d[j + 3] = Math.min(1, ink) * 255;
      }
    });
  }

  // Deckungen des Verfahrens aus Version 2 (drei Halo-Stufen, Kanten, Füllung)
  function monkeyLayers(p, w, h) {
    const L = layout(p);
    const s = w / CARD_W;
    const halo = p.monkey.farHalo / 100;
    const base = p.monkey.farBlur * s;
    const farMask = textMask(L.far, p.monkey.font, w, h, 0.08, false);
    const f1 = blur(farMask, w, h, base * 2);
    const f2 = blur(farMask, w, h, base * 1.1);
    const f3 = blur(farMask, w, h, base * 0.6);
    const far = new Float32Array(farMask.length);
    for (let i = 0; i < far.length; i++) {
      far[i] = 1 - (1 - f1[i] * (0.15 + 0.25 * halo)) *
                   (1 - f2[i] * (0.35 + 0.25 * halo)) *
                   (1 - f3[i] * (0.5 + 0.3 * halo));
    }
    const nearMask = textMask(L.near, p.monkey.font, w, h, 0.08, false);
    const low = blur(nearMask, w, h, 4 * s);
    const fillMask = blur(nearMask, w, h, 1.5 * s);
    const edge = new Float32Array(far.length);
    const gain = (1 + p.monkey.nearStrength / 100 * 2);
    for (let i = 0; i < edge.length; i++) {
      edge[i] = Math.min(1, Math.abs(nearMask[i] - low[i]) * gain) * p.monkey.nearOpacity / 100;
    }
    return { L, far, edge, fillMask };
  }

  function renderMonkey(ctx, w, h, p) {
    const m = monkeyLayers(p, w, h);
    const fill = p.monkey.nearFill / 100;
    putLayer(ctx, w, h, d => {
      for (let i = 0, j = 0; j < d.length; i++, j += 4) {
        // schwarz (Fern) → schwarz (Kanten) → grau #777 (Füllung)
        const black = 1 - (1 - m.far[i]) * (1 - m.edge[i]);
        const fa = m.fillMask[i] * fill;
        const alpha = fa + black * (1 - fa);
        d[j] = d[j + 1] = d[j + 2] = alpha > 0 ? 119 * fa / alpha : 0;
        d[j + 3] = alpha * 255;
      }
    });
  }

  function render(ctx, w, h, p, bg) {
    ctx.clearRect(0, 0, w, h);
    drawBackground(ctx, w, h, bg);
    if (p.mode === "dual") renderDual(ctx, w, h, p);
    else renderMonkey(ctx, w, h, p);
  }

  // ---------- Entfernung ----------

  // Unschärfe des Auges (Sehschärfe 1,0) auf der Karte in Druck-Pixeln:
  // Gauß mit Sigma ≈ 1 Bogenminute.
  function eyeSigma(distanceM) {
    return distanceM * 1000 * 0.000291 / MM_PER_PX;
  }

  // Wie stark sind Fern- und Nah-Wort nach der Augen-Unschärfe noch zu sehen?
  // Liefert die Zonen: bis nearEnd dominiert das Nah-Wort, ab farStart das Fern-Wort,
  // readableTo = Entfernung, bis zu der die Buchstaben groß genug sind.
  const DISTANCES = [0.4, 0.7, 1, 1.3, 1.6, 2, 2.4, 2.8, 3.2, 3.7, 4.2, 4.8, 5.5, 6.3, 7.2, 8.2, 9.5, 11, 13, 15];

  function bandEnergy(data, w, h, sigmaEye, sigmaWide) {
    const a = blur(data, w, h, sigmaEye);
    const b = blur(data, w, h, sigmaWide);
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) * (a[i] - b[i]);
    return Math.sqrt(sum / a.length);
  }

  const EVAL_W = 496;
  const EVAL_H = 350;

  // Sichtbarer Anteil beider Wörter, inklusive der Stellen, an denen Papierweiß begrenzt
  function components(p, layers) {
    const n = layers.far.length;
    const base = { far: layers.far, near: new Float32Array(n) };
    const farOnly = new Float32Array(n);
    const nearOnly = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const without = clamp(dualTone(base, p, i), 0, 1);
      farOnly[i] = VEIL_TONE - without;
      nearOnly[i] = without - clamp(dualTone(layers, p, i), 0, 1);
    }
    return { farOnly, nearOnly, wide: layers.L.far.size * 0.22 * EVAL_W / CARD_W };
  }

  function ratioAt(c, d) {
    const eye = eyeSigma(d) * EVAL_W / CARD_W;
    const sw = Math.hypot(c.wide, eye);
    return bandEnergy(c.nearOnly, EVAL_W, EVAL_H, eye, sw) /
           (bandEnergy(c.farOnly, EVAL_W, EVAL_H, eye, sw) + 1e-6);
  }

  // Buchstaben sollten etwa doppelt so hoch sein wie die Sehschärfegrenze (5 Bogenminuten)
  function readableTo(L) {
    return 0.7 * L.far.size * MM_PER_PX / 2.9;
  }

  function evaluate(p) {
    const L = layout(p);
    const result = { L, readableTo: readableTo(L), nearEnd: 0, farStart: Infinity };
    if (p.mode !== "dual" || !L.complete) return result;
    const c = components(p, dualLayers(p, EVAL_W, EVAL_H));
    const ratios = DISTANCES.map(d => ({ d, r: ratioAt(c, d) }));
    result.nearEnd = crossing(ratios, NEAR_DOMINATES);
    result.farStart = crossing(ratios, FAR_DOMINATES);
    return result;
  }

  // Breiteste Nah-Kanten suchen, bei denen die erste Reihe nur noch das Fern-Wort liest:
  // so bleibt das Nah-Wort auf der Bühne maximal deutlich.
  const NEAR_WIDTH_MIN = 8;
  const NEAR_WIDTH_MAX = 40;

  function tuneNearWidth(p, firstRow) {
    if (!layout(p).complete) return p.dual.nearWidth;
    let lo = NEAR_WIDTH_MIN;
    let hi = NEAR_WIDTH_MAX;
    for (let i = 0; i < 6; i++) {
      const mid = (lo + hi) / 2;
      const q = { ...p, dual: { ...p.dual, nearWidth: mid } };
      const ok = ratioAt(components(q, dualLayers(q, EVAL_W, EVAL_H)), firstRow) < FAR_DOMINATES;
      if (ok) lo = mid;
      else hi = mid;
    }
    return Math.round(lo * 10) / 10;
  }

  // 1 = beide Wörter gleich breit
  function widthRatio(a, b, font) {
    const wa = widthPerPx(a.toLocaleUpperCase(), font);
    const wb = widthPerPx(b.toLocaleUpperCase(), font);
    return Math.min(wa, wb) / Math.max(wa, wb, 0.01);
  }

  // Grenzwerte an simulierten Ansichten abgelesen (Wortpaare/Schriften verglichen):
  // oberhalb 0,42 liest man das Nah-Wort, unterhalb 0,15 nur noch das Fern-Wort.
  const NEAR_DOMINATES = 0.42;
  const FAR_DOMINATES = 0.15;

  // Entfernung, bei der das Verhältnis Nah/Fern unter den Grenzwert fällt (linear interpoliert)
  function crossing(ratios, limit) {
    if (ratios[0].r < limit) return 0;
    for (let i = 1; i < ratios.length; i++) {
      if (ratios[i].r < limit) {
        const a = ratios[i - 1];
        const b = ratios[i];
        return a.d + (b.d - a.d) * (a.r - limit) / (a.r - b.r);
      }
    }
    return Infinity;
  }

  return {
    CARD_W, CARD_H, FONTS, NEAR_WIDTH_MIN, NEAR_WIDTH_MAX,
    clamp, makeCanvas, render, drawBackground, evaluate, tuneNearWidth, widthRatio, eyeSigma
  };
})();
