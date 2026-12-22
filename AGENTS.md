# EtherealVoyage GitHub Profile 项目指导

## 1. 目标与意图（Why）
- 解决什么问题：推翻 v1 单张小卡片试验版，为 GitHub 账号 `EtherealVoyage` 打造双层联动的极简暗黑个人门面。在 `github.com/EtherealVoyage` 呈现整版多模块纯黑主页（自漫游 3D 发光粒子球主视觉 + 个人定位舱 + 代表作展舱 + 离线转曲固化设计字体），并在 `etherealvoyage.github.io` 配套全屏 20 万粒子随鼠标风吹互动的 WebGL2 星体门户，主页一键直达，零服务器费用、零定时任务开销。
- 项目基准：从零自写（3D 粒子球三层结构与鼠标风吹物理机制对标 `equaldcdn.com` 首屏 GPGPU 粒子模型，代码与视觉独立实现）。

## 2. 开局选定（2026-12-17 Warren 确认 v2 重构）
- 项目路线：从零自写（`data/config.json` 单一配置驱动本地离线 SVG 生成 + `site/` 原生 WebGL2 全屏交互静态页）
- 协作编排：单端分权（主对话分阶段负责实现与自测，每阶段收尾开全新零背景子代理做只读独立审查）
- 治理档位：完整档（`AGENTS.md` + `docs/requirements.md` + `docs/acceptance.md` + `docs/decisions.md` + `docs/progress.md`）

## 3. 构建、验证与环境（只调脚本，不手敲裸命令）
- 唯一构建与验证脚本：`pwsh -File scripts/build.ps1`（串联渲染与 SVG/静态页结构、禁区、体积自动校验，最后一行固定输出 `BUILD_EXIT_CODE=0` 并打印产物更新时间）
- 本地预览：浏览器直接双击打开 `preview/index.html`（双模工作台：对照 GitHub 整版深浅色/宽窄屏比例与全屏粒子交互页）或 `site/index.html`
- 专用工具路径：`.git/hooks/` 调用本机 Python 3.14（`C:\Users\Administrator\AppData\Local\Python\pythoncore-3.14-64\python.exe`，用于分支保护与文档字数检查，勿删改）

## 4. 护栏与询问边界（Guardrails）
- 绿灯连续推进：在 `feature/*` 分支内按当前获批阶段修改配置、渲染与校验脚本、交互页、预览页及文档，运行 `pwsh -File scripts/build.ps1`，更新 `docs/progress.md`，达到当前阶段完成标准并拿到客观证据后汇报；当次明确限定只做某一步时，做完指定动作即停。
- 红灯事前必问：变更页面文案、模块范围或交互可见边界；安装任何 npm 或系统依赖包（Phase 2 已获批安装 `opentype.js` 与 `@fontsource/inter`；后续新增或升级任何 npm 或系统依赖前仍须当次确认）；直接改动或合并 `main` 分支；执行任何 `git push` 或开启线上 GitHub Pages；删除用户文件。
- 禁区：生成的 GitHub 主页 SVG 不得包含 `<script>`、内联事件处理器或任何外部网络资源链接；`site/` 交互页不得引入第三方追踪代码或远程 CDN 脚本；不读取或复制真实用户个人数据目录；日志与文档中不写入任何令牌或凭据。
- 异常止损：同一技术问题连续尝试修改 3 次无进展时，停止改代码转为只读排查并向 Warren 说明卡点；视觉或交互手感连续 2 轮调参仍未达标时，停下重查成熟数学实现而非硬打补丁；审查子代理等辅助环节连续出错 2 次则记入 `docs/progress.md` 后改由主控自检。

## 5. 完成标准（Done）与代码约定
- 阶段完成标准：`pwsh -File scripts/build.ps1` 最后一行 `BUILD_EXIT_CODE=0` + 本阶段涉及产物时间已更新 + 阶段零背景子代理只读审查闭环 + `git diff` 自检无误伤 + `docs/progress.md` 已记录提交号并刷新交接段。
- 项目最终完成标准：完成完整档零背景接手测试并交付最终审查提示词，且仅当 Warren 亲手按 `docs/acceptance.md` 实测本地双端与线上实景确认后，方可标为“已实测通过”。
- 代码与备注：保持函数短小直白，不做单次使用的过度抽象；使用中文编写备注，只写“为什么这样做、隐含前提与防踩坑限制”，不复述代码字面动作；保持既有 UTF-8 编码与换行符格式。

## 6. 文档按需索引（够用就停，不默认全读）
- 接续进度、四阶段路线图与跨对话交接：`docs/progress.md`
- 需求意图、双端整体效果规格与明确不做：`docs/requirements.md`
- Warren 亲手实测打勾清单：`docs/acceptance.md`
- 技术方案决定（含原因）与历史禁区档案：`docs/decisions.md`
