// 本地离线 SVG 与 README 唯一生成脚本（禁止手改自动生成的 assets/*.svg 与 README.md）
// 设计原因：GitHub 主页沙箱禁止运行 <script>、屏蔽鼠标事件并拦截外链字体，同时本项目约定零服务端与零定时任务；
// 因此在本地构建期通过 opentype.js 把静态 Inter .woff 字体转曲为纯矢量 <path> 轮廓，
// 并生成上下两幅纯黑圆角 SVG：上幅为对标 equaldcdn.com 三层结构的 3D 自漫游发光粒子球，下幅为双舱 Bento 画幅。
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
const INTER_FILES_DIR = new URL('node_modules/@fontsource/inter/files/', ROOT);

// opentype.js 1.3.x 不支持解析 .woff2 压缩格式，必须显式指向包内静态 .woff 文件
const FONT_WEIGHT_FILES = {
  300: 'inter-latin-300-normal.woff',
  400: 'inter-latin-400-normal.woff',
  500: 'inter-latin-500-normal.woff',
  600: 'inter-latin-600-normal.woff',
};

// 字形轮廓在 <defs> 中统一以 100px 基准字号归一化存储，渲染时仅按 size/100 缩放；
// 这样同一字符在整张 SVG 里只存一次路径数据（把 Bento 体积从 >120KB 压到 ~40KB），且小字号仍保留 0.1% em 的锐利精度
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
    // 实心东北向细箭头轮廓（y=0 为基线，大写顶线约 -73），随字重微调视觉平衡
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

  // 按实际字形宽度做英文按词换行；遇超长无空格词（如长仓库名/链接）自动回退按字符切行，防止溢出卡片边界或撞入状态胶囊
  function wrapText(text, maxWidth, style) {
    const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const lines = [];

    const breakLongWord = (word) => {
      const chunks = [];
      let seg = '';
      for (const ch of [...word]) {
        const next = seg + ch;
        if (seg && measureText(next, style) > maxWidth) {
          chunks.push(seg);
          seg = ch;
        } else {
          seg = next;
        }
      }
      if (seg) chunks.push(seg);
      return chunks;
    };

    let current = '';
    for (const word of words) {
      if (!current) {
        if (measureText(word, style) <= maxWidth) {
          current = word;
        } else {
          const parts = breakLongWord(word);
          lines.push(...parts.slice(0, -1));
          current = parts[parts.length - 1];
        }
        continue;
      }

      const candidate = `${current} ${word}`;
      if (measureText(candidate, style) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        if (measureText(word, style) <= maxWidth) {
          current = word;
        } else {
          const parts = breakLongWord(word);
          lines.push(...parts.slice(0, -1));
          current = parts[parts.length - 1];
        }
      }
    }
    if (current) lines.push(current);
    return lines;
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

  return { measureText, wrapText, renderTextRun, renderDefs };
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

// 球体版面基准：严格保留 Phase 2 已确认的圆心与半径，确保与左侧转曲文案呼吸间距不变
const SPHERE_LAYOUT = {
  wide: { cx: 648, cy: 248, radius: 176, dotCount: 15600, rimCount: 1150 },
  narrow: { cx: 210, cy: 166, radius: 102, dotCount: 5400, rimCount: 560 },
};

// 三层连续衔接的同心球壳（84% 集中于 0.942~1.0R 外壳以形成几何菲涅尔临边加密，16% 留给中内核填实纵深并保持球心深邃透黑）：
// - 每层内所有纬度环共享同一自转周期，构成严格的三维刚体旋转 SO(3)，保证噪声团簇长时运行也绝不产生环间水平撕裂；
// - 三层各自采用不同的自转轴倾角与非公度周期，叠加出柔和的多层立体交错漫游感；
// - ringStep 按各层径向厚度在 22° 视点仰角下的屏幕投影带宽设定（外壳 2.75/1.85px 保证赤道投影重叠率宽版 1.50x / 窄版 1.29x，计入微粒线宽后均 >1.7x，中内核放宽步长控制 DOM 节点数）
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
 * 2. 避开多关键帧直线插值与烘焙静态明暗：仅使用单段 linear 360° 连续旋转，立体受光体积感由顶层纯黑透明度径向遮罩 #sphereShade 实时调制；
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

/**
 * 渲染第一幅 Hero 星体主视觉舱 SVG（宽版 900×500 / 窄版 420×440）
 * 始终保持纯黑深空质感，所有文字离线转曲为 <path>，并在根节点保留完整无障碍语义
 */
export function renderHeroSvg(cfg, fonts, mode) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900;
  const H = narrow ? 440 : 500;
  const R = narrow ? 14 : 16;
  const padX = narrow ? 28 : 54;
  const topY = narrow ? 38 : 54;

  const p = cfg.palette;
  const slogan = cfg.hero.slogan;
  const ctaLabel = cfg.hero.ctaLabel;
  const atlas = createGlyphAtlas(fonts);
  const sphere = buildParticleSphere(narrow);

  const fullSlogan = `${slogan.line1} ${slogan.line2Prefix}${slogan.line2Accent}`;
  const ariaText = `${cfg.username} — ${fullSlogan} (${ctaLabel})`;

  // 左上角极简 4 点几何微标 + 离线转曲署名
  const markX = padX;
  const markY = topY - 8.5;
  const emblem = `
    <g opacity="0.9">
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

  // 非居中英文格言（不加哲学家落款），按双行视觉重心精准排布
  const sloganSize = narrow ? 19.5 : 27;
  const sloganTracking = narrow ? -0.35 : -0.5;
  const line1Y = narrow ? 314 : 302;
  const line2Y = narrow ? 342 : 340;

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

  // 底部交互门户入口胶囊标（宽度随转曲实测宽度自适应，杜绝文字压边或留白失衡）
  const pillStyle = {
    weight: 600,
    size: narrow ? 9.5 : 10.5,
    tracking: narrow ? 1.05 : 1.35,
    fill: p.accentBright,
  };
  const pillTextW = atlas.measureText(ctaLabel, pillStyle);
  const pillH = narrow ? 32 : 36;
  const pillY = narrow ? 374 : 396;
  const pillDotOffset = narrow ? 14 : 16;
  const pillTextX = padX + (narrow ? 26 : 30);
  const pillW = Math.ceil((pillTextX - padX) + pillTextW + (narrow ? 16 : 20));
  const pillTextY = pillY + pillH / 2 + pillStyle.size * 0.35;
  const pillRun = atlas.renderTextRun(ctaLabel, pillTextX, pillTextY, pillStyle);

  const ctaPill = `
    <g>
      <rect x="${padX}" y="${pillY}" width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="#090e17" stroke="${p.borderActive}" stroke-width="1"/>
      <circle cx="${padX + pillDotOffset}" cy="${pillY + pillH / 2}" r="${narrow ? 3.8 : 4.2}" fill="${p.accent}" opacity="0.22"/>
      <circle cx="${padX + pillDotOffset}" cy="${pillY + pillH / 2}" r="${narrow ? 2.1 : 2.3}" fill="${p.accent}"/>
      ${pillRun.markup}
    </g>
  `;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaText)}">
  <title>${esc(ariaText)}</title>
  <defs>
    <clipPath id="heroClip">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${R}"/>
    </clipPath>
    <radialGradient id="heroBg" cx="${narrow ? '52%' : '70%'}" cy="${narrow ? '38%' : '48%'}" r="76%">
      <stop offset="0%" stop-color="${p.bgDeep}"/>
      <stop offset="100%" stop-color="${p.bgPure}"/>
    </radialGradient>
    <radialGradient id="nebulaGlow" cx="44%" cy="42%" r="54%">
      <stop offset="0%" stop-color="${p.accentGlow}" stop-opacity="0.14"/>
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
    </mask>
    <radialGradient id="textShield" cx="${narrow ? '35%' : '20%'}" cy="${narrow ? '90%' : '76%'}" r="${narrow ? '34%' : '32%'}">
      <stop offset="0%" stop-color="${p.bgPure}" stop-opacity="0.82"/>
      <stop offset="70%" stop-color="${p.bgPure}" stop-opacity="0.36"/>
      <stop offset="100%" stop-color="${p.bgPure}" stop-opacity="0"/>
    </radialGradient>
    ${atlas.renderDefs()}
  </defs>
  <style>${sphere.css}</style>

  <g clip-path="url(#heroClip)">
    <rect width="${W}" height="${H}" fill="url(#heroBg)"/>
    ${sphere.atmosphereMarkup}
    ${sphere.particleMarkup}
    <rect width="${W}" height="${H}" fill="url(#textShield)"/>
  </g>

  <!-- 极细内描边内缩 0.5px，确保卡片在 GitHub 深色与浅色背景上轮廓锐利且不被 viewBox 裁虚 -->
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${R}" fill="none" stroke="${p.border}" stroke-width="1"/>

  ${emblem}
  ${usernameRun.markup}
  ${sloganLine1.markup}
  ${sloganLine2Prefix.markup}
  ${sloganLine2Accent.markup}
  ${ctaPill}
</svg>
`;
}

