// 自动化校验脚本：拦截会被 GitHub 沙箱剥离的脚本、外链（含 <style> 内联外链）、超限大文件、粒子越界、四态 <picture> 失序、候选头像 PNG 损坏及 site/ 违规项
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import vm from 'node:vm';

// 基于脚本自身 URL 逆推仓库根目录（前提：位于 scripts/ 下），避免从非根目录执行时定位偏差
const ROOT = new URL('..', import.meta.url);

// v3 硬性阈值（见 docs/requirements.md 第 3 节与 docs/decisions.md D3/D8/D9）：
// 单张 SVG <= 200 KB（204,800 字节），候选头像 PNG <= 512 KB（524,288 字节），site/ 未压缩源码 <= 56 KB（57,344 字节）
const MAX_SVG_BYTES = 200 * 1024;
const MAX_AVATAR_BYTES = 512 * 1024;
const MAX_SITE_TOTAL_BYTES = 56 * 1024;
const REQUIRED_SVGS = ['hero-dark-wide.svg', 'hero-dark-narrow.svg', 'hero-light-wide.svg', 'hero-light-narrow.svg'];
const REQUIRED_SITE_FILES = ['index.html', 'style.css', 'sphere.js'];
const REQUIRED_PALETTE_KEYS = [
  'bgPure',
  'bgDeep',
  'border',
  'borderActive',
  'username',
  'textPrimary',
  'textSecondary',
  'accent',
  'accentBright',
  'accentGlow',
  'accentWarm',
];
const PARTICLE_BUDGET = {
  'hero-dark-wide.svg': { min: 10000, max: 20000, maxPaths: 450, cx: 648, cy: 210, radius: 176 },
  'hero-light-wide.svg': { min: 10000, max: 20000, maxPaths: 450, cx: 648, cy: 210, radius: 176 },
  'hero-dark-narrow.svg': { min: 4500, max: 10000, maxPaths: 400, cx: 210, cy: 146, radius: 98 },
  'hero-light-narrow.svg': { min: 4500, max: 10000, maxPaths: 400, cx: 210, cy: 146, radius: 98 },
};
const SPHERE_ANIM_CLASSES = ['.sa', '.sb', '.sc', '.r0', '.r1'];
const SITE_PALETTE_VARS = [
  ['--bg-pure', 'bgPure'],
  ['--bg-deep', 'bgDeep'],
  ['--border', 'border'],
  ['--border-active', 'borderActive'],
  ['--username', 'username'],
  ['--text-primary', 'textPrimary'],
  ['--text-secondary', 'textSecondary'],
  ['--accent', 'accent'],
  ['--accent-bright', 'accentBright'],
  ['--accent-glow', 'accentGlow'],
];

