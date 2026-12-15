# EtherealVoyage GitHub Profile 项目指导

## 1. 目标与意图（Why）
- 解决什么问题：为 GitHub 账号 `EtherealVoyage` 打造一个极简、高级、有留白、带克制点阵微动效的个人主页门面，避免徽章堆砌与第三方服务裂图，并预留未来接入作品展示的配置扩展位。
- 项目基准：从零自写（参考配置驱动生成本地 SVG 的架构思路，代码与视觉完全原创），零定时任务、零服务器费用。

## 2. 开局选定（2026-12-15 Warren 确认）
- 项目路线：从零自写轻量配置 + 本地 Node.js SVG 渲染脚本
- 协作编排：单端分权（主对话负责实现与自测，阶段收尾开全新零背景子代理做只读独立审查）
- 治理档位：轻量档（`AGENTS.md` + `docs/requirements.md` + `docs/progress.md`）

## 3. 构建、验证与环境（只调脚本，不手敲裸命令）
- 唯一渲染与验证脚本：`pwsh -File scripts/build.ps1`（执行渲染、SVG 结构/禁区/体积自动校验，最后一行输出 `BUILD_EXIT_CODE=0`）
- 本地预览：打开 `preview/index.html` 在浏览器中同时对照 GitHub 深色与浅色背景及宽/窄屏效果
- 运行依赖：本机已有 Node.js（`v24.13.1`）、Git（`2.53.0`）、PowerShell 7（`pwsh`）、Python 3.14（仅用于 Git 钩子脚本，路径 `C:\Users\Administrator\AppData\Local\Python\pythoncore-3.14-64\python.exe`）

## 4. 护栏与询问边界（Guardrails）
- 绿灯连续推进：在 `feature/*` 分支内修改配置、渲染脚本、预览页，运行 `scripts/build.ps1`，更新 `docs/progress.md`，批准阶段开工后连续做到产出客观验收证据再汇报。
- 红灯事前必问：变更页面文案/视觉边界/模块增减、安装任何 npm 或系统依赖包、直接改动 `main` 分支、执行任何 `git push` 或对外上传、删除用户文件。
- 禁区：生成的 SVG 不得包含 `<script>` 或外部网络资源链接（GitHub 会剥离或导致裂图）；不读取或复制真实用户个人数据目录；文档与日志中不写入任何令牌或凭据。
- 异常止损：同一技术问题连续尝试修改 3 次无进展时停下转为只读排查并向 Warren 说明卡点；审查子代理等辅助环节连续出错 2 次则记入 `docs/progress.md` 后降级为主控自检。

## 5. 完成标准（Done）与代码约定
- 阶段完成标准：`scripts/build.ps1` 最后一行 `BUILD_EXIT_CODE=0` + 产物文件时间已更新 + `git diff` 自检无误伤 + `docs/progress.md` 已更新对应提交号。
- 项目最终完成标准：仅当 Warren 亲手在浏览器预览及 GitHub 主页按验收清单实测确认后，方可标为“已实测通过”。
- 代码与备注：保持朴素直白、无过度抽象；使用中文编写备注，只解释“为什么这样做及隐含限制”，不复述字面动作；保持 UTF-8 编码与既有换行符。

## 6. 文档按需索引（够用就停，不默认全读）
- 需求、边界、明确不做与验收清单：`docs/requirements.md`
- 进度账本、关键技术决定、踩坑记录与交接段：`docs/progress.md`
