// 本地离线 SVG、候选头像与 README 唯一生成脚本（禁止手改自动生成的 assets/*.svg、preview/avatar-candidate.png 与 README.md）
// 设计原因：GitHub 主页沙箱禁止运行 <script>、屏蔽鼠标事件并拦截外链字体，同时本项目约定零服务端与零定时任务；
// 因此在本地构建期通过 opentype.js 把静态 Inter .woff 字体转曲为纯矢量 <path> 轮廓，
// 输出一图到底的四态 Hero SVG（深色无框边缘羽化融底 / 浅色黑曜石衬底 × 宽窄双视口：3D 自漫游发光粒子球 + 全画幅深空天体场）及本地候选星核头像。
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import opentype from 'opentype.js';

// 基于脚本位置反推仓库根目录（隐含前提：本文件位于根目录下一级 scripts/ 中），防止从其他工作目录调用时写偏路径
const ROOT = new URL('..', import.meta.url);
const CONFIG_PATH = new URL('data/config.json', ROOT);
const ASSETS_DIR = new URL('assets/', ROOT);
const README_PATH = new URL('README.md', ROOT);
const SITE_INDEX_PATH = new URL('site/index.html', ROOT);
const SITE_STYLE_PATH = new URL('site/style.css', ROOT);
const SITE_SCRIPT_PATH = new URL('site/sphere.js', ROOT);
const PREVIEW_INDEX_PATH = new URL('preview/index.html', ROOT);
const AVATAR_OUTPUT_PATH = new URL('preview/avatar-candidate.png', ROOT);
const INTER_FILES_DIR = new URL('node_modules/@fontsource/inter/files/', ROOT);

// opentype.js 1.3.x 不支持解析 .woff2 压缩格式，必须显式指向包内静态 .woff 文件
const FONT_WEIGHT_FILES = {
  300: 'inter-latin-300-normal.woff',
  400: 'inter-latin-400-normal.woff',
  500: 'inter-latin-500-normal.woff',
  600: 'inter-latin-600-normal.woff',
};

// 字形轮廓在 <defs> 中统一以 100px 基准字号归一化存储，渲染时仅按 size/100 缩放；
// 这样同一字符在单张 SVG 里只存一次路径数据以压缩产物字节，且小字号仍保留 0.1% em 的锐利精度
const GLYPH_UNIT_SIZE = 100;

// 注意仅转义双引号而不转义单引号（'）：隐含前提是下文所有 SVG/HTML 属性值统一使用双引号包裹
const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// 保留 1~2 位小数以压缩上千个粒子节点与矢量曲线体积，防止单张 SVG 突破 200 KB 上限；
// 字形缩放因子需保留 4 位小数（如 13.5px -> 0.135），避免 r2 四舍五入造成排版实测宽度与渲染宽度偏差
const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const r4 = (n) => Math.round(n * 10000) / 10000;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// 确定性伪随机数生成器（Mulberry32）：确保每次运行 build.ps1 产出的粒子分布完全可复现，避免无意义的 Git diff 抖动
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 统一落盘为 Windows CRLF，保持与工作区其余文档/脚本换行格式一致，避免触发 Git CRLF 混用警告
const toCrlf = (s) => String(s).replace(/\r?\n/g, '\r\n');

// 必须用 opentype.parse(ArrayBuffer) 替代已废弃的 opentype.load，且仅读取静态 .woff 以绕开 .woff2 解析限制
export async function loadFonts() {
  const fonts = {};
  for (const [weight, fileName] of Object.entries(FONT_WEIGHT_FILES)) {
    const buf = await readFile(new URL(fileName, INTER_FILES_DIR));
    // Node Buffer 可能共享底层内存池，必须按 byteOffset/byteLength 精确切片，否则 opentype.parse 会读到偏移错位的数据
    const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    fonts[Number(weight)] = opentype.parse(arrayBuffer);
  }
  return fonts;
}

// @fontsource/inter 的 latin 子集不含箭头符号 ↗ (U+2197)，为避免落成方框 .notdef，在 100px 基准字号下手工给出与 Inter 大写字高对齐的几何矢量轮廓
const CUSTOM_GLYPHS = {
  '↗': {
    advance: 74,
    // 实心东北向细箭头轮廓（y=0 为基线，大写顶线约 -73）；各字重共用同一静态轮廓，避免误以为会按 weight 动态变粗
    d: 'M18 -64L64 -64L64 -18L55.2 -18L55.2 -49L18.4 -12.2L12.2 -18.4L49 -55.2L18 -55.2Z',
  },
};

/**
 * 为单张 SVG 构建离线转曲字形图集（按 (weight, char) 去重进入 <defs>，正文以 <use href="#id"/> 复用）
 * 防踩坑：不能直接调用 font.getPath()/stringToGlyphs()，因为 Inter v4 含有 opentype.js 1.3.4 尚未实现的
 * OpenType GSUB LookupType 6 Format 2 规则会直接抛错；本模块改用逐字 charToGlyph + getKerningValue 手动排字，
 * 在纯英文场景下既绕过复杂脚本整形报错，又能无缝嵌入自定义 ↗ 箭头矢量轮廓。
 */
function createGlyphAtlas(fonts) {
  const defs = new Map();
  let seq = 0;

  function getGlyphInfo(weight, ch) {
    if (CUSTOM_GLYPHS[ch]) {
      const key = `c:${ch}`;
      let entry = defs.get(key);
      if (!entry) {
        const id = `g${seq++}`;
        entry = { id, d: CUSTOM_GLYPHS[ch].d, advanceUnit: CUSTOM_GLYPHS[ch].advance, glyph: null };
        defs.set(key, entry);
      }
      return entry;
    }

    const font = fonts[weight] || fonts[400];
    const glyphIndex = font.charToGlyphIndex(ch);
    // 若配置误写入 Inter latin 子集缺失的非常规字符，尽早明确报错而非静默吐出乱码方框
    if (glyphIndex === 0 && ch !== ' ') {
      throw new Error(`字体字重 ${weight} 缺少字符 "${ch}" (U+${ch.codePointAt(0).toString(16).toUpperCase()})，请改用英文字符或补充自定义矢量字形`);
    }

    const glyph = font.charToGlyph(ch);
    const scale = GLYPH_UNIT_SIZE / font.unitsPerEm;
    const advanceUnit = glyph.advanceWidth * scale;

    if (ch === ' ') {
      return { id: null, d: '', advanceUnit, glyph };
    }

    const key = `${weight}:${ch}`;
    let entry = defs.get(key);
    if (!entry) {
      const id = `g${seq++}`;
      const d = glyph.getPath(0, 0, GLYPH_UNIT_SIZE).toPathData(1);
      entry = { id, d, advanceUnit, glyph };
      defs.set(key, entry);
    }
    return entry;
  }

  function measureText(text, { weight = 400, size = 14, tracking = 0 } = {}) {
    const safeText = String(text ?? '');
    if (!safeText) return 0;
    const font = fonts[weight] || fonts[400];
    const unitPerPx = GLYPH_UNIT_SIZE / size;
    const trackingUnit = tracking * unitPerPx;
    const kernScale = GLYPH_UNIT_SIZE / font.unitsPerEm;

    let cursorUnit = 0;
    let prevGlyph = null;
    const chars = [...safeText];

    for (let i = 0; i < chars.length; i++) {
      const info = getGlyphInfo(weight, chars[i]);
      if (prevGlyph && info.glyph) {
        cursorUnit += font.getKerningValue(prevGlyph, info.glyph) * kernScale;
      }
      cursorUnit += info.advanceUnit;
      if (i < chars.length - 1) cursorUnit += trackingUnit;
      prevGlyph = info.glyph;
    }
    return cursorUnit * (size / GLYPH_UNIT_SIZE);
  }

  function renderTextRun(text, x, y, { weight = 400, size = 14, tracking = 0, fill = '#f2f5fa', opacity = 1 } = {}) {
    const safeText = String(text ?? '');
    if (!safeText) return { markup: '', width: 0 };
    const font = fonts[weight] || fonts[400];
    const scale = size / GLYPH_UNIT_SIZE;
    const trackingUnit = tracking / scale;
    const kernScale = GLYPH_UNIT_SIZE / font.unitsPerEm;

    let cursorUnit = 0;
    let prevGlyph = null;
    const uses = [];
    const chars = [...safeText];

    for (let i = 0; i < chars.length; i++) {
      const info = getGlyphInfo(weight, chars[i]);
      if (prevGlyph && info.glyph) {
        cursorUnit += font.getKerningValue(prevGlyph, info.glyph) * kernScale;
      }
      if (info.id) {
        uses.push(`<use href="#${info.id}" x="${r1(cursorUnit)}"/>`);
      }
      cursorUnit += info.advanceUnit;
      if (i < chars.length - 1) cursorUnit += trackingUnit;
      prevGlyph = info.glyph;
    }

    const opAttr = opacity < 0.99 ? ` opacity="${r2(opacity)}"` : '';
    const markup = uses.length
      ? `<g transform="translate(${r1(x)},${r1(y)}) scale(${r4(scale)})" fill="${fill}"${opAttr}>${uses.join('')}</g>`
      : '';
    return { markup, width: cursorUnit * scale };
  }

  function renderDefs() {
    return [...defs.values()]
      .filter((entry) => entry.d)
      .map((entry) => `<path id="${entry.id}" d="${entry.d}"/>`)
      .join('\n    ');
  }

  return { measureText, renderTextRun, renderDefs };
}

