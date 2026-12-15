# 需求与验收清单（EtherealVoyage GitHub Profile）

## 1. 核心意图（Why）
为 GitHub 账号 [`EtherealVoyage`](https://github.com/EtherealVoyage) 打造一个极简、高级、有留白、带科技感/海浪感动态点阵的个人主页门面。当前手头无主打开源项目，因此主页重心不放在项目罗列或数据统计上，而是用统一的本地自绘动态 SVG 呈现耐看的个人气质，并在底层配置预留未来扩展作品展示的开关。

## 2. Warren 已确认的产品决定（2026-12-15）
- **视觉气质**：极简高级、大面积留白、现代几何无衬线字体，背景采用点阵/半色调（halftone）光影图案或漂浮点阵海浪动效；拒绝花哨、低质感霓虹或徽章堆砌。
- **页面文案**：
  - 署名：`EtherealVoyage`
  - Slogan：`The privilege of a lifetime is to become who you truly are.`
  - 语言：纯英文，不加中文。
  - 排布：Slogan **不居中**，采用非对称留白构图；不加右下角哲学家落款（2026-12-15 Warren 确认去掉 `— C. G. Jung`）。
- **已选定视觉形态（2026-12-15 Warren 拍板）**：采用**方案 B（漂浮 3D 点阵海浪）**，动效需呈现真实行进水波的涌动感（而非机械固态上下起伏），先测试三档动效幅度（`B1 轻柔潮汐` / `B2 真实涌浪` / `B3 双波交错`）后再定稿。
- **深浅色表现**：始终保持深黑圆角卡片（无论访客使用 GitHub 深色模式还是浅色模式，均保持暗黑高级氛围）。
- **多端适配**：提供桌面宽版（`900px` 宽）与移动窄版（`420px` 宽），通过 `<picture>` 响应式切换。
- **动态与运维**：纯 SVG 原生 CSS `@keyframes` 动效，不配置 GitHub Actions 定时重绘，零服务器、零费用、零 Token 持续消耗。
- **字体起步方案**：第一阶段零 npm 依赖（现代无衬线系统字体栈），待浏览器挑款后由 Warren 决定是否申请安装 `opentype.js` 固化字形轮廓。
- **扩展性**：`data/config.json` 预留 `works` 数组与 `enabled: false` 开关，未来启用即可生成同风格作品区。

## 3. 明确不做的事
- 不加个人名片卡、兴趣聚焦卡、技术栈徽章墙、GitHub 统计卡片、贡献热力图、照片墙。
- 不配置 GitHub Actions 定时刷新任务。
- 生成的 SVG 不含 `<script>`、事件处理器或任何外部网络图片/字体外链。

## 4. 可见边界与量化指标
- 单张 SVG 点阵元素数量控制在约 300~900 个精密点（兼顾细腻度与浏览器流畅度）。
- 单张 SVG 文件体积严格小于 `150 KB`（理想范围 `30~80 KB`）。
- 桌面宽版卡片宽度 `900px`、移动窄版卡片宽度 `420px`，圆角与微弱描边在 GitHub 深色底（`#0d1117`）与浅色底（`#ffffff`）上均清晰自然。

## 5. 实测验收清单（Lightweight Tier 合并）
| 编号 | 验收项 | 具体操作 | 预期可见结果 |
| --- | --- | --- | --- |
| A1 | 3 版动态小样对比挑款 | 浏览器打开 `preview/index.html` | 可同时查看 3 版不同点阵构图（斜向流光 / 3D 点阵海浪 / 静谧潮汐地形），动画平滑无卡顿 |
| A2 | 排版与文案准确 | 核对画面上的署名与 Slogan | 署名准确为 `EtherealVoyage`，Slogan 为 `The privilege of a lifetime is to become who you truly are.`，纯英文，Slogan 非居中排布且无裁切 |
| A3 | GitHub 深/浅背景兼容 | 在 `preview/index.html` 切换模拟深色与浅色背景 | 两种背景下卡片均为深黑圆角卡片，边缘细腻不突兀，留白比例协调 |
| A4 | 窄屏移动端适配 | 在 `preview/index.html` 切换移动端窄屏预览 | 窄版 SVG 自动生效，文字清晰可读、无重叠溢出 |
| A5 | 自动化构建与安全校验 | 运行 `pwsh -File scripts/build.ps1` | 最后一行输出 `BUILD_EXIT_CODE=0`，SVG 无 `<script>`/外链、单文件 < 150 KB、`README.md` 路径与产物一致 |
| A6 | GitHub 线上实测（授权推送后） | 访问 `https://github.com/EtherealVoyage`（电脑与手机） | 主页正常展示动态深黑点阵卡片，无裂图、无排版异常 |
