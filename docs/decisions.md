# 技术方案决定与防踩坑档案（EtherealVoyage）

本文件记录影响架构走向的技术决定（含核心原因 Why）、对标的成熟实现原理，以及历史阶段已实测证伪的禁令。提新方案或接手开发前先核对本文件，无新证据不重提已否决路线。

## 1. 核心架构与技术决定（v2 基线 2026-12-17 / v3 精装 2026-12-22）

### D1 · 采用“GitHub 主页自漫游 SVG + `.github.io` 原生 WebGL2 GPGPU”双层联动架构
- **结论**：`github.com/EtherealVoyage` 负责无框深空自漫游静态门面（v3 收敛为唯一一幅四态响应式 SVG `<picture>`），整图超链接指向同账号免费的 `etherealvoyage.github.io` 静态交互页，由后者承载 20 万粒子随鼠标风吹的实时 3D 交互。
- **原因（Why）**：GitHub 主页 Markdown 清洗器强制剥离 `<script>`、`<canvas>` 与行内 `style` 属性，且将所有 SVG 装入隔离的 `<img>` 标签中渲染，浏览器从底层阻断鼠标坐标与 `:hover` 事件进入图像内部；唯有配合 GitHub Pages 独立网页环境才能在零服务器费用前提下兼顾“主页第一眼高级排面”与“满血鼠标风吹粒子互动”。

### D2 · 对标 `equaldcdn.com` 首屏 `HisuperParticlePlanet` 的三层粒子球与物理模型
- **结论**：主页 SVG 静置漫游版与 `site/` WebGL2 满血交互版统一对标已实测拆解的 `equaldcdn.com` 首屏三维粒子球结构，v3 原样保留该核心算法。
- **参考机制明细**：
  1. **三层空间分布**：约 `95.5%` 主体粒子聚拢在 `0.955 ~ 1.002 * R` 外球壳，约 `4.5%` 分布在 `0.45 ~ 0.92 * R` 内部纵深，另设向内羽化的轮廓层（`0.942 ~ 1.002 * R`、`rimZ ± 0.34`，WebGL 桌面端 `6,144` 颗 / 移动端 `2,048` 颗）沿边缘切向漂移，配合 `limbGuard` 防边缘过曝白圈、侧上方光照向量 `normalize(-0.45, 0.6, 1.0)` 与 `Additive` 叠加混合，塑造深空立体发光星体。
  2. **WebGL2 GPGPU 乒乓帧缓冲管线（`site/`）**：桌面端 `448 × 448 = 200,704` 粒子、移动端 `256 × 256 = 65,536` 粒子，按固定 `1/60s` 物理步长运行四步着色器（双频三维 `snoise` 无散度切向流更新球面基底 -> 3 节点平滑指针射线顺风/外扬/切向旋涡风力与过阻尼弹簧速度积分 -> 位移积分 -> 屏幕速度方向运动细丝渲染）。
  3. **主页 SVG 球面漫游降维映射（`assets/hero-*.svg`）**：将万级 ~1px 微粒按零长度相对路径（`m dx dz h0` + `stroke-linecap: round` + `vector-effect: non-scaling-stroke`）打包进 `<path>` 层（宽版 `10,000 ~ 20,000` 颗、窄版 `4,500 ~ 10,000` 颗），以三层不同倾角与周期的同心球壳配合 `22°` 仰角正交纬度环匀速刚体自转实现严格不出界的前后半球反向视差流转，外加双反向菲涅尔边缘微粒环与左上偏焦受光遮罩 `#sphereShadeMask`。

### D3 · 原生 WebGL2 单页零打包架构（不引入 `Three.js` / `React` / `Vite`）
- **结论**：`site/` 交互页直接使用浏览器原生 WebGL2 API（`gl_VertexID` + `texelFetch` + `EXT_color_buffer_float`）编写纯静态 `index.html` + `style.css` + `sphere.js`，整站未压缩源码硬上限 `<= 56 KB`，通过传统 `<script defer src="./sphere.js">` 引入（不用 `<script type="module">`），不支持浮点帧缓冲或带 `?fallback=canvas` 时自动回退 2D Canvas（`2,500` 颗粒子）。
- **原因（Why）**：核心粒子运算与渲染仅 4 段 GLSL 着色器，原生实现省去上百兆前端打包依赖树，同时避开 Chromium/Edge 在 `file://` 本地协议下对 `<script type="module">` 与 `fetch()` 的 CORS 拦截，确保双击本地 HTML 直接秒开。