// 规范化作品舱列表：0 项时自动注入 1 个默认待机占位舱，并为缺失状态标的条目补齐默认状态文案
export function normalizeLabItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return [
      {
        active: false,
        title: 'Lab 01 // Reserved',
        description: 'Next exploration in progress.',
        status: 'STANDBY',
      },
    ];
  }
  return rawItems.map((item, idx) => {
    const active = Boolean(item.active);
    return {
      active,
      title: item.title || `Lab 0${idx + 1} // Reserved`,
      description: item.description || (active ? '' : 'Next exploration in progress.'),
      status: item.status || (active ? 'LIVE ↗' : 'STANDBY'),
    };
  });
}

/**
 * 渲染第二幅 Bento 双舱画幅 SVG（宽版默认 900×380 左右分栏 / 窄版默认 420×520 上下叠放）
 * 支持 labs.items 边界规则：0 项自动生成待机占位舱，1 项单舱舒展占满右栏，2 项标准高度，3~6 项自动向下延展画布高度防止裁切
 */
export function renderBentoSvg(cfg, fonts, mode) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900;
  const R = narrow ? 14 : 16;
  const p = cfg.palette;
  const persp = cfg.perspective;
  const items = normalizeLabItems(cfg.labs?.items);
  const atlas = createGlyphAtlas(fonts);

  // 动态高度与作品舱尺寸计算：
  // - 宽版与窄版在 2 项标准配置下严格保持 380px / 520px，>=3 项按单卡步长向下自然延展防止裁切；
  // - 窄版先测量上方 01 / PERSPECTIVE 实际换行高度，确保未来拉长文案时分割线自动下推而不与正文碰撞
  const cardGap = 16;
  const baseCardH = narrow ? 114 : 118;
  const bottomPad = narrow ? 28 : 44;

  const narrowPadX = 28;
  const narrowInnerW = W - narrowPadX * 2;
  const narrowTitleStyle = { weight: 300, size: 21, tracking: -0.35, fill: p.textPrimary };
  const narrowBodyStyle = { weight: 400, size: 12.5, tracking: -0.05, fill: p.textSecondary };
  const narrowTitleLines = narrow ? atlas.wrapText(persp.title, narrowInnerW, narrowTitleStyle) : [];
  const narrowBodyLines = narrow ? atlas.wrapText(persp.body, narrowInnerW, narrowBodyStyle) : [];
  const narrowBodyBottomY = narrow
    ? 78 + narrowTitleLines.length * 27 + 7 + Math.max(0, narrowBodyLines.length - 1) * 20
    : 0;
  const narrowDivY = narrow ? Math.max(184, narrowBodyBottomY + 28) : 0;

  const cardsTopY = narrow ? narrowDivY + 64 : 84;
  const minTwoCardH = narrow ? Math.max(520, cardsTopY + baseCardH * 2 + cardGap + bottomPad) : 380;
  const H =
    items.length <= 2
      ? minTwoCardH
      : minTwoCardH + (items.length - 2) * (baseCardH + cardGap);
  const singleCardH = H - cardsTopY - bottomPad;
  const cardH = items.length === 1 ? singleCardH : baseCardH;

  const labSummary = items.map((it) => `${it.title} (${it.status})`).join('; ');
  const ariaText = `${persp.index} — ${persp.title} | ${cfg.labs.index} — ${labSummary}`;

  const elements = [];

  if (!narrow) {
    // 桌面宽版：左舱 01 / PERSPECTIVE（x=44..356）+ 竖向细分割线（x=392）+ 右舱 02 / SELECTED LABS（x=432..856）
    const leftX = 44;
    const leftW = 312;
    const divX = 392;
    const rightX = 432;
    const rightW = W - rightX - 44;

    // 左舱模块编号
    elements.push(`<circle cx="${leftX + 3}" cy="50" r="2.2" fill="${p.accent}" opacity="0.85"/>`);
    elements.push(
      atlas.renderTextRun(persp.index, leftX + 13, 54, {
        weight: 500,
        size: 11,
        tracking: 1.4,
        fill: p.textSecondary,
      }).markup
    );

    // 左舱主标题：220px 阈值恰将 "Calm craft." (117px) 与 "Generative form." (182px) 拆为对仗两行，避免 270px 时把 "form." 甩成孤词
    const titleStyle = { weight: 300, size: 24, tracking: -0.45, fill: p.textPrimary };
    const titleLines = atlas.wrapText(persp.title, 220, titleStyle);
    let cursorY = 110;
    for (const line of titleLines) {
      elements.push(atlas.renderTextRun(line, leftX, cursorY, titleStyle).markup);
      cursorY += 32;
    }

    // 左舱理念正文
    const bodyStyle = { weight: 400, size: 13.5, tracking: -0.05, fill: p.textSecondary };
    const bodyLines = atlas.wrapText(persp.body, leftW, bodyStyle);
    cursorY += 14;
    for (const line of bodyLines) {
      elements.push(atlas.renderTextRun(line, leftX, cursorY, bodyStyle).markup);
      cursorY += 23;
    }

    // 左下角极简几何标尺线（纯视觉平衡锚点，不追加未审批文案）
    const ruleY = H - 46;
    elements.push(`<line x1="${leftX}" y1="${ruleY}" x2="${leftX + 56}" y2="${ruleY}" stroke="${p.border}" stroke-width="1"/>`);
    elements.push(`<line x1="${leftX}" y1="${ruleY}" x2="${leftX + 18}" y2="${ruleY}" stroke="${p.accent}" stroke-width="1.4" opacity="0.72"/>`);

    // 中央竖向分隔线（两端渐隐，保留深空一体感）
    elements.push(`<line x1="${divX}" y1="34" x2="${divX}" y2="${H - 34}" stroke="url(#vDivider)" stroke-width="1"/>`);

    // 右舱模块编号
    elements.push(`<circle cx="${rightX + 3}" cy="50" r="2.2" fill="${p.accent}" opacity="0.85"/>`);
    elements.push(
      atlas.renderTextRun(cfg.labs.index, rightX + 13, 54, {
        weight: 500,
        size: 11,
        tracking: 1.4,
        fill: p.textSecondary,
      }).markup
    );

    // 卡片起始纵坐标与单卡高度已由上方动态高度公式锁死，保证多条目顺延不压边
    items.forEach((item, idx) => {
      const y = cardsTopY + idx * (cardH + cardGap);
      elements.push(renderLabCard(item, { x: rightX, y, w: rightW, h: cardH, narrow: false, p, atlas }));
    });
  } else {
    // 手机窄版：上舱 01 / PERSPECTIVE（默认 y=0..184，文案变长时自动下推）+ 横向细分割线 + 下舱 02 / SELECTED LABS
    const padX = narrowPadX;
    const divY = narrowDivY;

    elements.push(`<circle cx="${padX + 2.5}" cy="36.5" r="2" fill="${p.accent}" opacity="0.85"/>`);
    elements.push(
      atlas.renderTextRun(persp.index, padX + 11, 40, {
        weight: 500,
        size: 10.5,
        tracking: 1.25,
        fill: p.textSecondary,
      }).markup
    );

    let cursorY = 78;
    for (const line of narrowTitleLines) {
      elements.push(atlas.renderTextRun(line, padX, cursorY, narrowTitleStyle).markup);
      cursorY += 27;
    }

    cursorY += 7;
    for (const line of narrowBodyLines) {
      elements.push(atlas.renderTextRun(line, padX, cursorY, narrowBodyStyle).markup);
      cursorY += 20;
    }

    elements.push(`<line x1="${padX}" y1="${divY}" x2="${W - padX}" y2="${divY}" stroke="url(#hDivider)" stroke-width="1"/>`);

    elements.push(`<circle cx="${padX + 2.5}" cy="${divY + 32.5}" r="2" fill="${p.accent}" opacity="0.85"/>`);
    elements.push(
      atlas.renderTextRun(cfg.labs.index, padX + 11, divY + 36, {
        weight: 500,
        size: 10.5,
        tracking: 1.25,
        fill: p.textSecondary,
      }).markup
    );

    items.forEach((item, idx) => {
      const y = cardsTopY + idx * (cardH + cardGap);
      elements.push(renderLabCard(item, { x: padX, y, w: narrowInnerW, h: cardH, narrow: true, p, atlas }));
    });
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaText)}">
  <title>${esc(ariaText)}</title>
  <defs>
    <clipPath id="bentoClip">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${R}"/>
    </clipPath>
    <radialGradient id="bentoBg" cx="${narrow ? '50%' : '76%'}" cy="${narrow ? '72%' : '26%'}" r="82%">
      <stop offset="0%" stop-color="${p.bgDeep}"/>
      <stop offset="100%" stop-color="${p.bgPure}"/>
    </radialGradient>
    <linearGradient id="activeCardBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0d1421"/>
      <stop offset="100%" stop-color="${p.surfaceActive}"/>
    </linearGradient>
    <linearGradient id="vDivider" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${p.borderSubtle}" stop-opacity="0"/>
      <stop offset="15%" stop-color="${p.border}" stop-opacity="0.9"/>
      <stop offset="85%" stop-color="${p.border}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${p.borderSubtle}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="hDivider" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${p.borderSubtle}" stop-opacity="0"/>
      <stop offset="12%" stop-color="${p.border}" stop-opacity="0.9"/>
      <stop offset="88%" stop-color="${p.border}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${p.borderSubtle}" stop-opacity="0"/>
    </linearGradient>
    ${atlas.renderDefs()}
  </defs>

  <g clip-path="url(#bentoClip)">
    <rect width="${W}" height="${H}" fill="url(#bentoBg)"/>
    ${elements.join('\n    ')}
  </g>

  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${R}" fill="none" stroke="${p.border}" stroke-width="1"/>
