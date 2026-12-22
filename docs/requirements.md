# 需求与整体效果规格（EtherealVoyage v2 双层联动重构）

## 1. 核心意图（Why）
v1 试验版仅有一张 `900 × 340` 的系统字体点阵小卡片，放在真实 GitHub 个人主页中占比单薄，且受限于 GitHub README 安全沙箱（剥离 `<script>` 与 `<canvas>`，并将 SVG 封装于 `<img>` 内屏蔽一切鼠标坐标事件），无法实现随鼠标风吹的粒子互动。

v2 彻底推翻单卡局促形态，采用**“GitHub 整版纯黑多模块主页 + `etherealvoyage.github.io` 全屏 20 万粒子交互门户”双层联动方案**：
1. 访客打开 [`github.com/EtherealVoyage`](https://github.com/EtherealVoyage) 时，第一眼看到体量饱满的两屏纯黑画廊级版面、持续自漫游的 3D 发光粒子球与像素级统一的矢量转曲设计字体；
2. 点击主页顶部的粒子球主视觉或入口胶囊，直接进入免费的 `https://etherealvoyage.github.io` 全屏交互空间，体验对标 `equaldcdn.com` 首屏的 20 万颗 3D 粒子随鼠标风吹散开、旋涡拉丝与弹簧回弹效果，全程零服务器费用、零定时任务开销。

## 2. Warren 已确认的产品决定（2026-12-17）
- **整体架构**：双层联动满血版（`github.com/EtherealVoyage` 整版纯黑多模块主页 + `etherealvoyage.github.io` 全屏 20 万粒子鼠标交互网页，均由同一仓库配置驱动并在本地统一构建校验）。
- **GitHub 主页模块组成（上下两幅无缝衔接的自绘纯黑圆角 SVG，共 4 个正式产物文件）**：
  1. **第一幅 · Hero 星体主视觉舱**（`assets/hero-wide.svg` 桌面宽版 `900 × 500`，`assets/hero-narrow.svg` 手机窄版 `420 × 440`）：纯黑深空底色（`#000000` 至 `#07090d` 微光渐变）+ 3D 自漫游发光粒子球（外层球壳点阵 + 内部纵深微粒 + 密集菲涅尔边缘高光轮廓环 + 星云柔和径向辉光）+ 矢量转曲固化的署名与英文格言 + 交互门户胶囊引导标。整幅图像在 `README.md` 中包裹超链接直达 `portalUrl`。
  2. **第二幅 · Bento 双舱组合画幅**（`assets/bento-wide.svg` 桌面宽版 `900 × 380` 左右分栏，`assets/bento-narrow.svg` 手机窄版 `420 × 520` 上下叠放）：
     - **`01 / PERSPECTIVE`（个人定位与理念舱）**：克制简短的纯英文定位与数字工艺理念。
     - **`02 / SELECTED LABS`（实验与代表作展舱）**：展示首发点亮代表作（本次 20 万粒子 GPGPU 引擎与程序化 SVG 主页架构）及 1 个暗黑微光预留待机舱位，后续增删项目仅改 `data/config.json`。
- **页面文案定稿（纯英文，存于 `data/config.json`）**：
  - 主署名：`EtherealVoyage`
  - 核心格言：`The privilege of a lifetime is to become who you truly are.`（非对称排布，不加哲学家落款）
  - 交互入口胶囊标：`INTERACTIVE PARTICLE SPACE ↗`
  - `01 / PERSPECTIVE`：标题 `Calm craft. Generative form.`，正文 `Exploring calm digital craft, generative visuals, and AI-native software architecture. Less noise, deeper signal.`
  - `02 / SELECTED LABS`：
    - 展位 1（`active: true`）：`Ethereal Particle Engine` / `200K GPGPU mouse-reactive particle sphere & zero-server procedural SVG profile.` / 状态标 `LIVE ↗`
    - 展位 2（`active: false`）：`Lab 02 // Reserved` / `Next exploration in progress.` / 状态标 `STANDBY`
- **离线字体转曲固化**：本地构建期使用 `opentype.js` 与已定稿的 `Inter` 字体（`@fontsource/inter` 静态 `.woff`），在生成 SVG 时将核心标题、署名、格言与模块编号转为 `<path>` 矢量轮廓，消除跨操作系统默认字体差异，同时保持线上 SVG 零外链。
- **全屏交互门户（`site/` -> `etherealvoyage.github.io`）核心表现**：
  - 对标 `equaldcdn.com` 首屏 `HisuperParticlePlanet` 物理与视觉模型，采用浏览器原生 WebGL2 乒乓浮点帧缓冲（GPGPU）实现，不引入重型前端打包框架。
  - **静置态（自漫游）**：三层立体球体（约 `95.5%` 外球壳 + `4.5%` 内芯 + 羽化轮廓层）在双频三维无散度切向噪声场驱动下沿球面持续流转，配侧上方虚拟光照、前后景深衰减与 `Additive` 发光叠加。
  - **交互态（鼠标风吹、触屏划动与回弹）**：统一监听 `Pointer Events`（同时支持桌面鼠标滑过与手机单指触屏划动，且忽略返回按钮区域的指针事件）。指针划过球面时，基于平滑的 3 节点轨迹与速度向量投射三维射线，在笔刷半径内施加顺风推力、外扬力与局部旋涡卷动，粒子沿屏幕速度方向拉长成流星细丝并提亮；按住鼠标左键或手指按压时风压增强；指针停下或移开后，阻尼弹簧力将粒子平滑拉回漫游球面。
  - **悬浮界面层**：四周暗角晕影（Vignette），左上角署名 `EtherealVoyage`，左下偏轴悬浮格言（`pointer-events: none` 不阻挡鼠标吹动粒子），右下角（窄屏移至左下角）提供返回 `GitHub Profile ↗` 胶囊按钮。

## 3. 可见边界、量化阈值与默认/回退行为
- **主页响应式断点**：`README.md` 的 `<picture>` 窄屏切换条件为 `max-width: 600px`（视口宽度 `<= 600px` 加载窄版 `420px` SVG，例如 `600px` 刚好加载窄版、`601px` 刚好加载宽版 `900px` SVG）。
- **交互门户粒子档位断点与动态切档**：当 `window.innerWidth <= 760` 或主指针为粗指针触屏（`pointer: coarse`）时启用移动轻载档 `256 × 256 = 65,536` 颗粒子（含 `2,048` 颗边缘轮廓粒子）；其余情况统一启用桌面满血档 `448 × 448 = 200,704` 颗粒子（含 `6,144` 颗边缘轮廓粒子）。例如精细鼠标设备窗口宽 `760px` 刚好运行 `65,536` 颗粒子，拉宽至 `761px` 则运行 `200,704` 颗粒子；浏览器窗口 `resize` 跨越 `760px` 阈值时（经防抖后）自动重建对应档位的 GPGPU 帧缓冲。
- **单张 SVG 文件体积上限**：每张正式 SVG 产物大小须 `<= 200 KB`（`204,800` 字节刚好通过 `verify.mjs` 校验，`204,801` 字节报错阻断），防止 GitHub 图片代理超时或首屏加载迟滞。
- **主页 Hero SVG 颗粒密度与路径层预算**：由旧版逐点 `<circle>` 升级为 `<path>` 零长度圆头线段（`h0` + `stroke-linecap: round` + `vector-effect: non-scaling-stroke`）批量打包，在 `<= 200 KB` 体积内消除稀疏雪花感。桌面宽版球体微粒总数控制在 `>= 10,000` 且 `<= 20,000` 颗、`<path>` 路径层数 `<= 450` 条；手机窄版微粒总数控制在 `>= 4,500` 且 `<= 10,000` 颗、`<path>` 路径层数 `<= 400` 条。
- **默认主题与状态记忆**：双端全局固定采用暗黑配色（无论访客系统为浅色还是深色模式均不反白），不设手工主题开关，不使用 `localStorage` 或 Cookie 存储访客状态。
- **作品舱数量边界、空状态与待机态**：`labs.items` 中 `active: false` 的条目渲染为低对比度暗黑待机舱并标示 `STANDBY`。若 `labs.items` 为空数组（`0` 项），渲染脚本自动生成 1 个默认待机占位舱；配置为 `1` 项时单舱舒展占满右栏；默认标准配置为 `2` 项（宽版高度 `380px` / 窄版 `520px`）；当配置 `>= 3` 项（上限 `<= 6` 项，超出 `6` 项由 `scripts/verify.mjs` 报错阻断并提示精简以保极简版面）时，Bento SVG 画布高度随条目数按比例自动向下延展，防止卡片挤压裁切。
- **减少动画、后台休眠与老旧环境回退**：
  - 访客系统开启 `prefers-reduced-motion: reduce` 时，主页 SVG 暂停在立体对称首帧，交互页仅渲染单帧静态发光粒子球而不启动动画循环；
  - 浏览器标签页切入后台（`document.hidden === true`）时，交互页立即暂停 `requestAnimationFrame` 显卡渲染，切回前台时重置时间步长平稳恢复，防止后台耗电与切回瞬移爆炸；
  - 若访客设备不支持 WebGL2、缺少 `EXT_color_buffer_float` 扩展、浮点帧缓冲不完整（`FRAMEBUFFER_COMPLETE` 检查未通过），或访问 URL 显式携带 `?fallback=canvas` 自测参数时，`site/` 自动回退至同配色的 2D Canvas 球面漫游与指针推散模式（约 `2,500` 颗粒子，按随机约 `94%` 外壳与固定 `220` 颗轮廓近似分配，且不做 `1.85` 位移限幅），不出现白屏或未捕获报错。
- **本地免服务器预览**：`site/index.html` 与 `preview/index.html` 不依赖 `fetch()` 或 `<script type="module">` 外链读取本地文件，支持直接通过 `file://` 双击打开运行；在 `preview/index.html` 本地模拟视图中点击 Hero 画幅时直接切换至本地“全屏交互门户”预览标签，避免线上门户尚未部署前跳往 404。

## 4. 明确不做的事
- 不堆砌第三方 `shields.io` 彩色塑料徽章墙、外部 GitHub 统计卡片（如 `github-readme-stats`）、贪吃蛇贡献图或个人生活照片墙。
- 不在主页额外增加未勾选的“工具/硬件配置炫耀舱”或冗长履历表。
- 不配置 GitHub Actions 定时重绘任务，不购买或依赖任何外部服务器与付费域名。
- 生成的 SVG 不包含 `<script>`、事件属性或任何外部 `http(s)://` 资源引用；`site/` 交互页不加载外部 CDN 脚本、外部统计埋点或在线字体外链。
