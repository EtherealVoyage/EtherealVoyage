// 本地纯零依赖 SVG 与 README 生成脚本
// 设计原因：GitHub 主页禁止运行 JS，因此复刻 Three.js webgl_points_waves / Framer 粒子海浪的双波叠加数学模型：
// 1. 静态基准面为完全平整的 3D 透视海平面（y = 0），绝不把山峰山谷写死在初始坐标里，彻底消除“高的永远高、低的永远低”；
// 2. 通过两层嵌套 CSS 纯正弦动画实时叠加两组不同方向、不同周期的行进波，并同步驱动圆点缩放（scale）与明暗（opacity），
//    使任意波峰都能完整沉入深暗谷底、任意波谷都能完整隆起为洁白浪尖，且全程仅触发浏览器 GPU 合成层（高帧率零重绘）。
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';

const ROOT = new URL('..', import.meta.url);
const CONFIG_PATH = new URL('data/config.json', ROOT);
const ASSETS_DIR = new URL('assets/', ROOT);
const README_PATH = new URL('README.md', ROOT);

// 现代几何无衬线字体栈：在未安装外置字形轮廓库前，优先调用各系统最干净的现代无衬线字体
const FONT_SANS = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// 三款业界经典 3D 点阵波浪模板原型（全部基于零静态山峰 + 双波实时干涉叠加）
const OCEAN_VARIANTS = {
  'ocean-silk': {
    label: '方案 1 · Framer 丝绸流带点阵波（Silk Ribbon Wave · 当前默认）',
    colsWide: 52,
    rowsWide: 14,
    colsNarrow: 35,
    rowsNarrow: 12,
    spanXWide: 690,
    spanZWide: 300,
    spanXNarrow: 455,
    spanZNarrow: 250,
    tilt: 0.25, // 约 14° 平视掠射视角，14 条流线随波峰翻卷聚拢出丝绸光泽带
    yaw: 0.2,
    camDist: 510,
    fovWide: 470,
    fovNarrow: 375,
    centerXRatioWide: 0.6,
    centerYRatioWide: 0.48,
    centerXRatioNarrow: 0.58,
    centerYRatioNarrow: 0.43,
    baseRadius: 0.9,
    perspRadiusGain: 0.5,
    edgePowX: 3.6,
    edgePowZ: 3.6,
    // 主波（横向长跨度扭转流带）+ 次波（交叉错频起伏），非公度周期保证约 5 分钟内波形持续自然演化不机械重复
    wave1: {
      period: 6.6,
      freqU: 1.35,
      freqV: 0.58,
      arcV: 0.08,
      ampBaseWide: 22.0,
      ampBaseNarrow: 15.0,
      scaleMin: 0.72,
      scaleMax: 1.3,
      opMin: 0.46,
    },
    wave2: {
      period: 4.9,
      freqU: -0.46,
      freqV: 0.92,
      arcU: 0.06,
      ampBaseWide: 13.0,
      ampBaseNarrow: 8.8,
      scaleMin: 0.78,
      scaleMax: 1.24,
      opMin: 0.56,
    },
  },
  'ocean-threejs': {
    label: '方案 2 · Three.js 经典 3D 粒子海（Classic Particle Ocean）',
    colsWide: 42,
    rowsWide: 18,
    colsNarrow: 29,
    rowsNarrow: 15,
    spanXWide: 670,
    spanZWide: 350,
    spanXNarrow: 445,
    spanZNarrow: 280,
    tilt: 0.34, // 约 19.5° 低仰角远眺辽阔海面
    yaw: 0.24,
    camDist: 520,
    fovWide: 470,
    fovNarrow: 375,
    centerXRatioWide: 0.6,
    centerYRatioWide: 0.47,
    centerXRatioNarrow: 0.58,
    centerYRatioNarrow: 0.43,
    baseRadius: 0.86,
    perspRadiusGain: 0.56,
    edgePowX: 3.2,
    edgePowZ: 3.0,
    // 复刻 Three.js webgl_points_waves 双轴正交波 sin(kx*x + t) + cos(kz*z + t)
    wave1: {
      period: 6.2,
      freqU: 1.48,
      freqV: 0.22,
      arcV: 0.05,
      ampBaseWide: 19.5,
      ampBaseNarrow: 13.2,
      scaleMin: 0.7,
      scaleMax: 1.32,
      opMin: 0.42,
    },
    wave2: {
      period: 4.7,
      freqU: -0.24,
      freqV: 1.28,
      arcU: 0.05,
      ampBaseWide: 14.0,
      ampBaseNarrow: 9.6,
      scaleMin: 0.76,
      scaleMax: 1.25,
      opMin: 0.52,
    },
  },
  'ocean-horizon': {
    label: '方案 3 · 深海慢镜宽幅巨浪（Deep Horizon Swell）',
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
    centerXRatioWide: 0.6,
    centerYRatioWide: 0.47,
    centerXRatioNarrow: 0.58,
    centerYRatioNarrow: 0.43,
    baseRadius: 0.88,
    perspRadiusGain: 0.54,
    edgePowX: 3.2,
    edgePowZ: 3.0,
    // 超长波长 + 慢镜头周期：海面每次只缓缓托起一道宽阔圆润的大弧浪，气场沉稳不碎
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
 * 构建零静态山峰的双波叠加 3D 动态粒子海
 * 为什么采用三层节点 <g translate(sx,sy)> -> <g 主波> -> <circle 次波 r="...">：
 * - 外层固定平静 3D 海面透视基准点 (sx, sy)，使内层局部坐标原点严格落在每个圆点自身圆心 (0, 0)，scale 缩放绝不漂移；
 * - 中层与内层分别承载主涌浪和交叉次涌浪的纯正弦位移、点径膨胀与光泽呼吸，浏览器自动合成 y1 + y2 双波干涉，峰谷 100% 动态流转。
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

  const phaseSteps = 40;
  const depthBands = 10;

  const rawPoints = [];
  let minPersp = Infinity;
  let maxPersp = -Infinity;

  // 第一遍：投影完全平整的 3D 海平面（worldY = 0），记录每个点的透视比例以分配连续景深振幅
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const u = col / (cols - 1) - 0.5; // -0.5（左）.. +0.5（右）
      const v = row / (rows - 1) - 0.5; // -0.5（远）.. +0.5（近）

      const rawX = u * spanX;
      const rawZ = v * spanZ;

      // 水平旋转约 13°~16° 形成优雅的 3/4 斜向透视视角：右侧靠近前景波浪恢弘，左侧远退自然让出文字留白
      const worldX = rawX * cosYaw - rawZ * sinYaw;
      const worldZ = rawX * sinYaw + rawZ * cosYaw;

      const camZ = Math.max(150, preset.camDist - worldZ * cosTilt);
      const persp = fov / camZ;

      const sx = centerX + worldX * persp;
      const sy = centerY + worldZ * sinTilt * persp;

      if (sx < -16 || sx > width + 16 || sy < -16 || sy > height + 16) continue;

      // 四周平滑羽化，避免网格边缘像刀切一样生硬
      const edgeX = 1 - Math.pow(Math.abs(u * 2), preset.edgePowX);
      const edgeZ = 1 - Math.pow(Math.abs(v * 2), preset.edgePowZ);
      let envelope = clamp(edgeX * edgeZ, 0, 1);

      // 左下角英文 Slogan 区域柔和压暗，配合顶部 textShield 渐变保证大波峰滚过时文字依然清晰锐利
      const shieldX = narrow ? 0.78 : 0.48;
      if (sx < width * shieldX && sy > height * 0.48) {
        const dx = clamp((width * shieldX - sx) / (width * 0.28), 0, 1);
        const dy = clamp((sy - height * 0.48) / (height * 0.26), 0, 1);
        envelope *= 1 - 0.78 * dx * dy;
      }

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
    // 10 级细腻景深档位：相邻档位振幅差仅约 1px，既还原近大远小的真实 3D 透视，又绝不会出现层间撕裂断层
    const dBand = Math.min(depthBands - 1, Math.floor(perspNorm * depthBands));

    // 主涌浪相位（由左后向右前平稳推进，带轻微自然弧度）
    const rawP1 =
      (pt.u + 0.5) * w1.freqU +
      (pt.v + 0.5) * w1.freqV +
      w1.arcV * Math.sin((pt.v + 0.5) * Math.PI);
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
    const opAttr = pt.envelope >= 0.96 ? '' : ` opacity="${r2(pt.envelope)}"`;

    dotElements.push(
      `<g transform="translate(${r1(pt.sx)},${r1(pt.sy)})"${opAttr}><g class="a${dBand} p${p1}"><circle class="b${dBand} q${p2}" r="${r}"/></g></g>`
    );
  }

  // 按透视比例生成 10 档平滑递进的双波振幅（远处天际线微澜起伏，近处前景波浪饱满翻涌）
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
 * 渲染单张完整 SVG 卡片（固定深黑卡片，适配 GitHub 浅色与深色页面）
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

  // 非居中左对齐排版，无右下角落款
  const sloganSize = narrow ? 17.5 : 24;
  const line1Y = narrow ? 222 : 248;
  const line2Y = narrow ? 248 : 282;

  // 左上角极简 4 点几何微标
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

  // 每次重建前清空 assets/，防止旧小样残留孤儿 SVG 文件
  await rm(ASSETS_DIR, { recursive: true, force: true });
  await mkdir(ASSETS_DIR, { recursive: true });

  await writeFile(new URL('hero-wide.svg', ASSETS_DIR), renderCard(cfg, cfg.activeVariant, 'wide'), 'utf8');
  await writeFile(new URL('hero-narrow.svg', ASSETS_DIR), renderCard(cfg, cfg.activeVariant, 'narrow'), 'utf8');

  if (cfg.generatePreviewVariants) {
    for (const key of Object.keys(OCEAN_VARIANTS)) {
      await writeFile(new URL(`preview-${key}-wide.svg`, ASSETS_DIR), renderCard(cfg, key, 'wide'), 'utf8');
      await writeFile(new URL(`preview-${key}-narrow.svg`, ASSETS_DIR), renderCard(cfg, key, 'narrow'), 'utf8');
    }
  }

  await writeFile(README_PATH, renderReadme(cfg), 'utf8');
  console.log(`渲染完成：当前主方案 = ${cfg.activeVariant}，预留作品区 = ${cfg.works?.enabled ? '开启' : '关闭'}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
