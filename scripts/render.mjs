// 本地纯零依赖 SVG 与 README 生成脚本（本文件是 README.md 与 assets/*.svg 的唯一来源，禁止手改自动生成产物）
// 设计原因：GitHub 主页沙箱禁止运行 <script>、屏蔽鼠标事件并会剥离外部字体或导致外链裂图，同时本项目约定零定时任务与零服务端，
// 因此在本地离线生成自包含静态 SVG，复刻 Three.js webgl_points_waves / Framer 粒子海浪的双波叠加数学模型：
// 1. 静态基准面为完全平整的 3D 透视海平面（worldY = 0），绝不把山峰山谷写死在初始坐标里，彻底消除“高的永远高、低的永远低”；
// 2. 通过三层节点嵌套（外层锚定静态基准，中内两层各自承载纯正弦 CSS 动画）实时叠加两组不同方向、非公度周期的行进波，
//    并同步驱动圆点缩放（scale）与明暗（opacity），使任意波峰能完整沉入谷底、任意波谷能隆起为浪尖，全程仅跑 GPU 合成层。
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';

// 基于脚本自身 URL 推导仓库根目录（隐含前提：本文件必须位于根目录下一级的 scripts/ 内），避免外部调用工作目录不同时读错配置
const ROOT = new URL('..', import.meta.url);
const CONFIG_PATH = new URL('data/config.json', ROOT);
const ASSETS_DIR = new URL('assets/', ROOT);
const README_PATH = new URL('README.md', ROOT);

// 字体栈退路：GitHub SVG 沙箱会拦截外部字体请求，且 v1 约定零 npm 依赖（未安装 opentype.js 转曲），只能优先调用访客本地无衬线字体；
// 代价是跨系统字形与字重略有差异，若 v2 追求全平台像素级一致，需请示安装 opentype.js 将文字转为 <path> 轮廓
const FONT_SANS = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

// 注意只转义双引号而不转义单引号（'）：隐含前提是下文所有 SVG/HTML 属性插值一律使用双引号包裹
const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// 坐标与样式参数保留 1~2 位小数：数百个点阵若输出原生浮点长尾，会让单张 SVG 体积轻易突破 150 KB 上限
const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// 最终定稿选定的 3D 点阵波浪参数（3f2f492 已收敛为单卡定稿，仅保留 ocean-horizon 预设）
const OCEAN_VARIANTS = {
  'ocean-horizon': {
    // 历史保留字段：仅作多方案挑款期（7b56cbe）留存的说明标签，当前渲染代码未读取此字段（v2 重构时可安全清理，见 docs/progress.md）
    label: '方案 3 · 深海慢镜宽幅巨浪（Deep Horizon Swell）',
    // 网格密度受双重约束：既要在约 300~900 点内铺出细腻海面（实测宽 629 / 窄 347 点），又必须控制节点数与关键帧体积以保证 SVG < 150 KB
    colsWide: 42,
    rowsWide: 18,
    colsNarrow: 29,
    rowsNarrow: 15,
    spanXWide: 680,
    spanZWide: 345,
    spanXNarrow: 445,
    spanZNarrow: 280,
    tilt: 0.32,
    yaw: 0.22,
    camDist: 520,
    fovWide: 470,
    fovNarrow: 375,
    // 正偏航角配合中心点右移（0.6 / 0.58）：把前景大浪重心留在画布右侧，左侧纵深远退，自然让出左上署名与左下 Slogan 的呼吸留白
    centerXRatioWide: 0.6,
    centerYRatioWide: 0.47,
    centerXRatioNarrow: 0.58,
    centerYRatioNarrow: 0.43,
    baseRadius: 0.88,
    perspRadiusGain: 0.54,
    edgePowX: 3.2,
    edgePowZ: 3.0,
    // 超长波长 + 非公度慢镜周期（8.6s 与 6.3s 极少重合，避免机械死循环）+ 交叉方向（freqU 一正一负打破横杠感）；
    // scale 与 opacity 随起伏同步放大提亮，才能把平直网格演出“近亮远暗、峰涌谷沉”的立体海浪
    wave1: {
      period: 8.6,
      freqU: 1.05,
      freqV: 0.28,
      arcV: 0.06,
      ampBaseWide: 17.0,
      ampBaseNarrow: 11.6,
      scaleMin: 0.74,
      scaleMax: 1.28,
      opMin: 0.48,
    },
    wave2: {
      period: 6.3,
      freqU: -0.22,
      freqV: 0.9,
      arcU: 0.05,
      ampBaseWide: 11.5,
      ampBaseNarrow: 8.0,
      scaleMin: 0.8,
      scaleMax: 1.22,
      opMin: 0.58,
    },
  },
};

