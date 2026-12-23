# 进度账本与跨对话交接（EtherealVoyage v3 无框深空精装）

## 1. v3 四阶段施工总路线图

| 阶段 | 阶段目标与交付范围 | 当前状态 | 客观证据（提交号 / 验证结果） |
| --- | --- | --- | --- |
| Phase 1 | 完整档建档与独立方案审查：将打样分支重命名为 `feature/v3-celestial-hero`，归档压缩 v2 流水并同步更新 `AGENTS.md` 与 `docs/` 四份文档（守住 `pre-commit` 字符阈值），完成零背景子代理独立方案审查并提交文档基线 | 已自测 | `cea2f61`；五份治理文档已同步且 `pre-commit` 字符与 CRLF 自检通过；零背景独立方案审查（`8f52cd0d`，3高/5中/3低）全部核实并转入 Phase 2 逐条落实 |
| Phase 2 | 代码收口、唯一脚本构建与阶段零背景审查：精简 `data/config.json`（移除 `perspective/labs`、补入 `accentWarm`），清理 `render.mjs`、`preview/index.html`、`verify.mjs` 中 `bento/crest/pulsar` 死代码，加固四态 SVG 与 PNG 头契约校验，跑通 `scripts/build.ps1`（`BUILD_EXIT_CODE=0`）并完成零背景代码审查 | 进行中 | 代码与产物已收口存档于 `74b7426`；`pwsh -File scripts/build.ps1` 返回 `BUILD_EXIT_CODE=0` 且 6 组反向契约拦截自测通过，`site/` 零改动；仅差最后一步“Phase 2 零背景只读代码审查”（因 429 限额与关机暂停，待恢复执行） |
| Phase 3 | 完整档零背景接手测试与最终审查提示词交付：开零背景只读子代理（仅给仓库根目录）检验文档接手完备度并补齐盲区，生成标准化只读最终审查提示词并刷新交接段 | 未做 | 待 Phase 2 零背景代码审查闭环后执行 |
| Phase 4 | Warren 亲手实测验收与授权上线：由 Warren 双击 `preview/index.html` 对照 `docs/acceptance.md` 逐项手测确认后标记 `已实测通过`；获当次明确授权后合并 `main` 并推送 `EtherealVoyage/EtherealVoyage` | 未做 | 待 Warren 本地手测与另行授权 |

## 2. 实测验收项状态（对应 `docs/acceptance.md`）
（严格使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项简称 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | 一图到底无框版面与原生 Pinned 首屏比例 | 已自测 | `74b7426`；已彻底移除 `bento/crest/pulsar`，`README.md` 单幅 `<picture>`（宽 `900×420` / 窄 `420×380`），`preview/index.html` 默认深色宽版 + 下方 `Pinned` 双列比例模拟（待 Phase 2 独立审查与 Warren 手测） |
| A2 | 3D 粒子球自漫游与全画幅深空天体场质感 | 已自测 | `74b7426`；宽版 `16,716` 颗 / `357` 条 `<path>`（`R<=176`）、窄版 `5,937` 颗 / `282` 条 `<path>`（`R<=98`）零越界；前后椭圆星轨、24 步巡航微星与 3 组呼吸星野及减少动画暂停均校验通过 |
| A3 | 固化设计字体与极简英文文案准确 | 已自测 | `74b7426`；`opentype.js` 离线转曲零 `<text>`、零重复 `id`，`<title>` 与 `aria-label` 文案对齐 |
| A4 | 深浅双态破框、手机窄屏与配套头像开关 | 已自测 | `74b7426`；四态 `hero-{dark,light}-{wide,narrow}.svg`（先窄后宽 + `hero-light-wide.svg` 兜底 `<img>`）与 `preview/avatar-candidate.png`（`512×512` RGB PNG，`155.28 KB`）落盘并关联预览台 |
| A5 | 全屏门户 20 万粒子静置与鼠标风吹手感 | 已自测 | v2 基线 `1fc579a` + `74b7426` 校验 `git diff site/` 为空（`52.19 KB <= 56 KB`），`site/sphere.js` 一字未改 |
| A6 | 交互门户窄屏降级与后台休眠保护 | 已自测 | v2 基线 `1fc579a` + `74b7426` 校验 `760px` 切档、`document.hidden` 休眠与 `?fallback=canvas` 契约无损保持 |
| A7 | 唯一脚本构建与安全体积硬校验 | 已自测 | `74b7426`；`pwsh -File scripts/build.ps1` 打印全部正式产物（宽版 `185.46/184.26 KB`、窄版 `94.65/93.45 KB` 均 `<= 200 KB`）并返回 `BUILD_EXIT_CODE=0`，6 组负例拦截自测全过 |
| A8 | 线上双端发布与一键跳转闭环 | 未做 | 待 Warren 本地实测通过并当次明确授权后执行 |

