# 进度账本与关键决定（EtherealVoyage GitHub Profile）

## 1. 验收项状态
（仅使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | 3 版动态小样对比挑款 | 已自测 | 提交 `d77ba45`；已生成 `ribbon` / `ocean` / `contour` 宽窄双版共 6 张小样及 `preview/index.html`，待 Warren 浏览器挑款 |
| A2 | 排版与文案准确 | 已自测 | 提交 `d77ba45`；`verify.mjs` 核验署名 `EtherealVoyage` 与完整 Slogan 存在，采用左对齐非居中排布 |
| A3 | GitHub 深/浅背景兼容 | 已自测 | 提交 `d77ba45`；卡片固定深黑圆角 + `1px` 细描边，`preview/index.html` 支持深/浅背景切换对比 |
| A4 | 窄屏移动端适配 | 已自测 | 提交 `d77ba45`；已生成 `420px` 窄版 SVG 并在 `README.md` 配好 `<picture media="(max-width: 600px)">` |
| A5 | 自动化构建与安全校验 | 已自测 | 提交 `933d0ec`、`d77ba45`；`pwsh -File scripts/build.ps1` 输出 `BUILD_EXIT_CODE=0`，8 张 SVG 体积 `19.48~61.99 KB`，无 `<script>`/外链；`pre-commit` 与 `pre-push` 钩子已实测拦截与放行 |
| A6 | GitHub 线上实测 | 未做 | 待 Warren 挑款定稿并明确授权推送后实测 |

## 2. 关键技术决定与环境踩坑（合并轻量档）
- **2026-12-15 · 放弃 `lowlighter/metrics` 与定时重绘**：核查源码与提交记录确认其停更于 2023-12-18 且依赖重型 Docker/Puppeteer；同时本项目不展示仓库统计数据，采用纯静态自绘 SVG + 原生 CSS 动画实现零成本、零维护。
- **2026-12-15 · 零 npm 依赖起步**：第一阶段仅使用本机 Node.js v24.13.1 标准库生成 SVG，采用现代无衬线字体栈；若 Warren 挑款后希望跨系统像素级锁定字形，再申请批准安装 `opentype.js`。
- **2026-12-15 · 忽略个人通用手册**：将 `project-playbook.md` 加入 `.gitignore`，避免个人通用手册误提交进公开 GitHub Profile 仓库。
- **2026-12-15 · 确定性点阵生成**：`scripts/render.mjs` 采用固定哈希函数 `hash2d` 替代随机 `Math.random()`，确保重复构建不会产生无意义的 Git 差异抖动。

## 3. 当前进展与下一步
- 当前进展：阶段 1（仓库基建、文档骨架、Git 钩子、唯一构建脚本）与阶段 2（3 版动态点阵 SVG 小样 + 本地浏览器对比预览页）均已完成并自测通过。
- 下一步：等待 Warren 在浏览器打开 `preview/index.html` 挑款并提出微调意见；定稿后清理预览临时图、开启独立零背景子代理审查，并在 Warren 授权后推送至 GitHub。

## 4. 交接段（换窗覆盖更新）
- 当前目标：等待 Warren 对 3 版动态点阵小样（`ribbon` / `ocean` / `contour`）拍板选型与微调，随后进入阶段 3 定稿审查。
- 已验证成果：基线提交 `0949a9f`、护栏与构建脚本 `933d0ec`、3 版动态点阵小样与预览页 `d77ba45`；`pwsh -File scripts/build.ps1` 退出码 `0`。
- 现场状态：分支 `feature/initial-profile`，工作树干净，无后台运行进程。
- Warren 已授权范围：已完成已批准的阶段 1 与阶段 2；未授权安装 npm 包，未授权任何 `git push`。