</svg>
`;
}

// 渲染单个作品展位子卡片（区分 active 首发高光态与 standby 低对比度暗黑待机态）
function renderLabCard(item, { x, y, w, h, narrow, p, atlas }) {
  const padX = narrow ? 18 : 22;
  const padY = h > 160 ? (narrow ? 28 : 34) : (narrow ? 22 : 24);
  const badgeStyle = {
    weight: 600,
    size: narrow ? 9 : 9.5,
    tracking: 1.0,
    fill: item.active ? p.accentBright : p.textMuted,
  };
  const badgeTextW = atlas.measureText(item.status, badgeStyle);
  const badgeH = narrow ? 20 : 22;
  const badgeDotSpace = item.active ? 10 : 0;
  const badgeW = Math.ceil(badgeTextW + 18 + badgeDotSpace);
  const badgeX = x + w - padX - badgeW;
  const badgeY = y + padY - 12;
  const badgeTextX = badgeX + 9 + badgeDotSpace;
  const badgeTextY = badgeY + badgeH / 2 + badgeStyle.size * 0.35;

  // 仅保 40px 最小兜底而非硬撑 120px，防止状态胶囊较宽时标题反过来顶撞右侧徽标
  const titleMaxW = Math.max(40, badgeX - (x + padX) - 12);
  const titleStyle = {
    weight: 500,
    size: narrow ? 14 : 15,
    tracking: -0.15,
    fill: item.active ? p.textPrimary : '#6f798b',
  };
  const titleLines = atlas.wrapText(item.title, titleMaxW, titleStyle);
  const titleMarkup = titleLines
    .slice(0, 2)
    .map((line, i) => atlas.renderTextRun(line, x + padX, y + padY + 3 + i * 19, titleStyle).markup)
    .join('\n      ');

  const descStyle = {
    weight: 400,
    size: narrow ? 11.8 : 12.5,
    tracking: 0,
    fill: item.active ? p.textSecondary : p.textMuted,
  };
  const descLines = atlas.wrapText(item.description, w - padX * 2, descStyle);
  const descStartY = y + padY + (titleLines.length > 1 ? 42 : 30);
  const descLineHeight = narrow ? 17.5 : 19;
  const maxDescLines = Math.max(1, Math.floor((y + h - 16 - descStartY) / descLineHeight) + 1);
  const descMarkup = descLines
    .slice(0, maxDescLines)
    .map((line, i) => atlas.renderTextRun(line, x + padX, descStartY + i * descLineHeight, descStyle).markup)
    .join('\n      ');

  const badgeRun = atlas.renderTextRun(item.status, badgeTextX, badgeTextY, badgeStyle);

  const cardSurface = item.active
    ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="url(#activeCardBg)" stroke="${p.borderActive}" stroke-width="1"/>
      <line x1="${x + 16}" y1="${y + 0.5}" x2="${x + Math.min(w - 16, 150)}" y2="${y + 0.5}" stroke="${p.accent}" stroke-width="1" opacity="0.38"/>`
    : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${p.surfaceStandby}" stroke="${p.borderSubtle}" stroke-width="1" stroke-dasharray="4 4"/>`;

  const badgeMarkup = item.active
    ? `<rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="${badgeH}" rx="${badgeH / 2}" fill="#0c1729" stroke="#2d4468" stroke-width="1"/>
      <circle cx="${badgeX + 10}" cy="${badgeY + badgeH / 2}" r="2.2" fill="${p.accent}"/>
      ${badgeRun.markup}`
    : `<rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="${badgeH}" rx="${badgeH / 2}" fill="#080b10" stroke="#1e2431" stroke-width="1"/>
      ${badgeRun.markup}`;

  return `<g>
      ${cardSurface}
      ${badgeMarkup}
      ${titleMarkup}
      ${descMarkup}
    </g>`;
}

