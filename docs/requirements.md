# 需求与整体效果规格（EtherealVoyage v3 无框深空精装）

## 1. 核心意图（Why）
本项目采用**“GitHub 主页自漫游深空 SVG + `etherealvoyage.github.io` 全屏 20 万粒子交互门户”双层联动架构**，绕开 GitHub README 安全沙箱（剥离 `<script>` 与 `<canvas>` 并将 SVG 隔离在 `<img>` 内屏蔽鼠标坐标事件）的限制，在零服务器费用、零定时任务开销的前提下兼顾主页第一眼质感与满血三维粒子交互。

在 v2 上线实景复盘后，v3 针对两处真实体验短板完成精装升级：
1. **砍掉冗余下幅，把首屏还给真实作品**：v2 下幅 `900 × 380` Bento 画幅占去 README 约 43% 高度，信息密度低，且含有不可单独点击的 `LIVE ↗` 徽标与 `Lab 02 // Reserved` 空占位槽，将真正可点击的 GitHub 原生 `Pinned` 置顶仓库挤出了首屏；v3 彻底废除 Bento 及任何下方附加装饰条，一图到底直通原生置顶仓库。
2. **消除深色页“框中框”割裂感**：v2 上幅 Hero 被 `#222732` 灰色矩形描边与满铺纯黑方底框死，3D 粒子球孤立在右侧而左字背后死黑空白；v3 升级为 `900 × 420`（窄版 `420 × 380`）的深色无框边缘羽化融底与全画幅深空天体场，使左侧格言与右侧粒子球共处同一片呼吸夜空并无缝融入 GitHub `#0d1117` 页面背景，同时在浅色页面下自动提供黑曜石圆角衬底以保护白色微粒对比度。

## 2. Warren 已确认的产品决定（2026-12-17 v2 基线 / 2026-12-22 v3 定稿）
- **一图到底，零附加下幅**：彻底删除 `bento-wide.svg`、`bento-narrow.svg` 及 `data/config.json` 中已废弃的 `perspective`、`labs` 配置；主视觉下方不添加谐振引力波束、脉冲星航迹或额外自绘项目卡；`README.md` 仅输出唯一一幅包裹 `<a href="https://etherealvoyage.github.io">` 的 Hero `<picture>`，下方直接衔接 GitHub 原生 `Pinned` 置顶仓库区。
- **主页 Hero 双态破框与全画幅深空天体场（共 4 张正式 SVG 产物）**：
  1. **产物矩阵**：桌面宽版 `900 × 420`（`assets/hero-dark-wide.svg`、`assets/hero-light-wide.svg`）与手机窄版 `420 × 380`（`assets/hero-dark-narrow.svg`、`assets/hero-light-narrow.svg`）。
  2. **深浅双态衬底**：
     - **深色态（`hero-dark-*`）**：无矩形外框、无满铺实心黑底，以径向深空暗场（`#ambientSphere`、`#ambientText`）衬托球体与文案，并通过横向/纵向边缘线性渐变遮罩（`#fieldFadeX`、`#fieldFadeY`，两端 `stop-opacity="0"`）在画幅边界前平滑归零透明度，无缝消融进 GitHub `#0d1117` 页面底色；
     - **浅色态（`hero-light-*`）**：启用圆角黑曜石深空底板（`#heroBg` + `#heroClip`）与 `#1e2533` `1px` 内描边，防止 GitHub 浅色白底吞没浅色星尘与轨道细线。
  3. **3D 自漫游发光粒子球（核心算法原样保留）**：宽版圆心 `(648, 210)`、半径 `176`，窄版圆心 `(210, 146)`、半径 `98`；维持万级 `h0` 零长度圆头微粒打包、三层不同倾角同心球壳 `22°` 仰角正交纬度环刚体匀速自转、双反向菲涅尔边缘微粒环与 `#sphereShadeMask` 左上偏焦受光遮罩。
  4. **全画幅深空天体场（`buildCelestialField`）**：以粒子球圆心为坐标锚点延伸跨画幅的极细同心天体圆弧与几何短刻度微标；布置分置球体前后形成立体遮挡的大倾角椭圆星轨（宽版 `3` 条、窄版 `2` 条），配沿轨道慢速巡航并带双尾迹渐隐的微暖香槟金（`palette.accentWarm` `#f5d0a9`）/ 冰蓝流光微星；在全画幅（主聚左侧文案背后）撒布 `3` 组错相呼吸闪烁（`4.6s / 5.8s / 6.9s`）的背景细星（宽版 `72` 颗、窄版 `38` 颗）与极淡几何星座连线（宽版 `3` 组、窄版 `2` 组）。
