# 技术方案决定与防踩坑档案（EtherealVoyage）

本文件记录影响架构走向的技术决定（含核心原因 Why）、对标的成熟实现原理，以及历史阶段已实测证伪的禁令。提新方案或接手开发前先核对本文件，无新证据不重提已否决路线。

## 1. v2 重构核心技术决定（2026-12-17）

### D1 · 采用“GitHub 主页自漫游 SVG + `.github.io` 原生 WebGL2 GPGPU”双层联动架构
- **结论**：`github.com/EtherealVoyage` 负责整版纯黑多模块静态/自漫游门面（两幅自包含 SVG），顶部主视觉超链接指向同账号免费的 `etherealvoyage.github.io` 静态交互页，由后者承载 20 万粒子随鼠标风吹的实时 3D 交互。
- **原因（Why）**：GitHub 主页 Markdown 清洗器强制剥离 `<script>`、`<canvas>` 与行内 `style` 属性，且将所有 SVG 装入隔离的 `<img>` 标签中渲染，浏览器从底层阻断鼠标坐标与 `:hover` 事件进入图像内部；唯有配合 GitHub Pages 独立网页环境才能在不花一分钱服务器费用的前提下，同时兼顾“主页第一眼高级排面”与“100% 满血鼠标风吹粒子互动”。

### D2 · 对标 `equaldcdn.com` 首屏 `HisuperParticlePlanet` 的三层粒子球与物理模型
- **结论**：无论主页 SVG 静置漫游版还是 `site/` WebGL2 满血交互版，统一对标已实测拆解的 `equaldcdn.com` 首屏三维粒子球结构，不再凭直觉硬凑点阵形态。
- **参考机制明细**：
  1. **三层空间分布**：约 `95.5%` 主体粒子初始化时通过三角函数带状调制聚拢在 `0.955 ~ 1.002 * R` 外球壳，约 `4.5%` 粒子分布在 `0.45 ~ 0.92 * R` 内部纵深，另设向内羽化的轮廓层（`0.942 ~ 1.002 * R`、`rimZ ± 0.34`，WebGL 桌面端 `6,144` 颗 / 移动端 `2,048` 颗）沿球体边缘切向漂移，配合 `limbGuard` 压暗掠射边缘以防白圈、侧上方光照向量 `normalize(-0.45, 0.6, 1.0)`、正面可见度衰减与 `Additive` 叠加混合，塑造深空立体发光星体而非扁平圆饼。
  2. **WebGL2 GPGPU 乒乓帧缓冲管线（`site/`）**：桌面端 `448 × 448 = 200,704` 粒子、移动端 `256 × 256 = 65,536` 粒子，按固定 `1/60s` 物理步长运行四步着色器：① `base` 基底纹理（`BASE_FS`）在运行期用双频三维 `snoise` 梯度噪声与球面法线叉乘（`cross(normal, noiseGradient)` 无散度切向流）更新球面自漫游坐标并重投影回目标半径；② `velocity` 速度纹理叠加 3 节点指数平滑鼠标轨迹射线风力（顺风推力 + 外扬力 + `cross(brushNormal, delta)` 切向旋涡 + 按压增益）与过阻尼弹簧回归力（`exp(-1.86 * omega * uDt)`）；③ `offset` 位移纹理积分偏移；④ 渲染着色器按屏幕空间速度将柔和圆点拉伸为运动细丝。
  3. **主页 SVG 球面漫游降维映射（`assets/hero-*.svg`）**：将上万颗 ~1px 细微粒按零长度相对路径（`m dx dz h0` + `stroke-linecap: round` + `vector-effect: non-scaling-stroke`）打包进 `<path>` 层（宽版 `10,000 ~ 20,000` 颗、窄版 `4,500 ~ 10,000` 颗，路径层数受控），以三层不同倾角与周期的同心球壳（外壳 `0.942~1.0R` + 中壳 `0.66~0.945R` + 内核 `0.22~0.68R`）配合 `22°` 仰角正交纬度环匀速旋转实现严格不出界的三维前后半球反向视差流转，外加双反向菲涅尔边缘微粒环勾勒锐利球廓，并以左上偏焦的亮度遮罩 `#sphereShadeMask` 实时赋予受光/背光立体体积感，且不扰动底层辉光。

### D3 · 原生 WebGL2 单页零打包架构（不引入 `Three.js` / `React` / `Vite`）
- **结论**：`site/` 交互页直接使用浏览器原生内置的 WebGL2 API（利用 `gl_VertexID` + `texelFetch` 与 `EXT_color_buffer_float` 浮点帧缓冲）编写纯静态 `index.html` + `style.css` + `sphere.js`，不安装前端框架与打包器；`site/index.html` 通过传统 `<script defer src="./sphere.js">` 引入脚本（不使用 `<script type="module">` 外链）。
- **原因（Why）**：参考网站真正负责粒子运算与渲染的核心仅 4 段 GLSL 着色器与基础透视/射线球面求交公式；直接用原生 WebGL2 实现可将整站未压缩源码控制在硬上限 `<= 56 KB` 以内（现约 `52.19 KB`，省去上百兆前端依赖树）。同时 Chromium/Edge 在 `file://` 本地协议下会按 CORS 规则拦截外链 `<script type="module">` 与 `fetch()`，采用传统 `<script defer>` 加内联着色器字符串可确保双击本地 HTML 直接秒开。对不支持浮点帧缓冲（或携带 `?fallback=canvas` 自测参数）的环境提供 2D Canvas 自动回退。

