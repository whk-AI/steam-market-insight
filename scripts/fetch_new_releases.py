# -*- coding: utf-8 -*-
"""
抓取 Steam 新品窗口快照，写入 data/new_releases.json。

窗口口径（与页面 05B 一致）：以北京时间当天为抓取日，取前 7 个自然日（含昨日）内
上架的游戏，按 Released_DESC 顺序取前 10 款。Steam 不公开下载量，本快照只记录上线
时点、名称、价格和商店入口。

网络：优先走本机 Clash/mihomo 代理 127.0.0.1:7897；代理不通时回退直连。
价格 / 名称 / 日期均按 cc=us、l=english 返回，价格保留 Steam 原样（$x.xx）；
免费标“免费”，页面未显示价格记 null。

用法：
    python scripts/fetch_new_releases.py
"""
from __future__ import annotations

import html
import json
import re
import ssl
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "new_releases.json"

PROXY = "http://127.0.0.1:7897"
BASE = ("https://store.steampowered.com/search/results/?query&start={start}&count=100"
        "&dynamic_data=&sort_by=Released_DESC&category1=998&infinite=1&cc=us&l=english")
HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"),
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "Referer": "https://store.steampowered.com/search/?category1=998&sort_by=Released_DESC",
}
MONTH = {m: i for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], 1)}
TZ = timezone(timedelta(hours=8))


def build_opener(use_proxy: bool) -> urllib.request.OpenerDirector:
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    handlers = [urllib.request.HTTPSHandler(context=ctx)]
    if use_proxy:
        handlers.insert(0, urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}))
    return urllib.request.build_opener(*handlers)


def fetch_rows(opener: urllib.request.OpenerDirector, start: int) -> list[str]:
    req = urllib.request.Request(BASE.format(start=start), headers=HEADERS)
    body = opener.open(req, timeout=15).read()
    data = json.loads(body.decode("utf-8"))
    html_frag = data.get("results_html", "")
    return [r for r in re.split(r'(?=<a href="https://store\.steampowered\.com/app/)', html_frag)
            if "data-ds-appid" in r]


def parse_date(row: str) -> str | None:
    m = re.search(r"search_released[^>]*>\s*([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})", row)
    if m:
        mon, day, year = MONTH[m.group(1)[:3]], int(m.group(2)), int(m.group(3))
        return f"{year:04d}-{mon:02d}-{day:02d}"
    m = re.search(r"search_released[^>]*>\s*(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,\s*(\d{4})", row)
    if m:
        day, mon, year = int(m.group(1)), MONTH[m.group(2)[:3]], int(m.group(3))
        return f"{year:04d}-{mon:02d}-{day:02d}"
    return None


def parse_price(row: str) -> str | None:
    if "discount_final_price free" in row or ">Free<" in row:
        return "免费"
    m = re.search(r"discount_final_price[^>]*>\s*([^\s<]+)", row)
    if m:
        return html.unescape(m.group(1)).strip()
    m = re.search(r"search_price[^>]*>\s*([^\s<]+)", row)
    if m:
        return html.unescape(m.group(1)).strip()
    return None


def parse_row(row: str) -> dict | None:
    appid_m = re.search(r'data-ds-appid="(\d+)"', row)
    name_m = re.search(r'<span class="title">(.*?)</span>', row, re.S)
    if not appid_m or not name_m:
        return None
    date = parse_date(row)
    if not date:
        return None
    appid = int(appid_m.group(1))
    name = html.unescape(re.sub(r"\s+", " ", name_m.group(1)).strip())
    return {
        "appid": appid,
        "name": name,
        "date": date,
        "price": parse_price(row),
        "cover": f"https://cdn.akamai.steamstatic.com/steam/apps/{appid}/header.jpg",
        "store": f"https://store.steampowered.com/app/{appid}/",
        "downloads": None,
    }


def main() -> int:
    now = datetime.now(TZ)
    today = now.date()
    window_from = today - timedelta(days=6)  # 含首尾共 7 天
    window_to = today - timedelta(days=1)

    opener = build_opener(use_proxy=True)
    rows: list[dict] = []
    seen: set[int] = set()
    used_proxy = True
    for page in range(3):
        start = page * 100
        try:
            raw_rows = fetch_rows(opener, start)
        except Exception as exc:  # 代理不通则回退直连一次
            if used_proxy:
                print(f"代理抓取失败（{type(exc).__name__}: {exc}），回退直连", file=sys.stderr)
                opener = build_opener(use_proxy=False)
                used_proxy = False
                raw_rows = fetch_rows(opener, start)
            else:
                raise
        for raw in raw_rows:
            item = parse_row(raw)
            if not item or item["appid"] in seen:
                continue
            if not (window_from.isoformat() <= item["date"] <= window_to.isoformat()):
                continue
            seen.add(item["appid"])
            rows.append(item)
            if len(rows) >= 10:
                break
        if len(rows) >= 10:
            break
        time.sleep(1)

    if not rows:
        print("窗口内未抓到任何条目，未覆盖原文件。", file=sys.stderr)
        return 1

    items = []
    for rank, item in enumerate(rows[:10], start=1):
        item["rank"] = rank
        items.append(item)

    payload = {
        "fetchedAt": now.replace(microsecond=0).isoformat(),
        "window": {"from": window_from.isoformat(), "to": window_to.isoformat()},
        "ordering": "Steam Store Released_DESC，取窗口内最新上线的 10 款；不是下载量榜。",
        "downloadsAvailable": False,
        "downloadsNote": "Steam 不公开下载量；本页只提供 Steam 商店下载入口，不用评分数/在线数伪造下载量。",
        "source": "Steam Store Search（Released_DESC，category1=998，cc=us / l=english）",
        "items": items,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"已写入 {OUT.relative_to(ROOT)}：窗口 {window_from}—{window_to}，{len(items)} 款；代理={used_proxy}")
    for it in items:
        print(f"  {it['rank']:02d} {it['date']} {it['appid']} {it['name']} ({it['price']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
