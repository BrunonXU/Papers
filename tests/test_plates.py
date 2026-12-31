import tempfile
import unittest
from pathlib import Path

from lxml.html import fromstring, tostring
from PIL import Image

from scripts.plates import add_plate_index, enhance_plates
from scripts.reader_features import text_index
from scripts.tex2arxivhtml import TexToArxivHTML


class TableConversionTests(unittest.TestCase):
    def setUp(self):
        self.conv = TexToArxivHTML(Path("."), None, {}, strict=True)

    def test_supplemental_scores_keep_tone_and_emphasis(self):
        doc = fromstring(self.conv.render_table(r"""\begin{tabular}{lc}
            模型 & 增益 \\ A & \textcolor{gray}{\textbf{7.5}} \\
            B & \textcolor{red}{2.0} \\ \end{tabular}"""))
        self.assertEqual(doc.xpath('//span[@class="muted-value"]/strong/text()'), ["7.5"])
        self.assertEqual(doc.xpath("//tbody/tr[2]/td[2]/text()"), ["2.0"])

    def test_two_header_tiers_and_mixed_column_spans(self):
        doc = fromstring(self.conv.render_table(r"""
            \begin{tabular}{@{}llcccr@{}}
            \toprule
            \multicolumn{2}{@{}l}{\emph{任务}} & \multicolumn{3}{c}{\textbf{模型}} & \\
            \cmidrule(lr){1-2}\cmidrule(lr){3-5}
            基准 & 项目 & A & B & C & 增益 \\
            \midrule
            甲 & 乙 & \multicolumn{3}{c}{12} & 9 \\
            \midrule
            \multicolumn{6}{@{}l@{}}{\textit{第二组}} \\
            \multicolumn{2}{@{}l}{丙} & 1 & 2 & 3 & 4 \\
            \bottomrule
            \end{tabular}"""))
        first, second = doc.xpath("//thead/tr")
        self.assertEqual(first.xpath("th/@colspan"), ["2", "3"])
        self.assertEqual(first.xpath("th/strong/text()"), ["模型"])
        self.assertEqual(first.xpath('th[@class="num"]/@scope'), ["colgroup"])
        self.assertEqual(len(first), 3)
        self.assertEqual(second.xpath("th/text()"), ["基准", "项目", "A", "B", "C", "增益"])
        self.assertNotIn("3-5", doc.text_content())
        data, group, last = doc.xpath("//tbody/tr")
        self.assertEqual(data.xpath("td[@colspan='3']/text()"), ["12"])
        self.assertEqual(set(group.classes), {"group-row", "rule-above"})
        self.assertEqual(group.xpath("td[@colspan='6']/em/text()"), ["第二组"])
        self.assertEqual(last.xpath("td[@class='num']/text()"), ["1", "2", "3", "4"])

    def test_skip_only_occupied_rowspan_placeholders(self):
        doc = fromstring(self.conv.render_table(r"""
            \begin{tabular}{lccccc}
            样本 & 参考 & 数值 & & 误差甲 & 误差乙 \\
            \midrule
            A & \multirow{2}{*}{\textbf{17}} & 5 & & \multirow{3}{*}{0.1} & \multirow{3}{*}{0.2} \\
            B & & 6 & & & \\
            C & 18 & 7 & & & \\
            D & 19 & 8 & & 0.3 & 0.4 \\
            \end{tabular}"""))
        self.assertEqual(doc.xpath("//td/@rowspan"), ["2", "3", "3"])
        self.assertEqual(doc.xpath("//td[@rowspan='2']/strong/text()"), ["17"])
        self.assertEqual([[cell.text_content() for cell in row] for row in doc.xpath("//tbody/tr")], [
            ["A", "17", "5", "", "0.1", "0.2"], ["B", "6", ""],
            ["C", "18", "7", ""], ["D", "19", "8", "", "0.3", "0.4"]])

    def test_simple_table_and_leading_group_keep_source_order(self):
        for header in (r"任务 & 分数", r"\multicolumn{2}{l}{任务分数}"):
            with self.subTest(header=header):
                doc = fromstring(self.conv.render_table(
                    r"\begin{tabular}{lc}" + header + r"\\ A & 1 \\ B & 2 \end{tabular}"))
                self.assertEqual(doc.xpath("//tbody/tr/td/text()"), ["A", "1", "B", "2"])
                self.assertFalse(doc.xpath("//*[@data-col]"))

    def test_bad_spans_fail_strict_conversion(self):
        for body in (r"\multirow{2}{*}{X} & 1 \\ Y & 2", r"\multirow{3}{*}{X} & 1 \\ & 2",
                     r"\multicolumn{0}{c}{X}"):
            with self.subTest(body=body), self.assertRaisesRegex(ValueError, "multirow|multicolumn"):
                self.conv.render_table(r"\begin{tabular}{lc} 任务 & 分数 \\" + body + r"\end{tabular}")

    def test_nocite_orders_bibliography_without_visible_output(self):
        self.conv.bib = {key: {"title": key} for key in ("a", "b", "c")}
        body = self.conv.parse_body(r"""
            \nocite {c, b, c}
            正文\cite{a,b}。
            \bibliography{references}""")
        doc = fromstring(body)
        self.assertEqual(doc.xpath("//li/@id"), ["bib-c", "bib-b", "bib-a"])
        self.assertEqual(doc.xpath("//p/a/@href"), ["#bib-b", "#bib-a"])
        self.assertEqual([p.text_content() for p in doc.xpath("//p")], ["正文[2, 3]。"])
        self.assertEqual(self.conv.parse_body(r"\nocite{b}"), "")

    def test_nocite_preserves_strict_validation(self):
        for body in (r"\nocite", r"\nocite{}", r"\nocite{missing}"):
            with self.subTest(body=body), self.assertRaisesRegex(ValueError, "Missing citation key|Missing bibliography entry"):
                self.conv.parse_body(body)


class PlateTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        (self.directory / 'assets').mkdir()

    def render(self, body, plan, require=False):
        doc = fromstring('<html><body><button id="toggle-toc"></button>'
                         f'<article id="paper-content">{body}</article></body></html>')
        article = doc.get_element_by_id('paper-content')
        original = text_index(article)
        add_plate_index(doc, article, plan, self.directory, require)
        result = enhance_plates(tostring(doc, encoding='unicode'), plan)
        self.assertEqual(enhance_plates(result, plan), result)
        page = fromstring(result)
        self.assertEqual(text_index(page.get_element_by_id('paper-content')), original)
        return page

    def test_no_plates(self):
        doc = self.render('<figure id="fig-1" class="paper-figure-note"></figure>', {}, True)
        self.assertFalse(doc.xpath('//*[@id="plate-menu" or @id="plate-index"]'))

    def test_figure_only_without_caption_text(self):
        assets = self.directory / 'assets'
        (assets / 'broken.webp').write_bytes(b'broken')
        Image.new('RGB', (18, 10), 'red').save(assets / 'image.png')
        page = self.render(
            '<p>图&nbsp;<a href="#fig-1">1</a></p><figure class="paper-figure" id="fig-1">'
            '<div class="fig-grid cols-2"><div><img src="assets/broken.webp"></div>'
            '<div><img src="assets/image.png"></div></div>'
            '<figcaption><strong>图 1：</strong></figcaption></figure>',
            {'index_titles': {'fig-1': '实验流程'}}, True)
        self.assertIn('hidden', page.get_element_by_id('menu-tabs').attrib)
        self.assertEqual(page.find_class('plate-ref')[0].text_content(), '图\xa01')
        self.assertEqual(page.find_class('plate-short')[0].get('data-title'), '实验流程')
        self.assertEqual(page.xpath('//figure//img[not(@data-no-preview)]/@src'), ['assets/image.png'])
        thumb, = page.xpath('//*[@id="figure-list"]//img')
        self.assertIsNone(thumb.get('src'))
        with Image.open(self.directory / thumb.get('data-src')) as im:
            self.assertEqual(im.size, (168, 104))

    def test_missing_figure_keeps_text_links(self):
        Image.new('RGB', (10, 10)).save(self.directory / 'outside.png')
        for media in ('', '<img src="assets/missing.png">', '<img src="assets/../outside.png">'):
            with self.subTest(media=media):
                doc = self.render(
                    '<a href="#fig-1">图 1</a><figure class="paper-figure" id="fig-1">'
                    f'{media}<figcaption><strong>图 1：</strong>装置。说明<img src="formula.svg"></figcaption></figure>', {})
                self.assertEqual(doc.find_class('pi-name')[0].text, '装置')
                self.assertEqual(doc.xpath('//a/@href'), ['#fig-1', '#fig-1'])
                self.assertFalse(doc.find_class('plate-open') or doc.find_class('plate-ref'))
                self.assertFalse(doc.xpath('//*[@id="figure-list"]//img'))
                self.assertFalse(doc.xpath('//figcaption//img/@data-no-preview'))

    def test_old_plan_has_preview_but_release_requires_every_title(self):
        body = '<figure id="fig-1" class="paper-figure"></figure>'
        plan = {'short_titles': {'fig-1': '装置'}}
        self.assertEqual(self.render(body, plan).find_class('pi-name')[0].text, '装置')
        for titles in ({}, {'fig-1': ' '}, {'fig-1': '装置', 'tab-1': '多余'}, []):
            with self.subTest(titles=titles), self.assertRaisesRegex(ValueError, 'index_titles'):
                self.render(body, dict(plan, index_titles=titles), True)

    def test_table_only_mixed_data(self):
        body = r'''<h2 id="app-A">实验</h2><div id="tab-1" class="paper-table-block">
        <div class="table-caption extra"><strong>表 1：</strong>测量结果。</div>
        <table><thead><tr><th>设置</th><th>模型</th><th>分数</th><th>用时</th><th>计数</th></tr></thead>
        <tbody><tr><td colspan="5">第一组</td></tr>
        <tr><td>1</td><td>X</td><td>$\mathbf{31.5}\%$</td><td>12</td><td>42</td></tr>
        <tr><td>2</td><td>Y</td><td>—</td><td>8 s</td><td>110</td></tr></tbody></table></div>'''
        doc = self.render(body, {})
        self.assertIn('hidden', doc.get_element_by_id('menu-figs').attrib)
        self.assertEqual(doc.find_class('pi-name')[0].text, '测量结果')
        self.assertEqual(doc.xpath('//section/h3/text()'), ['附录 A · 实验'])
        self.assertFalse(doc.find_class('plate-bars') or doc.find_class('metric'))
        self.assertTrue(doc.xpath('//div[@class="table-scroll"]/table[@class="has-setting"]'))
        marked = self.render(body, {'percentage_tables': ['tab-1']})
        score, = marked.find_class('metric')
        self.assertEqual(score.get('style'), '--score:31.5%')
        self.assertIn('best', score.classes)

    def test_logical_columns_survive_spans_and_plate_enhancement(self):
        table = TexToArxivHTML(self.directory, None, {}, strict=True).render_table(r"""
            \begin{tabular}{lcccc}
            \multicolumn{4}{l}{指标组} & 综合 \\
            \cmidrule(lr){1-4}
            任务 & 参考 & 甲 & 乙 & 总分 \\
            \midrule
            A & \multirow{2}{*}{5} & 1 & 2 & 3 \\
            B & & \multicolumn{2}{c}{4} & 6 \\
            C & 7 & 8 & 9 & 10 \\
            \multicolumn{5}{l}{分组} \\
            \end{tabular}""")
        doc = self.render(table, {})
        shifted = doc.xpath("//table//*[@data-col]")
        self.assertEqual([(c.text_content(), c.get("data-col")) for c in shifted],
                         [("综合", "4"), ("6", "4")])
        column = [c.text_content() for row in doc.xpath("//table//tr")
                  for index, c in enumerate(row) if c.get("colspan") is None
                  and int(c.get("data-col", index)) == 4]
        self.assertEqual(column, ["综合", "总分", "3", "6", "10"])
