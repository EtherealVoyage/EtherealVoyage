# 进度账本与跨对话交接（EtherealVoyage v2 双层联动重构）

## 1. 四阶段施工总路线图

| 阶段 | 阶段目标与交付范围 | 当前状态 | 客观证据（提交号 / 验证结果） |
| --- | --- | --- | --- |
| Phase 1 | 立规建档与新分支基线：切出 `feature/v2-overhaul`，完成完整档五份 MD 文档落地、钩子字数阈值升级、现有构建冒烟测试与零背景子代理方案/文档核查 | 已自测 | `cd57961`；`pre-commit` 钩子放行，`scripts/build.ps1` 冒烟 `BUILD_EXIT_CODE=0`，零背景子代理独立审查 6 项细节意见已全部闭环 |
| Phase 2 | GitHub 整版纯黑主页重构：确认授权后安装本地离线转曲开发包（`opentype.js` + 开源几何字体），重构 `config.json`、`render.mjs`、`verify.mjs`，产出转曲固化的自漫游 3D 发光粒子球 `hero-wide/narrow.svg` 与 `bento-wide/narrow.svg` 及新 `README.md` | 未做 | 待 Phase 1 经 Warren 确认后推进 |
| Phase 3 | 全屏 20 万粒子交互门户与双模预览台：在 `site/` 实现原生 WebGL2 GPGPU 粒子球（球面 Curl-Noise 自漫游 + 鼠标风吹/旋涡/拉丝/弹簧回弹 + 移动端 6.5 万粒子降级 + 2D Canvas 兜底），升级 `preview/index.html` 双模实景工作台并纳入 `build.ps1` 统一校验 | 未做 | 待 Phase 2 闭环后推进 |
| Phase 4 | 接手测试、终审、实测与授权上线：执行完整档零背景接手测试并交付最终审查提示词；由 Warren 按 `docs/acceptance.md` 亲手实测本地双端；获明确授权后更新线上 `EtherealVoyage` 主页、发布 `etherealvoyage.github.io` 并配套完善 GitHub 左侧资料栏与置顶仓库 | 未做 | 待 Phase 3 闭环后推进 |

## 2. 实测验收项状态（对应 `docs/acceptance.md`）
（严格使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项简称 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | GitHub 主页整版体量与模块结构 | 未做 | 待 Phase 2 & Phase 3 预览台落地 |
| A2 | 主页 3D 粒子球自漫游质感 | 未做 | 待 Phase 2 渲染落地 |
| A3 | 固化设计字体与英文文案准确 | 未做 | 待 Phase 2 离线转曲落地 |
| A4 | GitHub 深/浅背景与手机窄屏适配 | 未做 | 待 Phase 2 宽窄双版 SVG 落地 |
| A5 | 全屏门户 20 万粒子静置与鼠标风吹手感 | 未做 | 待 Phase 3 `site/` WebGL2 落地 |
| A6 | 交互门户窄屏降级与后台休眠保护 | 未做 | 待 Phase 3 `site/` 自适应与休眠逻辑落地 |
| A7 | 唯一脚本构建与安全体积硬校验 | 未做 | Phase 1 保持旧基线冒烟 `BUILD_EXIT_CODE=0`；v2 新规则待 Phase 2~3 扩展 |
| A8 | 线上双端发布与一键跳转闭环 | 未做 | 待 Phase 4 Warren 实测并单次授权 `ALLOW_PROFILE_PUSH=1` 后执行 |

## 3. 历史基线归档摘要
- **v1 试验版封存基线**：线上 `main` 与 `origin/main` 当前停留在 `1288453`（单张 `900×340` `ocean-horizon` 海浪小卡片试验版），源码中文备注整改封存于 `feature/initial-profile` 分支 `dc3ffcb`（含 `b2d25c0` 备注提交与 `858c6c1` 禁区记录）。2026-12-17 Warren 拍板推翻 v1 单卡设计，启动本 v2 双层联动全面重构；v1 踩坑禁令已完整迁入 `docs/decisions.md` 第 2 节。

## 4. 交接段（供新对话或下一阶段直接接手）
- **当前目标**：待 Warren 过目 Phase 1 建档成果并点头放行后，推进 Phase 2（GitHub 整版纯黑主页重构：离线字体转曲 + 自漫游 3D 发光粒子球 SVG + Bento 双舱 SVG）。
- **已验证成果**：Phase 1 已于 `cd57961` 闭环自测——已完成 `equaldcdn.com` 首屏 20 万粒子 GPGPU 三层球体拆解，落盘完整档五份规范文档（`AGENTS.md`、`docs/requirements.md`、`docs/acceptance.md`、`docs/decisions.md`、`docs/progress.md`）与 `scripts/hooks/pre-commit.py` 阈值升级，通过 `scripts/build.ps1` 冒烟（`BUILD_EXIT_CODE=0`）并闭环零背景子代理独立审查的全部 6 条防踩坑建议。
- **未完成项（下一步紧接动作）**：
  1. 待 Warren 过目确认 Phase 1 文档并确认进入 Phase 2 后，在项目根目录初始化 `package.json` 并安装已申报的本地离线转曲开发依赖（`opentype.js` 与含静态 `.woff`/`.ttf` 的开源几何无衬线字体包）；
  2. 按 `docs/requirements.md` 与 `docs/decisions.md` 重构 `data/config.json`、`scripts/render.mjs`、`scripts/verify.mjs`（顺手清理 `render.mjs` 旧海浪未用字段 `label` 与 `verify.mjs` 未用导入 `join`，补齐 `<style>` 内 `url(http...)` / `@import` 外链拦截，并改为按 `hero`/`bento` 分画幅校验无障碍语义文案），生成 `hero-wide/narrow.svg` 与 `bento-wide/narrow.svg` 并跑通 `pwsh -File scripts/build.ps1`；
  3. 紧接着推进 Phase 3（`site/` 原生 WebGL2 20 万粒子交互门户 + `preview/index.html` 双模实景工作台）。
- **现场状态**：当前分支为 `feature/v2-overhaul`（基于 `dc3ffcb` 切出，Phase 1 文档提交于 `cd57961`），`main` 分支保持在 `1288453` 未动，尚未安装任何 npm 包，无常驻后台进程。
- **Warren 已授权范围与红线提醒**：Warren 已于 2026-12-17 批准 v2 总体规划并要求先完成文档建档工作；进入 Phase 2 实际执行 `npm install` 前须确认 Warren 已点头放行阶段 2，任何触碰 `main` 分支或对外 `git push` 操作须在 Phase 4 本地实测通过后单独请示。
