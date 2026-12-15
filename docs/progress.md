# 进度账本与关键决定（EtherealVoyage GitHub Profile）

## 1. 验收项状态
（仅使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | 视觉选型与定稿单卡核对 | 已实测通过 | `7b56cbe` 三款挑款后 Warren 拍板**方案 3（`ocean-horizon`）**；`3f2f492` 已收敛 `preview/index.html` 单卡验收页直连正式产物待最终复核 |
| A2 | 排版与文案准确 | 已自测 | `3f2f492`；无 `— C. G. Jung` 落款，`verify.mjs` 与独立只读终审核验署名及纯英文 Slogan 完整准确 |
| A3 | GitHub 深/浅背景兼容 | 已自测 | `3f2f492`；固定深黑圆角卡片 + 极细描边，定稿单卡页支持切换 GitHub 深/浅色背景核对 |
| A4 | 窄屏移动端适配 | 已自测 | `3f2f492`；正式产物仅保留 `hero-wide.svg`（900px）与 `hero-narrow.svg`（420px），零裁切 |
| A5 | 自动化构建与安全校验 | 已自测 | `3f2f492`；`pwsh -File scripts/build.ps1` 输出 `BUILD_EXIT_CODE=0`，`assets/` 仅 2 张 SVG（宽版 `80.85 KB` / `629` 海浪点、窄版 `48.92 KB` / `347` 海浪点），无 `<script>`/外链，独立只读终审零阻塞通过 |
| A6 | GitHub 线上实测 | 未做 | 待 Warren 核对定稿页、拍板字体与授权创建远程/合并 `main`/推送后实测 |

## 2. 关键技术决定与环境踩坑（合并轻量档）
- **2026-12-15 · 放弃 `lowlighter/metrics` 与定时重绘**：核查确认其停更于 2023-12-18 且依赖重型 Docker/Puppeteer；本项目采用纯静态自绘 SVG + 原生 CSS 动画实现零成本、零维护。
- **2026-12-15 · 零 npm 依赖起步**：使用本机 Node.js v24.13.1 标准库与现代无衬线字体栈；是否安装 `opentype.js` 固化字形留待上线前确认。
- **2026-12-15 · 忽略个人通用手册**：将 `project-playbook.md` 加入 `.gitignore`，防止误入公开仓库。
- **2026-12-15 · 水波动效根因突破（零静态假山 + 双波干涉）**：复刻 Three.js `webgl_points_waves` 与 Framer 粒子丝带数学原理，静态基准面彻底归零为平整 3D 透视海平面（`worldY = 0`），通过三层节点嵌套纯正弦动画与 10 级景深透视振幅实现双波干涉，使每个粒子随波峰实时放大与提亮。
- **2026-12-15 · 鼠标跟随互动技术边界**：GitHub README 沙箱禁用 JS 与鼠标事件；若需鼠标互动需另建独立 GitHub Pages（`etherealvoyage.github.io`）并由卡片点击跳转。
- **2026-12-15 · 定稿收敛（`3f2f492`）**：`data/config.json` 切换为 `activeVariant: "ocean-horizon"`、`generatePreviewVariants: false`（保留 `works` 开关），精简 `scripts/render.mjs` 临时比较预设，清理全部 6 张 `preview-*` 临时 SVG，并将 `preview/index.html` 收敛为正式单卡验收页。

## 3. 当前进展与下一步
- 当前进展：已完成方案 3（`ocean-horizon`）本地定稿收敛与独立只读终审，在 `feature/initial-profile` 分支提交为 `3f2f492`。
- 下一步（等待 Warren 红灯确认后执行）：
  1. Warren 在浏览器打开 `preview/index.html` 做最后定稿复核；
  2. Warren 拍板字体方案（维持零依赖现代无衬线系统字体栈 vs 申请安装 `opentype.js` 固化字形）；
  3. Warren 在 GitHub 创建同名个人主页仓库 `EtherealVoyage/EtherealVoyage`（Public），并授权配置 `git remote`、合并本地 `main` 分支与推送上线；
  4. 上线后访问 `https://github.com/EtherealVoyage` 完成 `A6` 实测验收。

## 4. 交接段（换窗覆盖更新）
- 当前目标：等待 Warren 最后复核 `preview/index.html` 并拍板上线前两项红灯决定（字体方案 + 同名仓库创建与合并推送授权）。
- 已验证成果：基线 `0949a9f`、护栏 `933d0ec`、选型 `7b56cbe`、定稿收敛 `3f2f492`；`pwsh -File scripts/build.ps1` 输出 `BUILD_EXIT_CODE=0`，独立只读终审零阻塞通过。
- 现场状态：分支 `feature/initial-profile`，尚未配置 `git remote`，`main` 分支未改动，无后台运行进程。
- Warren 已授权范围：授权在 `feature/initial-profile` 内完成定稿收敛与台账提交；**未授权**安装 npm 包、改动 `main` 分支或执行 `git push`。
