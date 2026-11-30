/**
 * A1 离线推理：三个头（首年热度 / 首年后长尾 / 同年口碑分位）共用一套线性特征。
 * 只做点积 + sigmoid + isotonic 插值，不发请求、不训练；系数来自 data/ml/a1_model.json。
 */
(function () {
  'use strict';

  function sigmoid(z) {
    if (z >= 0) {
      const e = Math.exp(-z);
      return 1 / (1 + e);
    }
    const e = Math.exp(z);
    return e / (1 + e);
  }

  function lerpCal(p, iso) {
    if (!iso || !Array.isArray(iso.x) || !iso.x.length) return p;
    const xs = iso.x;
    const ys = iso.y;
    if (p <= xs[0]) return ys[0];
    if (p >= xs[xs.length - 1]) return ys[ys.length - 1];
    let i = 1;
    while (i < xs.length && xs[i] < p) i += 1;
    const x0 = xs[i - 1];
    const x1 = xs[i];
    const t = x1 === x0 ? 0 : (p - x0) / (x1 - x0);
    return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
  }

  /** 把页面输入折成模型里的数值特征 */
  function featurize(input) {
    const devN = Number(input.dev_n) || 0;
    const devMax = Math.max(0, Number(input.dev_max_rev) || 0);
    const devRating = devN > 0 ? Math.max(0, Math.min(100, Number(input.dev_mean_rating) || 0)) : -1;
    return {
      dev_prior_n: devN,
      dev_log_max_rev: Math.log1p(devMax),
      dev_mean_rating: devRating,
      dev_has_history: devN > 0 ? 1 : 0,
      achievements: Math.max(0, Number(input.achievements) || 0),
      dlc_count: Math.max(0, Number(input.dlc_count) || 0),
      supported_languages_count: Math.max(1, Number(input.langs) || 1),
      price: Math.max(0, Number(input.price) || 0),
      is_free: Number(input.is_free) ? 1 : 0,
      release_month: Math.min(12, Math.max(1, Number(input.release_month) || 6)),
      windows: Number(input.windows) ? 1 : 0,
      mac: Number(input.mac) ? 1 : 0,
      linux: Number(input.linux) ? 1 : 0,
      has_multiplayer: Number(input.multiplayer) ? 1 : 0,
    };
  }

  function headProb(head, input) {
    if (!head) return null;
    const feats = featurize(input);
    const norm = head.scaler || { mean: {}, std: {} };
    let z = Number(head.intercept) || 0;
    head.features.forEach((name, i) => {
      const raw = Number(feats[name]);
      const mean = Number((norm.mean || {})[name] || 0);
      const std = Number((norm.std || {})[name] || 1) || 1;
      z += Number(head.coef[i] || 0) * ((raw - mean) / std);
    });
    if (input.main_genre && input.main_genre !== head.baseline_genre) {
      const idx = (head.genres || []).indexOf(input.main_genre);
      if (idx > 0) z += Number(head.coef[head.features.length + idx - 1] || 0);
    }
    const raw = sigmoid(z);
    let p = lerpCal(raw, head.isotonic);
    if (!head.isotonic && head.platt) {
      const a = Number(head.platt.a) || 1;
      const b = Number(head.platt.b) || 0;
      const pr = Math.min(1 - 1e-6, Math.max(1e-6, raw));
      const lg = Math.log(pr / (1 - pr));
      p = sigmoid(a * lg + b);
    }
    return { raw: raw, p: p };
  }

  /** 落在哪个量级档：按 raw 分数切箱（概率经 Platt 压缩，不能直接当边界） */
  function magnitude(model, raw) {
    const bins = (model && model.magnitude_bins) || [];
    if (!bins.length || raw == null) return null;
    for (let i = 0; i < bins.length; i += 1) {
      const lo = Number(bins[i].raw_lo);
      const hi = Number(bins[i].raw_hi);
      if (i === bins.length - 1 ? raw <= hi : raw >= lo && raw < hi) return bins[i];
    }
    return bins[bins.length - 1];
  }

  function predictAll(model, input) {
    if (!model || !model.heads) throw new Error('a1_model.json 未加载');
    const hot = headProb(model.heads.hot, input);
    const longTail = headProb(model.heads.long, input);
    const rating = headProb(model.heads.rating, input);
    return {
      hot: hot ? hot.p : null,
      hotRaw: hot ? hot.raw : null,
      long: longTail ? longTail.p : null,
      rating: rating ? rating.p : null,
      band: hot ? magnitude(model, hot.raw) : null,
    };
  }

  window.ModelLabA1 = { predictAll, sigmoid, featurize };
})();