- **页面文案定稿与离线字体转曲固化（纯英文，存于 `data/config.json`）**：
  - 左上四点几何星徽 + 主署名：`EtherealVoyage`
  - 核心格言：`The privilege of a lifetime` / `is to become ` + `who you truly are.`（非对称双行排布，无哲学家落款，不追加自我介绍或底边多余小字）
  - 交互入口胶囊标：`INTERACTIVE PARTICLE SPACE ↗`
  - 本地构建期使用 `opentype.js` 读取 `@fontsource/inter` 静态 `.woff`（字重 `300/400/500/600`），配合手工矢量轮廓 `↗`，将全部文字转为 `<defs>` 去重 `<path>` 与 `<use>` 引用，确保 SVG 内零 `<text>`、零外链，同时在 `<svg>` 根节点保留完整 `aria-label` 与 `<title>` 无障碍语义。
- **本地配套深空星核候选头像**：由 `scripts/render.mjs` 仅用 Node 内置 `node:zlib` 离线生成 `preview/avatar-candidate.png`（`512 × 512` Truecolor RGB PNG，对齐配置色板的冰蓝 3D 粒子星核、前后双椭圆星轨与香槟金十字星芒），仅存于 `preview/` 供本地工作台“配套头像预览：开 / 关”对比与手工选用，不混入线上 `assets/` 目录。
- **全屏交互门户（`site/` -> `etherealvoyage.github.io`）核心原样保留**：
  - `site/sphere.js` 代码与单屏交互逻辑一字不改：维持对标 `equaldcdn.com` 首屏 `HisuperParticlePlanet` 的浏览器原生 WebGL2 乒乓 `RGBA32F` 浮点帧缓冲（GPGPU）管线、约 `95.5%` 外壳 + `4.5%` 内芯 + 羽化轮廓层三层结构、双频三维无散度切向噪声自漫游、Pointer Events 鼠标风吹/单指触屏划动/旋涡拉丝/按压增益/过阻尼弹簧回弹，以及四周暗角晕影、左上署名、左下偏轴穿透格言和底部 `GitHub Profile ↗` 返回胶囊。

