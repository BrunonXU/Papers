#!/usr/bin/env python3
"""Convert a ZA-Papers translated LaTeX paper into a fast arXiv-HTML-style web page."""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import filecmp
import io
import html
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from datetime import datetime
from PIL import Image


# ── Balanced brace helpers ──────────────────────────────────────────────
def read_group(text: str, pos: int, open_ch="{", close_ch="}") -> tuple[str, int]:
    """Read a balanced {...} or [...] group starting at pos (pointing to open_ch)."""
    assert pos < len(text) and text[pos] == open_ch, f"Expected {open_ch} at {pos}"
    depth = 0
    i = pos
    while i < len(text):
        ch = text[i]
        if ch == "\\" and i + 1 < len(text):
            i += 2
            continue
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return text[pos + 1 : i], i + 1
        i += 1
    raise ValueError(f"Unclosed {open_ch} at {pos}")


def skip_ws(text: str, pos: int) -> int:
    while pos < len(text) and text[pos] in " \t\r\n":
        pos += 1
    return pos


# ── BibTeX parser ───────────────────────────────────────────────────────
def parse_bibtex(bib_path: Path, *, strict=False) -> dict[str, dict[str, str]]:
    if not bib_path.is_file():
        return {}
    raw = bib_path.read_text(encoding="utf-8", errors="replace")
    entries: dict[str, dict[str, str]] = {}
    i = 0
    n = len(raw)
    while i < n:
        m = re.search(r"@(\w+)\s*\{\s*([^,\s]+)\s*,", raw[i:])
        if not m:
            break
        etype = m.group(1).lower()
        key = m.group(2).strip()
        start = i + m.start()
        brace_pos = raw.find("{", start)
        try:
            body, end = read_group(raw, brace_pos)
        except ValueError:
            if strict:
                raise ValueError(f"Unclosed BibTeX entry {key} in {bib_path}")
            break
        i = end
        # skip key,
        comma = body.find(",")
        body = body[comma + 1 :] if comma != -1 else ""
        fields: dict[str, str] = {"_type": etype}
        j = 0
        while j < len(body):
            fm = re.search(r"([A-Za-z0-9_-]+)\s*=\s*", body[j:])
            if not fm:
                break
            fname = fm.group(1).lower()
            vpos = j + fm.end()
            vpos = skip_ws(body, vpos)
            if vpos >= len(body):
                break
            if body[vpos] == "{":
                val, j = read_group(body, vpos)
            elif body[vpos] == '"':
                k = vpos + 1
                while k < len(body):
                    if body[k] == "\\" and k + 1 < len(body):
                        k += 2
                        continue
                    if body[k] == '"':
                        break
                    k += 1
                val = body[vpos + 1 : k]
                j = k + 1
            else:
                k = vpos
                while k < len(body) and body[k] not in ",\n\r":
                    k += 1
                val = body[vpos:k].strip()
                j = k
            fields[fname] = re.sub(r"\s+", " ", val).strip()
        if strict and key in entries:
            raise ValueError(f"Duplicate BibTeX key {key} in {bib_path}")
        entries[key] = fields
    return entries


def _decode_bib_accents(s: str) -> str:
    replacements = {
        r"{\'e}": "é", r"\'e": "é", r"{\'a}": "á", r"\'a": "á",
        r"{\'i}": "í", r"{\'o}": "ó", r"{\'u}": "ú",
        r"{\`e}": "è", r"{\`a}": "à",
        r"{\~n}": "ñ", r"\~n": "ñ", r"{\~a}": "ã",
        r"{\"u}": "ü", r"{\"o}": "ö", r"{\"a}": "ä",
        r"{\c{c}}": "ç", r"{\v{s}}": "š", r"{\v{c}}": "č",
        r"\%": "%", r"\&": "&", r"\_": "_",
    }
    for k, v in replacements.items():
        s = s.replace(k, v)
    return s


def clean_bib_text(s: str) -> str:
    # Preserve $...$ math spans intact for KaTeX while stripping BibTeX casing braces outside math
    parts = re.split(r"(\$[^$]+\$)", s)
    cleaned: list[str] = []
    for part in parts:
        if len(part) >= 2 and part.startswith("$") and part.endswith("$"):
            cleaned.append(html.escape(part, quote=False))
        else:
            p = _decode_bib_accents(part)
            p = p.replace("{", "").replace("}", "").replace("~", " ")
            p = p.replace("---", "—").replace("--", "–")
            p = re.sub(r"\\textit\s*([^\s]+)", r"\1", p)
            p = re.sub(r"\\emph\s*([^\s]+)", r"\1", p)
            cleaned.append(html.escape(p))
    return "".join(cleaned)


def format_authors_bib(author: str) -> str:
    if not author:
        return ""
    parts = [p.strip() for p in re.split(r"\s+and\s+", author) if p.strip()]
    formatted = []
    for p in parts:
        p = _decode_bib_accents(p).replace("{", "").replace("}", "")
        if p.lower() == "others":
            formatted.append("et al.")
            continue
        if "," in p:
            last, first = [x.strip() for x in p.split(",", 1)]
            formatted.append(f"{first} {last}")
        else:
            formatted.append(p)
    if formatted and formatted[-1] == "et al.":
        head = formatted[:-1][:6]
        return html.escape(", ".join(head) + ", et al.")
    if len(formatted) > 8:
        return html.escape(", ".join(formatted[:6]) + ", et al.")
    if len(formatted) > 1:
        return html.escape(", ".join(formatted[:-1]) + ", and " + formatted[-1])
    return html.escape(formatted[0])


def format_bib_entry(fields: dict[str, str]) -> str:
    parts = []
    if fields.get("author"):
        auth = format_authors_bib(fields["author"])
        parts.append(auth if auth.endswith(".") else auth + ".")
    if fields.get("title"):
        parts.append(f"<strong>{clean_bib_text(fields['title'])}.</strong>")
    venue = (
        fields.get("booktitle")
        or fields.get("journal")
        or fields.get("howpublished")
        or fields.get("institution")
        or ""
    )
    if venue:
        parts.append(f"<em>{clean_bib_text(venue)}</em>,")
    elif fields.get("eprint"):
        parts.append(f"<em>arXiv:{html.escape(fields['eprint'])}</em>,")
    if fields.get("note") and venue != fields.get("note"):
        parts.append(f"{clean_bib_text(fields['note'])},")
    if fields.get("year"):
        parts.append(html.escape(fields["year"]) + ".")
    if fields.get("url"):
        u = fields["url"].strip()
        parts.append(f'<a style="white-space:nowrap" href="{html.escape(u, quote=True)}" target="_blank" rel="noopener noreferrer">链接&nbsp;↗</a>')
    return " ".join(parts)


# ── Image optimization to WebP ──────────────────────────────────────────
class AssetManager:
    def __init__(self, work_dir: Path, assets_out: Path, *, strict=False):
        self.work_dir = work_dir
        self.assets_out = assets_out
        self.strict = strict
        self.assets_out.mkdir(parents=True, exist_ok=True)
        self.cache: dict[str, str] = {}
        self.outputs: set[str] = {"first-page.webp"}

    def convert(self, rel_path: str, max_width: int = 1600, quality: int = 84) -> str:
        key = f"{rel_path}|{max_width}|{quality}"
        if key in self.cache:
            return self.cache[key]
        src = self.work_dir / rel_path
        if not src.is_file():
            if self.strict:
                raise FileNotFoundError(f"Missing source image: {src}")
            return rel_path
        slug = re.sub(r"[^A-Za-z0-9_-]+", "_", rel_path.rsplit(".", 1)[0]).strip("_")
        # Different folders, scripts, extensions and sizes may flatten to one name.
        base = slug or "panel"
        out_name = f"{base}.webp"
        suffix = 1
        while out_name in self.outputs:
            suffix += 1
            out_name = f"{base}-{suffix}.webp"
        self.outputs.add(out_name)
        dst = self.assets_out / out_name
        if not dst.exists() or src.stat().st_mtime > dst.stat().st_mtime:
            if src.suffix.lower() == ".pdf":
                with tempfile.TemporaryDirectory() as td:
                    prefix = Path(td) / "page"
                    subprocess.run(
                        [
                            "pdftoppm", "-png",
                            "-scale-to", str(max_width),
                            "-singlefile",
                            str(src), str(prefix),
                        ],
                        check=True,
                    )
                    png_path = Path(f"{prefix}.png")
                    with Image.open(png_path) as im:
                        if im.mode not in ("RGB", "RGBA"):
                            im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
                        im.save(dst, format="WEBP", quality=quality, method=5)
            else:
                with Image.open(src) as im:
                    if im.mode not in ("RGB", "RGBA"):
                        im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
                    if im.width > max_width:
                        new_h = max(1, int(im.height * (max_width / im.width)))
                        im = im.resize((max_width, new_h), Image.LANCZOS)
                    im.save(dst, format="WEBP", quality=quality, method=5)
        rel_out = f"assets/{out_name}"
        self.cache[key] = rel_out
        return rel_out

    def image(self, path: str, width: int, alt: str, attrs: str, quality: int = 84) -> str:
        """Reserve image space before lazy loading to keep text anchors in place."""
        src = self.convert(path, max_width=width, quality=quality)
        dimensions = ""
        if (self.work_dir / path).is_file():
            with Image.open(self.assets_out / Path(src).name) as im:
                dimensions = f' width="{im.width}" height="{im.height}"'
        return f'<img src="{html.escape(src)}" alt="{html.escape(alt)}" {attrs}{dimensions}>'


