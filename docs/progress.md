# 进度账本与跨对话交接（EtherealVoyage v2 双层联动重构）

## 1. 四阶段施工总路线图

| 阶段 | 阶段目标与交付范围 | 当前状态 | 客观证据（提交号 / 验证结果） |
| --- | --- | --- | --- |
| Phase 1 | 立规建档与新分支基线：切出 `feature/v2-overhaul`，完成完整档五份 MD 文档落地、钩子字数阈值升级、现有构建冒烟测试与零背景子代理方案/文档核查 | 已自测 | `cd57961`（账本补记 `5c42964`）；`pre-commit` 钩子放行，`scripts/build.ps1` 冒烟 `BUILD_EXIT_CODE=0`，零背景子代理审查 6 项意见已闭环 |
| Phase 2 | GitHub 整版纯黑主页重构：按单次授权在本地安装 `opentype.js` + `@fontsource/inter`（静态 `.woff`），重构 `config.json`、`render.mjs`、`verify.mjs` 与 `preview/index.html`，产出离线转曲的 3D 自漫游发光粒子球 `hero-wide/narrow.svg`、`bento-wide/narrow.svg` 及新 `README.md` | 已自测 | `47dcc53` + Hero 返工 `d549fd0`；`build.ps1` 返回 `BUILD_EXIT_CODE=0`（`hero-wide` 169.07 KB / 16,716 颗、`hero-narrow` 84.87 KB / 5,934 颗、`bento-wide` 44.27 KB、`bento-narrow` 44.00 KB，零 `<text>` 零外链）；独立只读审查已闭环 |
| Phase 3 | 全屏 20 万粒子交互门户与双模预览台：在 `site/` 实现原生 WebGL2 GPGPU 粒子球（球面 Curl-Noise 自漫游 + 鼠标风吹/旋涡/拉丝/弹簧回弹 + 移动端 6.5 万粒子降级 + 2D Canvas 兜底），升级 `preview/index.html` 双模实景工作台并纳入 `build.ps1` 统一校验 | 已自测 | `1fc579a`；`build.ps1` 返回 `BUILD_EXIT_CODE=0`（`site/` 3 文件共 `51.89 KB`，`preview/index.html` `22.23 KB`）；实测桌面 `200,704` / `<=760px` `65,536` / `?fallback=canvas` `2,500` 切档、边缘防过曝羽化与全深度悬停拨动通过；零背景只读审查（4 中 + 4 低）全部闭环 |
| Phase 4 | 接手测试、终审、实测与授权上线：执行完整档零背景接手测试并交付最终审查提示词；由 Warren 按 `docs/acceptance.md` 亲手实测本地双端；获明确授权后更新线上 `EtherealVoyage` 主页、发布 `etherealvoyage.github.io` 并配套完善 GitHub 左侧资料栏与置顶仓库 | 已实测通过 | 终审（`c9d5cb3f`）、收口（`69ea5a9`）、校验加固（`2a76554`）闭环；2026-12-22 Warren 实测通过 A1~A7 并授权上线（`main` `8928612`、`EtherealVoyage.github.io` `911196d` Pages `built`）；2026-12-22 Warren 亲手实测确认 A8 通过，v2 重构正式结项 |

