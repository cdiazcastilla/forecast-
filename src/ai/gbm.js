// Gradient Boosting Machine (árboles de regresión con histogramas) implementado desde cero.
// Soporta pérdida cuadrática (regresión) y logística (clasificación binaria),
// submuestreo de filas/columnas, regularización L2 (lambda), min_child_weight y
// early stopping sobre un conjunto de validación.

function quantileBins(values, nBins) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  const edges = [];
  for (let i = 1; i < nBins; i++) {
    const q = v[Math.min(v.length - 1, Math.floor((i / nBins) * v.length))];
    if (q !== undefined && (edges.length === 0 || q > edges[edges.length - 1])) edges.push(q);
  }
  return edges;
}

function binIndex(edges, x) {
  let lo = 0, hi = edges.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (x <= edges[mid]) hi = mid; else lo = mid + 1; }
  return lo;
}

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

export class GBM {
  constructor(opts = {}) {
    this.o = {
      loss: 'squared', nEstimators: 300, learningRate: 0.05, maxDepth: 4, minChildWeight: 3,
      lambda: 1.0, gamma: 0, subsample: 0.8, colsample: 0.8, nBins: 32, earlyStopping: 30, seed: 42, ...opts,
    };
    this.trees = [];
  }

  _prep(X) {
    const n = X.length, d = X[0].length;
    const B = new Array(d);
    for (let j = 0; j < d; j++) {
      const col = new Uint8Array(n);
      const edges = this.edges[j];
      for (let i = 0; i < n; i++) col[i] = binIndex(edges, X[i][j]);
      B[j] = col;
    }
    return B;
  }

  fit(X, y, { Xval, yval, weights } = {}) {
    const o = this.o, n = X.length, d = X[0].length;
    const rnd = mulberry32(o.seed);
    this.nFeatures = d;
    this.edges = [];
    for (let j = 0; j < d; j++) this.edges.push(quantileBins(X.map((r) => r[j]), o.nBins));
    const B = this._prep(X);
    const w = weights || new Float64Array(n).fill(1);

    if (o.loss === 'logistic') {
      let s = 0, sw = 0; for (let i = 0; i < n; i++) { s += y[i] * w[i]; sw += w[i]; }
      const p = Math.min(0.99, Math.max(0.01, s / sw));
      this.base = Math.log(p / (1 - p));
    } else {
      let s = 0, sw = 0; for (let i = 0; i < n; i++) { s += y[i] * w[i]; sw += w[i]; }
      this.base = s / sw;
    }
    const F = new Float64Array(n).fill(this.base);
    const g = new Float64Array(n), h = new Float64Array(n);
    this.gain = new Float64Array(d);

    let Fval = Xval ? new Float64Array(Xval.length).fill(this.base) : null;
    let best = Infinity, bestIter = 0;
    this.trees = [];

    for (let it = 0; it < o.nEstimators; it++) {
      for (let i = 0; i < n; i++) {
        if (o.loss === 'logistic') { const p = sigmoid(F[i]); g[i] = (p - y[i]) * w[i]; h[i] = Math.max(p * (1 - p), 1e-6) * w[i]; }
        else { g[i] = (F[i] - y[i]) * w[i]; h[i] = w[i]; }
      }
      const rows = [];
      for (let i = 0; i < n; i++) if (rnd() < o.subsample) rows.push(i);
      const cols = [];
      for (let j = 0; j < d; j++) if (rnd() < o.colsample) cols.push(j);
      if (!cols.length) cols.push(Math.floor(rnd() * d));

      const tree = this._grow(B, g, h, rows, cols, 0);
      this.trees.push(tree);
      for (let i = 0; i < n; i++) F[i] += o.learningRate * this._predBinned(tree, B, i);

      if (Xval) {
        let loss = 0;
        for (let i = 0; i < Xval.length; i++) {
          Fval[i] += o.learningRate * this._predRaw(tree, Xval[i]);
          if (o.loss === 'logistic') { const p = Math.min(1 - 1e-7, Math.max(1e-7, sigmoid(Fval[i]))); loss -= yval[i] * Math.log(p) + (1 - yval[i]) * Math.log(1 - p); }
          else loss += (Fval[i] - yval[i]) ** 2;
        }
        if (loss < best - 1e-9) { best = loss; bestIter = it + 1; }
        else if (it + 1 - bestIter >= o.earlyStopping) break;
      }
    }
    if (Xval && bestIter > 0) this.trees.length = bestIter;
    this.bestIteration = this.trees.length;
    return this;
  }

  _leaf(G, H) { return -G / (H + this.o.lambda); }

  _grow(B, g, h, rows, cols, depth) {
    let G = 0, H = 0;
    for (const i of rows) { G += g[i]; H += h[i]; }
    const o = this.o;
    if (depth >= o.maxDepth || rows.length < 2 * o.minChildWeight) return { v: this._leaf(G, H) };
    const parentScore = (G * G) / (H + o.lambda);
    let bestGain = o.gamma, bestF = -1, bestBin = -1;
    const nb = o.nBins + 1;
    const hg = new Float64Array(nb), hh = new Float64Array(nb);
    for (const j of cols) {
      hg.fill(0); hh.fill(0);
      const col = B[j];
      for (const i of rows) { hg[col[i]] += g[i]; hh[col[i]] += h[i]; }
      let GL = 0, HL = 0;
      for (let b = 0; b < nb - 1; b++) {
        GL += hg[b]; HL += hh[b];
        const GR = G - GL, HR = H - HL;
        if (HL < o.minChildWeight || HR < o.minChildWeight) continue;
        const gain = (GL * GL) / (HL + o.lambda) + (GR * GR) / (HR + o.lambda) - parentScore;
        if (gain > bestGain) { bestGain = gain; bestF = j; bestBin = b; }
      }
    }
    if (bestF < 0) return { v: this._leaf(G, H) };
    this.gain[bestF] += bestGain;
    const L = [], R = [];
    const col = B[bestF];
    for (const i of rows) (col[i] <= bestBin ? L : R).push(i);
    const edges = this.edges[bestF];
    const thr = bestBin < edges.length ? edges[bestBin] : Infinity;
    return { f: bestF, bin: bestBin, thr, l: this._grow(B, g, h, L, cols, depth + 1), r: this._grow(B, g, h, R, cols, depth + 1) };
  }

  _predBinned(t, B, i) { while (t.v === undefined) t = B[t.f][i] <= t.bin ? t.l : t.r; return t.v; }
  _predRaw(t, x) { while (t.v === undefined) t = x[t.f] <= t.thr ? t.l : t.r; return t.v; }

  predictRaw(x) {
    let s = this.base;
    for (const t of this.trees) s += this.o.learningRate * this._predRaw(t, x);
    return s;
  }

  predict(x) {
    const z = this.predictRaw(x);
    return this.o.loss === 'logistic' ? sigmoid(z) : z;
  }

  featureImportance() {
    const tot = this.gain.reduce((a, b) => a + b, 0) || 1;
    return Array.from(this.gain, (v) => v / tot);
  }
}