# ── Converter ───────────────────────────────────────────────────────────
class TexToArxivHTML:
    def __init__(self, work_dir: Path, assets: AssetManager, bib: dict[str, dict[str, str]], *, strict=False):
        self.work_dir = work_dir
        self.assets = assets
        self.bib = bib
        self.strict = strict
        self.macros: dict[str, str] = {
            r"\piRLinf": r"\pi_{\mathrm{RLinf}}",
        }
        self.toc: list[dict] = []
        self.labels: dict[str, tuple[str, str]] = {}  # label -> (anchor_id, display_num)
        self.cite_order: list[str] = []
        self.cite_index: dict[str, int] = {}
        self.sec_num = 0
        self.subsec_num = 0
        self.unnum_sec = 0
        self.para_num = 0
        self.paragraph_ids: set[str] = set()
        self.in_appendix = False
        self.fig_num = 0
        self.tab_num = 0
        self.eq_num = 0
        self.first_fig_done = False

    def expand_inputs(self, tex_path: Path, parents=()) -> str:
        tex_path = tex_path.resolve()
        if tex_path in parents:
            raise ValueError(f"Circular LaTeX input: {tex_path}")
        text = tex_path.read_text(encoding="utf-8")
        # A listing is verbatim: % can be modulo and \input is sample text.
        # Only mask blocks that actually start outside a commented line.
        literals = []
        def hold(match):
            literals.append(match[0])
            return f"\x00listing{len(literals)-1}\x00"
        text = re.sub(r"^[ \t]*\\begin\{lstlisting\}.*?\\end\{lstlisting\}",
                      hold, text, flags=re.S | re.M)
        # strip % comments (preserving \%)
        lines = []
        for line in text.splitlines():
            out = []
            i = 0
            while i < len(line):
                if line[i] == "\\" and i + 1 < len(line):
                    out.append(line[i : i + 2])
                    i += 2
                    continue
                if line[i] == "%":
                    break
                out.append(line[i])
                i += 1
            lines.append("".join(out))
        text = "\n".join(lines)

        def repl(m):
            target = m.group(1).strip()
            if not target.endswith(".tex"):
                target += ".tex"
            p = self.work_dir / target
            if self.strict and not p.is_file():
                raise FileNotFoundError(f"Missing LaTeX input: {p}")
            return self.expand_inputs(p, parents + (tex_path,)) if p.is_file() else ""

        text = re.sub(r"\\(?:input|include)\s*\{([^}]+)\}", repl, text)
        return re.sub(r"\x00listing(\d+)\x00", lambda m: literals[int(m[1])], text)

    def cite_number(self, key: str) -> int:
        key = key.strip()
        if key not in self.cite_index:
            self.cite_order.append(key)
            self.cite_index[key] = len(self.cite_order)
        return self.cite_index[key]

    def expand_math_macros(self, math_str: str) -> str:
        for k, v in self.macros.items():
            math_str = math_str.replace(k, v)
        return math_str

    def inline_to_html(self, s: str) -> str:
        """Convert inline LaTeX markup to HTML, preserving KaTeX $...$ math verbatim."""
        out: list[str] = []
        i = 0
        n = len(s)
        while i < n:
            ch = s[i]
            # Inline math $...$
            if ch == "$":
                if i + 1 < n and s[i + 1] == "$":
                    end = s.find("$$", i + 2)
                    if end != -1:
                        inner = self.expand_math_macros(s[i + 2 : end])
                        out.append(f"$${html.escape(inner, quote=False)}$$")
                        i = end + 2
                        continue
                j = i + 1
                while j < n:
                    if s[j] == "\\" and j + 1 < n:
                        j += 2
                        continue
                    if s[j] == "$":
                        break
                    j += 1
                if j < n and s[j] == "$":
                    inner = self.expand_math_macros(s[i + 1 : j])
                    out.append(f"${html.escape(inner, quote=False)}$")
                    i = j + 1
                    continue

            if ch == "~":
                out.append("&nbsp;")
                i += 1
                continue

            if ch == "\\" and i + 1 < n:
                nxt = s[i + 1]
                if nxt in "([":
                    closing = r"\)" if nxt == "(" else r"\]"
                    end = s.find(closing, i + 2)
                    if end >= 0:
                        inner = self.expand_math_macros(s[i + 2:end])
                        out.append(s[i:i+2] + html.escape(inner, quote=False) + closing)
                        i = end + 2
                        continue
                    if self.strict:
                        raise ValueError(f"Missing math delimiter {closing}")
                # Escaped single characters
                if nxt in "%_&$#{}":
                    out.append(html.escape(nxt))
                    i += 2
                    continue
                if nxt == ",":
                    out.append("&#8239;")
                    i += 2
                    continue
                if nxt == " ":
                    out.append(" ")
                    i += 2
                    continue
                if nxt == "\\":
                    out.append("<br>")
                    i += 2
                    continue
                # Command name
                cm = re.match(r"\\([A-Za-z]+)\*?", s[i:])
                if cm:
                    cmd = cm.group(1)
                    j = i + len(cm.group(0))
                    # Commands taking 0 args
                    if cmd in ("noindent", "centering", "raggedright", "small", "footnotesize", "scriptsize",
                               "normalsize", "large", "Large", "LARGE", "par", "hfill",
                               "quad", "qquad", "enspace", "selectfont", "sffamily", "bfseries"):
                        if cmd in ("quad", "enspace"):
                            out.append("&ensp;")
                        elif cmd == "qquad":
                            out.append("&emsp;")
                        elif cmd == "par":
                            out.append('<span class="soft-break" aria-hidden="true"></span>')
                        i = j
                        continue
                    if cmd == "newline":
                        out.append("<br>")
                        i = j
                        continue
                    if cmd == "piRLinf":
                        out.append(r"$\pi_{\mathrm{RLinf}}$")
                        i = j
                        continue

                    # Skip optional [...] if present before {...}
                    opt = None
                    j_ws = skip_ws(s, j)
                    if j_ws < n and s[j_ws] == "[":
                        opt, j = read_group(s, j_ws, "[", "]")
                        j_ws = skip_ws(s, j)

                    if cmd == "kw" and j_ws < n and s[j_ws] == "{":
                        en, j2 = read_group(s, j_ws)
                        zh, j3 = read_group(s, skip_ws(s, j2))
                        out.append(f'<span class="kw-en">{self.inline_to_html(en)}</span>（{self.inline_to_html(zh)}）')
                        i = j3
                        continue
                    if cmd == "kwa" and j_ws < n and s[j_ws] == "{":
                        en, j2 = read_group(s, j_ws)
                        zh, j3 = read_group(s, skip_ws(s, j2))
                        ab, j4 = read_group(s, skip_ws(s, j3))
                        out.append(f'<span class="kw-en">{self.inline_to_html(en)}</span>（{self.inline_to_html(zh)}，{self.inline_to_html(ab)}）')
                        i = j4
                        continue
                    if cmd == "kwo" and j_ws < n and s[j_ws] == "{":
                        en, j2 = read_group(s, j_ws)
                        out.append(f'<span class="kw-en">{self.inline_to_html(en)}</span>')
                        i = j2
                        continue
                    if cmd == "texorpdfstring" and j_ws < n and s[j_ws] == "{":
                        a1, j2 = read_group(s, j_ws)
                        _, j3 = read_group(s, skip_ws(s, j2))
                        out.append(self.inline_to_html(a1))
                        i = j3
                        continue
                    if cmd == "href" and j_ws < n and s[j_ws] == "{":
                        url, j2 = read_group(s, j_ws)
                        lbl, j3 = read_group(s, skip_ws(s, j2))
                        out.append(f'<a href="{html.escape(url, quote=True)}" target="_blank" rel="noopener noreferrer">{self.inline_to_html(lbl)}</a>')
                        i = j3
                        continue
                    if cmd == "url" and j_ws < n and s[j_ws] == "{":
                        url, j2 = read_group(s, j_ws)
                        out.append(f'<a href="{html.escape(url, quote=True)}" target="_blank" rel="noopener noreferrer">{html.escape(url)}</a>')
                        i = j2
                        continue
                    if cmd in ("textbf", "mathbf") and j_ws < n and s[j_ws] == "{":
                        arg, j2 = read_group(s, j_ws)
                        out.append(f"<strong>{self.inline_to_html(arg)}</strong>")
                        i = j2
                        continue
                    if cmd in ("emph", "textit") and j_ws < n and s[j_ws] == "{":
                        arg, j2 = read_group(s, j_ws)
                        out.append(f"<em>{self.inline_to_html(arg)}</em>")
                        i = j2
                        continue
                    if cmd == "textsc" and j_ws < n and s[j_ws] == "{":
                        arg, j2 = read_group(s, j_ws)
                        out.append(f'<span class="sc">{self.inline_to_html(arg)}</span>')
                        i = j2
                        continue
                    if cmd == "texttt" and j_ws < n and s[j_ws] == "{":
                        arg, j2 = read_group(s, j_ws)
                        out.append(f"<code>{self.inline_to_html(arg)}</code>")
                        i = j2
                        continue
                    if cmd == "footnote" and j_ws < n and s[j_ws] == "{":
                        note, i = read_group(s, j_ws)
                        out.append(f'<small class="paper-footnote">（注：{self.inline_to_html(note)}）</small>')
                        continue
                    if cmd == "textsuperscript" and j_ws < n and s[j_ws] == "{":
                        arg, j2 = read_group(s, j_ws)
                        out.append(f"<sup>{self.inline_to_html(arg)}</sup>")
                        i = j2
                        continue
                    if cmd == "shortstack" and j_ws < n and s[j_ws] == "{":
                        arg, j2 = read_group(s, j_ws)
                        out.append(self.inline_to_html(arg))
                        i = j2
                        continue
                    if cmd == "hypertarget" and j_ws < n and s[j_ws] == "{":
                        tid, j2 = read_group(s, j_ws)
                        lbl, j3 = read_group(s, skip_ws(s, j2))
                        out.append(f'<span id="{html.escape(tid.strip(), quote=True)}">{self.inline_to_html(lbl)}</span>')
                        i = j3
                        continue
                    if cmd == "hyperlink" and j_ws < n and s[j_ws] == "{":
                        tid, j2 = read_group(s, j_ws)
                        lbl, j3 = read_group(s, skip_ws(s, j2))
                        out.append(f'<a href="#{html.escape(tid.strip(), quote=True)}">{self.inline_to_html(lbl)}</a>')
                        i = j3
                        continue
                    if cmd == "textcolor" and j_ws < n and s[j_ws] == "{":
                        color, j2 = read_group(s, j_ws)
                        txt, j3 = read_group(s, skip_ws(s, j2))
                        content = self.inline_to_html(txt)
                        # Some ablation tables distinguish supplemental trials by tone.
                        out.append(f'<span class="muted-value">{content}</span>'
                                   if color.strip() in ("gray", "grey") else content)
                        i = j3
                        continue
                    if cmd == "uline" and j_ws < n and s[j_ws] == "{":
                        arg, j2 = read_group(s, j_ws)
                        out.append(f'<span class="kw-en">{self.inline_to_html(arg)}</span>')
                        i = j2
                        continue
                    if cmd in ("citep", "cite", "citet"):
                        notes = [self.inline_to_html(opt)] if opt is not None else []
                        while j_ws < n and s[j_ws] == "[":
                            note, j_ws = read_group(s, j_ws, "[", "]")
                            notes.append(self.inline_to_html(note))
                            j_ws = skip_ws(s, j_ws)
                        if j_ws >= n or s[j_ws] != "{":
                            if self.strict:
                                raise ValueError(f"Missing citation key for {cmd}")
                            i = j_ws
                            continue
                        keys_raw, j2 = read_group(s, j_ws)
                        keys = [k.strip() for k in keys_raw.split(",") if k.strip()]
                        nums = [(k, self.cite_number(k)) for k in keys]
                        nums.sort(key=lambda kv: kv[1])
                        links = [f'<a class="cite-link" href="#bib-{html.escape(k, quote=True)}">{num}</a>' for k, num in nums]
                        prefix = notes[0] + " " if len(notes) == 2 and notes[0] else ""
                        suffix = ", " + notes[-1] if notes and notes[-1] else ""
                        out.append("[" + prefix + ", ".join(links) + suffix + "]")
                        i = j2
                        continue
                    if cmd in ("ref", "eqref") and j_ws < n and s[j_ws] == "{":
                        lbl, j2 = read_group(s, j_ws)
                        token = f"@@REF:{lbl.strip()}@@"
                        out.append(f"({token})" if cmd == "eqref" else token)
                        i = j2
                        continue
                    if cmd == "label" and j_ws < n and s[j_ws] == "{":
                        _, j2 = read_group(s, j_ws)
                        i = j2
                        continue
                    if cmd in ("vspace", "hspace", "color", "linespread", "setlength", "renewcommand", "markboth") and j_ws < n and s[j_ws] == "{":
                        _, j2 = read_group(s, j_ws)
                        if cmd in ("setlength", "renewcommand", "markboth") and skip_ws(s, j2) < n and s[skip_ws(s, j2)] == "{":
                            _, j2 = read_group(s, skip_ws(s, j2))
                        i = j2
                        continue
                    if self.strict and cmd.lower() in {"cref", "autoref", "pageref", "citealt", "citealp",
                                                       "parencite", "textcite", "printbibliography", "nocite",
                                                       "includegraphics"}:
                        raise ValueError(f"Unsupported \\{cmd} here. Normalize it in the LaTeX work copy.")
                    # Fallback: unwrap unknown single-arg command if braced
                    if j_ws < n and s[j_ws] == "{":
                        arg, j2 = read_group(s, j_ws)
                        out.append(self.inline_to_html(arg))
                        i = j2
                        continue
                    i = j
                    continue

            # Dashes & quotes
            if s.startswith("---", i):
                out.append("—")
                i += 3
                continue
            if s.startswith("--", i):
                out.append("–")
                i += 2
                continue
            if s.startswith("``", i):
                out.append("“")
                i += 2
                continue
            if s.startswith("''", i):
                out.append("”")
                i += 2
                continue
            if ch in "{}":
                i += 1
                continue

            out.append(html.escape(ch))
            i += 1
        return "".join(out)

    def strip_tags(self, h: str) -> str:
        t = re.sub(r"<[^>]+>", "", h)
        return html.unescape(re.sub(r"\s+", " ", t)).strip()

    def render_figure(self, body: str) -> str:
        self.fig_num += 1
        fnum = self.fig_num
        anchor = f"fig-{fnum}"
        # A frontispiece belongs in the outline. A figure inside a chapter
        # must not start a new section and steal that chapter's subsections.
        if fnum == 1 and all(item.get("id") == "sec-abstract" for item in self.toc):
            self.toc.append({"id": anchor, "level": 1, "title": "图 1"})
        panels = re.compile(r"\\begin\{subfigure\}.*?\\end\{subfigure\}", re.S)
        outer = panels.sub("", body)
        lm = re.search(r"\\label\{([^}]+)\}", outer)
        if lm:
            self.labels[lm.group(1).strip()] = (anchor, str(fnum))
        caption_html = ""
        caption = re.compile(r"\\caption\s*(?:\[[^\]]*\]\s*)?\{")
        cm = caption.search(outer)
        if cm:
            cap_raw, cap_end = read_group(outer, cm.end() - 1)
            caption_html = self.inline_to_html(cap_raw)

        def load_attr():
            if self.first_fig_done or self.in_appendix:
                return 'loading="lazy" decoding="async"'
            self.first_fig_done = True
            return 'loading="eager" fetchpriority="high"'

        # Case 1: subfigure blocks
        subfigs = panels.findall(body)
        content_parts: list[str] = []
        if subfigs:
            cols = min(len(subfigs), 3)
            cells = []
            for sf in subfigs:
                im = re.search(r"\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}", sf)
                if not im:
                    continue
                image = self.assets.image(im.group(1).strip(), 900, f"图 {fnum}", load_attr())
                subcap = ""
                scm = caption.search(sf)
                if scm:
                    sc_raw, _ = read_group(sf, scm.end() - 1)
                    subcap = f'<div class="fig-subcap">{self.inline_to_html(sc_raw)}</div>'
                cells.append(f'<div>{image}{subcap}</div>')
            content_parts.append(f'<div class="fig-grid cols-{cols}">{"".join(cells)}</div>')
        else:
            # Case 2: tabular image grid (e.g. Fig 3 with headers or Fig 10 2x2)
            tm = re.search(r"\\begin\{tabular\}\{([^}]+)\}(.*?)\\end\{tabular\}", body, flags=re.S)
            if tm:
                colspec = re.sub(r"[^lcrp]", "", tm.group(1))
                ncols = max(1, len(colspec))
                rows = [r.strip() for r in tm.group(2).split(r"\\") if r.strip()]
                # Detect if first row is text headers and second row is images
                has_img = [bool(re.search(r"\\includegraphics", r)) for r in rows]
                if len(rows) == 2 and not has_img[0] and has_img[1]:
                    heads = [c.strip() for c in rows[0].split("&")]
                    imgs = [c.strip() for c in rows[1].split("&")]
                    cells = []
                    for hd, ic in zip(heads, imgs):
                        im = re.search(r"\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}", ic)
                        if not im:
                            continue
                        label = self.inline_to_html(hd)
                        image = self.assets.image(im.group(1).strip(), 640, self.strip_tags(label), load_attr())
                        cells.append(f'<div><div class="fig-cell-head">{label}</div>{image}</div>')
                    content_parts.append(f'<div class="fig-grid cols-{ncols}">{"".join(cells)}</div>')
                else:
                    for row in rows:
                        imgs = re.findall(r"\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}", row)
                        if not imgs:
                            continue
                        cells = []
                        mw = 900 if ncols <= 2 else 640
                        for ip in imgs:
                            image = self.assets.image(ip.strip(), mw, f"图 {fnum}", load_attr())
                            cells.append(f'<div>{image}</div>')
                        content_parts.append(f'<div class="fig-grid cols-{len(imgs)}">{"".join(cells)}</div>')
            else:
                # Case 3: direct image rows separated by \vspace or \makebox row labels
                body_no_cap = body[:cm.start()] + body[cap_end:] if cm else body
                pending_imgs: list[str] = []

                def flush_imgs():
                    if not pending_imgs:
                        return
                    k = len(pending_imgs)
                    cls = f"cols-{k}" if k in (2, 3, 6) else ("cols-3" if k > 3 else "")
                    mw = 1600 if k == 1 else (720 if k <= 3 else 520)
                    images = [self.assets.image(p, mw, f"图 {fnum}", load_attr()) for p in pending_imgs]
                    if k == 1:
                        content_parts.append(images[0])
                    else:
                        cells = [f'<div>{image}</div>' for image in images]
                        content_parts.append(f'<div class="fig-grid {cls}">{"".join(cells)}</div>')
                    pending_imgs.clear()

                pos = 0
                bn = len(body_no_cap)
                while pos < bn:
                    if body_no_cap.startswith(r"\makebox", pos):
                        flush_imgs()
                        j = pos + len(r"\makebox")
                        while j < bn and body_no_cap[j] in " \t\r\n[":
                            j = skip_ws(body_no_cap, j)
                            if j < bn and body_no_cap[j] == "[":
                                _, j = read_group(body_no_cap, j, "[", "]")
                            else:
                                break
                        j = skip_ws(body_no_cap, j)
                        if j < bn and body_no_cap[j] == "{":
                            lbl_raw, j = read_group(body_no_cap, j)
                            content_parts.append(f'<div class="fig-row-label">{self.inline_to_html(lbl_raw)}</div>')
                        pos = j
                        continue
                    if body_no_cap.startswith(r"\vspace", pos):
                        flush_imgs()
                        j = skip_ws(body_no_cap, pos + len(r"\vspace"))
                        if j < bn and body_no_cap[j] == "{":
                            _, j = read_group(body_no_cap, j)
                        pos = j
                        continue
                    if body_no_cap.startswith(r"\includegraphics", pos):
                        j = skip_ws(body_no_cap, pos + len(r"\includegraphics"))
                        if j < bn and body_no_cap[j] == "[":
                            _, j = read_group(body_no_cap, j, "[", "]")
                        j = skip_ws(body_no_cap, j)
                        if j < bn and body_no_cap[j] == "{":
                            ip, j = read_group(body_no_cap, j)
                            pending_imgs.append(ip.strip())
                        pos = j
                        continue
                    pos += 1
                flush_imgs()

        if self.strict:
            expected = len(re.findall(r"\\includegraphics\b", body))
            actual = sum(part.count("<img ") for part in content_parts)
            if not actual or actual != expected:
                raise ValueError(f"{anchor}: rendered {actual} of {expected} source panels. Check figure layout.")
        return (
            f'<figure class="paper-figure" id="{anchor}">\n'
            + "\n".join(content_parts)
            + f'\n<figcaption><strong>图 {fnum}：</strong>{caption_html}</figcaption>\n'
            + "</figure>"
        )

    def render_table(self, body: str) -> str:
        self.tab_num += 1
        tnum = self.tab_num
        anchor = f"tab-{tnum}"
        lm = re.search(r"\\label\{([^}]+)\}", body)
        if lm:
            self.labels[lm.group(1).strip()] = (anchor, str(tnum))
        caption_html = ""
        cm = re.search(r"\\caption\s*(?:\[[^\]]*\]\s*)?\{", body)
        if cm:
            cap_raw, _ = read_group(body, cm.end() - 1)
            caption_html = self.inline_to_html(cap_raw)

        # Find tabular environment
        tb_start = body.find(r"\begin{tabular}")
        tb_end = body.find(r"\end{tabular}")
        if self.strict and (body.count(r"\begin{tabular}") != 1 or tb_end < tb_start):
            raise ValueError(f"{anchor}: expected one tabular. Normalize the table in the LaTeX work copy.")
        if tb_start == -1 or tb_end == -1:
            return ""
        colspec_pos = body.find("{", tb_start + len(r"\begin{tabular}"))
        colspec_raw, inner_start = read_group(body, colspec_pos)
        inner = body[inner_start:tb_end]

        # Extract column alignment hints (c/r -> numeric center)
        def alignments(spec):
            spec = re.sub(r"@\{[^}]*\}", "", spec)
            return re.findall("[lcr]", re.sub(r"p\{[^}]*\}", "l", spec))

        col_align = alignments(colspec_raw)

        def unpack_cell(cell, align):
            # Both the format (@{}l) and the contents can contain nested braces.
            width = height = 1
            while match := re.match(r"\\(multicolumn|multirow)\b", cell):
                pos = match.end()
                args = []
                for _ in range(3):
                    pos = skip_ws(cell, pos)
                    if not cell.startswith("{", pos):
                        break
                    value, pos = read_group(cell, pos)
                    args.append(value.strip())
                if len(args) != 3 or cell[pos:].strip() or not re.fullmatch(r"[1-9]\d*", args[0]):
                    if self.strict:
                        raise ValueError(f"{anchor}: unsupported {match[1]} cell: {cell}")
                    break
                count, spec, cell = args
                if match[1] == "multicolumn":
                    width = int(count)
                    align = next(iter(alignments(spec)), "l")
                else:
                    height = int(count)
            return cell, align, width, height

        # Split rows by \\ (outside braces)
        rows_raw: list[str] = []
        buf: list[str] = []
        depth = 0
        i = 0
        while i < len(inner):
            if inner[i] == "{":
                depth += 1
            elif inner[i] == "}":
                depth = max(0, depth - 1)
            if depth == 0 and inner.startswith(r"\\", i):
                rows_raw.append("".join(buf))
                buf = []
                i += 2
                # skip optional [0.4em]
                if i < len(inner) and inner[i] == "[":
                    _, i = read_group(inner, i, "[", "]")
                continue
            buf.append(inner[i])
            i += 1
        if "".join(buf).strip():
            rows_raw.append("".join(buf))

        thead_rows: list[str] = []
        tbody_rows: list[str] = []
        in_body = False
        pending_rule = False
        occupied_until: dict[int, int] = {}
        for rr in rows_raw:
            r = rr.strip()
            if not r:
                continue
            pending_rule |= r"\midrule" in r
            r, partial_rules = re.subn(r"\\cmidrule\s*(?:\([^)]*\)\s*)?\{\s*\d+\s*-\s*\d+\s*\}", "", r)
            r = r.replace(r"\toprule", "").replace(r"\bottomrule", "").replace(r"\midrule", "").strip()
            if not r:
                continue
            # A partial rule or a continuing header rowspan introduces a
            # second header tier. Plain tables still use a single header row.
            row = len(thead_rows) + len(tbody_rows)
            if row and not partial_rules and not any(end > row for end in occupied_until.values()):
                in_body = True
            # Split cells by unescaped &
            cells = re.split(r"(?<!\\)&", r)
            group = len(cells) == 1 and r"\multicolumn" in cells[0]
            tag = "th" if not in_body else "td"
            classes = ["group-row"] if group else []
            if in_body and pending_rule:
                classes.append("rule-above")
            tr_cls = f' class="{" ".join(classes)}"' if classes else ""
            pending_rule = False
            tds = []
            col = 0
            for raw in cells:
                align = col_align[col] if col < len(col_align) else "l"
                cell, align, width, height = unpack_cell(raw.strip(), align)
                columns = range(col, col + width)
                col += width
                # LaTeX requires empty placeholders under a multirow. HTML
                # already reserves those columns. Keep unrelated empty cells.
                if any(occupied_until.get(c, 0) > row for c in columns):
                    if not cell and all(occupied_until.get(c, 0) > row for c in columns):
                        continue
                    if self.strict:
                        raise ValueError(f"{anchor}: overlapping multirow in row {row + 1}")
                attrs = ' class="num"' if not group and align in ("c", "r") else ""
                if width > 1 or group:
                    attrs += f' colspan="{width}"'
                    if not in_body:
                        attrs += ' scope="colgroup"'
                elif columns.start != len(tds):
                    # cellIndex counts DOM siblings, not columns covered by earlier spans.
                    attrs += f' data-col="{columns.start}"'
                if height > 1:
                    attrs += f' rowspan="{height}"'
                    for c in columns:
                        occupied_until[c] = row + height
                tds.append(f"<{tag}{attrs}>{self.inline_to_html(cell)}</{tag}>")
            row_html = f"<tr{tr_cls}>{''.join(tds)}</tr>"
            (tbody_rows if in_body else thead_rows).append(row_html)

        if self.strict and not thead_rows:
            raise ValueError(f"{anchor}: empty table or missing header")
        if self.strict and any(end > len(thead_rows) + len(tbody_rows) for end in occupied_until.values()):
            raise ValueError(f"{anchor}: multirow extends past the last row")
        return (
            f'<div class="paper-table-block" id="{anchor}">\n'
            f'  <div class="table-caption"><strong>表 {tnum}：</strong>{caption_html}</div>\n'
            f'  <div class="table-scroll"><table class="paper-table">\n'
            f'    <thead>{"".join(thead_rows)}</thead>\n'
            f'    <tbody>{"".join(tbody_rows)}</tbody>\n'
            f'  </table></div>\n'
            f'</div>'
        )

    def render_listing(self, body: str) -> str:
        # Handle (*@\textbf{...}@*) escapeinside from listings
        def repl_esc(m):
            inner = m.group(1)
            bm = re.match(r"\\textbf\{(.*)\}$", inner.strip())
            if bm:
                return "@@BOLD_S@@" + bm.group(1).replace(r"\_", "_") + "@@BOLD_E@@"
            return inner
        text = re.sub(r"\(\*@(.*?)@\*\)", repl_esc, body, flags=re.S)
        escaped = html.escape(text.strip("\n"))
        escaped = escaped.replace("@@BOLD_S@@", "<strong>").replace("@@BOLD_E@@", "</strong>")
        return f'<pre class="paper-listing"><code>{escaped}</code></pre>'

    def render_equation(self, body: str) -> str:
        self.eq_num += 1
        enum = self.eq_num
        anchor = f"eq-{enum}"
        lm = re.search(r"\\label\{([^}]+)\}", body)
        if lm:
            self.labels[lm.group(1).strip()] = (anchor, str(enum))
        math_clean = re.sub(r"\\label\{[^}]+\}", "", body).strip()
        math_clean = self.expand_math_macros(math_clean)
        return (
            f'<div class="eq-block" id="{anchor}">'
            f'<div class="eq-body">$${html.escape(math_clean, quote=False)}$$</div>'
            f'<div class="eq-num">({enum})</div>'
            f'</div>'
        )

    def render_list(self, body: str, ordered: bool = False) -> str:
        # strip optional [leftmargin=...] at start
        body = body.strip()
        if body.startswith("["):
            _, pos = read_group(body, 0, "[", "]")
            body = body[pos:]
        items = re.split(r"\\item\b", body)
        lis = [f"<li>{self.inline_to_html(it.strip())}</li>" for it in items if it.strip()]
        tag = "ol" if ordered else "ul"
        return f"<{tag}>\n" + "\n".join(lis) + f"\n</{tag}>"

    def parse_body(self, body: str) -> str:
        # Tokenize top-level environments and sectioning commands
        blocks: list[str] = []
        i = 0
        n = len(body)
        para_buf: list[str] = []

        def flush_para():
            raw = "".join(para_buf).strip()
            para_buf.clear()
            if not raw:
                return
            # Split by blank lines into paragraphs
            for chunk in re.split(r"\n\s*\n+", raw):
                c = chunk.strip()
                if not c:
                    continue
                # Strip pure layout directives (including stray braces around bibliography formatting)
                c_test = c.strip("{} \t\n\r")
                if not c_test or re.fullmatch(r"(\\(?:clearpage|newpage|thispagestyle\{[^}]*\}|maketitle|noindent|raggedright|small|footnotesize|selectfont|linespread\{[^}]*\}|vspace\{[^}]*\}|bibliographystyle\{[^}]*\}|bibliography\{[^}]*\}|setlength\{[^}]*\}\{[^}]*\}|renewcommand\{[^}]*\}(?:\[\d+\])?\{[^}]*\}|markboth\{[^}]*\}\{[^}]*\}|label\{[^}]*\}|begin\{minipage\}\{[^}]*\}|end\{minipage\})\s*)+", c_test):
                    continue
                # Strip stray minipage wrappers around blocks
                c = re.sub(r"\\noindent\\begin\{minipage\}\{\\linewidth\}|\\end\{minipage\}", "", c).strip()
                if not c:
                    continue
                # Check leading \paragraph{...}
                pm = re.match(r"\\paragraph\s*\{", c)
                if pm:
                    ptitle, pend = read_group(c, pm.end() - 1)
                    rest = c[pend:].strip()
                    # Check optional \label right after \paragraph
                    lm = re.match(r"\\label\{([^}]+)\}\s*", rest)
                    if lm:
                        rest = rest[lm.end() :]
                    self.para_num += 1
                    # Appendix numbering restarts. Preserve the first link for old bookmarks.
                    base_id = f"para-{self.sec_num}-{self.subsec_num}-{self.para_num}"
                    pid = base_id
                    suffix = 1
                    while pid in self.paragraph_ids:
                        suffix += 1
                        pid = f"{base_id}-{suffix}"
                    self.paragraph_ids.add(pid)
                    ptitle_html = self.inline_to_html(ptitle)
                    ptitle_plain = self.strip_tags(ptitle_html).rstrip("。.:：")
                    # Add meaningful paragraph anchors to left TOC (level 3)
                    if len(ptitle_plain) <= 52:
                        self.toc.append({"id": pid, "level": 3, "title": ptitle_plain})
                    blocks.append(f'<p id="{pid}"><span class="para-lead">{ptitle_html}</span> {self.inline_to_html(rest)}</p>')
                else:
                    blocks.append(f"<p>{self.inline_to_html(c)}</p>")

        env_pat = re.compile(r"\\begin\{(abstract|figure\*?|table\*?|lstlisting|equation\*?|itemize|enumerate)\}")
        unsupported = re.compile(r"\\begin\{(align\*?|gather\*?|multline\*?|eqnarray\*?|longtable|tabularx?|thebibliography)\}")
        cmd_pat = re.compile(r"\\(appendix|section\*?|subsection\*?|subsubsection\*?|markboth|bibliography|nocite|clearpage|newpage|maketitle|thispagestyle)(?![A-Za-z])")

        while i < n:
            # Check for environment start at i
            if body[i] == "\\":
                layout = re.match(r"\\(?:(?:begin|end)\{samepage\}|bibliographystyle\{[^}]*\})", body[i:i+128])
                if layout:
                    i += layout.end()
                    continue
                # Running headers can include paragraph marks and #1 placeholders.
                running = re.match(r"\\renewcommand\*?\s*\{\\(?:sub)*sectionmark\}\s*(?:\[1\]\s*)?(?=\{)",body[i:i+96])
                if running:
                    _, i = read_group(body, i + running.end())
                    continue
                if self.strict and (bad := unsupported.match(body, i)):
                    raise ValueError(f"Normalize unsupported environment {bad[1]} in the LaTeX work copy.")
                em = env_pat.match(body, i)
                if em:
                    env = em.group(1)
                    end_tag = f"\\end{{{env}}}"
                    end_pos = body.find(end_tag, em.end())
                    if end_pos == -1 and self.strict:
                        raise ValueError(f"Missing {end_tag}")
                    if end_pos != -1:
                        flush_para()
                        inner = body[em.end() : end_pos]
                        # Skip optional [...] right after \begin{env}
                        inner_s = inner.lstrip()
                        if env in ("figure", "figure*", "table", "table*", "lstlisting") and inner_s.startswith("["):
                            _, after_opt = read_group(inner_s, 0, "[", "]")
                            inner = inner_s[after_opt:]
                        if env == "abstract":
                            blocks.append(
                                '<section class="paper-abstract" id="sec-abstract">\n'
                                '  <h2>摘 要</h2>\n'
                                f'  <p>{self.inline_to_html(inner.strip())}</p>\n'
                                '</section>'
                            )
                            self.toc.append({"id": "sec-abstract", "level": 1, "title": "摘要"})
                        elif env.startswith("figure"):
                            blocks.append(self.render_figure(inner))
                        elif env.startswith("table"):
                            blocks.append(self.render_table(inner))
                        elif env == "lstlisting":
                            blocks.append(self.render_listing(inner))
                        elif env == "equation":
                            blocks.append(self.render_equation(inner))
                        elif env == "equation*":
                            math = self.expand_math_macros(inner.strip())
                            blocks.append('<div class="eq-block"><div class="eq-body">$$'
                                          + html.escape(math, quote=False) + '$$</div></div>')
                        elif env == "itemize":
                            blocks.append(self.render_list(inner, ordered=False))
                        elif env == "enumerate":
                            blocks.append(self.render_list(inner, ordered=True))
                        i = end_pos + len(end_tag)
                        continue

                cm = cmd_pat.match(body, i)
                if cm:
                    cmd = cm.group(1)
                    j = cm.end()
                    if cmd == "appendix":
                        flush_para()
                        self.in_appendix = True
                        self.sec_num = 0
                        self.subsec_num = 0
                        self.toc.append({"divider": "附录"})
                        i = j
                        continue
                    if cmd in ("clearpage", "newpage", "maketitle"):
                        flush_para()
                        i = j
                        continue
                    if cmd == "thispagestyle":
                        _, i = read_group(body, skip_ws(body, j))
                        continue
                    if cmd == "markboth":
                        _, j2 = read_group(body, skip_ws(body, j))
                        _, i = read_group(body, skip_ws(body, j2))
                        continue
                    if cmd == "nocite":
                        flush_para()
                        pos = skip_ws(body, j)
                        if not body.startswith("{", pos):
                            raise ValueError("Missing citation key for nocite")
                        keys, i = read_group(body, pos)
                        for key in keys.split(","):
                            if key.strip():
                                self.cite_number(key)
                            elif self.strict:
                                raise ValueError("Missing citation key for nocite")
                        continue
                    if cmd == "bibliography":
                        flush_para()
                        _, i = read_group(body, skip_ws(body, j))
                        blocks.append("@@BIBLIOGRAPHY@@")
                        self.toc.append({"id": "sec-references", "level": 1, "title": "参考文献"})
                        continue
                    if cmd in ("section", "section*", "subsection", "subsection*", "subsubsection", "subsubsection*"):
                        flush_para()
                        starred = cmd.endswith("*")
                        base_cmd = cmd.rstrip("*")
                        j_ws = skip_ws(body, j)
                        short_opt = None
                        if j_ws < n and body[j_ws] == "[":
                            short_opt, j = read_group(body, j_ws, "[", "]")
                            j_ws = skip_ws(body, j)
                        title_raw, j = read_group(body, j_ws)
                        # Check immediately following \label{...}
                        j_after = skip_ws(body, j)
                        lbl = None
                        if body.startswith(r"\label{", j_after):
                            lbl, j = read_group(body, j_after + 6)
                            lbl = lbl.strip()
                        # Check if title_raw starts with \hypertarget{id}{...}
                        ht_anchor = None
                        hm = re.match(r"\\hypertarget\{([^}]+)\}\s*\{", title_raw.strip())
                        if hm:
                            ht_anchor = hm.group(1).strip()
                            if not re.fullmatch(r"[\w.:-]+", ht_anchor):
                                raise ValueError(f"Invalid heading anchor: {ht_anchor}")
                            inner_t, _ = read_group(title_raw.strip(), hm.end() - 1)
                            title_html = self.inline_to_html(inner_t)
                        else:
                            title_html = self.inline_to_html(title_raw)
                        toc_label = self.strip_tags(self.inline_to_html(short_opt)) if short_opt else self.strip_tags(title_html)
                        # Remove English parenthetical from TOC label for crisp readability
                        toc_label_clean = re.sub(r"（[A-Za-z0-9:,\-\s]+）$", "", toc_label).strip() or toc_label
                        if base_cmd in ("section", "subsection"):
                            title_html = re.sub(
                                r"(（[A-Za-z][^（）<>]+）)$", r'<span class="en-title">\1</span>', title_html
                            )
                        if base_cmd == "section":
                            if starred:
                                self.unnum_sec += 1
                                anchor = ht_anchor or f"sec-unnum-{self.unnum_sec}"
                                if lbl:
                                    self.labels[lbl] = (anchor, "")
                                self.toc.append({"id": anchor, "level": 1, "title": toc_label_clean})
                                blocks.append(f'<h2 id="{anchor}">{title_html}</h2>')
                            else:
                                self.sec_num += 1
                                self.subsec_num = 0
                                self.para_num = 0
                                if self.in_appendix:
                                    letter = chr(ord("A") + self.sec_num - 1)
                                    num_str = letter
                                    anchor = f"app-{letter}"
                                    toc_title = f"附录 {letter} · {toc_label_clean}"
                                else:
                                    num_str = str(self.sec_num)
                                    anchor = f"sec-{self.sec_num}"
                                    toc_title = f"{num_str}. {toc_label_clean}"
                                if lbl:
                                    self.labels[lbl] = (anchor, num_str)
                                self.toc.append({"id": anchor, "level": 1, "title": toc_title})
                                blocks.append(f'<h2 id="{anchor}"><span class="sec-num">{num_str}</span>{title_html}</h2>')
                        elif base_cmd == "subsection":
                            if starred:
                                self.unnum_sec += 1
                                anchor = ht_anchor or f"sub-unnum-{self.unnum_sec}"
                                if lbl:
                                    self.labels[lbl] = (anchor, "")
                                # Include substantive starred subsections (e.g., Limitations) in TOC, skip short contributor role headings under Contributions
                                if not any(t.get("id") == "contributions" for t in self.toc):
                                    self.toc.append({"id": anchor, "level": 2, "title": toc_label_clean})
                                blocks.append(f'<h3 id="{anchor}">{title_html}</h3>')
                            else:
                                self.subsec_num += 1
                                self.para_num = 0
                                prefix = chr(ord("A") + self.sec_num - 1) if self.in_appendix else str(self.sec_num)
                                num_str = f"{prefix}.{self.subsec_num}"
                                anchor = f"sub-{prefix}-{self.subsec_num}"
                                if lbl:
                                    self.labels[lbl] = (anchor, num_str)
                                self.toc.append({"id": anchor, "level": 2, "title": f"{num_str} {toc_label_clean}"})
                                blocks.append(f'<h3 id="{anchor}"><span class="sec-num">{num_str}</span>{title_html}</h3>')
                        else:
                            anchor = ht_anchor or f"subsub-{self.sec_num}-{self.subsec_num}-{len(blocks)}"
                            if lbl:
                                self.labels[lbl] = (anchor, "")
                            blocks.append(f'<h4 id="{anchor}">{title_html}</h4>')
                        i = j
                        continue

            para_buf.append(body[i])
            i += 1

        flush_para()
        html_body = "\n\n".join(blocks)

        # Resolve @@REF:label@@
        def repl_ref(m):
            key = m.group(1)
            if key in self.labels:
                anchor, num = self.labels[key]
                return f'<a href="#{anchor}">{html.escape(num)}</a>'
            if self.strict:
                raise ValueError(f"Unresolved LaTeX reference: {key}")
            return "?"

        html_body = re.sub(r"@@REF:([^@]+)@@", repl_ref, html_body)

        # Render bibliography
        bib_items = []
        for idx, key in enumerate(self.cite_order, start=1):
            fields = self.bib.get(key)
            if self.strict and not fields:
                raise ValueError(f"Missing bibliography entry: {key}")
            text = format_bib_entry(fields) if fields else html.escape(key)
            bib_items.append(
                f'<li class="bib-item" id="bib-{html.escape(key, quote=True)}">'
                f'<span class="bib-num">[{idx}]</span>'
                f'<span class="bib-text">{text}</span></li>'
            )
        bib_html = (
            '<section id="sec-references">\n'
            '  <h2>参考文献</h2>\n'
            f'  <ol class="bib-list">{"".join(bib_items)}</ol>\n'
            '</section>'
        )
        html_body = html_body.replace("@@BIBLIOGRAPHY@@", bib_html)
        return html_body


