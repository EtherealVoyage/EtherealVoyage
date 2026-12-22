# 进度账本与跨对话交接（EtherealVoyage v2 双层联动重构）

## 1. 四阶段施工总路线图

| 阶段 | 阶段目标与交付范围 | 当前状态 | 客观证据（提交号 / 验证结果） |
| --- | --- | --- | --- |
| Phase 1 | 立规建档与新分支基线：切出 `feature/v2-overhaul`，完成完整档五份 MD 文档落地、钩子字数阈值升级、现有构建冒烟测试与零背景子代理方案/文档核查 | 已自测 | `cd57961`（账本补记 `5c42964`）；`pre-commit` 钩子放行，`scripts/build.ps1` 冒烟 `BUILD_EXIT_CODE=0`，零背景子代理审查 6 项意见已闭环 |
| Phase 2 | GitHub 整版纯黑主页重构：按单次授权在本地安装 `opentype.js` + `@fontsource/inter`（静态 `.woff`），重构 `config.json`、`render.mjs`、`verify.mjs` 与 `preview/index.html`，产出离线转曲的 3D 自漫游发光粒子球 `hero-wide/narrow.svg`、`bento-wide/narrow.svg` 及新 `README.md` | 已自测 | `47dcc53` + Hero 返工 `d549fd0`；`build.ps1` 返回 `BUILD_EXIT_CODE=0`（`hero-wide` 169.07 KB / 16,716 颗、`hero-narrow` 84.87 KB / 5,934 颗、`bento-wide` 44.27 KB、`bento-narrow` 44.00 KB，零 `<text>` 零外链）；独立只读审查已闭环 |
| Phase 3 | 全屏 20 万粒子交互门户与双模预览台：在 `site/` 实现原生 WebGL2 GPGPU 粒子球（球面 Curl-Noise 自漫游 + 鼠标风吹/旋涡/拉丝/弹簧回弹 + 移动端 6.5 万粒子降级 + 2D Canvas 兜底），升级 `preview/index.html` 双模实景工作台并纳入 `build.ps1` 统一校验 | 已自测 | `1fc579a`；`build.ps1` 返回 `BUILD_EXIT_CODE=0`（`site/` 3 文件共 `51.89 KB`，`preview/index.html` `22.23 KB`）；实测桌面 `200,704` / `<=760px` `65,536` / `?fallback=canvas` `2,500` 切档、边缘防过曝羽化与全深度悬停拨动通过；零背景只读审查（4 中 + 4 低）全部闭环 |
| Phase 4 | 接手测试、终审、实测与授权上线：执行完整档零背景接手测试并交付最终审查提示词；由 Warren 按 `docs/acceptance.md` 亲手实测本地双端；获明确授权后更新线上 `EtherealVoyage` 主页、发布 `etherealvoyage.github.io` 并配套完善 GitHub 左侧资料栏与置顶仓库 | 未做 | 待 Phase 4 零背景接手测试及 Warren 本地双端实测确认后推进 |

## 2. 实测验收项状态（对应 `docs/acceptance.md`）
（严格使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项简称 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | GitHub 主页整版体量与模块结构 | 已自测 | `47dcc53` + `1fc579a`；`preview/index.html` 已补齐真实 GitHub 左侧头像资料栏比例模拟、双模标签切换与点击 Hero 本地切入交互门户；待 Warren 实测 |
| A2 | 主页 3D 粒子球自漫游质感 | 已自测 | `d549fd0`；`h0` 打包万级微粒（宽 16,716 颗 / 357 路径、窄 5,934 颗 / 290 路径）+ 三层刚体纬度环 22° 倾斜自转 + `#sphereShadeMask` 亮度遮罩；待 Warren 实测 |
| A3 | 固化设计字体与英文文案准确 | 已自测 | `47dcc53`；`opentype.js` 离线转曲 Inter `.woff` 为 `<defs>` 去重 `<path>` 并补齐 `↗` 矢量轮廓（零 `<text>`），英文文案逐字对齐；待 Warren 实测 |
| A4 | GitHub 深/浅背景与手机窄屏适配 | 已自测 | `47dcc53` + `1fc579a`；`README.md` 双 `<picture>` 配备 `max-width: 600px`，`preview/index.html` 支持深/浅背景与 900px/420px 同步切换；待 Warren 实测 |
| A5 | 全屏门户 20 万粒子静置与鼠标风吹手感 | 已自测 | `1fc579a`；`site/` 原生 WebGL2 四步 `RGBA32F` 乒乓帧缓冲（`200,704` 粒子，向内羽化轮廓层 + `limbGuard` 消除边缘白圈 + 全深度射线风吹/外扬/旋涡/拉丝），免服务器双击直开；待 Warren 实测 |
| A6 | 交互门户窄屏降级与后台休眠保护 | 已自测 | `1fc579a`；实测 `761px` (`200,704`) -> `760px` / `390×844` (`65,536`) 事务级安全切档且胶囊零裁切，支持 `prefers-reduced-motion` 静态单帧、`document.hidden` 停表休眠与 `?fallback=canvas` `2,500` 粒子回退；待 Warren 实测 |
| A7 | 唯一脚本构建与安全体积硬校验 | 已自测 | `1fc579a`；`scripts/build.ps1` 串联渲染、配置离线同步与 SVG/`site/`/`preview/` 语法、禁区、BOM/CRLF 及体积校验，末行固定输出 `BUILD_EXIT_CODE=0`；待 Warren 实测 |
| A8 | 线上双端发布与一键跳转闭环 | 未做 | 待 Phase 4 Warren 实测确认 A1~A7 并单次明确授权合并 `main` 与 `git push` 后执行 |

