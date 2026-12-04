# Papers · 自适应无痛中文论文阅读库

这是一个独立、低负载、**全学科通用**的中文论文阅读库与 Agent Skill（支持 AI / 具身智能、RNA / 生命科学、物理、数学等任意领域）。页面采用 **arXiv 官方 HTML 风格**设计，兼顾高可读性与交互功能性；你只需要调用本仓库自带的 Skill 并把想读的论文链接发给 Agent，即可完成本地 HTML 论文库部署，并可选一键发布到 GitHub Pages，实现本地与多端随时在线阅读。

在线预览：https://brunonxu.github.io/Papers/

```mermaid
flowchart LR
    A[发送论文链接给 Agent] --> B[首次询问分类标准与 GitHub Pages]
    B --> C[源码直译 + 轻量中文 PDF]
    C --> D[生成 arXiv HTML 风格阅读页]
    D --> E[译完后 Agent 推荐分类与你确认]
    E --> F[本地论文库 & GitHub Pages 上线]
```

## 为什么好用

- **全学科通用，英文关键词精准锚定**：默认采用「细下划线英文术语（中文译名）」写法，无论阅读 VLA/Harness 还是 RNA 生物学（如 `alternative splicing`、`m6A methylation`）或其他学科论文，既能顺滑阅读中文逻辑，又能与原图标签、公式和领域检索词精准对齐。
- **arXiv 官方 HTML 风格 + 极致低负载**：深墨顶栏（`#1c1a17` + `#b31b1b` 标识条）、纯白论文阅读面、日间/夜间模式与三档字号；单页静态 HTML + 压缩 WebP 懒加载插图 + 本地化 KaTeX 数学渲染（零外网 CDN 阻塞），整篇长文亚秒级秒开，彻底告别大体积 PDF 缓冲卡顿。
- **段落跳转 + 划词高亮笔记**：以左侧可折叠的章节/小节/段落跳转目录取代浏览器 PDF 黑色缩略图栏；正文任意划词即可高亮或写笔记，笔记保存在当前浏览器 `localStorage` 并展示在右侧可收缩列表，展开时网格自适应重排，**绝不遮挡正文**（支持点击引用回跳与导出 Markdown）。
- **简洁克制**：仅保留中文全文阅读、轻量压缩版中文 PDF（~1–3 MB）下载与 `arXiv ↗` 原文链接，不放翻译记录页、不放复制链接按钮、不嵌慢速中英文 PDF 切换。
- **分类管理 + 可选外键解耦**：支持多标签分类浏览（可按你的研究领域自由定义，例如 `VLA`、`Harness`、`WAM`、`推理工程技巧`、`训练`，或暂不分类）；可作为独立 GitHub Pages 运行，也能以外键链接形式接入其他本地知识库。

## 怎么用（配合 Agent Skill）

仓库内置了完整的 [SKILL.md](SKILL.md) 与构建脚本 [scripts/tex2arxivhtml.py](scripts/tex2arxivhtml.py)。将本仓库注册到你的 Agent Skill 目录（或直接指定本仓库路径）后，向 Agent 发送论文链接即可：

```text
按 ./Papers/SKILL.md 帮我处理这篇论文：
https://arxiv.org/abs/2607.08448v5
```

1. **首次使用（仅问一次）**：
   - Agent 会根据你的领域给出参考分类标准供你确认或自定义（**也可以先选择暂不分类**）；
   - Agent 会询问你是仅在本地部署 HTML 论文库，还是同时创建/关联 GitHub 仓库并开启 **GitHub Pages**（开启后本地和在线多端都能看）。
2. **日常新增论文**：
   - 直接发论文链接，Agent 自动拉取原件、直译全文、编译并逐页核对轻量中文 PDF、生成 arXiv HTML 阅读页；
   - **翻译完成后、正式推送前**，Agent 会结合全文内容为你推荐 1–2 个最匹配的分类并与你确认；
   - 确认后自动更新 `data/papers.json` 并推送到 GitHub Pages，返回可直接打开的阅读链接。

## 手动构建单篇 HTML 阅读页

如需在已有中文 LaTeX 工作副本上手动重编 HTML 与轻量 PDF：

```bash
python3 scripts/tex2arxivhtml.py \
  --work-dir /path/to/paper/work \
  --papers-repo /path/to/Papers \
  --slug <paper-slug> \
  --arxiv-id <IDvN> \
  --arxiv-url "https://arxiv.org/abs/<IDvN>" \
  --arxiv-date "<YYYY-MM-DD>" \
  --translated-date "<YYYY-MM-DD>" \
  --categories "分类1,分类2" \
  --title-zh-tex '<中文标题 LaTeX>' \
  --title-zh-plain '<中文标题纯文本>' \
  --title-en '<English Title>' \
  --authors-html '<作者 HTML>' \
  --authors-short '<作者简写>' \
  --affiliations-html '<单位 HTML>' \
  --summary '<一句话核心摘要>' \
  --pdf /path/to/<简称>-<版本>-ZH.pdf
```

## 仓库结构

| 路径 | 说明 |
| --- | --- |
| `SKILL.md` & `agents/openai.yaml` | Agent 完整交互、翻译、分类确认与发布指导 |
| `AGENTS.md` | 本论文库的长期偏好与维护约定 |
| `index.html` & `assets/library.{css,js}` | 独立论文库分类首页与检索 |
| `assets/reader.{css,js}` | arXiv HTML 风格阅读器（目录跳转、划词高亮、右侧可折叠笔记、夜间模式） |
| `assets/vendor/katex/` | 本地化 KaTeX 0.16.11 数学公式引擎与字体 |
| `scripts/tex2arxivhtml.py` | 中文 LaTeX → arXiv HTML + WebP 懒加载 + Ghostscript 压缩 PDF 转换器 |
| `data/papers.json` | 分类体系与论文清单 |
| `papers/<slug>/` | 各篇论文的独立静态阅读页、WebP 插图与轻量中文 PDF |