/**
 * 构建零静态山峰的双波叠加 3D 动态粒子海（v2 重做必读的 3 条防踩坑架构约束）
 * 1. 【严禁写死静态山峰（已证伪：d77ba45 / 17d9061）】
 *    绝不可把约 90px 的地形起伏与明暗差写死在初始坐标里、只靠几像素动画微振，那样会导致“高的永远高、低的永远低”，像假山原地抖动而非海浪推进；
 *    静态基准面必须严格归零为平整平面（worldY = 0），100% 由动画相位驱动全海面的峰谷流转。
 * 2. 【必须保留三层节点嵌套：<g translate(sx,sy)> -> <g 主波> -> <circle 次波 r="...">】
 *    - 外层 translate(sx,sy) 把局部坐标原点归零到每个圆点自身圆心 (0,0)，共用 CSS 的 transform-origin: 0 0 才能原地 scale 而不绕画布原点乱飞
 *      （若为 600+ 个点分别内联写死不同 transform-origin，会显著撑大 SVG 体积）；
 *    - 中层 <g> 与内层 <circle> 必须分开嵌套，因为单元素上两个 CSS @keyframes 无法同时叠加 transform（后者会直接覆盖前者）；
 *      分开嵌套后，浏览器 GPU 合成器自动完成 y1+y2 叠加、s1*s2 与 op1*op2 相乘，仅用 2×10 组关键帧即可实现双波实时干涉。
 * 3. 【严禁 4 帧 linear 椭圆轨道与粗颗粒景深分层（已证伪：3e48dc8）】
 *    4 个 linear 关键帧在 25%/75% 处会产生速度突变，点阵会走出菱形折角；硬切 3 档景深振幅则在交界行形成撕裂断层（见下方 10 档 + 正弦缓动）。
 */
