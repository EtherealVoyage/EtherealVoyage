# 进度账本与跨对话交接（EtherealVoyage v2 双层联动重构）

## 1. 四阶段施工总路线图

| 阶段 | 阶段目标与交付范围 | 当前状态 | 客观证据（提交号 / 验证结果） |
| --- | --- | --- | --- |
| Phase 1 | 立规建档与新分支基线：切出 `feature/v2-overhaul`，完成完整档五份 MD 文档落地、钩子字数阈值升级、现有构建冒烟测试与零背景子代理方案/文档核查 | 已自测 | `cd57961`（账本补记 `5c42964`）；`pre-commit` 钩子放行，`scripts/build.ps1` 冒烟 `BUILD_EXIT_CODE=0`，零背景子代理审查 6 项意见已闭环 |
| Phase 2 | GitHub 整版纯黑主页重构：按单次授权在本地安装 `opentype.js` + `@fontsource/inter`（静态 `.woff`），重构 `config.json`、`render.mjs`、`verify.mjs` 与 `preview/index.html`，产出离线转曲的 3D 自漫游发光粒子球 `hero-wide/narrow.svg`、`bento-wide/narrow.svg` 及新 `README.md` | 已自测 | `47dcc53` + Hero 返工 `d549fd0`；`build.ps1` 返回 `BUILD_EXIT_CODE=0`（`hero-wide` 169.07 KB / 16,716 颗、`hero-narrow` 84.87 KB / 5,934 颗、`bento-wide` 44.27 KB、`bento-narrow` 44.00 KB，零 `<text>` 零外链）；独立只读审查已闭环 |
| Phase 3 | 全屏 20 万粒子交互门户与双模预览台：在 `site/` 实现原生 WebGL2 GPGPU 粒子球（球面 Curl-Noise 自漫游 + 鼠标风吹/旋涡/拉丝/弹簧回弹 + 移动端 6.5 万粒子降级 + 2D Canvas 兜底），升级 `preview/index.html` 双模实景工作台并纳入 `build.ps1` 统一校验 | 已自测 | `1fc579a`；`build.ps1` 返回 `BUILD_EXIT_CODE=0`（`site/` 3 文件共 `51.89 KB`，`preview/index.html` `22.23 KB`）；实测桌面 `200,704` / `<=760px` `65,536` / `?fallback=canvas` `2,500` 切档、边缘防过曝羽化与全深度悬停拨动通过；零背景只读审查（4 中 + 4 低）全部闭环 |
| Phase 4 | 接手测试、终审、实测与授权上线：执行完整档零背景接手测试并交付最终审查提示词；由 Warren 按 `docs/acceptance.md` 亲手实测本地双端；获明确授权后更新线上 `EtherealVoyage` 主页、发布 `etherealvoyage.github.io` 并配套完善 GitHub 左侧资料栏与置顶仓库 | 进行中 | 零背景终审完成（`c9d5cb3f`，勉强，0高/5中/10低），低风险收口 `69ea5a9`；待加固 `verify.mjs`、实测 A1~A7 与对齐上线方案 |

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
- **当前目标**：Phase 1~3 已在 `feature/v2-overhaul` 自测闭环（`1fc579a`）；Phase 4 **进行中**，已完成零背景终审与低风险收口（`69ea5a9`），待加固 `scripts/verify.mjs`、Warren 实测 A1~A7 并拍板上线方案。
- **已验证成果**：
  1. `site/` 零打包 WebGL2 乒乓 `RGBA32F` 粒子门户（现 `52.19 KB`，`1fc579a` 时 `51.89 KB`，上限 `<= 56 KB`）：桌面 `200,704` / `<=760px` 或粗触屏 `65,536` / `?fallback=canvas` `2,500` 粒子；外壳:内核已按需求调回 `95.5:4.5`（较 Warren 曾看到的 `~93:7` 略变）；已用羽化轮廓层 + `limbGuard` 消白圈并加视线柱面风场；
  2. `preview/index.html`（现 `22.37 KB`）双模工作台：左侧资料栏比例模拟、点击 Hero 切门户、`?preview=1` 来源校验返回闭环、手机模拟框改为 `calc(100% - 24px)` 防折行裁切；`site/style.css` 补 `.back-pill` 减少动画保护；
  3. 2026-12-21 完成零背景只读接手终审（`c9d5cb3f`，结论`勉强`，0高/5中/10低）；低风险项已收口提交 `69ea5a9`（低-1~3/5~8/10 及低-4 文档备注；`origin` 指向 `EtherealVoyage/EtherealVoyage.git`），`build.ps1` 输出 `BUILD_EXIT_CODE=0`。
- **未完成项（紧接动作）**：
  1. 加固 `scripts/verify.mjs` 并做负例自测，收口终审 **中-2~5**（契约表达式绑定、词法级注释剥离与外链盲区、`site/` 单脚本与防反白及 10 色板、SVG 尺寸/字形/动画暂停/重复 `id`）与 **低-9**，提交后更新本账本；
  2. 请 Warren 双击 `preview/index.html` 与 `site/index.html` 实测 A1~A7（重点核对：球边白圈与 `95.5:4.5` 疏密、窄窗口顶栏折行手机框、`?preview=1` 往返与独立返回链接、减少动画按钮静止）；确认后方可标为 `已实测通过`；
  3. 拍板 **中-1**（`site/` 推 `EtherealVoyage.github.io` 方式、公开仓库目录范围、左侧 Bio/官网/置顶仓库/头像），获单次授权后合并 `main`、推送双端并核验 A8。
- **现场状态**：`feature/v2-overhaul`（收口提交 `69ea5a9`，紧随本账本提交），`main` 保持 `1288453` 未动，工作区干净，无残留临时文件或后台服务。
- **红线提醒**：未经 Warren 亲手确认严禁擅自将任何验收项标为 `已实测通过`；未经当次明确授权严禁改动/合并 `main` 分支、严禁执行 `git push` 或开启线上 GitHub Pages、严禁新装依赖包。
