# 进度账本与关键决定（EtherealVoyage GitHub Profile）

## 1. 验收项状态
（仅使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | 视觉选型与定稿单卡核对 | 已实测通过 | `7b56cbe` 挑款后 Warren 拍板 `ocean-horizon`；`3f2f492` 收敛单卡验收页直连正式产物 |
| A2 | 排版与文案准确 | 已自测 | `3f2f492` / `1288453`；无 `— C. G. Jung` 落款，`verify.mjs` 与独立终审核验纯英文署名及 Slogan 准确 |
| A3 | GitHub 深/浅背景兼容 | 已自测 | `3f2f492`；固定深黑圆角卡片 + 极细描边，预览页支持深/浅背景核对 |
| A4 | 窄屏移动端适配 | 已自测 | `3f2f492`；正式产物保留 `hero-wide.svg`（900px）与 `hero-narrow.svg`（420px），零裁切 |
| A5 | 自动化构建与安全校验 | 已自测 | `1288453`；`pwsh -File scripts/build.ps1` 输出 `BUILD_EXIT_CODE=0`，宽版 `80.85 KB`（629 点）/ 窄版 `48.92 KB`（347 点），无 `<script>`/外链，独立只读终审零阻塞通过 |
| A6 | GitHub 线上实测 | 进行中 | `1288453` 已并入 `main` 并推至 `origin/main`；2026-12-17 Warren 确认在 GitHub 主页已看到动画，同时明确本版仅作试验并非最终成品，至此停止继续验收并收尾封存 |

## 2. 关键技术决定与踩坑记录（试验期结论归档）
- **2026-12-15 · 放弃 `lowlighter/metrics` 与定时重绘**：停更于 2023-12-18 且依赖重型 Docker/Puppeteer；改用本地静态自绘 SVG + 原生 CSS 动画，零成本、零维护。
- **2026-12-15 · 零 npm 依赖起步**：基于 Node.js v24.13.1 标准库与现代无衬线系统字体栈；`opentype.js` 始终未安装。
- **2026-12-15 · 忽略个人通用手册**：`.gitignore` 排除 `project-playbook.md`，避免进入公开仓库。
- **2026-12-15 · 双波干涉粒子海数学模型**：静态基准面设为平整 3D 透视平面（`worldY = 0`），通过三层节点嵌套纯正弦动画与 10 级景深振幅、40 档相位步进驱动 100% 动态峰谷流转与明暗缩放。
- **2026-12-15 · 【已证伪，v2 禁止重踩】两类动画错路**：① 用 4 个 `linear` 关键帧模拟椭圆轨道 + 硬切 3 层景深振幅（`3e48dc8`），点阵会走出菱形折角且层间出现撕裂断层；② 把约 `90px` 落差的山峰山谷与大小明暗写死在静态初始坐标里，动画只做几像素微振（`d77ba45`、`17d9061`），导致“高的永远高、低的永远低”，像假山原地抖动而非海浪推进。后续动效须保持静态基准平齐，或先对标成熟开源数学模型再动手。
- **2026-12-15/17 · GitHub 主页沙箱与激活经验**：README 沙箱禁用 JS 与鼠标事件（鼠标跟随波纹需另建 GitHub Pages `etherealvoyage.github.io`）；此外空库首次直推 `main` 后主页未立即挂载 README，需在仓库主页点 `Share to profile` 或切换一次 `Private -> Public` 触发索引（2026-12-17 已确认线上生效）。
- **2026-12-17 · v1 试验版收尾结论**：`ocean-horizon` 单卡在真实 GitHub 主页中体量过小（仅 `900×340` 一小块）且缺完整版式与定制字体。Warren 明确该版仅作技术试验收尾，真正想要的成品将由新对话另行设计与重做。
- **2026-12-17 · 全量源码备注整改（`b2d25c0`）**：对 6 个手写源码文件完成中文备注整改（补齐 `render.mjs` 禁区与三层嵌套原因、各脚本隐含前提及 `preview/index.html` 交互/耦合约定，清理表面废话注释）；零逻辑变更，`build.ps1` 验证 `BUILD_EXIT_CODE=0`，独立只读审查通过。

## 3. 试验版收尾与后续新对话起步建议
- **本版收尾结论**：v1 试验版链路（配置驱动生成 + SVG 安全体积校验 + `EtherealVoyage/EtherealVoyage` 同名库线上展示）已完整跑通并在此收尾封存。
- **后续新对话建议动作**：
  1. 重新与 Warren 对齐真正想要的成品体量、视觉结构与信息内容（如 Bento 多格主页、固化设计字体 `opentype.js`、项目/简介卡片或联动独立 GitHub Pages 网页），同步重写 `docs/requirements.md`（勿受限于 v1 的“只做单卡”旧边界）；
  2. 基于 `feature/initial-profile` 最新基线（含 `858c6c1` 禁区记录与 `b2d25c0` 源码备注）或经授权同步 `main` 后新开 `feature/<new-name>` 分支推进，成品验收后再按红灯规则请示合并 `main` 并以 `ALLOW_PROFILE_PUSH=1` 推送替换线上试验版；
  3. 顺手可改进的 P2 小项：`scripts/verify.mjs` 存在未用导入 `join` 及 `<style>` 内 `url(http...)` 待补查；`scripts/render.mjs` 存在未用字段 `label`。

## 4. 交接段（供新对话直接接手）
- **当前状态**：v1 试验版已收尾归档；线上 `https://github.com/EtherealVoyage` 当前展示着试验版 `1288453`。
- **已验证基线**：代码与产物发布于 `1288453`（本地 `main` 与 `origin/main` 均同步在 `1288453`），源码备注整改于 `feature/initial-profile` 提交为 `b2d25c0`；`pwsh -File scripts/build.ps1` 验证通过，独立终审与备注审查均零阻塞。
- **仓库与分支现场**：当前位于 `feature/initial-profile` 分支（含 `b2d25c0` 与本次台账更新），`origin` 指向 `https://github.com/EtherealVoyage/EtherealVoyage.git`，`main` 分支未被擅自修改，无后台进程或运行中子代理，零已安装 npm 包。
- **红灯边界提醒**：任何新页面文案/模块增减、安装 npm 包、修改或合并 `main`、执行 `git push` 均须提前向 Warren 请示确认。
