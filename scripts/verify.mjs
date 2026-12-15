// 自动化校验脚本：核验生成的 SVG 是否满足 GitHub 安全规范、体积上限与 README 路径一致性
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url);
const ASSETS_DIR = new URL('assets/', ROOT);
const README_PATH = new URL('README.md', ROOT);

// 集中配置校验阈值：单文件控制在 150KB 以内确保 GitHub 页面秒开不卡顿
const MAX_SVG_BYTES = 150 * 1024;
const REQUIRED_SVGS = ['hero-wide.svg', 'hero-narrow.svg'];

// GitHub README 渲染 SVG 时会剥离脚本，外部链接则存在裂图风险，因此一并禁止
const FORBIDDEN_PATTERNS = [
  { name: '<script> 标签', regex: /<script\b/i },
  { name: '内联事件处理器 (on*=)', regex: /\bon[a-z]+\s*=/i },
  { name: 'javascript: 协议', regex: /javascript:/i },
  { name: '非命名空间外部 http(s) 链接', regex: /(?:href|xlink:href|src)\s*=\s*["']https?:\/\//i },
];

async function verifySvgFile(filePath, fileName) {
  const errors = [];
  const info = await stat(filePath);
  const content = await readFile(filePath, 'utf8');

  if (info.size === 0) {
    errors.push(`${fileName}: 文件为空`);
  }
  if (info.size > MAX_SVG_BYTES) {
    errors.push(`${fileName}: 体积 ${(info.size / 1024).toFixed(1)} KB 超过上限 ${MAX_SVG_BYTES / 1024} KB`);
  }

  // 基础 SVG 根标签与尺寸属性完整性检查
  if (!content.trim().startsWith('<svg ') || !content.trim().endsWith('</svg>')) {
    errors.push(`${fileName}: 缺少合法的 <svg>...</svg> 根结构`);
  }
  for (const attr of ['xmlns="http://www.w3.org/2000/svg"', 'viewBox=', 'width=', 'height=']) {
    if (!content.includes(attr)) {
      errors.push(`${fileName}: 缺少必要属性 ${attr}`);
    }
  }

  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(content)) {
      errors.push(`${fileName}: 检测到禁止项「${rule.name}」`);
    }
  }

  // 确认至少包含关键文案，避免渲染脚本意外把文字画丢
  if (!content.includes('EtherealVoyage')) {
    errors.push(`${fileName}: 未检测到署名 EtherealVoyage`);
  }
  if (!content.includes('The privilege of a lifetime')) {
    errors.push(`${fileName}: 未检测到 Slogan 文本`);
  }

  return errors;
}

async function main() {
  const errors = [];

  if (!existsSync(ASSETS_DIR)) {
    throw new Error('assets/ 目录不存在，请先运行渲染脚本');
  }
  if (!existsSync(README_PATH)) {
    throw new Error('README.md 不存在，请先运行渲染脚本');
  }

  const files = (await readdir(ASSETS_DIR)).filter((f) => f.endsWith('.svg'));
  for (const required of REQUIRED_SVGS) {
    if (!files.includes(required)) {
      errors.push(`缺少必需产物文件: assets/${required}`);
    }
  }

  for (const fileName of files) {
    const fileErrors = await verifySvgFile(new URL(fileName, ASSETS_DIR), fileName);
    errors.push(...fileErrors);
  }

  // 核对 README.md 中引用的所有 assets/*.svg 是否都真实存在
  const readme = await readFile(README_PATH, 'utf8');
  const refs = [...readme.matchAll(/assets\/([a-zA-Z0-9._-]+\.svg)/g)].map((m) => m[1]);
  if (refs.length === 0) {
    errors.push('README.md 未引用任何 assets/*.svg 文件');
  }
  for (const ref of refs) {
    if (!files.includes(ref)) {
      errors.push(`README.md 引用了不存在的文件: assets/${ref}`);
    }
  }

  if (errors.length > 0) {
    console.error('校验失败：');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(`校验通过：共检查 ${files.length} 个 SVG 文件，README 引用全部对齐。`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
