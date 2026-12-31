<div align="center">
  <img src="assets/logo.svg" alt="ZA-Papers Logo" width="112" height="112">
  <h1>ZA-Papers</h1>
  <p><strong>自适应无痛看论文 · 全学科 arXiv HTML 风格中文论文阅读库 &amp; Agent Skill</strong></p>
  <p>
    <a href="https://brunonxu.github.io/Papers/"><img src="https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-B31B1B?style=flat-square" alt="Live Demo"></a>
    <img src="https://img.shields.io/badge/Style-arXiv%20HTML-1C1A17?style=flat-square" alt="arXiv HTML Style">
    <img src="https://img.shields.io/badge/Domain-AI%20%7C%20RNA%2FBio%20%7C%20Physics%20%7C%20Any-1565C0?style=flat-square" alt="Any Discipline">
    <img src="https://img.shields.io/badge/Math-Local%20KaTeX-2E7D32?style=flat-square" alt="Local KaTeX">
    <img src="https://img.shields.io/badge/Load-Sub--Second-F59E0B?style=flat-square" alt="Sub-Second Load">
  </p>
  <p>
    <a href="https://brunonxu.github.io/Papers/">在线论文库</a> ·
    <a href="https://brunonxu.github.io/Papers/papers/harness-vla-2607-08448v5/">阅读示例（Harness VLA）</a> ·
    <a href="SKILL.md">Agent Skill 规范</a>
  </p>
</div>

---

## ZA-Papers 能做什么

**ZA-Papers** 是一套面向任意学术领域的无痛论文阅读工作流与静态 HTML 阅读库。你只需要调用内置的 Agent Skill 并把想读的论文链接发给 Agent，即可自动完成：

1. **原件拉取与源码直译**：获取论文同版本英文原版 PDF 与 LaTeX 源码，保留全部公式、图表、表格、引文与附录，逐段直译为自然流畅的简体中文。
2. **关键术语精准锚定**：默认采用「<u>细下划线英文术语</u>（中文译名）」写法，全学科通用——无论是具身智能 / 大模型，还是 **RNA 生物学**（如 <u>alternative splicing</u>（可变剪接）、<u>m6A methylation</u>（$N^6$-甲基腺苷修饰））、医学、物理或数学，都能一边顺滑读中文、一边无缝对照原图与检索原词。
3. **arXiv 官方 HTML 风格极速阅读库**：将译稿直接编译为低负载静态网页（单页 HTML + WebP 懒加载插图 + 本地化 KaTeX 公式）以及轻量压缩版中文 PDF，彻底告别十几 MB 大 PDF 的缓慢缓冲与浏览器黑框侧栏。
4. **本地即开即用 & 一键升级 GitHub Pages**：本地部署立即可读；也可在首次使用时一键绑定或创建 GitHub 仓库并开启 GitHub Pages，实现电脑与多端随时在线阅读。

---

## 核心功能

| 模块 | 能力说明 |
| --- | --- |
| **arXiv 官方 HTML 视觉** | 深墨顶栏 + arXiv 绯红标识线、纯白论文画布、arXiv 蓝链接，支持**日间 / 夜间模式**与**小 / 中 / 大三档字号**切换。 |
| **章节与段落跳转目录** | 左侧可折叠层级目录（摘要、章节、小节、核心段落、参考文献与附录），实时滚动高亮定位，取代浏览器 PDF 黑色缩略图栏。 |
| **继续阅读** | 每篇论文单独记住上次阅读位置。在同一浏览器中从论文库重新打开，会回到原来的段落或图表，按需展开附录和文献。带章节或图表编号的链接直接前往指定位置。 |
| **精读与旁注** | 正文默认使用宋体，可调整字号、行高、行宽和段距。选中文字后可用三色高亮或在原句旁写笔记。展开右栏可搜索、筛选和回跳原文，正文保持原位。 |
| **笔记备份** | 笔记按论文保存在当前浏览器，支持导出 Markdown。右栏底部的「备份」可下载 JSON 文件，换设备时在同一篇论文中点「导入」。 |
| **极致低负载与秒开体验** | 45 页长文单页 HTML 仅 ~200 KB，插图自动转为懒加载 WebP（体积缩减 ~88%），本地化 KaTeX 零外网 CDN 阻塞，同时附带 Ghostscript 压缩的轻量中文 PDF（~1–3 MB）供离线下载。 |
| **图表目录** | 顶栏「图表」可以切换插图和表格。插图有小图与章节，表格按正文和附录分组。输入标题或编号搜索，点击或按回车直达原文，Esc 收起。也可用 `#figures`、`#tables` 直接打开列表。 |
| **图表与原文对照** | 点击正文中的图表编号就能放大、对照上下文、逐张切换。已核对单位的百分比表格可切换数据条。 |
| **推荐阅读** | 正文引文可悬浮预览，点击可定位文末。默认优先展示 Agent 推荐的 4 篇和理由，展开后保留全部原编号。标题直达已核对的 arXiv 摘要页，未确认的条目标为「arXiv 检索」。 |
| **附录** | 按字母单独或全部展开，章节目录、图表列表和笔记跳转会自动展开目标。 |
| **自由分类与跨学科检索** | 支持按研究方向多标签分类浏览与全文标题/作者/arXiv 编号即时检索（可自定义任意分类体系，也可先不分类）。 |