## 2. 实测验收项状态（对应 `docs/acceptance.md`）
（严格使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项简称 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | GitHub 主页整版体量与模块结构 | 已实测通过 | `47dcc53` + `1fc579a`；`preview/index.html` 左侧头像栏比例、双模切换与 Hero 切门户；2026-12-22 Warren 实测通过 |
| A2 | 主页 3D 粒子球自漫游质感 | 已实测通过 | `d549fd0`；`h0` 打包万级微粒（宽 16,716 / 窄 5,934）+ 三层刚体纬度环 22° 倾斜自转 + `#sphereShadeMask`；2026-12-22 Warren 实测通过 |
| A3 | 固化设计字体与英文文案准确 | 已实测通过 | `47dcc53`；`opentype.js` 离线转曲 Inter `.woff` 去重 `<path>` 并补 `↗` 轮廓（零 `<text>`），文案对齐；2026-12-22 Warren 实测通过 |
| A4 | GitHub 深/浅背景与手机窄屏适配 | 已实测通过 | `47dcc53` + `1fc579a`；`README.md` 双 `<picture>` `max-width: 600px`，`preview/index.html` 深/浅背景与 900px/420px 同步切换；2026-12-22 Warren 实测通过 |
| A5 | 全屏门户 20 万粒子静置与鼠标风吹手感 | 已实测通过 | `1fc579a`；`site/` 原生 WebGL2 四步 `RGBA32F`（`200,704` 粒子，羽化轮廓 + `limbGuard` 消白圈 + 视线柱面风场），免服务器直开；2026-12-22 Warren 实测通过 |
| A6 | 交互门户窄屏降级与后台休眠保护 | 已实测通过 | `1fc579a`；`761px`/`760px` 事务级切档（`200,704`/`65,536`）、减少动画静态单帧、`document.hidden` 休眠与 `?fallback=canvas`；2026-12-22 Warren 实测通过 |
| A7 | 唯一脚本构建与安全体积硬校验 | 已实测通过 | `1fc579a` + `2a76554`；`scripts/build.ps1` 串联渲染、同步与加固后词法/契约/禁区/尺寸/BOM/CRLF 校验，输出 `BUILD_EXIT_CODE=0`；2026-12-22 Warren 实测通过 |
| A8 | 线上双端发布与一键跳转闭环 | 已实测通过 | `EtherealVoyage` `main`（`8928612`）与 `EtherealVoyage.github.io`（`911196d`，Pages `built` + HTTPS）已上线，左侧 Bio 与 Website 已同步；2026-12-22 Warren 亲手实测线上双端闭环通过 |

## 3. 历史基线归档摘要
- **v1 试验版封存基线**：线上 `main` 与 `origin/main` 当前停留在 `1288453`（单张 `900×340` 海浪小卡片试验版），源码中文备注整改封存于 `feature/initial-profile` 分支 `dc3ffcb`。2026-12-17 Warren 拍板推翻 v1 单卡设计启动 v2 双层联动重构；历史禁令已归入 `docs/decisions.md` 第 2 节。

## 4. 交接段（供新对话或下一阶段直接接手）
- **当前目标**：EtherealVoyage v2 双层联动重构已全面结项——Phase 1~4 及全部验收项 A1~A8 均由 Warren 亲手实测通过，双端已稳定上线。
- **已验证成果**：
  1. `site/` 零打包 WebGL2 乒乓 `RGBA32F` 粒子门户（`52.19 KB <= 56 KB`）：桌面 `200,704` / `<=760px` 或粗触屏 `65,536` / `?fallback=canvas` `2,500` 粒子，外壳:内核 `95.5:4.5`，羽化轮廓层 + `limbGuard` 消白圈 + 视线柱面风场；
  2. `preview/index.html`（`22.37 KB`）双模工作台：左侧资料栏比例模拟、点击 Hero 切门户、`?preview=1` 来源校验返回闭环、手机框防裁切与 `.back-pill` 减少动画保护；
  3. 终审（`c9d5cb3f`，0高/5中/10低）已收口低风险项（`69ea5a9`）及 **中-2~5 / 低-9**（`2a76554`）；2026-12-22 Warren 实测通过 A1~A8 全部 8 项验收；
  4. **线上双端闭环验收通过**：`EtherealVoyage/EtherealVoyage` `main`（`8928612`）与 `EtherealVoyage/EtherealVoyage.github.io`（`911196d`，GitHub Pages `built` + 强制 HTTPS）均正常服务，左侧 Bio 与 Website 已同步（头像未动）。
- **未完成项（后续维护指引）**：
  - 无未完成重构项。后续增删代表作或调整英文文案，只需在 `feature/*` 分支修改 `data/config.json` 后运行 `pwsh -File scripts/build.ps1` 验证 `BUILD_EXIT_CODE=0`，获授权后再合并 `main` 并同步推送双端（`site/` 有变更时同步推 `EtherealVoyage.github.io`）。
- **现场状态**：本次结项账本提交于本地 `feature/v2-overhaul`，`main` 与 `origin/main` 为 `8928612`（线上功能代码已完全一致），工作区干净，无残留临时文件或后台服务。
- **红线提醒**：未经 Warren 亲手确认严禁擅自将任何验收项标为 `已实测通过`；未经当次明确授权严禁改动/合并 `main` 分支、严禁执行 `git push` 或开启线上 GitHub Pages、严禁新装依赖包。
