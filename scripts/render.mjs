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

// 低频三维平滑噪声：仅用于给外球壳增加有机星云丝缕密度与微弱半径起伏（0.955..1.002 * R），绝不用来写死静态明暗
function organicSphereNoise(x, y, z) {
  const n1 = Math.sin(x * 3.1 + y * 2.4 - z * 2.7) * Math.cos(y * 3.5 - z * 2.1 + x * 1.9);
  const n2 = Math.sin(z * 5.2 - x * 4.3 + y * 3.8) * 0.45;
  return clamp((n1 + n2) / 1.45, -1, 1);
}

/**
 * 构建对标 equaldcdn.com 三层结构的 3D 自漫游发光粒子球
 * 防踩坑架构约束（见 docs/decisions.md D2 及第 2 节历史禁令）：
 * 1. 严禁 4 帧 linear 椭圆轨道（25%/75% 会折成菱形）与 3 档硬切景深（会出现断层）；全部周期运动采用 2 端点
 *    + cubic-bezier(0.37, 0, 0.63, 1) 正弦缓动与 8 档连续振幅递进；
 * 2. 严禁把明暗高光写死在静态坐标上只靠微振假装流动；每颗粒子通过两层非公度周期（11.4s × 7.9s）嵌套叠加，
 *    在局部切平面内走出连续弯曲的 Lissajous 漫游轨道并伴随动态明暗/缩放呼吸；
 * 3. 外层 <g transform="translate(sx,sy) rotate(deg)"> 将局部 +X 轴连续对齐每颗粒子真实的 3D 球面切向流方向，
 *    使边缘高光环严格沿球体轮廓切线流动而不穿出球外，同时所有节点共用 transform-origin: 0 0 以压缩 SVG 体积。
 */
