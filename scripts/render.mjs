// 本地纯零依赖 SVG 与 README 生成脚本
// 设计原因：GitHub 主页禁止运行 JS 且外链卡片易裂图，因此用 Node.js 3D 透视投影直接生成带原生 CSS 正弦动画的静态 SVG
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

// 三组对比预设：1 组初版还原基线 + 2 组平滑纯正弦行进波（消除菱形折角与景深硬断层）
const OCEAN_VARIANTS = {
  'ocean-original': {
    mode: 'original',
    label: '对照组 1 · 初版方案 B 还原（d77ba45 去落款）',
  },
  'ocean-sine': {
    mode: 'sine',
    label: '优化组 2 · 平滑纯正弦行进波（标准版）',
    period: 5.6,
    phaseSteps: 48,
    wavelengths: 1.85,
    slant: 0.72,
    ampWide: 5.2,
    ampNarrow: 3.8,
    minOpacity: 0.72,
  },
  'ocean-serene': {
    mode: 'sine',
    label: '优化组 3 · 舒缓轻柔正弦波（微澜版）',
    period: 8.0,
    phaseSteps: 48,
    wavelengths: 1.35,
    slant: 0.58,
    ampWide: 3.2,
    ampNarrow: 2.4,
    minOpacity: 0.8,
  },
};

/**
 * 生成共用的 3D 悬浮海面点阵几何数据
 * 保留提交 d77ba45 中经确认的 3D 曲面构图、点径层次与左下角文案避让，确保三组对比仅聚焦动效差异
 */
function projectOceanDots(width, height, narrow) {
  const cols = narrow ? 24 : 38;
  const rows = narrow ? 15 : 19;

  // 透视相机参数：波浪重心放在画面中右侧，给左侧文字留出安静的呼吸空间
  const fov = narrow ? 330 : 480;
  const centerX = narrow ? width * 0.56 : width * 0.64;
  const centerY = narrow ? height * 0.42 : height * 0.46;
  const tilt = 0.58;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  const dots = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const u = col / (cols - 1) - 0.5; // -0.5 .. 0.5
      const v = row / (rows - 1) - 0.5;

      const worldX = u * (narrow ? 430 : 760);
      const worldZ = v * (narrow ? 280 : 380);

      // 与 d77ba45 完全一致的 3D 波浪曲面高度场
      const waveH =
        Math.sin(u * 7.2 + v * 3.1) * 26 +
        Math.cos(u * 4.4 - v * 6.2) * 18 +
        Math.sin((u + v) * 10.5) * 7;

      const rotY = waveH * cosT - worldZ * sinT;
      const rotZ = waveH * sinT + worldZ * cosT + 380;

      const scale = fov / Math.max(120, rotZ);
      const sx = centerX + worldX * scale;
      const sy = centerY + rotY * scale;

      if (sx < -10 || sx > width + 10 || sy < -10 || sy > height + 10) continue;

      // 边缘柔化，避免点阵在画布边缘生硬截断
      const edgeX = 1 - Math.pow(Math.abs(u * 2), 2.6);
      const edgeY = 1 - Math.pow(Math.abs(v * 2), 2.4);
      const edgeFade = clamp(edgeX * edgeY, 0, 1);

      const heightNorm = clamp((waveH + 51) / 102, 0, 1);
      const depthNorm = clamp((scale - 0.65) / 0.9, 0, 1);
      let alpha = (0.14 + heightNorm * 0.56 + depthNorm * 0.3) * edgeFade;

      // 避让左下角文字区，确保高可读性
      if (sx < width * (narrow ? 0.72 : 0.46) && sy > height * 0.56) {
        alpha *= 0.25;
      }
      if (alpha < 0.08) continue;

      const radius = r2(clamp(0.75 + scale * (0.65 + heightNorm * 0.95), 0.7, 2.35));
      const fill = heightNorm > 0.7 ? '#f1f5f9' : heightNorm > 0.45 ? '#cbd5e1' : '#64748b';
      const svg = `<circle cx="${r1(sx)}" cy="${r1(sy)}" r="${radius}" fill="${fill}" opacity="${r2(clamp(alpha, 0.08, 0.95))}"/>`;

      dots.push({ row, col, u, v, svg });
    }
  }

  return dots;
}

/**
 * 对照组 1：1:1 还原提交 d77ba45 的初版方案 B 动效（10 组离散相位 + 6.8s ease-in-out 上浮脉冲）
 */
