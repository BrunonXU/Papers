"""Add figure and table controls to the article produced by tex2arxivhtml."""
from __future__ import annotations

import re
from pathlib import Path

from lxml import html as dom
from lxml.etree import SubElement
from PIL import Image, ImageOps


_ARTICLE = re.compile(
    r"""<article\b(?=[^>]*\bid=["']paper-content["'])[^>]*>.*?</article>""",
    re.DOTALL,
)
_MISSING = {"", "/", "-", "–", "—", "na", "n/a"}


def _blocks(article):
    """Use the same elements for the index, title validation and the viewer."""
    return [node for node in article.xpath(".//figure[@id] | .//div[@id]")
            if ("paper-figure" if node.tag == "figure" else "paper-table-block") in node.classes]


def _caption_node(block):
    if block.tag == "figure":
        return block.find("figcaption")
    return next(iter(block.find_class("table-caption")), None)


def _panels(block):
    # tex2arxivhtml emits standalone images or grid cells. Caption images
    # (e.g. inline formulae) are not panels in the viewer.
    return block.xpath("./img | .//div[contains(concat(' ', normalize-space(@class), ' '), ' fig-grid ')]/div/img")


def _thumbnail(directory: Path, block, key: str):
    """Use only local paper assets. Multi-panel figures get a small contact sheet."""
    if not re.fullmatch(r'fig-\d+', key):
        return None
    assets = (directory / 'assets').resolve()
    images = []
    for panel in _panels(block):
        path = (directory / panel.get("src", "")).resolve()
        if assets not in path.parents or not path.is_file():
            panel.set("data-no-preview", "")
            continue
        if len(images) == 4:
            continue
        try:
            with Image.open(path) as img:
                images.append(img.copy())
        except OSError:
            # An unreadable panel need not hide the other panels in the index.
            panel.set("data-no-preview", "")
    if not images:
        return None
    dest = directory / 'assets' / 'thumbs' / (key + '.webp')
    dest.parent.mkdir(exist_ok=True)
    cols = 2 if len(images)>1 else 1
    rows = 2 if len(images)>2 else 1
    width, height = 168//cols, 104//rows
    thumb = Image.new('RGB', (168,104), 'white')
    mode = getattr(Image,'Resampling',Image).LANCZOS
    for i,img in enumerate(images):
        size = (width-2, height-2)
        tile = ImageOps.contain(img,size,mode) if len(images)==1 else ImageOps.fit(img,size,mode)
        x = i%cols*width + (width-tile.width)//2
        y = i//cols*height + (height-tile.height)//2
        thumb.paste(tile,(x,y),tile.getchannel('A') if 'A' in tile.getbands() else None)
    thumb.save(dest,'WEBP',quality=81,method=4)
    return dest.relative_to(directory).as_posix()