function buildDynamicParticleOcean(width, height, narrow, variantKey) {
  const preset = OCEAN_VARIANTS[variantKey];
  if (!preset) {
    throw new Error(`未知的海浪预设: ${variantKey}`);
  }

  const cols = narrow ? preset.colsNarrow : preset.colsWide;
  const rows = narrow ? preset.rowsNarrow : preset.rowsWide;
  const spanX = narrow ? preset.spanXNarrow : preset.spanXWide;
  const spanZ = narrow ? preset.spanZNarrow : preset.spanZWide;
  const fov = narrow ? preset.fovNarrow : preset.fovWide;
  const centerX = width * (narrow ? preset.centerXRatioNarrow : preset.centerXRatioWide);
  const centerY = height * (narrow ? preset.centerYRatioNarrow : preset.centerYRatioWide);

  const cosYaw = Math.cos(preset.yaw);
  const sinYaw = Math.sin(preset.yaw);
  const sinTilt = Math.sin(preset.tilt);
  const cosTilt = Math.cos(preset.tilt);

  // 40 档相位 + 10 档景深通过短 class 复用 CSS 规则：避免为几百个节点逐个内联 style 撑爆体积；10 档相邻振幅差仅约 1px，消除 3 档硬切时的行间撕裂
  const phaseSteps = 40;
  const depthBands = 10;

  const rawPoints = [];
  let minPersp = Infinity;
  let maxPersp = -Infinity;

  // 第一遍先投影完全平整的 3D 海平面（worldY = 0）并统计 minPersp/maxPersp，第二遍才能把每个点线性映射到 10 档连续景深中
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const u = col / (cols - 1) - 0.5; // -0.5（左）.. +0.5（右）
      const v = row / (rows - 1) - 0.5; // -0.5（远）.. +0.5（近）

      const rawX = u * spanX;
      const rawZ = v * spanZ;

      // 水平旋转 yaw（0.22 rad，约 12.6°）形成 3/4 斜向透视视角：右侧靠近前景波浪恢弘，左侧远退自然让出文字留白
      const worldX = rawX * cosYaw - rawZ * sinYaw;
      const worldZ = rawX * sinYaw + rawZ * cosYaw;

      // 下限钳制 150 防止未来调大 spanZ 时相机距离过近引发除零或透视倒置
      const camZ = Math.max(150, preset.camDist - worldZ * cosTilt);
      const persp = fov / camZ;

      const sx = centerX + worldX * persp;
      const sy = centerY + worldZ * sinTilt * persp;

      if (sx < -16 || sx > width + 16 || sy < -16 || sy > height + 16) continue;

      // 四周平滑羽化，避免网格边缘像刀切一样生硬
      const edgeX = 1 - Math.pow(Math.abs(u * 2), preset.edgePowX);
      const edgeZ = 1 - Math.pow(Math.abs(v * 2), preset.edgePowZ);
      let envelope = clamp(edgeX * edgeZ, 0, 1);

      // 左下角 Slogan 区域柔和压暗，与叠加在上层的 textShield 遮罩构成双重护底（窄版文字占宽比例更大，故 shieldX 放宽至 0.78）
      const shieldX = narrow ? 0.78 : 0.48;
      if (sx < width * shieldX && sy > height * 0.48) {
        const dx = clamp((width * shieldX - sx) / (width * 0.28), 0, 1);
        const dy = clamp((sy - height * 0.48) / (height * 0.26), 0, 1);
        envelope *= 1 - 0.78 * dx * dy;
      }

      // 剔除几乎不可见的边缘微粒，既减小 SVG 文件体积也省去无效合成层
      if (envelope < 0.08) continue;

      if (persp < minPersp) minPersp = persp;
      if (persp > maxPersp) maxPersp = persp;

      rawPoints.push({ u, v, sx, sy, persp, envelope });
    }
  }

  const perspSpan = Math.max(0.01, maxPersp - minPersp);
  const w1 = preset.wave1;
  const w2 = preset.wave2;
  const amp1Base = narrow ? w1.ampBaseNarrow : w1.ampBaseWide;
  const amp2Base = narrow ? w2.ampBaseNarrow : w2.ampBaseWide;

  const dotElements = [];

  for (const pt of rawPoints) {
    const perspNorm = clamp((pt.persp - minPersp) / perspSpan, 0, 1);
    const dBand = Math.min(depthBands - 1, Math.floor(perspNorm * depthBands));

    // 主涌浪相位（由左后向右前平稳推进，带轻微自然弧度）
    const rawP1 =
      (pt.u + 0.5) * w1.freqU +
      (pt.v + 0.5) * w1.freqV +
      w1.arcV * Math.sin((pt.v + 0.5) * Math.PI);
    // 必须用 x - Math.floor(x) 而非 x % 1：次涌浪 freqU 为负值，rawP2 可能为负，JS 负数取余会产出负索引与非法 .q-1 选择器
    const frac1 = rawP1 - Math.floor(rawP1);
    const p1 = Math.min(phaseSteps - 1, Math.floor(frac1 * phaseSteps));

    // 交叉次涌浪相位（与主涌浪交织干涉，打破单向平行横杠感）
    const rawP2 =
      (pt.u + 0.5) * w2.freqU +
      (pt.v + 0.5) * w2.freqV +
      w2.arcU * Math.sin((pt.u + 0.5) * Math.PI);
    const frac2 = rawP2 - Math.floor(rawP2);
    const p2 = Math.min(phaseSteps - 1, Math.floor(frac2 * phaseSteps));

    // 静态基础半径仅反映相机远近距离（不含任何写死的假山高度），真实波峰膨胀完全交给动态 scale
    const r = r2(clamp(preset.baseRadius + perspNorm * preset.perspRadiusGain, 0.72, 1.55));
    // 近满不透明的内部粒子省略 opacity 属性，削减重复属性字符以控制 SVG 体积
    const opAttr = pt.envelope >= 0.96 ? '' : ` opacity="${r2(pt.envelope)}"`;

    dotElements.push(
      `<g transform="translate(${r1(pt.sx)},${r1(pt.sy)})"${opAttr}><g class="a${dBand} p${p1}"><circle class="b${dBand} q${p2}" r="${r}"/></g></g>`
    );
  }

  // 按透视比例生成 10 档平滑递进的双波振幅（乘以 cosTilt 把世界竖直振幅投影到俯视屏幕平面）
  // 关键防踩坑：
  // 1. 必须用“0%/100% <-> 50% 两端点 + cubic-bezier(0.37, 0, 0.63, 1) 正弦缓动”，禁止改回 4 帧 linear 椭圆轨道（3e48dc8 已证伪会走出菱形折角）；
  // 2. SVG 纵轴向下为正：+a 代表沉入波谷（配套 scaleMin 缩小与 opMin 变暗），-a 代表隆起波峰（配套 scaleMax 放大与 opacity=1 提亮），切勿正负写反。
  const depthKeyframes = Array.from({ length: depthBands }, (_, d) => {
    const t = (d + 0.5) / depthBands;
    const perspFactor = 0.52 + t * 0.86; // 0.56 .. 1.34
    const a1 = r1(amp1Base * perspFactor * cosTilt);
    const a2 = r1(amp2Base * perspFactor * cosTilt);
    return `
    @keyframes w1d${d} {
      0%, 100% { transform: translateY(${a1}px) scale(${w1.scaleMin}); opacity: ${w1.opMin}; }
      50% { transform: translateY(${-a1}px) scale(${w1.scaleMax}); opacity: 1; }
    }
    @keyframes w2d${d} {
      0%, 100% { transform: translateY(${a2}px) scale(${w2.scaleMin}); opacity: ${w2.opMin}; }
      50% { transform: translateY(${-a2}px) scale(${w2.scaleMax}); opacity: 1; }
    }
    .a${d} { animation: w1d${d} ${w1.period}s cubic-bezier(0.37, 0, 0.63, 1) infinite; }
    .b${d} { animation: w2d${d} ${w2.period}s cubic-bezier(0.37, 0, 0.63, 1) infinite; }`;
  }).join('');

  // 必须使用非正数（<= 0）的 animation-delay：让全海面在 t=0 首帧即刻处于错落波形中，而非集体停在 0% 等延迟；
  // (phaseSteps - i) % phaseSteps 让空间索引越靠右前的点时间相位越滞后，波峰才会向着右前前景推进
  const phase1Css = Array.from({ length: phaseSteps }, (_, i) => {
    const wrapped = (phaseSteps - i) % phaseSteps;
    return `.p${i}{animation-delay:${r2((-wrapped * w1.period) / phaseSteps)}s}`;
  }).join('');

  const phase2Css = Array.from({ length: phaseSteps }, (_, i) => {
    const wrapped = (phaseSteps - i) % phaseSteps;
    return `.q${i}{animation-delay:${r2((-wrapped * w2.period) / phaseSteps)}s}`;
  }).join('');

  const allAnimSelectors = [
    ...Array.from({ length: depthBands }, (_, d) => `.a${d}`),
    ...Array.from({ length: depthBands }, (_, d) => `.b${d}`),
  ].join(',');

  // 开启减少动画偏好时使用 paused 定格在负延迟首帧的立体 3D 海浪姿态，避免回退成死板平面
  const css = `
    ${allAnimSelectors} { transform-origin: 0 0; }
    ${depthKeyframes}
    ${phase1Css}
    ${phase2Css}
    @media (prefers-reduced-motion: reduce) {
      ${allAnimSelectors} { animation-play-state: paused !important; }
    }
  `;

  const markup = `<g fill="#ebf1fa">\n      ${dotElements.join('\n      ')}\n    </g>`;
  return { css, markup };
}

