# Fronk 补充字段 join 覆盖率

- 源：`data/raw/fronk_steam.parquet`（124,146 款，快照 2026-09-08）
- 全量主表：`market_full.csv` 155,372 款（join 命中 123,795 款）
- 口碑样本：`reviews_enriched.json` 1,964 款（命中 1,952 款）

## 逐字段有值率

| 字段 | 全量有值 | 全量占比 | 样本有值 | 样本占比 |
|---|---|---|---|---|
| developers | 115,381 | 74.3% | 1,952 | 99.4% |
| publishers | 114,947 | 74.0% | 1,945 | 99.0% |
| windows 支持 | 123,753 | 79.6% | 1,952 | 99.4% |
| mac 支持 | 21,410 | 13.8% | 629 | 32.0% |
| linux 支持 | 15,831 | 10.2% | 436 | 22.2% |
| estimated_owners | 123,795 | 79.7% | 1,952 | 99.4% |
| supported_languages_count | 123,795 | 79.7% | 1,952 | 99.4% |
| dlc_count | 123,795 | 79.7% | 1,952 | 99.4% |
| achievements | 123,795 | 79.7% | 1,952 | 99.4% |
| categories | 114,880 | 73.9% | 1,948 | 99.2% |
| tags | 0 | 0.0% | 0 | 0.0% |
| median_playtime | 123,795 | 79.7% | 1,952 | 99.4% |
| avg_playtime | 123,795 | 79.7% | 1,952 | 99.4% |

## 口碑样本里开发商为空的 10 条样例

- appid 242050
- appid 2338770
- appid 236870
- appid 226700
- appid 223850
- appid 102500
- appid 214560
- appid 202170
- appid 44350
- appid 56400

## 口径

- 只做左连接：join 不到的字段留空，不填 0、不填默认值。
- `achievements` / `dlc_count` 的 0 是真实值，不是缺失。
- `windows/mac/linux` 转成 0/1；join 不到的行保持 NaN 写盘为空，不当作“不支持”。
- `tags` 在 Fronk 快照里为空数组，跟随源数据保持空，不回填。
- 主表 `market_full.csv` 的 21 列结构与取值未改动。
