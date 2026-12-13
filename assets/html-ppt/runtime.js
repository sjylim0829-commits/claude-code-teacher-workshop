/* html-ppt :: runtime.js (Korean Workshop Edition)
 * Keyboard-driven deck runtime. Zero dependencies.
 * Based on lewislulu/html-ppt-skill runtime.js.
 *
 * Features:
 *   ← → / Space / PgUp PgDn / Home End  navigation
 *   F  fullscreen
 *   S  presenter mode (NEW WINDOW with current/next slide preview + speaker script + timer)
 *   N  quick notes overlay (bottom drawer)
 *   O / G  visual slide overview grid (16:9 live thumbnails)
 *   T  cycle themes (reads data-themes on <html> or <body>)
 *   URL hash #/N  deep-link to slide N (1-based)
 *   Progress bar auto-managed + window.htmlPpt bridge API
 */
(function () {
  'use strict';

  const ANIMS = ['fade-up','fade-down','fade-left','fade-right','rise-in','drop-in',
    'zoom-pop','blur-in','stagger-list','counter-up','path-draw'];

  const NOTE_SEL = '.notes, aside.notes, .speaker-notes';

  function ready(fn){
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }

  function getPreviewIdx() {
    const m = /[?&]preview=(\d+)/.exec(location.search || '');
    return m ? parseInt(m[1], 10) - 1 : -1;
  }

  function initCanvasFit(deck) {
    if (document.body.getAttribute('data-fit') === 'fluid') return;

    const w = parseInt(deck.getAttribute('data-w'), 10) || 1920;
    const h = parseInt(deck.getAttribute('data-h'), 10) || 1080;
    deck.style.setProperty('--deck-w', w + 'px');
    deck.style.setProperty('--deck-h', h + 'px');

    function fit() {
      const scale = Math.min(window.innerWidth / w, window.innerHeight / h);
      deck.style.setProperty('--deck-scale', String(scale));
    }
    fit();
    window.addEventListener('resize', fit);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit).catch(function(){});
  }

  ready(function () {
    const deck = document.querySelector('.deck');
    if (!deck) return;
    const slides = Array.from(deck.querySelectorAll('.slide'));
    if (!slides.length) return;

    initCanvasFit(deck);

    const previewOnlyIdx = getPreviewIdx();
    const isPreviewMode = previewOnlyIdx >= 0 && previewOnlyIdx < slides.length;

    /* ===== Preview-only mode (used by Presenter Window iframes) ===== */
    if (isPreviewMode) {
      function showSlide(i) {
        slides.forEach((s, j) => {
          const active = (j === i);
          s.classList.toggle('is-active', active);
          s.style.display = active ? '' : 'none';
          if (active) {
            s.style.opacity = '1';
            s.style.transform = 'none';
            s.style.pointerEvents = 'auto';
          }
        });
        const cur = slides[i];
        document.querySelectorAll('.slide-number').forEach(numEl => {
          numEl.setAttribute('data-current', String(i + 1));
          numEl.setAttribute('data-total', String(slides.length));
        });
        const pill = document.getElementById('wsSectionPill');
        if (pill && cur) pill.textContent = cur.getAttribute('data-section') || '';
        const timeEl = document.getElementById('wsTimeTag');
        if (timeEl && cur) timeEl.textContent = cur.getAttribute('data-time') || '';
      }
      showSlide(previewOnlyIdx);
      const hideSel = '.progress-bar, .notes-overlay, .overview, .workshop-bar, .workshop-modal, ' + NOTE_SEL;
      document.querySelectorAll(hideSel).forEach(el => { el.style.display = 'none'; });
      document.documentElement.setAttribute('data-preview', '1');
      document.body.setAttribute('data-preview', '1');

      function getPreviewThemeBase() {
        const base = document.documentElement.getAttribute('data-theme-base');
        if (base) return base;
        const tl = document.getElementById('theme-link');
        if (tl) {
          const raw = tl.getAttribute('href') || '';
          const ls = raw.lastIndexOf('/');
          if (ls >= 0) return raw.substring(0, ls + 1);
        }
        return 'assets/html-ppt/themes/';
      }
      const previewThemeBase = getPreviewThemeBase();

      window.addEventListener('message', function(e) {
        if (!e.data) return;
        if (e.data.type === 'preview-goto') {
          const n = parseInt(e.data.idx, 10);
          if (n >= 0 && n < slides.length) showSlide(n);
        } else if (e.data.type === 'preview-theme' && e.data.name) {
          let link = document.getElementById('theme-link');
          if (!link) {
            link = document.createElement('link');
            link.rel = 'stylesheet';
            link.id = 'theme-link';
            document.head.appendChild(link);
          }
          link.href = previewThemeBase + e.data.name + '.css';
          document.documentElement.setAttribute('data-theme', e.data.name);
        }
      });

      try { window.parent && window.parent.postMessage({ type: 'preview-ready' }, '*'); } catch(e) {}
      return;
    }

    let idx = 0;
    const total = slides.length;

    /* ===== BroadcastChannel for presenter sync ===== */
    const CHANNEL_NAME = 'html-ppt-presenter-' + location.pathname;
    let bc;
    try { bc = new BroadcastChannel(CHANNEL_NAME); } catch(e) { bc = null; }

    /* ===== Progress bar ===== */
    let bar = document.querySelector('.progress-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'progress-bar';
      bar.innerHTML = '<span></span>';
      document.body.appendChild(bar);
    }
    const barFill = bar.querySelector('span');

    /* ===== Notes overlay (N key) ===== */
    let notes = document.querySelector('.notes-overlay');
    if (!notes) {
      notes = document.createElement('div');
      notes.className = 'notes-overlay';
      notes.setAttribute('aria-label', '강사 대본 패널');
      document.body.appendChild(notes);
    }

    /* ===== Visual Overview grid (O / G key, built lazily so dynamic DOM is ready) ===== */
    let overview = document.querySelector('.overview');
    let overviewBuilt = false;
    if (!overview) {
      overview = document.createElement('div');
      overview.className = 'overview';
      overview.setAttribute('role', 'dialog');
      overview.setAttribute('aria-modal', 'true');
      overview.setAttribute('aria-label', '전체 슬라이드 목차');
      document.body.appendChild(overview);
    }

    function buildOverview() {
      overview.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'overview-topbar';
      head.innerHTML = '<div><strong>전체 슬라이드 목차 (' + total + '장)</strong><span>클릭하면 해당 슬라이드로 바로 이동합니다 · Esc 닫기</span></div>'
        + '<button type="button" class="overview-close-btn">닫기 (Esc)</button>';
      head.querySelector('.overview-close-btn').addEventListener('click', () => toggleOverview(false));
      overview.appendChild(head);

      const grid = document.createElement('div');
      grid.className = 'overview-cards';

      slides.forEach((s, i) => {
        const t = document.createElement('button');
        t.type = 'button';
        t.className = 'thumb';
        t.setAttribute('data-slide-idx', String(i));
        t.style.padding = '0 0 56.25% 0';
        t.style.height = '0';
        t.style.position = 'relative';
        t.style.overflow = 'hidden';

        const title = s.getAttribute('data-title') ||
          (s.querySelector('h1,h2,h3') || {}).textContent || ('Slide ' + (i + 1));
        const section = s.getAttribute('data-section') || '';
        const timeTag = s.getAttribute('data-time') || '';

        const mini = document.createElement('div');
        mini.className = 'mini-slide';
        mini.style.position = 'absolute';
        mini.style.top = '0';
        mini.style.left = '0';
        mini.style.width = '1920px';
        mini.style.height = '1080px';
        mini.style.transformOrigin = 'top left';
        mini.style.pointerEvents = 'none';
        mini.style.background = 'var(--bg)';

        const clone = s.cloneNode(true);
        clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
        clone.querySelectorAll(NOTE_SEL).forEach(el => el.remove());
        clone.querySelectorAll('.counter').forEach(el => {
          const to = el.getAttribute('data-to');
          if (to !== null) el.textContent = to;
        });
        clone.className = 'slide is-active';
        clone.style.position = 'absolute';
        clone.style.inset = '0';
        clone.style.transform = 'none';
        clone.style.opacity = '1';

        mini.appendChild(clone);
        t.appendChild(mini);

        const overlay = document.createElement('div');
        overlay.className = 'thumb-scrim';

        const n = document.createElement('div');
        n.className = 'n';
        n.textContent = String(i + 1).padStart(2, '0') + (section ? ' · ' + section : '') + (timeTag ? ' (' + timeTag + ')' : '');

        const text = document.createElement('div');
        text.className = 't';
        text.textContent = title.trim().slice(0, 72);

        overlay.appendChild(n);
        overlay.appendChild(text);
        t.appendChild(overlay);

        t.addEventListener('click', () => { go(i); toggleOverview(false); });
        grid.appendChild(t);
      });
      overview.appendChild(grid);
      overviewBuilt = true;
    }

    function rescaleOverview() {
      const thumbs = overview.querySelectorAll('.thumb');
      if (!thumbs.length) return;
      const scale = thumbs[0].clientWidth / 1920;
      overview.querySelectorAll('.mini-slide').forEach(m => {
        m.style.transform = 'scale(' + scale + ')';
      });
      thumbs.forEach((th, i) => th.classList.toggle('is-current', i === idx));
    }

    window.addEventListener('resize', function () {
      if (overview.classList.contains('open')) rescaleOverview();
    });

    /* ===== Navigation ===== */
    function go(n, fromRemote) {
      n = Math.max(0, Math.min(total - 1, n));
      slides.forEach((s, i) => {
        s.classList.toggle('is-active', i === n);
        s.classList.toggle('is-prev', i < n);
      });
      idx = n;
      barFill.style.width = ((n + 1) / total * 100) + '%';

      document.querySelectorAll('.slide-number').forEach(numEl => {
        numEl.setAttribute('data-current', String(n + 1));
        numEl.setAttribute('data-total', String(total));
      });

      const activeSlide = slides[n];
      const note = activeSlide.querySelector(NOTE_SEL);
      const slideTitle = activeSlide.getAttribute('data-title') || '';
      const slideTime = activeSlide.getAttribute('data-time') || '';
      notes.innerHTML =
        '<div class="notes-bar-head">'
        + '<span><strong>[' + (n + 1) + ' / ' + total + ']</strong> ' + slideTitle + (slideTime ? ' · ' + slideTime : '') + '</span>'
        + '<button type="button" class="notes-close-btn">닫기 (N / Esc)</button>'
        + '</div>'
        + '<div class="notes-bar-body">' + (note ? note.innerHTML : '<p>이 슬라이드에는 강사 대본이 없습니다.</p>') + '</div>';
      const closeBtn = notes.querySelector('.notes-close-btn');
      if (closeBtn) closeBtn.addEventListener('click', () => toggleNotes(false));

      const hashTarget = '#/' + (n + 1);
      if (location.hash !== hashTarget) {
        try { history.replaceState(null, '', hashTarget); } catch (e) {}
      }

      /* Re-trigger entry animations */
      activeSlide.querySelectorAll('[data-anim]').forEach(el => {
        const a = el.getAttribute('data-anim');
        el.classList.remove('anim-' + a);
        void el.offsetWidth;
        el.classList.add('anim-' + a);
      });

      /* Counter-up animation (supports decimal precision via data-dec) */
      activeSlide.querySelectorAll('.counter').forEach(el => {
        const target = parseFloat(el.getAttribute('data-to') || el.textContent);
        const dec = parseInt(el.getAttribute('data-dec') || (target % 1 === 0 ? '0' : '1'), 10);
        const dur = parseInt(el.getAttribute('data-dur') || '900', 10);
        const start = performance.now();
        function tick(now) {
          const t = Math.min(1, (now - start) / dur);
          const v = target * (1 - Math.pow(1 - t, 3));
          el.textContent = dec > 0 ? v.toFixed(dec) : String(Math.round(v));
          if (t < 1) requestAnimationFrame(tick);
          else el.textContent = dec > 0 ? target.toFixed(dec) : String(Math.round(target));
        }
        requestAnimationFrame(tick);
      });

      if (!fromRemote && bc) {
        bc.postMessage({ type: 'go', idx: n });
      }

      window.dispatchEvent(new CustomEvent('html-ppt:slidechange', {
        detail: {
          idx: n,
          total: total,
          title: slideTitle,
          section: activeSlide.getAttribute('data-section') || '',
          time: slideTime
        }
      }));
    }

    /* ===== Theme cycling ===== */
    const root = document.documentElement;
    const themesAttr = root.getAttribute('data-themes') || document.body.getAttribute('data-themes');
    const themes = themesAttr ? themesAttr.split(',').map(s => s.trim()).filter(Boolean) : [];
    let themeIdx = 0;

    let themeBase = root.getAttribute('data-theme-base');
    if (!themeBase) {
      const existingLink = document.getElementById('theme-link');
      if (existingLink) {
        const rawHref = existingLink.getAttribute('href') || '';
        const lastSlash = rawHref.lastIndexOf('/');
        themeBase = lastSlash >= 0 ? rawHref.substring(0, lastSlash + 1) : 'assets/html-ppt/themes/';
      } else {
        themeBase = 'assets/html-ppt/themes/';
      }
    }

    if (themes.length) {
      const initialTheme = root.getAttribute('data-theme') || themes[0];
      const found = themes.indexOf(initialTheme);
      themeIdx = found >= 0 ? found : 0;
      root.setAttribute('data-theme', themes[themeIdx]);
    }

    function applyTheme(name) {
      let link = document.getElementById('theme-link');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'stylesheet';
        link.id = 'theme-link';
        document.head.appendChild(link);
      }
      link.href = themeBase + name + '.css';
      root.setAttribute('data-theme', name);
      document.querySelectorAll('.theme-indicator').forEach(ind => { ind.textContent = name; });
      window.dispatchEvent(new CustomEvent('html-ppt:themechange', { detail: { name: name } }));
    }

    function cycleTheme(fromRemote) {
      if (!themes.length) return;
      themeIdx = (themeIdx + 1) % themes.length;
      const name = themes[themeIdx];
      applyTheme(name);
      if (!fromRemote && bc) bc.postMessage({ type: 'theme', name: name });
    }

    if (bc) {
      bc.onmessage = function(e) {
        if (!e.data) return;
        if (e.data.type === 'go' && typeof e.data.idx === 'number') {
          go(e.data.idx, true);
        } else if (e.data.type === 'theme' && e.data.name) {
          const i = themes.indexOf(e.data.name);
          if (i >= 0) themeIdx = i;
          applyTheme(e.data.name);
        }
      };
    }

    function toggleNotes(force) {
      const isOpen = force !== undefined ? force : !notes.classList.contains('open');
      notes.classList.toggle('open', isOpen);
      window.dispatchEvent(new CustomEvent('html-ppt:notestoggle', { detail: { open: isOpen } }));
    }

    function toggleOverview(force) {
      const isOpen = force !== undefined ? force : !overview.classList.contains('open');
      if (isOpen && !overviewBuilt) buildOverview();
      overview.classList.toggle('open', isOpen);
      if (isOpen) {
        requestAnimationFrame(rescaleOverview);
      }
    }

    /* ========== PRESENTER MODE — Magnetic-card popup window (Korean) ========== */
    let presenterWin = null;

    function openPresenterWindow() {
      if (presenterWin && !presenterWin.closed) {
        presenterWin.focus();
        return;
      }

      const deckUrl = location.protocol + '//' + location.host + location.pathname;
      const slideMeta = slides.map((s, i) => {
        const note = s.querySelector(NOTE_SEL);
        return {
          title: s.getAttribute('data-title') || (s.querySelector('h1,h2,h3') || {}).textContent || ('Slide ' + (i + 1)),
          time: s.getAttribute('data-time') || '',
          notes: note ? note.innerHTML : ''
        };
      });

      const currentTheme = root.getAttribute('data-theme') || (themes[themeIdx] || '');
      const presenterHTML = buildPresenterHTML(deckUrl, slideMeta, total, idx, CHANNEL_NAME, currentTheme);

      presenterWin = window.open('', 'html-ppt-presenter', 'width=1320,height=840,menubar=no,toolbar=no');
      if (!presenterWin) {
        alert('팝업 차단을 해제하면 듀얼 모니터용 발표자 창을 열 수 있습니다. (단일 화면에서는 N 키로 하단 대본을 열 수 있습니다.)');
        return;
      }
      presenterWin.document.open();
      presenterWin.document.write(presenterHTML);
      presenterWin.document.close();
    }

    function buildPresenterHTML(deckUrl, slideMeta, total, startIdx, channelName, currentTheme) {
      const embed = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
      const metaJSON = embed(slideMeta);
      const deckUrlJSON = embed(deckUrl);
      const channelJSON = embed(channelName);
      const themeJSON = embed(currentTheme || '');
      const storageKey = 'html-ppt-presenter:' + location.pathname;

      return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>발표자 보기 · Claude Code 교사 연수</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    background: #17181d;
    color: #eaecef;
    font-family: "Pretendard Variable", "Pretendard", "Malgun Gothic", -apple-system, sans-serif;
    word-break: keep-all;
  }
  #stage { position: absolute; inset: 0; overflow: hidden; }
  .pcard {
    position: absolute; background: #0f1117;
    border: 1px solid rgba(255,255,255,.11); border-radius: 12px;
    box-shadow: 0 10px 34px rgba(0,0,0,.45);
    display: flex; flex-direction: column; overflow: hidden;
    min-width: 180px; min-height: 100px;
  }
  #card-cur   { left: 16px; top: 16px; width: calc(54% - 24px); height: calc((100% - 40px) * 0.64 - 16px); }
  #card-nxt   { left: calc(54% + 8px); top: 16px; width: calc(46% - 24px); height: calc((100% - 40px) * 0.40 - 16px); }
  #card-notes { left: calc(54% + 8px); top: calc((100% - 40px) * 0.40 + 8px); width: calc(46% - 24px); height: calc((100% - 40px) * 0.60 - 16px); }
  #card-timer { left: 16px; top: calc((100% - 40px) * 0.64 + 8px); width: calc(54% - 24px); height: calc((100% - 40px) * 0.36 - 16px); }
  .pcard.dragging { border-color: #d97757; z-index: 9999; }
  .pcard.resizing { border-color: #3fb950; z-index: 9999; }
  .pcard-head {
    display: flex; align-items: center; gap: 10px; padding: 9px 14px;
    background: rgba(255,255,255,.04); border-bottom: 1px solid rgba(255,255,255,.07);
    cursor: move; user-select: none; flex-shrink: 0;
  }
  .pcard-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dot-color, #d97757); flex-shrink: 0; }
  .pcard-title { font-size: 11.5px; letter-spacing: .08em; font-weight: 700; color: #9ea6b2; flex: 1; }
  .pcard-meta { font-size: 12px; color: #c9d1d9; font-variant-numeric: tabular-nums; font-weight: 600; }
  .pcard-body { flex: 1; position: relative; overflow: hidden; min-height: 0; }
  .pcard-preview .pcard-body { background: #000; }
  .pcard-preview iframe {
    position: absolute; top: 0; left: 0; width: 1920px; height: 1080px;
    border: none; transform-origin: top left; pointer-events: none; background: transparent;
  }
  .pcard-preview .preview-end {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    color: #6e7681; font-size: 15px; font-weight: 600;
  }
  .pcard-notes .pcard-body {
    padding: 16px 20px; overflow-y: auto; font-size: 18px; line-height: 1.75; color: #dde3ea;
  }
  .pcard-notes .pcard-body p { margin: 0 0 .85em 0; }
  .pcard-notes .pcard-body strong { color: #f29d76; font-weight: 700; }
  .pcard-notes .pcard-body em { color: #7aa2f7; font-style: normal; font-weight: 600; }
  .pcard-notes .pcard-body code {
    font-family: "JetBrains Mono", "Consolas", monospace; font-size: .88em;
    background: rgba(255,255,255,.09); padding: 1px 6px; border-radius: 4px;
  }
  .pcard-notes .empty { color: #6e7681; }
  .pcard-timer .pcard-body {
    display: flex; flex-direction: column; gap: 14px; padding: 18px 22px; justify-content: center;
  }
  .timer-top { display: flex; align-items: baseline; gap: 16px; flex-wrap: wrap; }
  .timer-display {
    font-family: "JetBrains Mono", "Consolas", monospace;
    font-size: 46px; font-weight: 800; color: #4ade80; letter-spacing: .03em; line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .timer-display.over-50 { color: #f59e0b; }
  .timer-display.over-60 { color: #f87171; }
  .timer-target { font-size: 15px; color: #8b949e; font-variant-numeric: tabular-nums; }
  .timer-row { display: flex; align-items: center; gap: 14px; font-size: 14px; color: #9ea6b2; }
  .timer-row .val { color: #ffffff; font-weight: 700; font-variant-numeric: tabular-nums; }
  .timer-controls { display: flex; gap: 8px; flex-wrap: wrap; }
  .timer-btn {
    background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.14);
    color: #eaecef; padding: 8px 14px; border-radius: 7px; font-size: 13px; font-weight: 600;
    cursor: pointer; font-family: inherit;
  }
  .timer-btn:hover { background: rgba(217,119,87,.22); border-color: #d97757; }
  .pcard-resize {
    position: absolute; right: 0; bottom: 0; width: 18px; height: 18px; cursor: nwse-resize;
    background: linear-gradient(135deg, transparent 50%, rgba(255,255,255,.24) 50%, rgba(255,255,255,.24) 60%, transparent 60%, transparent 70%, rgba(255,255,255,.24) 70%, rgba(255,255,255,.24) 80%, transparent 80%);
    z-index: 5;
  }
  .hint-bar {
    position: fixed; bottom: 0; left: 0; right: 0;
    background: rgba(0,0,0,.68); backdrop-filter: blur(8px);
    border-top: 1px solid rgba(255,255,255,.08);
    padding: 7px 16px; font-size: 12px; color: #9ea6b2;
    display: flex; gap: 18px; align-items: center; z-index: 1000;
  }
  .hint-bar kbd {
    background: rgba(255,255,255,.1); padding: 1px 6px; border-radius: 4px;
    font-family: "JetBrains Mono", monospace; font-size: 11px; color: #fff;
    border: 1px solid rgba(255,255,255,.14);
  }
  .hint-bar .reset-layout {
    margin-left: auto; background: transparent; border: 1px solid rgba(255,255,255,.18);
    color: #c9d1d9; padding: 4px 10px; border-radius: 5px; font-size: 11.5px; cursor: pointer; font-family: inherit;
  }
  .hint-bar .reset-layout:hover { background: rgba(248,113,113,.15); border-color: #f87171; color: #f87171; }
  body.is-dragging-card * { user-select: none !important; }
  body.is-dragging-card iframe { pointer-events: none !important; }
</style>
</head>
<body>
<div id="stage">
  <div class="pcard pcard-preview" id="card-cur" style="--dot-color:#d97757">
    <div class="pcard-head" data-drag>
      <span class="pcard-dot"></span>
      <span class="pcard-title">현재 슬라이드 · CURRENT</span>
      <span class="pcard-meta" id="cur-meta">—</span>
    </div>
    <div class="pcard-body"><iframe id="iframe-cur"></iframe></div>
    <div class="pcard-resize" data-resize></div>
  </div>
  <div class="pcard pcard-preview" id="card-nxt" style="--dot-color:#7aa2f7">
    <div class="pcard-head" data-drag>
      <span class="pcard-dot"></span>
      <span class="pcard-title">다음 슬라이드 · NEXT</span>
      <span class="pcard-meta" id="nxt-meta">—</span>
    </div>
    <div class="pcard-body"><iframe id="iframe-nxt"></iframe></div>
    <div class="pcard-resize" data-resize></div>
  </div>
  <div class="pcard pcard-notes" id="card-notes" style="--dot-color:#f59e0b">
    <div class="pcard-head" data-drag>
      <span class="pcard-dot"></span>
      <span class="pcard-title">강사 대본 · SPEAKER SCRIPT</span>
      <span class="pcard-meta" id="notes-time">—</span>
    </div>
    <div class="pcard-body" id="notes-body"></div>
    <div class="pcard-resize" data-resize></div>
  </div>
  <div class="pcard pcard-timer" id="card-timer" style="--dot-color:#4ade80">
    <div class="pcard-head" data-drag>
      <span class="pcard-dot"></span>
      <span class="pcard-title">60분 연수 타이머 · TIMER</span>
    </div>
    <div class="pcard-body">
      <div class="timer-top">
        <div class="timer-display" id="timer-display">00:00</div>
        <span class="timer-target">/ 60:00 목표</span>
      </div>
      <div class="timer-row">
        <span>진행 위치</span>
        <span class="val" id="timer-count">1 / ${total}</span>
        <span id="timer-slide-title" style="color:#9ea6b2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></span>
      </div>
      <div class="timer-controls">
        <button class="timer-btn" id="btn-prev">← 이전 슬라이드</button>
        <button class="timer-btn" id="btn-next">다음 슬라이드 →</button>
        <button class="timer-btn" id="btn-reset">타이머 초기화 (R)</button>
      </div>
    </div>
    <div class="pcard-resize" data-resize></div>
  </div>
</div>
<div class="hint-bar">
  <span><kbd>← →</kbd> 이동</span>
  <span><kbd>R</kbd> 타이머 초기화</span>
  <span><kbd>Esc</kbd> 창 닫기</span>
  <span style="color:#7d8590">카드 헤더 드래그로 이동 · 우하단 모서리로 크기 조절</span>
  <button class="reset-layout" id="reset-layout">레이아웃 초기화</button>
</div>
<script>
(function(){
  var slideMeta = ${metaJSON};
  var total = ${total};
  var idx = ${startIdx};
  var deckUrl = ${deckUrlJSON};
  var STORAGE_KEY = ${embed(storageKey)};
  var bc;
  try { bc = new BroadcastChannel(${channelJSON}); } catch(e) {}

  var iframeCur = document.getElementById('iframe-cur');
  var iframeNxt = document.getElementById('iframe-nxt');
  var notesBody = document.getElementById('notes-body');
  var notesTime = document.getElementById('notes-time');
  var curMeta = document.getElementById('cur-meta');
  var nxtMeta = document.getElementById('nxt-meta');
  var timerDisplay = document.getElementById('timer-display');
  var timerCount = document.getElementById('timer-count');
  var timerSlideTitle = document.getElementById('timer-slide-title');

  var CARD_IDS = ['card-cur','card-nxt','card-notes','card-timer'];
  var MIN_W = 180, MIN_H = 100;

  function defaultLayout() {
    var w = Math.max(640, window.innerWidth || 0);
    var h = Math.max(400, (window.innerHeight || 0) - 40);
    return {
      'card-cur':   { x: 16, y: 16, w: Math.round(w*0.54) - 24, h: Math.round(h*0.64) - 16 },
      'card-nxt':   { x: Math.round(w*0.54) + 8, y: 16, w: w - Math.round(w*0.54) - 24, h: Math.round(h*0.40) - 16 },
      'card-notes': { x: Math.round(w*0.54) + 8, y: Math.round(h*0.40) + 8, w: w - Math.round(w*0.54) - 24, h: h - Math.round(h*0.40) - 16 },
      'card-timer': { x: 16, y: Math.round(h*0.64) + 8, w: Math.round(w*0.54) - 24, h: h - Math.round(h*0.64) - 16 }
    };
  }
  function applyLayout(layout) {
    Object.keys(layout).forEach(function(id){
      var el = document.getElementById(id), l = layout[id];
      if (el && l) { el.style.left = l.x + 'px'; el.style.top = l.y + 'px'; el.style.width = l.w + 'px'; el.style.height = l.h + 'px'; }
    });
    rescaleAll();
  }
  function sanitizeLayout(layout) {
    if (!layout || typeof layout !== 'object') return null;
    var vw = Math.max(MIN_W, window.innerWidth || 0), vh = Math.max(MIN_H, window.innerHeight || 0), out = {};
    for (var i = 0; i < CARD_IDS.length; i++) {
      var l = layout[CARD_IDS[i]]; if (!l) return null;
      var cw = Math.min(Math.max(+l.w || 0, MIN_W), vw), ch = Math.min(Math.max(+l.h || 0, MIN_H), vh);
      var cx = Math.min(Math.max(+l.x || 0, 0), Math.max(0, vw - MIN_W)), cy = Math.min(Math.max(+l.y || 0, 0), Math.max(0, vh - 40));
      if (!isFinite(cw) || !isFinite(ch) || !isFinite(cx) || !isFinite(cy)) return null;
      out[CARD_IDS[i]] = { x: cx, y: cy, w: cw, h: ch };
    }
    return out;
  }
  function readLayout() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch(e) {}
    return sanitizeLayout(saved) || defaultLayout();
  }
  function saveLayout() {
    var layout = {};
    CARD_IDS.forEach(function(id){
      var el = document.getElementById(id);
      if (el) layout[id] = { x: parseInt(el.style.left,10)||0, y: parseInt(el.style.top,10)||0, w: parseInt(el.style.width,10)||300, h: parseInt(el.style.height,10)||200 };
    });
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); } catch(e) {}
  }
  function rescaleIframe(iframe) {
    if (!iframe || iframe.style.display === 'none') return;
    var body = iframe.parentElement, cw = body.clientWidth, ch = body.clientHeight;
    if (!cw || !ch) return;
    var s = Math.min(cw / 1920, ch / 1080);
    iframe.style.transform = 'scale(' + s + ')';
    iframe.style.left = Math.max(0, (cw - 1920 * s) / 2) + 'px';
    iframe.style.top = Math.max(0, (ch - 1080 * s) / 2) + 'px';
  }
  function rescaleAll() { rescaleIframe(iframeCur); rescaleIframe(iframeNxt); }
  applyLayout(readLayout());
  window.addEventListener('resize', rescaleAll);

  document.querySelectorAll('[data-drag]').forEach(function(handle){
    handle.addEventListener('mousedown', function(e){
      if (e.button !== 0) return;
      var card = handle.closest('.pcard'); if (!card) return;
      e.preventDefault(); card.classList.add('dragging'); document.body.classList.add('is-dragging-card');
      var sx = e.clientX, sy = e.clientY, sl = parseInt(card.style.left,10)||0, st = parseInt(card.style.top,10)||0;
      function onMove(ev){
        card.style.left = Math.max(0, Math.min(window.innerWidth - 100, sl + ev.clientX - sx)) + 'px';
        card.style.top = Math.max(0, Math.min(window.innerHeight - 50, st + ev.clientY - sy)) + 'px';
      }
      function onUp(){
        card.classList.remove('dragging'); document.body.classList.remove('is-dragging-card');
        document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); saveLayout();
      }
      document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
    });
  });

  document.querySelectorAll('[data-resize]').forEach(function(handle){
    handle.addEventListener('mousedown', function(e){
      if (e.button !== 0) return;
      var card = handle.closest('.pcard'); if (!card) return;
      e.preventDefault(); e.stopPropagation(); card.classList.add('resizing'); document.body.classList.add('is-dragging-card');
      var sx = e.clientX, sy = e.clientY, sw = parseInt(card.style.width,10)||card.offsetWidth, sh = parseInt(card.style.height,10)||card.offsetHeight;
      function onMove(ev){
        card.style.width = Math.max(180, sw + ev.clientX - sx) + 'px';
        card.style.height = Math.max(100, sh + ev.clientY - sy) + 'px';
        if (card.querySelector('iframe')) rescaleIframe(card.querySelector('iframe'));
      }
      function onUp(){
        card.classList.remove('resizing'); document.body.classList.remove('is-dragging-card');
        document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp);
        rescaleAll(); saveLayout();
      }
      document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
    });
  });

  var iframeReady = { cur: false, nxt: false };
  var currentTheme = ${themeJSON};
  function postPreviewGoto(iframe, n) {
    try { iframe.contentWindow.postMessage({ type: 'preview-goto', idx: n }, '*'); } catch(e) {}
  }
  window.addEventListener('message', function(e) {
    if (!e.data || e.data.type !== 'preview-ready') return;
    var iframe = null;
    if (e.source === iframeCur.contentWindow) {
      iframeReady.cur = true; iframe = iframeCur; postPreviewGoto(iframeCur, idx);
    } else if (e.source === iframeNxt.contentWindow) {
      iframeReady.nxt = true; iframe = iframeNxt; postPreviewGoto(iframeNxt, idx + 1 < total ? idx + 1 : idx);
    }
    if (iframe && currentTheme) {
      try { iframe.contentWindow.postMessage({ type: 'preview-theme', name: currentTheme }, '*'); } catch(err) {}
    }
    if (iframe) rescaleIframe(iframe);
  });

  function update(n) {
    n = Math.max(0, Math.min(total - 1, n));
    idx = n;
    if (iframeReady.cur) postPreviewGoto(iframeCur, n);
    curMeta.textContent = (n + 1) + ' / ' + total;
    if (n + 1 < total) {
      iframeNxt.style.display = '';
      var endEl = document.querySelector('#card-nxt .preview-end');
      if (endEl) endEl.remove();
      if (iframeReady.nxt) postPreviewGoto(iframeNxt, n + 1);
      nxtMeta.textContent = (n + 2) + ' / ' + total;
    } else {
      iframeNxt.style.display = 'none';
      var body = document.querySelector('#card-nxt .pcard-body');
      if (body && !body.querySelector('.preview-end')) {
        var end = document.createElement('div'); end.className = 'preview-end'; end.textContent = '— 마지막 슬라이드 —';
        body.appendChild(end);
      }
      nxtMeta.textContent = '끝';
    }
    var m = slideMeta[n] || {};
    notesBody.innerHTML = m.notes || '<span class="empty">이 슬라이드의 대본이 없습니다.</span>';
    notesTime.textContent = m.time || '';
    timerCount.textContent = (n + 1) + ' / ' + total;
    timerSlideTitle.textContent = m.title || '';
  }

  var tStart = Date.now();
  setInterval(function(){
    var s = Math.floor((Date.now() - tStart) / 1000);
    timerDisplay.textContent = String(Math.floor(s/60)).padStart(2,'0') + ':' + String(s%60).padStart(2,'0');
    timerDisplay.classList.toggle('over-50', s >= 3000 && s < 3600);
    timerDisplay.classList.toggle('over-60', s >= 3600);
  }, 1000);
  function resetTimer(){ tStart = Date.now(); timerDisplay.textContent = '00:00'; timerDisplay.classList.remove('over-50','over-60'); }

  if (bc) {
    bc.onmessage = function(e){
      if (!e.data) return;
      if (e.data.type === 'go') update(e.data.idx);
      else if (e.data.type === 'theme' && e.data.name) {
        currentTheme = e.data.name;
        [iframeCur, iframeNxt].forEach(function(iframe){
          try { iframe.contentWindow.postMessage({ type: 'preview-theme', name: e.data.name }, '*'); } catch(err) {}
        });
      }
    };
  }
  function go(n) { update(n); if (bc) bc.postMessage({ type: 'go', idx: idx }); }

  document.getElementById('btn-prev').addEventListener('click', function(){ go(idx - 1); });
  document.getElementById('btn-next').addEventListener('click', function(){ go(idx + 1); });
  document.getElementById('btn-reset').addEventListener('click', resetTimer);
  document.getElementById('reset-layout').addEventListener('click', function(){
    try { localStorage.removeItem(STORAGE_KEY); } catch(e){}
    applyLayout(defaultLayout());
  });

  document.addEventListener('keydown', function(e){
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch(e.key) {
      case 'ArrowRight': case ' ': case 'PageDown': go(idx + 1); e.preventDefault(); break;
      case 'ArrowLeft':  case 'PageUp':   go(idx - 1); e.preventDefault(); break;
      case 'Home': go(0); break;
      case 'End':  go(total - 1); break;
      case 'r': case 'R': resetTimer(); break;
      case 'Escape': window.close(); break;
    }
  });

  iframeCur.addEventListener('load', function(){ rescaleIframe(iframeCur); });
  iframeNxt.addEventListener('load', function(){ rescaleIframe(iframeNxt); });

  try {
    iframeCur.src = deckUrl + '?preview=' + (idx + 1);
    if (idx + 1 < total) iframeNxt.src = deckUrl + '?preview=' + (idx + 2);
    update(idx);
  } catch (e) {
    if (window.console && console.error) console.error('[html-ppt] presenter init:', e);
  }
})();
</` + `script>
</body></html>`;
    }

    function fullscreen() {
      const el = document.documentElement;
      if (!document.fullscreenElement) el.requestFullscreen && el.requestFullscreen().catch(() => {});
      else document.exitFullscreen && document.exitFullscreen().catch(() => {});
    }

    document.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.body.getAttribute('data-modal-open') === 'true') {
        if (e.key === 'Escape') { toggleOverview(false); toggleNotes(false); }
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && (tag === 'BUTTON' || tag === 'A')) return;

      switch (e.key) {
        case 'ArrowRight': case ' ': case 'PageDown': go(idx + 1); e.preventDefault(); break;
        case 'ArrowLeft':  case 'PageUp': go(idx - 1); e.preventDefault(); break;
        case 'Home': go(0); break;
        case 'End':  go(total - 1); break;
        case 'f': case 'F': fullscreen(); break;
        case 's': case 'S': openPresenterWindow(); break;
        case 'n': case 'N': toggleNotes(); break;
        case 'o': case 'O': case 'g': case 'G': toggleOverview(); break;
        case 't': case 'T': cycleTheme(); break;
        case 'Escape': toggleOverview(false); toggleNotes(false); break;
      }
    });

    /* Touch swipe navigation */
    (function initTouchNav(){
      var SWIPE_MIN_PX = 50, SWIPE_RATIO = 1.5, SWIPE_MAX_MS = 800;
      var x0 = 0, y0 = 0, t0 = 0, tracking = false;
      function interactive(target) {
        if (!target || !target.closest) return false;
        return !!target.closest('.overview, .notes-overlay, .workshop-modal, a, button, input, textarea, select, [data-no-swipe]');
      }
      document.addEventListener('touchstart', function(e){
        if (e.touches.length !== 1 || interactive(e.target)) { tracking = false; return; }
        x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); tracking = true;
      }, { passive: true });
      document.addEventListener('touchmove', function(e){
        if (e.touches.length > 1) tracking = false;
      }, { passive: true });
      document.addEventListener('touchend', function(e){
        if (!tracking) return; tracking = false;
        var t = e.changedTouches && e.changedTouches[0]; if (!t) return;
        if (Date.now() - t0 > SWIPE_MAX_MS) return;
        var dx = t.clientX - x0, dy = t.clientY - y0;
        if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * SWIPE_RATIO) return;
        go(dx < 0 ? idx + 1 : idx - 1);
      }, { passive: true });
      document.addEventListener('touchcancel', function(){ tracking = false; }, { passive: true });
    })();

    /* Public bridge API for deck toolbar */
    window.htmlPpt = {
      go: go,
      next: function () { go(idx + 1); },
      prev: function () { go(idx - 1); },
      openPresenter: openPresenterWindow,
      toggleNotes: toggleNotes,
      toggleOverview: toggleOverview,
      cycleTheme: cycleTheme,
      fullscreen: fullscreen,
      getIndex: function () { return idx; },
      getTotal: function () { return total; },
      getTheme: function () { return root.getAttribute('data-theme') || (themes[themeIdx] || ''); }
    };

    function fromHash() {
      const m = /^#\/(\d+)/.exec(location.hash || '');
      if (m) go(Math.max(0, parseInt(m[1], 10) - 1));
    }
    window.addEventListener('hashchange', fromHash);
    fromHash();
    go(idx);
  });
})();
