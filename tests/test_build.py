"""Exercise the generator against an isolated work tree and paper library."""
import contextlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image

from scripts import tex2arxivhtml as builder


class PaperBuildTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.work = Path(temp.name) / "work"
        self.repo = Path(temp.name) / "library"
        self.work.mkdir()
        self.repo.mkdir()
        self.paper = self.repo / "papers/example"
        self.catalog = self.repo / "data/papers.json"
        self.pdf = self.work / "article.pdf"
        self.plan = self.work / "reading.json"
        self.plan.write_text('{"index_titles":{"fig-1":"测试图"}}', encoding="utf-8")
        self.source = self.work / "main.tex"
        self.source.write_text(r"""\begin{document}
\section{引言}参见图\ref{example}。
\begin{figure}\includegraphics{plot.png}\caption{测试图}\label{example}\end{figure}
\end{document}""", encoding="utf-8")
        self.images("red")

    def images(self, color):
        Image.new("RGB", (80, 60), color).save(self.work / "plot.png")
        Image.new("RGB", (80, 100), color).save(self.pdf)

    def arguments(self, *options, strict=True):
        argv = [
            "tex2arxivhtml.py", "--work-dir", str(self.work), "--papers-repo", str(self.repo),
            "--slug", "example", "--arxiv-id", "2601.00001", "--arxiv-date", "2026-01-01",
            "--arxiv-url", "https://arxiv.org/abs/2601.00001", "--translated-date", "2026-02-02",
            "--title-zh-tex", "标题", "--title-zh-plain", "标题", "--title-en", "Title",
            "--authors-html", "Joe", "--authors-short", "Joe", "--affiliations-html", "Lab",
            "--summary", "摘要", *options,
        ]
        if strict:
            argv.append("--require-reading-plan")
        return argv

    def build(self, *options, strict=True):
        argv = self.arguments(*options, strict=strict)
        with patch.object(sys, "argv", argv), contextlib.redirect_stdout(io.StringIO()):
            builder.main()

    def snapshot(self):
        return {p.relative_to(self.repo): p.read_bytes() for p in self.repo.rglob("*") if p.is_file()}

    def publish(self):
        for tool in ("gs", "pdfinfo", "pdftoppm"):
            if not shutil.which(tool):
                self.skipTest(f"Missing {tool}")
        self.build("--pdf", str(self.pdf), "--categories", "VLA,训练",
                   "--display-title", "短标题", "--overview", "简介")
        (self.paper / "custom.txt").write_text("用户文件", encoding="utf-8")

    def test_failed_review_keeps_previous_files_and_source(self):
        self.publish()
        before = self.snapshot()
        self.images("blue")
        original = self.pdf.read_bytes()
        self.plan.write_text('{"index_titles":{"fig-99":"错图"}}', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "fig-99"):
            self.build("--pdf", str(self.pdf))
        self.assertEqual(self.pdf.read_bytes(), original)
        self.assertEqual(self.snapshot(), before)

    def test_compression_failure_does_not_publish_partial_files(self):
        def interrupted(src, dst):
            dst.write_bytes(b"partial")
            raise OSError("interrupted")

        with patch.object(builder, "compress_pdf", interrupted), self.assertRaisesRegex(OSError, "interrupted"):
            self.build("--pdf", str(self.pdf))
        self.assertFalse(self.paper.exists())
        self.assertFalse(self.catalog.exists())

    def test_catalog_install_failure_rolls_back_other_files(self):
        self.publish()
        before = self.snapshot()
        self.images("blue")
        replace = Path.replace

        def fail_catalog(src, dest):
            if dest == self.catalog:
                raise OSError("catalog write failed")
            return replace(src, dest)

        with patch.object(Path, "replace", fail_catalog), self.assertRaisesRegex(OSError, "catalog write failed"):
            self.build("--pdf", str(self.pdf), "--categories", "New")
        self.assertEqual(self.snapshot(), before)

    def test_failed_pdf_inspection_keeps_earlier_catalog_and_files(self):
        self.publish()
        before = self.snapshot()
        with patch.object(builder.subprocess, "run", return_value=builder.subprocess.CompletedProcess(
                ["pdfinfo"], 1, stdout="", stderr="invalid PDF")), self.assertRaisesRegex(ValueError, "invalid PDF"):
            self.build("--categories", "New")
        self.assertEqual(self.snapshot(), before)

    def test_rebuild_reuses_metadata_plan_and_pdf(self):
        self.publish()
        before = json.loads(self.catalog.read_text(encoding="utf-8"))["papers"][0]
        original_pdf = (self.paper / self.pdf.name).read_bytes()
        self.plan.unlink()
        with patch.object(builder, "compress_pdf", side_effect=AssertionError("recompressed")):
            self.build()
            self.build("--pdf", str(self.paper / self.pdf.name))
        self.assertEqual(json.loads(self.catalog.read_text(encoding="utf-8"))["papers"], [before])
        self.assertEqual((self.paper / self.pdf.name).read_bytes(), original_pdf)
        self.assertIn('class="cat-chip">训练', (self.paper / "index.html").read_text(encoding="utf-8"))
        self.assertEqual((self.paper / "custom.txt").read_text(encoding="utf-8"), "用户文件")

    @unittest.skipUnless(os.name == "posix", "Directory locking requires POSIX")
    def test_parallel_builds_keep_both_entries_and_an_existing_paper(self):
        self.publish()
        before = {p: p.read_bytes() for p in self.paper.rglob("*") if p.is_file()}
        jobs = []
        for number in (2, 3):
            key = f"2601.0000{number}"
            argv = self.arguments("--slug", f"paper-{number}", "--arxiv-id", key,
                                  "--arxiv-url", f"https://arxiv.org/abs/{key}", "--pdf", str(self.pdf))
            jobs.append(subprocess.Popen([sys.executable, "-B", builder.__file__, *argv[1:]],
                                         stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True))
        results = [(job, job.communicate(timeout=30)[1]) for job in jobs]
        for job, errors in results:
            self.assertEqual(job.returncode, 0, errors)
        entries = json.loads(self.catalog.read_text(encoding="utf-8"))["papers"]
        self.assertCountEqual([p["id"] for p in entries], ["example", "paper-2", "paper-3"])
        self.assertEqual(before, {p: p.read_bytes() for p in self.paper.rglob("*") if p.is_file()})

    def test_new_release_requires_an_explicit_or_saved_plan(self):
        self.plan.unlink()
        with self.assertRaisesRegex(FileNotFoundError, "reading.json"):
            self.build()
        self.assertFalse(self.catalog.exists())

    def test_explicit_bad_pdf_path_does_not_fall_back(self):
        self.publish()
        before = self.snapshot()
        with self.assertRaises(FileNotFoundError):
            self.build("--pdf", str(self.work / "missing.pdf"))
        self.assertEqual(self.snapshot(), before)

    def test_slug_collision_does_not_overwrite_another_paper(self):
        self.publish()
        before = self.snapshot()
        with self.assertRaisesRegex(ValueError, "already belongs"):
            self.build("--arxiv-id", "2304.01234", "--arxiv-url", "https://arxiv.org/abs/2304.01234")
        self.assertEqual(self.snapshot(), before)

    def test_declared_bibliography_must_be_present_and_unambiguous(self):
        self.source.write_text(r"\begin{document}\cite{key}\bibliography{source}\end{document}", encoding="utf-8")
        entry = "@article{key, title={Title}}"
        (self.work / "other.bib").write_text(entry)
        with self.assertRaisesRegex(FileNotFoundError, "source.bib"):
            self.build()
        (self.work / "source.bib").write_text(entry + "\n" + entry)
        with self.assertRaisesRegex(ValueError, "Duplicate BibTeX"):
            self.build()
        self.assertFalse(self.catalog.exists())

    def test_missing_saved_pdf_does_not_clear_catalog_entry(self):
        self.publish()
        (self.paper / self.pdf.name).unlink()
        before = self.snapshot()
        with self.assertRaises(FileNotFoundError):
            self.build(strict=False)
        self.assertEqual(self.snapshot(), before)

    def test_strict_rejects_unresolved_references_and_missing_images(self):
        for body, key in [(r"\ref{lost}", "lost"), (r"\cite{unknown}", "unknown"),
                          (r"\input{missing}", "missing.tex"),
                          (r"\begin{figure}\includegraphics{absent.png}\end{figure}", "absent.png")]:
            with self.subTest(body=body):
                self.source.write_text(r"\begin{document}" + body + r"\end{document}", encoding="utf-8")
                with self.assertRaisesRegex((ValueError, FileNotFoundError), key):
                    self.build()
                self.assertFalse(self.paper.exists())

    def test_incomplete_document_is_not_published(self):
        self.source.write_text(r"\begin{document}没有结束标记", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "main.tex"):
            self.build(strict=False)
        self.assertFalse(self.paper.exists())

    def test_draft_still_allows_incomplete_references(self):
        self.plan.unlink()
        self.source.write_text(r"\begin{document}\ref{lost} \cite{unknown}\end{document}", encoding="utf-8")
        self.build(strict=False)
        self.assertIn('href="#bib-unknown"', (self.paper / "index.html").read_text(encoding="utf-8"))