def compress_pdf(src_pdf: Path, dst_pdf: Path) -> None:
    dst_pdf.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "gs", "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.5",
        "-dPDFSETTINGS=/ebook",
        "-dDownsampleColorImages=true", "-dColorImageResolution=150",
        "-dDownsampleGrayImages=true", "-dGrayImageResolution=150",
        "-dColorImageDownsampleType=/Bicubic",
        "-dNOPAUSE", "-dQUIET", "-dBATCH",
        f"-sOutputFile={dst_pdf}", str(src_pdf),
    ]
    subprocess.run(cmd, check=True)


def load_all_bibtex(work_dir: Path, tex_source: str, *, strict=False) -> dict[str, dict[str, str]]:
    """Auto-detect .bib files referenced by \\bibliography{...}, falling back to all *.bib in work_dir."""
    entries: dict[str, dict[str, str]] = {}
    bib_files: list[Path] = []
    for m in re.finditer(r"\\bibliography\s*\{([^}]+)\}", tex_source):
        for name in m.group(1).split(","):
            name = name.strip()
            if not name:
                continue
            cand = work_dir / (name if name.endswith(".bib") else f"{name}.bib")
            if strict and not cand.is_file():
                raise FileNotFoundError(f"Missing bibliography file: {cand}")
            if cand.is_file() and cand not in bib_files:
                bib_files.append(cand)
    if not bib_files and not strict:
        bib_files = sorted(work_dir.glob("*.bib"))
    for bf in bib_files:
        more = parse_bibtex(bf, strict=strict)
        if strict and entries.keys() & more.keys():
            raise ValueError(f"Duplicate BibTeX keys in {bf}: {sorted(entries.keys() & more.keys())}")
        entries.update(more)
    return entries


