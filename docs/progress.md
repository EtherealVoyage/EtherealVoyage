# 进度账本与跨对话交接（EtherealVoyage v3 无框深空精装）

## 1. v3 四阶段施工总路线图

| 阶段 | 阶段目标与交付范围 | 当前状态 | 客观证据（提交号 / 验证结果） |
| --- | --- | --- | --- |
| Phase 1 | 完整档建档与独立方案审查：将打样分支重命名为 `feature/v3-celestial-hero`，归档压缩 v2 流水并同步更新 `AGENTS.md` 与 `docs/` 四份文档（守住 `pre-commit` 字符阈值），完成零背景子代理独立方案审查并提交文档基线 | 已自测 | `cea2f61`；五份治理文档已同步且 `pre-commit` 字符与 CRLF 自检通过；零背景独立方案审查（`8f52cd0d`，3高/5中/3低）全部核实并转入 Phase 2 逐条落实 |
| Phase 2 | 代码收口、构建校验与阶段零背景审查 | 已自测 | `74b7426` + 审查修复 `e1e116e`；独立只读审查（`3fd5dc7e`，0高/2中/3低）闭环，`build.ps1` `BUILD_EXIT_CODE=0`，13 组临时目录负例/契约自测（未入库）全过，`site/` 零改动 |
| Phase 3 | 完整档零背景接手测试与最终审查提示词交付 | 已自测 | 接手测试（`128e1340`）闭环，已补齐 `AGENTS.md` / `docs/decisions.md` 文档盲区并刷新本账本，标准化只读终审提示词已随回复交付 |
| Phase 4 | Warren 亲手实测验收与授权上线 | 已实测通过 | `c6ac5f9` 已快进合并 `main` 并单次推送 `origin/main`（未换/不用头像，`site/` 零改动未重推）；2026-12-23 Warren 查看线上截图确认保持现状收官（桌面端 GitHub 原生外框限制已记入 `decisions.md`），v3 正式结项 |

## 2. 实测验收项状态（对应 `docs/acceptance.md`）
（严格使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项简称 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | 一图到底无框版面与原生 Pinned 首屏比例 | 已实测通过 | `74b7426`/`e1e116e`；唯一 `<picture>` + 下方 `Pinned` 模拟（内宽 `900px`）；2026-12-23 Warren 确认通过 |
| A2 | 3D 粒子球自漫游与全画幅深空天体场质感 | 已实测通过 | `74b7426`/`e1e116e`；宽 `16,716` 颗、窄 `5,937` 颗零越界，星轨/巡航/呼吸星野全覆盖；2026-12-23 Warren 确认通过 |
| A3 | 固化设计字体与极简英文文案准确 | 已实测通过 | `74b7426`；`opentype.js` 离线转曲零 `<text>`、文案对齐；2026-12-23 Warren 确认通过 |
| A4 | 深浅双态破框、手机窄屏与配套头像开关 | 已实测通过 | `74b7426`/`e1e116e`；四态 `hero-*.svg` 与 `512×512` 候选头像；2026-12-23 Warren 确认通过 |
| A5 | 全屏门户 20 万粒子静置与鼠标风吹手感 | 已实测通过 | v2 `1fc579a` + `e1e116e`（`git diff site/` 为空）；2026-12-23 Warren 确认通过 |
| A6 | 交互门户窄屏降级与后台休眠保护 | 已实测通过 | v2 `1fc579a` + `e1e116e`（`760px` 切档/休眠/回退无损）；2026-12-23 Warren 确认通过 |
| A7 | 唯一脚本构建与安全体积硬校验 | 已实测通过 | `e1e116e`；`build.ps1` `BUILD_EXIT_CODE=0`，13 组临时目录负例全过；2026-12-23 Warren 确认通过 |
| A8 | 线上双端发布与一键跳转闭环 | 已实测通过 | `c6ac5f9` 已推上 `origin/main`（未动头像与 `.github.io`），主页/4 张 SVG/门户均 HTTP 200 且四路 `<source>` 直通 `Pinned`；2026-12-23 Warren 查看线上实测后确认保持现状结项（注：GitHub 桌面端原生 `README.md` 外框属平台不可移除限制） |