function buildParticleSphere(width, height, narrow) {
  const rand = mulberry32(narrow ? 20261217 : 20261218);

  // 宽版球体居右偏中（上右下均留约 72~76px 画廊边距，与左下格言末字保持约 33px 呼吸走廊）；窄版水平居中偏上
  const cx = narrow ? 210 : 648;
  const cy = narrow ? 166 : 248;
  const radius = narrow ? 102 : 176;
  const camDist = radius * 4.25;

  // 严格落在 docs/requirements.md 规定的节点预算内（宽版 800~1500，窄版 450~900），目标宽版 1160 / 窄版 670
  const shellCount = narrow ? 490 : 860;
  const coreCount = narrow ? 65 : 110;
  const rimCount = narrow ? 115 : 190;

  // 对标 D2 侧上方主光向量 normalize(-0.45, 0.6, 1.0) 与微倾自转轴，塑造深空立体明暗过渡
  const lightLen = Math.hypot(-0.45, 0.6, 1.0);
  const lx = -0.45 / lightLen;
  const ly = 0.6 / lightLen;
  const lz = 1.0 / lightLen;

  const axisLen = Math.hypot(0.28, 0.92, 0.24);
  const ax = 0.28 / axisLen;
  const ay = 0.92 / axisLen;
  const az = 0.24 / axisLen;

  const phaseSteps = 36;
  const depthBands = 8;
  const rimBands = 3;

  // 按四档星光色温分组包裹，避免每颗 <circle> 重复写 fill 属性导致体积膨胀
  const colorLayers = {
    backDust: [],
    coreDust: [],
    shellMain: [],
    rimBright: [],
  };

  function pushParticle({ x, y, z, layer, isRim }) {
    const persp = camDist / (camDist - z);
    const sx = cx + x * persp;
    // SVG 纵轴向下为正，世界坐标系 +Y 向上需取反投影
    const sy = cy - y * persp;

    if (sx < -20 || sx > width + 20 || sy < -20 || sy > height + 20) return;

    const len = Math.max(1e-4, Math.hypot(x, y, z));
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;

    // 侧上方定向光照 + 正面可见度衰减 + 菲涅尔边缘增亮
    const ndotl = clamp(nx * lx + ny * ly + nz * lz, 0, 1);
    const frontFactor = smoothstep(-0.85, 0.92, nz);
    const fresnel = Math.pow(1 - Math.abs(nz), 2.2);

    // 计算局部切平面流向角（rotate）：边缘高光环严格沿屏幕圆周切线滑动，主体球壳按 cross(N, swirlAxis) 沿三维球面切向流转
    let angleDeg;
    if (isRim) {
      angleDeg = Math.round((Math.atan2(sy - cy, sx - cx) * 180) / Math.PI + 90);
    } else {
      const tx = ny * az - nz * ay;
      const ty = nz * ax - nx * az;
      // 投影到屏幕坐标系（y 取反）；极点附近叉积趋零时退化为圆周切向角
      if (Math.hypot(tx, ty) < 0.08) {
        angleDeg = Math.round((Math.atan2(sy - cy, sx - cx) * 180) / Math.PI + 90);
      } else {
        angleDeg = Math.round((Math.atan2(-ty, tx) * 180) / Math.PI);
      }
    }

    // 连续 3D 球面相位（禁止用 JS % 1 处理负数，须用 v - Math.floor(v) 防止负索引生成非法 CSS 类名）
    const azim = Math.atan2(nx, nz) / (2 * Math.PI) + 0.5;
    const elev = ny * 0.5 + 0.5;
    const swirl = organicSphereNoise(nx, ny, nz) * 0.14;
    const raw1 = azim * 1.45 + elev * 0.65 + swirl;
    const raw2 = -azim * 0.85 + elev * 1.35 - swirl;
    const p1 = Math.min(phaseSteps - 1, Math.floor((raw1 - Math.floor(raw1)) * phaseSteps));
    const p2 = Math.min(phaseSteps - 1, Math.floor((raw2 - Math.floor(raw2)) * phaseSteps));

    let baseRadius;
    let baseOpacity;
    let animA;
    let animB;
    let targetBucket;

    if (isRim) {
      // 菲涅尔边缘高光环：受侧上方光向调制形成半弧星冠，沿切线长程流转、径向微呼吸
      const rimBand = Math.min(rimBands - 1, Math.floor(rand() * rimBands));
      animA = `ra${rimBand}`;
      animB = `rb${rimBand}`;
      baseRadius = r2(clamp((narrow ? 0.72 : 0.88) + ndotl * 0.55 + rand() * 0.28, 0.65, 1.72));
      baseOpacity = r2(clamp(0.46 + ndotl * 0.48 + rand() * 0.12, 0.38, 1));
      targetBucket = ndotl > 0.22 ? colorLayers.rimBright : colorLayers.shellMain;
    } else if (layer === 'core') {
      // 内部纵深核心粒子：较柔较暗、慢幅漫游，塑造半透明深空体积感
      const band = Math.min(depthBands - 1, Math.floor((0.15 + frontFactor * 0.35) * depthBands));
      animA = `a${band}`;
      animB = `b${band}`;
      baseRadius = r2(clamp((narrow ? 0.56 : 0.68) + frontFactor * 0.42 + rand() * 0.2, 0.52, 1.3));
      baseOpacity = r2(clamp(0.24 + frontFactor * 0.36, 0.2, 0.68));
      targetBucket = colorLayers.coreDust;
    } else {
      // 密集外球壳主体：前景切向振幅大、背面柔和慢移，明暗主要由动态呼吸主导，静态基础不透明度只反映前后纵深与微弱光照梯度
      const depthNorm = clamp(0.18 + frontFactor * 0.82, 0, 1);
      const band = Math.min(depthBands - 1, Math.floor(depthNorm * depthBands));
      animA = `a${band}`;
      animB = `b${band}`;
      baseRadius = r2(
        clamp((narrow ? 0.62 : 0.76) + frontFactor * (narrow ? 0.48 : 0.66) + fresnel * 0.28, 0.58, 1.75)
      );
      baseOpacity = r2(clamp(0.22 + frontFactor * 0.48 + ndotl * 0.22 + fresnel * 0.16, 0.2, 1));
      if (nz < -0.18) {
        targetBucket = colorLayers.backDust;
      } else if (ndotl > 0.66 || fresnel > 0.62) {
        targetBucket = colorLayers.rimBright;
      } else {
        targetBucket = colorLayers.shellMain;
      }
    }

    // 球体左移防御兜底：当前 cx=648 时粒子最左投影约 465px 已自然错开左下格言，保留此软衰减供未来左移或放大球体时与 textShield 构成双重护底
    if (!narrow && sx < 445 && sy > 240) {
      const dx = clamp((445 - sx) / 140, 0, 1);
      const dy = clamp((sy - 240) / 160, 0, 1);
      baseOpacity = r2(baseOpacity * (1 - 0.68 * dx * dy));
      if (baseOpacity < 0.12) return;
    }

    const opAttr = baseOpacity >= 0.96 ? '' : ` opacity="${baseOpacity}"`;
    const rotAttr = angleDeg === 0 ? '' : ` rotate(${angleDeg})`;
    targetBucket.push(
      `<g transform="translate(${r1(sx)},${r1(sy)})${rotAttr}"${opAttr}><g class="${animA} p${p1}"><circle class="${animB} q${p2}" r="${baseRadius}"/></g></g>`
    );
  }

  // 第 1 层：外球壳点阵（黄金螺旋基准 + 有机三维噪声丝缕扰动，半径 0.955 ~ 1.002 * R）
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  let shellEmitted = 0;
  let guard = 0;
  while (shellEmitted < shellCount && guard < shellCount * 4) {
    guard++;
    // 结合黄金螺旋均匀性与轻微丝缕密度调制，消除僵硬机械网格感
    const idx = (shellEmitted + rand() * 0.85) / shellCount;
    const nyBase = 1 - 2 * clamp(idx, 0.002, 0.998);
    const ringR = Math.sqrt(Math.max(0, 1 - nyBase * nyBase));
    const theta = guard * goldenAngle + (rand() - 0.5) * 0.26;
    const nx = Math.cos(theta) * ringR;
    const nz = Math.sin(theta) * ringR;
    const ny = nyBase;

    const nVal = organicSphereNoise(nx, ny, nz);
    // 轻微拒绝采样形成星云稀疏/聚拢丝缕，但不留大片空洞
    if (rand() > 0.72 + nVal * 0.28) continue;

    const shellR = radius * (0.955 + (nVal * 0.5 + 0.5) * 0.047);
    pushParticle({ x: nx * shellR, y: ny * shellR, z: nz * shellR, layer: 'shell', isRim: false });
    shellEmitted++;
  }

  // 第 2 层：内部纵深核心粒子（半径 0.44 ~ 0.90 * R，按立方根分布避免全挤在球心）
  for (let i = 0; i < coreCount; i++) {
    const u = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const radial = radius * (0.44 + Math.cbrt(rand()) * 0.46);
    pushParticle({
      x: s * Math.cos(phi) * radial,
      y: u * radial,
      z: s * Math.sin(phi) * radial,
      layer: 'core',
      isRim: false,
    });
  }

  // 第 3 层：密集菲涅尔边缘高光轮廓环（沿球体视平线 |nz| <= 0.28 分布，半径 0.992 ~ 1.018 * R）
  for (let i = 0; i < rimCount; i++) {
    const angle = (i / rimCount) * Math.PI * 2 + (rand() - 0.5) * 0.06;
    const nz = (rand() - 0.5) * 0.46;
    const xyScale = Math.sqrt(Math.max(0.01, 1 - nz * nz));
    const rimR = radius * (0.992 + rand() * 0.026);
    pushParticle({
      x: Math.cos(angle) * xyScale * rimR,
      y: Math.sin(angle) * xyScale * rimR,
      z: nz * rimR,
      layer: 'rim',
      isRim: true,
    });
  }

  // 非公度双周期（11.4s 与 7.9s）+ 平滑正弦缓动 cubic-bezier(0.37, 0, 0.63, 1)：
  // 杜绝 4 帧 linear 菱形折角，并保证动态明暗呼吸在球面持续流转而无死板周期重合
  const period1 = 11.4;
  const period2 = 7.9;
  const ampScale = narrow ? 0.64 : 1.0;

  const depthKeyframes = Array.from({ length: depthBands }, (_, d) => {
    const t = (d + 0.5) / depthBands;
    const ax1 = r1((3.2 + t * 9.8) * ampScale);
    const ay2 = r1((2.0 + t * 5.6) * ampScale);
    return `
    @keyframes sa${d}{0%,100%{transform:translateX(${-ax1}px) scale(.76);opacity:.44}50%{transform:translateX(${ax1}px) scale(1.22);opacity:1}}
    @keyframes sb${d}{0%,100%{transform:translateY(${-ay2}px) scale(.84);opacity:.58}50%{transform:translateY(${ay2}px) scale(1.16);opacity:1}}
    .a${d}{animation:sa${d} ${period1}s cubic-bezier(.37,0,.63,1) infinite}
    .b${d}{animation:sb${d} ${period2}s cubic-bezier(.37,0,.63,1) infinite}`;
  }).join('');

  // 边缘高光环专用轨道：切向滑动幅度更大、径向呼吸极克制（<= 1.8px），保持锐利发光球廓
  const rimKeyframes = Array.from({ length: rimBands }, (_, d) => {
    const rx1 = r1((6.2 + d * 2.4) * ampScale);
    const ry2 = r1((0.9 + d * 0.45) * ampScale);
    return `
    @keyframes rka${d}{0%,100%{transform:translateX(${-rx1}px) scale(.8);opacity:.5}50%{transform:translateX(${rx1}px) scale(1.24);opacity:1}}
    @keyframes rkb${d}{0%,100%{transform:translateY(${-ry2}px) scale(.88);opacity:.64}50%{transform:translateY(${ry2}px) scale(1.14);opacity:1}}
    .ra${d}{animation:rka${d} ${period1}s cubic-bezier(.37,0,.63,1) infinite}
    .rb${d}{animation:rkb${d} ${period2}s cubic-bezier(.37,0,.63,1) infinite}`;
  }).join('');

  // 必须使用非正数（<= 0）延迟：确保首帧（以及 prefers-reduced-motion 暂停态）直接呈现错落有致的立体星体
  const phase1Css = Array.from({ length: phaseSteps }, (_, i) => {
    const wrapped = (phaseSteps - i) % phaseSteps;
    return `.p${i}{animation-delay:${r2((-wrapped * period1) / phaseSteps)}s}`;
  }).join('');

  const phase2Css = Array.from({ length: phaseSteps }, (_, i) => {
    const wrapped = (phaseSteps - i) % phaseSteps;
    return `.q${i}{animation-delay:${r2((-wrapped * period2) / phaseSteps)}s}`;
  }).join('');

  const allAnimSelectors = [
    ...Array.from({ length: depthBands }, (_, d) => `.a${d}`),
    ...Array.from({ length: depthBands }, (_, d) => `.b${d}`),
    ...Array.from({ length: rimBands }, (_, d) => `.ra${d}`),
    ...Array.from({ length: rimBands }, (_, d) => `.rb${d}`),
  ].join(',');

  const css = `
    ${allAnimSelectors}{transform-origin:0 0}
    ${depthKeyframes}
    ${rimKeyframes}
    ${phase1Css}
    ${phase2Css}
    @media (prefers-reduced-motion: reduce){
      ${allAnimSelectors}{animation-play-state:paused !important}
    }
  `;

  // 柔和氛围晕影与极薄菲涅尔星冠边（置入粒子层下方），强化球体深空体积感且不画成僵硬实心圆环
  const atmosphereMarkup = `
    <circle cx="${r1(cx - radius * 0.06)}" cy="${r1(cy - radius * 0.06)}" r="${r1(radius * 1.48)}" fill="url(#nebulaGlow)"/>
    <circle cx="${cx}" cy="${cy}" r="${r1(radius * 1.015)}" fill="url(#sphereBody)" stroke="url(#rimCorona)" stroke-width="${narrow ? 1.1 : 1.4}" opacity="0.72"/>
  `;

  // 显式以 id="sphere-particles" 包裹全部球体点元素，便于 verify.mjs 精准核验宽/窄版节点预算区间；
  // 粒子列表采用紧凑换行而非多层缩进，可节省约 10 KB 纯空格体积
  const particleMarkup = `
    <g id="sphere-particles">
      <g fill="#6d8ab8">
${colorLayers.backDust.join('\n')}
      </g>
      <g fill="#9cb9e8">
${colorLayers.coreDust.join('\n')}
      </g>
      <g fill="#d6e5ff">
${colorLayers.shellMain.join('\n')}
      </g>
      <g fill="#ffffff">
${colorLayers.rimBright.join('\n')}
      </g>
    </g>
  `;

  return { css, atmosphereMarkup, particleMarkup, cx, cy, radius };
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
  const sphere = buildParticleSphere(W, H, narrow);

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
    <radialGradient id="nebulaGlow" cx="46%" cy="44%" r="54%">
      <stop offset="0%" stop-color="${p.accentGlow}" stop-opacity="0.34"/>
      <stop offset="48%" stop-color="#111d30" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="${p.bgPure}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="sphereBody" cx="34%" cy="32%" r="68%">
      <stop offset="0%" stop-color="#17253c" stop-opacity="0.22"/>
      <stop offset="72%" stop-color="#05080f" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="${p.accent}" stop-opacity="0.14"/>
    </radialGradient>
    <linearGradient id="rimCorona" x1="12%" y1="10%" x2="88%" y2="90%">
      <stop offset="0%" stop-color="#d8e9ff" stop-opacity="0.52"/>
      <stop offset="45%" stop-color="#7fa6db" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#3a5278" stop-opacity="0.06"/>
    </linearGradient>
    <radialGradient id="textShield" cx="${narrow ? '35%' : '20%'}" cy="${narrow ? '86%' : '76%'}" r="${narrow ? '62%' : '48%'}">
      <stop offset="0%" stop-color="${p.bgPure}" stop-opacity="0.88"/>
      <stop offset="70%" stop-color="${p.bgPure}" stop-opacity="0.46"/>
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
  const labCount = Array.isArray(cfg.labs?.items) ? cfg.labs.items.length : 0;
  console.log(`渲染完成：已输出 4 张纯黑离线转曲 SVG（作品展位 ${labCount} 项）及 README.md`);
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