// 同步拦截属性级（含无引号外部协议）、嵌入载体、未转曲文本子标签与 <style> 块级外链；
// 注意 xmlns="http://www.w3.org/2000/svg" 与内部 <use href="#g0"/> 不含外链协议，不会被误伤
const FORBIDDEN_PATTERNS = [
  { name: '<script> 标签', regex: /<script\b/i },
  { name: '内联事件处理器 (on*=)', regex: /\bon[a-z]+\s*=/i },
  { name: 'javascript: 协议', regex: /javascript:/i },
  { name: '外部 http(s) 或协议相对资源链接', regex: /\b(?:href|xlink:href|src)\s*=\s*(?:["']\s*)?(?:https?:|\/\/)/i },
  { name: '<foreignObject> 嵌入容器', regex: /<foreignObject\b/i },
  { name: '<iframe> 嵌入框架', regex: /<iframe\b/i },
  { name: '<object> 嵌入对象', regex: /<object\b/i },
  { name: '<embed> 嵌入资源', regex: /<embed\b/i },
  { name: '<tspan> 未转曲文本节点', regex: /<tspan\b/i },
  { name: '<textPath> 未转曲路径文本', regex: /<textPath\b/i },
  { name: 'CSS url() 外部网络资源引用', regex: /url\(\s*["']?\s*(?:https?:|\/\/)/i },
  { name: 'CSS image-set() 图像源引用', regex: /\bimage-set\s*\(/i },
  { name: 'CSS @import 外部样式/字体引入', regex: /@import\b/i },
  { name: 'CSS @font-face 外部/自定义字体声明', regex: /@font-face\b/i },
  { name: '内联 data: 资源引用', regex: /\b(?:href|xlink:href|src)\s*=\s*(?:["']\s*)?data:|url\(\s*["']?\s*data:/i },
  { name: '<image> 位图/外部图像嵌入标签', regex: /<image\b/i },
];

// 反转义 XML 实体，避免配置中包含 &（如 "sphere & zero-server"）时与转义后的 <title>/aria-label 比对失败
function unescapeXml(str) {
  return String(str)
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function escapeXmlAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 判断当前 '/' 是否起始正则字面量：依据前一个非空白字符或关键字（防将 /[/*]/ 误拆为注释或将除法 a/b 误当正则）
const REGEX_PREV_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'else', 'do', 'yield', 'await',
]);
const REGEX_PREV_PUNCT = new Set(['(', '[', '{', ',', ';', ':', '=', '!', '?', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>']);

function canStartRegex(out) {
  let k = out.length - 1;
  while (k >= 0 && /\s/.test(out[k])) k--;
  if (k < 0) return true;
  const last = out[k];
  if (REGEX_PREV_PUNCT.has(last)) return true;
  if (/[a-zA-Z0-9_$]/.test(last)) {
    let start = k;
    while (start > 0 && /[a-zA-Z0-9_$]/.test(out[start - 1])) start--;
    return REGEX_PREV_KEYWORDS.has(out.slice(start, k + 1));
  }
  return false;
}

// 词法级 JS 注释剥离：跳过单/双引号、模板字符串（含转义与 ${...} 嵌套插值）及正则字面量，
// 防止构造伪成对 "/*" ... "*/" 或 /[/*]/ 吞掉中间的真实恶意调用
function stripCodeComments(jsText) {
  let out = '';
  let i = 0;
  const len = jsText.length;
  const ctxStack = [{ mode: 'code', braceDepth: 0 }];

  while (i < len) {
    const top = ctxStack[ctxStack.length - 1];
    const ch = jsText[i];
    const next = jsText[i + 1];

    if (top.mode === 'tpl') {
      if (ch === '\\') {
        out += jsText.slice(i, i + 2);
        i += 2;
      } else if (ch === '`') {
        out += ch;
        i++;
        ctxStack.pop();
      } else if (ch === '$' && next === '{') {
        out += '${';
        i += 2;
        ctxStack.push({ mode: 'code', braceDepth: 0 });
      } else {
        out += ch;
        i++;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = jsText[i];
        if (c === '\\') {
          out += jsText.slice(i, i + 2);
          i += 2;
        } else {
          out += c;
          i++;
          if (c === quote) break;
        }
      }
      continue;
    }

    if (ch === '`') {
      out += ch;
      i++;
      ctxStack.push({ mode: 'tpl', braceDepth: 0 });
      continue;
    }

    // 模板字符串内遇到 ${...} 压入嵌套 code 栈并单独计数 braceDepth，防止对象字面量的 } 提前退出模板态导致漏扫代码
    if (ctxStack.length > 1) {
      if (ch === '{') {
        top.braceDepth++;
        out += ch;
        i++;
        continue;
      }
      if (ch === '}') {
        if (top.braceDepth === 0) {
          out += ch;
          i++;
          ctxStack.pop();
          continue;
        }
        top.braceDepth--;
        out += ch;
        i++;
        continue;
      }
    }

    // ECMAScript 规范要求 \n、\r、\u2028、\u2029 均终止单行注释，须全部识别以防 Unicode 行分隔符后藏代码
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && jsText[i] !== '\n' && jsText[i] !== '\r' && jsText[i] !== '\u2028' && jsText[i] !== '\u2029') i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(jsText[i] === '*' && jsText[i + 1] === '/')) i++;
      i = i < len ? i + 2 : len;
      out += ' ';
      continue;
    }

    if (ch === '/' && canStartRegex(out)) {
      out += ch;
      i++;
      let inClass = false;
      while (i < len) {
        const c = jsText[i];
        if (c === '\\') {
          out += jsText.slice(i, i + 2);
          i += 2;
        } else if (c === '[' && !inClass) {
          inClass = true;
          out += c;
          i++;
        } else if (c === ']' && inClass) {
          inClass = false;
          out += c;
          i++;
        } else if (c === '/' && !inClass) {
          out += c;
          i++;
          break;
        } else if (c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029') {
          break;
        } else {
          out += c;
          i++;
        }
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

// 词法级 CSS 注释剥离：跳过引号字符串，避免 content: "/*" ... "*/" 误吞中间规则
function stripCssComments(cssText) {
  let out = '';
  let i = 0;
  const len = cssText.length;

  while (i < len) {
    const ch = cssText[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = cssText[i];
        if (c === '\\') {
          out += cssText.slice(i, i + 2);
          i += 2;
        } else {
          out += c;
          i++;
          if (c === quote) break;
        }
      }
      continue;
    }
    if (ch === '/' && cssText[i + 1] === '*') {
      i += 2;
      while (i < len && !(cssText[i] === '*' && cssText[i + 1] === '/')) i++;
      i = i < len ? i + 2 : len;
      out += ' ';
      continue;
    }
    out += ch;
    i++;
  }

  return out;
}

// 按花括号深度提取 @media 块体，防止内部嵌套选择器花括号导致正则 [^}]* 提前截断
function extractBraceBlocks(text, headerRegex) {
  const blocks = [];
  const flags = headerRegex.flags.includes('g') ? headerRegex.flags : `${headerRegex.flags}g`;
  const re = new RegExp(headerRegex.source, flags);
  let match;
  while ((match = re.exec(text)) !== null) {
    const openIdx = text.indexOf('{', match.index + match[0].length - 1);
    if (openIdx === -1) continue;
    let depth = 0;
    let i = openIdx;
    while (i < text.length) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') {
        depth--;
        if (depth === 0) {
          blocks.push(text.slice(openIdx + 1, i));
          break;
        }
      }
      i++;
    }
  }
  return blocks;
}

// 核验文件保持纯 CRLF（至少含 CRLF 且不含裸 LF 或孤立 CR），避免跨工具编辑引发换行混排
function hasPureCrlf(text) {
  return text.includes('\r\n') && !/(?<!\r)\n/.test(text) && !/\r(?!\n)/.test(text);
}

// 仅提取当前层级（花括号深度 0）的普通样式规则块，跳过 @media/@keyframes 嵌套块以防常态规则被误置于媒体查询内
function extractTopLevelRules(cssText) {
  const rules = [];
  let i = 0;
  let segStart = 0;
  const len = cssText.length;

  while (i < len) {
    if (cssText[i] === '{') {
      const header = cssText.slice(segStart, i).trim();
      let depth = 0;
      let j = i;
      while (j < len) {
        if (cssText[j] === '{') depth++;
        else if (cssText[j] === '}') {
          depth--;
          if (depth === 0) break;
        }
        j++;
      }
      const body = cssText.slice(i + 1, j);
      if (header && !header.startsWith('@')) {
        rules.push({ selector: header, body });
      }
      i = j + 1;
      segStart = i;
      continue;
    }
    if (cssText[i] === ';') {
      segStart = i + 1;
    }
    i++;
  }
  return rules;
}

// 从全部 <style> 块中解析粒子路径类半线宽，并校验球体与新增天体场全部动画类在减少动画媒体查询下均被暂停
function parseSphereCss(content, isWide = true) {
  const styleText = [...content.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((m) => stripCssComments(m[1]))
    .join('\n');
  const hasDotRule =
    /#sphere-particles\s+path\s*\{[^}]*stroke-linecap\s*:\s*round/i.test(styleText) &&
    /#sphere-particles\s+path\s*\{[^}]*vector-effect\s*:\s*non-scaling-stroke/i.test(styleText);

  const halfStrokes = {};
  for (const m of styleText.matchAll(/#sphere-particles\s+\.([a-z0-9_-]+)\s*\{[^}]*stroke-width\s*:\s*([0-9.]+)px/gi)) {
    halfStrokes[m[1]] = Number(m[2]) / 2;
  }

  const topRules = extractTopLevelRules(styleText);

  // 仅从顶层规则块收集 transform-origin: 0 0，防止被误放进 @media (prefers-reduced-motion) 后常态失效
  const originSelectors = new Set();
  const animatedSelectors = new Set();
  for (const rule of topRules) {
    if (/\btransform-origin\s*:\s*0(?:px)?\s+0(?:px)?\b/i.test(rule.body)) {
      for (const part of rule.selector.split(',')) {
        originSelectors.add(part.trim());
      }
    }
    if (/\banimation(?:-name)?\s*:/i.test(rule.body)) {
      for (const part of rule.selector.split(',')) {
        if (part.trim()) animatedSelectors.add(part.trim());
      }
    }
  }
  const missingOriginSelectors = SPHERE_ANIM_CLASSES.filter((cls) => !originSelectors.has(cls));

  const requiredAnimClasses = [
    ...SPHERE_ANIM_CLASSES,
    '.st1',
    '.st2',
    '.st3',
    '.orb-o1',
    '.orb-o2',
    ...(isWide ? ['.orb-o3'] : []),
  ];
  const missingAnimSelectors = requiredAnimClasses.filter((cls) => !animatedSelectors.has(cls));

  const hasKeyframesSp = /@keyframes\s+sp\s*\{/i.test(styleText);
  const hasKeyframesSn = /@keyframes\s+sn\s*\{/i.test(styleText);
  const requiredKeyframes = ['tw', 'kf_o1', 'kf_o2', ...(isWide ? ['kf_o3'] : [])];
  const missingKeyframes = requiredKeyframes.filter((name) => !new RegExp(`@keyframes\\s+${name}\\s*\\{`, 'i').test(styleText));
  const shortOrbitKeyframes = [];
  for (const kfName of requiredKeyframes.filter((name) => name.startsWith('kf_o'))) {
    const blocks = extractBraceBlocks(styleText, new RegExp(`@keyframes\\s+${kfName}\\s*\\{`, 'i'));
    if (blocks.length === 0) continue;
    const stopSet = new Set();
    for (const selectorMatch of blocks[0].matchAll(/([0-9.,%\s]+)\{/g)) {
      for (const pct of selectorMatch[1].matchAll(/(\d+(?:\.\d+)?)%/g)) {
        stopSet.add(Number(pct[1]));
      }
    }
    // D10 约定椭圆巡航至少 24 步采样（防退化为 4 帧 linear 菱形折角）
    if (stopSet.size < 24) {
      shortOrbitKeyframes.push(`${kfName}(${stopSet.size})`);
    }
  }
  const reduceBlocks = extractBraceBlocks(styleText, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{/i);

  // 校验减少动画媒体查询块内确已把 animation-play-state: paused 绑定到整张 SVG 的全部动画选择器（球体自转 + 星野呼吸 + 椭圆巡航）
  const pausedSelectors = new Set();
  for (const block of reduceBlocks) {
    for (const rule of extractTopLevelRules(block)) {
      if (!/\banimation-play-state\s*:\s*paused\b/i.test(rule.body)) continue;
      for (const part of rule.selector.split(',')) {
        pausedSelectors.add(part.trim());
      }
    }
  }
  const unpausedSelectors = pausedSelectors.has('*')
    ? []
    : [...new Set([...requiredAnimClasses, ...animatedSelectors])].filter((cls) => !pausedSelectors.has(cls));

  return {
    hasDotRule,
    missingOriginSelectors,
    missingAnimSelectors,
    unpausedSelectors,
    hasKeyframesSp,
    hasKeyframesSn,
    missingKeyframes,
    shortOrbitKeyframes,
    hasReduceBlock: reduceBlocks.length > 0,
    hasReducePaused: unpausedSelectors.length === 0,
    halfStrokes,
  };
}

// 轻量检查整张 SVG 元素属性中是否存在重复 id（跳过注释与 <style> 块，且限定属性名前为空白避免误伤 data-id）
function findDuplicateSvgIds(content) {
  const cleaned = content.replace(/<!--[\s\S]*?-->/g, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  const seen = new Set();
  const duplicates = new Set();
  for (const tagMatch of cleaned.matchAll(/<[a-zA-Z][\w:-]*\b[^>]*>/g)) {
    const idMatch = tagMatch[0].match(/(?:^|\s)id\s*=\s*(?:"([^"]*)"|'([^']*)')/);
    if (!idMatch) continue;
    const id = idMatch[1] ?? idMatch[2];
    if (seen.has(id)) duplicates.add(id);
    else seen.add(id);
  }
  return [...duplicates];
}

// 严格按 M/m 零长度圆点语法解析路径，并结合父级 transform 栈验证每颗粒子在 360° 整周期旋转下均严格锁在球体半径内
function inspectSphereParticles(content, budget = null) {
  const startIdx = content.indexOf('id="sphere-particles"');
  if (startIdx === -1) return null;
  // 按 <g> 嵌套深度匹配粒子球容器的闭合标签，避免正则贪婪匹配跨出容器边界
  const openTagStart = content.lastIndexOf('<g', startIdx);
  let depth = 0;
  let endIdx = -1;
  const tagRegex = /<\/?g\b[^>]*>/g;
  tagRegex.lastIndex = openTagStart;
  let match;
  while ((match = tagRegex.exec(content)) !== null) {
    const tag = match[0];
    if (tag.startsWith('</g')) {
      depth--;
      if (depth === 0) {
        endIdx = match.index + tag.length;
        break;
      }
    } else if (!tag.endsWith('/>')) {
      depth++;
    }
  }
  if (endIdx === -1) return null;
  const block = content.slice(openTagStart, endIdx);
  const { halfStrokes } = parseSphereCss(content);

  const strictDotPath = /^M-?\d+(?: \d+|-\d+)h0(?:m-?\d+(?: \d+|-\d+)h0)*$/;
  const cmdRegex = /([Mm])(-?\d+)(?: (-?\d+)|(-\d+))h0/g;
  const stack = [{ cx: null, cy: null, sx: 1, sy: 1, ty: 0, invalidTransform: false }];
  let dotCount = 0;
  let pathCount = 0;
  let invalidPaths = 0;
  let invalidTransforms = 0;
  let outOfBoundsCount = 0;
  let maxOuterDist = 0;

  const tokenRegex = /<\/?g\b[^>]*>|<path\b[^>]*>/gi;
  let tok;
  while ((tok = tokenRegex.exec(block)) !== null) {
    const tag = tok[0];
    if (tag.startsWith('</g')) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (tag.startsWith('<g')) {
      const top = stack[stack.length - 1];
      const next = { ...top };
      const tfMatch = tag.match(/\btransform\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (tfMatch) {
        const tf = (tfMatch[1] ?? tfMatch[2] ?? '').trim();
        const enteredAnchorThisTag = top.cx === null;
        // 严格数字与顺序白名单：避免 `.` / `1.2.3` 产生 NaN 绕过边界比较，并强制锚点层为
        // translate(cx cy) [rotate(deg)] [scale(sx [sy])]、子纬度环为 translate(0 ty) 或纯 scale(sx [sy])
        const numPat = '[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
        const anchorTfRe = new RegExp(
          `^translate\\(\\s*(${numPat})\\s+(${numPat})\\s*\\)(?:\\s+rotate\\(\\s*(${numPat})\\s*\\))?(?:\\s+scale\\(\\s*(${numPat})(?:\\s+(${numPat}))?\\s*\\))?$`
        );
        const childTfRe = new RegExp(
          `^(?:translate\\(\\s*(${numPat})\\s+(${numPat})\\s*\\))?(?:\\s*scale\\(\\s*(${numPat})(?:\\s+(${numPat}))?\\s*\\))?$`
        );
        if (enteredAnchorThisTag) {
          const m = tf.match(anchorTfRe);
          if (!m) {
            next.invalidTransform = true;
            invalidTransforms++;
          } else {
            const cx = Number(m[1]);
            const cy = Number(m[2]);
            const rot = m[3] !== undefined ? Number(m[3]) : 0;
            const sx = m[4] !== undefined ? Number(m[4]) : 1;
            const sy = m[5] !== undefined ? Number(m[5]) : sx;
            if (![cx, cy, rot, sx, sy].every(Number.isFinite)) {
              next.invalidTransform = true;
              invalidTransforms++;
            } else {
              next.cx = cx;
              next.cy = cy;
              next.sx *= sx;
              next.sy *= sy;
            }
          }
        } else {
          // 若同时存在 translate 与 scale，仅允许不含 translate 时缩放，或纯 translate(0 ty) 后接无缩放，
          // 防止子层 translate(0 ty) scale(k) 让公式误用累乘后的 frame.sy
          const m = tf.match(childTfRe);
          const hasTr = m && m[1] !== undefined;
          const hasSc = m && m[3] !== undefined;
          if (!tf || !m || (hasTr && hasSc) || (hasSc && Math.abs(next.ty) > 1e-12)) {
            next.invalidTransform = true;
            invalidTransforms++;
          } else if (hasTr) {
            const tx = Number(m[1]);
            const ty = Number(m[2]);
            if (!Number.isFinite(tx) || !Number.isFinite(ty) || Math.abs(tx) > 1e-6) {
              next.invalidTransform = true;
              invalidTransforms++;
            } else {
              next.ty += ty;
            }
          } else if (hasSc) {
            const sx = Number(m[3]);
            const sy = m[4] !== undefined ? Number(m[4]) : sx;
            if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
              next.invalidTransform = true;
              invalidTransforms++;
            } else {
              next.sx *= sx;
              next.sy *= sy;
            }
          }
        }
      }
      if (!tag.endsWith('/>')) stack.push(next);
      continue;
    }

    pathCount++;
    const dMatch = tag.match(/\bd="([^"]*)"/i);
    if (!dMatch || !strictDotPath.test(dMatch[1])) {
      invalidPaths++;
      continue;
    }

    const frame = stack[stack.length - 1];
    const clsMatch = tag.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const clsName = clsMatch ? clsMatch[1] ?? clsMatch[2] ?? '' : '';
    const halfStroke = clsName ? halfStrokes[clsName] ?? 0 : 0;
    const validAnchor = !budget || (Math.abs((frame.cx ?? -1) - budget.cx) < 1e-6 && Math.abs((frame.cy ?? -1) - budget.cy) < 1e-6);

    let px = 0;
    let pz = 0;
    cmdRegex.lastIndex = 0;
    let cm;
    while ((cm = cmdRegex.exec(dMatch[1])) !== null) {
      const x = Number(cm[2]);
      const z = Number(cm[3] ?? cm[4]);
      if (cm[1] === 'M') {
        px = x;
        pz = z;
      } else {
        px += x;
        pz += z;
      }
      dotCount++;

      if (budget) {
        if (!validAnchor || frame.invalidTransform) {
          outOfBoundsCount++;
          continue;
        }
        const r = Math.hypot(px, pz);
        // 整圈旋转下距离平方展开为 f(s) = ((sy²-sx²)r²)s² + (2sy²r·ty)s + (sx²r²+sy²ty²)，其中 s = sinθ ∈ [-1, 1]
        const a = (frame.sy * frame.sy - frame.sx * frame.sx) * r * r;
        const b = 2 * frame.sy * frame.sy * r * frame.ty;
        const c = frame.sx * frame.sx * r * r + frame.sy * frame.sy * frame.ty * frame.ty;
        // 仅当 a < 0（开口向下）时内部顶点可能为最大值；a >= 0（线性或开口向上）最大值必在端点 s = ±1
        const maxDistSq =
          a < -1e-12
            ? (() => {
                const sOpt = Math.max(-1, Math.min(1, -b / (2 * a)));
                return a * sOpt * sOpt + b * sOpt + c;
              })()
            : Math.max(a + b + c, a - b + c);
        const maxCenter = Math.sqrt(Math.max(0, maxDistSq));
        const outer = maxCenter + halfStroke;
        if (outer > maxOuterDist) maxOuterDist = outer;
        if (outer > budget.radius) outOfBoundsCount++;
      }
    }
  }

  const allPathTags = (block.match(/<path\b/gi) || []).length;
  if (pathCount !== allPathTags) invalidPaths += Math.abs(allPathTags - pathCount);
  const legacyCircles = (block.match(/<circle\b/g) || []).length;
  return { dotCount, pathCount, invalidPaths, invalidTransforms, outOfBoundsCount, maxOuterDist, legacyCircles };
}

function verifySvgDimensions(content, fileName, cfg, errors) {
  const rootMatch = content.match(/<svg\b([^>]*)>/i);
  if (!rootMatch) return;
  const attrs = rootMatch[1];
  const wMatch = attrs.match(/\bwidth="(\d+)"/i);
  const hMatch = attrs.match(/\bheight="(\d+)"/i);
  const vbMatch = attrs.match(/\bviewBox="0\s+0\s+(\d+)\s+(\d+)"/i);
  if (!wMatch || !hMatch || !vbMatch) {
    errors.push(`${fileName}: 根 <svg> 的 width/height/viewBox 须为纯整数规格`);
    return;
  }

  const w = Number(wMatch[1]);
  const h = Number(hMatch[1]);
  const vbW = Number(vbMatch[1]);
  const vbH = Number(vbMatch[2]);
  if (w !== vbW || h !== vbH) {
    errors.push(`${fileName}: width/height (${w}×${h}) 与 viewBox (0 0 ${vbW} ${vbH}) 不一致`);
  }

  if (/^hero-(?:dark|light)-wide\.svg$/.test(fileName) && (w !== 900 || h !== 420)) {
    errors.push(`${fileName}: 尺寸 ${w}×${h} 不符合桌面 Hero 规定尺寸 900×420`);
  } else if (/^hero-(?:dark|light)-narrow\.svg$/.test(fileName) && (w !== 420 || h !== 380)) {
    errors.push(`${fileName}: 尺寸 ${w}×${h} 不符合窄屏 Hero 规定尺寸 420×380`);
  }
}

async function verifySvgFile(filePath, fileName, cfg) {
  const errors = [];
  const info = await stat(filePath);
  const content = await readFile(filePath, 'utf8');

  if (info.size === 0) {
    errors.push(`${fileName}: 文件为空`);
  }
  if (info.size > MAX_SVG_BYTES) {
    errors.push(`${fileName}: 体积 ${(info.size / 1024).toFixed(1)} KB (${info.size} B) 超过上限 ${MAX_SVG_BYTES / 1024} KB`);
  }
  if (!hasPureCrlf(content)) {
    errors.push(`${fileName}: 未保持纯 CRLF 换行符约定`);
  }

  // 缺少 xmlns 会导致浏览器与 GitHub <img> 拒绝渲染；缺少 viewBox 则无法响应 README width="100%" 自适应缩放
  const rootTagMatch = content.trim().match(/^<svg\b([^>]*)>/i);
  if (!rootTagMatch || !content.trim().endsWith('</svg>')) {
    errors.push(`${fileName}: 缺少合法的 <svg>...</svg> 根结构`);
  }
  const rootAttrs = rootTagMatch ? rootTagMatch[1] : '';
  for (const attr of ['xmlns="http://www.w3.org/2000/svg"', 'viewBox=', 'width=', 'height=', 'role="img"', 'aria-label=']) {
    if (!rootAttrs.includes(attr)) {
      errors.push(`${fileName}: 根 <svg> 标签缺少必要属性 ${attr}`);
    }
  }
  verifySvgDimensions(content, fileName, cfg, errors);

  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(content)) {
      errors.push(`${fileName}: 检测到禁止项「${rule.name}」`);
    }
  }

  // 验证离线字体转曲生效：含文字的 Hero 必须存在 <defs> 转曲字形与 <use> 复用；全部 SVG 禁止残留 <text>
  if (fileName.startsWith('hero-')) {
    if (!/<path\b[^>]*\bid="g0"[^>]*\bd="[^"]+"/i.test(content)) {
      errors.push(`${fileName}: 未检测到转曲字形定义 <path id="g0" d="...">`);
    }
    if (!/<use\b[^>]*\bhref="#g\d+"/i.test(content)) {
      errors.push(`${fileName}: 正文未检测到转曲字形复用 <use href="#g...">`);
    }
  }
  if (/<text\b/i.test(content)) {
    errors.push(`${fileName}: 检测到未转曲的 <text> 元素，违反离线字体转曲固化约定`);
  }

  const dupIds = findDuplicateSvgIds(content);
  if (dupIds.length > 0) {
    errors.push(`${fileName}: 检测到重复的 SVG id 属性: ${dupIds.join(', ')}`);
  }

  // 提取并按画幅核验无障碍 <title> 与 aria-label 语义文本（取代 v1 全文件硬编码文案检查）
  const titleMatch = content.match(/<title>([\s\S]*?)<\/title>/i);
  const ariaMatch = content.match(/\baria-label="([^"]*)"/i);
  if (!titleMatch || !titleMatch[1].trim()) {
    errors.push(`${fileName}: 缺少有效的 <title> 无障碍标题`);
  }
  if (!ariaMatch || !ariaMatch[1].trim()) {
    errors.push(`${fileName}: 缺少有效的 aria-label 无障碍描述`);
  }

  const titleText = titleMatch ? unescapeXml(titleMatch[1]) : '';
  const ariaText = ariaMatch ? unescapeXml(ariaMatch[1]) : '';

  if (fileName.startsWith('hero-')) {
    const expectedHeroTokens = [
      cfg.username,
      cfg.hero.slogan.line1,
      cfg.hero.slogan.line2Prefix,
      cfg.hero.slogan.line2Accent,
      cfg.hero.ctaLabel,
    ];
    for (const token of expectedHeroTokens) {
      if (!titleText.includes(token) || !ariaText.includes(token)) {
        errors.push(`${fileName}: <title> 或 aria-label 缺少必需 Hero 语义文本「${token}」`);
      }
    }

    const isWide = fileName.endsWith('-wide.svg');
    const sphereCss = parseSphereCss(content, isWide);
    if (sphereCss.missingAnimSelectors.length > 0) {
      errors.push(`${fileName}: <style> 缺少必需的球体或天体场动画规则: ${sphereCss.missingAnimSelectors.join(', ')}`);
    }
    if (!sphereCss.hasReduceBlock || !sphereCss.hasReducePaused) {
      errors.push(
        `${fileName}: @media (prefers-reduced-motion: reduce) 未完整暂停全部动画选择器（遗漏: ${sphereCss.unpausedSelectors.join(', ') || '缺少媒体查询块'}）`
      );
    }
    if (!sphereCss.hasDotRule) {
      errors.push(`${fileName}: #sphere-particles path 规则缺少 stroke-linecap:round 或 vector-effect:non-scaling-stroke`);
    }
    if (sphereCss.missingOriginSelectors.length > 0) {
      errors.push(`${fileName}: 动画选择器缺少 transform-origin:0 0 声明: ${sphereCss.missingOriginSelectors.join(', ')}`);
    }
    if (!sphereCss.hasKeyframesSp || !sphereCss.hasKeyframesSn) {
      errors.push(`${fileName}: <style> 缺少 @keyframes sp 或 @keyframes sn 自转关键帧定义`);
    }
    if (sphereCss.missingKeyframes.length > 0) {
      errors.push(`${fileName}: <style> 缺少天体场关键帧定义: ${sphereCss.missingKeyframes.join(', ')}`);
    }
    if (sphereCss.shortOrbitKeyframes.length > 0) {
      errors.push(`${fileName}: 椭圆巡航关键帧采样步数不足 24 步（防菱形折角）: ${sphereCss.shortOrbitKeyframes.join(', ')}`);
    }
    for (const cls of ['d', 'b', 'e']) {
      if (!(sphereCss.halfStrokes[cls] > 0)) {
        errors.push(`${fileName}: #sphere-particles .${cls} 缺少有效的 stroke-width 声明`);
      }
    }

    // 剥离注释后核验全画幅深空天体场前后遮挡顺序与配置色板 accentWarm 消费
    const svgNoComments = content.replace(/<!--[\s\S]*?-->/g, '');
    const backIdx = svgNoComments.search(/\bid="celestial-back"(?=[\s/>])/);
    const sphereIdx = svgNoComments.search(/\bid="sphere-particles"(?=[\s/>])/);
    const frontIdx = svgNoComments.search(/\bid="celestial-front"(?=[\s/>])/);
    if (backIdx === -1 || frontIdx === -1) {
      errors.push(`${fileName}: 缺少 id="celestial-back" 或 id="celestial-front" 全画幅深空天体场分层容器`);
    } else if (sphereIdx === -1 || !(backIdx < sphereIdx && sphereIdx < frontIdx)) {
      errors.push(`${fileName}: 天体场与粒子球图层顺序错误，必须满足 celestial-back < sphere-particles < celestial-front`);
    }
    const expectedWarm = String(cfg.palette?.accentWarm ?? '').trim().toLowerCase();
    if (!expectedWarm || !svgNoComments.toLowerCase().includes(expectedWarm)) {
      errors.push(`${fileName}: 未检测到配置色板 palette.accentWarm (${expectedWarm || '未配置'}) 点缀色应用`);
    }

    // 核验深浅双态衬底契约：深色版须具备边缘归零羽化遮罩且真实被引用、无外框描边矩形，浅色版须具备黑曜石圆角衬底与 #1e2533 内描边
    if (fileName.startsWith('hero-dark-')) {
      for (const reqId of ['fieldFadeX', 'fieldFadeY', 'ambientSphere', 'ambientText']) {
        if (!new RegExp(`\\bid="${reqId}"`).test(svgNoComments)) {
          errors.push(`${fileName}: 深色无框版缺少边缘羽化或径向暗场定义 id="${reqId}"`);
        }
      }
      for (const maskId of ['fieldFadeX', 'fieldFadeY']) {
        if (!new RegExp(`\\bmask="url\\(#${maskId}\\)"`).test(svgNoComments)) {
          errors.push(`${fileName}: 深色无框版未将羽化遮罩 mask="url(#${maskId})" 应用到内容层`);
        }
        const maskMatch = svgNoComments.match(new RegExp(`<mask\\b[^>]*\\bid="${maskId}"[^>]*>([\\s\\S]*?)</mask>`, 'i'));
        const gradRef = maskMatch?.[1].match(/url\(#([a-zA-Z0-9_-]+)\)/)?.[1];
        const gradMatch = gradRef
          ? svgNoComments.match(new RegExp(`<linearGradient\\b[^>]*\\bid="${gradRef}"[^>]*>([\\s\\S]*?)</linearGradient>`, 'i'))
          : null;
        const stops = gradMatch ? [...gradMatch[1].matchAll(/<stop\b[^>]*>/gi)].map((m) => m[0]) : [];
        const hasZeroStop = (tag) => {
          const m = tag.match(/\bstop-opacity="([0-9.]+)"/i);
          return m !== null && Number(m[1]) === 0;
        };
        if (stops.length < 2 || !hasZeroStop(stops[0]) || !hasZeroStop(stops[stops.length - 1])) {
          errors.push(`${fileName}: 深色羽化遮罩 ${maskId} 的渐变首尾 stop-opacity 必须归零`);
        }
      }
      if (/\bid="heroBg"|\bid="heroClip"/.test(svgNoComments) || /<rect\b[^>]*\bx="0\.5"\s+y="0\.5"/i.test(svgNoComments)) {
        errors.push(`${fileName}: 深色无框版禁止包含实心衬底 (#heroBg/#heroClip) 或外框描边矩形`);
      }
    } else if (fileName.startsWith('hero-light-')) {
      for (const reqId of ['heroBg', 'heroClip']) {
        if (!new RegExp(`\\bid="${reqId}"`).test(svgNoComments)) {
          errors.push(`${fileName}: 浅色版缺少黑曜石圆角衬底定义 id="${reqId}"`);
        }
      }
      if (!/<rect\b[^>]*\bx="0\.5"\s+y="0\.5"[^>]*\bstroke="#1e2533"/i.test(svgNoComments)) {
        errors.push(`${fileName}: 浅色版缺少 #1e2533 极细内描边圆角矩形`);
      }
    }

    const budget = PARTICLE_BUDGET[fileName];
    if (budget) {
      const stats = inspectSphereParticles(content, budget);
      if (!stats) {
        errors.push(`${fileName}: 未找到闭合完整的 id="sphere-particles" 粒子球容器`);
      } else {
        if (stats.legacyCircles > 0) {
          errors.push(`${fileName}: id="sphere-particles" 内残留 ${stats.legacyCircles} 个旧版逐点 <circle> 元素`);
        }
        if (stats.invalidPaths > 0) {
          errors.push(`${fileName}: id="sphere-particles" 内存在 ${stats.invalidPaths} 条非法微粒路径语法`);
        }
        if (stats.invalidTransforms > 0) {
          errors.push(`${fileName}: id="sphere-particles" 内存在 ${stats.invalidTransforms} 处非白名单或含水平偏移的 transform`);
        }
        if (stats.outOfBoundsCount > 0) {
          errors.push(`${fileName}: 检测到 ${stats.outOfBoundsCount} 颗微粒在旋转周期内越出半径 ${budget.radius}px（最大 ${stats.maxOuterDist.toFixed(3)}px）`);
        }
        if (stats.dotCount < budget.min || stats.dotCount > budget.max) {
          errors.push(`${fileName}: 粒子球微粒总数 ${stats.dotCount} 超出规定区间 [${budget.min}, ${budget.max}]`);
        }
        if (stats.pathCount === 0 || stats.pathCount > budget.maxPaths) {
          errors.push(`${fileName}: 粒子球 <path> 路径层数量 ${stats.pathCount} 超出规定区间 [1, ${budget.maxPaths}]`);
        }
      }
    }
  }

  return errors;
}

function verifyTierObject(cleanJs, constName, expected, errors) {
  const match = cleanJs.match(new RegExp(`\\bconst\\s+${constName}\\s*=\\s*\\{([^}]*)\\}`));
  if (!match) {
    errors.push(`site/sphere.js: 缺少粒子档位常量对象 ${constName}`);
    return;
  }
  const body = match[1];
  for (const [key, val] of Object.entries(expected)) {
    // 锚定字段尾界为逗号或右花括号，防止 448.5 或 448 + 1 绕过精确整数核验
    if (!new RegExp(`\\b${key}\\s*:\\s*${val}(?=\\s*[,}])`).test(body)) {
      errors.push(`site/sphere.js: ${constName} 缺少或篡改关键配额 ${key}: ${val}`);
    }
  }
}

function verifySitePaletteBlock(rawCss, cfg, errors) {
  const blockMatch = rawCss.match(/\/\*\s*BEGIN CONFIG_PALETTE\b[^*]*\*\/([\s\S]*?)\/\*\s*END CONFIG_PALETTE\s*\*\//);
  if (!blockMatch) {
    errors.push('site/style.css: 缺少 CONFIG_PALETTE 色板同步标记块');
    return;
  }
  const paletteCss = stripCssComments(blockMatch[1]);
  const vars = new Map();
  for (const m of paletteCss.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/gi)) {
    vars.set(m[1].toLowerCase(), m[2].trim().toLowerCase());
  }
  for (const [cssVar, cfgKey] of SITE_PALETTE_VARS) {
    const expected = String(cfg.palette?.[cfgKey] ?? '').trim().toLowerCase();
    const actual = vars.get(cssVar);
    if (!expected || actual !== expected) {
      errors.push(
        `site/style.css: CONFIG_PALETTE 变量 ${cssVar} 为「${actual ?? '缺失'}」，与 data/config.json (${expected || '未配置'}) 不一致`
      );
    }
  }
}

async function verifySiteAndPreview(rootUrl, cfg, errors) {
  const siteDir = new URL('site/', rootUrl);
  const previewPath = new URL('preview/index.html', rootUrl);
  const buildPs1Path = new URL('scripts/build.ps1', rootUrl);

  if (!existsSync(siteDir)) {
    errors.push('site/ 全屏交互门户目录不存在');
    return 'site/ 缺失';
  }

  const entries = await readdir(siteDir, { withFileTypes: true });
  const fileNames = entries.filter((e) => e.isFile()).map((e) => e.name);
  const subDirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  const otherEntries = entries.filter((e) => !e.isFile() && !e.isDirectory()).map((e) => e.name);

  if (subDirs.length > 0) {
    errors.push(`site/ 包含未预期的子目录: ${subDirs.join(', ')}`);
  }
  if (otherEntries.length > 0) {
    errors.push(`site/ 包含未预期的特殊条目（如符号链接）: ${otherEntries.join(', ')}`);
  }
  for (const req of REQUIRED_SITE_FILES) {
    if (!fileNames.includes(req)) {
      errors.push(`site/ 缺少必需文件: site/${req}`);
    }
  }
  for (const name of fileNames) {
    if (!REQUIRED_SITE_FILES.includes(name)) {
      errors.push(`site/ 检测到多余文件: site/${name}（按 D3 约定仅保留 index.html + style.css + sphere.js）`);
    }
  }

  let totalBytes = 0;
  for (const req of REQUIRED_SITE_FILES) {
    if (!fileNames.includes(req)) continue;
    const info = await stat(new URL(req, siteDir));
    if (info.size === 0) {
      errors.push(`site/${req}: 文件为空`);
    }
    totalBytes += info.size;
  }
  if (totalBytes > MAX_SITE_TOTAL_BYTES) {
    errors.push(
      `site/: 整站源码总体积 ${(totalBytes / 1024).toFixed(1)} KB 超过原生零打包预算 ${MAX_SITE_TOTAL_BYTES / 1024} KB`
    );
  }

  if (!REQUIRED_SITE_FILES.every((f) => fileNames.includes(f))) {
    return 'site/ 文件不完整';
  }

  const rawHtml = await readFile(new URL('index.html', siteDir), 'utf8');
  const rawCss = await readFile(new URL('style.css', siteDir), 'utf8');
  const rawJs = await readFile(new URL('sphere.js', siteDir), 'utf8');

  for (const [label, raw] of [
    ['site/index.html', rawHtml],
    ['site/style.css', rawCss],
    ['site/sphere.js', rawJs],
  ]) {
    if (!hasPureCrlf(raw)) {
      errors.push(`${label}: 未保持纯 CRLF 换行符约定`);
    }
  }

  const cleanHtml = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
  const cleanCss = stripCssComments(rawCss);
  const cleanJs = stripCodeComments(rawJs);

  // 语法编译级自检：防止手写原生脚本混入拼写或括号闭合错误
  try {
    new vm.Script(rawJs, { filename: 'site/sphere.js' });
  } catch (err) {
    errors.push(`site/sphere.js 存在 JavaScript 语法错误: ${err.message}`);
  }

  // 外链与红线禁区检查：除底部返回 GitHub 主页的唯一 profileUrl 超链接外，整站严禁出现任何 http(s):// 或远程 CDN/字体/追踪代码
  const expectedBackHref = `href="${escapeXmlAttr(cfg.profileUrl)}"`;
  if (!cleanHtml.includes(expectedBackHref)) {
    errors.push(`site/index.html: 缺少指向 profileUrl (${cfg.profileUrl}) 的底部返回超链接`);
  }
  const htmlWithoutBackHref = cleanHtml.replace(expectedBackHref, 'href="#verified-profile"');

  const siteScanTargets = [
    { label: 'site/index.html', text: htmlWithoutBackHref },
    { label: 'site/style.css', text: cleanCss },
    { label: 'site/sphere.js', text: cleanJs },
  ];
  for (const target of siteScanTargets) {
    if (
      /https?:\/\//i.test(target.text) ||
      /\b(?:href|src)\s*=\s*(?:["']\s*)?\/\//i.test(target.text) ||
      /\bsrcset\s*=\s*(?:["'][^"']*(?:https?:|\/\/)|[^\s>]*?(?:https?:|\/\/))/i.test(target.text)
    ) {
      errors.push(`${target.label}: 检测到禁止的外部 http(s)://、srcset 或远程 CDN 资源引用`);
    }
    if (/url\(\s*["']?\s*(?:https?:|\/\/)/i.test(target.text) || /@import\b/i.test(target.text)) {
      errors.push(`${target.label}: 检测到禁止的 CSS 外部 url() 或 @import 引入`);
    }
    if (
      /\b(?:href|src)\s*=\s*(?:["']\s*)?data:/i.test(target.text) ||
      /\bsrcset\s*=\s*(?:["'][^"']*\bdata:|[^\s>]*?\bdata:)/i.test(target.text) ||
      /url\(\s*["']?\s*data:/i.test(target.text) ||
      /\bdata:(?:[a-z0-9.+-]+\/[a-z0-9.+-]+|;[^,\s"'()]*,|,)/i.test(target.text)
    ) {
      errors.push(`${target.label}: 检测到禁止的 data: 资源引用`);
    }
  }

  if (/<meta\b[^>]*\bhttp-equiv\s*=\s*(?:["']\s*refresh\s*["']|refresh(?:\s|>|\/))/i.test(cleanHtml)) {
    errors.push('site/index.html: 禁止使用 <meta http-equiv="refresh"> 自动跳转');
  }
  if (/<meta\b[^>]*\bname\s*=\s*["']color-scheme["'][^>]*\blight\b/i.test(cleanHtml)) {
    errors.push('site/index.html: 禁止通过 <meta name="color-scheme"> 声明浅色模式');
  }
  if (/\bon[a-z]+\s*=/i.test(cleanHtml) || /javascript:/i.test(cleanHtml)) {
    errors.push('site/index.html: 禁止使用内联事件处理器 (on*=) 或 javascript: 协议');
  }
  if (/<script\b[^>]*\btype\s*=\s*(?:["']module["']|module(?:\s|>|\/))/i.test(cleanHtml)) {
    errors.push('site/index.html: 禁止使用 <script type="module">，以免本地 file:// 双击打开触发跨域拦截');
  }
  if (!/<link\b[^>]*href=["']\.\/style\.css["']/i.test(cleanHtml)) {
    errors.push('site/index.html: 缺少 ./style.css 本地样式引用');
  }

  // 严格断言 <script> 总数恰为 1，且同时携带 defer 与 src="./sphere.js"（不限属性先后）且无内联脚本文本
  const scriptOpenTags = [...cleanHtml.matchAll(/<script\b([^>]*)>/gi)];
  const scriptElements = [...cleanHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  if (scriptOpenTags.length !== 1 || scriptElements.length !== 1) {
    errors.push(`site/index.html: 仅允许存在 1 个完整的本地 <script> 标签，当前检测到 ${scriptOpenTags.length} 个`);
  } else {
    const [, scriptAttrs, scriptBody] = scriptElements[0];
    const hasDefer = /(?:^|\s)defer(?:\s*=\s*(?:["'][^"']*["']|[^\s>]+))?(?=\s|$)/i.test(scriptAttrs);
    const hasSphereSrc = /(?:^|\s)src\s*=\s*["']\.\/sphere\.js["']/i.test(scriptAttrs);
    if (!hasDefer || !hasSphereSrc) {
      errors.push('site/index.html: 唯一 <script> 必须同时声明 defer 与 src="./sphere.js"');
    }
    if (scriptBody.trim().length > 0) {
      errors.push('site/index.html: 禁止在 <script> 标签体内写入内联脚本代码');
    }
  }

  for (const target of [
    { label: 'site/index.html', text: cleanHtml },
    { label: 'site/sphere.js', text: cleanJs },
  ]) {
    if (/\bfetch\s*\(|\bXMLHttpRequest\b|\bimport\s*\(/i.test(target.text)) {
      errors.push(`${target.label}: 禁止使用 fetch()/XMLHttpRequest/动态 import()，确保 file:// 本地双击零跨域运行`);
    }
    if (/\b(?:WebSocket|EventSource)\b/i.test(target.text)) {
      errors.push(`${target.label}: 禁止使用 WebSocket/EventSource 建立网络长连接`);
    }
    if (/\b(?:localStorage|sessionStorage|indexedDB|caches)\b|document\.cookie\b/i.test(target.text)) {
      errors.push(`${target.label}: 检测到 localStorage/sessionStorage/indexedDB/caches/Cookie 调用，违反不存储访客状态约定`);
    }
    if (/\b(?:gtag|fbq|_hmt|umami|plausible)\s*\(|navigator\.sendBeacon\b|google-analytics/i.test(target.text)) {
      errors.push(`${target.label}: 检测到第三方统计或追踪代码`);
    }
  }

  // 核验 site/ 与 data/config.json 的文案、meta description 及色板同步一致性
  const fullSlogan = `${cfg.hero.slogan.line1} ${cfg.hero.slogan.line2Prefix}${cfg.hero.slogan.line2Accent}`;
  const expectedDesc = `${cfg.username} — ${fullSlogan}`;
  const metaDescTag = [...cleanHtml.matchAll(/<meta\b([^>]*)>/gi)].find((m) =>
    /\bname\s*=\s*["']description["']/i.test(m[1])
  );
  const metaDescContent = metaDescTag ? metaDescTag[1].match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i) : null;
  const metaDescText = metaDescContent ? metaDescContent[1] ?? metaDescContent[2] : null;
  if (metaDescText === null || unescapeXml(metaDescText) !== expectedDesc) {
    errors.push(`site/index.html: <meta name="description"> 与 data/config.json 不一致（期望「${expectedDesc}」）`);
  }

  const unescapedHtml = unescapeXml(cleanHtml);
  const expectedSiteTexts = [
    cfg.username,
    cfg.hero.slogan.line1,
    cfg.hero.slogan.line2Prefix,
    cfg.hero.slogan.line2Accent,
    'GitHub Profile ↗',
  ];
  for (const token of expectedSiteTexts) {
    if (!unescapedHtml.includes(token)) {
      errors.push(`site/index.html: 缺少与 data/config.json 对齐的文案「${token}」（请运行 scripts/build.ps1 同步）`);
    }
  }
  for (const attr of [
    `data-col-glow="${cfg.palette.accentGlow}"`,
    `data-col-accent="${cfg.palette.accent}"`,
    `data-col-bright="${cfg.palette.accentBright}"`,
  ]) {
    if (!cleanHtml.includes(attr)) {
      errors.push(`site/index.html: <canvas> 缺少同步色板属性 ${attr}`);
    }
  }

  // 锁定全局纯暗黑主题，阻断任何浅色模式反白规则并核验 CONFIG_PALETTE 全部 10 个色板变量
  if (/prefers-color-scheme\s*:\s*light\b/i.test(cleanCss) || /\bcolor-scheme\s*:[^;{}]*\blight\b/i.test(cleanCss)) {
    errors.push('site/style.css: 检测到 prefers-color-scheme: light 或 color-scheme: light，违反全局纯暗黑不反白约定');
  }
  verifySitePaletteBlock(rawCss, cfg, errors);
  if (!cleanCss.toLowerCase().includes('pointer-events: none')) {
    errors.push('site/style.css: 缺少关键悬浮层穿透规则「pointer-events: none」');
  }

  // 核验 site/sphere.js 核心常量与判定表达式绑定（替代易被注释或无关数字蒙混的裸子串匹配）
  verifyTierObject(cleanJs, 'DESKTOP_TIER', { size: 448, count: 200704, rimCount: 6144 }, errors);
  verifyTierObject(cleanJs, 'MOBILE_TIER', { size: 256, count: 65536, rimCount: 2048 }, errors);
  const requiredJsContracts = [
    { regex: /\bconst\s+TIER_BREAKPOINT\s*=\s*760(?=\s*[;\r\n])/, desc: 'TIER_BREAKPOINT = 760 切档断点常量' },
    { regex: /\bwindow\.innerWidth\s*<=\s*TIER_BREAKPOINT\b/, desc: 'window.innerWidth <= TIER_BREAKPOINT 含等号闭区间判定' },
    { regex: /\bmatchMedia\(\s*['"]\(pointer:\s*coarse\)['"]\s*\)/, desc: '(pointer: coarse) 粗指针触屏轻载档判据' },
    { regex: /\bouterCount\s*=\s*Math\.round\(\s*bodyCount\s*\*\s*0\.955\s*\)/, desc: '0.955 外壳粒子占比配额计算' },
    { regex: /\bconst\s+FALLBACK_COUNT\s*=\s*2500(?=\s*[;\r\n])/, desc: 'FALLBACK_COUNT = 2500 回退粒子预算常量' },
    { regex: /\bURLSearchParams\([^)]*\)\.get\(\s*['"]fallback['"]\s*\)\s*===\s*['"]canvas['"]/, desc: "?fallback=canvas 精确查询参数判定" },
    { regex: /\bgetContext\(\s*['"]webgl2['"]/, desc: '原生 WebGL2 上下文初始化' },
    { regex: /\bgl\.RGBA32F\b/, desc: 'gl.RGBA32F 单精度浮点纹理格式' },
    { regex: /\bgl\.getExtension\(\s*['"]EXT_color_buffer_float['"]\s*\)/, desc: 'EXT_color_buffer_float 浮点颜色缓冲扩展检测' },
    { regex: /\bgl\.checkFramebufferStatus\(\s*gl\.FRAMEBUFFER\s*\)\s*===\s*gl\.FRAMEBUFFER_COMPLETE\b/, desc: 'FRAMEBUFFER_COMPLETE 帧缓冲完整性判定' },
    { regex: /#version\s+300\s+es\b/, desc: 'GLSL ES 3.00 着色器声明' },
    { regex: /\bgl_VertexID\b/, desc: 'gl_VertexID 零缓冲顶点生成' },
    { regex: /\btexelFetch\s*\(/, desc: 'texelFetch 精确纹素采样' },
    { regex: /\.addEventListener\(\s*['"]webglcontextlost['"]\s*,/, desc: 'webglcontextlost 上下文丢失兜底监听' },
    { regex: /\.addEventListener\(\s*['"]pointerdown['"]\s*,/, desc: 'Pointer Events pointerdown 监听' },
    { regex: /\.addEventListener\(\s*['"]pointermove['"]\s*,/, desc: 'Pointer Events pointermove 监听' },
    { regex: /\.addEventListener\(\s*['"]pointerup['"]\s*,/, desc: 'Pointer Events pointerup 监听' },
    { regex: /\.addEventListener\(\s*['"]pointercancel['"]\s*,/, desc: 'Pointer Events pointercancel 监听' },
    { regex: /\bmatchMedia\(\s*['"]\(prefers-reduced-motion:\s*reduce\)['"]\s*\)/, desc: 'prefers-reduced-motion: reduce 减少动画监听' },
    { regex: /\bif\s*\([^)]*\bdocument\.hidden\b/, desc: 'document.hidden 后台休眠判断' },
    { regex: /\bdocument\.addEventListener\(\s*['"]visibilitychange['"]\s*,/, desc: 'visibilitychange 标签页可见性监听' },
    { regex: /\bgetContext\(\s*['"]2d['"]\s*\)/, desc: '2D Canvas 自动回退渲染器' },
  ];
  for (const item of requiredJsContracts) {
    if (!item.regex.test(cleanJs)) {
      errors.push(`site/sphere.js: 缺少或破坏关键机制绑定「${item.desc}」`);
    }
  }

  // 核验 preview/index.html 双模实景工作台完整性与免服务器双击兼容性
  if (!existsSync(previewPath)) {
    errors.push('preview/index.html 双模预览工作台不存在');
  } else {
    const rawPreview = await readFile(previewPath, 'utf8');
    if (!hasPureCrlf(rawPreview)) {
      errors.push('preview/index.html: 未保持纯 CRLF 换行符约定');
    }
    const cleanPreview = rawPreview.replace(/<!--[\s\S]*?-->/g, '');
    // 扫描脚本/样式禁区词时剥离各自注释，避免说明性中文注释误报
    const previewNoCodeComments = cleanPreview
      .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, open, body, close) => `${open}${stripCssComments(body)}${close}`)
      .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (_, open, body, close) => `${open}${stripCodeComments(body)}${close}`);

    for (const svg of REQUIRED_SVGS) {
      if (!cleanPreview.includes(`../assets/${svg}`)) {
        errors.push(`preview/index.html: 未完整关联产物 ../assets/${svg}`);
      }
    }
    if (!cleanPreview.includes('./avatar-candidate.png')) {
      errors.push('preview/index.html: 未关联本地候选头像 ./avatar-candidate.png');
    }
    if (!cleanPreview.includes('../site/index.html')) {
      errors.push('preview/index.html: 未关联本地交互门户 ../site/index.html');
    }
    if (
      /assets\/(?:bento|crest|pulsar)[^"'\s)]*/i.test(cleanPreview) ||
      /\b(?:crest-slot|crest-img|FOOTER_ASSETS|CREST_ASSETS|setFooterMode|currentFooterMode)\b/.test(cleanPreview)
    ) {
      errors.push('preview/index.html: 检测到已废弃的 bento/crest/pulsar 断链或打样期残留状态代码');
    }
    for (const label of ['GitHub 主页实景模拟', '全屏交互门户']) {
      if (!cleanPreview.includes(label)) {
        errors.push(`preview/index.html: 缺少双模工作台必需标签「${label}」`);
      }
    }
    if (/<script\b[^>]*\btype\s*=\s*(?:["']module["']|module(?:\s|>|\/))/i.test(cleanPreview)) {
      errors.push('preview/index.html: 禁止使用 <script type="module">');
    }
    if (
      /\b(?:href|src|srcset)\s*=\s*(?:["']\s*)?(?:https?:|\/\/|data:)/i.test(cleanPreview) ||
      /url\(\s*["']?\s*(?:https?:|\/\/|data:)/i.test(cleanPreview) ||
      /@import\b/i.test(cleanPreview)
    ) {
      errors.push('preview/index.html: 检测到外部网络资源或 data: 内联链接（本地预览工作台须保持 100% 离线自包含）');
    }
    if (/\b(?:localStorage|sessionStorage|indexedDB|caches)\b|document\.cookie\b|\bWebSocket\b/i.test(previewNoCodeComments)) {
      errors.push('preview/index.html: 禁止使用 localStorage/sessionStorage/indexedDB/caches/Cookie/WebSocket');
    }
    if (/\b(?:gtag|fbq|_hmt|umami|plausible)\s*\(|navigator\.sendBeacon\b|google-analytics/i.test(previewNoCodeComments)) {
      errors.push('preview/index.html: 检测到第三方统计或追踪代码');
    }

    // 分别按双引号/单引号/无引号提取并逐个属性独立剥离注释，防止前一个属性中未闭合 /* 跨属性吞掉后续事件里的恶意调用
    const strippedInlineEvents = [...cleanPreview.matchAll(/\bon[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
      .map((m) => stripCodeComments(m[1] ?? m[2] ?? m[3] ?? ''))
      .join('\n');
    if (/https?:\/\//i.test(strippedInlineEvents)) {
      errors.push('preview/index.html: 内联事件属性中禁止硬编码外部 http(s):// 跳转');
    }
    if (/\bfetch\s*\(|\bXMLHttpRequest\b|\bimport\s*\(/i.test(strippedInlineEvents)) {
      errors.push('preview/index.html: 内联事件属性中禁止调用 fetch()/XMLHttpRequest/动态 import()');
    }

    const inlineScripts = [...cleanPreview.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
    for (const block of inlineScripts) {
      try {
        new vm.Script(block, { filename: 'preview/index.html' });
      } catch (err) {
        errors.push(`preview/index.html 内联脚本存在语法错误: ${err.message}`);
      }
      const stripped = stripCodeComments(block);
      if (/\bfetch\s*\(|\bXMLHttpRequest\b|\bimport\s*\(/i.test(stripped)) {
        errors.push('preview/index.html: 禁止调用 fetch()/XMLHttpRequest/动态 import()');
      }
      if (/https?:\/\//i.test(stripped)) {
        errors.push('preview/index.html: 内联脚本中禁止硬编码外部 http(s):// 网络请求或外链');
      }
    }
  }

  // 核验 scripts/build.ps1 严格保持 UTF-8 with BOM (EF BB BF)、纯 CRLF 换行与末尾 BUILD_EXIT_CODE= 输出契约
  const ps1Buf = await readFile(buildPs1Path);
  if (ps1Buf.length < 3 || ps1Buf[0] !== 0xef || ps1Buf[1] !== 0xbb || ps1Buf[2] !== 0xbf) {
    errors.push('scripts/build.ps1: 丢失 UTF-8 BOM (EF BB BF) 文件头，违反 Windows PowerShell 编码防乱码限制');
  }
  const ps1Text = ps1Buf.subarray(3).toString('utf8');
  if (!hasPureCrlf(ps1Text)) {
    errors.push('scripts/build.ps1: 检测到非 CRLF 裸换行符，违反 Windows PowerShell CRLF 编码限制');
  }
  // 锚定行首禁注释行并限定双引号（PowerShell 单引号不会展开 $exitCode），确保最后一行真实打印退出码
  if (!/(?:^|\r\n)[ \t]*Write-Host\s+"BUILD_EXIT_CODE=\$exitCode"[ \t]*\r\n[ \t]*exit\s+\$exitCode\s*$/.test(ps1Text)) {
    errors.push('scripts/build.ps1: Write-Host "BUILD_EXIT_CODE=$exitCode" 必须位于末尾（其后仅允许 exit $exitCode 与空白）');
  }

  return `site/ 3 个静态文件 (${(totalBytes / 1024).toFixed(2)} KB) 与 preview/ 双模工作台`;
}

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// 逐块核验本地候选星核头像 PNG 的二进制签名、IHDR 512×512 8-bit RGB 规格、各块 CRC32、IDAT 与末尾 IEND 完整性
async function verifyAvatarPng(avatarPath, errors) {
  if (!existsSync(avatarPath)) {
    errors.push('preview/avatar-candidate.png: 缺少本地候选星核头像产物');
    return '候选头像缺失';
  }
  const buf = await readFile(avatarPath);
  if (buf.length === 0) {
    errors.push('preview/avatar-candidate.png: 文件为空');
    return '候选头像为空';
  }
  if (buf.length > MAX_AVATAR_BYTES) {
    errors.push(
      `preview/avatar-candidate.png: 体积 ${(buf.length / 1024).toFixed(1)} KB (${buf.length} B) 超过上限 ${MAX_AVATAR_BYTES / 1024} KB`
    );
  }
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    errors.push('preview/avatar-candidate.png: 缺少合法的 8 字节 PNG 签名头');
    return '候选头像签名损坏';
  }

  let offset = 8;
  let chunkIndex = 0;
  let hasIdat = false;
  let sawIend = false;
  const idatChunks = [];

  while (offset < buf.length) {
    if (offset + 12 > buf.length) {
      errors.push('preview/avatar-candidate.png: PNG 数据块结构截断不完整');
      break;
    }
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) {
      errors.push(`preview/avatar-candidate.png: ${type} 数据块长度越界`);
      break;
    }
    const expectedCrc = buf.readUInt32BE(dataEnd);
    const actualCrc = crc32(buf.subarray(offset + 4, dataEnd));
    if (actualCrc !== expectedCrc) {
      errors.push(`preview/avatar-candidate.png: ${type} 数据块 CRC32 校验不匹配`);
    }
    if (chunkIndex === 0) {
      if (type !== 'IHDR' || len !== 13) {
        errors.push('preview/avatar-candidate.png: 首个数据块必须为 13 字节 IHDR');
      } else {
        const w = buf.readUInt32BE(dataStart);
        const h = buf.readUInt32BE(dataStart + 4);
        const bitDepth = buf[dataStart + 8];
        const colorType = buf[dataStart + 9];
        const compression = buf[dataStart + 10];
        const filterMethod = buf[dataStart + 11];
        const interlace = buf[dataStart + 12];
        if (w !== 512 || h !== 512) {
          errors.push(`preview/avatar-candidate.png: IHDR 尺寸 ${w}×${h} 不符合规定规格 512×512`);
        }
        if (bitDepth !== 8 || colorType !== 2) {
          errors.push(
            `preview/avatar-candidate.png: IHDR 色深/颜色类型 (${bitDepth}/${colorType}) 须为 8-bit Truecolor RGB (8/2)`
          );
        }
        if (compression !== 0 || filterMethod !== 0 || interlace !== 0) {
          errors.push(
            `preview/avatar-candidate.png: IHDR 压缩/滤波/隔行方法 (${compression}/${filterMethod}/${interlace}) 须全为 0`
          );
        }
      }
    } else if (type === 'IDAT' && len > 0) {
      hasIdat = true;
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      sawIend = true;
      if (len !== 0 || dataEnd + 4 !== buf.length) {
        errors.push('preview/avatar-candidate.png: IEND 块长度须为 0 且严格位于文件末尾');
      }
    }
    offset = dataEnd + 4;
    chunkIndex++;
  }

  if (!hasIdat) {
    errors.push('preview/avatar-candidate.png: 缺少有效的 IDAT 像素数据块');
  } else {
    try {
      const rawPixels = inflateSync(Buffer.concat(idatChunks));
      const expectedBytes = 512 * (512 * 3 + 1);
      if (rawPixels.length !== expectedBytes) {
        errors.push(`preview/avatar-candidate.png: IDAT 解压像素长度 ${rawPixels.length} 字节，预期 ${expectedBytes} 字节`);
      }
    } catch (err) {
      errors.push(`preview/avatar-candidate.png: IDAT zlib 解压失败: ${err.message}`);
    }
  }
  if (!sawIend) {
    errors.push('preview/avatar-candidate.png: 缺少末尾 IEND 结束块');
  }
  return `候选头像 preview/avatar-candidate.png (512×512, ${(buf.length / 1024).toFixed(2)} KB)`;
}

export async function verifyProject(rootUrl = ROOT) {
  const configPath = new URL('data/config.json', rootUrl);
  const assetsDir = new URL('assets/', rootUrl);
  const readmePath = new URL('README.md', rootUrl);
  const avatarPath = new URL('preview/avatar-candidate.png', rootUrl);
  const errors = [];

  if (!existsSync(configPath)) {
    throw new Error('data/config.json 不存在');
  }
  if (!existsSync(assetsDir)) {
    throw new Error('assets/ 目录不存在，请先运行渲染脚本');
  }
  if (!existsSync(readmePath)) {
    throw new Error('README.md 不存在，请先运行渲染脚本');
  }

  const rawConfig = await readFile(configPath, 'utf8');
  if (!hasPureCrlf(rawConfig)) {
    errors.push('data/config.json: 未保持纯 CRLF 换行符约定');
  }
  const cfg = JSON.parse(rawConfig);

  // 拦截已废弃的旧 Bento 配置段，并核验 v3 全部必需色板键（含新增 accentWarm）均为合法 6 位十六进制色值
  for (const deprecatedKey of ['perspective', 'labs']) {
    if (deprecatedKey in cfg) {
      errors.push(`data/config.json: 残留已废弃的 v2 Bento 配置字段「${deprecatedKey}」，请移除`);
    }
  }
  for (const pKey of REQUIRED_PALETTE_KEYS) {
    const val = cfg.palette?.[pKey];
    if (typeof val !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(val)) {
      errors.push(`data/config.json: palette.${pKey} (${val ?? '缺失'}) 须为合法的 #RRGGBB 十六进制色值`);
    }
  }

  // 严控 assets/ 纯净度：拦截子目录、特殊条目、非 .svg 文件及不在 REQUIRED_SVGS 白名单内的任何多余 SVG
  const assetEntries = await readdir(assetsDir, { withFileTypes: true });
  const assetSubDirs = assetEntries.filter((e) => e.isDirectory()).map((e) => e.name);
  if (assetSubDirs.length > 0) {
    errors.push(`assets/ 包含未预期的子目录: ${assetSubDirs.join(', ')}`);
  }
  const assetOtherEntries = assetEntries.filter((e) => !e.isFile() && !e.isDirectory()).map((e) => e.name);
  if (assetOtherEntries.length > 0) {
    errors.push(`assets/ 包含未预期的特殊条目（如符号链接）: ${assetOtherEntries.join(', ')}`);
  }
  const nonSvgFiles = assetEntries.filter((e) => e.isFile() && !e.name.endsWith('.svg')).map((e) => e.name);
  if (nonSvgFiles.length > 0) {
    errors.push(`assets/ 检测到非 .svg 文件: ${nonSvgFiles.join(', ')}`);
  }
  const files = assetEntries.filter((e) => e.isFile() && e.name.endsWith('.svg')).map((e) => e.name);
  for (const required of REQUIRED_SVGS) {
    if (!files.includes(required)) {
      errors.push(`缺少必需产物文件: assets/${required}`);
    }
  }
  const unexpectedSvgs = files.filter((f) => !REQUIRED_SVGS.includes(f));
  if (unexpectedSvgs.length > 0) {
    errors.push(`assets/ 检测到未授权的残留 SVG 文件: ${unexpectedSvgs.join(', ')}（v3 仅允许 4 张 hero-*.svg）`);
  }

  for (const fileName of files) {
    const fileErrors = await verifySvgFile(new URL(fileName, assetsDir), fileName, cfg);
    errors.push(...fileErrors);
  }

  const avatarSummary = await verifyAvatarPng(avatarPath, errors);

  // 核验 README.md 单幅四态 <picture> 严格顺序（先窄后宽）、兜底 <img> 黑曜石宽版及 portalUrl 超链接
  const rawReadme = await readFile(readmePath, 'utf8');
  if (!hasPureCrlf(rawReadme)) {
    errors.push('README.md: 未保持纯 CRLF 换行符约定');
  }
  const readme = rawReadme.replace(/<!--[\s\S]*?-->/g, '');
  const refs = [...readme.matchAll(/assets\/([a-zA-Z0-9._-]+\.svg)/g)].map((m) => m[1]);
  if (refs.length === 0) {
    errors.push('README.md 未引用任何 assets/*.svg 文件');
  }
  for (const required of REQUIRED_SVGS) {
    if (!refs.includes(required)) {
      errors.push(`README.md 未引用必需产物: assets/${required}`);
    }
  }
  for (const ref of refs) {
    if (!REQUIRED_SVGS.includes(ref) || !files.includes(ref)) {
      errors.push(`README.md 引用了非正式或不存在的产物文件: assets/${ref}`);
    }
  }

  const pictureBlocks = [...readme.matchAll(/<picture\b[^>]*>[\s\S]*?<\/picture>/gi)].map((m) => m[0]);
  if (pictureBlocks.length !== 1) {
    errors.push(`README.md 必须且只能包含 1 个 <picture> 主视觉块，当前检测到 ${pictureBlocks.length} 个`);
  }
  const heroPicture = pictureBlocks[0] ?? '';
  const requiredSources = [
    ['(prefers-color-scheme: light) and (max-width: 600px)', 'hero-light-narrow.svg'],
    ['(prefers-color-scheme: dark) and (max-width: 600px)', 'hero-dark-narrow.svg'],
    ['(prefers-color-scheme: light)', 'hero-light-wide.svg'],
    ['(prefers-color-scheme: dark)', 'hero-dark-wide.svg'],
  ];
  const sourceTags = [...heroPicture.matchAll(/<source\b[^>]*>/gi)].map((m) => m[0]);
  const hasExactOrderedSources =
    sourceTags.length === requiredSources.length &&
    requiredSources.every(
      ([media, file], idx) =>
        sourceTags[idx].includes(`media="${media}"`) && sourceTags[idx].includes(`srcset="./assets/${file}"`)
    );
  if (!hasExactOrderedSources) {
    errors.push('README.md 的 <picture> 必须按“先窄屏复合条件、后宽版单条件”严格顺序声明四路 <source media="...">');
  }

  const imgMatch = heroPicture.match(/<img\b([^>]*)>/i);
  if (!imgMatch) {
    errors.push('README.md 的 <picture> 缺少末尾兜底 <img> 标签');
  } else {
    const imgAttrs = imgMatch[1];
    if (!/\bsrc\s*=\s*["']\.\/assets\/hero-light-wide\.svg["']/.test(imgAttrs)) {
      errors.push('README.md 兜底 <img> 的 src 必须指向自带黑曜石衬底的 ./assets/hero-light-wide.svg');
    }
    if (!/\bwidth\s*=\s*["']100%["']/.test(imgAttrs)) {
      errors.push('README.md 兜底 <img> 缺少 width="100%" 自适应宽度属性');
    }
    const altMatch = imgAttrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const altText = altMatch ? unescapeXml(altMatch[1] ?? altMatch[2] ?? '') : '';
    const expectedAltTokens = [
      cfg.username,
      cfg.hero.slogan.line1,
      cfg.hero.slogan.line2Prefix,
      cfg.hero.slogan.line2Accent,
      cfg.hero.ctaLabel,
    ];
    const missingAlt = expectedAltTokens.filter((token) => !altText.includes(token));
    if (missingAlt.length > 0) {
      errors.push(`README.md 兜底 <img> 的 alt 无障碍文本缺少: ${missingAlt.join(', ')}`);
    }
  }
  const allImgTags = readme.match(/<img\b[^>]*>/gi) || [];
  if (allImgTags.length !== 1 || /!\[[^\]]*\]\(/.test(readme)) {
    errors.push(`README.md 只能包含唯一 1 张兜底 <img>（禁止额外 <img> 或 Markdown 图片语法），当前 <img> 数 ${allImgTags.length}`);
  }

  const expectedHref = cfg.portalUrl ? escapeXmlAttr(cfg.portalUrl) : '';
  const anchorBlocks = [...readme.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)];
  if (anchorBlocks.length !== 1) {
    errors.push(`README.md 必须且只能包含 1 个外层跳转 <a> 超链接，当前检测到 ${anchorBlocks.length} 个`);
  }
  const heroAnchor = anchorBlocks.find(
    (m) => (m[1] ?? m[2]) === expectedHref && REQUIRED_SVGS.every((name) => m[3].includes(name))
  );
  if (!expectedHref || !heroAnchor) {
    errors.push(`README.md 缺少包裹 Hero <picture> 且指向 portalUrl (${cfg.portalUrl || '未配置'}) 的 <a> 超链接`);
  }

  const siteSummary = await verifySiteAndPreview(rootUrl, cfg, errors);

  return { errors, files, avatarSummary, siteSummary, assetsDir };
}

async function main() {
  const { errors, files, avatarSummary, siteSummary, assetsDir } = await verifyProject(ROOT);

  if (errors.length > 0) {
    console.error('校验失败：');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  // 打印 Hero 四态颗粒密度、候选头像与 site/ 体积摘要，供构建验收直观核对
  const heroSummaries = [];
  for (const heroName of REQUIRED_SVGS) {
    const heroContent = await readFile(new URL(heroName, assetsDir), 'utf8');
    const stats = inspectSphereParticles(heroContent);
    if (stats) {
      heroSummaries.push(`${heroName}: ${stats.dotCount} 颗微粒 / ${stats.pathCount} 条 <path>`);
    }
  }

  console.log(
    `校验通过：共检查 ${files.length} 个 SVG 文件（${heroSummaries.join('；')}）、${avatarSummary} 及 ${siteSummary}，安全/体积/转曲/双端配置全部合规。`
  );
}

// 仅在直接执行时跑 CLI 退出流程，允许负例测试脚本按模块导入 verifyProject 指向临时目录运行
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
    console.error(err.message);
    process.exit(1);
  });
}
