# Steam 游戏市场洞察（Steam Market Insight）

> 一份关于 Steam 市场结构的数据报告：155,372 款游戏、2010—2024 供给曲线、其中 56,484 款能算出真实口碑（其余 98,888 款评论不足 10 条，单列无评级）。先给结论，再给证据、口径和限制。

## 这个项目是做什么的

**一句话定位**：用全量 Steam archive 数据与真实评价样本，回答“Steam 市场怎么长、怎么分层”的数据分析项目。

**它解决什么问题**：Steam 游戏数量大、类型重叠、价格与口碑差异大，单看榜单很难理解结构。本项目用可复核的数据回答：

- 供给真的在无限增长吗？2010—2024 的曲线是什么形状，2024 的峰值有多高？
- 十大类型是互相独立，还是共享同一批游戏？
- 免费与付费的价格、口碑差在哪里？
- 56,484 份真实评价样本里，S/A/B/C 如何分层？
- 玩家注意力集中在头部，还是分散在长尾？

**给谁用**：
- **玩家**——理解类型、价格与口碑的结构，而不是只看单个榜单
- **开发者 / 市场观察者**——看供给、价格带与注意力集中度
- **数据分析学习者**——一个“采集 → 清洗 → 统计 → 可视化 → 口径说明”的完整案例

**项目亮点**：
- 全量 archive：155,372 款 type=game；多主类型统计，不把重叠强行抹平
- 56,484 款真实评价样本：全量 155,372 为分母的 S/A/B/C 分档（评论 ≥10 条），评论不足的 98,888 款单列“无评级”，不伪造 Steam 实时评价
- 结论先行：首页先给 5 个发现，再展开证据与限制
- 断网可运行：ECharts 等第三方库已本地化，不依赖 CDN；页面数据已打包进 `js/lobby-data.js`，**双击 `index.html` 也能完整显示**（file:// 下不再被 fetch 拦截）
- 可复核：`scripts/build_market.py`、`scripts/fetch_hf_reviews.py` 与 `data/market/` 全链路保留
- 答辩材料：`doc/steam-crawler/` 与 `doc/data-clean/` 的需求 roadmap + task-list；答辩提纲 v2、技术说明导读由 `scripts/build_defense_docx.py`、`scripts/build_tech_docx.py` 生成，ML 方案书在 `doc/Steam_ML_Plan_2026-11-19.docx`。

---

## 项目进度（截至 2026年12月 · 数据故事版）

> 项目按 2026-2027 第一学期导师制 16 周规划推进，当前为**数据故事版**：全量 155,372 款，其中 56,484 款可评级。

### 里程碑总览

| 阶段 | 内容 | 状态 |
|---|---|---|
| 第1-2周 | 基础准备：JS 基础、Kaggle 数据集、Git | ✅ 已完成 |
| 第3-4周 | 数据处理 + 爬虫 + 本地服务器 | ✅ 已完成 |
| 第5-6周 | 可视化进阶 + **数据大屏制作** | ✅ 已完成 |
| 第7-8周 | 交互完善（多图联动、筛选、指标卡） | ✅ 已完成 |
| 第9-12周 | 分析深化 + 平台整合 | ✅ 已完成 |
| 第13-16周 | 文档整理、演示视频、期末验收 | 🔄 进行中 |

### 已完成 ✅

- **数据获取**：Kaggle《Steam Games Dataset 2025》全量数据集 + FronkonGames 2026-09-08 快照补晚期条目，清洗出 **155,372 款 type=game** 的全量市场表（`data/market/market_full.csv`，21 列），并从同一快照的 positive / negative 计数算出 **56,484 款**（评论 ≥10 条）的全量真实好评率
- **晚期补量（2026-11-25）**：`scripts/merge_fronk_late.py` 把 archive 截止之后的新条目 5,093 款并入主表，总量 150,279 → 155,372；新条目好评率/评论/推荐留 0，不编造。`scripts/join_enrich.py` 再用 Fronk 快照按 appid 左连接补充开发商/平台/时长等字段：全量命中 **123,795 款（79.7%）**，未命中一律留空，报告在 `data/joined/join_report.md`。口碑样本因为走的同一张 Fronk 表，开发商字段 **100% 命中**
- **年份口径**：2010—2024 为完整年；2025 年 10 月起源数据只剩已公布日期的新作，属部分快照；2026 同理。趋势图/类型堆叠/年度好评率一律只画到 2024，实时榜单不受影响
- **每日自动更新**：Windows 计划任务 `SteamMarketCrawlerDaily` 每天 22:00 抓取实时 TOP10 与增量评价，失败自动重试、不覆盖旧数据
- **本地数据服务**：Node 迷你服务器（8081，静态页面托管 + `/api/market/{agg,reviews,top500,type-stack,year-rating,platform-share,rep-matrix,dev-top,rep-points,rep-top,tag-cloud,reviews-detail,archive-enrich}` 与 `/api/online`、`/api/games`、`/api/meta`）；新游快照与 A1 模型参数不走接口，直接读离线 bundle（`lobby-data.js` / `model-data.js`）。
- **可视化技术**：ECharts 全部基础图表 + 进阶图表（词云、热力图、时间线、类型分布），库已本地化到 `js/`，断网可运行
- **真实数据接入**：10 个 Steam 大类的全量档案、供给时间线、实时 TOP10、S/A/B/C 口碑分层与 TOP500 档案库
- **工程基础**：Git 版本管理、需求文档（`doc/steam-crawler/`：roadmap + task-list）

