(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const article = $('paper-content');
  if (!article) return;

  const paperId = document.body.dataset.paperId || location.pathname;
  const storageKey = 'papers:notes:v1:' + paperId;
  const blocked = 'script, style, .katex, .paper-listing, button';

  let notes = [];
  let pendingAnchor = null;
  let editingId = null;
  let draftAnchor = null;
  let activeId = '';
  let toastTimer = null;
  const resolvedPos = new Map();

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function toast(msg) {
    const t = $('toast');
    clearTimeout(toastTimer);
    t.textContent = msg;
    t.classList.add('visible');
    toastTimer = setTimeout(() => t.classList.remove('visible'), 2200);
  }

  /* ── Theme, Font Size, TOC & Collapsible Notes Rail ─────────────────── */
  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('papers:theme', theme); } catch {}
    const btn = $('toggle-theme');
    if (btn) btn.textContent = theme === 'dark' ? '日间' : '夜间';
  }
  const savedTheme = (() => { try { return localStorage.getItem('papers:theme') || 'light'; } catch { return 'light'; } })();
  setTheme(savedTheme);
  $('toggle-theme')?.addEventListener('click', () => {
    setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  function setFont(size) {
    const map = { sm: '15.5px', md: '17.5px', lg: '19.5px' };
    if (!map[size]) size = 'md';
    document.documentElement.style.setProperty('--paper-font-size', map[size]);
    document.querySelectorAll('[data-font]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.font === size)));
    try { localStorage.setItem('papers:font', size); } catch {}
  }
  setFont((() => { try { return localStorage.getItem('papers:font') || 'md'; } catch { return 'md'; } })());
  document.querySelectorAll('[data-font]').forEach(b => b.addEventListener('click', () => setFont(b.dataset.font)));

  function setTocOpen(open) {
    document.body.dataset.toc = open ? 'open' : 'collapsed';
    $('toggle-toc')?.setAttribute('aria-pressed', String(open));
    try { localStorage.setItem('papers:toc', open ? 'open' : 'collapsed'); } catch {}
  }
  setTocOpen((() => { try { return localStorage.getItem('papers:toc') !== 'collapsed'; } catch { return true; } })());
  $('toggle-toc')?.addEventListener('click', () => setTocOpen(document.body.dataset.toc === 'collapsed'));

  function setNotesOpen(open) {
    document.body.dataset.notes = open ? 'open' : 'closed';
    $('toggle-notes')?.setAttribute('aria-pressed', String(open));
    try { localStorage.setItem('papers:notes-open', open ? 'open' : 'closed'); } catch {}
  }
  // Default collapsed so the paper stays completely clean; opens on demand or if user left it open
  setNotesOpen((() => { try { return localStorage.getItem('papers:notes-open') === 'open'; } catch { return false; } })());
  $('toggle-notes')?.addEventListener('click', () => setNotesOpen(document.body.dataset.notes !== 'open'));
  $('close-notes')?.addEventListener('click', () => setNotesOpen(false));

  /* ── TOC Active Scroll-Spy ──────────────────────────────────────────── */
  const tocLinks = [...document.querySelectorAll('#toc-list a.toc-link')];
  const tocTargets = tocLinks.map(a => ({ a, target: document.getElementById(a.getAttribute('href').slice(1)) })).filter(x => x.target);
  let spyScheduled = false;
  function updateTocSpy() {
    spyScheduled = false;
    const cutoff = 110;
    let current = tocTargets[0];
    for (const item of tocTargets) {
      if (item.target.getBoundingClientRect().top <= cutoff) current = item;
    }
    for (const item of tocTargets) {
      const isActive = item === current;
      item.a.classList.toggle('active', isActive);
      if (isActive) item.a.setAttribute('aria-current', 'location');
      else item.a.removeAttribute('aria-current');
    }
  }
  window.addEventListener('scroll', () => {
    if (!spyScheduled) { spyScheduled = true; requestAnimationFrame(updateTocSpy); }
  }, { passive: true });
  updateTocSpy();

  /* ── KaTeX Math Rendering (runs BEFORE highlights so text offsets stay stable) ── */
  if (typeof window.renderMathInElement === 'function') {
    window.renderMathInElement(article, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '\\[', right: '\\]', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false }
      ],
      throwOnError: false,
      strict: false,
      ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code']
    });
  }

  /* ── Citation Hover Preview ─────────────────────────────────────────── */
  const bibPop = $('bib-popover');
  if (bibPop) {
    article.addEventListener('mouseover', ev => {
      const link = ev.target.closest('a.cite-link');
      if (!link) return;
      const targetId = link.getAttribute('href')?.slice(1);
      const bibEl = targetId && document.getElementById(targetId);
      if (!bibEl) return;
      bibPop.textContent = bibEl.querySelector('.bib-text')?.textContent || bibEl.textContent;
      bibPop.hidden = false;
      const r = link.getBoundingClientRect();
      const top = Math.min(window.innerHeight - bibPop.offsetHeight - 12, r.bottom + 8);
      const left = Math.max(12, Math.min(window.innerWidth - bibPop.offsetWidth - 12, r.left));
      bibPop.style.top = Math.max(60, top) + 'px';
      bibPop.style.left = left + 'px';
    });
    article.addEventListener('mouseout', ev => {
      if (ev.target.closest('a.cite-link')) bibPop.hidden = true;
    });
  }

  /* ── Image Click-to-Zoom Lightbox ───────────────────────────────────── */
  const lightbox = $('img-lightbox');
  if (lightbox) {
    article.querySelectorAll('.paper-figure img').forEach(img => {
      img.addEventListener('click', () => {
        $('lightbox-img').src = img.currentSrc || img.src;
        $('lightbox-img').alt = img.alt || '论文插图';
        $('lightbox-cap').textContent = img.alt || '原图预览';
        lightbox.showModal();
      });
    });
    $('close-lightbox')?.addEventListener('click', () => lightbox.close());
    lightbox.addEventListener('click', ev => {
      if (ev.target === lightbox) lightbox.close();
    });
  }

  /* ── Highlights & Collapsible Right Notes Panel ─────────────────────── */
  const popup = $('sel-popup');
  const modal = $('note-modal');

  function buildTextMap() {
    const nodes = [];
    let text = '';
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
      acceptNode: node => {
        if (!node.data) return NodeFilter.FILTER_REJECT;
        if (node.parentElement && node.parentElement.closest(blocked)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      nodes.push({ node, start: text.length, end: text.length + node.length });
      text += node.data;
    }
    return { nodes, text };
  }

  function resolveAnchor(anchor, text) {
    if (!anchor || !anchor.quote) return null;
    const matches = [];
    let from = 0, idx;
    while ((idx = text.indexOf(anchor.quote, from)) !== -1) {
      matches.push({ start: idx, end: idx + anchor.quote.length });
      from = idx + 1;
    }
    if (matches.length === 1) return matches[0];
    const filtered = matches.filter(p =>
      (!anchor.prefix || text.slice(Math.max(0, p.start - anchor.prefix.length), p.start) === anchor.prefix) &&
      (!anchor.suffix || text.slice(p.end, p.end + anchor.suffix.length) === anchor.suffix)
    );
    return filtered.length ? filtered[0] : (matches[0] || null);
  }

  function clearMarks() {
    article.querySelectorAll('mark.hl-mark').forEach(m => m.replaceWith(...m.childNodes));
    article.normalize();
  }

  function drawMarks() {
    clearMarks();
    resolvedPos.clear();
    const map = buildTextMap();
    const items = notes.filter(n => n.anchor).map(n => ({ n, pos: resolveAnchor(n.anchor, map.text) })).filter(x => x.pos);
    const taken = [];
    for (const item of items) {
      if (taken.some(p => p.start < item.pos.end && p.end > item.pos.start)) continue;
      taken.push(item.pos);
      resolvedPos.set(item.n.id, item.pos);
    }
    for (const { n, pos } of items.sort((a, b) => b.pos.start - a.pos.start)) {
      if (!resolvedPos.has(n.id)) continue;
      for (const entry of [...map.nodes].reverse()) {
        const s = Math.max(pos.start, entry.start) - entry.start;
        const e = Math.min(pos.end, entry.end) - entry.start;
        if (s >= e) continue;
        const node = entry.node;
        if (e < node.length) node.splitText(e);
        const target = s ? node.splitText(s) : node;
        const mark = el('mark', `hl-mark${n.note ? ' has-note' : ''}${activeId === n.id ? ' focused' : ''}`);
        mark.dataset.noteId = n.id;
        target.replaceWith(mark);
        mark.append(target);
      }
    }
  }

  function saveNotes(next) {
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { toast('保存失败：浏览器本地存储不可用'); return false; }
    notes = next;
    drawMarks();
    renderNotes();
    return true;
  }

  function focusNote(id, scrollToMark = true) {
    activeId = id;
    setNotesOpen(true);
    renderNotes();
    article.querySelectorAll('mark.hl-mark').forEach(m => m.classList.toggle('focused', m.dataset.noteId === id));
    if (scrollToMark) {
      const mark = article.querySelector(`mark.hl-mark[data-note-id="${CSS.escape(id)}"]`);
      if (mark) mark.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    const card = $('notes-list')?.querySelector(`.note-card[data-note-id="${CSS.escape(id)}"]`);
    if (card) card.scrollIntoView({ block: 'nearest' });
  }

  function renderNotes() {
    const count = notes.length;
    const hdrCount = $('notes-count-hdr');
    if (hdrCount) {
      hdrCount.textContent = String(count);
      hdrCount.dataset.empty = String(count === 0);
    }
    const railCount = $('notes-count-rail');
    if (railCount) railCount.textContent = String(count);
    const expBtn = $('export-notes');
    if (expBtn) expBtn.disabled = count === 0;

    const list = $('notes-list');
    if (!list) return;
    list.replaceChildren();
    if (!count) {
      list.append(el('div', 'notes-empty', '在正文中选中任意文字即可高亮或添加笔记；\n也可点击上方「＋ 写笔记」记录整篇心得。\n笔记保存在当前浏览器中。'));
      return;
    }
    for (const item of notes) {
      const card = el('article', `note-card${activeId === item.id ? ' active' : ''}`);
      card.dataset.noteId = item.id;
      if (item.anchor && item.anchor.quote) {
        const btn = el('button', 'note-quote-btn');
        btn.type = 'button';
        btn.title = '跳转到原文位置';
        const q = item.anchor.quote.length > 150 ? item.anchor.quote.slice(0, 150) + '…' : item.anchor.quote;
        btn.append(el('span', 'note-quote-inner', q));
        btn.addEventListener('click', () => focusNote(item.id, true));
        card.append(btn);
      }
      if (item.note) card.append(el('p', 'note-body', item.note));
      const foot = el('div', 'note-footer');
      foot.append(el('span', '', item.anchor ? (item.note ? '划词笔记' : '高亮') : '整篇笔记'));
      const edit = el('button', 'note-edit', item.note ? '编辑' : '加笔记');
      edit.type = 'button';
      edit.addEventListener('click', () => openNoteModal(item, item.anchor));
      const del = el('button', 'note-del', '删除');
      del.type = 'button';
      del.addEventListener('click', () => {
        if (saveNotes(notes.filter(n => n.id !== item.id))) toast('已删除');
      });
      foot.append(edit, del);
      card.append(foot);
      list.append(card);
    }
  }

  function hidePopup() {
    if (popup) popup.hidden = true;
    pendingAnchor = null;
  }

  function captureSelection() {
    if (!popup || (modal && modal.open)) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) { hidePopup(); return; }
    const range = sel.getRangeAt(0);
    if (!article.contains(range.startContainer) || !article.contains(range.endContainer)) { hidePopup(); return; }
    if (range.startContainer.parentElement?.closest(blocked) || range.endContainer.parentElement?.closest(blocked)) {
      hidePopup(); return;
    }
    const map = buildTextMap();
    const hit = map.nodes.filter(item => range.intersectsNode(item.node));
    if (!hit.length) { hidePopup(); return; }
    const first = hit[0], last = hit[hit.length - 1];
    let s = first.start + (range.startContainer === first.node ? range.startOffset : 0);
    let e = last.start + (range.endContainer === last.node ? range.endOffset : last.node.length);
    while (s < e && /\s/.test(map.text[s])) s++;
    while (e > s && /\s/.test(map.text[e - 1])) e--;
    if (e <= s) { hidePopup(); return; }
    pendingAnchor = {
      quote: map.text.slice(s, e),
      prefix: map.text.slice(Math.max(0, s - 40), s),
      suffix: map.text.slice(e, e + 40)
    };
    const rect = range.getBoundingClientRect();
    popup.hidden = false;
    const left = Math.max(12, Math.min(window.innerWidth - popup.offsetWidth - 12, rect.left + rect.width / 2 - popup.offsetWidth / 2));
    const top = Math.max(60, rect.top - popup.offsetHeight - 8);
    popup.style.left = left + 'px';
    popup.style.top = top + 'px';
  }

  function openNoteModal(existing = null, anchor = null) {
    editingId = existing ? existing.id : null;
    draftAnchor = existing ? existing.anchor : anchor;
    $('note-modal-title').textContent = existing && existing.note ? '编辑笔记' : '添加笔记';
    const qEl = $('note-modal-quote');
    qEl.textContent = (draftAnchor && draftAnchor.quote) || '';
    qEl.hidden = !(draftAnchor && draftAnchor.quote);
    $('note-modal-input').value = (existing && existing.note) || '';
    hidePopup();
    window.getSelection()?.removeAllRanges();
    modal.showModal();
    $('note-modal-input').focus();
  }

  $('btn-highlight')?.addEventListener('click', () => {
    if (!pendingAnchor) return;
    const item = { id: 'n-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), anchor: { ...pendingAnchor }, note: '', createdAt: new Date().toISOString() };
    window.getSelection()?.removeAllRanges();
    hidePopup();
    if (saveNotes([...notes, item])) {
      focusNote(item.id, false);
      toast('已高亮');
    }
  });
  $('btn-add-note')?.addEventListener('click', () => {
    if (!pendingAnchor) return;
    openNoteModal(null, { ...pendingAnchor });
  });
  popup?.addEventListener('pointerdown', ev => ev.preventDefault());
  article.addEventListener('pointerup', () => setTimeout(captureSelection, 10));
  article.addEventListener('mouseup', () => setTimeout(captureSelection, 10));
  document.addEventListener('selectionchange', () => {
    if (popup && !popup.contains(document.activeElement)) captureSelection();
  });
  window.addEventListener('scroll', () => {
    if (popup && !popup.hidden) captureSelection();
  }, { passive: true });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') hidePopup(); });

  article.addEventListener('click', ev => {
    const mark = ev.target.closest('mark.hl-mark');
    if (!mark || !window.getSelection().isCollapsed) return;
    focusNote(mark.dataset.noteId, false);
  });

  $('new-page-note')?.addEventListener('click', () => openNoteModal(null, null));
  $('cancel-note')?.addEventListener('click', () => modal.close());
  $('close-note-modal')?.addEventListener('click', () => modal.close());
  $('note-form')?.addEventListener('submit', ev => {
    ev.preventDefault();
    const text = $('note-modal-input').value.trim();
    if (!text && !draftAnchor) return;
    let next;
    let targetId;
    if (editingId) {
      targetId = editingId;
      next = notes.map(n => n.id === editingId ? { ...n, note: text } : n);
    } else {
      targetId = 'n-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      next = [...notes, { id: targetId, anchor: draftAnchor, note: text, createdAt: new Date().toISOString() }];
    }
    if (saveNotes(next)) {
      modal.close();
      focusNote(targetId, false);
      toast('笔记已保存');
    }
  });
  $('note-modal-input')?.addEventListener('keydown', ev => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') $('note-form').requestSubmit();
  });

  $('export-notes')?.addEventListener('click', () => {
    const title = document.querySelector('.paper-title')?.textContent?.trim() || paperId;
    const lines = [`# ${title} · 阅读笔记`, ''];
    for (const n of notes) {
      if (n.anchor?.quote) lines.push('> ' + n.anchor.quote.replace(/\n/g, '\n> '), '');
      if (n.note) lines.push(n.note, '');
      lines.push('---', '');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${paperId}-notes.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // Load persisted notes
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(raw)) notes = raw;
  } catch { notes = []; }
  drawMarks();
  renderNotes();
})();
