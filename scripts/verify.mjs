// 自动化校验脚本：拦截会被 GitHub 沙箱剥离的脚本、外链（含 <style> 内联外链）、超限大文件、粒子越界、README 断链及 site/ 交互页违规项
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import vm from 'node:vm';
import { normalizeLabItems } from './render.mjs';

// 基于脚本自身 URL 逆推仓库根目录（前提：位于 scripts/ 下），避免从非根目录执行时定位偏差
const ROOT = new URL('..', import.meta.url);
const CONFIG_PATH = new URL('data/config.json', ROOT);
const ASSETS_DIR = new URL('assets/', ROOT);
const README_PATH = new URL('README.md', ROOT);
const SITE_DIR = new URL('site/', ROOT);
const PREVIEW_PATH = new URL('preview/index.html', ROOT);
const BUILD_PS1_PATH = new URL('scripts/build.ps1', ROOT);

// v2 硬性阈值（见 docs/requirements.md 第 3 节与 docs/decisions.md D3）：
// 单张 SVG <= 200 KB（204,800 字节），作品舱 <= 6 项，site/ 零打包纯原生未压缩源码 <= 56 KB
const MAX_SVG_BYTES = 200 * 1024;
const MAX_SITE_TOTAL_BYTES = 56 * 1024;
const MAX_LAB_ITEMS = 6;
const REQUIRED_SVGS = ['hero-wide.svg', 'hero-narrow.svg', 'bento-wide.svg', 'bento-narrow.svg'];
const REQUIRED_SITE_FILES = ['index.html', 'style.css', 'sphere.js'];
const PARTICLE_BUDGET = {
  'hero-wide.svg': { min: 10000, max: 20000, maxPaths: 450, cx: 648, cy: 248, radius: 176 },
  'hero-narrow.svg': { min: 4500, max: 10000, maxPaths: 400, cx: 210, cy: 166, radius: 102 },
};