## 3. 可见边界、量化阈值与默认/回退行为
- **主页四态响应式断点与兜底顺序**：`README.md` 单一 `<picture>` 内按“先窄后宽”顺序声明四路 `<source>`：`1) (prefers-color-scheme: light) and (max-width: 600px)` -> `hero-light-narrow.svg`；`2) (prefers-color-scheme: dark) and (max-width: 600px)` -> `hero-dark-narrow.svg`；`3) (prefers-color-scheme: light)` -> `hero-light-wide.svg`；`4) (prefers-color-scheme: dark)` -> `hero-dark-wide.svg`。视口宽度 `<= 600px` 加载窄版 `420 × 380` SVG，宽度 `>= 601px` 加载宽版 `900 × 420` SVG（例如 `600px` 刚好加载窄版，`601px` 刚好加载宽版）；末尾兜底 `<img>` 指向自带黑曜石底板的 `./assets/hero-light-wide.svg`，保证不支持 `<picture>` 媒体查询的老旧白底阅读器也能清晰呈现星尘与白字。
- **正式 SVG 产物集合与文件体积上限**：`assets/` 目录须有且仅有上述 `4` 张 `hero-*.svg` 文件（出现任何残留或非 `.svg` 文件即报错阻断）；每张正式 SVG 大小须 `<= 200 KB`（`204,800` 字节刚好通过 `verify.mjs` 校验，`204,801` 字节报错阻断）。
- **主页 Hero 颗粒密度、路径层与几何不越界预算**：桌面宽版球体微粒总数须 `>= 10,000` 且 `<= 20,000` 颗、`<path>` 路径层数 `>= 1` 且 `<= 450` 条，整周期旋转最大外缘距离球心 `<= 176px`；手机窄版球体微粒总数须 `>= 4,500` 且 `<= 10,000` 颗、`<path>` 路径层数 `>= 1` 且 `<= 400` 条，整周期旋转最大外缘距离球心 `<= 98px`（例如宽版某粒子外缘 `176.000px` 刚好合规，`176.001px` 判定越界阻断）。
- **本地候选头像文件边界**：`preview/avatar-candidate.png` 须具备标准 8 字节 PNG 签名、`IHDR` 宽高严格为 `512 × 512`（8-bit RGB）、含完整 `IEND` 块，且文件体积 `> 0`、`<= 512 KB`（`524,288` 字节刚好放行，`524,289` 字节报错阻断）。
- **交互门户粒子档位断点与源码体积上限**：当 `window.innerWidth <= 760` 或主指针为粗指针触屏（`pointer: coarse`）时启用轻载档 `256 × 256 = 65,536` 颗粒子（含 `2,048` 颗轮廓粒子）；精细鼠标设备且窗口宽 `>= 761px` 时启用满血档 `448 × 448 = 200,704` 颗粒子（含 `6,144` 颗轮廓粒子，即 `760px` 刚好运行 `65,536` 颗、`761px` 刚好运行 `200,704` 颗，跨越阈值防抖重建帧缓冲）。`site/` 目录下有且仅有 `index.html`、`style.css`、`sphere.js` 3 个文件，未压缩源码总体积 `<= 56 KB`（`57,344` 字节刚好放行，`57,345` 字节阻断）。
- **默认主题与状态记忆**：`site/` 交互门户全局锁定纯暗黑配色（深浅系统下均不反白）；主页由浏览器按系统/GitHub 页面配色自动命中对应深浅态 SVG；双端与 `preview/index.html` 均不使用 `localStorage`、`sessionStorage`、`indexedDB`、`caches` 或 Cookie 存储任何访客状态。
- **减少动画、后台休眠与老旧环境回退**：
  - 访客开启 `prefers-reduced-motion: reduce` 时，主页 SVG 球体自转、背景星点呼吸闪烁与椭圆轨道巡航微星全部暂停（`animation-play-state: paused`），交互页仅渲染单帧静态发光粒子球；
  - 浏览器标签页切入后台（`document.hidden === true`）时，交互页立即暂停 `requestAnimationFrame` 渲染，切回前台重置时间步长平稳恢复；
  - 不支持 WebGL2、缺少 `EXT_color_buffer_float`、浮点帧缓冲未达 `FRAMEBUFFER_COMPLETE` 或 URL 携带 `?fallback=canvas` 时，`site/` 自动回退至同配色 2D Canvas 球面漫游与指针推散模式（固定 `2,500` 颗粒子）。
- **本地免服务器双模预览**：`site/index.html` 与 `preview/index.html` 不使用 `fetch()` 或 `<script type="module">`，支持 `file://` 直接双击打开；`preview/index.html` 默认处于“GitHub 主页实景模拟”深色页、桌面宽版（`900px`）及“配套头像预览：开”状态，下方提供仿 GitHub 原生 `Pinned` 双列静态模拟卡供核对首屏比例，点击 Hero 直接切换至本地“全屏交互门户”预览标签页。

## 4. 明确不做的事
- 不保留 Bento 画幅，不绘制不可单独点击的假按钮或 `Reserved / STANDBY` 空占位卡，不在主视觉下方附加脉冲星航迹或谐振波束装饰带，不外挂个人私有仓库链接。
- 不堆砌第三方 `shields.io` 徽章墙、外部统计卡片（如 `github-readme-stats`）、贪吃蛇贡献图、硬件配置表、冗长自我介绍或生活照片墙。
- 不配置 GitHub Actions 定时重绘任务，不购买或依赖任何外部服务器与付费域名，不自动上传或替换用户线上 GitHub 账号头像。
- 生成的 SVG 不包含 `<script>`、未转曲 `<text>`、内联事件或任何外部 `http(s)://` 资源引用；`site/` 与 `preview/` 不加载外部 CDN 脚本、外部统计埋点或在线字体外链。