---

## 视觉效果一览

### 1. arXiv 官方 HTML 风格正文阅读（左侧章节/段落目录 + 细下划线英文术语）
![ZA-Papers 正文阅读视图](docs/screenshots/reader-light.png)

### 2. 划词高亮与右侧笔记
![ZA-Papers 划词高亮与右侧笔记](docs/screenshots/reader-notes.png)

新版会自动读取同一浏览器、同一站点的旧标注，后续修改单独保存。清除网站数据或更换浏览器前，请在各篇论文中备份。导入时会保留已有笔记，跳过相同的记录。找不到原文位置的摘录仍可在笔记栏查看和导出。

### 3. 夜间阅读与随文旁注
![ZA-Papers 夜间阅读模式](docs/screenshots/reader-dark.png)

### 4. 论文库首页

在概览和紧凑列表之间切换，按收录时间排序。点「详情」可查看完整题名、作者、摘要、首次收录时间与翻译日期。收录时间按浏览器所在时区显示，重新生成阅读页会保留它。

点「标为已读」记录已读，点「星标」标记重要论文。两项可以独立切换，并与分类和搜索组合筛选。标记保存在当前浏览器，打开论文不会自动标为已读。

![ZA-Papers 分类论文库首页](docs/screenshots/library-index.png)

---

## 快速上手（Agent Skill 工作流）

将本仓库配置到你的 Agent Skill 目录（或直接在工作区中引用 `SKILL.md`），只需把想读的论文链接发给 Agent：

```text
按 ./ZA-Papers/SKILL.md 帮我处理这篇论文：
https://arxiv.org/abs/2607.08448v5
```

```mermaid
flowchart LR
    A[发送论文链接给 Agent] --> B[读取分类偏好和云端绑定]
    B --> C[下载原件 + 源码直译 + 轻量中文 PDF]
    C --> D[生成 arXiv HTML 阅读页 + WebP 懒加载]
    D --> E[译完后按已确认的偏好复用现有大类]
    E --> F[更新本地目录，已绑定则自动发布，未绑定则打开本地 HTML]
```

- **首次使用（仅引导一次）**：
  1. Agent 会结合你的研究方向给出推荐分类标准供你确认或自定义（**也可以先选择暂不分类**，随时再补）；
  2. 未绑定云端时直接打开本篇 HTML。需要上线时，告诉 Agent 要绑定的仓库、发布分支和 GitHub Pages 地址。
- **后续日常加论文**：
  1. 发送任意学科的论文链接，Agent 自动完成取源、术语核对、全文直译、逐页验收中文 PDF 与 HTML 网页编译；
  2. 译完后按你的偏好选一个现有大类，归属不明确时再确认。仅在你明确要求时新增分类或多选。
  3. 更新 `data/papers.json`。已绑定的论文库默认提交并推送，等 GitHub Pages 部署完成后返回阅读页和 PDF 链接。说“只看本地”可跳过本次推送。

