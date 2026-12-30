"""Read-only checks on the actual static site, independent of the build tools."""
import json
import re
import unittest
from collections import Counter
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from lxml.html import fromstring


ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "data/papers.json"
ARXIV = "https://arxiv.org/abs/"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def fragment(link):
    return unquote(urlsplit(link.get("href")).fragment)


class LibraryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = read_json(CATALOG)
        cls.papers = cls.catalog["papers"]

    def unique(self, values):
        self.assertEqual([key for key, count in Counter(values).items() if count > 1], [])

    def local_file(self, directory, url):
        parsed = urlsplit(url)
        self.assertFalse(parsed.scheme or parsed.netloc or parsed.path.startswith("/"), url)
        path = (directory / unquote(parsed.path)).resolve()
        self.assertIn(ROOT, path.parents, url)
        self.assertTrue(path.is_file() and path.stat().st_size, str(path))
        return path

    def check_page(self, directory):
        doc = fromstring((directory / "index.html").read_text(encoding="utf-8"))
        ids = doc.xpath("//@id")
        self.unique(ids)
        targets = set(ids)
        for link in doc.xpath('//a[starts-with(@href, "#")]'):
            self.assertIn(fragment(link), targets, link.get("href"))
        for controls in doc.xpath("//@aria-controls | //@popovertarget | //label/@for"):
            self.assertFalse(set(controls.split()) - targets, controls)
        for url in doc.xpath("//script/@src | //link/@href | //img/@src | //img/@data-src"):
            self.local_file(directory, url)
        self.assertFalse(doc.xpath("//script[@src and not(@defer)]"))
        self.assertFalse(doc.xpath("//iframe | //embed | //object"))
        return doc

    def test_home_and_catalog(self):
        home = self.check_page(ROOT)
        resources = {self.local_file(ROOT, url) for url in home.xpath("//link/@href")}
        self.assertLessEqual({CATALOG, ROOT / "assets/library.css"}, resources)
        self.assertIn(ROOT / "assets/library.js",
                      [self.local_file(ROOT, url) for url in home.xpath("//script/@src")])
        self.unique(self.catalog["categories"])
        for field in ("id", "html_path", "pdf_path", "cover_path"):
            self.unique(p[field] for p in self.papers)
        for paper in self.papers:
            with self.subTest(paper=paper["id"]):
                self.assertEqual(paper["html_path"], f'papers/{paper["id"]}/')
                self.assertTrue(paper["arxiv_id"])
                if urlsplit(paper["arxiv_url"]).hostname in ("arxiv.org", "www.arxiv.org"):
                    self.assertEqual(paper["arxiv_url"], ARXIV + paper["arxiv_id"])
                self.assertTrue(datetime.fromisoformat(paper["added_at"]).tzinfo)
                self.assertGreater(paper["page_count"], 0)
                self.unique(paper["categories"])
                self.assertLessEqual(set(paper["categories"]), set(self.catalog["categories"]))
                directory = ROOT / paper["html_path"]
                for field in ("pdf_path", "cover_path"):
                    self.assertIn(directory, self.local_file(ROOT, paper[field]).parents)
                with (ROOT / paper["pdf_path"]).open("rb") as pdf:
                    self.assertEqual(pdf.read(5), b"%PDF-")

    def test_published_readers(self):
        for paper in self.papers:
            with self.subTest(paper=paper["id"]):
                directory = self.local_file(ROOT, paper["html_path"] + "index.html").parent
                doc = self.check_page(directory)
                plan = read_json(directory / "reading.json")
                article = doc.get_element_by_id("paper-content")
                self.assertEqual(doc.find("body").get("data-paper-id"), paper["id"])
                self.assertEqual([n.text_content() for n in article.find_class("cat-chip")], paper["categories"])
                source_lists = doc.find_class("sources")
                self.assertTrue(source_lists)
                for sources in source_lists:
                    self.assertIn(paper["arxiv_url"], sources.xpath(".//a/@href"))
                    pdf, = sources.xpath('.//a[@data-icon="file"]/@href')
                    self.assertEqual(self.local_file(directory, pdf), ROOT / paper["pdf_path"])
                for check in (self.check_reader, self.check_bibliography, self.check_plates, self.check_appendices):
                    with self.subTest(check=check.__name__):
                        check(doc, article, plan)

    def check_reader(self, doc, article, plan):
        scripts = [Path(urlsplit(url).path).name for url in doc.xpath("//script/@src")]
        styles = {Path(urlsplit(url).path).name for url in doc.xpath('//link[@rel="stylesheet"]/@href')}
        self.unique(scripts)
        self.assertLess(scripts.index("navigation.js"), scripts.index("reading.js"))
        self.assertLessEqual({"reader.css", "reading.css", "navigation.css"}, styles)
        math = bool(re.search(r"\$|\\[\[(]", article.text_content()))
        self.assertEqual("katex.min.css" in styles, math)
        for script in ("katex.min.js", "auto-render.min.js"):
            self.assertEqual(script in scripts, math)
        if math:
            self.assertLess(scripts.index("katex.min.js"), scripts.index("auto-render.min.js"))
            self.assertLess(scripts.index("auto-render.min.js"), scripts.index("reading.js"))
        for key in ("toggle-notes", "note-form", "note-modal-input", "notes-list", "new-page-note",
                    "btn-highlight", "btn-add-note", "export-notes", "backup-notes", "import-notes"):
            self.assertNotIn(article, doc.get_element_by_id(key).iterancestors())
        self.assertFalse(doc.xpath('//*[@id="toggle-marks" or @data-note-id] | //mark'))
        self.assertFalse(article.find_class("pi-name") or article.find_class("note-card"))
        # Generated UI must not inject text into the searchable annotation stream.
        for label in article.find_class("plate-short"):
            self.assertFalse(label.text_content())
        self.assertFalse(article.xpath('.//*[@class="plate-tools" or @class="appendix-head"]'
                                       '//text()[normalize-space() and not(ancestor::button)]'))
        for node in article.xpath('./* | .//*[@class="app-body"]/*'):
            if node.tag != "footer" and node.text_content().strip():
                self.assertTrue(node.get("id"), node.tag)
        for name in plan.get("anchors", {}).values():
            target = doc.get_element_by_id(name)
            self.assertIn(article, target.iterancestors())
            self.assertTrue(target.text_content().strip())
        toc = [fragment(a) for a in doc.get_element_by_id("toc-list").iter("a")]
        self.unique(toc)
        self.assertTrue(toc and toc[0] == "title")
        outline = set(toc)
        self.assertEqual(toc, [key for key in article.xpath(".//@id") if key in outline])
        self.assertLessEqual(set(article.xpath(".//h2/@id")), outline)

    def check_bibliography(self, doc, article, plan):
        items = article.find_class("bib-item")
        links = plan.get("links", {})
        notes = plan.get("link_notes", {})
        picks = plan.get("recommended", [])
        ids = [item.get("id") for item in items]
        self.assertEqual(set(ids), set(links))
        self.assertLessEqual(set(notes), set(ids))
        self.assertEqual(len(picks), min(4, len(items)))
        ranked = {row["id"]: (str(n), row["why"]) for n, row in enumerate(picks, 1)}
        self.assertEqual(len(ranked), len(picks))
        self.assertLessEqual(set(ranked), set(ids))
        self.assertEqual(bool(doc.xpath('//*[@id="refs-toggle"]')), len(items) > len(picks))
        self.assertEqual(bool(doc.xpath('//*[@id="sec-references"]')), bool(items))
        if items:
            section = doc.get_element_by_id("sec-references")
            self.assertEqual(section.get("data-count"), str(len(items)))
            self.assertEqual(section.get("data-picks"), str(len(picks)))
            self.assertEqual(doc.get_element_by_id("reference-list").find_class("bib-item"), items)
        numbers = {key: str(n) for n, key in enumerate(ids, 1)}
        for cite in article.find_class("cite-link"):
            self.assertEqual(cite.text_content(), numbers[fragment(cite)])
        for key, item in zip(ids, items):
            with self.subTest(reference=key):
                self.assertEqual(item.find_class("bib-num")[0].text_content(), f"[{numbers[key]}]")
                rank, reason = ranked.get(key, (None, None))
                self.assertEqual((item.get("data-rank"), item.get("data-why")), (rank, reason))
                self.assertEqual(item.get("hidden"), None if rank else "until-found")
                if rank:
                    self.assertTrue(reason.strip())
                    self.assertIn(f"--rank:{rank}", item.get("style", "").replace(" ", ""))
                link, = item.find_class("bib-link")
                title = link.text_content().strip().rstrip(".")
                self.assertTrue(title)
                if key in notes:
                    self.assertEqual(link.get("title"), notes[key])
                if links[key] == "search":
                    url = urlsplit(link.get("href"))
                    self.assertEqual((url.scheme, url.netloc, url.path), ("https", "arxiv.org", "/search/"))
                    self.assertEqual(parse_qs(url.query), {"query": [title], "searchtype": ["title"]})
                    self.assertEqual(link.get("data-source"), "arXiv 检索")
                else:
                    self.assertEqual(link.get("href"), ARXIV + links[key].removeprefix(ARXIV))
                    self.assertEqual(link.get("data-source"), "arXiv")

    def check_plates(self, doc, article, plan):
        figures = article.find_class("paper-figure")
        tables = article.find_class("paper-table-block")
        titles = plan.get("index_titles", {})
        self.assertEqual(set(titles), {block.get("id") for block in figures + tables})
        self.assertLessEqual(set(plan.get("short_titles", {})), set(titles))
        percentages = set(plan.get("percentage_tables", []))
        self.assertLessEqual(percentages, {table.get("id") for table in tables})
        for key in ("plate-index", "plate-menu"):
            self.assertEqual(doc.get_element_by_id(key, None) is not None, bool(titles))
        assets = {Path(urlsplit(url).path).name for url in doc.xpath("//script/@src | //link/@href")}
        for asset in ("plates.js", "plates.css"):
            self.assertEqual(asset in assets, bool(titles))
        if not titles:
            return
        for blocks, menu, tab in ((figures, "figure-list", "menu-figs"), (tables, "table-list", "menu-tabs")):
            button = doc.get_element_by_id(tab)
            self.assertEqual("hidden" in button.attrib, not blocks)
            self.assertEqual(button.findtext("span"), str(len(blocks)))
            rows = list(doc.get_element_by_id(menu).iter("a"))
            self.assertEqual([fragment(row) for row in rows], [block.get("id") for block in blocks])
            for row, block in zip(rows, blocks):
                key = block.get("id")
                self.assertTrue(titles[key].strip())
                self.assertEqual(row.find_class("pi-name")[0].text_content(), titles[key])
                if key in plan.get("short_titles", {}):
                    self.assertEqual(block.find_class("plate-short")[0].get("data-title"), plan["short_titles"][key])
                if block.tag == "figure" and block.xpath(".//img[not(ancestor::figcaption)]"):
                    thumb, = row.xpath(".//img")
                    self.assertIsNone(thumb.get("src"))
                    self.assertEqual(thumb.get("data-src"), f"assets/thumbs/{key}.webp")
                    self.assertTrue(block.find_class("plate-open"), key)
                if block.find_class("plate-bars") or block.find_class("metric"):
                    self.assertIn(key, percentages)

    def check_appendices(self, doc, article, plan):
        headings = [h for h in article.iter("h2") if re.fullmatch(r"app-[A-Z]+", h.get("id", ""))]
        self.assertEqual(headings, article.find_class("app-title"))
        self.assertEqual(bool(doc.find_class("toc-divider")), bool(headings))
        self.assertEqual(len(article.find_class("app-body")), len(headings))
        master = doc.get_element_by_id("apps-toggle", None)
        self.assertEqual(master is not None, bool(headings))
        self.assertEqual(doc.get_element_by_id("appendices", None) is not None, bool(headings))
        if not headings:
            return
        self.assertEqual(master.get("aria-controls").split(), [h.get("id") + "-body" for h in headings])
        for heading in headings:
            button, = heading.find_class("app-toggle")
            body = heading.getnext()
            self.assertEqual(button.get("aria-expanded"), "false")
            self.assertEqual(button.get("aria-controls"), heading.get("id") + "-body")
            self.assertEqual(body.get("id"), button.get("aria-controls"))
            self.assertEqual(body.get("hidden"), "until-found")
