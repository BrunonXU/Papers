"""Apply the shared reader features to a freshly generated ZA-Papers page."""
from __future__ import annotations

from collections import Counter
import json
from pathlib import Path
import re
from urllib.parse import unquote, urlencode

from lxml import etree
from lxml.html import fromstring, tostring

if __package__:
    from .plates import enhance_plates, add_plate_index
else:
    from plates import enhance_plates, add_plate_index

ARXIV = r'(?:\d{4}\.\d{4,5}|[a-zA-Z-]+(?:\.[A-Z]{2})?/\d{7})(?:v\d+)?'
ABS = 'https://arxiv.org/abs/'


def arxiv_url(title, fields, source, override):
    """Respect verified corrections, including explicit search for mismatched IDs."""
    if override:
        if re.fullmatch(ARXIV, override):
            return ABS+override
        if re.fullmatch(re.escape(ABS)+ARXIV, override):
            return override
        if override != 'search':
            raise ValueError('Expected arXiv ID, abstract URL or search')
    else:
        for value in (fields.get('url',''), fields.get('journal',''), fields.get('note',''),source):
            m = re.search(r'(?:arxiv\s*:\s*|arxiv.org/(?:abs|pdf)/|10.48550/arxiv\.)('+ARXIV+r')\b', value, re.I)
            if m:
                return ABS+m[1]
        eprint = fields.get('eprint','').strip()
        if fields.get('archiveprefix','arxiv').lower()=='arxiv' and re.fullmatch(ARXIV,eprint):
            return ABS+eprint
    return 'https://arxiv.org/search/?'+urlencode({'query':title.rstrip('.'),'searchtype':'title'})


def bibliography(article, plan, bib, require):
    refs = article.find('.//*[@id="sec-references"]')
    if refs is None:
        return
    items = refs.findall('.//li')
    if not items:
        return
    ids = [li.get('id') for li in items]
    count = min(4, len(items))
    choices = plan.get('recommended', [])
    if not isinstance(choices,list) or not all(isinstance(row,dict) and isinstance(row.get('id'),str)
                                              and isinstance(row.get('why'),str) for row in choices):
        raise ValueError('Each recommended item needs an id and a reading reason (why)')
    selected = [row['id'] for row in choices]
    overrides = plan.get('links', {})
    if (len(selected)!=len(set(selected)) or not set(selected).issubset(ids)
            or any(not r.get('why','').strip() for r in choices)):
        raise ValueError('Check reading.json for unknown or repeated recommendations and empty reasons')
    if require and (len(selected)!=count or len(ids)!=len(set(ids)) or set(overrides)!=set(ids)
                    or set(plan.get('link_notes',{}))-set(ids)
                    or any(not isinstance(overrides.get(key),str) or not overrides[key].strip()
                           for key in ids)):
        raise ValueError(f'Review links for {sorted(set(ids)^set(overrides))} and rank {count} references in reading.json')
    if not selected:
        # A preliminary draft still previews the layout before agent curation.
        cites = Counter(a.get('href','')[1:] for a in article.findall('.//a[@class="cite-link"]'))
        selected = sorted(ids,key=lambda key:-cites[key])[:count]
        print('Draft references: review links and add agent recommendations in reading.json')
    reasons = {row['id']:row['why'] for row in choices}
    refs.set('data-count', str(len(items)))
    refs.set('data-picks',str(len(selected)))
    ol = refs.find('ol')
    ol.set('id','reference-list')
    for li in items:
        ident = li.get('id')
        field = li.find('./span[@class="bib-text"]')
        author = field.text or ''
        strong = field.find('strong')
        if require and (strong is None or not strong.text_content().strip(' .')):
            raise ValueError(f'Unresolved or untitled bibliography entry: {ident}')
        title = (strong.text_content() if strong is not None else author).strip()
        if not title:
            title = ident[4:]
        url = arxiv_url(title,bib.get(ident[4:],{}),tostring(field,encoding='unicode'),overrides.get(ident))
        if strong is None:
            strong = etree.Element('strong')
            strong.text, field.text = field.text, None
            field.insert(0,strong)
        if field.text:
            authors = etree.Element('span',{'class':'bib-authors'})
            authors.text, field.text = field.text, None
            field.insert(0,authors)
        link=etree.Element('a',{'class':'bib-link','href':url,'target':'_blank','rel':'noopener noreferrer'})
        link.set('data-source','arXiv' if url.startswith(ABS) else 'arXiv 检索')
        link.set('title', '在 arXiv 打开论文' if url.startswith(ABS) else '未确认预印本编号，在 arXiv 检索原题')
        if note := plan.get('link_notes',{}).get(ident):
            link.set('title',note)
        field.replace(strong,link)
        link.tail, strong.tail = strong.tail, None
        link.append(strong)
        # Keep legacy visible text in the same DOM order for the annotation index.
        meta = etree.Element('span',{'class':'bib-venue'})
        meta.text, link.tail = link.tail, None
        while link.getnext() is not None:
            meta.append(link.getnext())
        for old in meta.findall('a'):
            if 'arxiv.org' in old.get('href',''):
                old.tag='span'
                old.attrib.clear()
                old.set('class','old-url')
        field.append(meta)
        if ident in selected:
            rank = selected.index(ident)+1
            li.set('data-rank', str(rank))
            li.set('style','--rank:'+str(rank))
            if ident in reasons:
                li.set('data-why',reasons[ident])
        else:
            li.set('hidden','until-found')
    if len(items)>len(selected):
        refs.set('class','collapsible')
        button = etree.SubElement(refs,'button',{'id':'refs-toggle','class':'end-action','type':'button',
            'aria-expanded':'false','aria-controls':'reference-list'})
        button.text = f'展开全部 {len(items)} 篇'


