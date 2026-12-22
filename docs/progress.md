# 进度账本与跨对话交接（EtherealVoyage v3 无框深空精装）

## 1. v3 四阶段施工总路线图

| 阶段 | 阶段目标与交付范围 | 当前状态 | 客观证据（提交号 / 验证结果） |
| --- | --- | --- | --- |
| Phase 1 | 完整档建档与独立方案审查：将打样分支重命名为 `feature/v3-celestial-hero`，归档压缩 v2 流水并同步更新 `AGENTS.md` 与 `docs/` 四份文档（守住 `pre-commit` 字符阈值），完成零背景子代理独立方案审查并提交文档基线 | 已自测 | 分支 `feature/v3-celestial-hero`；五份治理文档已同步且 `pre-commit` 字符与 CRLF 自检通过；零背景独立方案审查（`8f52cd0d`，3高/5中/3低）全部核实并纳入 Phase 2 收口项 |
| Phase 2 | 代码收口、唯一脚本构建与阶段零背景审查：精简 `data/config.json`（移除 `perspective/labs`、补入 `accentWarm`），清理 `render.mjs`、`preview/index.html`、`verify.mjs` 中 `bento/crest/pulsar` 死代码，加固四态 SVG 与 PNG 头契约校验，跑通 `scripts/build.ps1`（`BUILD_EXIT_CODE=0`）并完成零背景代码审查 | 未做 | 待 Phase 1 提交后执行 |
| Phase 3 | 完整档零背景接手测试与最终审查提示词交付：开零背景只读子代理（仅给仓库根目录）检验文档接手完备度并补齐盲区，生成标准化只读最终审查提示词并刷新交接段 | 未做 | 待 Phase 2 提交后执行 |
| Phase 4 | Warren 亲手实测验收与授权上线：由 Warren 双击 `preview/index.html` 对照 `docs/acceptance.md` 逐项手测确认后标记 `已实测通过`；获当次明确授权后合并 `main` 并推送 `EtherealVoyage/EtherealVoyage` | 未做 | 待 Warren 本地手测与另行授权 |

## 2. 实测验收项状态（对应 `docs/acceptance.md`）
（严格使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项简称 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | 一图到底无框版面与原生 Pinned 首屏比例 | 未做 | 待 Phase 2 收口构建自测 |
| A2 | 3D 粒子球自漫游与全画幅深空天体场质感 | 未做 | 待 Phase 2 收口构建自测 |
| A3 | 固化设计字体与极简英文文案准确 | 未做 | 待 Phase 2 收口构建自测 |
| A4 | 深浅双态破框、手机窄屏与配套头像开关 | 未做 | 待 Phase 2 收口构建自测 |
| A5 | 全屏门户 20 万粒子静置与鼠标风吹手感 | 未做 | v2 基线 `1fc579a` 已上线，待 Phase 2 核验 `site/sphere.js` 零改动无损保持 |
| A6 | 交互门户窄屏降级与后台休眠保护 | 未做 | v2 基线 `1fc579a` 已上线，待 Phase 2 核验无损保持 |
| A7 | 唯一脚本构建与安全体积硬校验 | 未做 | 待 Phase 2 运行 `pwsh -File scripts/build.ps1` 验证 `BUILD_EXIT_CODE=0` |
| A8 | 线上双端发布与一键跳转闭环 | 未做 | 待 Warren 本地实测通过并当次明确授权后执行 |

## 3. 历史基线归档摘要
- **v1 试验版封存基线（2026-12-15）**：单张 `900×340` 海浪小卡片试验版封存于 `feature/initial-profile` 分支 `dc3ffcb`（旧线上基线 `1288453`）；历史证伪禁令保留于 `docs/decisions.md` 第 2 节。
- **v2 双层联动重构结项基线（2026-12-17 ~ 2026-12-22）**：完成 `opentype.js` 离线转曲与万级 `h0` 微粒 3D 球主页（`47dcc53`、`d549fd0`）、`site/` 原生 WebGL2 `200,704` 粒子门户（`1fc579a`，`52.19 KB <= 56 KB`）及校验加固（`69ea5a9`、`2a76554`）；2026-12-22 Warren 亲手实测通过 v2 A1~A8 并授权上线，`EtherealVoyage/EtherealVoyage` `main` 停在 `8928612`（结项账本 `feature/v2-overhaul` `d5c430c`），`EtherealVoyage/EtherealVoyage.github.io` 停在 `911196d`（Pages `built` + HTTPS）。
- **v3 启动背景（2026-12-22）**：针对线上 Bento 下幅挤压原生 `Pinned` 首屏及 Hero 灰框黑底割裂感，Warren 看样拍板启动 v3 无框深空精装（一图到底四态 Hero + 全画幅天体场 + 离线候选头像，`site/sphere.js` 与粒子球核心不动）。

## 4. 交接段（供新对话或下一阶段直接接手）
- **当前目标**：按「完整档 + 单端分权」推进 EtherealVoyage v3 Phase 1 ~ Phase 3，交付后停在 Phase 4 等待 Warren 本地手测验收。
- **已验证成果**：已将本地打样分支重命名为 `feature/v3-celestial-hero`，完成 `AGENTS.md` 与 `docs/` 四份 v3 完整档治理文档同步，并通过零背景独立方案审查（会话 `8f52cd0d`，查出 `README` 兜底图、`build.ps1` 产物打印、天体场减少动画校验、`<picture>` 顺序与 PNG 块校验、孤儿函数 `wrapText/hasResponsiveSource` 等 11 项代码现场收口点，五份文档规格与基线全部核实一致）。
- **未完成项**：
  1. 执行 Phase 2 代码减法清理与校验加固（逐条落实方案审查 11 项收口点），跑通 `pwsh -File scripts/build.ps1`（`BUILD_EXIT_CODE=0`）并完成阶段零背景只读代码审查与提交；
  2. 执行 Phase 3 零背景接手测试，输出标准化只读最终审查提示词。
- **现场状态**：当前分支 `feature/v3-celestial-hero`（`HEAD` `d5c430c`，`main` 与 `origin/main` 为 `8928612`）；工作区内另有未暂存的打样代码（`scripts/render.mjs`、`scripts/verify.mjs`、`preview/index.html`、`README.md`、`assets/*`、`preview/avatar-candidate.png`）留待 Phase 2 收口，无后台常驻进程。
- **Warren 已授权范围与红线**：已获批连续推进 v3 Phase 1 ~ Phase 3；未经 Warren 亲手实测严禁将任何验收项标为 `已实测通过`；未经当次另行授权严禁改动/合并 `main` 分支、严禁执行 `git push`、严禁新装依赖包或替换线上头像。