### D4 · 构建期使用 `opentype.js` 离线将文字转为 `<path>` 矢量轮廓
- **结论**：Phase 2 已获批安装 `opentype.js` 与 `@fontsource/inter`（仅在本地 `devDependencies`；后续新增或升级任何 npm 或系统依赖前仍须当次确认）。注意 `opentype.js` 不支持直接解析 `.woff2` 压缩格式，读取时须指向包内静态 `.woff` 或 `.ttf` 文件；在 `scripts/render.mjs` 生成 SVG 时把标题、格言、模块编号和标签烘焙成 `<path>` 曲线，同时在各画幅根节点保留对应的 `aria-label` 与 `<title>` 供无障碍与 `verify.mjs` 分画幅语义核验。
- **原因（Why）**：GitHub SVG 沙箱拦截一切 `@import` 或外链网络字体，v1 依赖系统默认字体栈导致 Windows、macOS 与手机端字重和字距观感不一；离线转曲在保持线上产物 100% 零依赖的同时彻底锁死设计师级排版精度。

### D5 · GitHub 主页全自绘双幅 SVG 代替 HTML `<table>` 排版
- **结论**：主页下半部分的 `01 / PERSPECTIVE` 与 `02 / SELECTED LABS` Bento 网格不采用 Markdown/HTML `<table>` 拼文字，统一由 `scripts/render.mjs` 输出第二幅纯黑圆角 SVG（`bento-wide.svg` / `bento-narrow.svg`），与第一幅 `hero-*.svg` 上下紧邻排布。
- **原因（Why）**：GitHub HTML 清洗器会完全剥离 `<table>`、`<td>` 上的 `style="..."` 圆角与背景色属性，强制套用系统灰白表格边框，在浅色主题下会破坏纯黑画廊的视觉统一性；拆为上下两幅 SVG 既锁死全黑视觉，又让上幅 Hero 可单独包裹 `<a>` 跳往交互门户而不影响下幅阅读。

### D6 · 单一仓库开发构建 + 灵活支持顶级域名或同库 GitHub Pages 上线
- **结论**：`site/` 源码统一放在当前仓库内维护并纳入 `scripts/build.ps1` 校验；跳转地址抽为 `data/config.json` 中的 `portalUrl`（默认 `https://etherealvoyage.github.io`）。阶段 4 授权上线时，支持推送 `site/` 到同名顶级站点库 `EtherealVoyage/EtherealVoyage.github.io`（推荐，短域名最干净），或直接开启当前库的 GitHub Pages。
- **原因（Why）**：开发期单仓管理可避免跨两个本地文件夹切来切去，一条 `build.ps1` 与一个 `preview/index.html` 即可同时验证双端一致性。

---

## 2. 历史已证伪路线与环境防踩坑禁令（v1 沉淀，后续迭代禁止重踩）

- **【已证伪】放弃 `lowlighter/metrics` 与 GitHub Actions 定时重绘**（2026-12-15）：`metrics` 已停更且依赖重型 Docker/Puppeteer，定时跑 Action 消耗额度且易因外部接口变动裂图；坚持本地静态生成 + 浏览器实时动画。
- **【已证伪】禁止在 SVG 中用 4 帧 `linear` 关键帧模拟圆/椭圆轨道及硬切粗颗粒景深分层**（2026-12-15，`3e48dc8`）：4 个 `linear` 关键帧会在 `25% / 75%` 处产生速度折角走出菱形轨迹，3 档粗分层会在交界处产生肉眼可见的撕裂断层；周期往复运动须使用平滑正弦缓动 `cubic-bezier(0.37, 0, 0.63, 1)` 与细颗粒连续分档。
- **【已证伪】禁止在 SVG 中把大幅度高低明暗写死在静态坐标里、只靠几像素微振装作流动**（2026-12-15，`d77ba45` / `17d9061`）：静态写死起伏会导致“亮的永远亮、暗的永远暗”，观感像假标本原地发抖而非真实粒子流转；动态漫游必须让粒子真实走过明暗场或相位周期。
- **【已证伪】放弃千点级 `<circle>` 逐点 2D 往复晃动与独立圆线描边模拟粒子球**（2026-12-18，返工 `47dcc53` Hero 球体）：单点 `<g><circle>` 每颗占 ~110 字节，受 `200 KB` 上限制约只能放约 `1,160` 颗 2~3px 大圆点，呈稀疏雪花状且中心空洞；逐点 2D 平移往复晃动会越出球体轮廓，单独绘制的 `rimCorona` 灰色圆线描边被越界粒子穿透后显得虚假。现统一改用 `<path>` `h0` 零长度圆头线段打包万级 ~1px 微粒 + 倾斜正交纬度环整层 `360°` 匀速旋转（几何上严格锁在半径 `R` 内）+ 亮度遮罩 `#sphereShadeMask` 调制受光体积感。
- **GitHub 同名主页仓库首次激活与校验收口事项**（2026-12-17）：`EtherealVoyage/EtherealVoyage` 仓库若线上主页未刷新挂载，可在仓库页点击 `Share to profile` 或切换一次可见性触发索引；阶段 2 重写 `render.mjs` 与 `verify.mjs` 时，须一并清理 v1 遗留的 `render.mjs` 未用字段 `label` 与 `verify.mjs` 未用导入 `join`，补齐 `<style>` 块内 `url(http...)` / `@import` 外链拦截，并将原有的全文件硬编码文案检查改为按 `hero-*` / `bento-*` 分画幅核验各自的 `<title>` 与 `aria-label` 无障碍文本。