function buildOriginalOcean(width, height, narrow) {
  const buckets = Array.from({ length: 10 }, () => []);
  const dots = projectOceanDots(width, height, narrow);

  for (const d of dots) {
    const phase = Math.floor((d.col * 0.45 + d.row * 0.35) % 10);
    buckets[phase].push(d.svg);
  }

  const css = `
    @keyframes oceanSwell {
      0%, 100% { transform: translateY(0px); opacity: 0.76; }
      50% { transform: translateY(-4.5px); opacity: 1; }
    }
    .ow { animation: oceanSwell 6.8s ease-in-out infinite; }
    ${buckets.map((_, i) => `.ow-${i} { animation-delay: ${r2(-i * 0.68)}s; }`).join('\n    ')}
  `;

  const markup = buckets
    .map((items, i) => `<g class="ow ow-${i}">${items.join('')}</g>`)
    .join('\n    ');

  return { css, markup };
}

/**
 * 优化组 2 & 3：平滑纯正弦行进水波
 * 为什么采用双关键帧 + cubic-bezier(0.37, 0, 0.63, 1) + 48 档连续相位且不切景深层：
 * - 上轮 linear 4 关键帧会在 25%/75% 处形成菱形折角速度突变，3 档景深硬分组又会在交界处撕裂相邻点；
 * - 标准正弦缓动曲线（easeInOutSine）配合 48 档细密负延迟相位，使整片海面在任意时刻的空间波形与单点时间轨迹均为连续纯正弦，浑然一体无断层。
 */
function buildSineOcean(width, height, narrow, preset) {
  const steps = preset.phaseSteps;
  const buckets = Array.from({ length: steps }, () => []);
  const dots = projectOceanDots(width, height, narrow);

  for (const d of dots) {
    // 波前带极轻微的自然弧度，避免出现机械直尺扫描感，由左后方向右前方平滑推进
    const arc = 0.06 * Math.sin((d.v + 0.5) * Math.PI);
    const rawPhase = (d.u + 0.5) * preset.wavelengths + (d.v + 0.5) * preset.slant + arc;
    const frac = rawPhase - Math.floor(rawPhase);
    const phase = Math.min(steps - 1, Math.floor(frac * steps));
    buckets[phase].push(d.svg);
  }

  const amp = r1(narrow ? preset.ampNarrow : preset.ampWide);
  // 使用非正延迟保证首帧全海面即处于连续运动态，且相位随索引增大依次滞后（向右前方行进）
  const phaseCss = Array.from({ length: steps }, (_, i) => {
    const wrappedSteps = (steps - i) % steps;
    const delay = r2((-wrappedSteps * preset.period) / steps);
    return `.sp-${i} { animation-delay: ${delay}s; }`;
  }).join('\n    ');

  const css = `
    @keyframes oceanSine {
      0%, 100% { transform: translateY(${amp}px); opacity: ${preset.minOpacity}; }
      50% { transform: translateY(${-amp}px); opacity: 1; }
    }
    .sw { animation: oceanSine ${preset.period}s cubic-bezier(0.37, 0, 0.63, 1) infinite; }
    ${phaseCss}
  `;

  const markup = buckets
    .map((items, i) => (items.length ? `<g class="sw sp-${i}">${items.join('')}</g>` : ''))
    .filter(Boolean)
    .join('\n    ');

  return { css, markup };
}

function buildOceanVariant(width, height, narrow, variantKey) {
  const preset = OCEAN_VARIANTS[variantKey];
  if (!preset) {
    throw new Error(`未知的海浪预设: ${variantKey}`);
  }
  if (preset.mode === 'original') {
    return buildOriginalOcean(width, height, narrow);
  }
  return buildSineOcean(width, height, narrow, preset);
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

  const { css, markup } = buildOceanVariant(W, H, narrow, variantKey);
  const p = cfg.palette;
  const slogan = cfg.slogan;

  // 非居中左对齐排版，去掉哲学家落款后底部留白更纯粹
  const sloganSize = narrow ? 17.5 : 24;
  const line1Y = narrow ? 222 : 248;
  const line2Y = narrow ? 248 : 282;

  const motionCss = `
    ${css}
    @media (prefers-reduced-motion: reduce) {
      .ow, .sw { animation: none !important; }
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