def appendices(article):
    headings = [h for h in article.findall('h2') if re.fullmatch(r'app-[A-Z]+',h.get('id',''))]
    if not headings:
        return
    # Old exports printed a TeX running-header definition as an extra paragraph.
    # Keep its text out of view without shifting existing annotation offsets.
    prev = headings[0].getprevious()
    if prev is not None and prev.tag=='p' and re.fullmatch(r'\[1\]\s*附录\s*#1',prev.text_content().strip()):
        prev.set('hidden','hidden')
    bar = etree.Element('div',{'class':'appendix-head','role':'heading','aria-level':'2','aria-label':'附录'})
    bar.set('data-count',str(len(headings)))
    button = etree.SubElement(bar,'button',{'id':'apps-toggle','class':'end-action','type':'button',
                         'aria-expanded':'false','aria-controls':' '.join(h.get('id')+'-body' for h in headings)})
    button.text = '全部展开'
    group = None
    for h in headings:
        # Keep unnumbered sections and any trailing bibliography in source order.
        if group is None or h.getprevious() is not group:
            group=etree.Element('section',{'class':'appendix-group','aria-label':'附录'})
            h.addprevious(group)
            if h is headings[0]:
                group.set('id','appendices')
                group.append(bar)
            else:
                group.set('id','appendices-'+h.get('id')[4:])
        key=h.get('id')
        body=etree.Element('div',{'id':key+'-body','class':'app-body','hidden':'until-found'})
        h.set('class','app-title')
        etree.SubElement(h,'button',{'class':'app-toggle','type':'button','aria-expanded':'false',
                        'aria-label':'切换附录 '+key[4:],'aria-controls':key+'-body'})
        while (n:=h.getnext()) is not None and n.tag not in ('footer','h2') and n.get('id')!='sec-references':
            body.append(n)
        group.extend((h,body))


def text_index(article):
    doc = fromstring(tostring(article,encoding='unicode'))
    for el in doc.xpath('.//button|.//style|.//script|.//*[@class="paper-listing"]'):
        el.drop_tree()
    return doc.text_content()


def check_links(doc):
    """Validate the final HTML, including targets shared by the article and navigation."""
    counts=Counter(doc.xpath('//@id'))
    duplicates=sorted(k for k,n in counts.items() if n>1)
    if duplicates:
        raise ValueError(f'Duplicate HTML IDs: {duplicates}')
    missing={href for href in doc.xpath('//a[starts-with(@href,"#")]/@href')
             if unquote(href[1:]) not in counts}
    if missing:
        raise ValueError(f'Missing fragment targets: {sorted(missing)}')


def clean_empty_sections(doc, article):
    refs=article.find('./section[@id="sec-references"]')
    if refs is not None and not refs.findall('.//li'):
        refs.drop_tree()
        for li in doc.xpath('//*[@id="toc-list"]//a[@href="#sec-references"]/parent::li'):
            li.drop_tree()
    if not article.xpath('./h2[starts-with(@id,"app-")]'):
        for divider in doc.xpath('//*[@id="toc-list"]/li[@class="toc-divider" and text()="附录"]'):
            divider.drop_tree()