### D4 · 构建期使用 `opentype.js` 离线将文字转为 `<path>` 矢量轮廓
- **结论**：使用 v2 已获批安装的本地 `devDependencies`（`opentype.js` 与 `@fontsource/inter` 静态 `.woff`；注意 `opentype.js` 不支持 `.woff2`，且须用逐字 `charToGlyph` + `getKerningValue` 绕开 `@fontsource/inter` 5.x 内置 Inter v4 字体的 GSUB LookupType 6 Format 2 解析报错），在 `scripts/render.mjs` 生成 SVG 时将署名、格言与胶囊文案归一化去重为 `<defs><path>` + `<use>` 轮廓并补齐手工 `↗` 矢量字形，根节点保留 `<title>` 与 `aria-label`。
- **原因（Why）**：GitHub SVG 沙箱拦截一切 `@import` 与外链网络字体；离线转曲在保持线上产物零依赖的同时彻底消除跨操作系统默认字体差异。

### D5 · 【已由 v3 D7 废止替代】v2 双幅 Bento 自绘 SVG 排版
- **历史结论与废止说明**：v2 曾用第二幅纯黑圆角 SVG（`bento-wide/narrow.svg`）承载个人定位舱与作品展舱以规避 GitHub `<table>` 样式清洗；2026-12-22 上线复盘后已由 D7 正式废止，相关渲染函数与配置项全部移除。

### D6 · 单一仓库开发构建 + 双仓分工部署
- **结论**：主页产物与 `site/` 门户源码统一在当前仓库（`origin`：`https://github.com/EtherealVoyage/EtherealVoyage.git`）维护并由 `scripts/build.ps1` 一键校验；获授权上线时全仓快进合并 `main` 并推送主页仓，`site/` 仅在有改动时将其 3 文件同步至公开仓库 `EtherealVoyage/EtherealVoyage.github.io` 启用 Pages（v3 未改动 `site/`，无需重推门户仓）。配置说明：`data/config.json` 中 `palette.accentWarm` 仅用于 Hero SVG 天体场与候选头像 PNG，不写入 `site/style.css`。
- **原因（Why）**：单仓管理避免跨目录切换，一条构建脚本与一个 `preview/index.html` 即可同时验证双端契约一致性。

### D7 · 废除 Bento 画幅与一切附加收尾条，采用“一图到底”释放原生 `Pinned` 首屏（2026-12-22）
- **结论**：彻底删除 `bento-wide/narrow.svg`，同时不添加打样期对比过的“谐振引力波束（`crest-*`）”或“旅行者号脉冲星航迹（`pulsar-*`）”收尾横条；README 仅保留唯一一幅 `900×420`（窄版 `420×380`）的 Hero 主视觉。
- **原因（Why）**：Bento 画幅占去 README 约 43% 纵向高度，却含有不可单独点击的 `LIVE ↗` 假按钮和 `Lab 02 // Reserved` 空槽位，把真正可点击跳转的 GitHub 原生 `Pinned` 置顶仓库挤出了首屏；实景打样比对证明，在主视觉与 `Pinned` 之间插入任何附加装饰横条都会制造多余的水平割裂，一图到底直接衔接原生 `Pinned` 卡片最舒展利落。

### D8 · 外层 `<picture>` 四路媒体查询驱动“深色无框羽化融底 + 浅色黑曜石衬底”双态架构（2026-12-22）
- **结论**：`README.md` 采用单个 `<picture>` 按“先窄后宽”顺序声明四路 `<source media="(prefers-color-scheme: ...) [and (max-width: 600px)]">`，分别指向 `hero-{dark,light}-{narrow,wide}.svg` 4 张独立产物，末尾兜底 `<img>` 指向 `./assets/hero-light-wide.svg`。深色版去掉外圈硬描边与满铺黑底，改用径向暗场加 `#fieldFadeX/#fieldFadeY` 四边线性归零遮罩消融进 `#0d1117`；浅色版保留圆角黑曜石底板与 `#1e2533` 细内描边。
- **原因（Why）**：Safari 与部分移动端客户端对 `<img src="*.svg">` 内部 CSS `@media (prefers-color-scheme)` 穿透支持不稳定，而 GitHub 官方原生支持外层 HTML `<picture>` 按主题与视口分派独立图片；将窄屏复合条件排在宽版单条件之前可防止宽版条件在窄屏设备上抢先命中，兜底 `<img>` 选用自带黑曜石衬底的浅色宽版则确保不支持 `<picture>` 的老旧白底阅读器也能 100% 看清白色粒子与转曲文字。