/**
 * 渲染单张完整 SVG 卡片（按需求始终固定深黑卡片，不随 GitHub 深浅主题切换反白，仅靠细描边与页面分界）
 */
function renderCard(cfg, variantKey, mode) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900;
  const H = narrow ? 300 : 340;
  const R = narrow ? 14 : 16;
  const padX = narrow ? 28 : 54;
  const topY = narrow ? 42 : 52;

  const { css, markup } = buildDynamicParticleOcean(W, H, narrow, variantKey);
  const p = cfg.palette;
  const slogan = cfg.slogan;

  // 按产品约定采用左对齐非对称构图并去掉右下角哲学家落款（2026-12-15 Warren 确认移除 C. G. Jung 署名）
  const sloganSize = narrow ? 17.5 : 24;
  const line1Y = narrow ? 222 : 248;
  const line2Y = narrow ? 248 : 282;

  // 署名旁几何微标用原生 <circle> 拼接而不外链图标，既保持 SVG 零外部依赖，也与粒子点阵在视觉语言上统一
  const markX = padX;
  const markY = topY - 8;
  const emblem = `
    <g opacity="0.88">
      <circle cx="${markX}" cy="${markY}" r="1.6" fill="${p.textPrimary}"/>
      <circle cx="${markX + 5.5}" cy="${markY}" r="1.2" fill="${p.textSecondary}"/>
      <circle cx="${markX}" cy="${markY + 5.5}" r="1.2" fill="${p.textSecondary}"/>
      <circle cx="${markX + 5.5}" cy="${markY + 5.5}" r="1.6" fill="${p.textPrimary}"/>
    </g>
  `;

  // 卡片圆角裁剪与边缘防裁细节：
  // - cardClip 与最外层边框均内缩 0.5px、宽高减 1px，避免 1px 描边骑在 viewBox 边缘被切掉一半发虚；
  // - textShield 渐变必须盖在粒子图层之上，为左下角 Slogan 提供最后一层暗部对比度兜底（防止高光波峰压字）。
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cfg.username)} — ${esc(slogan.line1)} ${esc(slogan.line2Prefix + slogan.line2Accent)}">
  <title>${esc(cfg.username)} — ${esc(slogan.line1)} ${esc(slogan.line2Prefix + slogan.line2Accent)}</title>
  <defs>
    <clipPath id="cardClip">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${R}"/>
    </clipPath>
    <radialGradient id="bgGlow" cx="66%" cy="44%" r="72%">
      <stop offset="0%" stop-color="${p.bgCenter}"/>
      <stop offset="100%" stop-color="${p.bgEdge}"/>
    </radialGradient>
    <radialGradient id="textShield" cx="18%" cy="84%" r="54%">
      <stop offset="0%" stop-color="${p.bgEdge}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${p.bgEdge}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <style>${css}</style>

  <g clip-path="url(#cardClip)">
    <rect width="${W}" height="${H}" fill="url(#bgGlow)"/>
    ${markup}
    <rect width="${W}" height="${H}" fill="url(#textShield)"/>
  </g>

  <!-- 极细内描边，确保卡片在 GitHub 浅色与深色页面上均有克制的轮廓边界 -->
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${R}" fill="none" stroke="${p.border}" stroke-width="1"/>

  <!-- 署名区域（左上角非对称排布） -->
  ${emblem}
  <text x="${padX + 16}" y="${topY}" fill="${p.username}" font-family="${FONT_SANS}" font-size="${narrow ? 12.5 : 13.5}" font-weight="500" letter-spacing="0.08em">${esc(cfg.username)}</text>

  <!-- Slogan 主文案（左下角非居中排布，纯英文无落款） -->
  <text x="${padX}" y="${line1Y}" fill="${p.textPrimary}" font-family="${FONT_SANS}" font-size="${sloganSize}" font-weight="300" letter-spacing="-0.02em">${esc(slogan.line1)}</text>
  <text x="${padX}" y="${line2Y}" font-family="${FONT_SANS}" font-size="${sloganSize}" font-weight="300" letter-spacing="-0.02em"><tspan fill="${p.textSecondary}">${esc(slogan.line2Prefix)}</tspan><tspan fill="${p.textPrimary}" font-weight="400">${esc(slogan.line2Accent)}</tspan></text>
