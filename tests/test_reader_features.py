"""Round-trip different article structures through the shared reader."""
import json
from pathlib import Path
import tempfile
import unittest

from lxml.html import fromstring
from PIL import Image

from scripts.reader_features import prepare_reader
from scripts.tex2arxivhtml import AssetManager, TexToArxivHTML, render_reader


class ReaderTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        # PDF inspection and cover generation are exercised in test_build.
        (self.root / "paper.pdf").touch()
        self.bib = {k: {"title": "原题 " + k, "author": "Li", "journal": "Journal", "year": "2024"}
                    for k in "文献abc"}

    def render(self, body, plan=None):
        assets = AssetManager(self.root, self.root / "assets", strict=True)
        conv = TexToArxivHTML(self.root, assets, self.bib, strict=True)
        article = '<header id="title">标题</header>' + conv.parse_body(body) + '<footer>末尾</footer>'
        page = render_reader(slug="sample", title="标题", arxiv_url="", pdf_filename="paper.pdf",
                             toc=conv.toc, article=article)
        if plan is None:
            plan = {"recommended": [{"id": "bib-" + k, "why": "方法来源"} for k in conv.cite_order[::-1][:4]],
                    "links": {"bib-" + k: "search" for k in conv.cite_order}}
        (self.root / "reading.json").write_text(json.dumps(plan), encoding="utf-8")
        return fromstring(prepare_reader(page, self.root, "paper.pdf", self.bib, require=True))

    def test_text_only_has_no_empty_regions_or_unneeded_resources(self):
        doc = self.render(r"\section{正文}正文\bibliography{db}\appendix", {})
        for key in ("sec-references", "plate-index", "apps-toggle", "refs-toggle"):
            self.assertIsNone(doc.get_element_by_id(key, None))
        self.assertFalse(doc.find_class("toc-divider"))
        self.assertFalse([url for url in doc.xpath("//script/@src|//link/@href")
                          if "katex" in url or "plates." in url])

    def test_unicode_targets_and_short_bibliography(self):
        for count in range(1, 5):
            with self.subTest(count=count):
                doc = self.render(r"\section*{\hypertarget{中文}{正文}}参见\citep[见][页2]{"
                                  + ",".join(list(self.bib)[:count]) + r"}\bibliography{db}")
                self.assertEqual(len(doc.find_class("cite-link")), count)
                self.assertIn("页2", doc.get_element_by_id("paper-content").text_content())
                self.assertIn("中文", doc.xpath("//@id"))
                self.assertFalse(doc.find_class("collapsible"))
                self.assertFalse(doc.xpath('//*[@id="refs-toggle"]|//li[@hidden]'))
                self.assertIn("Journal", doc.find_class("bib-venue")[0].text_content())

    def test_recommendations_keep_citation_ids_and_source_order(self):
        doc = self.render(r"\section{正文}\cite{文,献,a,b,c}\bibliography{db}")
        self.assertEqual([n.get("data-rank") for n in doc.find_class("bib-item")], [None,"4","3","2","1"])
        self.assertEqual(doc.get_element_by_id("bib-文").get("hidden"), "until-found")
        self.assertEqual(doc.get_element_by_id("refs-toggle").get("aria-controls"), "reference-list")
        self.assertEqual(len(doc.find_class("bib-link")), 5)

    def test_interleaved_appendices_and_trailing_references(self):
        doc = self.render(r"\section{正文}\cite{a}\appendix\section{补充}一"
                          r"\section*{说明}中间说明\section{更多}二\bibliography{db}")
        article = doc.get_element_by_id("paper-content")
        self.assertEqual([n.get("id") for n in article.xpath('./section|./h2')],
                         ["sec-1", "appendices", "sec-unnum-1", "appendices-B", "sec-references"])
        self.assertEqual(len(doc.find_class("app-body")), 2)
        self.assertEqual(doc.get_element_by_id("apps-toggle").get("aria-controls"), "app-A-body app-B-body")
        self.assertEqual(doc.xpath('//*[@id="toc-list"]//a/@href')[-1], "#sec-references")

    def test_invalid_or_stale_plan_fails(self):
        for plan in ([], {"recommend": []}, {"anchors": {"sec-1": "other"}}, {"anchors": {"passage-3": "toggle-toc"}},
                     {"anchors": {"passage-77": "absent"}}, {"anchors": {"passage-3": 'x"y'}},
                     {"percentage_tables": ["fig-1"]}, {"index_titles": {"tab-3": "旧表"}},
                     {"links": {"bib-missing": "search"}}, {"links": []}):
            with self.subTest(plan=plan), self.assertRaises(ValueError):
                self.render(r"\section{引言}内容", plan)

    def test_invalid_recommendation_or_link_fails(self):
        body = r"\section{引言}正文\cite{a}\bibliography{db}"
        plan = {"links": {"bib-a": "2401.12345"}, "recommended": [{"id": "bib-a", "why": "关联"}]}
        self.assertEqual(self.render(body, plan).find_class("bib-link")[0].get("href"),
                         "https://arxiv.org/abs/2401.12345")
        for bad in ({"links": {}}, {"links": {"bib-a": "https://other.com"}},
                    {"links": {"bib-a": 1}}, {"recommended": []}, {"recommended": plan["recommended"]*2},
                    {"recommended": [{"id":"bib-a","why":" "}]}, {"link_notes": {"bib-X":"无效"}}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.render(body, {**plan, **bad})
        del self.bib["a"]["title"]
        with self.assertRaisesRegex(ValueError, "bib-a"):
            self.render(body, plan)

    def test_figure_panels_use_outer_caption_and_separate_assets(self):
        for color, path in (("red", "甲.png"), ("green", "乙.png")):
            Image.new("RGB", (30, 10), color).save(self.root / path)
        doc = self.render(r"""\section{正文}图\ref{whole}
            \begin{figure}\begin{subfigure}\includegraphics{甲.png}\caption{子图甲}\label{a}\end{subfigure}
            \begin{subfigure}\includegraphics{乙.png}\caption{子图乙}\end{subfigure}
            \caption[简写]{完整图注}\label{whole}\end{figure}
            \begin{figure}\caption{先写图注}\includegraphics{甲.png}\end{figure}""",
            {"index_titles": {"fig-1":"子图", "fig-2":"另一张图"}})
        self.assertIn("完整图注", doc.xpath("//figcaption")[0].text_content())
        self.assertEqual(len(doc.find_class("fig-subcap")), 2)
        self.assertEqual(doc.xpath("//figure//img/@loading"), ["eager", "lazy", "lazy"])
        self.assertEqual(len(set(doc.xpath('//*[@id="fig-1"]//img/@src'))), 2)

    def test_display_math_and_inline_delimiters_survive(self):
        doc = self.render(r"\section{公式}\(\frac{a}{b} < 1\) 和 \[x^2\]\begin{equation*}x=y\end{equation*}")
        text = doc.get_element_by_id("paper-content").text_content()
        self.assertIn(r"\(\frac{a}{b} < 1\)", text)
        self.assertIn(r"\[x^2\]", text)
        self.assertIn("$$x=y$$", text)
        self.assertTrue(doc.xpath('//script[contains(@src,"katex.min.js")]'))

    def test_unsupported_layout_cannot_silently_drop_content(self):
        for body in (r"\begin{table}\begin{tabularx}a\end{tabularx}\end{table}",
                     r"\begin{table}\begin{tabular}{c}\end{tabular}\end{table}",
                     r"\begin{figure}\caption{缺图}\end{figure}", r"\begin{equation}x",
                     r"\begin{align}x=1\end{align}", r"\autoref{lost}"):
            with self.subTest(body=body), self.assertRaises(ValueError):
                self.render(body)

    def test_includes_and_cycle_detection(self):
        main = self.root / "main.tex"
        main.write_text(r"\include{child}", encoding="utf-8")
        child = self.root / "child.tex"
        child.write_text("子文档", encoding="utf-8")
        conv = TexToArxivHTML(self.root, None, {}, strict=True)
        self.assertEqual(conv.expand_inputs(main), "子文档")
        child.write_text(r"\input{main}", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Circular"):
            conv.expand_inputs(main)

    def test_listing_keeps_modulo_hashes_and_literal_tex(self):
        code = "def test(x):\n    return x % 3 == 0  # test\n" + r"# \input{not-a-file}"
        main = self.root / "main.tex"
        main.write_text("\\section{代码}正文%ignore\n\\begin{lstlisting}\n"
                        + code + "\n\\end{lstlisting}\n", encoding="utf-8")
        conv = TexToArxivHTML(self.root, None, {}, strict=True)
        doc = self.render(conv.expand_inputs(main))
        self.assertEqual(doc.find_class("paper-listing")[0].text_content(), code)
        self.assertNotIn("ignore", doc.text_content())

    def test_inline_footnote_preserves_its_citation_and_optional_notes(self):
        doc = self.render(r"\section{实验}四个模型\footnote{参阅\citep[见][页2]{a}}。\bibliography{db}")
        note, = doc.find_class("paper-footnote")
        self.assertIn("见 1, 页2", note.text_content())
        self.assertEqual(note.find_class("cite-link")[0].get("href"), "#bib-a")
