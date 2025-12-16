// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
// QuizPeek Pro - Content Script (Ultra Minimal & Stealth)
(function () {
  if (window.__quizpeek_initialized) return;
  window.__quizpeek_initialized = true;

  let shadowRoot = null;
  let hudContainer = null;
  let isDragging = false;
  let dragOffset = { x: 0, y: 0 };
  let isSnipping = false;
  let snipOverlay = null;

  // Khởi tạo Shadow DOM để cô lập hoàn toàn với website
  function initShadowDOM() {
    if (shadowRoot) return;

    const host = document.createElement('div');
    host.id = 'quizpeek-root';
    host.style.position = 'absolute';
    host.style.top = '0';
    host.style.left = '0';
    host.style.width = '0';
    host.style.height = '0';
    host.style.zIndex = '2147483647';
    (document.body || document.documentElement).appendChild(host);

    shadowRoot = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      }
      * {
        box-sizing: border-box;
      }

      /* Ultra Stealth HUD */
      .qp-hud {
        position: fixed;
        top: 20px;
        right: 20px;
        max-width: 460px;
        min-width: 80px;
        background: rgba(15, 23, 42, 0.95);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 9px;
        box-shadow: 0 10px 25px rgba(0, 0, 0, 0.6);
        color: #4ade80;
        font-size: 15px;
        font-weight: 700;
        line-height: 1.45;
        padding: 9px 30px 9px 13px;
        z-index: 2147483647;
        cursor: grab;
        user-select: text;
        transition: opacity 0.15s ease;
      }
      .qp-hud:active {
        cursor: grabbing;
      }
      .qp-hud.hidden {
        display: none !important;
      }

      /* Nút tắt nhỏ góc phải */
      .qp-close-btn {
        position: absolute;
        top: 5px;
        right: 7px;
        background: transparent;
        border: none;
        color: rgba(255, 255, 255, 0.35);
        font-size: 13px;
        cursor: pointer;
        padding: 2px 4px;
        line-height: 1;
        transition: color 0.15s;
      }
      .qp-close-btn:hover {
        color: #ffffff;
      }

      /* Trạng thái tải */
      .qp-status-box {
        display: flex;
        align-items: center;
        gap: 8px;
        color: #94a3b8;
        font-size: 12.5px;
        font-weight: 500;
      }
      .qp-spinner {
        width: 14px;
        height: 14px;
        border: 2px solid rgba(74, 222, 128, 0.25);
        border-top-color: #4ade80;
        border-radius: 50%;
        animation: qp-spin 0.7s linear infinite;
      }
      @keyframes qp-spin {
        to { transform: rotate(360deg); }
      }

      .qp-error {
        color: #f87171;
        font-size: 12.5px;
        font-weight: 500;
      }

      .qp-meta {
        margin-top: 4px;
        color: #94a3b8;
        font-size: 11.5px;
        font-weight: 400;
        line-height: 1.35;
      }

      .qp-actions {
        margin-top: 7px;
        display: flex;
        gap: 6px;
      }

      .qp-mini-btn {
        background: rgba(74, 222, 128, 0.16);
        border: 1px solid rgba(74, 222, 128, 0.4);
        color: #86efac;
        border-radius: 5px;
        padding: 3px 8px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }

      .qp-mini-btn.secondary {
        background: rgba(148, 163, 184, 0.15);
        border-color: rgba(148, 163, 184, 0.35);
        color: #cbd5e1;
      }

      /* Vùng kéo chuột khoanh */
      .qp-snip-overlay {
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        cursor: crosshair;
        z-index: 2147483646;
        background: rgba(0, 0, 0, 0.25);
        user-select: none;
      }
      .qp-snip-box {
        position: absolute;
        border: 2px dashed #4ade80;
        background: rgba(74, 222, 128, 0.08);
        pointer-events: none;
        box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.4);
      }
    `;
    shadowRoot.appendChild(style);

    // Tạo HUD Box
    hudContainer = document.createElement('div');
    hudContainer.className = 'qp-hud hidden';
    hudContainer.innerHTML = `
      <button class="qp-close-btn" id="qp-btn-close" title="Đóng (Esc)">✕</button>
      <div id="qp-content-body"></div>
    `;

    shadowRoot.appendChild(hudContainer);
    setupHudEvents();
  }

  // Cấu hình kéo thả và đóng
  function setupHudEvents() {
    const btnClose = shadowRoot.getElementById('qp-btn-close');

    // Kéo thả toàn bộ thẻ
    hudContainer.addEventListener('mousedown', (e) => {
      if (e.target === btnClose || e.target.closest('button')) return;
      isDragging = true;
      const rect = hudContainer.getBoundingClientRect();
      dragOffset.x = e.clientX - rect.left;
      dragOffset.y = e.clientY - rect.top;
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      let newLeft = e.clientX - dragOffset.x;
      let newTop = e.clientY - dragOffset.y;

      const maxLeft = window.innerWidth - hudContainer.offsetWidth;
      const maxTop = window.innerHeight - hudContainer.offsetHeight;
      newLeft = Math.max(10, Math.min(newLeft, maxLeft - 10));
      newTop = Math.max(10, Math.min(newTop, maxTop - 10));

      hudContainer.style.left = `${newLeft}px`;
      hudContainer.style.top = `${newTop}px`;
      hudContainer.style.right = 'auto';
    });

    window.addEventListener('mouseup', () => {
      isDragging = false;
    });

    // Đóng
    btnClose.addEventListener('click', () => {
      hudContainer.classList.add('hidden');
    });

    // Phím tắt ESC đóng HUD
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (isSnipping) {
          cancelSnip();
        } else if (hudContainer && !hudContainer.classList.contains('hidden')) {
          hudContainer.classList.add('hidden');
        }
      }
    });
  }

  // Lọc duy nhất đáp án: Loại bỏ chữ "ĐÁP ÁN:", bỏ giải thích
  function formatOnlyAnswer(text) {
    if (!text) return '';
    let str = text.trim();

    // Cắt bỏ phần GIẢI THÍCH nếu model có lỡ sinh ra
    str = str.split(/\n\s*(?:GIẢI THÍCH|EXPLANATION|Giải thích|Giải thích chi tiết)\s*:/i)[0].trim();

    // Xóa các tiền tố như "ĐÁP ÁN:", "Đáp án:", "ANSWER:", "**ĐÁP ÁN:**"
    str = str.replace(/^\*{0,2}(?:ĐÁP ÁN|ANSWER|Đáp án|Câu trả lời|Kết quả)\s*:\s*\*{0,2}/i, '').trim();

    // Xóa dấu ** bao quanh nếu có
    str = str.replace(/^\*\*(.*?)\*\*$/, '$1').trim();

    return escapeHtml(str);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Hiển thị trạng thái đang xử lý
  function showStatus(msg) {
    initShadowDOM();
    hudContainer.classList.remove('hidden');

    const body = shadowRoot.getElementById('qp-content-body');
    body.innerHTML = `
      <div class="qp-status-box">
        <div class="qp-spinner"></div>
        <span>${escapeHtml(msg || '...')}</span>
      </div>
    `;
  }

  // Hiển thị duy nhất đáp án
  function showAnswer(answerText) {
    initShadowDOM();
    hudContainer.classList.remove('hidden');

    const body = shadowRoot.getElementById('qp-content-body');
    const cleaned = formatOnlyAnswer(answerText);
    body.innerHTML = `<span>${cleaned}</span>`;
  }

  // Hiển thị lỗi
  function showError(errMsg) {
    initShadowDOM();
    hudContainer.classList.remove('hidden');

    const body = shadowRoot.getElementById('qp-content-body');
    body.innerHTML = `<span class="qp-error">⚠️ ${escapeHtml(errMsg)}</span>`;
  }

  // Read rendered text nodes instead of a fixed list of tags/classes. All state is
  // local to this capture so a page rerender cannot leave cached question text.
  function extractContentFromRect(x, y, w, h) {
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) {
      return { hasVisual: true, text: '' };
    }
    const selection = { left: x, top: y, right: x + w, bottom: y + h };
    const intersects = (a, b) => a.width !== 0 && a.height !== 0 &&
      a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
    const styles = new WeakMap();
    const seen = new WeakSet();
    const fragments = [];
    let visited = 0;
    let characters = 0;
    let hasVisual = false;
    const styleOf = (el) => {
      if (!styles.has(el)) styles.set(el, getComputedStyle(el));
      return styles.get(el);
    };
    const parentOf = (el) => el.assignedSlot || el.parentElement || el.getRootNode().host;

    function visibleRects(rects, clip) {
      const visible = {
        left: Math.max(selection.left, clip.left), top: Math.max(selection.top, clip.top),
        right: Math.min(selection.right, clip.right), bottom: Math.min(selection.bottom, clip.bottom)
      };
      if (visible.right <= visible.left || visible.bottom <= visible.top) return [];
      return Array.from(rects).filter(rect => intersects(rect, visible));
    }

    function visit(node, clip, block, depth = 0) {
      if (seen.has(node)) return;
      seen.add(node);
      if (++visited > 15000 || characters > 60000 || depth > 128) {
        hasVisual = true; // Use the image rather than silently sending partial text.
        return;
      }
      if (node.nodeType === Node.TEXT_NODE) {
        if (!node.textContent.trim()) return;
        const parent = parentOf(node);
        if (!parent || styleOf(parent).visibility !== 'visible') return;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rects = visibleRects(range.getClientRects(), clip);
        if (!rects.length) return;
        // A cut-off line cannot safely be treated as a complete question.
        if (rects.some(r => r.left < selection.left - 2 || r.right > selection.right + 2 ||
          r.top < selection.top - 2 || r.bottom > selection.bottom + 2 ||
          r.left < clip.left - 2 || r.right > clip.right + 2 ||
          r.top < clip.top - 2 || r.bottom > clip.bottom + 2)) hasVisual = true;
        const text = node.textContent.replace(/\s+/g, ' ');
        characters += text.length;
        if (characters > 60000) { hasVisual = true; return; }
        fragments.push({ text, block, first: rects[0], last: rects[rects.length - 1] });
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node;
      const tag = el.tagName.toUpperCase();
      if (el.id === 'quizpeek-root' || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD)$/.test(tag)) return;
      const style = styleOf(el);
      if (style.display === 'none' || Number(style.opacity) === 0 || style.contentVisibility === 'hidden') return;
      const rect = el.getBoundingClientRect();
      const rendered = style.visibility === 'visible' && visibleRects(el.getClientRects(), clip).length > 0;
      if (rendered) {
        // Frame contents, graphics and CSS-generated content need the image path.
        // Do not read form values or hidden accessibility labels as question text.
        if (/^(IMG|CANVAS|SVG|VIDEO|IFRAME|OBJECT|EMBED|MATH|INPUT|TEXTAREA|SELECT)$/.test(tag) &&
          !(tag === 'INPUT' && /^(radio|checkbox)$/.test(el.type))) hasVisual = true;
        if (style.backgroundImage !== 'none') hasVisual = true;
        if (style.order !== '0' || style.flexDirection.endsWith('reverse') || style.gridAutoFlow.includes('dense')) hasVisual = true;
        for (const pseudo of ['::before', '::after']) {
          const content = getComputedStyle(el, pseudo).content;
          if (content && !['none', 'normal', '""', "''"].includes(content)) hasVisual = true;
        }
      }
      if (/^(IMG|CANVAS|SVG|VIDEO|IFRAME|OBJECT|EMBED|MATH|INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
      let childClip = clip;
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
        childClip = {
          left: style.overflowX !== 'visible' ? Math.max(clip.left, rect.left) : clip.left,
          right: style.overflowX !== 'visible' ? Math.min(clip.right, rect.right) : clip.right,
          top: style.overflowY !== 'visible' ? Math.max(clip.top, rect.top) : clip.top,
          bottom: style.overflowY !== 'visible' ? Math.min(clip.bottom, rect.bottom) : clip.bottom
        };
        if (childClip.right <= childClip.left || childClip.bottom <= childClip.top) return;
      }
      const childBlock = /^(block|flow-root|flex|grid|list-item|table-cell|table-caption)/.test(style.display) ? el : block;
      // Traverse the composed tree once, including slotted content in open roots.
      const assigned = tag === 'SLOT' ? el.assignedNodes({ flatten: true }) : [];
      const children = assigned.length ? assigned : (el.shadowRoot || el).childNodes;
      for (const child of children) {
        if (visited > 15000 || characters > 60000) { hasVisual = true; break; }
        visit(child, childClip, childBlock, depth + 1);
      }
    }

    visit(document.body || document.documentElement,
      { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }, null);
    let text = '';
    let previous = null;
    for (const fragment of fragments) {
      if (previous) {
        const newLine = previous.block !== fragment.block ||
          Math.abs(previous.last.top - fragment.first.top) > Math.min(previous.last.height, fragment.first.height) / 2;
        if (newLine) text += '\n';
        else if (!/\s$/.test(text) && !/^\s/.test(fragment.text) &&
          Math.max(fragment.first.left - previous.last.right, previous.last.left - fragment.first.right) > 1) text += ' ';
      }
      text += fragment.text;
      previous = fragment;
    }
    // Preserve repeated choices: equal text can belong to different answers.
    return { hasVisual, text: text.split('\n').map(line => line.trim()).filter(Boolean).join('\n') };
  }

  // Công cụ khoanh vùng câu hỏi (Snip Tool)
  function startSnip() {
    initShadowDOM();

    // Ưu tiên văn bản đã chọn để tránh chụp ảnh khi không cần thiết.
    const selectedText = window.getSelection()?.toString()?.trim();
    if (selectedText && selectedText.length > 8) {
      showStatus('...');
      chrome.runtime.sendMessage({
        action: 'SOLVE_TEXT',
        text: selectedText
      });
      return;
    }

    if (isSnipping) return;
    isSnipping = true;

    snipOverlay = document.createElement('div');
    snipOverlay.className = 'qp-snip-overlay';
    snipOverlay.innerHTML = `<div class="qp-snip-box" id="qp-box" style="display:none;"></div>`;

    shadowRoot.appendChild(snipOverlay);

    let startX = 0;
    let startY = 0;
    let box = snipOverlay.querySelector('#qp-box');
    let selecting = false;

    snipOverlay.addEventListener('mousedown', (e) => {
      selecting = true;
      startX = e.clientX;
      startY = e.clientY;
      box.style.left = `${startX}px`;
      box.style.top = `${startY}px`;
      box.style.width = '0px';
      box.style.height = '0px';
      box.style.display = 'block';
      e.preventDefault();
    });

    snipOverlay.addEventListener('mousemove', (e) => {
      if (!selecting) return;
      const currentX = e.clientX;
      const currentY = e.clientY;

      const left = Math.min(startX, currentX);
      const top = Math.min(startY, currentY);
      const width = Math.abs(currentX - startX);
      const height = Math.abs(currentY - startY);

      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.width = `${width}px`;
      box.style.height = `${height}px`;
    });

    snipOverlay.addEventListener('mouseup', (e) => {
      if (!selecting) return;
      selecting = false;

      const currentX = e.clientX;
      const currentY = e.clientY;
      const left = Math.min(startX, currentX);
      const top = Math.min(startY, currentY);
      const width = Math.abs(currentX - startX);
      const height = Math.abs(currentY - startY);

      if (width > 15 && height > 15) {
        cancelSnip();

        const domContent = extractContentFromRect(left, top, width, height);

        if (!domContent.hasVisual && domContent.text && domContent.text.length > 20) {
          showStatus('...');
          chrome.runtime.sendMessage({
            action: 'SOLVE_TEXT',
            text: domContent.text
          });
        } else {
          chrome.runtime.sendMessage({
            action: 'CROP_AND_SOLVE',
            cropArea: {
              x: left,
              y: top,
              width: width,
              height: height,
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight
            }
          });
        }
      } else {
        cancelSnip();
      }
    });
  }

  function cancelSnip() {
    isSnipping = false;
    if (snipOverlay && snipOverlay.parentNode) {
      snipOverlay.parentNode.removeChild(snipOverlay);
      snipOverlay = null;
    }
  }

  // ==================== WAYGROUND DIRECT DOM MODE ====================
  const wg = globalThis.QuizPeekWayground;
  const wgSessionId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    ? crypto.randomUUID()
    : `qp-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  let wgSettings = {
    waygroundAutoSolve: true,
    highlightOption: true,
    autoClickOption: true,
    answerDelay: 0,
    silentMode: false,
    answerDetailLevel: 'concise'
  };

  let wgSubmitNonce = 0;
  let wgRequestSeq = 0;
  let wgActiveKey = null;
  let wgCurrentQuestion = null;
  let wgLastAnswerText = '';
  let wgLastExplanation = '';
  let wgScanTimer = null;
  let wgDelayTimer = null;
  let wgDelayInterval = null;
  let wgManualPending = false;
  let wgObserver;

  function loadWaygroundSettings() {
    return new Promise((resolve) => {
      try {
        if (!chrome?.storage?.sync) {
          resolve(wgSettings);
          return;
        }
        chrome.storage.sync.get(
          ['waygroundAutoSolve', 'highlightOption', 'autoClickOption', 'answerDelay', 'silentMode', 'answerDetailLevel'],
          (data) => {
            if (chrome.runtime?.lastError || !data) {
              resolve(wgSettings);
              return;
            }
            wgSettings = {
              waygroundAutoSolve: data.waygroundAutoSolve !== false,
              highlightOption: data.highlightOption !== false,
              autoClickOption: data.autoClickOption !== false,
              answerDelay: Math.max(0, Math.min(30, Number(data.answerDelay) || 0)),
              silentMode: Boolean(data.silentMode),
              answerDetailLevel: data.answerDetailLevel || 'concise'
            };
            resolve(wgSettings);
          }
        );
      } catch (_) {
        resolve(wgSettings);
      }
    });
  }

  function clearDelayTimers() {
    if (wgDelayTimer) {
      clearTimeout(wgDelayTimer);
      wgDelayTimer = null;
    }
    if (wgDelayInterval) {
      clearInterval(wgDelayInterval);
      wgDelayInterval = null;
    }
  }

  function cancelWaygroundQuestion({ hideHud = false } = {}) {
    clearDelayTimers();
    wgSubmitNonce += 1;
    wgActiveKey = null;
    wgCurrentQuestion = null;
    wgLastAnswerText = '';
    wgLastExplanation = '';
    wgManualPending = false;
    wg?.cleanupWaygroundHighlights(document);
    try {
      chrome.runtime?.sendMessage?.({ action: 'CANCEL_WAYGROUND_QUESTION' })?.catch?.(() => {});
    } catch (_) {}
    if (hideHud && hudContainer && !hudContainer.classList.contains('hidden')) {
      hudContainer.classList.add('hidden');
    }
  }

  function notifyPopupWaygroundState() {
    try {
      chrome.runtime?.sendMessage?.({
        action: 'WAYGROUND_STATE_UPDATED',
        state: {
          question: wgCurrentQuestion ? { title: wgCurrentQuestion.title, type: wgCurrentQuestion.type, counter: wgCurrentQuestion.counter } : null,
          answer: wgLastAnswerText,
          explanation: wgLastExplanation
        }
      })?.catch?.(() => {});
    } catch (_) {}
  }

  function showWaygroundHud(answerLine, metaLine = '', actions = null) {
    if (wgSettings.silentMode) return;
    initShadowDOM();
    hudContainer.classList.remove('hidden');
    const body = shadowRoot.getElementById('qp-content-body');
    const metaHtml = metaLine ? `<div class="qp-meta">${escapeHtml(metaLine)}</div>` : '';
    const actionsHtml = actions
      ? `<div class="qp-actions">
           <button type="button" class="qp-mini-btn" id="qp-wg-now">${escapeHtml(actions.nowLabel)}</button>
           <button type="button" class="qp-mini-btn secondary" id="qp-wg-cancel">${escapeHtml(actions.cancelLabel)}</button>
         </div>`
      : '';
    body.innerHTML = `<div>${escapeHtml(answerLine)}</div>${metaHtml}${actionsHtml}`;

    if (actions) {
      shadowRoot.getElementById('qp-wg-now')?.addEventListener('click', actions.onNow);
      shadowRoot.getElementById('qp-wg-cancel')?.addEventListener('click', actions.onCancel);
    }
  }

  async function runWaygroundScan({ force = false } = {}) {
    if (!wg || !wg.isWaygroundHost()) return;
    await wgSettingsReady;
    if (!force && (!wgSettings.waygroundAutoSolve || !wg.isGameplayUrl(location.href))) return;
    if (!chrome?.runtime?.id) {
      if (force) showError('Extension vừa được tải lại — hãy F5 trang Wayground.');
      return;
    }

    const q = wg.extractWaygroundQuestion(document);
    if (!q) {
      if (wgActiveKey !== null || wgCurrentQuestion !== null) {
        cancelWaygroundQuestion({ hideHud: true });
        notifyPopupWaygroundState();
      } else if (force) {
        showError('Không tìm thấy câu hỏi Wayground đang mở trên màn hình.');
      }
      return;
    }

    if (!force && q.key === wgActiveKey) {
      return;
    }

    if (
      !force &&
      q.type === 'quiz' &&
      q.optionElements.some(el => el.getAttribute('aria-selected') === 'true' || el.classList.contains('is-selected'))
    ) {
      return;
    }

    cancelWaygroundQuestion();
    wgActiveKey = q.key;
    wgManualPending = force;
    const myNonce = ++wgSubmitNonce;
    const requestId = `${wgSessionId}:${++wgRequestSeq}`;

    wgCurrentQuestion = {
      requestId,
      key: q.key,
      quesId: q.quesId,
      counter: q.counter,
      type: q.type,
      title: q.title,
      imageUrl: q.imageUrl,
      choices: q.choices,
      optionImages: q.optionImages
    };

    if (!wgSettings.silentMode || force) {
      showStatus('⚡ Đang đọc DOM & giải câu hỏi...');
    }
    notifyPopupWaygroundState();

    chrome.runtime.sendMessage(
      { action: 'SOLVE_WAYGROUND_QUESTION', question: wgCurrentQuestion, force: Boolean(force) },
      (resp) => {
        if (myNonce !== wgSubmitNonce) return;
        if (chrome.runtime?.lastError) {
          if (!wgSettings.silentMode || force) {
            showError('Lỗi kết nối Extension: ' + chrome.runtime.lastError.message);
          }
          return;
        }
        if (resp?.error && !resp?.ok && !resp?.cancelled && !resp?.duplicate) {
          if (!wgSettings.silentMode || force) {
            showError(resp.error);
          }
        }
      }
    );
  }

  function scheduleWaygroundScan(delay = 220) {
    if (wgScanTimer !== null || !wgSettings.waygroundAutoSolve || !wg.isGameplayUrl(location.href)) return;
    wgScanTimer = setTimeout(() => {
      wgScanTimer = null;
      runWaygroundScan({ force: false });
    }, delay);
  }

  function handleWaygroundAnswer(req) {
    if (!wg || !wgCurrentQuestion || req.requestId !== wgCurrentQuestion.requestId) return;

    const myNonce = wgSubmitNonce;
    const live = wg.extractWaygroundQuestion(document);
    if (!wg.verifyQuestionStillMatches(wgCurrentQuestion, live)) {
      cancelWaygroundQuestion({ hideHud: true });
      return;
    }

    const answerSummary = Array.isArray(req.answers) && req.answers.length
      ? req.answers.join(' | ')
      : (req.text || '');

    wgLastAnswerText = answerSummary;
    wgLastExplanation = req.explanation || '';
    notifyPopupWaygroundState();

    if (wgSettings.highlightOption && !wgSettings.silentMode && live.type !== 'open_ended') {
      wg.highlightWaygroundOptions(live.optionElements, req.indices, wgSettings.silentMode);
    }

    const metaParts = [];
    if (wgSettings.answerDetailLevel === 'detailed' && req.explanation) {
      metaParts.push(req.explanation);
    }
    if (req.elapsed) metaParts.push(req.elapsed);

    if (!wgSettings.autoClickOption) {
      if (!wgSettings.silentMode || wgManualPending) {
        showWaygroundHud(`💡 ${answerSummary}`, metaParts.join(' · '));
      }
      wgManualPending = false;
      return;
    }

    const executeClick = () => {
      clearDelayTimers();
      if (myNonce !== wgSubmitNonce || !wgSettings.autoClickOption) return;
      const latest = wg.extractWaygroundQuestion(document);
      if (!wg.verifyQuestionStillMatches(wgCurrentQuestion, latest)) {
        cancelWaygroundQuestion({ hideHud: true });
        return;
      }
      const clicked = wg.clickWaygroundAnswer(latest, req, () => myNonce === wgSubmitNonce, document);
      if (!wgSettings.silentMode || wgManualPending) {
        showWaygroundHud(
          clicked ? `✅ ${answerSummary}` : `⚠️ Không thể click: ${answerSummary}`,
          metaParts.join(' · ')
        );
      }
      wgManualPending = false;
    };

    const delaySec = Math.max(0, Math.min(30, Number(wgSettings.answerDelay) || 0));
    if (delaySec > 0) {
      const clickAt = Date.now() + delaySec * 1000;
      const renderCountdown = (remainingSec) => {
        showWaygroundHud(
          `⏳ ${answerSummary}`,
          `Tự click sau ${remainingSec.toFixed(1).replace(/\.0$/, '')}s`,
          {
            nowLabel: 'Click ngay',
            cancelLabel: 'Hủy',
            onNow: () => executeClick(),
            onCancel: () => {
              clearDelayTimers();
              wgSubmitNonce += 1;
              showWaygroundHud(`💡 ${answerSummary}`, 'Đã hủy tự click');
            }
          }
        );
      };
      renderCountdown(delaySec);
      wgDelayInterval = setInterval(() => {
        if (myNonce !== wgSubmitNonce) {
          clearDelayTimers();
          return;
        }
        const remaining = Math.max(0, (clickAt - Date.now()) / 1000);
        if (remaining <= 0.05) {
          if (wgDelayInterval) {
            clearInterval(wgDelayInterval);
            wgDelayInterval = null;
          }
          return;
        }
        renderCountdown(Math.ceil(remaining * 2) / 2);
      }, 250);
      wgDelayTimer = setTimeout(executeClick, delaySec * 1000);
    } else {
      executeClick();
    }
  }

  function handleWaygroundStatus(req) {
    if (!wgCurrentQuestion || (req.requestId && req.requestId !== wgCurrentQuestion.requestId)) return;
    if (!wgSettings.silentMode || wgManualPending) {
      showStatus(req.message || '⏳ Đang chờ...');
    }
  }

  function handleWaygroundError(req) {
    if (!wgCurrentQuestion || (req.requestId && req.requestId !== wgCurrentQuestion.requestId)) return;
    if (!wgSettings.silentMode || wgManualPending) {
      showError(req.error || 'Không thể giải câu hỏi Wayground.');
    }
    wgManualPending = false;
  }

  const wgSettingsReady = wg && wg.isWaygroundHost() ? loadWaygroundSettings() : Promise.resolve();

  function updateWaygroundObserver() {
    wgObserver.disconnect();
    if (!wgSettings.waygroundAutoSolve || !wg.isGameplayUrl(location.href)) return;
    wgObserver.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['disabled', 'aria-disabled', 'class', 'data-quesid', 'src']
    });
    scheduleWaygroundScan(100);
  }

  if (wg && wg.isWaygroundHost()) {

    try {
      chrome.storage?.onChanged?.addListener((changes, area) => {
        if (area !== 'sync') return;
        if ('waygroundAutoSolve' in changes) {
          wgSettings.waygroundAutoSolve = changes.waygroundAutoSolve.newValue !== false;
          clearTimeout(wgScanTimer);
          wgScanTimer = null;
          if (!wgSettings.waygroundAutoSolve && !wgManualPending && wgCurrentQuestion) {
            cancelWaygroundQuestion({ hideHud: true });
            notifyPopupWaygroundState();
          }
          updateWaygroundObserver();
        }
        if ('highlightOption' in changes) {
          wgSettings.highlightOption = changes.highlightOption.newValue !== false;
          if (!wgSettings.highlightOption) {
            wg.cleanupWaygroundHighlights(document);
          }
        }
        if ('autoClickOption' in changes) {
          wgSettings.autoClickOption = changes.autoClickOption.newValue !== false;
          if (!wgSettings.autoClickOption) {
            const hadTimer = Boolean(wgDelayTimer);
            clearDelayTimers();
            wgSubmitNonce += 1;
            if (hadTimer && wgLastAnswerText && !wgSettings.silentMode) {
              showWaygroundHud(`💡 ${wgLastAnswerText}`, 'Đã tắt tự click');
            }
          }
        }
        if ('answerDelay' in changes) wgSettings.answerDelay = Math.max(0, Math.min(30, Number(changes.answerDelay.newValue) || 0));
        if ('silentMode' in changes) {
          wgSettings.silentMode = Boolean(changes.silentMode.newValue);
          if (wgSettings.silentMode) {
            wg.cleanupWaygroundHighlights(document);
            if (hudContainer) hudContainer.classList.add('hidden');
          }
        }
        if ('answerDetailLevel' in changes) wgSettings.answerDetailLevel = changes.answerDetailLevel.newValue || 'concise';
      });
    } catch (_) {}

    wgObserver = new MutationObserver((mutations) => {
      const relevant = mutations.some((mutation) => {
        const target = mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement;
        return target && !target.closest('#quizpeek-root, .qp-checkmark');
      });
      if (relevant) scheduleWaygroundScan(220);
    });
    wgSettingsReady.then(updateWaygroundObserver);

    let lastHref = location.href;
    const onNavigation = () => {
      if (location.href === lastHref) return;
      lastHref = location.href;
      if (!wg.isGameplayUrl(lastHref) && wgCurrentQuestion) {
        cancelWaygroundQuestion({ hideHud: true });
        notifyPopupWaygroundState();
      }
      updateWaygroundObserver();
    };
    if (window.navigation) {
      window.navigation.addEventListener('currententrychange', onNavigation);
    } else {
      setInterval(onNavigation, 800);
    }
  }

  // Lắng nghe phím tắt trực tiếp trên trang
  window.addEventListener('keydown', (e) => {
    // Alt + K: Đọc DOM Wayground và click đáp án ngay
    if (e.altKey && (e.key === 'k' || e.key === 'K' || e.code === 'KeyK')) {
      if (wg && wg.isWaygroundHost()) {
        e.preventDefault();
        e.stopPropagation();
        runWaygroundScan({ force: true });
      }
    }
    // Alt + Q: Khoanh vùng câu hỏi hoặc giải text bôi đen
    else if (e.altKey && (e.key === 'q' || e.key === 'Q' || e.code === 'KeyQ')) {
      e.preventDefault();
      e.stopPropagation();
      startSnip();
    }
    // Alt + S: Chụp toàn bộ màn hình tab
    else if (e.altKey && (e.key === 's' || e.key === 'S' || e.code === 'KeyS')) {
      e.preventDefault();
      e.stopPropagation();
      chrome.runtime.sendMessage({ action: 'TRIGGER_FULL_TAB' });
    }
    // Alt + X: Ẩn / Hiện HUD
    else if (e.altKey && (e.key === 'x' || e.key === 'X' || e.code === 'KeyX')) {
      e.preventDefault();
      e.stopPropagation();
      initShadowDOM();
      hudContainer.classList.toggle('hidden');
    }
  }, true);

  // Lắng nghe messages từ Background Script
  chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
    if (req.action === 'PING') {
      sendResponse({ pong: true, waygroundReady: Boolean(wg && wg.isWaygroundHost()) });
      return true;
    } else if (req.action === 'MANUAL_SOLVE_DOM') {
      if (wg && wg.isWaygroundHost()) {
        runWaygroundScan({ force: true });
      } else {
        showError('Tính năng Click DOM chỉ hoạt động trên trang Wayground / Quizizz.');
      }
    } else if (req.action === 'WAYGROUND_ANSWER') {
      handleWaygroundAnswer(req);
    } else if (req.action === 'WAYGROUND_STATUS') {
      handleWaygroundStatus(req);
    } else if (req.action === 'WAYGROUND_ERROR') {
      handleWaygroundError(req);
    } else if (req.action === 'GET_WAYGROUND_STATE') {
      sendResponse({
        isWayground: Boolean(wg && wg.isWaygroundHost()),
        question: wgCurrentQuestion ? { title: wgCurrentQuestion.title, type: wgCurrentQuestion.type, counter: wgCurrentQuestion.counter } : null,
        answer: wgLastAnswerText,
        explanation: wgLastExplanation
      });
      return true;
    } else if (req.action === 'START_SNIP') {
      startSnip();
    } else if (req.action === 'SHOW_STATUS') {
      showStatus(req.message);
    } else if (req.action === 'PREPARE_CAPTURE') {
      hudContainer?.classList.add('hidden');
      requestAnimationFrame(() => requestAnimationFrame(() => sendResponse({ ok: true })));
      return true;
    } else if (req.action === 'SHOW_ANSWER') {
      showAnswer(req.answer);
    } else if (req.action === 'SHOW_ERROR') {
      showError(req.error);
    } else if (req.action === 'TOGGLE_HUD') {
      initShadowDOM();
      hudContainer.classList.toggle('hidden');
    }
  });

})();
