# 进度账本与跨对话交接（EtherealVoyage v3 无框深空精装）

## 1. v3 四阶段施工总路线图

| 阶段 | 阶段目标与交付范围 | 当前状态 | 客观证据（提交号 / 验证结果） |
| --- | --- | --- | --- |
| Phase 1 | 完整档建档与独立方案审查：将打样分支重命名为 `feature/v3-celestial-hero`，归档压缩 v2 流水并同步更新 `AGENTS.md` 与 `docs/` 四份文档（守住 `pre-commit` 字符阈值），完成零背景子代理独立方案审查并提交文档基线 | 已自测 | `cea2f61`；五份治理文档已同步且 `pre-commit` 字符与 CRLF 自检通过；零背景独立方案审查（`8f52cd0d`，3高/5中/3低）全部核实并转入 Phase 2 逐条落实 |
| Phase 2 | 代码收口、构建校验与阶段零背景审查 | 已自测 | `74b7426` + 审查修复 `e1e116e`；独立只读审查（`3fd5dc7e`，0高/2中/3低）闭环，`build.ps1` `BUILD_EXIT_CODE=0`，13 组临时目录负例/契约自测（未入库）全过，`site/` 零改动 |
| Phase 3 | 完整档零背景接手测试与最终审查提示词交付 | 已自测 | 接手测试（`128e1340`）闭环，已补齐 `AGENTS.md` / `docs/decisions.md` 文档盲区并刷新本账本，标准化只读终审提示词已随回复交付 |
| Phase 4 | Warren 亲手实测验收与授权上线 | 未做 | 停在此处待 Warren 双击 `preview/index.html` 按 `docs/acceptance.md` 实测（及可选异构终审），获另行授权后合入 `main` 并推送 |

## 2. 实测验收项状态（对应 `docs/acceptance.md`）
（严格使用五档受控状态：`未做 / 进行中 / 已自测 / 已实测通过 / 有问题`；`已实测通过` 仅由 Warren 亲手实测确认后标记）

| 编号 | 验收项简称 | 当前状态 | 客观证据（提交号 / 校验结果） |
| --- | --- | --- | --- |
| A1 | 一图到底无框版面与原生 Pinned 首屏比例 | 已自测 | `74b7426` / `e1e116e`；移除 `bento/crest/pulsar`，唯一 `<picture>` + 下方 `Pinned` 模拟（右栏 `942px` 精确 `900px` 内宽） |
| A2 | 3D 粒子球自漫游与全画幅深空天体场质感 | 已自测 | `74b7426` / `e1e116e`；宽 `16,716` 颗/`357` path、窄 `5,937` 颗/`282` path 零越界；前后星轨、24 步巡航与 3 组呼吸星野及减少动画全覆盖 |
| A3 | 固化设计字体与极简英文文案准确 | 已自测 | `74b7426`；`opentype.js` 离线转曲零 `<text>`、零重复 `id`，`<title>`/`aria-label`/`alt` 全量对齐 |
| A4 | 深浅双态破框、手机窄屏与配套头像开关 | 已自测 | `74b7426` / `e1e116e`；四态 `hero-*.svg` 与 `preview/avatar-candidate.png`（`512×512` RGB，`155.28 KB`，zlib 解压校验通过） |
| A5 | 全屏门户 20 万粒子静置与鼠标风吹手感 | 已自测 | v2 `1fc579a` + `e1e116e` 校验 `git diff site/` 为空（`52.19 KB <= 56 KB`），`site/sphere.js` 一字未改 |
| A6 | 交互门户窄屏降级与后台休眠保护 | 已自测 | v2 `1fc579a` + `e1e116e` 校验 `760px` 切档、`document.hidden` 休眠与 `?fallback=canvas` 无损 |
| A7 | 唯一脚本构建与安全体积硬校验 | 已自测 | `e1e116e`；`build.ps1` 打印全部产物（宽 `185.46/184.26 KB`、窄 `94.37/93.17 KB` 均 `<= 200 KB`），`BUILD_EXIT_CODE=0`，13 组临时目录负例全过 |
| A8 | 线上双端发布与一键跳转闭环 | 未做 | 待 Warren 本地实测通过并当次明确授权后执行 |

