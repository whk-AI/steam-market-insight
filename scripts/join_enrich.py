# -*- coding: utf-8 -*-
"""把 FronkonGames 快照里的补充字段按 appid 左连接进本地主表与口碑样本。

只新增列、不改 market_full.csv 的 21 列结构与既有值。
数据源：data/raw/fronk_steam.parquet（本地已下载，不联网）。
输出：data/joined/enrich_full.csv、data/joined/enrich_reviews.csv、data/joined/join_report.md
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
PARQUET = ROOT / "data/raw/fronk_steam.parquet"
FULL = ROOT / "data/market/market_full.csv"
REVIEWS = ROOT / "data/market/reviews_enriched.json"
OUT = ROOT / "data/joined"

KEEP = [
    "appID", "developers", "publishers", "windows", "mac", "linux",
    "estimated_owners", "supported_languages", "dlc_count", "achievements",
    "categories", "tags", "median_playtime_forever", "average_playtime_forever",
]


def join_list(value) -> str:
    """list/ndarray 统一成 'a;b' 字符串；空值返回空串（不填默认值）。"""
    if value is None:
        return ""
    if hasattr(value, "tolist"):
        value = value.tolist()
    if isinstance(value, (list, tuple)):
        items = [str(item).strip() for item in value if str(item).strip()]
        return ";".join(items)
    text = str(value).strip()
    return "" if text in ("", "[]", "nan", "None") else text


def lang_count(value) -> float:
    if hasattr(value, "tolist"):
        value = value.tolist()
    if isinstance(value, (list, tuple)):
        return float(len([item for item in value if str(item).strip()]))
    return float("nan")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)

    full = pd.read_csv(FULL, encoding="utf-8-sig", low_memory=False, usecols=["appid"])
    reviews = json.loads(REVIEWS.read_text(encoding="utf-8"))["items"]
    review_ids = pd.DataFrame({"appid": [int(item["appid"]) for item in reviews]})

    fk = pd.read_parquet(PARQUET, columns=KEEP)
    fk = fk.rename(columns={"appID": "appid"})
    fk["appid"] = pd.to_numeric(fk["appid"], errors="coerce")
    fk = fk.dropna(subset=["appid"])
    fk["appid"] = fk["appid"].astype("int64")
    fk = fk.drop_duplicates(subset=["appid"], keep="first")

    for col in ("developers", "publishers", "categories", "tags"):
        fk[col] = fk[col].map(join_list)
    fk["supported_languages_count"] = fk["supported_languages"].map(lang_count)
    fk = fk.drop(columns=["supported_languages"])
    for col in ("windows", "mac", "linux"):
        fk[col] = fk[col].fillna(False).astype(int)
    fk["estimated_owners"] = fk["estimated_owners"].fillna("").astype(str).str.strip()
    fk.loc[fk["estimated_owners"].isin(["nan", "None"]), "estimated_owners"] = ""

    # 计数类字段换成可空整数，写盘时是 6237 而不是 6237.0
    for col in ("supported_languages_count", "dlc_count", "achievements",
                "median_playtime_forever", "average_playtime_forever"):
        fk[col] = fk[col].round(0).astype("Int64")

    renamed = {
        "developers": "developers", "publishers": "publishers",
        "median_playtime_forever": "median_playtime", "average_playtime_forever": "avg_playtime",
    }
    fk = fk.rename(columns=renamed)

    def attach(ids: pd.DataFrame, label: str) -> pd.DataFrame:
        joined = ids.merge(fk, on="appid", how="left", indicator=True)
        hit = int((joined["_merge"] == "both").sum())
        joined = joined.drop(columns=["_merge"])
        # join 不到时 merge 会给出 NaN；文本字段统一落成空串（“留空”），
        # 数值字段（平台 0/1、时长）保留 NaN，避免被当成“已支持 / 0 分钟”。
        for col in ("developers", "publishers", "estimated_owners", "categories", "tags"):
            joined[col] = joined[col].fillna("")
        path = OUT / f"enrich_{label}.csv"
        joined.to_csv(path, index=False, encoding="utf-8-sig")
        print(f"[{label}] 输入 {len(ids):,} 款 · 命中 {hit:,} 款 · 覆盖率 {hit / len(ids) * 100:.1f}% → {path.name}")
        return joined

    joined_full = attach(full, "full")
    joined_reviews = attach(review_ids, "reviews")

    # ---- 覆盖率报告 ----
    fields = ["developers", "publishers", "windows", "mac", "linux", "estimated_owners",
              "supported_languages_count", "dlc_count", "achievements", "categories", "tags",
              "median_playtime", "avg_playtime"]
    def has_value(series) -> int:
        """数值列按 notna 计；文本列按“有非空内容”计（NaN/空串/'[]' 都不算）。"""
        if pd.api.types.is_numeric_dtype(series):
            return int(series.notna().sum())
        text = series.dropna().astype(str).str.strip()
        return int((~text.isin({"", "nan", "None", "[]", "<NA>"})).sum())

    lines = ["# Fronk 补充字段 join 覆盖率", "",
             f"- 源：`data/raw/fronk_steam.parquet`（{len(fk):,} 款，快照 2026-09-08）",
             f"- 全量主表：`market_full.csv` {len(full):,} 款（join 命中 {int((joined_full['windows'].notna()).sum()):,} 款）",
             f"- 口碑样本：`reviews_enriched.json` {len(review_ids):,} 款（命中 {int((joined_reviews['developers'].astype(str).str.strip() != '').sum()):,} 款）",
             "", "## 逐字段有值率", "",
             "| 字段 | 全量有值 | 全量占比 | 样本有值 | 样本占比 |",
             "|---|---|---|---|---|"]
    for col in fields:
        if col in ("windows", "mac", "linux"):
            full_has = int((joined_full[col] == 1).sum())
            rev_has = int((joined_reviews[col] == 1).sum())
            label = col + " 支持"
        else:
            full_has = has_value(joined_full[col])
            rev_has = has_value(joined_reviews[col])
            label = col
        lines.append(f"| {label} | {full_has:,} | {full_has / len(full) * 100:.1f}% | "
                     f"{rev_has:,} | {rev_has / len(review_ids) * 100:.1f}% |")

    no_dev = joined_reviews[joined_reviews["developers"].astype(str).str.strip() == ""]
    lines += ["", "## 口碑样本里开发商为空的 10 条样例", ""]
    for row in no_dev.head(10).itertuples():
        lines.append(f"- appid {row.appid}")
    lines += ["", "## 口径", "",
              "- 只做左连接：join 不到的字段留空，不填 0、不填默认值。",
              "- `achievements` / `dlc_count` 的 0 是真实值，不是缺失。",
              "- `windows/mac/linux` 转成 0/1；join 不到的行保持 NaN 写盘为空，不当作“不支持”。",
              "- `tags` 在 Fronk 快照里为空数组，跟随源数据保持空，不回填。",
              "- 主表 `market_full.csv` 的 21 列结构与取值未改动。", ""]
    (OUT / "join_report.md").write_text("\n".join(lines), encoding="utf-8")

    print("\n平台支持（全量命中行）：",
          f"Windows {int((joined_full['windows'] == 1).sum()):,}",
          f"Mac {int((joined_full['mac'] == 1).sum()):,}",
          f"Linux {int((joined_full['linux'] == 1).sum()):,}")
    print(f"口碑样本开发商非空：{int((joined_reviews['developers'].astype(str).str.strip() != '').sum()):,} / {len(joined_reviews):,}")
    print(f"口碑样本时长有值：{int(joined_reviews['median_playtime'].notna().sum()):,} / {len(joined_reviews):,}")
    print(f"报告 → {OUT / 'join_report.md'}")


if __name__ == "__main__":
    main()
