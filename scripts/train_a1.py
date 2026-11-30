#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
A1 模型训练：首年热度（同年 P90 相对分档）/ 相对口碑分位（同年 P75）

数据来源
  data/ml/model_dataset.csv     A0 已抓好的首年评论量（4,985 款，months_seen=12）——主标签
  data/ml/a1_curves.jsonl       本轮补抓的逐月曲线（能算首年 + 13-36 月长尾）
  data/joined/enrich_full.csv   成就/DLC/语言/平台/分类
  data/raw/fronk_steam.parquet  好评率现算 + 全量开发商历史战绩

输出
  data/ml/a1_model.json
  data/ml/a1_report.txt
"""
import json
import os

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A0_SET = os.path.join(ROOT, "data", "ml", "model_dataset.csv")
A1_SAMPLE = os.path.join(ROOT, "data", "ml", "a1_sample.csv")
CURVES = os.path.join(ROOT, "data", "ml", "a1_curves.jsonl")
ENRICH = os.path.join(ROOT, "data", "joined", "enrich_full.csv")
FRONK = os.path.join(ROOT, "data", "raw", "fronk_steam.parquet")
OUT_MODEL = os.path.join(ROOT, "data", "ml", "a1_model.json")
OUT_REPORT = os.path.join(ROOT, "data", "ml", "a1_report.txt")

lines = []


def log(msg=""):
    print(msg)
    lines.append(str(msg))


def load_curves():
    """逐月曲线 → 首年/13-36 月/观察月数；同一 appid 以成功行为准。"""
    rows = {}
    if not os.path.exists(CURVES):
        return pd.DataFrame(columns=["appid", "obs_months", "rev_12m_curve", "rev_13_36"])
    with open(CURVES, "r", encoding="utf-8") as f:
        for ln in f:
            ln = ln.strip()
            if not ln:
                continue
            try:
                obj = json.loads(ln)
            except Exception:
                continue
            appid = int(obj["appid"])
            if obj.get("status") != "ok" or not obj.get("months"):
                rows.setdefault(appid, None)
                continue
            months = obj["months"]
            rows[appid] = {
                "appid": appid,
                "obs_months": int(max(m[0] for m in months) + 1),
                "rev_12m_curve": sum(m[1] + m[2] for m in months if 0 <= m[0] <= 11),
                "rev_13_36": sum(m[1] + m[2] for m in months if 12 <= m[0] <= 35),
            }
    return pd.DataFrame([v for v in rows.values() if v])


def parse_owners(x):
    if not isinstance(x, str) or "-" not in x:
        return np.nan
    a, b = x.split("-")[:2]
    try:
        return (float(a.replace(",", "")) + float(b.replace(",", "")) / 2.0) / 2.0
    except Exception:
        return np.nan


def first_token(x):
    """Fronk 的 developers/publishers 是 ndarray；enrich_full 里是逗号分隔字符串。两种都取第一个。"""
    if isinstance(x, (list, tuple, np.ndarray)):
        return str(x[0]).strip() if len(x) else ""
    if not isinstance(x, str) or not x.strip():
        return ""
    return x.split(",")[0].strip()


def build_population_priors():
    """全量 Fronk 里算「该开发商在本作之前发布的游戏」的战绩（严格早于发售日）。"""
    pop = pd.read_parquet(FRONK, columns=["appID", "release_date", "developers", "positive", "negative"])
    pop = pop.dropna(subset=["release_date"]).copy()
    pop["release_date"] = pd.to_datetime(pop["release_date"], errors="coerce", format="mixed")
    pop = pop.dropna(subset=["release_date"])
    pop["appid"] = pop["appID"].astype("int64")
    pop["dev"] = pop["developers"].map(first_token)
    pop["pos"] = pd.to_numeric(pop["positive"], errors="coerce").fillna(0)
    pop["neg"] = pd.to_numeric(pop["negative"], errors="coerce").fillna(0)
    pop["rev"] = pop["pos"] + pop["neg"]
    pop["logrev"] = np.log1p(pop["rev"])
    pop["rating"] = np.where(pop["rev"] >= 10, pop["pos"] / pop["rev"].replace(0, np.nan) * 100, np.nan)

    d = pop[pop["dev"] != ""].sort_values(["dev", "release_date"], kind="mergesort").reset_index(drop=True)
    g = d.groupby("dev", sort=False)
    prior_n = g.cumcount().astype(float)
    prior_rev_sum = g["rev"].cumsum() - d["rev"]
    prior_mean_rev = np.where(prior_n > 0, prior_rev_sum / prior_n.replace(0, np.nan), np.nan)
    prior_max_logrev = g["logrev"].cummax().groupby(d["dev"]).shift(1)
    prior_n_rated = g["rating"].apply(lambda s: s.notna().cumsum()).reset_index(level=0, drop=True) - d["rating"].notna().astype(int)
    prior_rating_sum = g["rating"].apply(lambda s: s.fillna(0).cumsum()).reset_index(level=0, drop=True) - d["rating"].fillna(0)
    prior_mean_rating = np.where(prior_n_rated > 0, prior_rating_sum / prior_n_rated.replace(0, np.nan), np.nan)

    pri = pd.DataFrame(
        {
            "appid": d["appid"].values,
            "dev_prior_n": prior_n.values,
            "dev_prior_mean_rev": prior_mean_rev,
            "dev_prior_max_rev": prior_max_logrev.values,
            "dev_prior_mean_rating": prior_mean_rating,
        }
    ).drop_duplicates(subset=["appid"])
    base = pop[["appid", "rev", "rating"]].drop_duplicates(subset=["appid"]).rename(columns={"rev": "pop_rev", "rating": "pop_rating"})
    return pri.merge(base, on="appid", how="outer")


def prep_features(df, enrich, pri):
    df = df.merge(enrich, on="appid", how="left").merge(pri, on="appid", how="left")
    df["release_date"] = pd.to_datetime(df["release_date"], errors="coerce")
    df["release_month"] = df["release_date"].dt.month.fillna(6)
    for c in ("achievements", "dlc_count", "supported_languages_count", "windows", "mac", "linux", "price", "is_free"):
        df[c] = pd.to_numeric(df[c], errors="coerce")
    df["achievements"] = df["achievements"].fillna(0)
    df["dlc_count"] = df["dlc_count"].fillna(0)
    df["supported_languages_count"] = df["supported_languages_count"].fillna(1)
    df["price"] = df["price"].fillna(0)
    df["is_free"] = df["is_free"].fillna(0).astype(int)
    df["windows"] = df["windows"].fillna(1).astype(int)
    df["mac"] = df["mac"].fillna(0).astype(int)
    df["linux"] = df["linux"].fillna(0).astype(int)
    cats = df["categories"].fillna("")
    df["has_multiplayer"] = cats.str.contains("Multi-player", regex=False).astype(int)
    df["main_genre"] = df["main_genre"].fillna("Other")
    df["dev_prior_n"] = df["dev_prior_n"].fillna(0)
    df["dev_log_max_rev"] = np.log1p(df["dev_prior_max_rev"].fillna(0))
    df["dev_has_history"] = (df["dev_prior_n"] > 0).astype(int)
    df["dev_mean_rating"] = df["dev_prior_mean_rating"].fillna(-1).clip(-1, 100)
    return df


NUM_FEATS = [
    "dev_prior_n",
    "dev_log_max_rev",
    "dev_mean_rating",
    "achievements",
    "dlc_count",
    "supported_languages_count",
    "price",
    "is_free",
    "release_month",
    "windows",
    "mac",
    "linux",
    "has_multiplayer",
]


def design_matrix(df, genres, scaler=None):
    num = df[NUM_FEATS].astype(float).replace([np.inf, -np.inf], np.nan).fillna(0)
    if scaler is None:
        scaler = {"mean": num.mean().to_dict(), "std": num.std(ddof=0).replace(0, 1).to_dict()}
    z = (num - pd.Series(scaler["mean"])) / pd.Series(scaler["std"])
    g = pd.get_dummies(df["main_genre"], prefix="g")
    g = g.reindex(columns=[f"g_{x}" for x in genres], fill_value=0).astype(float)
    g = g.drop(columns=[f"g_{genres[0]}"])
    return pd.concat([z, g], axis=1), scaler


def evaluate(name, y, p_raw, p_cal):
    y = np.asarray(y)
    n = len(y)
    pos = int(y.sum())
    base = pos / n if n else float("nan")
    out = {
        "n": n,
        "positives": pos,
        "base_rate": round(float(base), 4),
        "pr_auc": round(float(average_precision_score(y, p_raw)) if pos else float("nan"), 4),
        "roc_auc": round(float(roc_auc_score(y, p_raw)) if pos else float("nan"), 4),
        "brier": round(float(brier_score_loss(y, p_cal)), 4),
        "brier_uncal": round(float(brier_score_loss(y, p_raw)), 4),
    }
    k = max(1, int(round(n * 0.1)))
    top = np.argsort(-np.asarray(p_raw))[:k]
    out["top10_precision"] = round(float(y[top].mean()), 4)
    out["top10_recall"] = round(float(y[top].sum() / pos), 4) if pos else float("nan")
    out["top10_lift"] = round(out["top10_precision"] / base, 2) if base else float("nan")
    log(
        f"[{name}] n={n} pos={pos} base={base:.4f} PR-AUC={out['pr_auc']:.4f} "
        f"ROC={out['roc_auc']:.4f} Brier={out['brier']:.4f} top10%命中={out['top10_precision']:.4f} lift={out['top10_lift']}"
    )
    return out


def fit_head(df, yname, genres, label_tag):
    tr = df[(df["year"] <= 2021) & df[yname].notna()]
    va = df[(df["year"] == 2022) & df[yname].notna()]
    te = df[(df["year"] >= 2023) & df[yname].notna()]
    ytr, yva, yte = tr[yname].astype(int), va[yname].astype(int), te[yname].astype(int)
    log(f"\n===== {label_tag}  label={yname}  train={len(tr)} val={len(va)} test={len(te)} =====")
    if len(tr) < 300 or ytr.sum() < 30:
        log("训练样本/正例不足，跳过")
        return None, None
    if len(va) < 80 or yva.sum() < 8 or len(te) < 80 or yte.sum() < 8:
        log("验证/测试样本或正例不足，跳过")
        return None, None

    Xtr, scaler = design_matrix(tr, genres)
    Xva, _ = design_matrix(va, genres, scaler)
    Xte, _ = design_matrix(te, genres, scaler)

    best = None
    for C in (0.05, 0.2, 1.0, 3.0):
        clf = LogisticRegression(C=C, max_iter=3000, solver="lbfgs")
        clf.fit(Xtr, ytr)
        pv = clf.predict_proba(Xva)[:, 1]
        ap = average_precision_score(yva, pv) if yva.sum() else 0.0
        if best is None or ap > best[0]:
            best = (ap, C, clf)
    _, C, clf = best
    log(f"logistic C={C}  val PR-AUC={best[0]:.4f}")

    pv = clf.predict_proba(Xva)[:, 1]
    pt_raw = clf.predict_proba(Xte)[:, 1]

    # 校准：统一 Platt（验证集正例只有 55/61，isotonic 尾部会把概率外推到 0.98，不可信）
    eps = 1e-6
    lg = lambda p: np.log(np.clip(p, eps, 1 - eps) / (1 - np.clip(p, eps, 1 - eps)))
    pl = LogisticRegression(C=1e6, max_iter=2000, solver="lbfgs")
    pl.fit(lg(pv).reshape(-1, 1), yva.values)
    a = float(pl.coef_[0][0])
    b = float(pl.intercept_[0])
    pt_cal = 1 / (1 + np.exp(-(a * lg(pt_raw) + b)))
    pv_cal = 1 / (1 + np.exp(-(a * lg(pv) + b)))
    platt = {"a": round(a, 6), "b": round(b, 6)}
    log(f"校准：Platt a={a:.3f} b={b:.3f}")

    metrics_val = evaluate(label_tag + " 验证集(2022)", yva.reset_index(drop=True), pv, pv_cal)
    metrics_test = evaluate(label_tag + " 测试集(2023+)", yte.reset_index(drop=True), pt_raw, pt_cal)

    by_year = {}
    for yr, sub in te.assign(_p=pt_cal).groupby("year"):
        yy = sub[yname].astype(int)
        if yy.sum() >= 5 and len(yy) >= 40:
            pred_top = np.argsort(-sub["_p"].values)[: max(1, len(yy) // 10)]
            by_year[str(int(yr))] = {
                "n": int(len(sub)),
                "positives": int(yy.sum()),
                "pr_auc": round(float(average_precision_score(yy, sub["_p"])), 4),
                "top10_hit": round(float(yy.iloc[pred_top].mean()), 4),
            }
            log(f"  {int(yr)}: n={len(sub)} pos={int(yy.sum())} PR-AUC={by_year[str(int(yr))]['pr_auc']}")

    hgb = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, max_depth=4, min_samples_leaf=25, l2_regularization=1.0, random_state=42)
    hgb.fit(Xtr, ytr)
    ph = hgb.predict_proba(Xte)[:, 1]
    hgb_test = {
        "pr_auc": round(float(average_precision_score(yte, ph)), 4),
        "roc_auc": round(float(roc_auc_score(yte, ph)), 4),
    }
    log(f"HistGB 测试 PR-AUC={hgb_test['pr_auc']} ROC={hgb_test['roc_auc']}")

    ths = np.linspace(0.01, 0.99, 99)
    f1s = []
    for t in ths:
        pred = pv_cal >= t
        tp = int(((pred == 1) & (yva.values == 1)).sum())
        f1s.append(2 * tp / (pred.sum() + yva.sum()) if (pred.sum() + yva.sum()) else 0)
    threshold = float(ths[int(np.argmax(f1s))]) if f1s else 0.5
    log(f"阈值(验证集F1最优)={threshold:.3f}")

    model = {
        "label": yname,
        "tag": label_tag,
        "C": C,
        "threshold": round(threshold, 4),
        "features": NUM_FEATS,
        "genres": genres,
        "baseline_genre": genres[0],
        "scaler": {"mean": {k: float(v) for k, v in scaler["mean"].items()}, "std": {k: float(v) for k, v in scaler["std"].items()}},
        "coef": [round(float(x), 6) for x in clf.coef_[0]],
        "intercept": round(float(clf.intercept_[0]), 6),
        "platt": platt,
        "isotonic": None,
        "metrics_val": metrics_val,
        "metrics_test": metrics_test,
        "by_year": by_year,
        "histgb_test": hgb_test,
    }
    return model, clf


def main():
    a0 = pd.read_csv(A0_SET)
    a0 = a0[a0["status"] == "ok"].copy()
    a0["rev_12m"] = pd.to_numeric(a0["reviews_12m"], errors="coerce")
    # 口径：label 是“最近 12 个月评论量”（days=365，抓取于 2026-11-20），不是发布首年
    base = a0[["appid", "name", "year", "release_date", "main_genre", "genres", "is_free", "rev_12m"]]

    curves = load_curves()
    sample = pd.read_csv(A1_SAMPLE)
    log(f"A0 近 12 个月标签 {len(a0)} 行；本轮逐月曲线可用 {len(curves)} 行（另作长尾备用）")

    df = base.merge(sample[["appid", "price"]], on="appid", how="left").drop_duplicates(subset=["appid"])
    log(f"训练样本 {len(df)} 行")

    enrich = pd.read_csv(ENRICH, usecols=["appid", "developers", "publishers", "windows", "mac", "linux", "dlc_count", "achievements", "categories", "supported_languages_count"])
    pri = build_population_priors()
    df = prep_features(df, enrich, pri)

    df["main_genre"] = df["main_genre"].astype(str).str.strip()
    genres = df["main_genre"].value_counts().index.tolist()[:12]
    df.loc[~df["main_genre"].isin(genres), "main_genre"] = "Other"

    # ---- 标签 1：当前注意力，近 12 个月评论量 >= 同发布年 P90 ----
    df = df[df["rev_12m"].notna()].copy()
    q90_map = df.groupby("year")["rev_12m"].quantile(0.9)
    df["q90"] = df["year"].map(q90_map)
    df["y_hot_p90"] = (df["rev_12m"] >= df["q90"]).astype(float)
    log("\n标签可用样本：%d 款，正例率 %.4f" % (len(df), df["y_hot_p90"].mean()))
    for yr, sub in df.groupby("year"):
        log(f"  {int(yr)}: n={len(sub)} P90切点={sub['q90'].iloc[0]:.0f} 正例率={sub['y_hot_p90'].mean():.4f}")

    # ---- 标签 2：相对口碑（同年 P75）----
    df["rating_now"] = df["pop_rating"]
    df["rating_q75"] = df.groupby("year")["rating_now"].transform(lambda s: s.quantile(0.75))
    df["y_rating_top"] = np.where(df["rating_now"].notna() & df["rating_q75"].notna(), (df["rating_now"] >= df["rating_q75"]).astype(float), np.nan)
    rated = int(df["y_rating_top"].notna().sum())
    rate_pos = float(np.nanmean(df["y_rating_top"])) if rated else float("nan")
    log("\n口碑标签可用：%d 款，前25%%占比 %.4f" % (rated, rate_pos))

    # ---- 标签 3：首年后长尾（需 36 个月曲线，样本不足则跳过）----
    long_model = None
    if "rev_13_36" in df.columns and df["rev_13_36"].notna().sum() >= 300:
        df["long_ratio"] = np.where(df["obs_months"].fillna(0) >= 36, df["rev_13_36"] / df["rev_12m"].replace(0, np.nan), np.nan)
        df["y_long"] = np.where(df["long_ratio"].notna(), (df["long_ratio"] >= 0.5).astype(float), np.nan)
        log("\n长尾可用样本：%d 款" % int(df["y_long"].notna().sum()))
        long_model, _ = fit_head(df, "y_long", genres, "长尾")
    else:
        df["y_long"] = np.nan
        log("\n长尾：逐月曲线样本不足（需发布后满 36 个月），本轮不上线该头")

    hot_model, hot_clf = fit_head(df, "y_hot_p90", genres, "近12个月热度")
    rating_model, _ = fit_head(df, "y_rating_top", genres, "相对口碑")

    bins = []
    if hot_model is not None:
        tr = df[(df["year"] <= 2021) & df["y_hot_p90"].notna()]
        Xtr, _ = design_matrix(tr, genres)
        ptr = hot_clf.predict_proba(Xtr)[:, 1]  # 分箱按 raw 分数切，概率用 Platt 换算
        pa, pb = hot_model["platt"]["a"], hot_model["platt"]["b"]
        lg2 = lambda p: np.log(np.clip(p, 1e-6, 1 - 1e-6) / (1 - np.clip(p, 1e-6, 1 - 1e-6)))
        edges = np.unique(np.quantile(ptr, [0, 0.2, 0.4, 0.6, 0.8, 0.9, 1.0]))
        for i in range(len(edges) - 1):
            m = (ptr >= edges[i]) & ((ptr < edges[i + 1]) if i < len(edges) - 2 else (ptr <= edges[i + 1]))
            if m.sum() < 30:
                continue
            r = tr.loc[m, "rev_12m"]
            mid = float(np.mean(edges[i : i + 2]))
            pm = 1 / (1 + np.exp(-(pa * lg2(np.array([mid]))[0] + pb)))
            bins.append(
                {
                    "raw_lo": round(float(edges[i]), 6),
                    "raw_hi": round(float(edges[i + 1]), 6),
                    "p": round(float(pm), 4),
                    "n": int(m.sum()),
                    "rev_p50": int(np.median(r)),
                    "rev_p90": int(np.quantile(r, 0.9)),
                    "hit_rate": round(float(tr.loc[m, "y_hot_p90"].mean()), 4),
                }
            )
        log("\n概率→近期评论量分箱：")
        for b in bins:
            log(f"  p={b['p']:.2f} n={b['n']} P50={b['rev_p50']} P90={b['rev_p90']} 命中率={b['hit_rate']}")

    payload = {
        "version": "a1-v1",
        "trained_at": pd.Timestamp.now().strftime("%Y-%m-%d %H:%M"),
        "sample": {"n": int(len(df)), "curves_ok": int(len(curves)), "curve_coverage": round(float(len(curves) / max(1, len(sample))), 4)},
        "split": {"train": "2015-2021", "val": "2022", "test": "2023-2024"},
        "heads": {"hot": hot_model, "long": long_model, "rating": rating_model},
        "magnitude_bins": bins,
        "label_notes": {
            "hot": "近 12 个月评论量（Steam appreviewhistogram days=365，抓取于 2026-11-20，窗口约 2025-11 至 2026-11）>= 同发布年 P90；对上线一年内的新作，这个窗口≈首年",
            "rating": "当前好评率(Fronk 快照 positive/negative) >= 同发布年 P75",
            "long": "第 13-36 月评论量 / 首年评论量 >= 0.5；需要满 36 个月逐月观察，本轮曲线样本不足，未上线",
        },
        "feature_notes": {
            "dev_prior_n": "该开发商在本作之前发布的游戏数（全量 Fronk，严格早于发售日）",
            "dev_log_max_rev": "开发商历史最热作品评论量 log1p",
            "dev_mean_rating": "开发商历史作品平均好评率，无历史=-1",
            "dev_has_history": "开发商此前是否发过游戏",
        },
    }
    with open(OUT_MODEL, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    with open(OUT_REPORT, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    log(f"\n已写出 {OUT_MODEL}")


if __name__ == "__main__":
    main()
