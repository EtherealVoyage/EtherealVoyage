// 自动化校验脚本：在推送前兜底拦截会被 GitHub 沙箱剥离的脚本、外链裂图、超限大文件及 README 断链
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
// 历史遗留的未用导入（已记入 docs/progress.md 第 3 节 P2 清理项）；v1 整改期保持零代码逻辑变动，留待 v2 顺手移除
import { join } from 'node:path';

// 基于脚本自身 URL 逆推仓库根目录（前提：位于 scripts/ 下），避免从非根目录直接执行时找错资产目录
const ROOT = new URL('..', import.meta.url);
const ASSETS_DIR = new URL('assets/', ROOT);
const README_PATH = new URL('README.md', ROOT);

// 单文件上限 150 KB：兼顾 GitHub 首页加载速度并防止点阵过密或内联样式失控膨胀（当前定稿宽版约 81 KB、窄版约 49 KB）
const MAX_SVG_BYTES = 150 * 1024;
// 显式核验桌面宽版与手机窄版双产物同时在场，防止只遍历目录内现有文件时漏报某一端被意外跳过
const REQUIRED_SVGS = ['hero-wide.svg', 'hero-narrow.svg'];

// GitHub 渲染 README 中的 SVG 时会剥离脚本与交互事件，外部网络资源则会触发代理失败或裂图，因此一并禁止；
// 已知限制（已记入 docs/progress.md 第 3 节）：下方正则当前只拦截属性级的 http(s)://，尚未覆盖 <style> 块内可能出现的 url(http...)，v2 需补齐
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

  // 缺少 xmlns 会导致浏览器与 GitHub <img> 拒绝把它当成 SVG 图像渲染；缺少 viewBox 则无法响应 README 的 width="100%" 自适应缩放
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

  // 关键文案防丢失兜底：此处硬编码了定稿署名与 Slogan 前缀（未动态读取 data/config.json），v2 若改文案须同步修改这里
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

  // 对 assets/ 内所有 .svg 一视同仁全量校验（而非只查主产物），避免开启临时多变体时夹带超限或违规文件
  for (const fileName of files) {
    const fileErrors = await verifySvgFile(new URL(fileName, ASSETS_DIR), fileName);
    errors.push(...fileErrors);
  }

  // 防止改名或清理小样后 README 仍指向失效路径导致线上裂图（正则前提：SVG 均平铺在 assets/ 下且文件名不含空格）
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
