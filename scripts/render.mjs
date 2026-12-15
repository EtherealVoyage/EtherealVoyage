// 本地纯零依赖 SVG 与 README 生成脚本
// 设计原因：GitHub 主页禁止运行 JS 且外链卡片易裂图，因此用 Node.js 3D 透视投影直接生成带原生 CSS 行进波动画的静态 SVG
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

// 三档真实行进水波动效参数，用于本地预览对比“动到什么程度最合适”
// 采用 Gerstner（格斯特纳）椭圆轨道模拟真实水波：水点在波峰向前抬升变亮，在波谷向后回落变暗
const OCEAN_PRESETS = {
  'ocean-gentle': {
    label: 'B1 · 轻柔潮汐',
    period: 6.4,
    phaseSteps: 28,
    wavelengths: 1.85,
    ampY: [4.2, 7.2, 10.5], // 远 / 中 / 近三层景深波幅（px）
    ampX: [1.6, 2.8, 4.2],
    minOpacity: 0.42,
    crossWave: false,
  },
  'ocean-rolling': {
    label: 'B2 · 真实涌浪',
    period: 5.0,
    phaseSteps: 32,
    wavelengths: 2.15,
    ampY: [6.0, 10.8, 16.0],
    ampX: [2.4, 4.4, 6.6],
    minOpacity: 0.3,
    crossWave: false,
  },
  'ocean-cross': {
    label: 'B3 · 双波交错',
    period: 4.6,
    phaseSteps: 32,
    wavelengths: 2.35,
    ampY: [6.5, 11.8, 17.5],
    ampX: [2.8, 5.0, 7.4],
    minOpacity: 0.28,
    crossWave: true, // 叠加第二组斜向错频涟漪，增强深海流动层次
  },
};

/**
 * 构建 3D 透视点阵海浪（真实行进波版）
 * 为什么分 3 层景深 × 28~32 连续相位切片：
 * - 单纯少量分组做上下位移会像“固态网格整体浮动”；
 * - 细分连续相位 + 椭圆轨迹（X/Y 90度相位差）+ 波峰亮度同步滚过，才能在纯 CSS 中呈现真实的涌浪推进感，且保持体积精简流畅。
 */