export function renderReadme(cfg) {
  const heroAlt = `${cfg.username} — ${cfg.hero.slogan.line1} ${cfg.hero.slogan.line2Prefix}${cfg.hero.slogan.line2Accent} (${cfg.hero.ctaLabel})`;
  const bentoAlt = `${cfg.perspective.index} — ${cfg.perspective.title} | ${cfg.labs.index}`;

  // GitHub README 会剥离内联样式与媒体查询，只能借原生 <picture><source media="(max-width: 600px)"> 切换窄版；
  // 上幅 Hero 单独包裹 <a> 指向全屏交互门户，下幅 Bento 不包裹外链以免干扰访客静心阅读（见 docs/decisions.md D5）
  return `<!-- 由 scripts/render.mjs 根据 data/config.json 自动生成，请修改配置文件而非直接手改本文件 -->

<p>
  <a href="${esc(cfg.portalUrl)}">
    <picture>
      <source media="(max-width: 600px)" srcset="./assets/hero-narrow.svg">
      <img src="./assets/hero-wide.svg" alt="${esc(heroAlt)}" width="100%">
    </picture>
  </a>
</p>

<p>
  <picture>
    <source media="(max-width: 600px)" srcset="./assets/bento-narrow.svg">
    <img src="./assets/bento-wide.svg" alt="${esc(bentoAlt)}" width="100%">
  </picture>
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

  await writeFile(new URL('hero-wide.svg', ASSETS_DIR), toCrlf(renderHeroSvg(cfg, fonts, 'wide')), 'utf8');
  await writeFile(new URL('hero-narrow.svg', ASSETS_DIR), toCrlf(renderHeroSvg(cfg, fonts, 'narrow')), 'utf8');
  await writeFile(new URL('bento-wide.svg', ASSETS_DIR), toCrlf(renderBentoSvg(cfg, fonts, 'wide')), 'utf8');
  await writeFile(new URL('bento-narrow.svg', ASSETS_DIR), toCrlf(renderBentoSvg(cfg, fonts, 'narrow')), 'utf8');

  await writeFile(README_PATH, toCrlf(renderReadme(cfg)), 'utf8');
  await syncSiteWithConfig(cfg);
  const labCount = Array.isArray(cfg.labs?.items) ? cfg.labs.items.length : 0;
  console.log(`渲染完成：已输出 4 张纯黑离线转曲 SVG（作品展位 ${labCount} 项）、README.md 并同步 site/ 配置`);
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
