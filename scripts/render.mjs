// 本地纯零依赖 SVG 与 README 生成脚本
// 设计原因：GitHub 主页禁止运行 JS 且外链卡片易裂图，因此用 Node.js 数学投影直接生成带原生 CSS 动画的静态 SVG
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';

const ROOT = new URL('..', import.meta.url);
const CONFIG_PATH = new URL('data/config.json', ROOT);
const ASSETS_DIR = new URL('assets/', ROOT);
const README_PATH = new URL('README.md', ROOT);

// 现代几何无衬线字体栈：在未安装外置字形轮廓库前，优先调用各系统最干净的现代无衬线字体
const FONT_SANS = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// 确定性伪随机函数，保证每次运行生成完全一致的视觉纹理，避免无意义的 Git diff 抖动
function hash2d(ix, iy) {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * 方案 A：斜向流光点阵（Halftone Ribbon）
 * 参考截图中的暗黑半色调点阵质感：一道由左下斜向右上的微方块流光带，带极克制的银白与微暖边缘过渡
 */
function buildRibbonField(width, height, narrow) {
  const step = narrow ? 9 : 11;
  const cols = Math.floor((width - 24) / step);
  const rows = Math.floor((height - 24) / step);
  const buckets = Array.from({ length: 8 }, () => []);

  for (let gy = 0; gy <= rows; gy++) {
    for (let gx = 0; gx <= cols; gx++) {
      const x = 12 + gx * step;
      const y = 12 + gy * step;
      const nx = x / width;
      const ny = y / height;

      // 主斜线从左下 (0.08, 0.92) 蜿蜒流向右上 (0.98, 0.14)
      const curveCenter =
        0.92 -
        nx * 0.78 +
        Math.sin(nx * 5.2 + 0.4) * 0.065 +
        Math.cos(nx * 9.5) * 0.025;
      const dist = ny - curveCenter;
      const bandWidth = narrow ? 0.24 : 0.21;
      const envelope = Math.exp(-((dist / bandWidth) ** 2));

      if (envelope < 0.09) continue;

      // 叠加细微波动形成明暗起伏与镂空呼吸感
      const wave =
        0.5 +
        0.32 * Math.sin(nx * 14 - ny * 9) +
        0.18 * Math.cos(nx * 23 + ny * 17);
      const grain = 0.72 + 0.28 * hash2d(gx, gy);
      let intensity = envelope * wave * grain;

      // 左下文案区域适度压暗点阵，保证英文 Slogan 清晰可读
      if (nx < (narrow ? 0.72 : 0.56) && ny > 0.58) {
        intensity *= 0.22;
      }
      if (intensity < 0.1) continue;

      const size = r1(clamp(1.6 + intensity * (narrow ? 2.1 : 2.6), 1.5, 4.0));
      const opacity = r2(clamp(intensity * 0.95, 0.08, 0.92));

      // 色彩分层：波峰银白、中段冷灰、右上边缘渗出极克制的暗暖铜色（呼应参考图气质）
      let fill = '#64748b';
      if (intensity > 0.62) {
        fill = '#f1f5f9';
      } else if (intensity > 0.42) {
        fill = '#cbd5e1';
      } else if (nx > 0.58 && dist < 0.03 && intensity < 0.34) {
        fill = '#9a7554';
      }

      const phase = Math.floor((nx * 6 + ny * 2) * 1.4) % 8;
      buckets[phase].push(
        `<rect x="${r1(x - size / 2)}" y="${r1(y - size / 2)}" width="${size}" height="${size}" rx="0.6" fill="${fill}" opacity="${opacity}"/>`
      );
    }
  }

  const css = `
    @keyframes ribPulse {
      0%, 100% { opacity: 0.78; transform: translateY(0px); }
      50% { opacity: 1; transform: translateY(-2.4px); }
    }
    .rb { animation: ribPulse 7.5s ease-in-out infinite; }
    ${buckets.map((_, i) => `.rb-${i} { animation-delay: ${r2(-i * 0.92)}s; }`).join('\n    ')}
  `;

  const markup = buckets
    .map((items, i) => `<g class="rb rb-${i}">${items.join('')}</g>`)
    .join('\n    ');

  return { css, markup };
}

/**
 * 方案 B：漂浮 3D 点阵海浪（Dot-Matrix Ocean Wave）
 * 用 3D 透视投影生成悬浮在深黑空间中的点阵波浪曲面，呼应 EtherealVoyage 意象
 */
function buildOceanField(width, height, narrow) {
  const cols = narrow ? 24 : 38;
  const rows = narrow ? 15 : 19;
  const buckets = Array.from({ length: 10 }, () => []);

  // 透视相机参数：将波浪重心放在画面中右侧，给左侧文字留出安静的呼吸空间
  const fov = narrow ? 330 : 480;
  const centerX = narrow ? width * 0.56 : width * 0.64;
  const centerY = narrow ? height * 0.42 : height * 0.46;
  const tilt = 0.58; // 俯视倾角（弧度）
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const u = col / (cols - 1) - 0.5; // -0.5 .. 0.5
      const v = row / (rows - 1) - 0.5;

      const worldX = u * (narrow ? 430 : 760);
      const worldZ = v * (narrow ? 280 : 380);

      // 双波叠加出自然的海浪起伏
      const waveH =
        Math.sin(u * 7.2 + v * 3.1) * 26 +
        Math.cos(u * 4.4 - v * 6.2) * 18 +
        Math.sin((u + v) * 10.5) * 7;

      // 绕 X 轴旋转模拟 3D 俯视海面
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

      // 高度与景深共同决定明暗与点径：波峰且靠近前景的点最清晰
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
      const phase = Math.floor((col * 0.45 + row * 0.35) % 10);

      buckets[phase].push(
        `<circle cx="${r1(sx)}" cy="${r1(sy)}" r="${radius}" fill="${fill}" opacity="${r2(clamp(alpha, 0.08, 0.95))}"/>`
      );
    }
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
 * 方案 C：静谧潮汐地形（Minimal Tidal Contour Field）
 * 极克制的规则微点阵中仅点亮流畅的潮汐等高带，留白最大、节奏最慢
 */
function buildContourField(width, height, narrow) {
  const stepX = narrow ? 10 : 12;
  const stepY = narrow ? 10 : 12;
  const cols = Math.floor((width - 28) / stepX);
  const rows = Math.floor((height - 28) / stepY);
  const buckets = Array.from({ length: 8 }, () => []);

  for (let gy = 0; gy <= rows; gy++) {
    for (let gx = 0; gx <= cols; gx++) {
      const x = 14 + gx * stepX;
      const y = 14 + gy * stepY;
      const nx = x / width;
      const ny = y / height;

      // 左侧留出大片纯净暗黑空间，图案优雅地从右侧展开
      const rightMask = clamp((nx - (narrow ? 0.14 : 0.28)) / 0.42, 0, 1);
      if (rightMask <= 0.02) continue;

      // 计算平滑标量场并提取 3 条柔和潮汐等高带
      const field =
        ny +
        0.16 * Math.sin(nx * 5.6 - 0.6) +
        0.08 * Math.cos(nx * 11.2 + ny * 3.2);
      const ridge = Math.abs(Math.sin(field * Math.PI * 3.2));
      const crest = Math.pow(ridge, 5.5);

      const intensity = crest * rightMask * (0.45 + 0.55 * (1 - Math.abs(ny - 0.46) * 1.3));
      if (intensity < 0.09) continue;

      const r = r2(clamp(0.8 + intensity * 1.55, 0.75, 2.2));
      const opacity = r2(clamp(intensity * 0.92, 0.08, 0.9));
      const fill = intensity > 0.62 ? '#f8fafc' : intensity > 0.35 ? '#94a3b8' : '#475569';
      const phase = Math.floor((nx * 8 + ny * 3)) % 8;

      buckets[phase].push(
        `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r}" fill="${fill}" opacity="${opacity}"/>`
      );
    }
  }

  const css = `
    @keyframes tidalBreathe {
      0%, 100% { opacity: 0.65; transform: translateX(0px); }
      50% { opacity: 1; transform: translateX(2.5px); }
    }
    .tc { animation: tidalBreathe 9.2s ease-in-out infinite; }
    ${buckets.map((_, i) => `.tc-${i} { animation-delay: ${r2(-i * 1.15)}s; }`).join('\n    ')}
  `;

  const markup = buckets
    .map((items, i) => `<g class="tc tc-${i}">${items.join('')}</g>`)
    .join('\n    ');

  return { css, markup };
}

const VARIANT_BUILDERS = {
  ribbon: buildRibbonField,
  ocean: buildOceanField,
  contour: buildContourField,
};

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

  const builder = VARIANT_BUILDERS[variantKey];
  if (!builder) {
    throw new Error(`未知的视觉方案: ${variantKey}`);
  }

  const { css, markup } = builder(W, H, narrow);
  const p = cfg.palette;
  const slogan = cfg.slogan;

  // 非居中左对齐排版，底部留足呼吸空间
  const sloganSize = narrow ? 17.5 : 24;
  const line1Y = narrow ? 212 : 244;
  const line2Y = narrow ? 238 : 278;
  const attrY = narrow ? 268 : 278;

  // 尊重系统减少动画偏好设置
  const motionCss = `
    ${css}
    @media (prefers-reduced-motion: reduce) {
      .rb, .ow, .tc { animation: none !important; }
    }
  `;

  // 左上角极简 4 点几何微标，呼应点阵主题但不喧宾夺主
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
    <radialGradient id="textShield" cx="20%" cy="82%" r="55%">
      <stop offset="0%" stop-color="${p.bgEdge}" stop-opacity="0.88"/>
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

  <!-- Slogan 主文案（左下角非居中排布，通过冷灰与纯白的微弱明暗层次增强可读性与高级感） -->
  <text x="${padX}" y="${line1Y}" fill="${p.textPrimary}" font-family="${FONT_SANS}" font-size="${sloganSize}" font-weight="300" letter-spacing="-0.02em">${esc(slogan.line1)}</text>
  <text x="${padX}" y="${line2Y}" font-family="${FONT_SANS}" font-size="${sloganSize}" font-weight="300" letter-spacing="-0.02em"><tspan fill="${p.textSecondary}">${esc(slogan.line2Prefix)}</tspan><tspan fill="${p.textPrimary}" font-weight="400">${esc(slogan.line2Accent)}</tspan></text>

  <!-- 极轻落款（桌面端右下角与 Slogan 齐平，移动端紧随下方） -->
  <text x="${narrow ? padX : W - padX}" y="${attrY}" text-anchor="${narrow ? 'start' : 'end'}" fill="${p.textMuted}" font-family="${FONT_MONO}" font-size="${narrow ? 10.5 : 11}" letter-spacing="0.06em">— ${esc(slogan.attribution)}</text>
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

  // 每次重建前清空 assets/，防止旧方案残留孤儿 SVG 文件
  await rm(ASSETS_DIR, { recursive: true, force: true });
  await mkdir(ASSETS_DIR, { recursive: true });

  // 生成当前生效的主视觉（桌面宽版 + 移动窄版）
  await writeFile(new URL('hero-wide.svg', ASSETS_DIR), renderCard(cfg, cfg.activeVariant, 'wide'), 'utf8');
  await writeFile(new URL('hero-narrow.svg', ASSETS_DIR), renderCard(cfg, cfg.activeVariant, 'narrow'), 'utf8');

  // 挑款阶段额外输出 3 版对比小样供 preview/index.html 浏览器直观对比
  if (cfg.generatePreviewVariants) {
    for (const key of Object.keys(VARIANT_BUILDERS)) {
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