### D9 · 基于 Node 内置 `node:zlib` 零新增依赖离线生成 `512×512` 候选星核头像（2026-12-22）
- **结论**：在 `scripts/render.mjs` 中使用 `Float32Array` 浮点累加发光帧缓冲与纯内置 `node:zlib`（`deflateSync` + 手写 CRC32 / `IHDR` / `IDAT` / `IEND` 块）离线输出 `preview/avatar-candidate.png`，不写入线上 `assets/` 目录。
- **原因（Why）**：无需为生成一张本地参考 PNG 而安装 `sharp`、`canvas` 等体积庞大的原生 C++ 编译依赖包；将产物隔离在 `preview/` 下既方便在本地工作台中一键开关对比圆形头像与主页天体场的整体呼应度，又保持线上仓库 `assets/` 100% 纯净。

### D10 · 全画幅天体场采用前后半弧分层遮挡与 24 步采样纯 CSS `@keyframes` 椭圆巡航（2026-12-22）
- **结论**：椭圆星轨按极角拆为球后上半弧（`[π, 2π]`，置于 `#celestial-back` 低透明度）与球前下半弧（`[0, π]`，置于 `#celestial-front` 高透明度）夹住 `#sphere-particles`；巡航流光微星及双滞后尾迹采用 24 步等角椭圆采样生成纯 CSS `transform: translate(...)` 与前后景透明度渐变关键帧，并连同 3 组背景呼吸星群统一纳入 `@media (prefers-reduced-motion: reduce)` 暂停规则。
- **原因（Why）**：避开兼容性参差的 SMIL `<animateMotion>` 以及历史禁令中的 4 帧菱形折角问题，在零 `<script>` 纯静态 SVG 内实现真实前后景三维环绕遮挡、正圆不形变的四角星芒巡航与完整的无障碍减少动画暂停支持。

---

## 2. 历史已证伪路线与环境防踩坑禁令（后续迭代禁止重踩）

- **【已证伪】放弃 `lowlighter/metrics` 与 GitHub Actions 定时重绘**（2026-12-15）：依赖重型容器且易因接口变动裂图，坚持本地离线确定性生成 + 浏览器实时动画。
- **【已证伪】禁止在 SVG 中用 4 帧 `linear` 关键帧模拟圆/椭圆轨道及硬切粗颗粒景深分层**（2026-12-15，`3e48dc8`）：4 个 `linear` 关键帧会在 `25% / 75%` 处走出菱形折角，3 档粗分层会产生撕裂断层；椭圆巡航须用 `>= 24` 步细采样或正交圆旋转投影。
- **【已证伪】禁止在 SVG 中把大幅度高低明暗写死在静态坐标里、只靠几像素微振装作流动**（2026-12-15，`d77ba45` / `17d9061`）：静态烘焙明暗会导致“亮的永远亮、暗的永远暗”像假标本原地发抖；动态漫游必须让粒子真实走过受光遮罩或明暗周期。
- **【已证伪】放弃千点级 `<circle>` 逐点 2D 往复晃动与独立圆线描边模拟粒子球**（2026-12-18，返工 `47dcc53`）：单点 `<circle>` 字节开销大导致球体稀疏空洞，2D 往复晃动会穿透灰色圆描边；统一坚持 `<path>` `h0` 打包万级 ~1px 微粒 + 倾斜正交纬度环 `360°` 刚体自转 + `#sphereShadeMask` 受光调制。
- **GitHub 同名主页仓库激活提示**（2026-12-17）：若 `EtherealVoyage/EtherealVoyage` 线上主页首次挂载或特殊状态未刷新，可在仓库页检查 `Share to profile`。
- **v3 最终审查低级别项暂缓记录（2026-12-23，会话 `9a31ef4f`）**：2 项中危（`preview/index.html` `1266px` 精确 `900px` 内宽、`verify.mjs` `transform`/`class` 严格顺序与 `NaN` 拦截）已当场修复；4 项低危（`verify.mjs` 同名关键帧/实体编码/PNG 连续块/引用式图片语法、`render.mjs` 提前清空 `assets/` 与孤立 `\r`、极端配色冲突 `#f8e2c4` 时冗余 `ivoryHalo`、`d2711b9->9e67fa1` 记账提交偏移）均不影响当前产物正确性与安全性，本轮暂不扩大改动范围。
- **GitHub 桌面端原生 `README.md` 外框限制（2026-12-23 实测确认）**：GitHub 主页桌面端强制保留最外层 `README.md` 灰色圆角容器及内边距（左上标题与右上编辑按钮），`README.md` 与 SVG 无法将其隐藏或突破边界；所谓“深色无框融底”仅能消除 SVG 自身内框与死黑矩形底，后续文案与方案须明确说明此平台限制。
