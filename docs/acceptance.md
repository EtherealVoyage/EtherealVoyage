# 实测验收清单（EtherealVoyage v2 双层联动重构）

说明：本表供 Warren 在阶段 2~3 本地交付及阶段 4 线上发布后亲手逐项实测打勾。进度账本（`docs/progress.md`）中的“已实测通过”状态仅在 Warren 亲手确认对应项后方可标记。

| 编号 | 验收项 | 具体操作 | 预期可见结果 |
| --- | --- | --- | --- |
| A1 | GitHub 主页整版体量与模块结构 | 双击打开 `preview/index.html`，默认停留在“GitHub 主页实景模拟”桌面宽版（`900px`）视图 | 画面参照真实 GitHub 左侧头像栏比例完整呈现上下两幅纯黑圆角画幅（上幅 `900×500` 3D 粒子球主视觉 + 下幅 `900×380` 个人定位舱与代表作展舱），视觉充实饱满，彻底消除 v1 单张矮卡片的局促感 |
| A2 | 主页 3D 粒子球自漫游质感 | 在 `preview/index.html` 持续观察上幅 Hero SVG 粒子球 15 秒以上 | 纯黑深空底色上悬浮立体球形点阵，边缘具有明显的高光轮廓环与柔和星云辉光，内部星尘粒子沿球面持续平滑漫游流转，无折角跳变、无行间撕裂或掉帧卡顿 |
| A3 | 固化设计字体与英文文案准确 | 在 `preview/index.html` 放大核对两幅 SVG 中的所有文字 | 署名 `EtherealVoyage`、非居中格言 `The privilege of a lifetime is to become who you truly are.`（无哲学家落款）、入口胶囊标、`01 / PERSPECTIVE` 与 `02 / SELECTED LABS`（含 `LIVE ↗` 与 `STANDBY` 双舱）拼写准确；字形均为锐利的矢量转曲轮廓，无系统默认字体退化或边缘裁切 |
| A4 | GitHub 深/浅背景与手机窄屏适配 | 在 `preview/index.html` 依次点击“GitHub 深色页 / 浅色页”及“桌面宽版 (900px) / 手机窄版 (420px)”切换按钮 | 深浅两种页面底色下卡片均维持深黑质感且细描边清晰自然；切至手机窄版后自动加载 `hero-narrow.svg` 与纵向叠放的 `bento-narrow.svg`，所有文字与粒子球排布舒展、零重叠溢出 |
| A5 | 全屏门户 20 万粒子静置与鼠标风吹手感 | 在 `preview/index.html` 切至“全屏交互门户”标签页（或直接双击打开 `site/index.html`），先松开鼠标静置 5 秒，再挥动鼠标及按住左键划过球体 | 双击本地文件无需开服务器即可秒开纯黑全屏 3D 粒子球；静置时球壳与发光边缘环粒子柔和自漫游；鼠标划过时粒子如被风吹拂般顺风散开、轻微外扬旋动并拉出细腻光丝，按住左键吹散力道更强，停手后平滑回弹归位，手感自然跟手 |
| A6 | 交互门户窄屏降级与后台休眠保护 | 将交互页窗口缩窄至 `<= 760px` 观察流畅度与悬浮排版，再切换到其他浏览器标签页等待数秒后切回 | 窄窗口下自动切换至轻载粒子档位且标题按钮不溢出；切回标签页时粒子球平稳接续漫游，无瞬间炸开或浏览器风扇持续满载狂转 |
| A7 | 唯一脚本构建与安全体积硬校验 | 在终端运行 `pwsh -File scripts/build.ps1` | 脚本无报错，清晰打印 4 张正式 SVG（`hero-wide/narrow.svg`、`bento-wide/narrow.svg`）的最新修改时间与体积（每张均 `<= 200 KB`），校验零 `<script>`、零外链、`README.md` 与 `site/` 资源全部对齐，最后一行输出 `BUILD_EXIT_CODE=0`。注：`scripts/build.ps1` 每次会重写自动生成产物（`assets/*.svg`、`site/index.html`、`site/style.css` 标记块），而 `site/sphere.js`、`preview/index.html` 仅在变更或非 CRLF 时才更新修改时间，属幂等预期行为 |
| A8 | 线上双端发布与一键跳转闭环（授权推送后） | 用电脑和手机真实访问 `https://github.com/EtherealVoyage`，点击顶部粒子球主视觉（以及左侧资料栏官网链接），再从交互页点底部按钮返回 | GitHub 主页两幅动态纯黑 SVG 秒开无裂图；点击顶部粒子球直接进入 `etherealvoyage.github.io` 全屏鼠标交互粒子球网页，底部按钮可顺畅跳回 GitHub 主页，全链路闭环 |