### 进行中 🔄

- **数据故事页**：`index.html` 为「Steam 市场观察」单页——开放世界背景 + 10 个奶蛙类型角色、2010—2024 供给时间线、类型生命周期矩阵、实时 TOP10、56,484 款全量口碑样本的 S/A/B/C 分层 + 词云、TOP500 档案库；全量数据只加载聚合 JSON 与 TOP500，不把 15 万行塞进浏览器。
- **本轮补齐的图表与交互（2026-11-25）**：02 节新增「类型演变堆叠面积 / 年度平均好评率折线 / 平台支持占比」三张图；06 节新增「类型 × 好评率热力图 / 口碑最佳开发商 TOP10」；07 节查询页新增 类型 / 平台 / 价格区间 / 好评率区间 四类筛选（与搜索框取交集，命中数显示 N / 500）与点击行展开的详情卡（价格、好评率、中位时长、开发商、平台、推荐数 + 同类型均值对比）；05 节实时榜改为每 60 秒重新拉取、变化项高亮，抓取失败保留旧快照并标注“未更新”。
- **2026-12-03 一轮**：05B 新游窗口文案改为 `new_releases.json` 数据驱动；开发商榜加首字母头像与好评率横条；08 方法页精简数字堆砌；36 款无好评率名单整块删除；09 模型实验室重排为上排表单/结果 + 下排三栏（晶体、驱动项、指标），并接联动 3D 概率晶体。

### 下一步 ☐

- 补充更多年份/类型的交叉分析，完善移动端阅读
- 项目文档完善、演示视频录制、期末现场展示验收

---

## 目录说明（先看这一段）

