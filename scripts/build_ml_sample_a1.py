"""Build the A1 training sample (10k games, stratified by release year).

Same population and cleaning rules as build_ml_sample.py, but a bigger N and
separate output files so the A0 artifacts stay untouched.
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
INP = ROOT / "data" / "market" / "market_full.csv"
OUT = ROOT / "data" / "ml" / "a1_sample.csv"
META = ROOT / "data" / "ml" / "a1_sample_meta.json"
N = 10000
SEED = 42
LO = pd.Timestamp("2015-01-01")
HI = pd.Timestamp("2025-11-01")


def clean_genres(value: object) -> str:
    tokens = []
    for token in str(value or "").split(","):
        token = token.strip()
        if not token:
            continue
        try:
            token.encode("ascii")
        except UnicodeEncodeError:
            if token not in {"未知", "其他"}:
                continue
        if token.lower() in {"unknown", "none", "nan"}:
            continue
        tokens.append(token)
    return ",".join(tokens)


def main() -> None:
    df = pd.read_csv(INP, encoding="utf-8-sig")
    df["release_date"] = pd.to_datetime(df["release_date"], errors="coerce")
    df = df[(df["release_date"] >= LO) & (df["release_date"] <= HI) & df["year"].between(2015, 2025)].copy()
    df = df.dropna(subset=["release_date", "appid", "main_genre"])
    df["appid"] = df["appid"].astype("int64")
    known_main = {
        "Action", "Adventure", "Casual", "Indie", "Massively Multiplayer", "Racing",
        "RPG", "Simulation", "Sports", "Strategy", "Free To Play",
    }
    df["main_genre"] = df["main_genre"].where(df["main_genre"].isin(known_main), "其他")
    df["genres"] = df["genres"].map(clean_genres)
    df = df.drop_duplicates("appid").sort_values(["year", "appid"]).reset_index(drop=True)

    counts = df["year"].value_counts().sort_index()
    raw = counts / counts.sum() * N
    alloc = raw.round().astype(int)
    diff = N - int(alloc.sum())
    if diff:
        order = raw.sub(alloc).sort_values(ascending=False).index[: abs(diff)]
        alloc.loc[order] += 1 if diff > 0 else -1

    parts = []
    for year, n in alloc.items():
        pool = df[df["year"] == year]
        n = min(int(n), len(pool))
        parts.append(pool.sample(n=n, random_state=SEED + int(year)))
    sample = pd.concat(parts).sort_values(["year", "appid"]).reset_index(drop=True)

    cols = ["appid", "name", "year", "release_date", "main_genre", "genres", "is_free", "price", "total_reviews", "recommendations"]
    sample = sample[cols].copy()
    sample["release_date"] = sample["release_date"].dt.strftime("%Y-%m-%d")
    sample["is_free"] = sample["is_free"].astype(int)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    sample.to_csv(OUT, index=False, encoding="utf-8-sig")

    meta = {
        "population": int(len(df)),
        "sample": int(len(sample)),
        "seed": SEED,
        "window": f"{LO.date()}..{HI.date()}",
        "strata": "release year",
        "years": {int(k): int(v) for k, v in sample["year"].value_counts().sort_index().items()},
        "note": "A1 sample; features exclude outcomes, price kept only for diagnostics, not for the model.",
    }
    META.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(meta, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