def add_plate_index(doc, article, plan, directory, require):
    """Build ordinary fragment links outside the text used for highlights."""
    blocks = _blocks(article)
    titles = plan.get('index_titles',{})
    if not isinstance(titles, dict):
        raise ValueError('Expected index_titles in reading.json to map figure and table IDs to titles')
    if require:
        keys = {block.get('id') for block in blocks}
        missing = keys ^ set(titles)
        missing.update(k for k,v in titles.items() if not isinstance(v,str) or not v.strip())
        if missing:
            raise ValueError(f'Check index_titles in reading.json for {sorted(missing)}')
    if not blocks:
        return
    trigger = dom.fromstring('''<button type="button" id="plate-index" class="hdr-btn"
        popovertarget="plate-menu" aria-controls="plate-menu" aria-expanded="false">
        <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/>
        <path d="m3 16 5-5 4 4 3-3 6 6"/><circle cx="15" cy="8.5" r="1.5"/></svg>图表</button>''')
    doc.get_element_by_id('toggle-toc').addnext(trigger)
    menu = dom.fromstring('''<nav id="plate-menu" popover="auto" aria-label="图表目录">
      <header>
        <button type="button" id="menu-figs" aria-controls="figure-list">插图<span></span></button>
        <button type="button" id="menu-tabs" aria-controls="table-list">表格<span></span></button>
        <button type="button" id="menu-close" aria-label="关闭图表目录" title="关闭（Esc）">
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </header>
      <label class="pi-find"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/></svg>
        <input type="search" id="plate-query" aria-label="搜索图表" placeholder="搜索图表标题或编号" autocomplete="off" spellcheck="false"></label>
      <div class="plates-list"><div id="figure-list"></div><div id="table-list"></div>
        <div id="plate-empty" role="status" hidden>未找到匹配的图表</div>
      </div></nav>''')
    doc.find('body').append(menu)
    figures = menu.get_element_by_id('figure-list')
    tables = menu.get_element_by_id('table-list')
    group, previous = None, None
    for block in blocks:
        key = block.get('id')
        is_fig = block.tag=='figure'
        number = ('图 ' if is_fig else '表 ')+key.split('-')[-1]
        caption = _caption_node(block)
        fallback = caption.text_content().removeprefix(number+'：').split('。',1)[0].strip() if caption is not None else ''
        name = titles.get(key) or plan.get('short_titles',{}).get(key) or fallback or ('未提供图注' if is_fig else '未提供表注')
        headings = block.xpath('preceding::h2[ancestor::article][1]')
        section = '概览'
        appendix = ''
        if headings:
            h = headings[0]
            sec = h.find('.//*[@class="sec-num"]')
            section = h.text_content().removeprefix(sec.text_content() if sec is not None else '')
            en = h.find('.//*[@class="en-title"]')
            if en is not None:
                section = section.removesuffix(en.text_content())
            if h.get('id','').startswith('app-'):
                appendix = '附录 '+h.get('id')[4:]
                section = appendix+' · '+section.strip()
        if not is_fig:
            if previous!=appendix:
                group = SubElement(tables,'section')
                SubElement(group,'h3').text = section if appendix else '正文'
                previous = appendix
        link = SubElement(figures if is_fig else group,'a',href='#'+key)
        if is_fig:
            src = _thumbnail(directory,block,key)
            if src:
                SubElement(link,'img',{'alt':'','data-src':src,'width':'84','height':'52','decoding':'async'})
        body = SubElement(link,'span',{'class':'pi-caption'})
        meta = SubElement(body,'span',{'class':'pi-meta'})
        SubElement(meta,'span',{'class':'pi-number'}).text = number
        if is_fig:
            SubElement(meta,'span',{'class':'pi-place'}).text = section.strip()
        SubElement(body,'span',{'class':'pi-name'}).text = name
    for button,container in [('menu-figs',figures),('menu-tabs',tables)]:
        tab = menu.get_element_by_id(button)
        count = len(container.findall('.//a'))
        tab.find('span').text = str(count)
        if not count:
            tab.set('hidden','hidden')


def _button(tools, name, text, path, **attrs):
    button = SubElement(tools, "button", {"type": "button", "class": name, **attrs})
    svg = SubElement(button, "svg", {"viewBox": "0 0 24 24", "class": "ico", "aria-hidden": "true"})
    SubElement(svg, "path", d=path)
    svg.tail = text


def _punctuation(node):
    """Keep the punctuation in the annotation text even when CSS hides it."""
    source, attr = (node[-1], "tail") if len(node) else (node, "text")
    text = getattr(source, attr) or ""
    if text.endswith(("。", "：")):
        setattr(source, attr, text[:-1])
        SubElement(node, "span", {"class": "plate-punct"}).text = text[-1]


def _split_title(title, desc):
    # Prefer an explicit opening sentence in bold. Otherwise split only at
    # the outer text level, never inside a link, math expression or keyword.
    if (not (title.text or "").strip() and len(title) and title[0].tag == "strong"
            and title[0].text_content().endswith(("。", "："))):
        first = title[0]
        desc.text, first.tail = first.tail, None
        desc.extend(title[1:])
        _punctuation(first)
        return
    for index in range(len(title) + 1):
        source, attr = (title[index - 1], "tail") if index else (title, "text")
        text = getattr(source, attr) or ""
        match = re.search(r"[。：]", text)
        if match:
            setattr(source, attr, text[:match.end()])
            desc.text = text[match.end():]
            desc.extend(title[index:])
            _punctuation(title)
            return


def _caption(caption, key, short_title, bars):
    number, *content = caption
    number.classes.add("plate-no")
    label = number.text_content().rstrip("：")
    _punctuation(number)
    head = SubElement(caption, "span", {"class": "plate-head"})
    head.append(number)
    title = SubElement(head, "span", {"id": key + "-title", "class": "plate-title"})
    desc = dom.Element("span", {"class": "plate-desc"})
    body = desc if short_title else title
    body.text, number.tail = number.tail, None
    body.extend(content)
    if short_title:
        # Generated content is outside the original text used to locate notes.
        SubElement(title, "span", {"class": "plate-short", "aria-label": short_title,
                                   "data-title": short_title})
    else:
        _split_title(title, desc)
    tools = SubElement(head, "span", {"class": "plate-tools"})
    if bars:
        _button(tools, "plate-bars", "数据条", "M4 3v18M8 6h9M8 12h13M8 18h5",
                title="用数据条比较百分比，固定范围 0–100%", **{"aria-pressed": "false"})
    _button(tools, "plate-open", "放大", "M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6",
            title="放大并对照原文", **{"aria-haspopup": "dialog", "aria-label": f"放大{label}并对照原文"})
    if desc.text or len(desc):
        caption.append(desc)