// 同步拦截属性级与 <style> 块级外链（修复 v1 遗留的 CSS url(http...) 与 @import 盲区）；
// 注意 xmlns="http://www.w3.org/2000/svg" 与内部 <use href="#g0"/> 不含外链协议，不会被误伤
const FORBIDDEN_PATTERNS = [
  { name: '<script> 标签', regex: /<script\b/i },
  { name: '内联事件处理器 (on*=)', regex: /\bon[a-z]+\s*=/i },
  { name: 'javascript: 协议', regex: /javascript:/i },
  { name: '外部 http(s) 或协议相对资源链接', regex: /(?:href|xlink:href|src)\s*=\s*["']\s*(?:https?:|\/\/)/i },
  { name: 'CSS url() 外部网络资源引用', regex: /url\(\s*["']?\s*(?:https?:|\/\/)/i },
  { name: 'CSS @import 外部样式/字体引入', regex: /@import\b/i },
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

// 从 <style> 中解析粒子路径类的半线宽（用于全周期外沿包络校验），并核验关键 CSS 渲染规则是否落位在目标选择器内
function parseSphereCss(content) {
  const styleMatch = content.match(/<style>([\s\S]*?)<\/style>/i);
  const styleText = styleMatch ? styleMatch[1] : '';
  const hasDotRule =
    /#sphere-particles\s+path\s*\{[^}]*stroke-linecap\s*:\s*round/i.test(styleText) &&
    /#sphere-particles\s+path\s*\{[^}]*vector-effect\s*:\s*non-scaling-stroke/i.test(styleText);
  const hasOrigin = /transform-origin\s*:\s*0\s+0/i.test(styleText);
  const halfStrokes = {};
  for (const m of styleText.matchAll(/#sphere-particles\s+\.([a-z0-9_-]+)\s*\{[^}]*stroke-width\s*:\s*([0-9.]+)px/gi)) {
    halfStrokes[m[1]] = Number(m[2]) / 2;
  }
  return { hasDotRule, hasOrigin, halfStrokes };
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
  const stack = [{ cx: null, cy: null, sx: 1, sy: 1, ty: 0 }];
  let dotCount = 0;
  let pathCount = 0;
  let invalidPaths = 0;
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
      const tfMatch = tag.match(/\btransform="([^"]*)"/i);
      if (tfMatch) {
        const tf = tfMatch[1];
        const trMatch = tf.match(/translate\(\s*([+-]?[0-9.]+)\s+([+-]?[0-9.]+)\s*\)/i);
        if (trMatch) {
          const tx = Number(trMatch[1]);
          const ty = Number(trMatch[2]);
          if (next.cx === null) {
            next.cx = tx;
            next.cy = ty;
          } else {
            next.ty += ty;
          }
        }
        const scMatch = tf.match(/scale\(\s*([+-]?[0-9.]+)(?:\s+([+-]?[0-9.]+))?\s*\)/i);
        if (scMatch) {
          const sx = Number(scMatch[1]);
          const sy = scMatch[2] !== undefined ? Number(scMatch[2]) : sx;
          next.sx *= sx;
          next.sy *= sy;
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
    const clsMatch = tag.match(/\bclass="([^"]*)"/i);
    const halfStroke = clsMatch ? halfStrokes[clsMatch[1]] ?? 0 : 0;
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
        if (!validAnchor) {
          outOfBoundsCount++;
          continue;
        }
        const r = Math.hypot(px, pz);
        const a = (frame.sy * frame.sy - frame.sx * frame.sx) * r * r;
        const b = 2 * frame.sy * frame.sy * r * frame.ty;
        const c = frame.sx * frame.sx * r * r + frame.sy * frame.sy * frame.ty * frame.ty;
        const sOpt =
          Math.abs(a) <= 1e-12
            ? frame.ty >= 0
              ? 1
              : -1
            : Math.max(-1, Math.min(1, -b / (2 * a)));
        const maxCenter = Math.sqrt(Math.max(0, a * sOpt * sOpt + b * sOpt + c));
        const outer = maxCenter + halfStroke;
        if (outer > maxOuterDist) maxOuterDist = outer;
        if (outer > budget.radius) outOfBoundsCount++;
      }
    }
  }

  const allPathTags = (block.match(/<path\b/gi) || []).length;
  if (pathCount !== allPathTags) invalidPaths += Math.abs(allPathTags - pathCount);
  const legacyCircles = (block.match(/<circle\b/g) || []).length;
  return { dotCount, pathCount, invalidPaths, outOfBoundsCount, maxOuterDist, legacyCircles };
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

  // 缺少 xmlns 会导致浏览器与 GitHub <img> 拒绝渲染；缺少 viewBox 则无法响应 README width="100%" 自适应缩放
  if (!content.trim().startsWith('<svg ') || !content.trim().endsWith('</svg>')) {
    errors.push(`${fileName}: 缺少合法的 <svg>...</svg> 根结构`);
  }
  for (const attr of ['xmlns="http://www.w3.org/2000/svg"', 'viewBox=', 'width=', 'height=', 'role="img"', 'aria-label=']) {
    if (!content.includes(attr)) {
      errors.push(`${fileName}: 缺少必要属性 ${attr}`);
    }
  }

  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(content)) {
      errors.push(`${fileName}: 检测到禁止项「${rule.name}」`);
    }
  }

  // 验证离线字体转曲生效：必须存在矢量 <path> 轮廓，且禁止残留未转曲的 <text> 标签导致跨系统字体回退
  if (!/<path\b/i.test(content)) {
    errors.push(`${fileName}: 未检测到转曲后的 <path> 矢量轮廓`);
  }
  if (/<text\b/i.test(content)) {
    errors.push(`${fileName}: 检测到未转曲的 <text> 元素，违反离线字体转曲固化约定`);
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

    if (!/prefers-reduced-motion\s*:\s*reduce/i.test(content)) {
      errors.push(`${fileName}: 缺少 prefers-reduced-motion: reduce 减少动画暂停规则`);
    }
    const sphereCss = parseSphereCss(content);
    if (!sphereCss.hasDotRule) {
      errors.push(`${fileName}: #sphere-particles path 规则缺少 stroke-linecap:round 或 vector-effect:non-scaling-stroke`);
    }
    if (!sphereCss.hasOrigin) {
      errors.push(`${fileName}: <style> 缺少 transform-origin:0 0 旋转中心声明`);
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
  } else if (fileName.startsWith('bento-')) {
    const normalizedLabs = normalizeLabItems(cfg.labs?.items);
    const expectedBentoTokens = [
      cfg.perspective.index,
      cfg.perspective.title,
      cfg.labs.index,
      ...normalizedLabs.map((it) => it.title),
      ...normalizedLabs.map((it) => it.status),
    ];
    for (const token of expectedBentoTokens) {
      if (!titleText.includes(token) || !ariaText.includes(token)) {
        errors.push(`${fileName}: <title> 或 aria-label 缺少必需 Bento 语义文本「${token}」`);
      }
    }
  }

  return errors;
}

// 剥离纯注释文本以便对真实执行代码做关键字扫描（仅剥离整行 // 注释，保留字符串内的 https:// 协议头供外链拦截）
function stripCodeComments(jsText) {
  return jsText.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

async function verifySiteAndPreview(cfg, errors) {
  if (!existsSync(SITE_DIR)) {
    errors.push('site/ 全屏交互门户目录不存在');
    return 'site/ 缺失';
  }

  const entries = await readdir(SITE_DIR, { withFileTypes: true });
  const fileNames = entries.filter((e) => e.isFile()).map((e) => e.name);
  const subDirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);

  if (subDirs.length > 0) {
    errors.push(`site/ 包含未预期的子目录: ${subDirs.join(', ')}`);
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
    const info = await stat(new URL(req, SITE_DIR));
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

  const rawHtml = await readFile(new URL('index.html', SITE_DIR), 'utf8');
  const rawCss = await readFile(new URL('style.css', SITE_DIR), 'utf8');
  const rawJs = await readFile(new URL('sphere.js', SITE_DIR), 'utf8');

  const cleanHtml = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
  const cleanCss = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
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
    if (/https?:\/\//i.test(target.text) || /(?:href|src)\s*=\s*["']\s*\/\//i.test(target.text)) {
      errors.push(`${target.label}: 检测到禁止的外部 http(s):// 或远程 CDN 资源引用`);
    }
    if (/url\(\s*["']?\s*(?:https?:|\/\/)/i.test(target.text) || /@import\b/i.test(target.text)) {
      errors.push(`${target.label}: 检测到禁止的 CSS 外部 url() 或 @import 引入`);
    }
  }

  if (/<script\b[^>]*\btype\s*=\s*(?:["']module["']|module(?:\s|>|\/))/i.test(cleanHtml)) {
    errors.push('site/index.html: 禁止使用 <script type="module">，以免本地 file:// 双击打开触发跨域拦截');
  }
  if (!/<link\b[^>]*href=["']\.\/style\.css["']/i.test(cleanHtml)) {
    errors.push('site/index.html: 缺少 ./style.css 本地样式引用');
  }
  if (!/<script\b[^>]*\bdefer\b[^>]*src=["']\.\/sphere\.js["']/i.test(cleanHtml)) {
    errors.push('site/index.html: 缺少 <script defer src="./sphere.js"> 脚本引用');
  }

  for (const target of [
    { label: 'site/index.html', text: cleanHtml },
    { label: 'site/sphere.js', text: cleanJs },
  ]) {
    if (/\bfetch\s*\(|\bXMLHttpRequest\b|\bimport\s*\(/i.test(target.text)) {
      errors.push(`${target.label}: 禁止使用 fetch()/XMLHttpRequest/动态 import()，确保 file:// 本地双击零跨域运行`);
    }
    if (/\b(?:localStorage|sessionStorage)\b|document\.cookie\b/i.test(target.text)) {
      errors.push(`${target.label}: 检测到 localStorage/sessionStorage/Cookie 调用，违反不存储访客状态约定`);
    }
    if (/\b(?:gtag|fbq|_hmt|umami|plausible)\s*\(|navigator\.sendBeacon\b|google-analytics/i.test(target.text)) {
      errors.push(`${target.label}: 检测到第三方统计或追踪代码`);
    }
  }

  // 核验 site/ 与 data/config.json 的文案及配色同步一致性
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
  for (const cssToken of [cfg.palette.bgPure, cfg.palette.bgDeep, cfg.palette.accent, 'pointer-events: none']) {
    if (!cleanCss.toLowerCase().includes(cssToken.toLowerCase())) {
      errors.push(`site/style.css: 缺少关键色板或悬浮层穿透规则「${cssToken}」`);
    }
  }

  // 核验 WebGL2 双档粒子预算、指针事件、减少动画/后台休眠与 2D Canvas 自动回退契约
  const requiredJsContracts = [
    { token: '760', desc: '760px 粒子切档断点' },
    { token: '(pointer: coarse)', desc: '粗指针触屏轻载档判据' },
    { token: '448', desc: '桌面端 448×448 纹理尺寸' },
    { token: '200704', desc: '桌面端 200,704 粒子总数' },
    { token: '6144', desc: '桌面端 6,144 轮廓粒子数' },
    { token: '256', desc: '移动端 256×256 纹理尺寸' },
    { token: '65536', desc: '移动端 65,536 粒子总数' },
    { token: '2048', desc: '移动端 2,048 轮廓粒子数' },
    { token: 'webgl2', desc: '原生 WebGL2 上下文' },
    { token: 'EXT_color_buffer_float', desc: '浮点颜色缓冲扩展检测' },
    { token: 'FRAMEBUFFER_COMPLETE', desc: '浮点帧缓冲完整性校验' },
    { token: '#version 300 es', desc: 'GLSL ES 3.00 着色器' },
    { token: 'gl_VertexID', desc: 'gl_VertexID 零缓冲顶点生成' },
    { token: 'texelFetch', desc: 'texelFetch 精确纹素采样' },
    { token: 'pointerdown', desc: 'Pointer Events 按压监听' },
    { token: 'pointermove', desc: 'Pointer Events 移动监听' },
    { token: 'prefers-reduced-motion: reduce', desc: '减少动画单帧静态保护' },
    { token: 'document.hidden', desc: '标签页后台休眠保护' },
    { token: 'visibilitychange', desc: '标签页可见性切换监听' },
    { token: 'fallback', desc: '?fallback=canvas 参数解析' },
    { token: '2500', desc: '2D Canvas 2,500 颗粒子预算' },
    { token: "getContext('2d')", desc: '2D Canvas 自动回退渲染器' },
  ];
  for (const item of requiredJsContracts) {
    if (!cleanJs.includes(item.token)) {
      errors.push(`site/sphere.js: 缺少关键机制实现「${item.desc} (${item.token})」`);
    }
  }

  // 核验 preview/index.html 双模实景工作台完整性与免服务器双击兼容性
  if (!existsSync(PREVIEW_PATH)) {
    errors.push('preview/index.html 双模预览工作台不存在');
  } else {
    const rawPreview = await readFile(PREVIEW_PATH, 'utf8');
    const cleanPreview = rawPreview.replace(/<!--[\s\S]*?-->/g, '');

    for (const svg of REQUIRED_SVGS) {
      if (!cleanPreview.includes(`../assets/${svg}`)) {
        errors.push(`preview/index.html: 未完整关联正式产物 ../assets/${svg}`);
      }
    }
    if (!cleanPreview.includes('../site/index.html')) {
      errors.push('preview/index.html: 未关联本地交互门户 ../site/index.html');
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
      /(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/)/i.test(cleanPreview) ||
      /url\(\s*["']?\s*(?:https?:|\/\/)/i.test(cleanPreview) ||
      /@import\b/i.test(cleanPreview)
    ) {
      errors.push('preview/index.html: 检测到外部网络资源链接（本地预览工作台须保持 100% 离线自包含）');
    }
    if (/\b(?:localStorage|sessionStorage)\b|document\.cookie\b/i.test(cleanPreview)) {
      errors.push('preview/index.html: 禁止使用 localStorage/sessionStorage/Cookie');
    }
    if (/\b(?:gtag|fbq|_hmt|umami|plausible)\s*\(|navigator\.sendBeacon\b|google-analytics/i.test(cleanPreview)) {
      errors.push('preview/index.html: 检测到第三方统计或追踪代码');
    }

    const inlineEvents = [...cleanPreview.matchAll(/\bon[a-z]+\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1]).join('\n');
    if (/https?:\/\//i.test(inlineEvents)) {
      errors.push('preview/index.html: 内联事件属性中禁止硬编码外部 http(s):// 跳转');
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
  const ps1Buf = await readFile(BUILD_PS1_PATH);
  if (ps1Buf.length < 3 || ps1Buf[0] !== 0xef || ps1Buf[1] !== 0xbb || ps1Buf[2] !== 0xbf) {
    errors.push('scripts/build.ps1: 丢失 UTF-8 BOM (EF BB BF) 文件头，违反 Windows PowerShell 编码防乱码限制');
  }
  const ps1Text = ps1Buf.subarray(3).toString('utf8');
  if (!ps1Text.includes('\r\n') || /(?<!\r)\n/.test(ps1Text)) {
    errors.push('scripts/build.ps1: 检测到非 CRLF 裸换行符，违反 Windows PowerShell CRLF 编码限制');
  }
  if (!/Write-Host\s+["']BUILD_EXIT_CODE=\$exitCode["']/.test(ps1Text)) {
    errors.push('scripts/build.ps1: 缺少最后一行 BUILD_EXIT_CODE=$exitCode 输出契约');
  }

  return `site/ 3 个静态文件 (${(totalBytes / 1024).toFixed(2)} KB) 与 preview/ 双模工作台`;
}

async function main() {
  const errors = [];

  if (!existsSync(CONFIG_PATH)) {
    throw new Error('data/config.json 不存在');
  }
  if (!existsSync(ASSETS_DIR)) {
    throw new Error('assets/ 目录不存在，请先运行渲染脚本');
  }
  if (!existsSync(README_PATH)) {
    throw new Error('README.md 不存在，请先运行渲染脚本');
  }

  const cfg = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));

  // 作品舱数量硬上限保护（<= 6 项），防止过多展位破坏极简画廊节奏或撑爆单图体积
  if (Array.isArray(cfg.labs?.items) && cfg.labs.items.length > MAX_LAB_ITEMS) {
    errors.push(`data/config.json: labs.items 共 ${cfg.labs.items.length} 项，超过极简版面上限 ${MAX_LAB_ITEMS} 项，请精简`);
  }

  const files = (await readdir(ASSETS_DIR)).filter((f) => f.endsWith('.svg'));
  for (const required of REQUIRED_SVGS) {
    if (!files.includes(required)) {
      errors.push(`缺少必需产物文件: assets/${required}`);
    }
  }

  // 对 assets/ 内所有 .svg 全量校验，防止误残留旧版或临时违规文件
  for (const fileName of files) {
    const fileErrors = await verifySvgFile(new URL(fileName, ASSETS_DIR), fileName, cfg);
    errors.push(...fileErrors);
  }

  // 核验 README.md 双画幅 <picture> 响应式断点、全文件对齐及顶部 Hero 跳转门户超链接
  const readme = await readFile(README_PATH, 'utf8');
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
    if (!files.includes(ref)) {
      errors.push(`README.md 引用了不存在的文件: assets/${ref}`);
    }
  }
  // 按结构严格核验 README.md：两幅 <picture> 必须各自携带 max-width: 600px 断点，
  // 且 <a href="portalUrl"> 必须准确包裹上幅 Hero 而不误包下幅 Bento（见 docs/decisions.md D5）
  const pictureBlocks = [...readme.matchAll(/<picture\b[^>]*>[\s\S]*?<\/picture>/gi)].map((m) => m[0]);
  const heroPicture = pictureBlocks.find((b) => b.includes('hero-wide.svg') && b.includes('hero-narrow.svg'));
  const bentoPicture = pictureBlocks.find((b) => b.includes('bento-wide.svg') && b.includes('bento-narrow.svg'));

  if (!heroPicture || !heroPicture.includes('max-width: 600px')) {
    errors.push('README.md 缺少含 max-width: 600px 断点与 hero-wide/narrow.svg 的 Hero <picture> 结构');
  }
  if (!bentoPicture || !bentoPicture.includes('max-width: 600px')) {
    errors.push('README.md 缺少含 max-width: 600px 断点与 bento-wide/narrow.svg 的 Bento <picture> 结构');
  }

  const expectedHref = cfg.portalUrl ? escapeXmlAttr(cfg.portalUrl) : '';
  const anchorBlocks = [...readme.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)];
  const heroAnchor = anchorBlocks.find(
    (m) => m[1] === expectedHref && m[2].includes('hero-wide.svg') && m[2].includes('hero-narrow.svg')
  );
  if (!expectedHref || !heroAnchor) {
    errors.push(`README.md 缺少包裹 Hero <picture> 且指向 portalUrl (${cfg.portalUrl || '未配置'}) 的 <a> 超链接`);
  }
  const bentoWrappedInAnchor = anchorBlocks.some(
    (m) => m[2].includes('bento-wide.svg') || m[2].includes('bento-narrow.svg')
  );
  if (bentoWrappedInAnchor) {
    errors.push('README.md 违规将 Bento 画幅包裹在 <a> 超链接内（按 D5 约定仅 Hero 包裹门户链接）');
  }

  // 校验 site/ 全屏交互门户与 preview/index.html 双模预览工作台
  const siteSummary = await verifySiteAndPreview(cfg, errors);

  if (errors.length > 0) {
    console.error('校验失败：');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  // 打印 Hero 双端颗粒密度与 site/ 体积摘要，供构建验收直观核对
  const heroSummaries = [];
  for (const heroName of ['hero-wide.svg', 'hero-narrow.svg']) {
    const heroContent = await readFile(new URL(heroName, ASSETS_DIR), 'utf8');
    const stats = inspectSphereParticles(heroContent);
    if (stats) {
      heroSummaries.push(`${heroName}: ${stats.dotCount} 颗微粒 / ${stats.pathCount} 条 <path>`);
    }
  }

  console.log(
    `校验通过：共检查 ${files.length} 个 SVG 文件（${heroSummaries.join('；')}）及 ${siteSummary}，安全/体积/转曲/双端配置全部合规。`
  );
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
