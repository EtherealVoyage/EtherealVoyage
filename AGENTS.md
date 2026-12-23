# EtherealVoyage GitHub Profile 项目指导

## 1. 目标与意图（Why）
- 解决什么问题：在 v2 双层联动架构基础上完成 v3 主页无框深空精装——废除低信息密度且将原生置顶仓库挤出首屏的 Bento 画幅及一切附加装饰底条，在 `github.com/EtherealVoyage` 呈现一图到底的 `900×420`（窄屏 `420×380`）深色无框融底全画幅深空天体主视觉（自漫游 3D 发光粒子球 + 跨画幅星轨流光微星 + 呼吸星野 + 离线转曲固化设计字体），下方空间直接交还 GitHub 原生 `Pinned` 仓库；原样保留 `etherealvoyage.github.io` 全屏 20 万粒子随鼠标风吹互动的 WebGL2 星体门户，并离线生成本地候选星核头像，零服务器费用、零定时任务开销。
- 项目基准：从零自写（3D 粒子球三层结构与鼠标风吹物理机制对标 `equaldcdn.com` 首屏 GPGPU 粒子模型，代码与视觉独立实现）。

## 2. 开局与迭代选定（2026-12-17 v2 重构 / 2026-12-22 Warren 确认 v3 精装）
- 项目路线：从零自写（`data/config.json` 单一配置驱动本地离线生成 4 张深浅宽窄双态 Hero SVG、本地候选头像 PNG 与 `README.md` + `site/` 原生 WebGL2 全屏交互静态页）
- 协作编排：单端分权（主对话分阶段负责实现与自测，每阶段收尾开全新零背景子代理做只读独立审查）
- 治理档位：完整档（`AGENTS.md` + `docs/requirements.md` + `docs/acceptance.md` + `docs/decisions.md` + `docs/progress.md`）

## 3. 构建、验证与环境（只调脚本，不手敲裸命令）
- 唯一构建与验证脚本：`pwsh -File scripts/build.ps1`（须保留 UTF-8 with BOM 与纯 CRLF；依赖 Node ESM/`node:zlib` 与 `npm ci` 安装的本地 `devDependencies`；串联渲染与校验，末尾固定输出 `BUILD_EXIT_CODE=0` 并打印产物更新时间）。渲染写入范围：`scripts/render.mjs` 清空重建 `assets/`、重写 `README.md` 与 `preview/avatar-candidate.png`、同步 `site/index.html` 与 `site/style.css` 的 `CONFIG_*` 锚点块（勿删锚点），`site/sphere.js` 与 `preview/index.html` 仅非 CRLF 时重写换行；`scripts/verify.mjs` 亦导出 `verifyProject` 供临时目录负例测试。
- 本地预览：浏览器直接双击打开 `preview/index.html`（强依赖同仓相对路径，勿单独拷出；双模工作台对照深浅色/宽窄屏无框主视觉、配套头像开关、原生 `Pinned` 首屏比例与全屏粒子交互页）或 `site/index.html`。
- 专用工具与 Git 钩子：`scripts/hooks/{pre-commit,pre-push}.py` 需接入未跟踪的 `.git/hooks/` 并调用本机 Python 3.14（`C:\Users\Administrator\AppData\Local\Python\pythoncore-3.14-64\python.exe`）生效；`pre-commit` 禁止主分支提交并检查字符上限（`AGENTS.md <= 4000`、`docs/progress.md <= 5000`、`docs/decisions.md <= 8000`，按 CRLF 折 `\n` 计）；`pre-push` 默认拦截推送，获当次授权后设 `ALLOW_PROFILE_PUSH=1` 单次放行。

## 4. 护栏与询问边界（Guardrails）
- 绿灯连续推进：在 `feature/*` 分支内按当前获批阶段修改配置、渲染与校验脚本、预览页及文档，运行 `pwsh -File scripts/build.ps1`，更新 `docs/progress.md`，达到当前阶段完成标准并拿到客观证据后汇报；当次明确限定只做某一步时，做完指定动作即停。
- 红灯事前必问：变更页面文案、模块范围或交互可见边界；安装或升级任何 npm 或系统依赖包（v2 已获批安装 `opentype.js` 与 `@fontsource/inter`，v3 零新增依赖）；改动 `site/sphere.js` 既有交互核心；直接改动或合并 `main` 分支；执行任何 `git push`、上传替换线上账号头像或修改线上 GitHub Pages；删除用户文件。
- 禁区：生成的 GitHub 主页 SVG 不得包含 `<script>`、未转曲 `<text>`、内联事件处理器或任何外部网络资源链接；`site/` 与 `preview/` 不得引入第三方追踪代码、远程 CDN 脚本或访客本地存储；不读取或复制真实用户个人数据目录；日志与文档中不写入任何令牌或凭据。
- 异常止损：同一技术问题连续尝试修改 3 次无进展时，停止改代码转为只读排查并向 Warren 说明卡点；视觉或交互手感连续 2 轮调参仍未达标时，停下重查成熟数学实现而非硬打补丁；审查子代理等辅助环节连续出错 2 次则记入 `docs/progress.md` 后改由主控自检。

## 5. 完成标准（Done）与代码约定
- 阶段完成标准：`pwsh -File scripts/build.ps1` 最后一行 `BUILD_EXIT_CODE=0` + 本阶段涉及产物时间已更新 + 阶段零背景子代理只读审查闭环 + `git diff` 自检无误伤 + `docs/progress.md` 已记录提交号并刷新交接段。
- 项目最终完成标准：完成完整档零背景接手测试并交付最终审查提示词，且仅当 Warren 亲手按 `docs/acceptance.md` 实测确认后，方可标为“已实测通过”。
- 代码与备注：保持函数短小直白，不做单次使用的过度抽象；使用中文编写备注，只写“为什么这样做、隐含前提与防踩坑限制”，不复述代码字面动作；保持既有 UTF-8 编码与 CRLF 换行符格式。

## 6. 文档按需索引（够用就停，不默认全读）
- 接续进度、四阶段路线图与跨对话交接：`docs/progress.md`
- 需求意图、双端整体效果规格与明确不做：`docs/requirements.md`
- Warren 亲手实测打勾清单：`docs/acceptance.md`
- 技术方案决定（含原因）与历史禁区档案：`docs/decisions.md`