// 三维值噪声（整数格点哈希 + 平滑三线性插值，输出 0..1）：仅用于调制球面撒点接受率以生成细微有机星尘团簇；
// 弃用旧版 sin/cos 乘积伪噪声，避免三角函数周期叠加在万级细颗粒下显出规则网格条纹
function createValueNoise3(seed) {
  const hash = (x, y, z) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const tx = smoothstep(0, 1, x - xi);
    const ty = smoothstep(0, 1, y - yi);
    const tz = smoothstep(0, 1, z - zi);
    const c = (dx, dy, dz) => hash(xi + dx, yi + dy, zi + dz);
    const y0 = lerp(lerp(c(0, 0, 0), c(1, 0, 0), tx), lerp(c(0, 1, 0), c(1, 1, 0), tx), ty);
    const y1 = lerp(lerp(c(0, 0, 1), c(1, 0, 1), tx), lerp(c(0, 1, 1), c(1, 1, 1), tx), ty);
    return lerp(y0, y1, tz);
  };
}

// 球体版面基准：v3 视觉打样精炼为 900×420 / 420×380，仅同步垂直居中圆心与窄版半径，保持粒子数与核心算法不变
const SPHERE_LAYOUT = {
  wide: { cx: 648, cy: 210, radius: 176, dotCount: 15600, rimCount: 1150 },
  narrow: { cx: 210, cy: 146, radius: 98, dotCount: 5400, rimCount: 560 },
};

// 三层连续衔接的同心球壳（84% 集中于 0.942~1.0R 外壳以形成几何菲涅尔临边加密，16% 留给中内核填实纵深并保持球心深邃透黑）：
// - 每层内所有纬度环共享同一自转周期，构成严格的三维刚体旋转 SO(3)，保证噪声团簇长时运行也绝不产生环间水平撕裂；
// - 三层各自采用不同的自转轴倾角与非公度周期，叠加出柔和的多层立体交错漫游感；
// - ringStep 按各层径向厚度在 22° 视点仰角下的屏幕投影带宽设定（外壳 2.75/1.85px 保证赤道投影重叠率宽版 1.50x / 窄版 1.24x，计入细点线宽 0.85/0.78px 后约 1.83x / 1.70x，中内核放宽步长控制 DOM 节点数）
const SPHERE_SHELLS = [
  { key: 'sa', share: 0.84, rMin: 0.942, rMax: 1.0, axisDeg: -16, period: 96, bright: 0.11, stepWide: 2.75, stepNarrow: 1.85 },
  { key: 'sb', share: 0.11, rMin: 0.66, rMax: 0.945, axisDeg: 14, period: 148, bright: 0.06, stepWide: 8.5, stepNarrow: 5.5 },
  { key: 'sc', share: 0.05, rMin: 0.22, rMax: 0.68, axisDeg: -32, period: 210, bright: 0.03, stepWide: 14.0, stepNarrow: 9.0 },
];

// 视点仰角 22°（sin≈0.3746, cos≈0.9272）：既让前后半球反向流转的椭圆弧度清晰可辨，又与外壳厚度配合消除赤道环间条纹
const CAMERA_ELEVATION = (22 * Math.PI) / 180;
// 路径内部以 0.5px 为整数网格单位：消除整像素栅格感，同时保证路径内全部为纯整数坐标，规避小数点连续粘连的 SVG 语法歧义
const DOT_UNIT = 0.5;

// 将同一纬度环上的平面坐标打包为单条 <path>：利用零长度线段（h0）配合圆头线帽（stroke-linecap: round）绘制微米级圆点。
// 按极角排序并去重重叠格点后以相对 m 指令串联，平均每颗颗粒仅占 ~7.5 字节；Math.trunc 向零取整保证量化后绝不越出球体截面圆
function packDots(points) {
  const sorted = points
    .map(([x, z]) => [Math.trunc(x / DOT_UNIT) || 0, Math.trunc(z / DOT_UNIT) || 0])
    .sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]) || (p[0] * p[0] + p[1] * p[1]) - (q[0] * q[0] + q[1] * q[1]));

  let d = '';
  let px = 0;
  let pz = 0;
  let count = 0;

  for (let i = 0; i < sorted.length; i++) {
    const [x, z] = sorted[i];
    if (count > 0 && x === px && z === pz) continue;
    if (count === 0) {
      d += `M${x}${z < 0 ? z : ` ${z}`}h0`;
    } else {
      const dx = x - px;
      const dz = z - pz;
      d += `m${dx}${dz < 0 ? dz : ` ${dz}`}h0`;
    }
    px = x;
    pz = z;
    count++;
  }
  return { d, count };
}

/**
 * 构建对标 equaldcdn.com 首屏质感的纯 SVG 高密度 3D 自漫游粒子球
 * 核心几何与防踩坑约束（见 docs/decisions.md D2 及第 2 节历史禁令）：
 * 1. 正交倾斜球面投影：将三维球壳按自转轴高度切分为纬度环，环内点在局部水平面 (x, z) 内做 360° 匀速圆周旋转，
 *    外层以 scale(1, sin22°) 压扁为屏幕椭圆。前半球与后半球颗粒自然反向滑行产生真实三维视差，且旋转不改变到球心距离，所有颗粒永不出界；
 * 2. 避开多关键帧直线插值与烘焙静态明暗：仅使用单段 linear 360° 连续旋转，立体受光体积感由顶层纯黑透明度径向遮罩 #sphereShadeMask 实时调制；
 * 3. 非均匀缩放（scaleY = 0.3746 * scaleX）会把普通描边压扁，颗粒路径必须声明 vector-effect: non-scaling-stroke，使 h0 圆头线帽在屏幕空间保持正圆。
 */