## 3. 历史基线归档摘要
- **v1 试验版封存基线（2026-12-15）**：单张 `900×340` 海浪小卡片试验版封存于 `feature/initial-profile` 分支 `dc3ffcb`（旧线上基线 `1288453`）；历史证伪禁令保留于 `docs/decisions.md` 第 2 节。
- **v2 双层联动重构结项基线（2026-12-17 ~ 2026-12-22）**：完成 `opentype.js` 离线转曲与万级 `h0` 微粒 3D 球主页（`47dcc53`、`d549fd0`）、`site/` 原生 WebGL2 `200,704` 粒子门户（`1fc579a`，`52.19 KB <= 56 KB`）及校验加固（`69ea5a9`、`2a76554`）；2026-12-22 Warren 亲手实测通过 v2 A1~A8 并授权上线，`EtherealVoyage/EtherealVoyage` `main` 停在 `8928612`（结项账本 `feature/v2-overhaul` `d5c430c`），`EtherealVoyage/EtherealVoyage.github.io` 停在 `911196d`（Pages `built` + HTTPS）。
- **v3 启动背景（2026-12-22）**：针对线上 Bento 下幅挤压原生 `Pinned` 首屏及 Hero 灰框黑底割裂感，Warren 看样拍板启动 v3 无框深空精装（一图到底四态 Hero + 全画幅天体场 + 离线候选头像，`site/sphere.js` 与粒子球核心不动）。

## 4. 交接段（供新对话或下一阶段直接接手）
- **当前目标**：EtherealVoyage v3（主页无框深空精装）已全面结项——Phase 4 与 A1~A8 均由 Warren 确认收官，线上保持 `origin/main` `c6ac5f9`。
- **已验证成果**：
  1. **Phase 1~3（`cea2f61` / `74b7426` / `e1e116e` / `d2711b9`）**：完整档建档、四态 Hero SVG + 离线头像收口、Phase 2 独立审查（`3fd5dc7e`）与零背景接手测试（`128e1340`）闭环。
  2. **终审与授权上线（`9e67fa1` / `c6ac5f9`）**：Warren 确认本地 A1~A7 通过；终审（`9a31ef4f`，0高/2中/4低）2 中危已修（4 低危暂缓记入 `decisions.md`），`build.ps1` `BUILD_EXIT_CODE=0`；已按授权快进合并并单次推送 `origin/main`（未换/不用头像，`site/` 零改动未重推 `.github.io`）；线上主页、4 张 SVG 与门户均 HTTP 200，四路 `<source>` 直通 `Pinned`（无 Bento）。
  3. **线上复盘与结项**：2026-12-23 Warren 实测线上截图后确认不做进一步调整、保持现状收官；已将“GitHub 桌面端原生 `README.md` 外框不可移除”限制记入 `decisions.md` 供后续迭代参考。
- **未完成项（后续维护指引）**：
  - 无未完成项。后续如调整文案或构图，在 `feature/*` 分支修改 `data/config.json` 或 `scripts/render.mjs` 后运行 `pwsh -File scripts/build.ps1` 验证 `BUILD_EXIT_CODE=0`；如需清理仓内 `preview/avatar-candidate.png` 或再次推送线上，须获 Warren 当次明确授权。
- **现场状态**：本次结项账本提交于本地 `feature/v3-celestial-hero`，`main` / `origin/main` 停在 `c6ac5f9`（线上运行产物已完全一致）；工作区干净，0 活跃子代理、0 后台任务。
- **红线**：后续任何推送、改写 `main`、删除用户文件或新装依赖均需当次另行授权。
