# 进度账本与跨对话交接（EtherealVoyage v2 双层联动重构）

## 1. 四阶段施工总路线图

| 阶段 | 阶段目标与交付范围 | 当前状态 | 客观证据（提交号 / 验证结果） |
| --- | --- | --- | --- |
| Phase 1 | 立规建档与新分支基线：切出 `feature/v2-overhaul`，完成完整档五份 MD 文档落地、钩子字数阈值升级、现有构建冒烟测试与零背景子代理方案/文档核查 | 已自测 | `cd57961`（账本补记 `5c42964`）；`pre-commit` 钩子放行，`scripts/build.ps1` 冒烟 `BUILD_EXIT_CODE=0`，零背景子代理审查 6 项意见已闭环 |
| Phase 2 | GitHub 整版纯黑主页重构：按单次授权在本地安装 `opentype.js` + `@fontsource/inter`（静态 `.woff`），重构 `config.json`、`render.mjs`、`verify.mjs` 与 `preview/index.html`，产出离线转曲的 3D 自漫游发光粒子球 `hero-wide/narrow.svg`、`bento-wide/narrow.svg` 及新 `README.md` | 已自测 | `47dcc53`；`scripts/build.ps1` 返回 `BUILD_EXIT_CODE=0`（`hero-wide` 171.86 KB / 1160 点、`hero-narrow` 111.92 KB / 670 点、`bento-wide` 44.27 KB、`bento-narrow` 44.00 KB，零 `<text>` 零外链）；`labs.items` 0/1/2/3/6 边界实测通过；零背景只读子代理审查 3 中 + 4 低共 7 项建议全部闭环并重跑通过 |
| Phase 3 | 全屏 20 万粒子交互门户与双模预览台：在 `site/` 实现原生 WebGL2 GPGPU 粒子球（球面 Curl-Noise 自漫游 + 鼠标风吹/旋涡/拉丝/弹簧回弹 + 移动端 6.5 万粒子降级 + 2D Canvas 兜底），升级 `preview/index.html` 双模实景工作台并纳入 `build.ps1` 统一校验 | 未做 | 待 Phase 2 经 Warren 审阅后推进 |
| Phase 4 | 接手测试、终审、实测与授权上线：执行完整档零背景接手测试并交付最终审查提示词；由 Warren 按 `docs/acceptance.md` 亲手实测本地双端；获明确授权后更新线上 `EtherealVoyage` 主页、发布 `etherealvoyage.github.io` 并配套完善 GitHub 左侧资料栏与置顶仓库 | 未做 | 待 Phase 3 闭环后推进 |

## 2. 实测验收项状态（对应 `docs/acceptance.md`）
（严格使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项简称 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | GitHub 主页整版体量与模块结构 | 进行中 | `47dcc53` 已落地上下两幅纯黑画幅及 `preview/index.html` 整版预览；待 Phase 3 补充 GitHub 左侧资料栏比例模拟与双模切换 |
| A2 | 主页 3D 粒子球自漫游质感 | 已自测 | `47dcc53`；对标 D2 三层结构（外球壳 + 内芯 + 菲涅尔边缘高光环 + 星云辉光 + textShield），`11.4s × 7.9s` 正弦缓动与负延迟首帧，宽 1160 / 窄 670 点；待 Warren 本地实测 |
| A3 | 固化设计字体与英文文案准确 | 已自测 | `47dcc53`；`opentype.js` 离线转曲 Inter `.woff` 为 `<defs>` 去重 `<path>` 并补齐 `↗` 矢量轮廓（零 `<text>`），英文文案逐字对齐；待 Warren 实测 |
| A4 | GitHub 深/浅背景与手机窄屏适配 | 已自测 | `47dcc53`；`README.md` 双 `<picture>` 配备 `max-width: 600px`，`preview/index.html` 支持深/浅背景与 900px/420px 同步切换；待 Warren 实测 |
| A5 | 全屏门户 20 万粒子静置与鼠标风吹手感 | 未做 | 待 Phase 3 `site/` WebGL2 落地 |
| A6 | 交互门户窄屏降级与后台休眠保护 | 未做 | 待 Phase 3 `site/` 自适应与休眠逻辑落地 |
| A7 | 唯一脚本构建与安全体积硬校验 | 进行中 | `47dcc53` 已升级 `verify.mjs`（200 KB 上限、4 张必需 SVG、`<style>` 外链、`hero/bento` 分画幅语义与粒子预算、`README` 结构与 6 项上限校验，`BUILD_EXIT_CODE=0`）；待 Phase 3 扩展 `site/` 校验 |
| A8 | 线上双端发布与一键跳转闭环 | 未做 | 待 Phase 4 Warren 实测并单次授权 `ALLOW_PROFILE_PUSH=1` 后执行 |

