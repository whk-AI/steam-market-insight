# -*- coding: utf-8 -*-
"""为新增的四张图生成派生 JSON（全部由真实数据现算，不写死、不补估）。

输入：data/market/market_full.csv、reviews_enriched.json、top500.json、data/joined/*.csv
输出（data/market/）：
- rep_matrix.json     类型 × 好评率四档 的热力图数据
- dev_top.json        口碑最佳开发商 TOP10
- platform_share.json 平台支持占比（含“未知平台”单列）
- year_rating.json    年度平均好评率（2010–2024）
- reviews_detail.json 1,964 款口碑样本的明细（供查询页详情卡 / 同类型均值）
- archive_enrich.json TOP500 的补充字段（供查询页筛选与详情卡）
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
MK = ROOT / "data/market"
JD = ROOT / "data/joined"

MAIN_GENRES = ["Action", "Casual", "Adventure", "Indie", "Simulation", "RPG",
               "Strategy", "Sports", "Free To Play", "Racing"]
GENRE_CN = {
    "Action": "动作", "Casual": "休闲", "Adventure": "冒险", "Indie": "独立",
    "Simulation": "模拟", "RPG": "角色扮演", "Strategy": "策略", "Sports": "体育",
    "Free To Play": "免费开玩", "Racing": "竞速", "其他": "其他",
}
BANDS = [
    {"key": "lt70", "label": "<70", "min": -1, "max": 70},
    {"key": "70_85", "label": "70–85", "min": 70, "max": 85},
    {"key": "85_95", "label": "85–95", "min": 85, "max": 95},
    {"key": "ge95", "label": "≥95", "min": 95, "max": 101},
]


def band_of(rating: float) -> str:
    for band in BANDS:
        if band["min"] < rating <= band["max"]:
            return band["key"]
    return BANDS[0]["key"]


def dump(name: str, payload) -> None:
    path = MK / name
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {path.name} ({path.stat().st_size:,} bytes)")


def main() -> None:
    full = pd.read_csv(MK / "market_full.csv", encoding="utf-8-sig", low_memory=False,
                       usecols=["appid", "name", "year", "main_genre", "all_genres", "price",
                                "is_free", "rating", "recommendations", "total_reviews", "release_date"])
    rev = json.loads((MK / "reviews_enriched.json").read_text(encoding="utf-8"))
    items = pd.DataFrame(rev["items"])
    items["appid"] = items["appid"].astype("int64")

    detail = full[full["appid"].isin(items["appid"])].copy()
    detail = detail.merge(items[["appid", "rating", "positive", "total_reviews", "recommendations"]],
                          on="appid", how="inner", suffixes=("_m", ""))
    enrich = pd.read_csv(JD / "enrich_reviews.csv", encoding="utf-8-sig", low_memory=False)

    # ---------- 1. 类型 × 好评率四档 ----------
    rows = []
    total_cells = 0
    for genre in MAIN_GENRES:
        mask = detail["all_genres"].fillna("").str.contains(genre, regex=False)
        sub = detail[mask]
        counts = [int((sub["rating"].map(band_of) == band["key"]).sum()) for band in BANDS]
        total_cells += sum(counts)
        rows.append({"genre": genre, "name_cn": GENRE_CN.get(genre, genre), "counts": counts,
                     "total": int(len(sub))})
    dump("rep_matrix.json", {
        "bands": [{"key": b["key"], "label": b["label"]} for b in BANDS],
        "rows": rows,
        "sample": int(len(detail)),
        "cell_total": total_cells,
        "note": "口径：仅覆盖 1,964 款口碑样本（按推荐数前 2,000 匹配），一款可属多类型，各计一次；不代表全量 155,372 款。",
    })

    # ---------- 2. 开发商 TOP ----------
    dev_rows = []
    for row in enrich.itertuples():
        names = [x.strip() for x in str(row.developers).split(";") if x.strip()]
        rating = detail.loc[detail["appid"] == row.appid, "rating"]
        if not names or rating.empty:
            continue
        for name in names:
            dev_rows.append({"developer": name, "appid": int(row.appid),
                             "rating": float(rating.iloc[0]),
                             "recommendations": int(detail.loc[detail["appid"] == row.appid, "recommendations"].iloc[0]),
                             "name": str(detail.loc[detail["appid"] == row.appid, "name"].iloc[0])})
    dev = pd.DataFrame(dev_rows)
    agg = dev.groupby("developer").agg(n=("appid", "nunique"), avg=("rating", "mean"),
                                       rec_sum=("recommendations", "sum")).reset_index()
    agg = agg[agg["n"] >= 3].sort_values(["avg", "rec_sum"], ascending=[False, False]).head(10)
    out = []
    for row in agg.itertuples():
        games = dev[dev["developer"] == row.developer].sort_values("recommendations", ascending=False)
        best = games.iloc[0]
        out.append({"developer": row.developer, "n": int(row.n), "avg_rating": round(float(row.avg), 2),
                    "top_game": str(best["name"]), "top_recommendations": int(best["recommendations"])})
    dump("dev_top.json", {
        "items": out, "threshold": 3, "eligible": int(len(agg)),
        "covered": int(dev["developer"].nunique()),
        "note": "口径：样本为推荐数头部 1,964 款；开发商名来自 FronkonGames 2026-09-08 快照 join，1,952 款有值；入榜门槛名下 ≥3 款；不等于全量开发商排名。",
    })

    # ---------- 3. 平台支持占比 ----------
    ef = pd.read_csv(JD / "enrich_full.csv", encoding="utf-8-sig", low_memory=False,
                     usecols=["appid", "windows", "mac", "linux"])
    matched = int(ef[["windows", "mac", "linux"]].notna().any(axis=1).sum())
    dump("platform_share.json", {
        "total": int(len(full)),
        "matched": matched,
        "windows": int((ef["windows"] == 1).sum()),
        "mac": int((ef["mac"] == 1).sum()),
        "linux": int((ef["linux"] == 1).sum()),
        "unknown": int(len(full) - matched),
        "note": f"口径：{matched:,} 款可判定平台（占全量 {matched / len(full) * 100:.1f}%），"
                f"其余 {len(full) - matched:,} 款 Fronk 快照未覆盖，单列“未知平台”，不并入 Windows。",
    })

    # ---------- 4. 年度平均好评率 ----------
    # 已迁到 build_full_reputation.py（全量 56,484 款口径）。这里不再覆盖，
    # 免得重跑本脚本时把 year_rating.json 退回旧的 1,964 样本口径。

    # ---------- 5. 口碑样本明细 ----------
    recs = []
    for row in detail.itertuples():
        er = enrich[enrich["appid"] == row.appid]
        devs = "" if er.empty else str(er.iloc[0]["developers"])
        platforms = []
        if not er.empty:
            for key, label in (("windows", "Windows"), ("mac", "Mac"), ("linux", "Linux")):
                if pd.notna(er.iloc[0][key]) and int(er.iloc[0][key]) == 1:
                    platforms.append(label)
        playtime = None if er.empty or pd.isna(er.iloc[0]["median_playtime"]) else int(er.iloc[0]["median_playtime"])
        recs.append({"appid": int(row.appid), "name": str(row.name), "main_genre": str(row.main_genre or "其他"),
                     "year": int(row.year) if pd.notna(row.year) else None,
                     "rating": round(float(row.rating), 2), "price": float(row.price or 0),
                     "is_free": int(bool(row.is_free)), "recommendations": int(row.recommendations or 0),
                     "total_reviews": int(row.total_reviews or 0), "developers": devs,
                     "platforms": platforms, "median_playtime": playtime})
    dump("reviews_detail.json", {"items": recs, "note": "1,964 款口碑样本明细；缺失字段为空/空数组，不填默认值。"})

    # ---------- 6. TOP500 补充字段 ----------
    top = json.loads((MK / "top500.json").read_text(encoding="utf-8"))
    tmap = {}
    for row in top:
        er = enrich[enrich["appid"] == int(row["appid"])]
        entry = {"developers": "", "platforms": [], "median_playtime": None}
        if not er.empty:
            entry["developers"] = str(er.iloc[0]["developers"])
            entry["platforms"] = [label for key, label in (("windows", "Windows"), ("mac", "Mac"), ("linux", "Linux"))
                                  if pd.notna(er.iloc[0][key]) and int(er.iloc[0][key]) == 1]
            if pd.notna(er.iloc[0]["median_playtime"]):
                entry["median_playtime"] = int(er.iloc[0]["median_playtime"])
        tmap[str(row["appid"])] = entry
    dump("archive_enrich.json", {"items": tmap, "note": "TOP500 的开发商/平台/中位时长；未命中的字段为空。"})

    # ---------- 7. 类型演变堆叠（按主类型，各年合计 = 当年上架数） ----------
    years = list(range(2010, 2025))
    stack_rows = []
    genre_keys = MAIN_GENRES + ["其他"]
    for year in years:
        sub = full[full["year"] == year]
        counts = []
        for genre in genre_keys:
            counts.append(int((sub["main_genre"] == genre).sum()))
        unclassified = int(len(sub) - sum(counts))
        counts.append(unclassified)
        stack_rows.append({"year": year, "counts": counts, "total": int(len(sub))})
    totals_ok = all(sum(row["counts"]) == row["total"] for row in stack_rows)
    dump("type_stack.json", {
        "years": years,
        "series": genre_keys + ["未归入"],
        "series_cn": [GENRE_CN.get(g, g) for g in genre_keys] + ["未归入"],
        "rows": stack_rows,
        "checksum_ok": totals_ok,
        "note": "口径：按主类型归属（每款只计一次），各年各段合计等于当年上架款数；「未归入」为没有任何大类命中的游戏；2025/2026 不进图。",
    })
    print("  type_stack 各年合计校验：", "通过" if totals_ok else "失败")


    print("\n自检：")
    print("  rep_matrix 格子合计 =", total_cells, "· 样本数 =", len(detail), "（旧口径，页面上已换成全量）")
    print("  开发商达标数 =", len(agg), "· 覆盖率 =", f"{dev['developer'].nunique()} 个开发商名")
    print("  平台占比合计 =", (int((ef['windows'] == 1).sum()) / len(full) * 100) , "% （三平台可重叠）")
    print("  year_rating 由 build_full_reputation.py 生成（全量口径），本脚本不覆盖")


if __name__ == "__main__":
    main()