def render_reader(*, slug: str, title: str, arxiv_url: str, pdf_filename: str,
                  toc: list[dict], article: str) -> str:
    """Wrap the article verbatim so layout changes leave stored quote anchors intact."""
    toc_rows = ['<li><a class="toc-link toc-level-1" href="#title">标题与作者</a></li>']
    jumps = ""
    for item in toc:
        if "divider" in item:
            toc_rows.append(f'<li class="toc-divider">{html.escape(item["divider"])}</li>')
            continue
        anchor = html.escape(item["id"])
        label = html.escape(item["title"])
        toc_rows.append(f'<li><a class="toc-link toc-level-{item["level"]}" href="#{anchor}">{label}</a></li>')
        if anchor == "sec-1":
            jump_label = "引言" if label == "1. 引言" else "第 1 节"
            jumps += f'<a href="#sec-1" class="hdr-link jump">{jump_label}</a>'

    sources = '<div class="sources">'
    if pdf_filename:
        sources += f'<a href="{html.escape(pdf_filename)}" target="_blank" rel="noopener noreferrer" data-icon="file">中文 PDF</a>'
    sources += f'<a href="{html.escape(arxiv_url)}" target="_blank" rel="noopener noreferrer" data-icon="external">arXiv</a></div>'

    return f"""<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(title)} · ZA-Papers</title>
  <link rel="icon" type="image/svg+xml" href="../../assets/logo.svg">
  <link rel="stylesheet" href="../../assets/vendor/katex/katex.min.css">
  <link rel="stylesheet" href="../../assets/reader.css">
  <link rel="stylesheet" href="../../assets/reading.css">
  <script defer src="../../assets/vendor/katex/katex.min.js"></script>
  <script defer src="../../assets/vendor/katex/auto-render.min.js"></script>
  <script defer src="../../assets/reading.js"></script>
</head>
<body data-paper-id="{html.escape(slug)}" data-toc="collapsed" data-notes="closed">
  <header class="arxiv-header">
    <div class="header-left">
      <a class="brand-link" href="../../" title="ZA-Papers 论文库">
        <img class="brand-icon" src="../../assets/logo.svg" width="26" height="26" alt=""><span>ZA-Papers</span>
      </a>
      <span class="bar"></span>
      <button id="toggle-toc" class="hdr-btn" data-icon="toc" aria-pressed="false" aria-controls="toc-list" title="目录">目录</button>
      {jumps}
    </div>
    <div class="header-right">
      <button id="settings-toggle" class="hdr-btn" title="阅读设置" aria-label="阅读设置" aria-expanded="false" aria-controls="settings">Aa</button>
      <button id="toggle-theme" class="hdr-btn" data-icon="moon" aria-label="夜间" title="夜间"></button>
      <span class="bar"></span>
      <button id="toggle-notes" data-icon="notes" class="hdr-btn" aria-pressed="false">笔记 <span id="notes-count-hdr">0</span></button>
    </div>
    <div id="progress"></div>
    <section id="settings" aria-label="阅读设置" hidden>
      <div class="settings-title"><b>阅读设置</b><button id="reset-settings">恢复默认</button></div>
      <div class="setting"><label>字号</label><div class="choices" role="group" aria-label="字号">
        <button data-font="sm">小</button><button data-font="md">中</button><button data-font="lg">大</button></div></div>
      <div class="setting"><label for="leading">行高</label><input type="range" id="leading" min="1.5" max="2.2" step="0.05"><output for="leading" id="lh"></output></div>
      <div class="setting"><label for="measure">行宽</label><input type="range" id="measure" min="30" max="42" step="1"><output for="measure" id="em"></output></div>
      <div class="setting"><label for="spacing">段距</label><input type="range" id="spacing" min="0.5" max="2" step="0.05"><output for="spacing" id="gap"></output></div>
      <div id="metrics"></div>
      {sources}
    </section>
  </header>

  <div class="reader-shell">
    <aside class="toc-rail" aria-label="论文章节目录">
      <div class="toc-header"><span>论文目录</span>
        <button class="tool" type="button" id="close-toc" title="收起目录" aria-label="收起目录" data-icon="left"></button>
      </div>
      <ul id="toc-list" class="toc-list">
        {"".join(toc_rows)}
      </ul>
      {sources}
    </aside>

    <main class="paper-main">
      <article id="paper-content" class="paper-article">
{article}
      </article>
    </main>

    <nav id="chapters" aria-label="快速跳转章节"></nav>
    <div id="margins" aria-label="随文旁注"></div>
    <aside class="notes-rail" aria-label="高亮与笔记">
      <div class="notes-head">
        <h2>阅读笔记</h2>
        <button class="tool" id="new-page-note" title="写整篇笔记" aria-label="写整篇笔记" data-icon="new"></button>
        <button class="tool" id="export-notes" title="导出 Markdown" aria-label="导出 Markdown" data-icon="download"></button>
        <button class="tool" id="close-notes" title="收起笔记" aria-label="收起笔记" data-icon="right"></button>
      </div>
      <div id="note-controls">
        <div class="tabs" role="group" aria-label="筛选笔记">
          <button data-filter="all">全部</button><button data-filter="notes">笔记</button><button data-filter="marks">高亮</button>
          <button id="search-toggle" class="tool" aria-label="搜索笔记" title="搜索笔记" data-icon="search"></button>
        </div>
        <input id="search" type="search" placeholder="搜索原文摘录或笔记" aria-label="搜索原文摘录或笔记" hidden>
      </div>
      <form id="note-form" hidden>
        <div class="draft-heading"><h3 id="editor-title">写笔记</h3><button id="draft-remove" class="tool" data-icon="trash" type="button" title="删除这条标注" aria-label="删除这条标注" hidden></button></div>
        <blockquote id="note-modal-quote"></blockquote>
        <textarea id="note-modal-input" placeholder="写下你的想法…" maxlength="10000" aria-label="笔记内容"></textarea>
        <div class="edit-actions"><span id="ink-choice"></span><button type="button" id="cancel-note">取消</button><button class="save" type="submit" title="Ctrl / ⌘ + Enter">保存</button></div>
      </form>
      <div id="notes-list" class="notes-list"></div>
      <footer class="note-status">
        <span data-icon="local">仅此浏览器</span>
        <button id="backup-notes">备份</button>
        <button id="import-notes">导入</button>
      </footer>
    </aside>
  </div>

  <div id="sel-popup" class="sel-popup" role="toolbar" aria-label="划词操作" hidden>
    <button id="btn-highlight" data-color="gold" title="黄色高亮"><i></i>高亮</button>
    <button data-color="mint" aria-label="绿色高亮" title="绿色高亮"><i></i></button>
    <button data-color="lilac" aria-label="紫色高亮" title="紫色高亮"><i></i></button>
    <button id="btn-add-note" data-icon="new">写笔记</button>
  </div>

  <dialog id="img-lightbox" class="img-lightbox" aria-label="原图预览">
    <div class="modal-head">
      <span id="lightbox-cap">原图预览</span>
      <button id="close-lightbox" class="btn-icon" type="button" aria-label="关闭">✕</button>
    </div>
    <img id="lightbox-img" alt="">
  </dialog>

  <div id="bib-popover" class="bib-popover" hidden></div>
  <div id="toast" class="toast" role="status" aria-live="polite"></div>
</body>
</html>
"""


