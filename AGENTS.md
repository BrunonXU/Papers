# Papers 维护与用户偏好约定

本仓库（`https://github.com/BrunonXU/Papers.git`）为独立中文论文阅读站，与 Why&How 解耦；Why&How 的「论文译文」Tab 仅保留分类列表作为外键入口，点击跳转到本仓库的 GitHub Pages 地址（`https://brunonxu.github.io/Papers/`）。

## 已确认的用户偏好（2026-12-04）

- **保留 `arxiv2zh` skill**：仍按 `projects/arxiv2zh/SKILL.md` 执行源码直译（默认细下划线英文关键术语 + 中文译名）并产出中文 PDF，归档在 `projects/papers/`。
- **阅读页风格（不参考 Why&How 风格）**：遵循 **arXiv 官方 HTML 风格**，桌面端优先，注重可阅读性与功能性。
- **只展示中文正文**：网页不嵌入慢速中英文 PDF 切换、不显示浏览器原生 PDF 左侧黑色缩略图栏；提供轻量压缩版中文 PDF 下载与 `arXiv ↗` 外链即可。
- **精简按钮**：不放「翻译记录」视图，不放「复制链接」按钮。
- **导航与笔记**：左侧使用 HTML 章节/小节/段落跳转目录（可折叠）；支持划词高亮与选中做笔记，笔记显示在右侧可收缩列表，展开时通过网格重排确保正文绝不被遮挡。
- **按类别组织**：首页与 Why&How 外键入口均保留分类论文列表，默认分类体系包含 `VLA`、`Harness`、`WAM`、`推理工程技巧`、`训练`（单篇论文可属多个类别，后续可按需扩展）。
- **低负载原则**：网页使用轻量 HTML + 压缩 WebP 懒加载插图 + 本地化 KaTeX，PDF 经 Ghostscript 压缩至数 MB 内，避免大体积无缓存缓冲。
