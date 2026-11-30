# -*- coding: utf-8 -*-
"""全量口碑派生数据（2026-11-25 改版）

口径：好评率 = positive / (positive + negative)，取自 Fronk 2026-09-08 快照；
只保留评论数 >= 10 的条目（低于 10 条的好评率噪声太大）。
与旧的 1,964 款头部样本同源：交集 1,952 款，逐款 |差值| 平均 0.0 分。

产出：
  data/market/rep_matrix.json   类型 × 四档（含均值、免费/付费均值、样本量、推荐量覆盖）
  data/market/dev_top.json      口碑最佳开发商（门槛名下 >=10 款）
  data/market/tag_cloud.json    32 个标签：全量款数 + 口碑均值（用于词云着色）
  data/market/rep_points.json   价格 × 好评率散点（每款一条，含名称）
  data/market/rep_top.json      高分且有量（推荐 >=100,000）的 TOP 10
"""
from __future__ import annotations

import ast
import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
FULL = ROOT / "data/market/market_full.csv"
FK = ROOT / "data/raw/fronk_steam.parquet"
OUT = ROOT / "data/market"
MIN_REVIEWS = 10
MIN_DEV_GAMES = 10
TOP_MIN_RECOMMEND = 100000

GENRE_CN = {
    "Action": "动作", "Adventure": "冒险", "Casual": "休闲", "Free To Play": "免费开玩",
    "Indie": "独立", "RPG": "角色扮演", "Racing": "竞速", "Simulation": "模拟",
    "Sports": "体育", "Strategy": "策略", "其他": "其他",
}


def devname(value) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if text.startswith("["):
        try:
            arr = ast.literal_eval(text)
            if isinstance(arr, (list, tuple)):
                return ", ".join(str(x).strip() for x in arr if str(x).strip())
        except Exception:
            return text.strip("[]'\" ")
    return text


