# Papers · 中文论文阅读库（GitHub Pages）

这是一个独立于 Why&How 的轻量静态中文论文阅读库，托管于 GitHub Pages（`https://brunonxu.github.io/Papers/`）。页面采用 **arXiv 官方 HTML 风格**设计，按研究领域分类索引（`VLA`、`Harness`、`WAM`、`推理工程技巧`、`训练` 等），并将 `arxiv2zh` 产出的中文 LaTeX 译稿编译为极速网页阅读版。

```mermaid
flowchart LR
    A[arxiv2zh 源码直译] --> B[scripts/tex2arxivhtml.py]
    B --> C[arXiv HTML 风格阅读页 + WebP 懒加载]
    B --> D[Ghostscript 轻量中文 PDF]
    C --> E[GitHub Pages: BrunonXU/Papers]
    E --> F[Why&How 论文译文 Tab 外键入口]
```

## 阅读器功能

- **arXiv 官方 HTML 视觉与交互**：深墨顶栏（`#1c1a17` + `#b31b1b` 标识条）、纯白正文画布、日间/夜间切换、三档字号。
- **左侧目录与段落跳转**：替代浏览器 PDF 黑色缩略图栏，支持章节、小节与核心段落实时定位与跳转。
- **划词高亮与右侧可折叠笔记**：选中任意正文即可高亮或写笔记，笔记保存在当前浏览器 `localStorage`，右侧栏展开时通过三栏网格自适应重排，不遮挡正文，支持点击引用回跳与导出 Markdown。
- **轻量负载**：单页 HTML + 压缩 WebP 懒加载插图 + 本地化 KaTeX 数学渲染；顶栏仅保留中文 PDF 轻量下载与 `arXiv ↗` 原文链接（无翻译记录页、无复制链接按钮、无慢速英文 PDF 内嵌切换）。

## 新增论文流程

1. 使用 `projects/arxiv2zh/SKILL.md` 完成原文下载、归档至 `projects/papers/` 与中文 LaTeX 源码直译及逐页 PDF 检查。
2. 运行转换脚本生成网页、WebP 插图、轻量 PDF 并登记到 `data/papers.json`：

```bash
python3 scripts/tex2arxivhtml.py \
  --work-dir /home/xza_100850113/projects/papers/<目录>/<简称>/work \
  --papers-repo /home/xza_100850113/projects/Papers \
  --slug <paper-slug> \
  --arxiv-id <IDvN> \
  --arxiv-url "https://arxiv.org/abs/<IDvN>" \
  --arxiv-date "<YYYY-MM-DD>" \
  --translated-date "<YYYY-MM-DD>" \
  --categories "VLA,Harness" \
  ...
```

3. 推送到 `https://github.com/BrunonXU/Papers.git` 的 `main` 分支触发 GitHub Pages 更新，并在 Why&How 的 `catalog.json` 追加一条对应的 `kind: "paper"` 外键链接。
