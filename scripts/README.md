# scripts 索引

按作用分组，不是执行顺序。跑数前的环境：`python` = `F:\编程\python.exe`，Windows / pwsh 7，无 GPU 依赖。

## 抓取

| 脚本 | 作用 |
|---|---|
| `crawler.js` | 实时榜（正在玩人数）抓取，`npm run crawl` 入口 |
| `crawl_steam_year.py` | 按年份批量抓商店页/评论基数，产出 `data/` 原始快照 |
| `fetch_online.py` / `fetch_online.js` | 在线人数快照（TOP10），写入 `data/online.json` |
| `fetch_new_releases.py` | 新品窗口快照：前 7 个自然日上架的前 10 款，写入 `data/new_releases.json`（走本机代理，不通回退直连） |
| `fetch_covers.py` | 补齐封面到 `assets/covers/` |
| `fetch_reviews.py` | 评论样本抓取（Steam appreviews 接口，带 UA 伪装） |
| `fetch_hf_reviews.py` | 从 HuggingFace 数据集取评论，按 total_reviews 排序取前 2000（旧口径） |
| `rebuild_reviews_top2000.py` | 按「推荐数前 2000」口径用 duckdb 直读远程 parquet 重建口碑样本（现行口径） |
| `fetch_missing_reviews.py` | 补「前 2000」里 HF 查不到的那批游戏 |
| `fetch_ml_labels.py` | A0 标签：`appreviewhistogram?days=365`，抓「最近 12 个月」评论量 |
| `fetch_ml_curves.py` | A1 逐月曲线（断点续抓、按年轮转、连续失败暂停），当前被 Steam 限流 |

## 清洗 / 合并

| 脚本 | 作用 |
|---|---|
| `clean_data.py` | 原始表去重、字段规整（早期清洗） |
| `clean_archive.py` | archive 快照清洗（data-clean 需求，2026-10-04） |
| `join_enrich.py` | 与 Fronk parquet 做 join，产出 `data/joined/enrich_full.csv` |
| `merge_fronk_late.py` | 晚期条目（2025 之后）补进全量口径 |
| `merge_steamspy_missing.py` | SteamSpy 补齐缺失字段 |
| `verify_cleaned.py` | 清洗后口径核对（行数、去重、分母） |
| `profile_archive.py` | archive 数据集只读画像：命中率、空值、分布 |

## 构建数据 / 页面包

| 脚本 | 作用 |
|---|---|
| `build_market.py` | 汇总 `data/market/*.json`（06/07 节用） |
| `build_full_reputation.py` | 全量口碑口径：155,372 分母、五档分层、热力图矩阵 |
| `build_page_extras.py` | 新增图表派生 JSON（价格带、类型×价格×口碑、平台占比等） |
| `build_lobby_bundle.py` | 把 `data/**` 打进 `js/lobby-data.js`，保证 `file://` 能直接打开 |
| `build_ml_sample.py` / `build_ml_sample_a1.py` | ML 抽样：A0 5,000 款分层 / A1 10,000 款（含年份配额、seed 42） |
| `gen_week9_data.py` | 第 9 周课程作业首页数据 |
| `verify_week9_data.js` | 第 9 周数据校验 |
| `check_tutorial_example.py` | 校验教程里的迷你示例 |

## 训练（09 节模型）

| 脚本 | 作用 | 产物 |
|---|---|---|
| `train_hot12.py` | A0：绝对阈值 1,000 条，未过门槛，仅存档 | `data/ml/model.json` |
| `train_a1.py` | A1：同为发布年 P90 + 开发商先验，Platt 校准 + 量级分箱 + 逐年稳定性 | `data/ml/a1_model.json`、`a1_report.txt` |
| `build_model_bundle.py` | `a1_model.json` → `js/model-data.js`（slim，页面只读点积） | `js/model-data.js` |

复现：`python scripts/train_a1.py` → `python scripts/build_model_bundle.py` →（改了 `data/` 再）`python scripts/build_lobby_bundle.py`。

## 文档生成

| 脚本 | 作用 |
|---|---|
| `build_defense_docx.py` | 答辩提纲 v2（Word） |
| `build_tech_docx.py` | 《技术说明：这个项目是怎么做出来的》代码导读 |
| `generate_ml_plan_docx.py` | ML 预测模块方案书 |

## 辅助工具

| 脚本 | 作用 |
|---|---|
| `_cdp_boot.py` | 用 Edge CDP 截首屏遮罩层（不点「进入」） |
| `_cdp_section.py` | 进入大厅后按选择器截指定区块（09 模型实验室 3D 面板用） |
| `cdp_shot.py` | CDP 截图通用小工具 |
| `start-proxy.ps1` / `stop-proxy.ps1` / `start_mihomo.ps1` | 本地代理（抓取 Steam 用）启停 |
| `run-daily.bat` / `run-daily-hidden.vbs` | 每日抓取任务的计划任务入口 |

## 归档

一次性探针、补丁脚本、旧备份都在 `../_archive/`（`backups/` + `scratch/`），不进 git，不影响运行。