def _number(cell):
    text = cell.text_content().strip()
    if text.startswith("$") and text.endswith("$"):
        text = text[1:-1].strip()
    text = re.sub(r"\\(?:mathbf|textbf)\{([^{}]+)\}", r"\1", text)
    match = re.fullmatch(r"([+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))\s*(?:\\?%|％)?", text)
    return match[1] if match else None


def _annotate_table(table, key, percentage):
    table.set("aria-labelledby", key + "-title")
    headers = table.xpath("./thead/tr[last()]/th")
    for th in table.xpath("./thead/tr/th"):
        if "scope" not in th.attrib:
            th.set("scope", "col")
    labels = [th.text_content().strip().casefold() for th in headers]
    if (len(labels) >= 2 and labels[0] in {"设定", "设置", "配置", "setting", "configuration"}
            and labels[1] in {"方法", "模型", "method", "model"}):
        table.classes.add("has-setting")

    # LaTeX alignment is a hint, not a reliable type. Infer additional numeric
    # columns from full data rows only. A spanning group label is not a score.
    rows = [row for row in table.xpath("./tbody/tr | ./tr[td]")
            if len(row) == len(headers) and not row.xpath("./*[@colspan or @rowspan]")]
    bars = False
    for i, th in enumerate(headers):
        values = [(row[i], _number(row[i])) for row in rows]
        scores = [(cell, value) for cell, value in values if value is not None]
        if not scores or any(value is None and cell.text_content().strip().casefold() not in _MISSING
                             for cell, value in values):
            continue
        th.classes.add("num")
        for cell, value in values:
            cell.classes.add("num")
        # A numeric setting (e.g. a trial count) is still a row label. A
        # single value outside the scale also rules out comparing this column.
        if (not percentage or ("has-setting" in table.classes and i < 2)
                or any(not 0 <= float(value) <= 100 for _, value in scores)):
            continue
        for cell, value in scores:
            bars = True
            cell.classes.add("metric")
            if cell.xpath(".//strong | .//b") or re.search(r"\\(?:mathbf|textbf)\b", cell.text_content()):
                cell.classes.add("best")
            style = cell.get("style", "").rstrip("; ")
            cell.set("style", (style + ";" if style else "") + f"--score:{value}%")
    return bars


def _reference(link, kind):
    # Turn the adjacent label and number into a single target, retaining the
    # exact whitespace (including the nonbreaking space emitted by LaTeX).
    previous = link.getprevious()
    source, attr = (previous, "tail") if previous is not None else (link.getparent(), "text")
    text = getattr(source, attr) or ""
    prefix = re.search(kind + r"\s*$", text)
    if prefix and not link.text_content().lstrip().startswith(kind):
        setattr(source, attr, text[:prefix.start()])
        link.text = prefix[0] + (link.text or "")
    link.classes.add("plate-ref")
    link.set("aria-haspopup", "dialog")


def enhance_plates(html: str, plan: dict) -> str:
    """Enhance generated plates, preserving the surrounding page and note anchors.

    short_titles maps figure/table IDs to optional editorial titles. Only
    percentage_tables explicitly identified in the plan may display data bars.
    """
    match = _ARTICLE.search(html)
    if not match:
        return html
    article = dom.fromstring(match[0])
    titles = plan.get("short_titles", {})
    percentages = set(plan.get("percentage_tables", []))
    targets = {}
    for block in _blocks(article):
        key = block.get("id")
        caption = _caption_node(block)
        if caption is None or not len(caption) or caption[0].tag != "strong":
            continue
        short_title = titles.get(key)
        if not caption.text_content().removeprefix(caption[0].text_content()).strip():
            short_title = short_title or plan.get("index_titles", {}).get(key)
        if block.tag == "figure":
            if not any(img.get("src", "").strip() and "data-no-preview" not in img.attrib
                       for img in _panels(block)):
                continue
            kind, bars = "图", False
        else:
            table = block.find(".//table")
            if table is None:
                continue
            if "table-scroll" not in table.getparent().classes:
                wrapper = dom.Element("div", {"class": "table-scroll"})
                table.getparent().replace(table, wrapper)
                wrapper.append(table)
            kind, bars = "表", _annotate_table(table, key, key in percentages)
        _caption(caption, key, short_title, bars)
        targets["#" + key] = kind
    if not targets:
        return html
    for link in article.iter("a"):
        if link.get("href") in targets:
            _reference(link, targets[link.get("href")])
    return html[:match.start()] + dom.tostring(article, encoding="unicode") + html[match.end():]
