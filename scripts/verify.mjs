// 自动化校验脚本：拦截会被 GitHub 沙箱剥离的脚本、外链（含 <style> 内联外链）、超限大文件、粒子越界及 README 断链
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { normalizeLabItems } from './render.mjs';

// 基于脚本自身 URL 逆推仓库根目录（前提：位于 scripts/ 下），避免从非根目录执行时定位偏差
const ROOT = new URL('..', import.meta.url);
const CONFIG_PATH = new URL('data/config.json', ROOT);
const ASSETS_DIR = new URL('assets/', ROOT);
const README_PATH = new URL('README.md', ROOT);

// v2 硬性阈值（见 docs/requirements.md 第 3 节）：单文件 <= 200 KB（204,800 字节），作品舱 <= 6 项；
// Hero 粒子球采用 <path> 零长度圆头线段打包，同时校验微粒总数区间与 <path> 节点上限以兼顾视觉密度与渲染流畅度
const MAX_SVG_BYTES = 200 * 1024;
const MAX_LAB_ITEMS = 6;
const REQUIRED_SVGS = ['hero-wide.svg', 'hero-narrow.svg', 'bento-wide.svg', 'bento-narrow.svg'];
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

  if (errors.length > 0) {
    console.error('校验失败：');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  // 打印 Hero 双端颗粒密度与路径层摘要，供构建验收直观核对
  const heroSummaries = [];
  for (const heroName of ['hero-wide.svg', 'hero-narrow.svg']) {
    const heroContent = await readFile(new URL(heroName, ASSETS_DIR), 'utf8');
    const stats = inspectSphereParticles(heroContent);
    if (stats) {
      heroSummaries.push(`${heroName}: ${stats.dotCount} 颗微粒 / ${stats.pathCount} 条 <path>`);
    }
  }

  console.log(
    `校验通过：共检查 ${files.length} 个 SVG 文件（${heroSummaries.join('；')}），安全/体积/粒子数/转曲与 README 链接全部合规。`
  );
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