def main() -> None:
    full = pd.read_csv(FULL, encoding="utf-8-sig", low_memory=False)
    fk = pd.read_parquet(FK, columns=["appID", "positive", "negative", "recommendations", "developers"])
    fk = fk.rename(columns={"appID": "appid"})
    fk["appid"] = fk["appid"].astype("int64")
    fk["total"] = fk["positive"].fillna(0) + fk["negative"].fillna(0)
    fk = fk[fk["total"] >= MIN_REVIEWS].copy()
    fk["rating"] = fk["positive"] / fk["total"] * 100

    merged = full.merge(fk[["appid", "total", "rating", "developers"]], on="appid", how="inner", suffixes=("_old", ""))
    rated = merged[merged["rating"].notna()].copy()
    rated["rating"] = rated["rating"].astype(float)
    rated["price_num"] = pd.to_numeric(rated["price"], errors="coerce").fillna(0)
    rated["main_genre"] = rated["main_genre"].fillna("其他")

    total_games = len(full)
    n = len(rated)
    free = rated[rated["is_free"] == 1]
    paid = rated[rated["is_free"] != 1]

    band_keys = [("ge95", "≥95", 95, 100.01), ("b85", "85–95", 85, 95),
                 ("b70", "70–85", 70, 85), ("lt70", "<70", 0, 70)]
    unrated = total_games - n
    bands = []
    for key, label, lo, hi in band_keys:
        count = int(((rated["rating"] >= lo) & (rated["rating"] < hi)).sum())
        bands.append({"key": key, "label": label, "count": count,
                      "share": round(count / total_games * 100, 1),
                      "share_of_rated": round(count / n * 100, 1)})
    bands.append({"key": "nr", "label": "无评级", "count": unrated,
                  "share": round(unrated / total_games * 100, 1),
                  "share_of_rated": None})

    # 类型 × 档位（五个列：四档 + 无评级；每行合计 = 该类型全量款数）
    rows = []
    genre_stats = {}
    full["main_genre"] = full["main_genre"].fillna("其他")
    for genre in sorted(full["main_genre"].unique()):
        all_sub = full[full["main_genre"] == genre]
        sub = rated[rated["main_genre"] == genre]
        if len(all_sub) < 100:
            continue
        counts = [int(((sub["rating"] >= lo) & (sub["rating"] < hi)).sum()) for _, _, lo, hi in band_keys]
        counts.append(int(len(all_sub) - len(sub)))
        paid_sub = sub[sub["price_num"] > 0]
        rows.append({
            "genre": genre,
            "name_cn": GENRE_CN.get(genre, genre),
            "total": int(len(all_sub)),
            "rated": int(len(sub)),
            "counts": counts,
            "avg_rating": round(float(sub["rating"].mean()), 1) if len(sub) else 0,
        })
        genre_stats[genre] = {
            "n": int(len(sub)),
            "n_all": int(len(all_sub)),
            "avg_rating": round(float(sub["rating"].mean()), 1) if len(sub) else 0,
            "avg_price": round(float(paid_sub["price_num"].mean()), 2) if len(paid_sub) else 0,
        }

    rec_matched = float(pd.to_numeric(rated["recommendations"], errors="coerce").fillna(0).sum())
    rec_total = float(pd.to_numeric(full["recommendations"], errors="coerce").fillna(0).sum())

    # 门槛敏感性：换评论数门槛后档位结构怎么动（页面上现成可讲的一段）
    # 只算 archive 里存在的 appid，数字才能和上面的 56,484 对齐
    fk_all = pd.read_parquet(FK, columns=["appID", "positive", "negative"])
    fk_all = fk_all.rename(columns={"appID": "appid"})
    fk_all["appid"] = fk_all["appid"].astype("int64")
    fk_all = fk_all[fk_all["appid"].isin(full["appid"])]
    fk_all["total"] = fk_all["positive"].fillna(0) + fk_all["negative"].fillna(0)
    fk_all["rating"] = fk_all["positive"] / fk_all["total"].replace(0, pd.NA) * 100
    thresholds = []
    for minimum in (1, 5, 10, 20, 50):
        sub = fk_all[fk_all["total"] >= minimum]
        counts = [int(((sub["rating"] >= lo) & (sub["rating"] < hi)).sum()) for _, _, lo, hi in band_keys]
        thresholds.append({
            "min": minimum,
            "n": int(len(sub)),
            "share": round(len(sub) / total_games * 100, 1),
            "S": counts[0], "A": counts[1], "B": counts[2], "C": counts[3],
        })

    rep_matrix = {
        "sample": n,
        "threshold": MIN_REVIEWS,
        "total_games": total_games,
        "share": round(n / total_games * 100, 1),
        "avg_rating": round(float(rated["rating"].mean()), 2),
        "median_rating": round(float(rated["rating"].median()), 2),
        "free": {"n": int(len(free)), "avg": round(float(free["rating"].mean()), 2)},
        "paid": {"n": int(len(paid)), "avg": round(float(paid["rating"].mean()), 2)},
        "unrated": {"n": unrated, "share": round(unrated / total_games * 100, 1)},
        "bands": bands,
        "recommend_coverage": round(rec_matched / rec_total * 100, 1),
        "rows": rows,
        "genre_stats": genre_stats,
        "thresholds": thresholds,
        "note": "口径：全量 " + f"{total_games:,}" + " 款为分母；其中 " + f"{n:,}" + " 款有真实好评率"
                "（好评率 = positive/(positive+negative)，Fronk 2026-09-08 快照，评论 ≥10 条），"
                "其余 " + f"{unrated:,}" + " 款评论不足 10 条，单列「无评级」、不参与分档；类型行只列全量 ≥100 款的，"
                "「其他」是没有任何大类命中的 " + f"{int((full['main_genre'] == '其他').sum()):,}" + " 款。",
    }
    (OUT / "rep_matrix.json").write_text(json.dumps(rep_matrix, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # 年度平均好评率（全量口径，2010–2024；2025/2026 快照缺好评率，不进曲线）
    years = []
    for year in range(2010, 2025):
        sub = rated[rated["year"] == year]
        if not len(sub):
            continue
        years.append({"year": year, "n": int(len(sub)), "avg_rating": round(float(sub["rating"].mean()), 2)})
    (OUT / "year_rating.json").write_text(
        json.dumps({
            "years": years,
            "sample": n,
            "note": "口径：全量 " + f"{n:,}" + " 款有真实好评率（评论 ≥10 条）的游戏按发售年份取均值；"
                    "2025/2026 的快照还没有 settle 后的好评率，不进曲线；样本 <20 款的年份在图上标注“样本少”。",
        }, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 开发商榜
    dev = rated[rated["developers"].notna()].copy()
    dev["developer"] = dev["developers"].map(devname)
    dev = dev[dev["developer"].ne("")]
    grouped = dev.groupby("developer").agg(n=("appid", "size"), avg_rating=("rating", "mean")).reset_index()
    eligible = int((grouped["n"] >= MIN_DEV_GAMES).sum())
    top = grouped[grouped["n"] >= MIN_DEV_GAMES].sort_values(["avg_rating", "n"], ascending=False).head(10)
    items = []
    for row in top.itertuples():
        sub = dev[dev["developer"] == row.developer].sort_values("recommendations", ascending=False)
        best = sub.iloc[0]
        items.append({
            "developer": row.developer,
            "n": int(row.n),
            "avg_rating": round(float(row.avg_rating), 2),
            "top_game": str(best["name"]),
            "top_recommendations": int(pd.to_numeric(best["recommendations"], errors="coerce") or 0),
        })
    dev_top = {
        "items": items,
        "threshold": MIN_DEV_GAMES,
        "eligible": eligible,
        "covered": int(len(grouped)),
        "note": "样本为 " + f"{n:,}" + " 款有真实好评率的游戏，入榜门槛名下 ≥" + str(MIN_DEV_GAMES)
                + " 款，按均分降序；不等于全量开发商排名。",
    }
    (OUT / "dev_top.json").write_text(json.dumps(dev_top, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # 标签云：款数来自全量，均分来自口碑子集
    count_rows = []
    for tags_text in full["sub_tags"]:
        for tag in [x.strip() for x in str(tags_text).split(",") if x.strip() and x.strip() != "未标注"]:
            count_rows.append(tag)
    counts = pd.Series(count_rows).value_counts()
    rating_rows = []
    for tags_text, rating in zip(rated["sub_tags"], rated["rating"]):
        for tag in [x.strip() for x in str(tags_text).split(",") if x.strip() and x.strip() != "未标注"]:
            rating_rows.append((tag, rating))
    tag_rating = pd.DataFrame(rating_rows, columns=["tag", "rating"]).groupby("tag").agg(
        n_rated=("rating", "size"), avg_rating=("rating", "mean")).reset_index()
    tag_map = {row.tag: (int(row.n_rated), round(float(row.avg_rating), 1)) for row in tag_rating.itertuples()}
    cloud_items = []
    for tag, count in counts.items():
        rated_n, avg = tag_map.get(tag, (0, None))
        cloud_items.append({"name": tag, "count": int(count), "n_rated": rated_n, "avg_rating": avg})
    cloud_items.sort(key=lambda x: -x["count"])
    values = [item["avg_rating"] for item in cloud_items if item["avg_rating"] is not None]
    tag_cloud = {
        "items": cloud_items,
        "max_count": max(item["count"] for item in cloud_items),
        "min_rating": min(values), "max_rating": max(values),
        "note": "大小按全量 155,372 款的标签出现次数；颜色按 " + f"{n:,}"
                + " 款口碑样本里该标签的平均好评率（样本 <20 款的不着色）。",
    }
    (OUT / "tag_cloud.json").write_text(json.dumps(tag_cloud, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # 散点：只画付费且有价的（免费游戏价格为 0，挤在一条竖线上没有信息量）
    pts_src = rated[(rated["is_free"] != 1) & (rated["price_num"] > 0)]
    points = [[int(a), str(nm)[:44], round(float(p), 2), round(float(r), 1), int(rc or 0)]
              for a, nm, p, r, rc in zip(pts_src["appid"], pts_src["name"], pts_src["price_num"],
                                         pts_src["rating"], pd.to_numeric(pts_src["recommendations"], errors="coerce").fillna(0))]
    rep_points = {"items": points, "note": "付费且有价的 " + f"{len(points):,}" + " 款；价格 USD、好评率 %、推荐数。"}
    (OUT / "rep_points.json").write_text(json.dumps(rep_points, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # 高分且有量的 TOP10 + 每个档位的 TOP10（按推荐数），供 S/A/B/C 切换
    hot = rated[pd.to_numeric(rated["recommendations"], errors="coerce").fillna(0) >= TOP_MIN_RECOMMEND]
    top_rated = hot.sort_values(["rating", "recommendations"], ascending=False).head(10)

    def band_rows(lo, hi):
        sub = rated[(rated["rating"] >= lo) & (rated["rating"] < hi)].copy()
        sub["rec"] = pd.to_numeric(sub["recommendations"], errors="coerce").fillna(0)
        sub = sub[sub["rec"] >= 10000].sort_values("rec", ascending=False).head(10)
        return [
            {
                "appid": int(row.appid),
                "name": str(row.name),
                "genre": row.main_genre,
                "rating": round(float(row.rating), 1),
                "recommendations": int(row.rec),
            }
            for row in sub.itertuples()
        ]

    rep_top = {
        "items": [
            {
                "appid": int(row.appid),
                "name": str(row.name),
                "genre": row.main_genre,
                "rating": round(float(row.rating), 1),
                "recommendations": int(pd.to_numeric(row.recommendations, errors="coerce") or 0),
            }
            for row in top_rated.itertuples()
        ],
        "bands": {
            "S": band_rows(95, 100.01),
            "A": band_rows(85, 95),
            "B": band_rows(70, 85),
            "C": band_rows(0, 70),
        },
        "threshold": TOP_MIN_RECOMMEND,
        "candidates": int(len(hot)),
        "note": "推荐数 ≥100,000 的 " + f"{len(hot):,}" + " 款里按好评率取前 10，避免小样本满分游戏混进来；"
                "S/A/B/C 各档另按推荐数取前 10（要求推荐 ≥10,000）。",
    }
    (OUT / "rep_top.json").write_text(json.dumps(rep_top, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    sizes = {name: (OUT / name).stat().st_size for name in
             ["rep_matrix.json", "dev_top.json", "tag_cloud.json", "rep_points.json", "rep_top.json"]}
    print("样本:", n, "占全量", round(n / total_games * 100, 1), "%")
    print("均分", round(rated["rating"].mean(), 2), "中位", round(rated["rating"].median(), 2),
          "| 免费", int(len(free)), round(free["rating"].mean(), 2), "付费", int(len(paid)), round(paid["rating"].mean(), 2))
    print("档位:", [(b["label"], b["count"], b["share"]) for b in bands])
    print("类型行:", len(rows), "开发商可参与:", eligible, "推荐覆盖:", rep_matrix["recommend_coverage"], "%")
    print("散点:", len(points), "TOP:", [(i["name"], i["rating"]) for i in rep_top["items"][:3]])
    print("文件:", {k: f"{v/1024:.0f}KB" for k, v in sizes.items()})


if __name__ == "__main__":
    main()