def prepare_reader(html: str, directory: Path, pdf_filename: str, bib=None, plan_path=None, require=False):
    dest=directory/'reading.json'
    source=Path(plan_path) if plan_path else dest
    if (require or plan_path) and not source.is_file():
        raise FileNotFoundError(source)
    plan=json.loads(source.read_text(encoding='utf-8')) if source.is_file() else {}
    if not isinstance(plan,dict):
        raise ValueError('reading.json must contain a JSON object')
    if require:
        extra=set(plan)-{'recommended','links','link_notes','anchors','short_titles','index_titles','percentage_tables'}
        if extra:
            raise ValueError(f'Unknown reading.json fields: {sorted(extra)}')
    for field in ('links','link_notes','anchors','short_titles','index_titles'):
        if field in plan and (not isinstance(plan[field],dict)
                or not all(isinstance(v,str) and v.strip() for v in plan[field].values())):
            raise ValueError(f'reading.json {field} must map IDs to nonempty strings')
    if not isinstance(plan.get('percentage_tables',[]),list) or not all(
            isinstance(key,str) and re.fullmatch(r'tab-\d+',key) for key in plan.get('percentage_tables',[])):
        raise ValueError('percentage_tables must be a list of table IDs')
    doc=fromstring(html)
    article=doc.get_element_by_id('paper-content')
    clean_empty_sections(doc,article)
    if require:
        cited={unquote(a.get('href','')[1:]) for a in article.findall('.//a[@class="cite-link"]')}
        listed={li.get('id') for li in article.findall('.//li[@class="bib-item"]')}
        if not listed and any(plan.get(k) for k in ('recommended','links','link_notes')):
            raise ValueError('reading.json contains references missing from this paper')
        if cited-listed:
            raise ValueError(f'Missing bibliography entries: {sorted(cited-listed)}')
        missing=(set(plan.get('short_titles',{})) | set(plan.get('percentage_tables',[]))) - {
            n.get('id') for n in article.xpath('.//figure[@id]|.//div[@class="paper-table-block"]')}
        if missing:
            raise ValueError(f'Unknown figures or tables in reading.json: {sorted(missing)}')
    original=text_index(article)
    if require and (not pdf_filename or not (directory/pdf_filename).is_file()):
        raise ValueError('Supply the Chinese PDF for the reader download')
    # Keep existing paragraph links stable when regenerating pre-index articles.
    generated={}
    for n,node in enumerate(article,1):
        if node.tag!='footer' and not node.get('id') and node.text_content().strip():
            node.set('id','passage-'+str(n))
            generated[node.get('id')]=node
    taken=set(doc.xpath('//@id'))
    for selector, name in plan.get('anchors',{}).items():
        if selector not in generated or name in taken or not re.fullmatch(r'[\w.-]+',name):
            raise ValueError(f'Invalid or duplicate passage anchor: {selector} -> {name}')
        generated[selector].set('id',name)
        taken.add(name)
    bibliography(article,plan,bib or {},require)
    appendices(article)
    add_plate_index(doc,article,plan,directory,require)
    if require:
        for figure in article.find_class('paper-figure'):
            if not figure.xpath('./img|.//div[contains(@class,"fig-grid")]//img') or figure.xpath('.//img[@data-no-preview]'):
                raise ValueError(f"Missing or unreadable image in {figure.get('id')}")
    for n in doc.xpath('//*[@id="toggle-marks"]|//header//a[@href="#fig-1" and contains(@class,"jump")]'):
        n.tail = ''
        n.drop_tree()
    viewer=doc.get_element_by_id('img-lightbox')
    viewer.clear()
    viewer.attrib.update({'id':'img-lightbox','class':'viewer','aria-labelledby':'view-label view-name'})
    head=doc.find('head')
    # A prose-only paper does not need to download the math or plate bundles.
    if not re.search(r'\$|\\[\[(]',article.text_content()):
        for asset in head.xpath('./link[contains(@href,"/vendor/katex/")]|./script[contains(@src,"/vendor/katex/")]'):
            asset.drop_tree()
    has_plates=doc.get_element_by_id('plate-index',None) is not None
    for name in (('plates','navigation') if has_plates else ('navigation',)):
        css=etree.SubElement(head,'link',{'rel':'stylesheet','href':f'../../assets/{name}.css'})
        css.tail='\n  '
    reading=head.find('script[@src="../../assets/reading.js"]')
    for name in (('navigation','plates') if has_plates else ('navigation',)):
        el=etree.Element('script',{'defer':'','src':f'../../assets/{name}.js'})
        reading.addprevious(el)
        el.tail='\n  '
    output=enhance_plates(tostring(doc,encoding='unicode',doctype='<!doctype html>'),plan)
    page=fromstring(output)
    result=page.get_element_by_id('paper-content')
    if text_index(result)!=original:
        raise ValueError('Reader transformation changed annotation anchor text')
    if require:
        check_links(page)
    if plan_path and dest.resolve()!=source.resolve():
        dest.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    return output