## 3. 历史基线归档摘要
- **v1 试验版封存基线（2026-12-15）**：单张 `900×340` 海浪小卡片试验版封存于 `feature/initial-profile` 分支 `dc3ffcb`（旧线上基线 `1288453`）；历史证伪禁令保留于 `docs/decisions.md` 第 2 节。
- **v2 双层联动重构结项基线（2026-12-17 ~ 2026-12-22）**：完成 `opentype.js` 离线转曲与万级 `h0` 微粒 3D 球主页（`47dcc53`、`d549fd0`）、`site/` 原生 WebGL2 `200,704` 粒子门户（`1fc579a`，`52.19 KB <= 56 KB`）及校验加固（`69ea5a9`、`2a76554`）；2026-12-22 Warren 亲手实测通过 v2 A1~A8 并授权上线，`EtherealVoyage/EtherealVoyage` `main` 停在 `8928612`（结项账本 `feature/v2-overhaul` `d5c430c`），`EtherealVoyage/EtherealVoyage.github.io` 停在 `911196d`（Pages `built` + HTTPS）。
- **v3 启动背景（2026-12-22）**：针对线上 Bento 下幅挤压原生 `Pinned` 首屏及 Hero 灰框黑底割裂感，Warren 看样拍板启动 v3 无框深空精装（一图到底四态 Hero + 全画幅天体场 + 离线候选头像，`site/sphere.js` 与粒子球核心不动）。

## 4. 交接段（供新对话或下一阶段直接接手）
- **当前目标**：v3 Phase 1~3 已全部完成并本地提交；现停在 Phase 4 等待 Warren 双击 `preview/index.html` 对照 `docs/acceptance.md` 手测 A1~A7（可选先用终审提示词做异构强模型独立终审），仅获当次另行授权后方可执行合并 `main` 与推送 `EtherealVoyage/EtherealVoyage`。
- **已验证成果**：
  1. **Phase 1（`cea2f61`）**：五份完整档治理文档建立并通过零背景方案审查（`8f52cd0d`）。
  2. **Phase 2（`74b7426` + 修复 `e1e116e`）**：完成四态无框 Hero SVG、`preview/avatar-candidate.png` 与 `preview/index.html` 收口（移除 `bento/crest/pulsar`）；零背景代码审查（`3fd5dc7e`，0高/2中/3低）全部闭环：`verify.mjs` 补齐子组 `tx!=0`/非白名单 `transform` 拦截、抛物线极值修正、`kf_o* >= 24` 步采样、图层顺序与遮罩归零 stop、SVG `data:`/`<image>`、PNG `IHDR` 压缩字段与 `zlib.inflateSync` 像素长度、`README.md` 图片唯一性；`render.mjs` 移除窄版未引用 `ivoryHalo`；修正 `preview/index.html` 右栏 `942px` 与 4 处旧注释。`pwsh -File scripts/build.ps1` 返回 `BUILD_EXIT_CODE=0` 且 13 组临时目录负例（未入库）全过，`site/` 零改动。
  3. **Phase 3**：零背景接手测试（`128e1340`）三项全答对，已将查出的构建副作用/锚点保护、钩子接入与阈值、`accentWarm` 归属、Inter v4 版本说明及双仓部署细则补入 `AGENTS.md` 与 `docs/decisions.md`；已向 Warren 交付标准化只读最终审查提示词。
- **未完成项（Phase 4，等待 Warren）**：
  1. 可选：将回复中的只读终审提示词发给任意强模型做独立交叉终审；
  2. 双击 `preview/index.html` 按 `docs/acceptance.md` 实测 A1~A7，确认后再标 `已实测通过` 并按需另行授权上线（v3 未改 `site/`，无需重推 `.github.io` 仓）。
- **现场状态**：分支 `feature/v3-celestial-hero`（起点 `d5c430c`，Phase 1 `cea2f61`，Phase 2 `74b7426`/`e1e116e`，Phase 3 文档收口提交见 `git log -1`；`main`/`origin/main` 停在 `8928612` 未触碰，零 `git push`）；工作区干净，0 活跃子代理、0 后台任务。
- **红线**：未经 Warren 实测确认不得标 `已实测通过`；未经当次另行授权不得改动/合并 `main`、执行 `git push`、新装依赖或替换线上头像。