</svg>
`;
}

function renderReadme(cfg) {
  const alt = `${cfg.username} — ${cfg.slogan.line1} ${cfg.slogan.line2Prefix}${cfg.slogan.line2Accent}`;
  // GitHub README 会剥离内联 <style> 与媒体查询，只能借原生 <picture><source media="(max-width: 600px)"> 切换手机窄版；
  // 必须使用 ./assets/ 相对路径，才能在分支预览及 Fork 仓库下正常加载而不依赖外部图床
  return `<!-- 由 scripts/render.mjs 根据 data/config.json 自动生成，请修改配置文件而非直接手改本文件 -->

<p>
  <picture>
    <source media="(max-width: 600px)" srcset="./assets/hero-narrow.svg">
    <img src="./assets/hero-wide.svg" alt="${esc(alt)}" width="100%">
  </picture>
</p>
`;
}

async function main() {
  const cfg = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));

  // 每次重建前清空 assets/：因为后续 verify.mjs 会全量扫描目录内所有 *.svg，若残留旧版本预览小样会误触发安全或体积告警
  await rm(ASSETS_DIR, { recursive: true, force: true });
  await mkdir(ASSETS_DIR, { recursive: true });

  await writeFile(new URL('hero-wide.svg', ASSETS_DIR), renderCard(cfg, cfg.activeVariant, 'wide'), 'utf8');
  await writeFile(new URL('hero-narrow.svg', ASSETS_DIR), renderCard(cfg, cfg.activeVariant, 'narrow'), 'utf8');

  // 定稿后 config.json 已将 generatePreviewVariants 设为 false；保留该分支方便未来多变体对比时直接通过配置开启
  if (cfg.generatePreviewVariants) {
    for (const key of Object.keys(OCEAN_VARIANTS)) {
      await writeFile(new URL(`preview-${key}-wide.svg`, ASSETS_DIR), renderCard(cfg, key, 'wide'), 'utf8');
      await writeFile(new URL(`preview-${key}-narrow.svg`, ASSETS_DIR), renderCard(cfg, key, 'narrow'), 'utf8');
    }
  }

  await writeFile(README_PATH, renderReadme(cfg), 'utf8');
  // works 为 config.json 预留的未来作品区扩展开关，v1 阶段恒为关闭且暂不生成对应区域，仅在日志中提示状态
  console.log(`渲染完成：当前主方案 = ${cfg.activeVariant}，预留作品区 = ${cfg.works?.enabled ? '开启' : '关闭'}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