- `practice/`：每周练习作业，不是主站代码；`practice/week03/第三周小页面.html` 是独立练习页，随时可以单独打开。
- `data/cleaned/`：另一套来自 `archive` 的 **107 款**清洗产物，只用于历史对照；主站使用 `data/market/` 的 **155,372 款全量聚合** + `rep_matrix.json` / `rep_points.json` 的 **56,484 款全量口碑**，两者不要混用。
- `js/papaparse.min.js`：练习页与 `scripts/verify_week9_data.js` 仍在使用，保留。
- `data/market/`：全量市场数据（`market_full.csv` 30.4MB，仅用于离线核对，不进入前端；页面只读 `market_agg.json`、`top500.json`，以及派生出的 `type_stack.json`、`year_rating.json`、`platform_share.json`、`rep_matrix.json`、`dev_top.json`、`rep_points.json`、`rep_top.json`、`tag_cloud.json`、`archive_enrich.json`）。`reviews_detail.json`（旧 1,964 款明细）已不再被页面引用，只作历史留档。
- `data/joined/`：`join_enrich.py` 的产物（`enrich_full.csv`、`enrich_reviews.csv`、`join_report.md`），记录 join 命中率，不进前端。
- `js/data.js`：**保留但已不被页面引用**。`scripts/verify_week9_data.js`（第七周作业脚本）仍在读它，删掉会破坏作业脚本；页面早已走 `lobby-data.js` 打包数据。
- 角色素材：`assets/characters/naiwa/` 的 10 个 APNG 来自 [timerring/codex-pet-naiwa](https://github.com/timerring/codex-pet-naiwa)（MIT），按 Steam 大类语义匹配。
- 进入页 3D：默认加载 **实时 WebGL 场景** `js/intro3d.js`（本地 `js/three.min.js` r128）；鼠标拖动旋转、移动视差，滚轮向下推进镜头穿过四道门，滑到底才抵达 STEAM 纪念碑。**进入按钮初始隐藏**，滑到底后才在左下卡片出现（`is-arrived`），避免一打开就跳过动画。WebGL 不可用时回退到 Blender 4.5.9 LTS 预渲染的 `assets/intro/steam-archive-intro.mp4`（8 秒、1280×720、H.264、无音轨）与 `poster.jpg`。重新渲染视频：`tools/blender-4.5.9-windows-x64/blender.exe -b --factory-startup --python scripts/build_intro_scene.py`，输出在 `renders/intro/`，再复制到 `assets/intro/`。
- 评价样本：**56,484 款全量真实好评/差评计数**来自 FronkonGames 2026-09-08 快照（CC-BY-4.0，与早期 [Z02Z/steam-games-dataset](https://huggingface.co/datasets/Z02Z/steam-games-dataset) 同源，交集 1,952 款逐款误差 0 分）。门槛是评论 ≥10 条，占全量 36.4%，覆盖全站推荐量的 98.3%（分母 103,364,169，按 `rep_matrix.json` 现算）。少于 10 条的条目好评率噪声太大，一律不参与分层。

## 快速开始

本机已装 Node.js（v22），**不需要安装任何依赖**。打开命令行（PowerShell），进入项目根目录 `F:\steam-market-insight`：

```bash
# 1. 生成全量市场快照（需要 Python + pandas，已生成可跳过）
python scripts/build_market.py

# 2. 可选：补真实好评/差评样本（公开数据集，失败可跳过）
python scripts/fetch_hf_reviews.py

# 2. 可选：Fronk 快照 join 补充字段 + 派生图表数据
python scripts/join_enrich.py
python scripts/build_page_extras.py

# 3. 全量口碑派生（155,372 为分母、56,484 款可评级，含热力图/开发商榜/散点/词云/年度好评率）
python scripts/build_full_reputation.py

# 4. 可选：只刷新实时 TOP10
node scripts/fetch_online.js

# 5. 重新打包离线数据（改过 data/ 后必须跑，否则双击 index.html 读到旧数据）
python scripts/build_lobby_bundle.py

# 6. 启动本地服务器（保持这个窗口开着）
npm start

# 7. 浏览器打开 http://localhost:8081/
#    市场大厅：      http://localhost:8081/index.html
#    数据接口：      http://localhost:8081/api/market/agg
#    实时 TOP10：    http://localhost:8081/api/online
#    档案 TOP500：   http://localhost:8081/api/market/top500
#    练习索引：      http://localhost:8081/practice/
```

> 8080 可能被其他程序占用；本项目默认使用 **8081**。若端口仍冲突，用 `$env:PORT=8090; npm start`。

## 常用命令

| 命令 | 作用 |
|---|---|
| `python scripts/build_market.py` | 从 archive 生成全量 CSV / 聚合 JSON / TOP500 |
| `python scripts/join_enrich.py` | 用 Fronk 快照 join 补充开发商/平台/时长（输出 `data/joined/`） |
| `python scripts/build_page_extras.py` | 生成热力图/开发商榜/平台占比/堆叠图等派生 JSON（年度好评率已改由下一个脚本产出） |
| `python scripts/build_full_reputation.py` | 全量口碑口径：56,484 款的类型×档位、开发商榜、价格×好评率散点、标签词云、年度好评率 + 门槛敏感性 |
| `python scripts/build_lobby_bundle.py` | 把 `data/` 打包进 `js/lobby-data.js`（离线可用） |
| `python scripts/build_model_bundle.py` | 把 `data/ml/a1_model.json` 打包进 `js/model-data.js` |
| `python scripts/train_a1.py` | 重训 A1 热度模型，输出 `a1_model.json` + `a1_report.txt` |
| `python scripts/fetch_new_releases.py` | 刷新 05B 新游窗口快照（走本机代理，不通回退直连） |
| `python scripts/fetch_reviews.py` | 增量补真实好评率（4 并发、600ms） |
| `npm start` | 启动迷你服务器（静态文件 + `/api/market/*` + `/api/online`） |
| 关服务器 | 在运行 `npm start` 的窗口按 `Ctrl + C` |

## 数据说明

- **全量主表**：archive `applications.csv` + `application_genres.csv`，筛 `type=game` 共 **155,372 款**（含 Fronk 快照补的 5,093 款晚期新条目）；21 列；价格按快照期汇率折算 USD。全样本均价 $5.22、中位 $1.99；付费均价 $8.64、中位 $4.99。
- **口碑样本**：FronkonGames 2026-09-08 快照（CC-BY-4.0）的 positive / negative 计数，`好评率 = 好评/(好评+差评)`，只留 **评论 ≥10 条**的 **56,484 款**。**页面口径是 155,372 款为分母**：可评级占 **36.4%**，其余 **98,888 款（63.6%）评论不足 10 条，单列“无评级”**（不估分、不硬分档）。可评级部分均分 **77.23**、中位 **81.25**；免费 6,623 款 76.12、付费 49,861 款 77.38，只差 **1.3 分**（旧 1,964 头部样本“免费 76.3 vs 付费 87.0、差 10.6”的结论作废）。档位按 155,372 算：≥95 **7,665（4.9%）**、85–95 **15,607（10.0%）**、70–85 **17,040（11.0%）**、<70 **16,172（10.4%）**、无评级 **98,888（63.6%）**；跨过 85 分的合计 **14.9%**。推荐量覆盖 **98.3%**。
- **门槛敏感性**：评论门槛从 1 提到 50 条，可评级款数 82,757 → 30,483，S/A/B/C 的相对形状基本不变（见 08 节自动生成的那段）。
- **补充字段（join）**：开发商/发行商/平台/owners/语言数/DLC/成就/时长来自 Fronk 2026-09-08 快照，按 appid 左连接；全量命中 123,795（79.7%），口碑样本 100%（同一张表直接带出）。平台分布 Windows 123,753 / Mac 21,410 / Linux 15,831（可重叠，31,577 款未覆盖单列“未知平台”）。
- **实时 TOP10**：`data/online.json`，由 Steam 官方 `GetMostPlayedGames` 榜单取前 30 名，再用 `GetNumberOfCurrentPlayers` 逐款取“当前在线”，页面展示 TOP10；当前为 2026-12-03 22:04（北京时间）的快照，27 款有当前在线、合计约 325 万；个别款在线接口返回 null，页面留「—」不补估，按当前在线降序并标注源榜名次。
- **字段**：`data/market/market_full.csv` 21 列，核心字段：`appid / name / type / all_genres / price / price_unknown / rating / total_reviews / year / recommendations / sub_tags`。
- **口径**：多主类型可重叠，十类数量相加会大于 155,372；8,874 款没有命中任何大类；小标签由名称/简介关键词推断，不是 Steam 用户标签。推荐数为 0 的 135,521 款（87.2%）保留 0、不置空。
- **更新频率**：全量快照随 archive 重新生成；实时 TOP10 可手动 `node scripts/fetch_online.js`，失败时保留旧快照并标注时间。

## 每日自动更新（Windows 任务计划）

项目已配置一个 Windows 计划任务，**每天 22:00** 自动运行 `scripts/run-daily.bat` 抓取数据（当前触发时间：22:00，日期 2026-10-26 起生效）。
- 任务名 `SteamMarketCrawlerDaily`，触发方式：每日 22:00
- 执行内容：`wscript.exe "scripts\run-daily-hidden.vbs"` → `scripts\run-daily.bat` → 先 `node scripts\fetch_online.js` 快速刷新在线榜，再 `node scripts\crawler.js` 抓全量，日志追加到 `data\crawler.log`
  - 用 `wscript` 隐藏启动，**22:00 不会再弹出黑色 cmd 窗口**（以前窗口会亮 25 分钟，一旦被关掉更新就中断，10-30 至 11-04 有 5 次就是这么没写进数据的）；
  - `run-daily-hidden.vbs` 会等批处理结束再退出，任务状态因此能反映真实结果（`0x0` = 已写入，非 0 = 保留旧数据）。
- 查看/修改：`Win + R` 输入 `taskschd.msc`，任务名 `SteamMarketCrawlerDaily`
- 改时间（命令行，不必开图形界面）：`schtasks /change /TN "SteamMarketCrawlerDaily" /ST 22:00`
- 立即手动触发：任务计划程序里右键该任务 → 运行；或直接 `npm run crawl`
- 注意：该任务为「仅在用户登录时运行」（交互式），保持当前 Windows 用户登录（不必开窗口）到 22:00 即可自动执行；抓取失败会保留上一次数据并返回非 0 退出码
- 已开启容错：错过 22:00（关机/休眠）后开机会尽快补跑一次；笔记本电池供电时也允许运行
- 网络依赖：这台机器直连 `store.steampowered.com` 会 TCP 超时（`api.steampowered.com` 正常），所以 `run-daily.bat` 会先调用 `scripts/start-proxy.ps1`：
  - 若 `127.0.0.1:7897` 已在监听（Clash Verge 开着），直接复用；
  - 否则用 `clash_verge_service` 的安装路径找到 `verge-mihomo.exe`，以 `-d <配置目录> -f clash-verge.yaml` 无界面启动，等端口就绪后再让 Node 走 `NODE_USE_ENV_PROXY=1 + HTTPS_PROXY=http://127.0.0.1:7897`；
  - 抓取结束由 `scripts/stop-proxy.ps1` **只关闭本次自己启动的** mihomo（有 `data/.proxy.pid` 才动手），不会误杀你手动开着的 Clash；
  - 找不到代理时自动退回直连，任务不会因此中断。
- 生成产物：`data/market/market_full.csv`、`market_agg.json`、`top500.json`，以及 `data/online.json`；页面只请求聚合接口，15 万行明细不进入浏览器。
- 全量快照没有评论字段；口碑只对能从 Fronk 快照拿到真实 positive/negative、且评论 ≥10 条的 56,484 款游戏展示，其余不伪造、不分层；详情见 `data/market/`。

### 「数据更新时间」没变时怎么查

1. 看 `data/crawler.log` 末尾有没有 `update OK`；出现 `update FAILED` 说明当晚抓取失败（文件保留旧数据）。
2. 任务计划程序 → `SteamMarketCrawlerDaily` → 「上次运行结果」：`0x0` 成功，`0x1` 表示爬虫返回非 0。
3. 看 `data/meta.json` 的 `fetchedAt` 与 `data/online.json` 的 `fetchedAt`；两者都新 = 写作成功。
4. 页面顶栏有两个时间：`全量快照 2026-11-25` 是 15 万款 archive 数据集的构建日期（`scripts/build_market.py` 生成，不随每日任务变化）；`· 在线数据 12-03 22:04` 才是每晚 22:00 抓取的实时榜单时间，它变了就说明当晚跑通了。
5. 页面打不开/读取错误，说明 `/api/market/*` 没连上，用 `npm start` 后访问 `http://localhost:8081/`。

## 第九周学习指引（爬虫代码怎么读）

爬虫主脚本在 `scripts/crawler.js`，按这个顺序读：

1. **配置区**：所有可调参数（并发数、重试、榜单来源）都在文件顶部
2. **工具函数**：`sleep`（限速）、`fetchJson`（超时+重试）、`writeJsonAtomic`（原子写入）、`extractAppId`（从 URL 解析 appid）
3. **第 1 步 getAppIdPool**：怎么拿到"要抓哪些游戏"（游戏池）
4. **第 2+3 步 fetchOneGame**：单款游戏的详情 + 好评率抓取与字段组装
5. **第 4 步 main**：分批并发、进度统计、汇总写文件

三个爬虫铁律（代码里都有体现）：**限速**（别把服务器打爆）、**重试**（网络会抖）、**原子写**（失败不能覆盖旧数据）。

## 项目文件与练习的分界

根目录下**只有这些是项目本体**：`index.html`、`js\`、`CSS\`、`data\`、`scripts\`（爬虫与清洗）、`server.js`、`package.json`、`doc\`（需求与教程）、`README.md`。

**`practice\` 是课程练习区**，和项目无关，可以整体忽略或压缩备份；打开 `practice\index.html`（或 `npm start` 后访问 `/practice/`）即可按周查看所有练习。练习页仍在项目内，所以它们照常引用上级目录的 `js\` 与 `data\`，双击/本地服务器都能打开。

**`data\cleaned\` 是什么**：它是 archive 数据集里与旧项目游戏交集样本的清洗结果和核查报告，只用于历史核对 / 附录，不是当前首页的数据源；当前首页使用 `data/market/` 的 155,372 款全量聚合与 56,484 款全量口碑样本。

## 目录结构

```
F:\steam-market-insight\
├── index.html              数据故事单页（摘要/类型/生命周期/时间线/价格/实时/口碑/档案/方法）
├── js\                     echarts.min.js / echarts-wordcloud / lobby-data.js（已本地化，断网可用）
│   ├── lobby.js            数据接入、类型关系网、生命周期、时间线、价格、实时榜、口碑、档案、模型实验室
│   ├── model-crystal3d.js  09 节联动 3D 晶体（本地 three.js r128，程序化建模）
│   ├── lobby-data.js       自动打包的离线数据（约 3.62MB，含 49,251 条散点明细；改 data/ 后重跑 build_lobby_bundle.py）
│   └── data.js             第七周作业脚本仍在用，页面已不引用（保留）
├── CSS\                    style.css + lobby.css（深色开放世界 + 纸色档案）
├── doc\                    需求与教程（steam-crawler\、data-clean\，各含 roadmap.md + task-list.md）
├── assets\characters\naiwa 10 个分类奶蛙 APNG（MIT，来源见下）
├── practice\               课程练习区（与项目正式代码分开；练习页仍引用上级的 js\ 和 data\）
│   ├── index.html          练习索引页（打开 practice/ 即可看到全部练习）
│   ├── week01\ ~ week05\   第 1~5 周 HTML / ECharts 练习
│   ├── week09\             第 9 周练习
│   └── python\             第 7~8 周 Python 练习、清洗数据与洞察报告
├── data\
│   ├── market\             全量市场：market_full.csv / market_agg.json / top500.json / reviews_enriched.json（旧样本，页面已不读）
│   │                       派生：type_stack / year_rating / platform_share / rep_matrix / dev_top / rep_points / rep_top / tag_cloud / archive_enrich.json
│   │                       留档：reviews_detail.json（旧 1,964 款明细，页面已不引用）
│   ├── joined\             join_enrich.py 产物：enrich_full.csv / enrich_reviews.csv / join_report.md
│   ├── ml\                A1 模型：a1_model.json（现行页面读）/ a1_report.txt / model_dataset.csv / labels.csv；model.json 为 A0 旧模型存档
│   ├── raw\                fronk_steam.parquet（Fronk 2026-09-08 快照，192MB，不进前端）
│   ├── games.json          旧的 123 款样本（保留作历史核对）
│   ├── online.json         Steam 实时 TOP10 快照（null 在线留「—」、按在线降序）
│   └── new_releases.json  新游窗口快照（前 7 日上架前 10 款，抓于 2026-12-03 11:43）
├── scripts\
│   ├── build_market.py     全量 archive 清洗与聚合（含类型生命周期）
│   ├── merge_fronk_late.py 把 archive 截止后的 5,093 款新条目并入主表
│   ├── join_enrich.py      Fronk 快照左连接补开发商/平台/时长，输出覆盖率报告
│   ├── build_page_extras.py 生成热力图/开发商榜/平台占比/堆叠图等派生 JSON（年度好评率改由下一支脚本产出）
│   ├── build_full_reputation.py 全量口碑 56,484 款口径：类型×档位 / 开发商榜 / 价格×好评率散点 / 标签词云 / 年度好评率 / 门槛敏感性
│   ├── build_lobby_bundle.py 打包 data/ → js/lobby-data.js
│   ├── fetch_new_releases.py 新游窗口快照抓取（走本机代理，不通回退直连）
│   ├── fetch_hf_reviews.py 1,964 款真实好评/差评样本（历史留档，页面已改用全量口径）
│   ├── fetch_reviews.py    Steam 评价接口版本（保留）
│   ├── fetch_online.js     只刷新 data/online.json
│   └── run-daily.bat       每日自动更新
├── _archive\              旧备份 + 一次性探针/补丁脚本 + 归档渲染帧（git 忽略，不进前端）
├── shots\                  本地验收截图（git 忽略）
├── renders\intro\          Blender 源工程 + 预渲染成品视频/海报（再渲染见“进入页 3D”段）
├── tools\                  本地 Blender 4.5.9 便携安装包（体积大，未入库）
├── logs\                   代理启停日志
├── server.js               迷你服务器（静态 + /api/market/* + /api/online）
└── package.json            npm 脚本入口
```

## 本轮收尾改造（2026-11-25）

**数据层**
1. `scripts/merge_fronk_late.py`：补 archive 截止后的 5,093 款新条目 → 155,372 款；新条目 rating/reviews/recommendations 留 0，不编造。
2. `scripts/join_enrich.py`：从本地 `data/raw/fronk_steam.parquet` 按 appid 左连接，补 developers / publishers / platforms / owners / languages / dlc_count / achievements / median_playtime。命中率：全量 79.7%（123,795）。未命中的字段一律留空，页面显示“暂无”，报告见 `data/joined/join_report.md`。
3. `scripts/build_page_extras.py`：产出类型堆叠 / 平台占比 / 旧版热力图等派生 JSON，含格子合计校验（堆叠图各年合计对齐）。
4. `scripts/build_full_reputation.py`：**全量口碑口径**（本次改造的核心）——用 Fronk 的 positive/negative 算好评率，留评论 ≥10 条的 56,484 款，产出 `rep_matrix`（类型×四档 + 免费/付费均值 + 门槛敏感性）、`dev_top`（≥10 款门槛，360 家可参与）、`tag_cloud`（32 个标签的全量款数 + 口碑均分）、`rep_points`（49,251 个付费散点）、`rep_top`（推荐 ≥10 万的高分 TOP10 + S/A/B/C 各档 TOP10）、`year_rating`（2010—2024 全量年度均分）。
5. `data/online.json` 清洗：删掉在线人数为 null 的那一行、按人数降序；旧备份 `online.backup-20261125-1810.json` 已归档到 `_archive/backups/`。

**页面层**
- 02 节：新增类型演变堆叠面积图、年度平均好评率折线、平台支持占比（横向条形，三平台可重叠所以不做 100% 饼图）；热力图年份收口到 2010—2024。
- 05 节：实时榜每 60 秒重拉（`file://` 下跳过定时器，避免制造假的失败），变化项高亮，失败时只把时间戳改成“快照未更新 · 保留上一次结果”。数据里没有 `last_week_rank` 时不再渲染周环比“—”列。
- 06 节：**全量口径重做（155,372 为分母）**——五张卡：S 7,665（4.9%）/ A 15,607（10.0%）/ B 17,040（11.0%）/ C 16,172（10.4%）/ 无评级 98,888（63.6%）；右侧榜单取 `rep_top.bands`（推荐数 ≥1 万的高分代表，先筛“有人玩”再看分）；词云改为“面积 = 全量款数、颜色 = 该标签口碑均分（青→琥珀）”；类型 × 好评率热力图改成 **11 行 × 5 列**（四档 + 无评级，每行加起来等于该类型全量款数，11 行合计正好 155,372），无评级列固定中性灰、不参与色阶比色；开发商榜门槛 ≥10 款（360 家可参与），每行首字母头像（按均分着色）+ 好评率横条；价格 × 好评率散点扩到 49,251 个付费点（ECharts large 模式打底 + 热门款金色独立一层）。
- 07 节：类型 / 平台 / 价格区间 / 好评率区间四类筛选与搜索框取交集，命中数实时显示 `N / 500`；点击行展开详情卡（价格、好评率、中位时长、开发商、平台、推荐数 + 全量同类型均值对比），选中行高亮。
- 07 节好评率口径核查（2026-11-25）：TOP500 的 `rating` 与 06 节**同源**（Fronk 快照 positive/(positive+negative)），逐款比对 493 款差值 0（另 2 款 AC4 88.08 / NBA 2K24 31.22 只有旧样本值、Fronk 无记录），**495/500 有数**；PEAK、Dune: Awakening、情感反诈模拟器、WUCHANG: Fallen Feathers、Stellar Blade 5 款在快照里查不到，页面留「—」并在笔记里点名，不补估分。
- 口径修正：口碑覆盖推荐量 **88.8% → 98.3%**（分母 103,364,169，按 `rep_matrix.json` 现算）；04 节“免费 vs 付费口碑差 10.6”**整段作废**，全量口径是 76.1 vs 77.4、只差 1.3 分，结论改成“免费不等于差评”。
- 价格带分布补上“未定价”40,974 款，六档之和回到 155,372。
- 05B 新游窗口标题/说明/结论由 `data/new_releases.json` 动态派生（窗口、抓取时间、款数、价格缺失口径都读数据，不写死日期）；当前快照窗口 2026-11-27—12-02，10 款均落在 12-02，抓于 12-03 11:43。
- 原“36 款没有好评率的名单”整块删除（HTML/CSS/JS 引用一并清掉）：这些款推荐数在全站前 2,000，但 Fronk 快照里 positive/negative 是 0，进不了 56,484 款分层，口径在 08 方法页文字里说明。
- 布局对齐（2026-11-26）：05B 新游表、02 三图组（`.cycle__extra`）、06 三图组（`.reputation__extra`）、09 模型实验室（`.model-lab` / `.model-note`）原先没设宽度上限，2000px 视口下铺到 1933px，和页头/卡片不在同一条中线；现统一收进 **1200 居中栅格**（09 用 980 对齐它自己更窄的页头），和 04 价格图组、05 实时榜、07 档案表的 `max-width:1200; margin:0 auto` 一致。
- 09 模型实验室重排（2026-12-03）：上排左表单 / 右结果（概率、进度条、档位说明、参照阶梯、结论、两头未上线卡）；下排通栏三栏等高水平板——3D 晶体、驱动项+解释、模型表现指标；解决原先左栏空黑、右栏十块纵向堆叠、晶体面板空荡的问题。

**验收记录（本地实测，非口头结论）**
- `node --check js/lobby.js`、`node --check server.js` 通过；`python scripts/build_lobby_bundle.py` 重新生成 `js/lobby-data.js`（约 3.62MB，15 个数据键）。
- 用 Edge CDP 实测了两种打开方式：
  - `http://127.0.0.1:8082/`（8081 被你本机的 python http.server 占着，验收另起端口）：11 个 canvas 全部有像素，id 为 `cycle-chart / cycle-stack / cycle-rating / platform-share / price-bands / price-type / rep-cloud / rep-matrix / rep-scatter`；S/A/B/C 显示 7,665 / 15,607 / 17,040 / 16,172，默认 S 榜是 Terraria 97.5 / Garry's Mod 96.8 / Black Myth: Wukong 96.7，切 C 档变 PUBG 59.4；点击标签胶囊弹出“全量 11,818 款 / 其中 4,394 款有真实好评率 / 均分 76.5”；08 节门槛敏感性自动生成 5 档；查询页 500 行、筛选与详情卡正常，无 JS 异常，1440 宽无横向溢出。
  - `file:///F:/steam-market-insight/index.html`（双击场景）：图表与晶体面板全在，开发商榜 10 行、TOP500 500 行、实时榜合计约 325 万，说明 bundle 打包完整。
- 遗留：`assets/covers/3240220.jpg` 与 `431960.jpg` 两张旧封面 404（历史资源缺失，不影响本轮图表）；`js/data.js` 未删（`scripts/verify_week9_data.js` 在读）；任务书“清洗数据集 ≤5MB”与 `market_full.csv` 30.4MB 的差距未处理，若需要可另出一份抽样交付集。
- ML：09 模型实验室现为 A1（近 12 个月热度）回测，A0 仅存档；用户选定的 B 方案（首月 → 未来 11 个月热度预测）**尚未跑数、未进页面**。

## 常见问题

| 问题 | 处理 |
|---|---|
| `npm run crawl` 报"Steam 接口当前不可达" | 国内访问 Steam 会间歇性断连，等几分钟重试即可；旧数据不会丢 |
| 端口 8081 被占用 | `$env:PORT=8090; npm start`（或临时改 server.js 顶部 PORT） |
| 页面数据是旧的 | 全量快照看顶栏；实时榜看竞技场单独时间；`npm run crawl` 只刷新实时榜 |
| 直接双击 html 打开（file:// 协议） | **可以**：页面优先读取 `js/lobby-data.js` 里的 `window.__LOBBY_DATA__`，不依赖 fetch；更新 `data/` 后运行 `python scripts/build_lobby_bundle.py` 重新生成。也可以 `npm start` 后访问 http://localhost:8081/ |

## A0 机器学习回测（2026-11-20）

- 任务：只用**发售时**的主类型 / 标签 / 免费付费 / 年份，判断游戏在发售后 **12 个月**是否达到 1,000 条评价。
- 数据：`data/ml/train_sample.csv` 5,000 款分层样本；`data/ml/labels.csv` 4,985 条有效标签（覆盖率 99.7%）。标签来自 Steam `appreviewhistogram`，请求带 `days=365`，所以数的是**抓取时点往前 12 个月**（约 2025-11 至 2026-11），不是发售后首 12 个日历月——这条口径 2026-11-26 更正，A1 就是照这个窗口重做的。
- 切分：2015–2021 训练 / 2022 验证 / 2023–2025 测试，不随机切分；首发价拿不到，价格特征未入模。
- 结果：测试集 2,341 款、78 款高热度（3.3%，低于 5% 正例率下限）。逻辑回归 PR-AUC **0.049**，虽略高于 3.3% 基准，但远低于“比基准高 0.05”的停止线；ROC-AUC 0.653，Top10% 命中 4.3%。**A0 未过门槛**，结论仅作历史回测存档，不包装成可用预测。
- **存档文件**：`data/ml/model.json`（A0 旧模型）、`scripts/train_hot12.py`、`scripts/fetch_ml_labels.py`；页面 09 已由下一节 A1 实验室接替，A0 结论仅作历史回测存档。

## A1 机器学习：近 12 个月热度（2026-11-27 上线）

- **问题**：只用发售时就能知道的信息，判断一款游戏“现在还有没有人写评价”——标签是 `近 12 个月评论量 ≥ 同发布年 P90`（P90 即当年 top 10%，各年正例率 10.1%–10.7%，跨年可比）。不做销量、收入、愿望单、在线人数、媒体评分预测，也不做因果。
- **为什么换标签**：A0 用绝对阈值 1,000 条，只有 3.3% 正例，PR-AUC 0.049；换成“同发布年内相对分位”后正例稳定在 10%，且不必假设不同年份的绝对体量。
- **数据**：`data/ml/model_dataset.csv`（4,985 款 status=ok，2015–2025），标签来自 `data/ml/labels.csv`（2026-11-20 抓的 `appreviewhistogram days=365`）；开发商先验来自 `data/joined/enrich_full.csv` + `data/raw/fronk_steam.parquet`（取每个开发商此前作品的评论量最大值、均分、作品数）。
- **特征（13 数值 + 10 类型哑变量，全部发售时可获取）**：开发商历史作品数 / 最热作品评论量（log1p）/ 历史均分、成就数、DLC 数、支持语言数、售价、是否免费、发售月份、Windows/Mac/Linux、多人；主类型哑变量以 Indie 为基线。**没有**用今天的评论量、折扣、在线人数、标签文本。
- **切分**：2015–2021 训练（2,097）/ 2022 验证（547，55 正例）/ 2023–2025 测试（2,341，237 正例，基准 10.12%）。按年份切，不随机。
- **模型**：L2 逻辑回归，C=0.2（按验证集 PR-AUC 选）。离线 HistGB 参照 test PR-AUC 0.446，但页面只做点积推理，不加载树模型。
- **校准**：Platt（对 logit 做一维逻辑回归，a=0.326 / b=-1.380）——验证集只有 55 个正例，isotonic 会把尾部外推到 0.98，不可信；Platt 的代价是概率偏保守（最高档显示 22%，实测命中 47%）。
- **测试结果**：PR-AUC **0.2688**（基准 0.1012）、ROC-AUC **0.7743**、Brier **0.0861**（基准方差 0.0910，低于基准）、Top10% 命中 **30.3%**、Lift@10% **3.00×**（这一档的召回 0.300）。逐年 PR-AUC：2023 0.216 / 2024 0.306 / 2025 0.299，没有哪一年塌掉。
- **概率→量级**：按 raw 分数分位切 6 档，每档给训练集实测的评论量中位 / P90 / 命中率（0.06→3 条中位、1.9%；0.22→184 条中位、47.1%），页面用这张表把概率翻成“大概多少条”。
- **没上线的两个头**：
  - 首年后长尾（第 13–36 月 / 首年 ≥0.5）：需要满 36 个月逐月曲线，本轮抓到 1,535 条且集中在 2015–2016，Steam 对本机与云主机两个 IP 都限流（单请求 3s→15–25s 超时），样本不够，如实标“未上线”。
  - 同年口碑前 25%（P75）：训练 n=1,424，test PR-AUC 0.3206（基准 0.2521）、ROC-AUC 0.5819、Lift 1.42×，区分力太弱，只留 `a1_model.json` 线下记录，不上页面、不单独立论。
- **页面**：09 节读 `js/model-data.js`（`window.MODEL_DATA`）+ `js/model.js`（`window.ModelLabA1`），改任一控件即时重算，显示概率、6 档参照阶梯、驱动项（对数几率贡献，标注“不是因果”）、测试集指标；`/api/ml/model` 是 404，页面不走接口。
- **3D 概率晶体**：`js/model-crystal3d.js` 用本地 Three.js r128 程序化建模——中心八面体核心 + 一道椭圆环 + 3 个绕转小四面体；核心大小/亮度/颜色（青→琥珀）随预测概率变化。离屏暂停渲染循环，`prefers-reduced-motion` 下不旋转；WebGL 不可用或模型文件未接通时自动隐藏面板。它是解释装置，不是独立模型，不加载外部 glTF/模型文件。
- **数据打包**：更新 `data/market/*.json`、`data/online.json`、`data/new_releases.json` 或 `data/ml/a1_model.json` 后，运行 `python scripts/build_lobby_bundle.py`，否则双击 `index.html` 仍会读到旧 bundle。当前 bundle 含 15 个键：`agg / reviews / top500 / online / newReleases / model / typeStack / repMatrix / devTop / repPoints / repTop / tagCloud / yearRating / platformShare / archiveEnrich`。
- **ML 现状**：页面 09 是 A1（近 12 个月热度）回测，A0 仅存档。此前讨论的 B 方案（用首月表现预测未来 11 个月热度）已确认方向但**没有跑数据、没有接入页面**，本轮不涉及。
- **复现**：`python scripts/train_a1.py`（约 1 分钟，输出 `data/ml/a1_model.json` + `data/ml/a1_report.txt`）→ `python scripts/build_model_bundle.py`（生成 `js/model-data.js`）。抓新标签用 `python scripts/fetch_ml_curves.py`（断点续抓，当前两处 IP 仍被限流）。