def update_catalog(manifest: dict, entry: dict, paper_dir: Path, *, strict=False) -> None:
    """Record the first catalog addition once, preserving metadata on rebuild."""
    papers = manifest.setdefault("papers", [])
    slug = entry["id"]
    match = next((p for p in papers if p["id"] == slug), None)
    if match is None:
        match = {"added_at": datetime.now().astimezone().isoformat(timespec="seconds")}
        papers.insert(0, match)
    match.update(entry)
    for category in entry["categories"]:
        if category not in manifest.setdefault("categories", []):
            manifest["categories"].append(category)
    if not match.get("pdf_path"):
        match.pop("cover_path", None)
        match.pop("page_count", None)
        return
    pdf = paper_dir / Path(match["pdf_path"]).name
    if not pdf.is_file():
        if strict:
            raise FileNotFoundError(pdf)
        return
    cover = paper_dir / "assets" / "first-page"
    if strict or shutil.which("pdfinfo"):
        info = subprocess.run(["pdfinfo", str(pdf)], text=True, capture_output=True)
        pages = re.search(r"^Pages:\s+(\d+)", info.stdout, re.MULTILINE)
        if strict and (info.returncode or not pages or int(pages[1]) < 1):
            raise ValueError(f"Cannot read PDF page count: {pdf.name} {info.stderr.strip()}")
        if pages:
            match["page_count"] = int(pages[1])
    if strict or shutil.which("pdftoppm"):
        cover.parent.mkdir(parents=True, exist_ok=True)
        render = subprocess.run(["pdftoppm", "-scale-to", "510", "-singlefile",
                                 "-f", "1", "-l", "1", "-png", str(pdf)], stdout=subprocess.PIPE)
        if not render.returncode and render.stdout:
            with Image.open(io.BytesIO(render.stdout)) as im:
                im.save(cover.with_suffix(".webp"), format="WEBP", quality=86, method=6)
            match["cover_path"] = f"papers/{slug}/assets/first-page.webp"
        elif strict:
            raise ValueError(f"Cannot render PDF cover: {pdf.name}")