## 3. 历史基线归档摘要
- **v1 试验版封存基线**：线上 `main` 与 `origin/main` 当前停留在 `1288453`（单张 `900×340` `ocean-horizon` 海浪小卡片试验版），源码中文备注整改封存于 `feature/initial-profile` 分支 `dc3ffcb`（含 `b2d25c0` 备注提交与 `858c6c1` 禁区记录）。2026-12-17 Warren 拍板推翻 v1 单卡设计，启动本 v2 双层联动全面重构；v1 踩坑禁令已完整迁入 `docs/decisions.md` 第 2 节。

## 4. 交接段（供新对话或下一阶段直接接手）
- **当前目标**：Phase 2 已全部自测并提交闭环；待 Warren 双击 `preview/index.html` 审阅整版主页效果并放行后，直接进入 **Phase 3（`site/` 全屏 20 万粒子 WebGL2 交互门户 + 双模预览工作台）**。
- **已验证成果**：Phase 2 已提交于 `47dcc53`——已按单次授权初始化 `package.json`（`"private": true`）并安装 `opentype.js` 与 `@fontsource/inter`；重构 `data/config.json`、`scripts/render.mjs`、`scripts/verify.mjs` 与 `preview/index.html`；离线生成 4 张纯黑矢量转曲 SVG（宽/窄 Hero 含三层 3D 自漫游发光粒子球，宽/窄 Bento 支持 0/1/2/3~6 项动态延展与超长词防御）及双 `<picture>` `README.md`；`pwsh -File scripts/build.ps1` 输出 `BUILD_EXIT_CODE=0`，零背景只读子代理独立审查的 3 项中优先级与 4 项低优先级建议已逐条修复并重跑验证。
- **未完成项（下一步紧接动作）**：
  1. 在 `site/` 下零打包实现原生 WebGL2 乒乓浮点帧缓冲 3D 粒子球门户（`index.html` + `style.css` + `sphere.js`，传统 `<script defer>` 免服务器双击运行；桌面 200,704 粒子 / 窄屏或触屏 65,536 粒子动态切档；Pointer Events 鼠标风吹/旋涡/拉丝/回弹；`prefers-reduced-motion`、`document.hidden` 后台休眠及 `?fallback=canvas` / 无浮点缓冲时的 2D Canvas 自动回退）；
  2. 升级 `preview/index.html` 为双模实景工作台（含真实 GitHub 左侧资料栏比例模拟，点击 Hero 直接切入本地交互门户标签页）；
  3. 扩展 `scripts/verify.mjs` 与 `scripts/build.ps1` 将 `site/` 结构与禁区纳入统一校验，并执行 Phase 3 零背景只读审查。
- **现场状态**：当前分支为 `feature/v2-overhaul`（Phase 2 代码提交于 `47dcc53`，紧随本账本提交），`main` 分支保持在 `1288453` 未动，本地 `node_modules/` 仅含授权的 `opentype.js` 与 `@fontsource/inter`，工作区无残留临时文件或后台进程。
- **红线提醒**：Phase 3 `site/` 采用原生 WebGL2 零打包方案，无需再装任何新依赖包（如遇意外须先停下请示）；任何触碰 `main` 分支或对外 `git push` 操作仍须留待 Phase 4 本地实测通过并获 Warren 单独授权后执行。