## 3. 历史基线归档摘要
- **v1 试验版封存基线**：线上 `main` 与 `origin/main` 当前停留在 `1288453`（单张 `900×340` 海浪小卡片试验版），源码中文备注整改封存于 `feature/initial-profile` 分支 `dc3ffcb`。2026-12-17 Warren 拍板推翻 v1 单卡设计启动 v2 双层联动重构；历史禁令已归入 `docs/decisions.md` 第 2 节。

## 4. 交接段（供新对话或下一阶段直接接手）
- **当前目标**：Phase 1~3 已全部在 `feature/v2-overhaul` 分支实现、自测并完成零背景只读审查闭环（Phase 3 主提交 `1fc579a`）；下一步进入 **Phase 4（完整档零背景接手测试 + 交付最终审查提示词 + Warren 本地双端 A1~A7 亲手实测验收 + 获授权后双端上线）**。
- **已验证成果**：
  1. `site/` 零打包原生 WebGL2 乒乓 `RGBA32F` 粒子门户（`index.html` + `style.css` + `sphere.js` 共 `51.89 KB`）：桌面 `448×448 = 200,704` 粒子（`95.5%` 外壳 + `4.5%` 内核 + `6,144` 羽化轮廓层）、`<=760px` 或粗触屏 `256×256 = 65,536` 粒子（含 `2,048` 轮廓层）、`?fallback=canvas` 或无浮点 FBO 自动回退 `2,500` 粒子 2D Canvas；已按 Warren 视觉反馈通过轮廓层纵深羽化与 `limbGuard` 消除球边过曝白圈，并加入视线柱面风场确保任意疏密区域轻移鼠标均有灵敏拨动反馈；
  2. `preview/index.html` 升级为双模实景工作台（含 GitHub 左侧资料栏比例模拟、点击 Hero 本地切入门户、底部 `GitHub Profile ↗` `postMessage` 返回闭环及窄屏顶栏折行自适应高度）；
  3. `render.mjs` 离线同步 `config.json` 至 `site/` 并统一 CRLF，`verify.mjs` 扩展 `site/`、`preview/` 与 `build.ps1` BOM/CRLF/禁区/语法全量校验，`pwsh -File scripts/build.ps1` 输出 `BUILD_EXIT_CODE=0`，Phase 3 零背景只读审查 4 中 + 4 低意见已全部修复闭环。
- **未完成项（Phase 4 紧接动作）**：
  1. 执行完整档零背景接手测试（开零背景只读子代理仅凭根目录 `AGENTS.md` 索引模拟新对话接手并做全仓终审），向 Warren 交付最终审查提示词（指仅凭根目录 `AGENTS.md` 索引模拟新对话只读接手并审查全仓的提示词）；
  2. 请 Warren 双击本地 `preview/index.html` 与 `site/index.html` 按 `docs/acceptance.md` 亲手实测确认 A1~A7（确认后将对应状态更新为 `已实测通过`）；
  3. 仅在获 Warren 明确单次上线授权后，合并 `feature/v2-overhaul` 至 `main`、推送同名主页仓库 `EtherealVoyage/EtherealVoyage` 与站点仓库 `EtherealVoyage/EtherealVoyage.github.io`（或启用 Pages），核验 A8 线上闭环。
- **现场状态**：当前分支 `feature/v2-overhaul`（Phase 3 代码提交 `1fc579a`，紧随本账本提交），`main` 分支保持 `1288453` 未动，工作区干净，无残留临时文件或后台服务进程。
- **红线提醒**：未经 Warren 亲手确认严禁擅自将任何验收项标为 `已实测通过`；未经当次明确授权严禁改动/合并 `main` 分支、严禁执行 `git push` 或开启线上 GitHub Pages、严禁新装依赖包。