def _publish(staged: Path, repo: Path, backup: Path) -> None:
    """Install only generated files, with the reader and then the catalog last."""
    files = [p for p in staged.rglob("*") if p.is_file()]
    files.sort(key=lambda p: (p.name == "papers.json", p.name == "index.html"))
    installed = []
    try:
        for src in files:
            relative = src.relative_to(staged)
            dest = repo / relative
            if dest.resolve() != dest:
                raise ValueError(f"Refusing to overwrite a symbolic link: {dest}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            saved = None
            if dest.exists():
                if filecmp.cmp(src, dest, shallow=False):
                    continue
                saved = backup / relative
                saved.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dest, saved)
            src.replace(dest)
            installed.append((dest, saved))
    except BaseException:
        for dest, saved in reversed(installed):
            if saved is None:
                dest.unlink()
            else:
                saved.replace(dest)
        raise


@contextmanager
def _catalog_lock(repo):
    """Serialize read-modify-write across local builds without a tracked lockfile."""
    if os.name != "posix":
        yield
        return
    import fcntl
    fd = os.open(repo, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def build_paper(args):
    if not args.slug or Path(args.slug).name != args.slug or args.slug == "..":
        raise ValueError(f"Expected a single paper directory name: {args.slug!r}")
    repo = Path(args.papers_repo).resolve()
    repo.mkdir(parents=True, exist_ok=True)
    # Keep the live PDF, assets and catalog intact until all checks pass.
    with _catalog_lock(repo), tempfile.TemporaryDirectory(prefix=".paper-build-", dir=repo) as temp:
        staged = Path(temp) / "new"
        conv = _render_paper(args, repo, staged)
        _publish(staged, repo, Path(temp) / "backup")
    print(f"Built {repo / 'papers' / args.slug / 'index.html'}")
    print(f"Sections/TOC items: {len(conv.toc)} | Figures: {conv.fig_num} | Tables: {conv.tab_num} | Eqs: {conv.eq_num} | Refs: {len(conv.cite_order)}")


def _render_paper(args, repo: Path, staged: Path) -> TexToArxivHTML:
    work_dir = Path(args.work_dir).resolve()
    live_dir = repo / "papers" / args.slug
    out_dir = staged / "papers" / args.slug
    out_dir.mkdir(parents=True, exist_ok=True)

    strict = getattr(args, "require_reading_plan", False)
    assets = AssetManager(work_dir, out_dir / "assets", strict=strict)
    conv = TexToArxivHTML(work_dir, assets, {}, strict=strict)
    full_tex = conv.expand_inputs(work_dir / "main.tex")
    conv.bib = load_all_bibtex(work_dir, full_tex, strict=strict)

    bdoc = full_tex.find(r"\begin{document}")
    edoc = full_tex.rfind(r"\end{document}")
    if bdoc < 0 or edoc <= bdoc:
        raise ValueError(r"Expected \begin{document} and \end{document} in main.tex")
    body_tex = full_tex[bdoc + len(r"\begin{document}") : edoc]

    article_html = conv.parse_body(body_tex)

    # Convert logo if provided
    logo_html = ""
    if args.logo and (strict or (work_dir / args.logo).is_file()):
        logo_html = assets.image(args.logo, 240, "Paper Logo", 'class="paper-logo"', quality=90)

    # Reuse the catalog entry when regenerating an existing reader.
    manifest_path = repo / "data" / "papers.json"
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    else:
        manifest = {
            "categories": ["VLA", "Harness", "WAM", "推理工程技巧", "训练"],
            "papers": [],
        }

    previous = next((p for p in manifest["papers"] if p["id"] == args.slug), {})
    if previous and re.sub(r"v\d+$", "", previous["arxiv_id"]) != re.sub(r"v\d+$", "", args.arxiv_id):
        raise ValueError(f"Slug {args.slug} already belongs to arXiv:{previous['arxiv_id']}")
    if (strict and re.match(r"https?://(?:www\.)?arxiv\.org/", args.arxiv_url)
            and args.arxiv_url != "https://arxiv.org/abs/" + args.arxiv_id):
        raise ValueError("arXiv ID does not match the abstract URL")
    saved = Path(previous.get("pdf_path") or "").name
    pdf_filename = ""
    if args.pdf or saved:
        src_pdf = Path(args.pdf).resolve() if args.pdf else live_dir / saved
        if not src_pdf.is_file():
            raise FileNotFoundError(f"Missing PDF: {src_pdf}")
        pdf_filename = src_pdf.name
        if src_pdf == live_dir / pdf_filename:
            shutil.copy2(src_pdf, out_dir / pdf_filename)
        else:
            compress_pdf(src_pdf, out_dir / pdf_filename)

    cats = (previous.get("categories", []) if args.categories is None else
            [c.strip() for c in args.categories.split(",") if c.strip()])
    cat_chips = "".join(f'<span class="cat-chip">{html.escape(c)}</span>' for c in cats)

    title_zh_rendered = conv.inline_to_html(args.title_zh_tex)
    footer_license_suffix = "协议" if args.license_label.endswith("许可") else " 许可协议"
    article = f"""        <header class="paper-title-block" id="title">
          <div class="paper-title-row">{logo_html}
            <div>
              <h1 class="paper-title">{title_zh_rendered}</h1>
              <p class="paper-subtitle-en">{html.escape(args.title_en)}</p>
            </div>
          </div>
          <div class="paper-authors">{args.authors_html}</div>
          <div class="paper-affiliations">{args.affiliations_html}</div>
          <div class="paper-meta-strip">
            {cat_chips}
            <span>版本：<a href="{html.escape(args.arxiv_url)}" target="_blank" rel="noopener noreferrer">arXiv:{html.escape(args.arxiv_id)}</a>（{html.escape(args.arxiv_date)}）</span>
            {f'<span>项目主页：<a href="{html.escape(args.website)}" target="_blank" rel="noopener noreferrer">{html.escape(args.website)}</a></span>' if args.website else ''}
            {f'<span>代码：<a href="{html.escape(args.code_url)}" target="_blank" rel="noopener noreferrer">{html.escape(args.code_url)}</a></span>' if args.code_url else ''}
            <span>许可：<a href="{html.escape(args.license_url, quote=True)}" target="_blank" rel="noopener noreferrer">{html.escape(args.license_label)}</a></span>
          </div>
        </header>

        {article_html}

        <footer class="paper-footer">
          本页基于官方 LaTeX 源码（arXiv:{html.escape(args.arxiv_id)}）直译并按 arXiv HTML 风格排版，保留原文 <a href="{html.escape(args.license_url, quote=True)}" target="_blank" rel="noopener noreferrer">{html.escape(args.license_label)}</a>{footer_license_suffix}。
        </footer>"""
    page_html = render_reader(
        slug=args.slug, title=args.title_zh_plain, arxiv_url=args.arxiv_url,
        pdf_filename=pdf_filename, toc=conv.toc, article=article,
    )
    if __package__:
        from .reader_features import prepare_reader
    else:
        from reader_features import prepare_reader
    plan = getattr(args, "reading_plan", None) or (work_dir/"reading.json" if (work_dir/"reading.json").is_file() else None)
    if not plan and (live_dir / "reading.json").is_file():
        shutil.copy2(live_dir / "reading.json", out_dir / "reading.json")
    page_html = prepare_reader(page_html, out_dir, pdf_filename, conv.bib, plan, require=strict)
    (out_dir / "index.html").write_text(page_html, encoding="utf-8")

    entry = {
        "id": args.slug,
        "arxiv_id": args.arxiv_id,
        "arxiv_url": args.arxiv_url,
        "title_zh": args.title_zh_plain,
        "title_en": args.title_en,
        "authors": args.authors_short,
        "categories": cats,
        "summary": args.summary,
        "translated_date": args.translated_date,
        "html_path": f"papers/{args.slug}/",
        "pdf_path": f"papers/{args.slug}/{pdf_filename}" if pdf_filename else "",
    }
    if getattr(args, "display_title", None):
        entry["display_title"] = args.display_title
    if getattr(args, "overview", None):
        entry["overview"] = args.overview
    update_catalog(manifest, entry, out_dir, strict=strict)
    manifest_path = staged / "data" / "papers.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return conv


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--work-dir", required=True)
    p.add_argument("--papers-repo", required=True)
    p.add_argument("--slug", required=True)
    p.add_argument("--arxiv-id", required=True)
    p.add_argument("--arxiv-url", required=True)
    p.add_argument("--arxiv-date", required=True)
    p.add_argument("--translated-date", required=True)
    p.add_argument("--categories", help="Comma-separated categories. Omit to retain the existing selection.")
    p.add_argument("--title-zh-tex", required=True)
    p.add_argument("--title-zh-plain", required=True)
    p.add_argument("--title-en", required=True)
    p.add_argument("--authors-html", required=True)
    p.add_argument("--authors-short", required=True)
    p.add_argument("--affiliations-html", required=True)
    p.add_argument("--summary", required=True)
    p.add_argument("--display-title", help="Optional short title for the library")
    p.add_argument("--overview", help="Optional short summary for the library")
    p.add_argument("--reading-plan", help="Agent-reviewed reading.json containing ranked references, verified arXiv links and table units")
    p.add_argument("--require-reading-plan", action="store_true", help="Check curated references and PDF before emitting a release page")
    p.add_argument("--logo", default="")
    p.add_argument("--website", default="")
    p.add_argument("--code-url", default="")
    p.add_argument("--pdf", default="")
    p.add_argument("--license-label", default="CC BY 4.0")
    p.add_argument("--license-url", default="https://creativecommons.org/licenses/by/4.0/")
    build_paper(p.parse_args())


if __name__ == "__main__":
    main()
