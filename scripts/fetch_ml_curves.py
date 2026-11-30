"""Fetch monthly review histograms for the A1 sample, keeping the full curve.

For each appid we store the monthly up/down counts around the release month
(-2 .. +40 months) so that both the first-12-month label and the later
long-tail ratio can be computed without re-fetching.

Resumable: data/ml/a1_curves.jsonl is appended and skipped on restart.
"""
from __future__ import annotations

import argparse
import json
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "data" / "ml" / "a1_sample.csv"
OUT = ROOT / "data" / "ml" / "a1_curves.jsonl"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"

_lock = threading.Lock()
_last = 0.0
MIN_GAP = 0.5
_fail_streak = 0
_pause_until = 0.0


def month_index(epoch: int) -> tuple[int, int]:
    d = date.fromtimestamp(epoch)
    return d.year, d.month


def offset(a: tuple[int, int], b: tuple[int, int]) -> int:
    return (a[0] - b[0]) * 12 + (a[1] - b[1])


def fetch_one(appid: int, release: str) -> dict:
    global _last, _fail_streak, _pause_until
    url = f"https://store.steampowered.com/appreviewhistogram/{appid}?l=english"
    rel = date.fromisoformat(release[:10])
    rkey = (rel.year, rel.month)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    last_err = ""
    for attempt in range(3):
        with _lock:
            wait = MIN_GAP - (time.time() - _last)
            if wait > 0:
                time.sleep(wait)
            now = time.time()
            if now < _pause_until:
                time.sleep(_pause_until - now)
            _last = time.time()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with opener.open(req, timeout=15) as r:
                data = json.loads(r.read().decode("utf-8", "replace"))
            if not data.get("success"):
                raise ValueError("success=0")
            rollups = data.get("results", {}).get("rollups") or []
            months = []
            for row in rollups:
                epoch = int(row.get("date") or 0)
                if not epoch:
                    continue
                idx = month_index(epoch)
                off = offset(idx, rkey)
                if -2 <= off <= 40:
                    months.append([off, int(row.get("recommendations_up") or 0), int(row.get("recommendations_down") or 0)])
            if not months:
                raise ValueError("no rollups in window")
            with _lock:
                _fail_streak = 0
            return {"appid": appid, "release": release[:10], "months": months, "status": "ok"}
        except Exception as e:  # noqa: BLE001
            last_err = repr(e)[:120]
            with _lock:
                _fail_streak += 1
                streak = _fail_streak
                # 连续失败说明被限流了：全局暂停 90 秒，别继续把 IP 打死
                if streak >= 5:
                    _pause_until = time.time() + 90
                    _fail_streak = 0
            time.sleep(1.0 + attempt * 1.5)
    return {"appid": appid, "release": release[:10], "months": [], "status": "error", "error": last_err}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=16)
    ap.add_argument("--min-gap", type=float, default=None)
    args = ap.parse_args()
    global MIN_GAP
    if args.min_gap is not None:
        MIN_GAP = args.min_gap

    sample = pd.read_csv(SAMPLE)
    done = set()
    failed = []
    if OUT.exists():
        for line in OUT.read_text(encoding="utf-8").splitlines():
            try:
                row = json.loads(line)
                if row.get("status") == "ok":
                    done.add(int(row["appid"]))
                elif row.get("status") == "error":
                    failed.append(int(row["appid"]))
            except Exception:
                continue
    # 上一轮抓失败的 appid 重新排队（成功行不会被重抓）
    rows = [(int(r.appid), str(r.release_date), int(r.year)) for r in sample.itertuples()]
    todo_rows = [row for row in rows if row[0] not in done]
    # 按年份轮转排队：中途停下也能拿到各年都有代表的样本，而不是只抓完 2015 年
    by_year = {}
    for appid, release, year in todo_rows:
        by_year.setdefault(year, []).append((appid, release))
    todo = []
    idx = {year: 0 for year in by_year}
    order = sorted(by_year)
    remaining = sum(len(v) for v in by_year.values())
    while remaining:
        for year in order:
            i = idx[year]
            if i < len(by_year[year]):
                todo.append(by_year[year][i])
                idx[year] = i + 1
                remaining -= 1
    print(f"sample={len(sample)} ok={len(done)} retry_errors={len(failed)} todo={len(todo)}", flush=True)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    errs = 0
    with OUT.open("a", encoding="utf-8") as fh, ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = {ex.submit(fetch_one, a, d): a for a, d in todo}
        for i, fut in enumerate(as_completed(futs), 1):
            row = fut.result()
            if row.get("status") != "ok":
                errs += 1
            with _lock:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")
                if i % 20 == 0:
                    fh.flush()
            if i % 500 == 0:
                rate = i / max(1e-9, time.time() - t0)
                eta = (len(todo) - i) / rate if rate else 0
                print(f"{i}/{len(todo)} elapsed={int(time.time()-t0)}s errors={errs} rate={rate:.2f}/s eta={int(eta)}s", flush=True)
    print("finished", flush=True)


if __name__ == "__main__":
    main()