function buildOceanWave(width, height, narrow, presetKey) {
  const preset = OCEAN_PRESETS[presetKey];
  if (!preset) {
    throw new Error(`未知的海浪预设: ${presetKey}`);
  }

  const cols = narrow ? 24 : 38;
  const rows = narrow ? 15 : 19;
  const steps = preset.phaseSteps;
  const depthCount = 3; // 0: 远景, 1: 中景, 2: 近景

  // buckets[depth][phase] 存放对应景深与相位切片的所有点
  const buckets = Array.from({ length: depthCount }, () =>
    Array.from({ length: steps }, () => [])
  );
  // 若启用双波交错，部分斜向波峰点分配到次波层
  const secondaryBuckets = preset.crossWave
    ? Array.from({ length: 16 }, () => [])
    : null;

  // 透视相机参数：保持 Warren 认可的 3D 漂浮海面形态，重心居中偏右，左侧给文字留白
  const fov = narrow ? 330 : 480;
  const centerX = narrow ? width * 0.56 : width * 0.64;
  const centerY = narrow ? height * 0.42 : height * 0.46;
  const tilt = 0.58;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const u = col / (cols - 1) - 0.5; // -0.5 .. 0.5（左右）
      const v = row / (rows - 1) - 0.5; // -0.5 .. 0.5（远近）

      const worldX = u * (narrow ? 430 : 760);
      const worldZ = v * (narrow ? 280 : 380);

      // 保留自然起伏的基础地形轮廓（静态构图美感）
      const baseContour =
        Math.sin(u * 5.8 + v * 2.4) * 16 +
        Math.cos(u * 3.6 - v * 5.2) * 11;

      const rotY = baseContour * cosT - worldZ * sinT;
      const rotZ = baseContour * sinT + worldZ * cosT + 380;

      const scale = fov / Math.max(120, rotZ);
      const sx = centerX + worldX * scale;
      const sy = centerY + rotY * scale;

      if (sx < -14 || sx > width + 14 || sy < -14 || sy > height + 14) continue;

      // 边缘柔化，避免点阵在画布边缘生硬截断
      const edgeX = 1 - Math.pow(Math.abs(u * 2), 2.5);
      const edgeY = 1 - Math.pow(Math.abs(v * 2), 2.3);
      const edgeFade = clamp(edgeX * edgeY, 0, 1);

      const depthNorm = clamp((scale - 0.65) / 0.9, 0, 1);
      const contourNorm = clamp((baseContour + 27) / 54, 0, 1);
      let alpha = (0.18 + contourNorm * 0.44 + depthNorm * 0.38) * edgeFade;

      // 避让左下角 Slogan 文字区，确保高可读性
      if (sx < width * (narrow ? 0.72 : 0.46) && sy > height * 0.56) {
        alpha *= 0.22;
      }
      if (alpha < 0.08) continue;

      const radius = r2(clamp(0.75 + scale * (0.68 + contourNorm * 0.85), 0.7, 2.35));
      const fill =
        depthNorm > 0.62 || contourNorm > 0.72
          ? '#f1f5f9'
          : depthNorm > 0.34
            ? '#cbd5e1'
            : '#64748b';

      const dot = `<circle cx="${r1(sx)}" cy="${r1(sy)}" r="${radius}" fill="${fill}" opacity="${r2(clamp(alpha, 0.08, 0.96))}"/>`;

      // 按透视深度分为 3 档：近处波幅大、远处波幅小，呈现真实 3D 纵深波动
      const depthTier = depthNorm > 0.64 ? 2 : depthNorm > 0.34 ? 1 : 0;

      // 沿斜前方传播的连续相位：相邻列与行平滑递增，形成真正向前滚动的波峰
      const waveCoord = (u + 0.5) * preset.wavelengths + (v + 0.5) * 0.65;
      const phase = ((Math.floor(waveCoord * steps) % steps) + steps) % steps;

      if (preset.crossWave && (col + row) % 3 === 0) {
        // 次波沿反斜向传播，与主波交织出自然海面碎浪感
        const secCoord = (u + 0.5) * 1.6 - (v + 0.5) * 1.25;
        const secPhase = ((Math.floor(secCoord * 16) % 16) + 16) % 16;
        secondaryBuckets[secPhase].push(dot);
      } else {
        buckets[depthTier][phase].push(dot);
      }
    }
  }

  // 生成 3 档景深的 Gerstner 椭圆轨道动画（0%波峰亮起 -> 25%前推下落 -> 50%波谷变暗 -> 75%回拉抬升）
  const scaleNarrow = narrow ? 0.72 : 1;
  const keyframesCss = [0, 1, 2]
    .map((d) => {
      const ay = r1(preset.ampY[d] * scaleNarrow);
      const ax = r1(preset.ampX[d] * scaleNarrow);
      const midOp = r2((1 + preset.minOpacity) * 0.52);
      return `
    @keyframes waveD${d} {
      0%, 100% { transform: translate(0px, ${-ay}px); opacity: 1; }
      25% { transform: translate(${ax}px, 0px); opacity: ${midOp}; }
      50% { transform: translate(0px, ${ay}px); opacity: ${preset.minOpacity}; }
      75% { transform: translate(${-ax}px, 0px); opacity: ${midOp}; }
    }
    .wd${d} { animation: waveD${d} ${preset.period}s linear infinite; }`;
    })
    .join('\n');

  const phaseCss = Array.from({ length: steps }, (_, i) => {
    const delay = r2((-i * preset.period) / steps);
    return `.ph-${i} { animation-delay: ${delay}s; }`;
  }).join('\n    ');

  let secondaryCss = '';
  let secondaryMarkup = '';
  if (preset.crossWave) {
    const secPeriod = r2(preset.period * 1.37);
    const say = r1(11.5 * scaleNarrow);
    const sax = r1(4.2 * scaleNarrow);
    secondaryCss = `
    @keyframes waveCross {
      0%, 100% { transform: translate(${-sax}px, ${-say}px); opacity: 0.98; }
      25% { transform: translate(0px, 0px); opacity: 0.56; }
      50% { transform: translate(${sax}px, ${say}px); opacity: 0.24; }
      75% { transform: translate(0px, 0px); opacity: 0.58; }
    }
    .wsec { animation: waveCross ${secPeriod}s linear infinite; }
    ${Array.from({ length: 16 }, (_, i) => `.sp-${i} { animation-delay: ${r2((-i * secPeriod) / 16)}s; }`).join('\n    ')}
    `;
    secondaryMarkup = secondaryBuckets
      .map((items, i) => (items.length ? `<g class="wsec sp-${i}">${items.join('')}</g>` : ''))
      .filter(Boolean)
      .join('\n    ');
  }

  const primaryMarkup = buckets
    .map((phases, d) =>
      phases
        .map((items, i) => (items.length ? `<g class="wd${d} ph-${i}">${items.join('')}</g>` : ''))
        .filter(Boolean)
        .join('\n    ')
    )
    .filter(Boolean)
    .join('\n    ');

  const css = `
    ${keyframesCss}
    ${phaseCss}
    ${secondaryCss}
  `;

  const markup = secondaryMarkup ? `${primaryMarkup}\n    ${secondaryMarkup}` : primaryMarkup;
  return { css, markup };
}

/**
 * 渲染单张完整 SVG 卡片（固定深黑卡片，适配 GitHub 浅色与深色页面）
 */
function renderCard(cfg, presetKey, mode) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900;
  const H = narrow ? 300 : 340;
  const R = narrow ? 14 : 16;
  const padX = narrow ? 28 : 54;
  const topY = narrow ? 42 : 52;

  const { css, markup } = buildOceanWave(W, H, narrow, presetKey);
  const p = cfg.palette;
  const slogan = cfg.slogan;

  // 非居中左对齐排版，去掉哲学家落款后底部留白更纯粹
  const sloganSize = narrow ? 17.5 : 24;
  const line1Y = narrow ? 222 : 248;
  const line2Y = narrow ? 248 : 282;

  const motionCss = `
    ${css}
    @media (prefers-reduced-motion: reduce) {
      .wd0, .wd1, .wd2, .wsec { animation: none !important; }
    }
  `;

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
    <radialGradient id="bgGlow" cx="68%" cy="42%" r="72%">
      <stop offset="0%" stop-color="${p.bgCenter}"/>
      <stop offset="100%" stop-color="${p.bgEdge}"/>
    </radialGradient>
    <radialGradient id="textShield" cx="18%" cy="84%" r="54%">
      <stop offset="0%" stop-color="${p.bgEdge}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${p.bgEdge}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <style>${motionCss}</style>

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
    for (const key of Object.keys(OCEAN_PRESETS)) {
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