## 3. 历史基线归档摘要
- **v1 试验版封存基线（2026-12-15）**：单张 `900×340` 海浪小卡片试验版封存于 `feature/initial-profile` 分支 `dc3ffcb`（旧线上基线 `1288453`）；历史证伪禁令保留于 `docs/decisions.md` 第 2 节。
- **v2 双层联动重构结项基线（2026-12-17 ~ 2026-12-22）**：完成 `opentype.js` 离线转曲与万级 `h0` 微粒 3D 球主页（`47dcc53`、`d549fd0`）、`site/` 原生 WebGL2 `200,704` 粒子门户（`1fc579a`，`52.19 KB <= 56 KB`）及校验加固（`69ea5a9`、`2a76554`）；2026-12-22 Warren 亲手实测通过 v2 A1~A8 并授权上线，`EtherealVoyage/EtherealVoyage` `main` 停在 `8928612`（结项账本 `feature/v2-overhaul` `d5c430c`），`EtherealVoyage/EtherealVoyage.github.io` 停在 `911196d`（Pages `built` + HTTPS）。
- **v3 启动背景（2026-12-22）**：针对线上 Bento 下幅挤压原生 `Pinned` 首屏及 Hero 灰框黑底割裂感，Warren 看样拍板启动 v3 无框深空精装（一图到底四态 Hero + 全画幅天体场 + 离线候选头像，`site/sphere.js` 与粒子球核心不动）。

## 4. 交接段（供新对话或下一阶段直接接手）
- **当前目标**：新对话接手后，按「完整档 + 单端分权」连续收尾 v3 Phase 2 最后一步（零背景只读代码审查闭环）与 Phase 3（完整档零背景接手测试 + 交付标准化只读最终审查提示词），完成后停在 Phase 4 等待 Warren 本地手测验收。
- **已验证成果**：
  1. **Phase 1 已完成并提交（`cea2f61`）**：分支重命名为 `feature/v3-celestial-hero`，完成五份完整档治理文档同步与零背景独立方案审查（会话 `8f52cd0d`，查出的 11 项代码收口点已全部在 Phase 2 落实）。
  2. **Phase 2 代码收口与构建硬校验已完成并提交（`74b7426`）**：已清理 `data/config.json`、`scripts/render.mjs`、`scripts/verify.mjs`、`preview/index.html` 中全部 `bento/crest/pulsar` 与孤儿函数死代码，补齐 `scripts/build.ps1` 产物打印、四态 `<picture>` 顺序与 `hero-light-wide.svg` 兜底、天体场减少动画全覆盖及候选头像 PNG CRC32/IHDR/IEND 校验；复跑 `pwsh -File scripts/build.ps1` 输出 `BUILD_EXIT_CODE=0` 且 6 组负例拦截自测全过（`site/` 零改动）。
- **未完成项（新对话按序执行）**：
  1. **Phase 2 收尾**：开 1 个全新零背景只读子代理审查 `cea2f61..74b7426` 代码与产物改动；若有合理缺陷则修复并复跑 `pwsh -File scripts/build.ps1`（`BUILD_EXIT_CODE=0`），将 Phase 2 状态更新为 `已自测`；
  2. **Phase 3**：开 1 个全新零背景只读子代理（仅给仓库根目录路径）执行完整档“接手测试”，补齐查出的文档缺口，生成标准化只读“最终审查提示词”并刷新本交接段；
  3. **Phase 4（停在此处等 Warren）**：请 Warren 双击 `preview/index.html` 对照 `docs/acceptance.md` 逐项手测确认。
- **现场状态**：当前分支 `feature/v3-celestial-hero`（v3 起点基线 `d5c430c`，Phase 1 文档提交 `cea2f61`，Phase 2 代码提交 `74b7426`；`main` 与 `origin/main` 仍为 `8928612` 未触碰，零 `git push`）；工作区干净无未提交改动，0 活跃子代理、0 后台任务。
- **Warren 已授权范围与红线**：授权新对话直接推进 Phase 2 剩余审查闭环至 Phase 3 交付；未经 Warren 亲手实测不得将任何验收项标为 `已实测通过`；未经当次另行授权不得改动/合并 `main`、不得执行 `git push`、不得新装依赖包或替换线上头像。
