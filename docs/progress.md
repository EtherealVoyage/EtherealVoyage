# 进度账本与关键决定（EtherealVoyage GitHub Profile）

## 1. 验收项状态
（仅使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | 视觉选型与水波动效测试 | 已实测通过 | Warren 在浏览器实测提交 `7b56cbe` 的三款双波干涉方案后，正式拍板选定**方案 3（`ocean-horizon` · 深海慢镜宽幅巨浪）** |
| A2 | 排版与文案准确 | 已自测 | 提交 `7b56cbe`；全部版本无 `— C. G. Jung` 落款，`verify.mjs` 与独立只读审查核验署名及完整 Slogan 存在 |
| A3 | GitHub 深/浅背景兼容 | 已自测 | 提交 `7b56cbe`；固定深黑圆角卡片 + 极细描边，支持预览页切换深/浅背景核对 |
| A4 | 窄屏移动端适配 | 已自测 | 提交 `7b56cbe`；同步输出 `420px` 窄版 SVG 且极端波峰波谷均零裁切 |
| A5 | 自动化构建与安全校验 | 已自测 | 提交 `7b56cbe`；`pwsh -File scripts/build.ps1` 输出 `BUILD_EXIT_CODE=0`，8 张 SVG 体积 `46.85~81.15 KB`（点阵 `330~631` 点），无 `<script>`/外链，独立只读审查零阻塞通过 |
| A6 | GitHub 线上实测 | 未做 | 待 Warren 定稿并授权推送后实测 |

## 2. 关键技术决定与环境踩坑（合并轻量档）
- **2026-12-15 · 放弃 `lowlighter/metrics` 与定时重绘**：核查确认其停更于 2023-12-18 且依赖重型 Docker/Puppeteer；本项目采用纯静态自绘 SVG + 原生 CSS 动画实现零成本、零维护。
- **2026-12-15 · 零 npm 依赖起步**：使用本机 Node.js v24.13.1 标准库与现代无衬线字体栈；是否安装 `opentype.js` 固化字形留待后续确认。
- **2026-12-15 · 忽略个人通用手册**：将 `project-playbook.md` 加入 `.gitignore`，防止误入公开仓库。
- **2026-12-15 · 水波动效根因突破（零静态假山 + 双波干涉）**：前几版（`d77ba45`、`3e48dc8`、`17d9061`）把约 `90px` 落差的静态 3D 山峰山谷和大小明暗直接焊死在初始点位上，只叠加数像素微振，导致“高的永远高、低的永远低”。提交 `7b56cbe` 检索并复刻了 Three.js `webgl_points_waves` 与 Framer 粒子丝带模板的数学原理：静态基准面彻底归零为平整 3D 透视海平面（`worldY = 0`），通过外层平移定位 + 中层主波与内层交叉次波嵌套纯正弦动画（`40×40=1600` 种二维干涉相位 + 10 级平滑透视振幅），使每个粒子都在 `73~91px` 峰谷落差间完整反转，并随波峰实时放大 `2.6~3.1 倍`、提亮 `3.6~4.6 倍`。
- **2026-12-15 · 鼠标跟随互动技术边界**：Framer Strand 模板的鼠标波纹互动依赖 WebGL/Three.js 与鼠标事件；GitHub 主页 `README.md` 通过 `<img>` 沙箱渲染 SVG，彻底禁止 JS 且接收不到鼠标坐标，因此 README 内无法实现鼠标跟随。若需该效果，必须另建免费 GitHub Pages 独立网页（`etherealvoyage.github.io`）并由 README 卡片点击跳转。

## 3. 当前进展与下一步
- 当前进展：Warren 已在浏览器实测确认采用**方案 3（`ocean-horizon` · 深海慢镜宽幅巨浪）**（当前 `data/config.json` 仍停留在挑款状态 `activeVariant: "ocean-silk"`、`generatePreviewVariants: true`）。
- 下一步（新对话收尾定稿流程）：
  1. 切换 `data/config.json` 为 `activeVariant: "ocean-horizon"` 且 `generatePreviewVariants: false`，清理临时预览小样，仅输出正式产物 `assets/hero-wide.svg` 与 `assets/hero-narrow.svg`（也可在 `scripts/render.mjs` 精简未选中的临时预设或保留配置干净结构）；
  2. 将 `preview/index.html` 更新为正式定稿单卡验收页（直接指向 `../assets/hero-wide.svg` 与 `../assets/hero-narrow.svg`，保留 GitHub 深/浅色底与宽/窄屏切换）；
  3. 同步更新 `docs/requirements.md` 定稿记录，运行 `pwsh -File scripts/build.ps1`（`BUILD_EXIT_CODE=0`）并做零背景只读子代理终审，提交至 `feature/initial-profile`；
  4. 向 Warren 汇报定稿结果，并按红灯护栏逐项请示：① 字体保持当前零依赖系统无衬线栈还是申请安装 `opentype.js` 固化轮廓；② 授权合并 `main` 并配置/推送至 GitHub 同名仓库 `EtherealVoyage/EtherealVoyage` 完成 `A6` 线上实测；③ 上线后再决定是否另建 `etherealvoyage.github.io` 鼠标互动独立页。

## 4. 交接段（换窗覆盖更新）
- 当前目标：按 Warren 拍板的**方案 3（`ocean-horizon` · 深海慢镜宽幅巨浪）**完成正式定稿收敛、清理挑款临时小样、通过终审校验，并引导完成上线前红灯确认与 GitHub 主页部署。
- 已验证成果：基线 `0949a9f`、护栏与构建 `933d0ec`、双波干涉粒子海浪三款对照 `7b56cbe`（Warren 已实测选定 `ocean-horizon`）；`pwsh -File scripts/build.ps1` 输出 `BUILD_EXIT_CODE=0`；独立只读审查零阻塞通过。
- 现场状态：分支 `feature/initial-profile`，工作树干净，尚未配置 `git remote`，无后台运行进程。
- Warren 已授权范围：已确认采用方案 3（`ocean-horizon`），授权在 `feature/initial-profile` 分支内完成定稿配置切换、预览页收敛、渲染校验与文档更新；**未授权**安装任何 npm 包，**未授权**在未请示前改动 `main` 分支或执行 `git push`。
- 现场状态：分支 `feature/initial-profile`，工作树干净，无后台运行进程。
- Warren 已授权范围：仅授权在 `feature/initial-profile` 分支内迭代本地渲染脚本、配置与预览页；**未授权**安装任何 npm 包，**未授权**改动 `main` 分支或执行任何 `git push`。