function buildParticleSphere(narrow) {
  const rand = mulberry32(narrow ? 20261217 : 20261218);
  const noise = createValueNoise3(narrow ? 7331 : 7349);
  const { cx, cy, radius, dotCount, rimCount } = narrow ? SPHERE_LAYOUT.narrow : SPHERE_LAYOUT.wide;
  const tiltK = Math.sin(CAMERA_ELEVATION);
  const tiltC = Math.cos(CAMERA_ELEVATION);

  const speedCss = [];
  const shellMarkup = [];
  let totalDots = 0;

  for (const shell of SPHERE_SHELLS) {
    const ringStep = narrow ? shell.stepNarrow : shell.stepWide;
    const target = Math.round(dotCount * shell.share);
    const rings = new Map();
    let sampled = 0;

    while (sampled < target) {
      // 单位球面阿基米德等面积均匀采样（u = cosθ ∈ [-1,1]），彻底杜绝经纬网格在两极扎堆；
      // 接受率保底 0.30、峰值 1.0（约 3.3:1 星云丝缕团簇，且贴合两倍频值噪声聚集区间），兼具均匀全覆盖与有机暗隙肌理
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const nx = s * Math.cos(phi);
      const ny = u;
      const nz = s * Math.sin(phi);
      const n = 0.55 * noise(nx * 4.2 + 11, ny * 4.2, nz * 4.2) + 0.45 * noise(nx * 8.8, ny * 8.8 + 5, nz * 8.8);
      if (rand() > 0.3 + 0.7 * smoothstep(0.36, 0.64, n)) continue;

      // 内核采用平方根径向分布避免球心过度聚成亮斑，外中壳采用均匀厚度分布
      const radialT = shell.key === 'sc' ? Math.sqrt(rand()) : rand();
      const rho = radius * (shell.rMin + (shell.rMax - shell.rMin) * radialT);
      let x = nx * rho;
      let z = nz * rho;
      const ringIdx = Math.round((ny * rho) / ringStep);
      const ringY = ringIdx * ringStep;

      // 吸附到离散环高后严格按球截面最大半径回缩（留 0.6px 线帽半宽余量），从几何根源锁死颗粒绝不越过球体边界
      const safeR = radius - 0.6;
      const maxPlanar = Math.sqrt(Math.max(0, safeR * safeR - ringY * ringY));
      if (maxPlanar < DOT_UNIT * 2) continue;
      const planar = Math.hypot(x, z);
      if (planar > maxPlanar) {
        x *= maxPlanar / planar;
        z *= maxPlanar / planar;
      }

      let ring = rings.get(ringIdx);
      if (!ring) {
        ring = { dim: [], bright: [] };
        rings.set(ringIdx, ring);
      }
      (rand() < shell.bright * (0.45 + n * 0.9) ? ring.bright : ring.dim).push([x, z]);
      sampled++;
    }

    speedCss.push(`.${shell.key}{animation:sn ${shell.period}s linear infinite}`);

    const ringMarkup = [...rings.keys()]
      .sort((p, q) => p - q)
      .map((ringIdx) => {
        const ring = rings.get(ringIdx);
        const ringY = ringIdx * ringStep;
        // 外层平移处于 scale(DOT_UNIT, DOT_UNIT * tiltK) 坐标系内：屏幕垂直偏移 = ty * DOT_UNIT * tiltK = -ringY * cos(仰角)
        const ty = r1((-ringY * tiltC) / (DOT_UNIT * tiltK));
        const parts = [];
        if (ring.dim.length) {
          const packed = packDots(ring.dim);
          if (packed.count > 0) {
            totalDots += packed.count;
            parts.push(`<path class="d" d="${packed.d}"/>`);
          }
        }
        if (ring.bright.length) {
          const packed = packDots(ring.bright);
          if (packed.count > 0) {
            totalDots += packed.count;
            parts.push(`<path class="b" d="${packed.d}"/>`);
          }
        }
        return parts.length ? `<g transform="translate(0 ${ty})"><g class="${shell.key}">${parts.join('')}</g></g>` : '';
      })
      .filter(Boolean);

    shellMarkup.push(
      `<g transform="translate(${cx} ${cy}) rotate(${shell.axisDeg}) scale(${DOT_UNIT} ${r4(DOT_UNIT * tiltK)})">\n${ringMarkup.join('\n')}\n</g>`
    );
  }

  // 菲涅尔边缘微粒环：以幂次分布贴合 0.974~0.997R 向内自然羽化，衔接外壳阿基米德临边加密区；
  // 两半反向慢速旋转，纯粹靠密集微粒勾勒出锐利圆廓，彻底取代旧版生硬的灰色实线圆描边
  const rimHalves = [[], []];
  const rimOuter = radius - 0.5;
  for (let i = 0; i < rimCount; i++) {
    const a = rand() * Math.PI * 2;
    const rr = rimOuter * (1 - 0.028 * Math.pow(rand(), 1.8));
    rimHalves[i % 2].push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const rim0 = packDots(rimHalves[0]);
  const rim1 = packDots(rimHalves[1]);
  totalDots += rim0.count + rim1.count;
  const rimMarkup = `<g transform="translate(${cx} ${cy}) scale(${DOT_UNIT})"><g class="r0"><path class="e" d="${rim0.d}"/></g><g class="r1"><path class="e" d="${rim1.d}"/></g></g>`;

  const animSelectors = [...SPHERE_SHELLS.map((sh) => `.${sh.key}`), '.r0', '.r1'].join(',');
  const dotSize = narrow ? { d: 0.78, b: 1.02, e: 0.82 } : { d: 0.85, b: 1.12, e: 0.88 };
  const css = `
    #sphere-particles path{fill:none;stroke-linecap:round;vector-effect:non-scaling-stroke}
    #sphere-particles .d{stroke:#dce7fa;stroke-width:${dotSize.d}px;stroke-opacity:.48}
    #sphere-particles .b{stroke:#fff;stroke-width:${dotSize.b}px;stroke-opacity:.90}
    #sphere-particles .e{stroke:#edf3ff;stroke-width:${dotSize.e}px;stroke-opacity:.88}
    ${animSelectors}{transform-origin:0 0}
    @keyframes sp{to{transform:rotate(360deg)}}
    @keyframes sn{to{transform:rotate(-360deg)}}
    ${speedCss.join('')}
    .r0{animation:sp 220s linear infinite}.r1{animation:sn 175s linear infinite}
    @media (prefers-reduced-motion: reduce){
      ${animSelectors}{animation-play-state:paused !important}
    }
  `;

  // 底层仅保留极克制的深空微光（彻底去掉旧版 rimCorona 灰色描边与浓重蓝雾，保持颗粒间纯黑高对比度）
  const atmosphereMarkup = `
    <circle cx="${r1(cx - radius * 0.08)}" cy="${r1(cy - radius * 0.08)}" r="${r1(radius * 1.32)}" fill="url(#nebulaGlow)"/>
    <circle cx="${cx}" cy="${cy}" r="${radius}" fill="url(#sphereBody)"/>
  `;

  // 用亮度遮罩 #sphereShadeMask 仅作用于粒子层本身：保持粒子间纯黑高对比度及底层星云辉光零阶跃，仅在背光侧自然压暗微粒
  const particleMarkup = `
    <g id="sphere-particles" mask="url(#sphereShadeMask)">
${shellMarkup.join('\n')}
${rimMarkup}
    </g>
  `;

  return { css, atmosphereMarkup, particleMarkup, totalDots, cx, cy, radius };
}

// 计算旋转椭圆轨道上的精确点位（SVG Y 轴向下：theta ∈ [π, 2π] 位于球后上半弧，[0, π] 位于球前下半弧）
function ellipsePoint(cx, cy, rx, ry, tiltDeg, theta) {
  const rad = (tiltDeg * Math.PI) / 180;
  const cosT = Math.cos(rad);
  const sinT = Math.sin(rad);
  const ex = rx * Math.cos(theta);
  const ey = ry * Math.sin(theta);
  return [cx + ex * cosT - ey * sinT, cy + ex * sinT + ey * cosT];
}

// 生成旋转椭圆前后半弧：前半与后半以精确端点衔接，分别渲染于粒子球前后以形成真实遮挡纵深
function buildEllipseHalfPath(cx, cy, rx, ry, tiltDeg, isFront) {
  const tStart = isFront ? 0 : Math.PI;
  const tEnd = isFront ? Math.PI : Math.PI * 2;
  const [x1, y1] = ellipsePoint(cx, cy, rx, ry, tiltDeg, tStart);
  const [x2, y2] = ellipsePoint(cx, cy, rx, ry, tiltDeg, tEnd);
  return `M${r1(x1)} ${r1(y1)}A${rx} ${ry} ${tiltDeg} 0 1 ${r1(x2)} ${r1(y2)}`;
}

// 生成以球心为圆心的极细同心圆弧（degStart..degEnd，0° 为正右方，顺时针增加）
function buildArcPath(cx, cy, radius, degStart, degEnd) {
  const a1 = (degStart * Math.PI) / 180;
  const a2 = (degEnd * Math.PI) / 180;
  const x1 = cx + radius * Math.cos(a1);
  const y1 = cy + radius * Math.sin(a1);
  const x2 = cx + radius * Math.cos(a2);
  const y2 = cy + radius * Math.sin(a2);
  const delta = ((degEnd - degStart) % 360 + 360) % 360;
  const largeArc = delta > 180 ? 1 : 0;
  return `M${r1(x1)} ${r1(y1)}A${radius} ${radius} 0 ${largeArc} 1 ${r1(x2)} ${r1(y2)}`;
}

// 用 24 步采样生成纯 CSS @keyframes 椭圆巡航轨迹：兼顾所有浏览器兼容性、保持星点正圆不拉伸，并支持 prefers-reduced-motion 暂停
function buildOrbitStarKeyframes(name, orbit, reverse = false) {
  const steps = 24;
  const frames = [];
  for (let i = 0; i <= steps; i++) {
    const pct = Math.round((i / steps) * 1000) / 10;
    const rawTheta = (i / steps) * Math.PI * 2;
    const theta = reverse ? Math.PI * 2 - rawTheta : rawTheta;
    const [x, y] = ellipsePoint(orbit.cx, orbit.cy, orbit.rx, orbit.ry, orbit.tiltDeg, theta);
    // 球后半弧（sin<0）柔化至 0.28~0.42 模拟透过稀疏星尘球体的隐约折射，球前半弧明亮至 0.96~1.0
    const frontFactor = Math.sin(theta);
    const op = frontFactor >= 0 ? 0.8 + 0.2 * frontFactor : Math.max(0.28, 0.8 + 0.56 * frontFactor);
    frames.push(`${pct}%{transform:translate(${r1(x)}px,${r1(y)}px);opacity:${r2(op)}}`);
  }
  return `@keyframes ${name}{${frames.join('')}}`;
}

// 生成十字四角星芒路径（用于椭圆轨道巡航微星高光，纯路径无外链无滤镜）
function sparkPath(rOuter, rInner) {
  return `M0 ${r2(-rOuter)}Q${r2(rInner)} ${r2(-rInner)} ${r2(rOuter)} 0Q${r2(rInner)} ${r2(rInner)} 0 ${r2(rOuter)}Q${r2(-rInner)} ${r2(rInner)} ${r2(-rOuter)} 0Q${r2(-rInner)} ${r2(-rInner)} 0 ${r2(-rOuter)}Z`;
}

/**
 * 构建全画幅深空天体场：
 * 1. 同心星轨圆弧与精密刻度微标（以球心为锚点横跨宽版 900px / 窄版 420px 画幅）；
 * 2. 大倾角椭圆轨道（前后半弧分置粒子球前后形成立体遮挡）+ 2~3 颗沿轨道巡航的香槟金/冰蓝流光微星；
 * 3. 左侧及全画幅 3 组错相呼吸闪烁背景星点（4s~7s）与 2~3 组极淡星座几何连线。
 */
function buildCelestialField(narrow, sphere, palette) {
  const rand = mulberry32(narrow ? 90311 : 90347);
  const W = narrow ? 420 : 900;
  const H = narrow ? 380 : 420;
  const { cx, cy } = sphere;
  const gold = palette.accentWarm;
  const ice = palette.accent;
  const bright = palette.accentBright;
  const iceSoft = '#b8cff0';
  const ivory = '#f8e2c4';

  // ---- 1. 背景闪烁星群与极淡星座连线 ----
  // 固定星座锚点，确保连线结构克制舒展，同时把左侧文案与右侧粒子球串入同一片夜空
  const constellations = narrow
    ? [
        {
          pts: [
            [42, 78],
            [74, 58],
            [96, 86],
            [78, 122],
          ],
          edges: [
            [0, 1],
            [1, 2],
            [2, 3],
            [0, 3],
          ],
          op: 0.13,
        },
        {
          pts: [
            [334, 70],
            [368, 92],
            [388, 62],
          ],
          edges: [
            [0, 1],
            [1, 2],
          ],
          op: 0.12,
        },
      ]
    : [
        // 左上穹顶星座：承接左上署名并向下自然过渡到格言
        {
          pts: [
            [118, 86],
            [164, 62],
            [224, 76],
            [268, 114],
            [208, 128],
          ],
          edges: [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 4],
            [1, 4],
          ],
          op: 0.13,
        },
        // 中左桥接星座：横跨文案右侧空白区，视线自然引向粒子球
        {
          pts: [
            [328, 148],
            [378, 124],
            [416, 162],
            [452, 136],
          ],
          edges: [
            [0, 1],
            [1, 2],
            [2, 3],
          ],
          op: 0.12,
        },
        // 左下微星座：悄悄平衡底部胶囊右侧空间
        {
          pts: [
            [338, 356],
            [384, 336],
            [428, 368],
          ],
          edges: [
            [0, 1],
            [1, 2],
          ],
          op: 0.11,
        },
      ];

  const constellationLines = [];
  const starGroups = [[], [], []];
  const pushStar = (x, y, r, color, op, groupIdx) => {
    starGroups[groupIdx].push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="${r2(r)}" fill="${color}" opacity="${r2(op)}"/>`);
  };

  let starSeq = 0;
  for (const c of constellations) {
    const segs = c.edges.map(([a, b]) => {
      const [x1, y1] = c.pts[a];
      const [x2, y2] = c.pts[b];
      return `M${r1(x1)} ${r1(y1)}L${r1(x2)} ${r1(y2)}`;
    });
    constellationLines.push(
      `<path d="${segs.join('')}" fill="none" stroke="${iceSoft}" stroke-width="0.65" stroke-opacity="${c.op}"/>`
    );
    for (const [x, y] of c.pts) {
      const isGold = starSeq % 4 === 1;
      pushStar(x, y, isGold ? 1.25 : 1.05, isGold ? gold : bright, isGold ? 0.72 : 0.64, starSeq % 3);
      starSeq++;
    }
  }

  // 散落随机背景星点：宽版凑齐 72 颗（含星座锚点），窄版 38 颗，主聚于左侧夜空并兼顾四角星尘过渡
  const targetStars = narrow ? 38 : 72;
  let attempts = 0;
  while (starSeq < targetStars && attempts < 500) {
    attempts++;
    let x;
    let y;
    if (narrow) {
      x = 18 + rand() * (W - 36);
      y = 20 + rand() * (H - 42);
      // 避开窄版中心粒子球稠密区，保证球内纯黑高对比
      if (Math.hypot(x - cx, y - cy) < sphere.radius + 14) continue;
    } else {
      const pickLeft = rand() < 0.76;
      x = pickLeft ? 28 + rand() * 456 : 472 + rand() * 400;
      y = 24 + rand() * (H - 48);
      if (Math.hypot(x - cx, y - cy) < sphere.radius + 18) continue;
      // 稍微压低文字行核心区域的星点密度，避免视觉杂点贴到字母笔画
      if (x > 46 && x < 395 && y > 232 && y < 304 && rand() < 0.72) continue;
    }
    const rRoll = rand();
    const sr = rRoll > 0.9 ? 1.25 : rRoll > 0.52 ? 0.85 : 0.55;
    const colRoll = rand();
    const col = colRoll > 0.86 ? gold : colRoll > 0.45 ? '#dce7fa' : ice;
    const op = rRoll > 0.9 ? 0.74 : 0.24 + rand() * 0.36;
    pushStar(x, y, sr, col, op, starSeq % 3);
    starSeq++;
  }

  // ---- 2. 同心天体星轨弧线与精密刻度微标 ----
  const arcMarkup = [];
  const tickPathParts = [];
  const majorTickParts = [];

  if (!narrow) {
    const outerCircles = [
      { r: 198, op: 0.14, dash: '2 5', color: iceSoft, width: 0.65 },
      { r: 244, op: 0.1, dash: '', color: '#8ca5cc', width: 0.6 },
    ];
    for (const c of outerCircles) {
      const dashAttr = c.dash ? ` stroke-dasharray="${c.dash}"` : '';
      arcMarkup.push(
        `<circle cx="${cx}" cy="${cy}" r="${c.r}" fill="none" stroke="${c.color}" stroke-width="${c.width}" stroke-opacity="${c.op}"${dashAttr}/>`
      );
    }

    // 向左侧 900px 全画幅舒展延伸的大半径同心星轨弧线，将左字与右球融进同一套天体坐标系
    const sweepingArcs = [
      { r: 308, a0: 132, a1: 232, op: 0.14, width: 0.7, color: iceSoft, dash: '' },
      { r: 392, a0: 146, a1: 214, op: 0.1, width: 0.6, color: ice, dash: '1.5 6' },
      { r: 486, a0: 156, a1: 206, op: 0.095, width: 0.65, color: '#8ca5cc', dash: '' },
      { r: 582, a0: 162, a1: 202, op: 0.075, width: 0.55, color: gold, dash: '3 9' },
      // 右上/右下轻微呼应弧段
      { r: 244, a0: -52, a1: 48, op: 0.14, width: 0.7, color: gold, dash: '' },
    ];
    for (const a of sweepingArcs) {
      const dashAttr = a.dash ? ` stroke-dasharray="${a.dash}"` : '';
      arcMarkup.push(
        `<path d="${buildArcPath(cx, cy, a.r, a.a0, a.a1)}" fill="none" stroke="${a.color}" stroke-width="${a.width}" stroke-opacity="${a.op}"${dashAttr}/>`
      );
    }

    // 精密刻度微标：沿 r=198 与 r=308 西侧弧段排布几何短刻度（纯线条零 <text>）
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = (deg * Math.PI) / 180;
      const isMajor = deg % 90 === 0 || deg % 45 === 0;
      const inner = isMajor ? 193 : 196;
      const outer = isMajor ? 204 : 200;
      const seg = `M${r1(cx + inner * Math.cos(rad))} ${r1(cy + inner * Math.sin(rad))}L${r1(cx + outer * Math.cos(rad))} ${r1(cy + outer * Math.sin(rad))}`;
      (isMajor ? majorTickParts : tickPathParts).push(seg);
    }
    for (let deg = 148; deg <= 212; deg += 4) {
      const rad = (deg * Math.PI) / 180;
      const isMajor = deg % 16 === 0;
      const inner = isMajor ? 302 : 305.5;
      const outer = isMajor ? 314 : 310.5;
      const seg = `M${r1(cx + inner * Math.cos(rad))} ${r1(cy + inner * Math.sin(rad))}L${r1(cx + outer * Math.cos(rad))} ${r1(cy + outer * Math.sin(rad))}`;
      (isMajor ? majorTickParts : tickPathParts).push(seg);
    }
    // 若干微米级坐标小菱点标记主要星轨节点
    for (const [rr, deg, col] of [
      [198, -142, gold],
      [308, 160, ice],
      [308, 192, gold],
      [486, 172, iceSoft],
    ]) {
      const rad = (deg * Math.PI) / 180;
      arcMarkup.push(
        `<circle cx="${r1(cx + rr * Math.cos(rad))}" cy="${r1(cy + rr * Math.sin(rad))}" r="1.4" fill="${col}" opacity="0.58"/>`
      );
    }
  } else {
    arcMarkup.push(
      `<circle cx="${cx}" cy="${cy}" r="113" fill="none" stroke="${iceSoft}" stroke-width="0.6" stroke-opacity="0.14" stroke-dasharray="1.8 4.8"/>`,
      `<path d="${buildArcPath(cx, cy, 144, 148, 226)}" fill="none" stroke="${iceSoft}" stroke-width="0.6" stroke-opacity="0.12"/>`,
      `<path d="${buildArcPath(cx, cy, 144, -46, 36)}" fill="none" stroke="${gold}" stroke-width="0.6" stroke-opacity="0.14"/>`,
      `<path d="${buildArcPath(cx, cy, 178, 160, 214)}" fill="none" stroke="#8ca5cc" stroke-width="0.55" stroke-opacity="0.09" stroke-dasharray="2 7"/>`
    );
    for (let deg = 0; deg < 360; deg += 30) {
      const rad = (deg * Math.PI) / 180;
      const isMajor = deg % 90 === 0;
      const inner = isMajor ? 109 : 111.5;
      const outer = isMajor ? 117.5 : 114.8;
      const seg = `M${r1(cx + inner * Math.cos(rad))} ${r1(cy + inner * Math.sin(rad))}L${r1(cx + outer * Math.cos(rad))} ${r1(cy + outer * Math.sin(rad))}`;
      (isMajor ? majorTickParts : tickPathParts).push(seg);
    }
  }

  arcMarkup.push(
    `<path d="${tickPathParts.join('')}" fill="none" stroke="${iceSoft}" stroke-width="0.6" stroke-opacity="0.18"/>`,
    `<path d="${majorTickParts.join('')}" fill="none" stroke="${gold}" stroke-width="0.8" stroke-opacity="0.32"/>`
  );

  // ---- 3. 大倾角椭圆轨道（前后半弧分置球体前后）与巡航微星 ----
  const orbits = narrow
    ? [
        { key: 'o1', cx, cy, rx: 136, ry: 34, tiltDeg: -15, dur: 32, delay: -8, reverse: false, backOp: 0.16, frontOp: 0.4, color: ice, starColor: gold, width: 0.8 },
        { key: 'o2', cx, cy, rx: 152, ry: 46, tiltDeg: 13, dur: 48, delay: -21, reverse: true, backOp: 0.1, frontOp: 0.24, color: gold, starColor: bright, width: 0.6 },
      ]
    : [
        { key: 'o1', cx, cy, rx: 228, ry: 56, tiltDeg: -16, dur: 36, delay: -7, reverse: false, backOp: 0.18, frontOp: 0.44, color: ice, starColor: gold, width: 0.85 },
        { key: 'o2', cx, cy, rx: 238, ry: 70, tiltDeg: 13, dur: 54, delay: -24, reverse: true, backOp: 0.11, frontOp: 0.25, color: '#dce7fa', starColor: ice, width: 0.65 },
        { key: 'o3', cx, cy, rx: 204, ry: 36, tiltDeg: -6, dur: 28, delay: -15, reverse: false, backOp: 0.1, frontOp: 0.26, color: gold, starColor: ivory, width: 0.55 },
      ];

  const backOrbitPaths = [];
  const frontOrbitPaths = [];
  const orbStarMarkup = [];
  const keyframesCss = [];
  const starAnimClasses = [];

  for (const orb of orbits) {
    backOrbitPaths.push(
      `<path d="${buildEllipseHalfPath(orb.cx, orb.cy, orb.rx, orb.ry, orb.tiltDeg, false)}" fill="none" stroke="${orb.color}" stroke-width="${orb.width}" stroke-opacity="${orb.backOp}"/>`
    );
    frontOrbitPaths.push(
      `<path d="${buildEllipseHalfPath(orb.cx, orb.cy, orb.rx, orb.ry, orb.tiltDeg, true)}" fill="none" stroke="${orb.color}" stroke-width="${orb.width}" stroke-opacity="${orb.frontOp}"/>`
    );

    const kfName = `kf_${orb.key}`;
    const cls = `orb-${orb.key}`;
    starAnimClasses.push(`.${cls}`);
    keyframesCss.push(buildOrbitStarKeyframes(kfName, orb, orb.reverse));
    keyframesCss.push(`.${cls}{animation:${kfName} ${orb.dur}s linear infinite}`);

    const glowId = orb.starColor === gold ? 'goldHalo' : orb.starColor === ivory ? 'ivoryHalo' : 'iceHalo';
    const headR = orb.key === 'o1' ? (narrow ? 1.9 : 2.15) : narrow ? 1.45 : 1.6;
    const haloR = orb.key === 'o1' ? (narrow ? 8.5 : 10.5) : narrow ? 6.5 : 8.0;
    const sparkOuter = orb.key === 'o1' ? (narrow ? 5.2 : 6.4) : 4.2;

    // 尾迹节点取更大的 animation-delay（相对于负的初始偏移），保证在动画任意时刻都稳稳滞后于主星
    orbStarMarkup.push(
      `<g class="${cls}" style="animation-delay:${r2(orb.delay + 1.15)}s"><circle r="${r2(headR * 0.5)}" fill="${orb.starColor}" opacity="0.28"/></g>`,
      `<g class="${cls}" style="animation-delay:${r2(orb.delay + 0.58)}s"><circle r="${r2(headR * 0.72)}" fill="${orb.starColor}" opacity="0.52"/></g>`,
      `<g class="${cls}" style="animation-delay:${r2(orb.delay)}s"><circle r="${r1(haloR)}" fill="url(#${glowId})"/><path d="${sparkPath(sparkOuter, sparkOuter * 0.16)}" fill="${orb.starColor}" opacity="0.88"/><circle r="${r2(headR)}" fill="#fffaf2"/></g>`
    );
  }

  const twSelectors = '.st1,.st2,.st3';
  const allAnimSelectors = [twSelectors, ...starAnimClasses].join(',');
  const css = `
    @keyframes tw{0%,100%{opacity:.34}50%{opacity:1}}
    .st1{animation:tw 4.6s ease-in-out infinite}
    .st2{animation:tw 5.8s ease-in-out -1.9s infinite}
    .st3{animation:tw 6.9s ease-in-out -3.7s infinite}
    ${keyframesCss.join('')}
    @media (prefers-reduced-motion: reduce){
      ${allAnimSelectors}{animation-play-state:paused !important}
    }
  `;

  const needsIvoryHalo = orbits.some((orb) => orb.starColor === ivory);
  const ivoryHaloDef = needsIvoryHalo
    ? `
    <radialGradient id="ivoryHalo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${ivory}" stop-opacity="0.65"/>
      <stop offset="45%" stop-color="${gold}" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="${gold}" stop-opacity="0"/>
    </radialGradient>`
    : '';
  const defs = `
    <radialGradient id="goldHalo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${gold}" stop-opacity="0.72"/>
      <stop offset="42%" stop-color="${gold}" stop-opacity="0.2"/>
      <stop offset="100%" stop-color="${gold}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="iceHalo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${bright}" stop-opacity="0.72"/>
      <stop offset="44%" stop-color="${ice}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${ice}" stop-opacity="0"/>
    </radialGradient>${ivoryHaloDef}
  `;

  const backMarkup = `
    <g id="celestial-back">
      ${constellationLines.join('\n      ')}
      <g class="st1">${starGroups[0].join('')}</g>
      <g class="st2">${starGroups[1].join('')}</g>
      <g class="st3">${starGroups[2].join('')}</g>
      ${arcMarkup.join('\n      ')}
      ${backOrbitPaths.join('\n      ')}
    </g>
  `;

  const frontMarkup = `
    <g id="celestial-front">
      ${frontOrbitPaths.join('\n      ')}
      ${orbStarMarkup.join('\n      ')}
    </g>
  `;

  return { defs, css, backMarkup, frontMarkup };
}

/**
 * 渲染 Hero 星体主视觉（宽版 900×420 / 窄版 420×380）
 * - theme = 'dark'：无外框、无满铺实心黑底，仅以柔和径向暗场托住球体与左字并在画幅边缘自然羽化为完全透明，融进 GitHub #0d1117；
 * - theme = 'light'：保留圆角黑曜石底板，防止 GitHub 浅色白底吞掉白色微粒与细微星点。
 */
export function renderHeroSvg(cfg, fonts, mode, theme = 'dark') {
  const narrow = mode === 'narrow';
  const isDark = theme === 'dark';
  const W = narrow ? 420 : 900;
  const H = narrow ? 380 : 420;
  const R = narrow ? 14 : 16;
  const padX = narrow ? 28 : 54;
  const topY = narrow ? 34 : 50;

  const p = cfg.palette;
  const slogan = cfg.hero.slogan;
  const ctaLabel = cfg.hero.ctaLabel;
  const atlas = createGlyphAtlas(fonts);
  const sphere = buildParticleSphere(narrow);
  const celestial = buildCelestialField(narrow, sphere, p);

  const fullSlogan = `${slogan.line1} ${slogan.line2Prefix}${slogan.line2Accent}`;
  const ariaText = `${cfg.username} — ${fullSlogan} (${ctaLabel})`;

  // 左上角极简 4 点几何微标 + 离线转曲署名
  const markX = padX;
  const markY = topY - 8.5;
  const emblem = `
    <g opacity="0.92">
      <circle cx="${markX}" cy="${markY}" r="1.6" fill="${p.textPrimary}"/>
      <circle cx="${markX + 5.5}" cy="${markY}" r="1.2" fill="${p.textSecondary}"/>
      <circle cx="${markX}" cy="${markY + 5.5}" r="1.2" fill="${p.textSecondary}"/>
      <circle cx="${markX + 5.5}" cy="${markY + 5.5}" r="1.6" fill="${p.accent}"/>
    </g>
  `;

  const usernameRun = atlas.renderTextRun(cfg.username, padX + 16, topY, {
    weight: 500,
    size: narrow ? 12.5 : 13.5,
    tracking: narrow ? 0.9 : 1.1,
    fill: p.username,
  });

  // 非居中英文格言（保留原有文案，不追加自我介绍小字）
  const sloganSize = narrow ? 19.5 : 27;
  const sloganTracking = narrow ? -0.35 : -0.5;
  const line1Y = narrow ? 284 : 254;
  const line2Y = narrow ? 310 : 290;

  const sloganLine1 = atlas.renderTextRun(slogan.line1, padX, line1Y, {
    weight: 300,
    size: sloganSize,
    tracking: sloganTracking,
    fill: p.textPrimary,
  });
  const sloganLine2Prefix = atlas.renderTextRun(slogan.line2Prefix, padX, line2Y, {
    weight: 300,
    size: sloganSize,
    tracking: sloganTracking,
    fill: p.textSecondary,
  });
  const sloganLine2Accent = atlas.renderTextRun(
    slogan.line2Accent,
    padX + sloganLine2Prefix.width,
    line2Y,
    {
      weight: 400,
      size: sloganSize,
      tracking: sloganTracking,
      fill: p.textPrimary,
    }
  );

  // 底部交互门户入口胶囊标（宽度随转曲实测宽度自适应）
  const pillStyle = {
    weight: 600,
    size: narrow ? 9.5 : 10.5,
    tracking: narrow ? 1.05 : 1.35,
    fill: p.accentBright,
  };
  const pillTextW = atlas.measureText(ctaLabel, pillStyle);
  const pillH = narrow ? 32 : 36;
  const pillY = narrow ? 328 : 332;
  const pillDotOffset = narrow ? 14 : 16;
  const pillTextX = padX + (narrow ? 26 : 30);
  const pillW = Math.ceil((pillTextX - padX) + pillTextW + (narrow ? 16 : 20));
  const pillTextY = pillY + pillH / 2 + pillStyle.size * 0.35;
  const pillRun = atlas.renderTextRun(ctaLabel, pillTextX, pillTextY, pillStyle);

  const ctaPill = `
    <g>
      <rect x="${padX}" y="${pillY}" width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="#080e18" fill-opacity="${isDark ? '0.88' : '0.96'}" stroke="${isDark ? '#32425e' : p.borderActive}" stroke-width="1"/>
      <circle cx="${padX + pillDotOffset}" cy="${pillY + pillH / 2}" r="${narrow ? 3.8 : 4.2}" fill="${p.accent}" opacity="0.22"/>
      <circle cx="${padX + pillDotOffset}" cy="${pillY + pillH / 2}" r="${narrow ? 2.1 : 2.3}" fill="${p.accent}"/>
      ${pillRun.markup}
    </g>
  `;

  // 深色无框融合版的背景与边缘羽化遮罩：所有径向暗场严格在画幅边界前归零透明度，杜绝硬切方边
  const sphereAmbientR = narrow ? 136 : 208;
  const backdropDefs = isDark
    ? `
    <linearGradient id="fadeXGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="6%" stop-color="#ffffff" stop-opacity="1"/>
      <stop offset="94%" stop-color="#ffffff" stop-opacity="1"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="fadeYGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="8%" stop-color="#ffffff" stop-opacity="1"/>
      <stop offset="92%" stop-color="#ffffff" stop-opacity="1"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <mask id="fieldFadeX" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">
      <rect width="${W}" height="${H}" fill="url(#fadeXGrad)"/>
    </mask>
    <mask id="fieldFadeY" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">
      <rect width="${W}" height="${H}" fill="url(#fadeYGrad)"/>
    </mask>
    <radialGradient id="ambientSphere" gradientUnits="userSpaceOnUse" cx="${sphere.cx}" cy="${sphere.cy}" r="${sphereAmbientR}">
      <stop offset="0%" stop-color="#010306" stop-opacity="0.9"/>
      <stop offset="66%" stop-color="#03060c" stop-opacity="0.78"/>
      <stop offset="83%" stop-color="#060a12" stop-opacity="0.5"/>
      <stop offset="95%" stop-color="#0a0f18" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#0d1117" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="ambientText" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${narrow ? 130 : 185}" gradientTransform="${narrow ? 'translate(185 305) scale(1.38 0.44)' : 'translate(235 280) scale(1.22 0.56)'}">
      <stop offset="0%" stop-color="#04070d" stop-opacity="0.58"/>
      <stop offset="58%" stop-color="#060a12" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#0d1117" stop-opacity="0"/>
    </radialGradient>`
    : `
    <clipPath id="heroClip">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${R}"/>
    </clipPath>
    <radialGradient id="heroBg" cx="${narrow ? '52%' : '70%'}" cy="${narrow ? '38%' : '48%'}" r="76%">
      <stop offset="0%" stop-color="${p.bgDeep}"/>
      <stop offset="100%" stop-color="#010204"/>
    </radialGradient>
    <radialGradient id="textShield" cx="${narrow ? '35%' : '22%'}" cy="${narrow ? '84%' : '70%'}" r="${narrow ? '34%' : '32%'}">
      <stop offset="0%" stop-color="#020408" stop-opacity="0.72"/>
      <stop offset="68%" stop-color="#020408" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#020408" stop-opacity="0"/>
    </radialGradient>`;

  // 浅色页黑曜石底板保留极细 #1e2533 内描边，防止纯白页面背景吃掉星点边缘（注释留在源码侧，避免写入 SVG 产物多占字节）
  const sceneBody = isDark
    ? `
  <circle cx="${sphere.cx}" cy="${sphere.cy}" r="${sphereAmbientR}" fill="url(#ambientSphere)"/>
  <g mask="url(#fieldFadeX)">
    <g mask="url(#fieldFadeY)">
      ${celestial.backMarkup}
      ${sphere.atmosphereMarkup}
    </g>
  </g>
  ${sphere.particleMarkup}
  <g mask="url(#fieldFadeX)">
    <g mask="url(#fieldFadeY)">
      ${celestial.frontMarkup}
    </g>
  </g>
  <rect width="${W}" height="${H}" fill="url(#ambientText)"/>`
    : `
  <g clip-path="url(#heroClip)">
    <rect width="${W}" height="${H}" fill="url(#heroBg)"/>
    ${celestial.backMarkup}
    ${sphere.atmosphereMarkup}
    ${sphere.particleMarkup}
    ${celestial.frontMarkup}
    <rect width="${W}" height="${H}" fill="url(#textShield)"/>
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${R}" fill="none" stroke="#1e2533" stroke-width="1"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaText)}">
  <title>${esc(ariaText)}</title>
  <defs>${backdropDefs}
    <radialGradient id="nebulaGlow" cx="44%" cy="42%" r="54%">
      <stop offset="0%" stop-color="${p.accentGlow}" stop-opacity="0.16"/>
      <stop offset="52%" stop-color="#0d1726" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="${p.bgPure}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="sphereBody" cx="30%" cy="28%" r="72%">
      <stop offset="0%" stop-color="#162238" stop-opacity="0.1"/>
      <stop offset="70%" stop-color="#04070d" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="${p.bgPure}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="sphereShade" cx="30%" cy="28%" fx="20%" fy="20%" r="80%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
      <stop offset="34%" stop-color="#ffffff" stop-opacity="0.97"/>
      <stop offset="58%" stop-color="#ffffff" stop-opacity="0.82"/>
      <stop offset="82%" stop-color="#ffffff" stop-opacity="0.54"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.36"/>
    </radialGradient>
    <mask id="sphereShadeMask" maskUnits="userSpaceOnUse" x="${sphere.cx - sphere.radius - 2}" y="${sphere.cy - sphere.radius - 2}" width="${(sphere.radius + 2) * 2}" height="${(sphere.radius + 2) * 2}">
      <rect x="${sphere.cx - sphere.radius - 2}" y="${sphere.cy - sphere.radius - 2}" width="${(sphere.radius + 2) * 2}" height="${(sphere.radius + 2) * 2}" fill="url(#sphereShade)"/>
    </mask>${celestial.defs}
    ${atlas.renderDefs()}
  </defs>
  <style>${sphere.css}${celestial.css}</style>
${sceneBody}

  ${emblem}
  ${usernameRun.markup}
  ${sloganLine1.markup}
  ${sloganLine2Prefix.markup}
  ${sloganLine2Accent.markup}
  ${ctaPill}
</svg>
`;
}

// 简易 CRC32、十六进制色值解析与 PNG 编码器：仅依赖 Node 内置 node:zlib 离线产出无外链候选头像
function hexToRgb(hex) {
  const n = parseInt(String(hex).replace(/^#/, ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbPng(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // 滤波器类型 0 (None)
    rgb.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: Truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * 离线生成同配色「深空星核」候选头像（512×512 PNG）：
 * 从配置色板读取冰蓝与微暖香槟金点缀色，呼应主页 3D 粒子球、斜置双轨与十字星芒，裁切为 GitHub 圆形头像时留白舒展
 */
export function renderAvatarPng(palette = {}) {
  const size = 512;
  const cx = size / 2;
  const cy = size / 2;
  const R = 148;
  const rand = mulberry32(20261222);
  const [warmR, warmG, warmB] = hexToRgb(palette.accentWarm || '#f5d0a9');
  const [iceR, iceG, iceB] = hexToRgb(palette.accent || '#a8cbff');

  // 浮点帧缓冲避免反复叠加发光时提前截断色阶
  const fb = new Float32Array(size * size * 3);
  const addPixel = (ix, iy, r, g, b, a) => {
    if (ix < 0 || ix >= size || iy < 0 || iy >= size || a <= 0) return;
    const idx = (iy * size + ix) * 3;
    fb[idx] += r * a;
    fb[idx + 1] += g * a;
    fb[idx + 2] += b * a;
  };
  const splatGlow = (px, py, radius, r, g, b, intensity) => {
    const minX = Math.max(0, Math.floor(px - radius * 2.6));
    const maxX = Math.min(size - 1, Math.ceil(px + radius * 2.6));
    const minY = Math.max(0, Math.floor(py - radius * 2.6));
    const maxY = Math.min(size - 1, Math.ceil(py + radius * 2.6));
    const inv = 1 / (2 * radius * radius);
    for (let y = minY; y <= maxY; y++) {
      const dy = y - py;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - px;
        const w = Math.exp(-(dx * dx + dy * dy) * inv) * intensity;
        if (w > 0.002) addPixel(x, y, r, g, b, w);
      }
    }
  };

  // 背景深空径向底色与柔和冰蓝左上星云辉光
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - cx) / (size * 0.5);
      const dy = (y - cy) / (size * 0.5);
      const d = Math.hypot(dx, dy);
      const nx = (x - (cx - 56)) / 245;
      const ny = (y - (cy - 58)) / 245;
      const neb = Math.exp(-(nx * nx + ny * ny) * 1.45);
      const vig = Math.max(0, 1 - d * 0.85);
      const rim = Math.exp(-((d - 0.58) ** 2) / 0.025) * 0.14;
      const idx = (y * size + x) * 3;
      fb[idx] = 2 + 5 * vig + 18 * neb + 22 * rim;
      fb[idx + 1] = 4 + 9 * vig + 36 * neb + 38 * rim;
      fb[idx + 2] = 8 + 16 * vig + 68 * neb + 64 * rim;
    }
  }

  // 外围精致背景微星
  for (let i = 0; i < 64; i++) {
    const a = rand() * Math.PI * 2;
    const rad = R + 22 + rand() * 84;
    const sx = cx + Math.cos(a) * rad;
    const sy = cy + Math.sin(a) * rad;
    const warm = rand() > 0.82;
    splatGlow(
      sx,
      sy,
      rand() > 0.85 ? 1.45 : 0.85,
      warm ? warmR : 210,
      warm ? warmG : 228,
      warm ? warmB : 255,
      0.28 + rand() * 0.45
    );
  }

  // 绘制斜置双椭圆轨道函数（back / front 分离，形成立体环绕）
  const drawOrbitHalf = (rx, ry, tiltDeg, isFront, r, g, b, op, thickness) => {
    const t0 = isFront ? 0 : Math.PI;
    const t1 = isFront ? Math.PI : Math.PI * 2;
    const steps = 420;
    for (let i = 0; i <= steps; i++) {
      const theta = t0 + ((t1 - t0) * i) / steps;
      const [ox, oy] = ellipsePoint(cx, cy, rx, ry, tiltDeg, theta);
      const fade = 0.65 + 0.35 * Math.sin(Math.PI * (i / steps));
      splatGlow(ox, oy, thickness, r, g, b, op * fade);
    }
  };

  // 球后半弧须先于粒子球绘制，配合球前半弧形成立体环绕遮挡
  drawOrbitHalf(206, 56, -24, false, iceR, iceG, iceB, 0.24, 0.85);
  drawOrbitHalf(192, 68, 19, false, warmR, warmG, warmB, 0.14, 0.72);

  // 球体微粒壳（斐波那契分布 + 有机抖动 + 受光着色 + 菲涅尔临边增亮）
  const count = 4200;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const z0 = 1 - (i / (count - 1)) * 2;
    const rr0 = Math.sqrt(Math.max(0, 1 - z0 * z0));
    const phi = golden * i + (rand() - 0.5) * 0.18;
    const isOuter = i < count * 0.88;
    const shellR = R * (isOuter ? 0.94 + rand() * 0.06 : 0.45 + rand() * 0.48);
    const sx = Math.cos(phi) * rr0 * shellR;
    const sy = z0 * shellR;
    const sz = Math.sin(phi) * rr0 * shellR;
    // 绕 X 轴倾仰 22°、绕 Z 轴轻斜 -16°
    const cosX = Math.cos(0.38);
    const sinX = Math.sin(0.38);
    const y1 = sy * cosX - sz * sinX;
    const z1 = sy * sinX + sz * cosX;
    const cosZ = Math.cos(-0.28);
    const sinZ = Math.sin(-0.28);
    const px = cx + sx * cosZ - y1 * sinZ;
    const py = cy + sx * sinZ + y1 * cosZ;
    const depth = (z1 / R + 1) * 0.5;
    const light = 0.28 + 0.72 * Math.max(0, (-sx * 0.42 - y1 * 0.45 + z1 * 0.78) / R);
    const fresnel = 0.45 + 0.55 * Math.pow(Math.hypot(sx, y1) / R, 2.2);
    const bright = (isOuter ? 0.52 : 0.26) * light * fresnel * (0.45 + 0.55 * depth);
    const isSpark = rand() > 0.94;
    const cr = isSpark ? 255 : 210 + 40 * depth;
    const cg = isSpark ? 250 : 228 + 25 * depth;
    const cb = 255;
    splatGlow(px, py, isSpark ? 1.15 : 0.72, cr, cg, cb, Math.min(1.0, bright * (isSpark ? 1.75 : 1.0)));
  }

  // 球体极细外晕光圈
  const rimSteps = 540;
  for (let i = 0; i < rimSteps; i++) {
    const a = (i / rimSteps) * Math.PI * 2;
    const rx = cx + Math.cos(a) * R;
    const ry = cy + Math.sin(a) * R;
    const lit = 0.25 + 0.75 * Math.max(0, -Math.cos(a + 0.7));
    splatGlow(rx, ry, 0.95, 198, 222, 255, 0.22 * lit);
  }

  // 球前半弧置于粒子球与外晕之后，压住球体边缘以完成前后穿插
  drawOrbitHalf(206, 56, -24, true, Math.min(255, iceR + 10), Math.min(255, iceG + 9), iceB, 0.48, 0.92);
  drawOrbitHalf(192, 68, 19, true, warmR, warmG, warmB, 0.28, 0.78);

  // 右上前弧上的香槟金十字星芒（呼应主页椭圆轨道巡航主星）
  const [starX, starY] = ellipsePoint(cx, cy, 206, 56, -24, 0.58);
  splatGlow(starX, starY, 10.5, warmR, warmG, warmB, 0.24);
  splatGlow(starX, starY, 3.2, 255, 242, 220, 0.85);
  for (let k = -18; k <= 18; k++) {
    const falloff = Math.exp(-(k * k) / 42);
    splatGlow(starX + k, starY, 0.75, 255, 236, 204, 0.72 * falloff);
    splatGlow(starX, starY + k, 0.75, 255, 236, 204, 0.72 * falloff);
  }

  // 左侧轨道冰蓝伴星
  const [iceX, iceY] = ellipsePoint(cx, cy, 192, 68, 19, Math.PI * 0.82);
  splatGlow(iceX, iceY, 5.8, iceR, iceG, iceB, 0.34);
  splatGlow(iceX, iceY, 1.9, 238, 246, 255, 0.9);

  // 线性硬裁剪至 [0, 255] 并取整回 8 位 RGB（未做色调映射曲线，高亮星核处直接饱和封顶以保锐利闪点）
  const rgb = Buffer.alloc(size * size * 3);
  for (let i = 0; i < rgb.length; i++) {
    const v = fb[i];
    rgb[i] = Math.min(255, Math.max(0, Math.round(v)));
  }
  return encodeRgbPng(size, size, rgb);
}

export function renderReadme(cfg) {
  const heroAlt = `${cfg.username} — ${cfg.hero.slogan.line1} ${cfg.hero.slogan.line2Prefix}${cfg.hero.slogan.line2Accent} (${cfg.hero.ctaLabel})`;

  // 一图到底释放原生 Pinned 首屏；四路 <source> 必须按“先窄后宽”排列防止宽版条件在窄屏上抢先命中；
  // 末尾兜底 <img> 指向自带黑曜石衬底的浅色宽版，确保不支持 <picture> 的白底阅读器也能清晰呈现白色星尘与转曲文字
  return `<!-- 由 scripts/render.mjs 根据 data/config.json 自动生成，请修改配置文件而非直接手改本文件 -->

<p>
  <a href="${esc(cfg.portalUrl)}">
    <picture>
      <source media="(prefers-color-scheme: light) and (max-width: 600px)" srcset="./assets/hero-light-narrow.svg">
      <source media="(prefers-color-scheme: dark) and (max-width: 600px)" srcset="./assets/hero-dark-narrow.svg">
      <source media="(prefers-color-scheme: light)" srcset="./assets/hero-light-wide.svg">
      <source media="(prefers-color-scheme: dark)" srcset="./assets/hero-dark-wide.svg">
      <img src="./assets/hero-light-wide.svg" alt="${esc(heroAlt)}" width="100%">
    </picture>
  </a>
</p>
`;
}

function replaceMarkedBlock(source, markerName, innerLines, commentStyle = 'html') {
  const pattern =
    commentStyle === 'css'
      ? new RegExp(`(\\/\\* BEGIN ${markerName}\\b[^*]*\\*\\/)([\\s\\S]*?)(\\/\\* END ${markerName} \\*\\/)`)
      : new RegExp(`(<!-- BEGIN ${markerName}\\b[^>]*-->)([\\s\\S]*?)(<!-- END ${markerName} -->)`);
  if (!pattern.test(source)) {
    throw new Error(`同步 site/ 配置失败：未找到标记块 ${markerName}`);
  }
  return source.replace(pattern, (_, open, _old, close) => `${open}\n${innerLines}\n${close}`);
}

// 将 data/config.json 的文案、链接与色板离线烘焙进 site/ 静态文件，使 site/ 无需运行时 fetch 本地 JSON 即可双击打开并与主页严格同源
export async function syncSiteWithConfig(cfg) {
  const p = cfg.palette;
  const slogan = cfg.hero.slogan;
  const fullSlogan = `${slogan.line1} ${slogan.line2Prefix}${slogan.line2Accent}`;

  let html = await readFile(SITE_INDEX_PATH, 'utf8');
  html = replaceMarkedBlock(
    html,
    'CONFIG_META',
    [
      `  <title>${esc(cfg.username)} — Interactive Particle Space</title>`,
      `  <meta name="description" content="${esc(`${cfg.username} — ${fullSlogan}`)}" />`,
    ].join('\n')
  );
  html = replaceMarkedBlock(
    html,
    'CONFIG_CANVAS',
    [
      '    <canvas',
      '      id="planet-canvas"',
      `      data-col-glow="${esc(p.accentGlow)}"`,
      `      data-col-accent="${esc(p.accent)}"`,
      `      data-col-bright="${esc(p.accentBright)}"`,
      '    ></canvas>',
    ].join('\n')
  );
  html = replaceMarkedBlock(
    html,
    'CONFIG_HUD',
    [
      '      <header class="brand">',
      '        <span class="emblem" aria-hidden="true">',
      '          <i class="d1"></i><i class="d2"></i><i class="d3"></i><i class="d4"></i>',
      '        </span>',
      `        <span class="username">${esc(cfg.username)}</span>`,
      '      </header>',
      '',
      '      <section class="editorial">',
      '        <p class="slogan">',
      `          <span class="slogan-line">${esc(slogan.line1)}</span>`,
      `          <span class="slogan-line"><span class="slogan-muted">${esc(slogan.line2Prefix)}</span><span class="slogan-accent">${esc(slogan.line2Accent)}</span></span>`,
      '        </p>',
      '      </section>',
    ].join('\n')
  );
  html = replaceMarkedBlock(
    html,
    'CONFIG_NAV',
    [
      '      <a',
      '        id="back-profile-link"',
      '        class="back-pill"',
      `        href="${esc(cfg.profileUrl)}"`,
      '        data-ignore-pointer="true"',
      '      >',
      '        <span class="pill-dot" aria-hidden="true"></span>',
      '        <span>GitHub Profile ↗</span>',
      '      </a>',
    ].join('\n')
  );
  await writeFile(SITE_INDEX_PATH, toCrlf(html), 'utf8');

  let css = await readFile(SITE_STYLE_PATH, 'utf8');
  css = replaceMarkedBlock(
    css,
    'CONFIG_PALETTE',
    [
      ':root {',
      `  --bg-pure: ${p.bgPure};`,
      `  --bg-deep: ${p.bgDeep};`,
      `  --border: ${p.border};`,
      `  --border-active: ${p.borderActive};`,
      `  --username: ${p.username};`,
      `  --text-primary: ${p.textPrimary};`,
      `  --text-secondary: ${p.textSecondary};`,
      `  --accent: ${p.accent};`,
      `  --accent-bright: ${p.accentBright};`,
      `  --accent-glow: ${p.accentGlow};`,
      '}',
    ].join('\n'),
    'css'
  );
  await writeFile(SITE_STYLE_PATH, toCrlf(css), 'utf8');

  // 统一保持仓库既有 CRLF 换行符约定，避免跨工具编辑引入 LF/CRLF 混排差异
  for (const staticPath of [SITE_SCRIPT_PATH, PREVIEW_INDEX_PATH]) {
    const raw = await readFile(staticPath, 'utf8');
    const normalized = toCrlf(raw);
    if (raw !== normalized) {
      await writeFile(staticPath, normalized, 'utf8');
    }
  }
}

async function main() {
  const cfg = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  const fonts = await loadFonts();

  // 每次重建前清空 assets/：verify.mjs 会全量扫描该目录内所有 *.svg，清理残留文件可防止旧版小样触发误报
  await rm(ASSETS_DIR, { recursive: true, force: true });
  await mkdir(ASSETS_DIR, { recursive: true });

  await writeFile(new URL('hero-dark-wide.svg', ASSETS_DIR), toCrlf(renderHeroSvg(cfg, fonts, 'wide', 'dark')), 'utf8');
  await writeFile(new URL('hero-dark-narrow.svg', ASSETS_DIR), toCrlf(renderHeroSvg(cfg, fonts, 'narrow', 'dark')), 'utf8');
  await writeFile(new URL('hero-light-wide.svg', ASSETS_DIR), toCrlf(renderHeroSvg(cfg, fonts, 'wide', 'light')), 'utf8');
  await writeFile(new URL('hero-light-narrow.svg', ASSETS_DIR), toCrlf(renderHeroSvg(cfg, fonts, 'narrow', 'light')), 'utf8');
  await writeFile(AVATAR_OUTPUT_PATH, renderAvatarPng(cfg.palette));

  await writeFile(README_PATH, toCrlf(renderReadme(cfg)), 'utf8');
  await syncSiteWithConfig(cfg);
  console.log('渲染完成：已输出 4 张深浅双态 Hero SVG、候选头像 preview/avatar-candidate.png 与 README.md，并完成 site/ 配置同步');
}

// 仅在作为主脚本直接运行时执行落盘，允许验证脚本按模块导入纯渲染函数做多边界自测；
// Windows 下盘符大小写可能不一致（d:\ vs D:\），需按平台做大小写不敏感路径比对避免静默不执行
function isDirectEntry() {
  if (!process.argv[1]) return false;
  const selfPath = resolve(fileURLToPath(import.meta.url));
  const entryPath = resolve(process.argv[1]);
  return process.platform === 'win32'
    ? selfPath.toLowerCase() === entryPath.toLowerCase()
    : selfPath === entryPath;
}

if (isDirectEntry()) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