绑定保存在当前克隆的 Git 本地配置中。用 `git config --local --get-regexp '^za-papers\.'` 查看推送地址、分支和站点地址。新克隆需单独绑定，详见 [Skill 发布规则](SKILL.md#6-绑定云端默认推送未绑定直接打开-html)。

---

## 命令行手动构建单篇 HTML

准备好中文 LaTeX 工作目录、同版中文 PDF 和 [逐篇核对的 reading.json](SKILL.md#41-由-agent-为本篇准备阅读资料)。构建依赖 Python 3.9+、Pillow、lxml、Ghostscript 和 Poppler。目标库需要包含本仓库的共享 `assets/`。命令会更新目标库索引，试编译请使用独立目录。

`--require-reading-plan` 会检查源文件、图表、交叉引用、推荐和书目链接、页内锚点、PDF 与封面。纯文字且没有书目或自定义锚点时传入内容为 `{}` 的计划。构建器先在临时目录校验，成功后才替换文件并更新索引。省略计划时可在独立目录试排，草稿不用于发布。

```bash
python3 scripts/tex2arxivhtml.py \
  --work-dir /path/to/paper/work \
  --papers-repo /path/to/ZA-Papers \
  --slug "<paper-slug>" \
  --arxiv-id "<IDvN>" \
  --arxiv-url "https://arxiv.org/abs/<IDvN>" \
  --arxiv-date "<YYYY-MM-DD>" \
  --translated-date "<YYYY-MM-DD>" \
  --categories "RUA" \
  --title-zh-tex '<中文标题 LaTeX>' \
  --title-zh-plain '<中文标题纯文本>' \
  --title-en '<English Title>' \
  --authors-html '<作者 HTML>' \
  --authors-short '<作者简写>' \
  --affiliations-html '<单位 HTML>' \
  --summary '<一句话核心摘要>' \
  --display-title '<首页短标题>' \
  --overview '<首页概览>' \
  --reading-plan /path/to/paper/work/reading.json --require-reading-plan \
  --pdf "/path/to/<paper>-ZH.pdf"
```

重建同一篇时沿用原 `slug`。省略 `--categories` 保留当前分类，`--categories ""` 清空分类。仅修改界面时可省略 `--pdf` 复用已收录的文件。明确指定的 PDF 路径有误会中止构建。不同论文请分别使用独立的工作目录和阅读计划。

### 全库验收

在仓库根目录运行以下命令。第一项包含临时构建、失败回滚及全库静态检查。第二项用独立的 Chrome 环境在 1080 和 1440 像素宽度打开每篇论文，检查按需加载、溢出、笔记栏、图表列表、文献、附录和打印前的公式。需要 Node 和 Chrome，浏览器路径可以用 `CHROME_BIN` 指定。

```bash
python3 -B -m unittest discover -s tests -v
node tests/reader_smoke.cjs
node tests/reading_position.cjs
```

第三项在网页和本地 HTML 中验证按篇续读、刷新、折叠内容、指定链接和已有笔记。浏览器输出中的 `fcp` 和 `load` 是本机单次毫秒数。发布前还要按 [Skill 验收步骤](SKILL.md#43-桌面浏览器验收) 核对原论文、旧标注与实际交互。

---

## 项目结构

```text
ZA-Papers/
├── SKILL.md                    # Agent 完整交互、跨学科翻译、分类确认与发布流程
├── agents/openai.yaml          # Skill 元数据配置
├── index.html                  # 论文库分类首页与检索入口
├── assets/
│   ├── logo.svg                # ZA-Papers 纯矢量品牌图标（兼 Favicon）
│   ├── library.{css,js}        # 论文库视图、已读与星标、分类与搜索
│   ├── reader.{css,js}         # 基础样式与旧版页面兼容脚本
│   ├── reading.{css,js}        # 精读排版、旁注、高亮与笔记备份
│   ├── navigation.{css,js}     # 阅读位置恢复、引用跳转与分组折叠
│   ├── plates.{css,js}         # 图表目录、原文对照与放大
│   └── vendor/katex/           # 本地化 KaTeX 0.16.11（零外部 CDN 依赖）
├── scripts/
│   ├── reader_features.py      # 校验阅读资料并生成阅读界面
│   ├── plates.py               # 目录小图、图注与表格处理
│   └── tex2arxivhtml.py        # 中文 LaTeX → 静态 HTML + WebP 懒加载 + 轻量 PDF 构建器
├── tests/                      # 构建、全库静态检查和隔离浏览器测试
├── data/papers.json            # 分类体系与论文清单
├── papers/<slug>/              # 单篇论文静态阅读页、压缩 WebP 插图与轻量中文 PDF
└── docs/screenshots/           # README 视觉展示截图
```
