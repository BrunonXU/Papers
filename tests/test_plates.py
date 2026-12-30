import tempfile
import unittest
from pathlib import Path

from lxml.html import fromstring, tostring
from PIL import Image

from scripts.plates import add_plate_index, enhance_plates
from scripts.reader_features import text_index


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
