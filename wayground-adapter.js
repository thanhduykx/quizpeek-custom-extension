// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
// Wayground (formerly Quizizz) DOM extraction, highlighting, and direct DOM clicking adapter.
(function initWaygroundAdapter(global) {
  'use strict';

  const OPTION_SELECTORS = [
    '[role="listbox"] [role="option"]',
    'button.option[role="option"]',
    '[role="option"].is-selectable'
  ];

  const SUBMIT_SELECTORS = [
    'button[data-cy="submit-button"]',
    'button[aria-label="Submit"]',
    'button[data-track*="Submit"]'
  ];

  function isWaygroundHost(hostname = global.location?.hostname || '') {
    return /(^|\.)(wayground\.com|quizizz\.com)$/i.test(String(hostname));
  }

  function isGameplayUrl(href = global.location?.href || '') {
    if (!href) return true;
    try {
      const url = new URL(href);
      if (url.searchParams.getAll('page').some(p => /^(nps|summary)$/i.test(p))) {
        return false;
      }
      if (/^\/admin\//i.test(url.pathname)) {
        return false;
      }
      return true;
    } catch {
      return true;
    }
  }

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFKD')
      .replace(/\p{M}+/gu, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isElementVisible(el, stopAt) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || el.getClientRects().length === 0) {
      return false;
    }
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const style = getComputedStyle(cur);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        Number(style.opacity) === 0 ||
        style.pointerEvents === 'none'
      ) {
        return false;
      }
      if (cur === stopAt || cur.tagName === 'BODY') break;
      cur = cur.parentElement;
    }
    return true;
  }

  function extractReadableText(rootEl) {
    if (!rootEl) return '';
    const clone = rootEl.cloneNode(true);
    clone.querySelectorAll('.qp-checkmark, .kaihoot-checkmark, .gesture-ed, .option-checkbox, button.zoom-btn').forEach(n => n.remove());

    clone.querySelectorAll('.katex').forEach(katexEl => {
      const annotation = katexEl.querySelector('annotation[encoding="application/x-tex"], annotation');
      const tex = annotation?.textContent?.trim();
      if (tex) {
        katexEl.replaceWith(document.createTextNode(` ${tex} `));
        return;
      }
      const htmlEl = katexEl.querySelector('.katex-html');
      if (htmlEl) {
        katexEl.querySelectorAll('.katex-mathml').forEach(m => m.remove());
        htmlEl.querySelectorAll('.msupsub').forEach(sub => {
          const styleAttr = sub.innerHTML || '';
          if (/top:\s*-0\./i.test(styleAttr) && sub.textContent?.trim()) {
            sub.insertBefore(document.createTextNode('^'), sub.firstChild);
          }
        });
      }
    });

    return clone.textContent.replace(/\s+/g, ' ').trim();
  }

  function extractBgImageUrl(el) {
    if (!el) return null;
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg || bg === 'none') return null;
    const match = bg.match(/url\(["']?(https:\/\/[^"')]+)["']?\)/i);
    return match ? match[1] : null;
  }

  function findActiveQuizContainer(doc = document) {
    const containers = Array.from(doc.querySelectorAll('[data-testid="quiz-container"], [data-cy="quiz-container"]'))
      .filter(el => isElementVisible(el));
    if (containers.length > 0) {
      return containers[containers.length - 1];
    }
    return doc.querySelector('main#screen-game, main') || doc.body || doc.documentElement;
  }

  function hasActiveMemeOrFeedback(doc = document) {
    const nodes = doc.querySelectorAll(
      'img[alt="Meme image"], [data-cy="meme-container"], [data-cy="feedback-container"], [data-cy="answer-feedback"], .option.is-correct, .option.is-incorrect'
    );
    return Array.from(nodes).some(el => isElementVisible(el));
  }

  function findWaygroundOptions(container = document) {
    const scope = container || document;
    for (const selector of OPTION_SELECTORS) {
      const candidates = Array.from(scope.querySelectorAll(selector))
        .filter(el => {
          if (!el || !el.isConnected) return false;
          if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
          if (!isElementVisible(el)) return false;
          if (el.closest('[inert]')) return false;
          return true;
        });
      if (candidates.length > 0) {
        return candidates;
      }
    }
    return [];
  }

  function findSubmitButton(doc = document, { allowDisabled = false } = {}) {
    const scope = doc.querySelector('main#screen-game, main') || doc;
    for (const selector of SUBMIT_SELECTORS) {
      const btn = scope.querySelector(selector);
      if (btn && isElementVisible(btn) && (allowDisabled || (!btn.disabled && btn.getAttribute('aria-disabled') !== 'true'))) {
        return btn;
      }
    }
    for (const btn of scope.querySelectorAll('button')) {
      const label = btn.textContent.replace(/\s+/g, ' ').trim().toLowerCase();
      if ((label === 'submit' || label === 'nộp bài') && isElementVisible(btn) && (allowDisabled || !btn.disabled)) {
        return btn;
      }
    }
    return null;
  }

  function extractQuestionCounter(container, doc = document) {
    const scope = container?.closest('main') || doc.querySelector('main') || container || doc;
    if (!scope) return '';
    const candidates = scope.querySelectorAll('span, div, p');
    for (const el of candidates) {
      if (el.children.length > 2) continue;
      const text = el.textContent.replace(/\s+/g, ' ').trim();
      if (/^\d{1,3}\s*\/\s*\d{1,3}$/.test(text)) {
        return text;
      }
    }
    return '';
  }

  function extractQuestionTitle(container, doc = document) {
    const scopes = [container, doc].filter(Boolean);
    for (const scope of scopes) {
      const textEl =
        scope.querySelector('[data-testid="question-container-text"]') ||
        scope.querySelector('[data-cy="text-container"]') ||
        scope.querySelector('#questionText') ||
        scope.querySelector('[data-testid="question-container"] .text-container');
      if (textEl && isElementVisible(textEl)) {
        const text = extractReadableText(textEl);
        if (text) return text;
      }
    }
    return '';
  }

  function extractQuestionImageUrl(container, doc = document) {
    const scopes = [container, doc].filter(Boolean);
    for (const scope of scopes) {
      const img =
        scope.querySelector('[data-testid="question-container-media"] img') ||
        scope.querySelector('[data-testid="question-container-image"] img') ||
        scope.querySelector('img[alt="Question image"]') ||
        scope.querySelector('[data-testid="question-container"] img.responsive-img');
      if (img && isElementVisible(img)) {
        const src = img.currentSrc || img.getAttribute('src');
        if (src && /^https:\/\//i.test(src)) return src;
      }
      const mediaBox = scope.querySelector('[data-testid="question-container-media"]');
      if (mediaBox && isElementVisible(mediaBox)) {
        const bgUrl = extractBgImageUrl(mediaBox);
        if (bgUrl) return bgUrl;
      }
    }
    return null;
  }

  function extractOptionLabelAndImage(optionEl, index) {
    const textEl =
      optionEl.querySelector('#optionText') ||
      optionEl.querySelector('[data-testid="read-aloud-container"]') ||
      optionEl;

    let text = extractReadableText(textEl);
    const img = optionEl.querySelector('img');
    const bgHolder = optionEl.querySelector('[style*="background-image"]');
    const imageUrl =
      (img && (img.currentSrc || img.getAttribute('src'))) ||
      extractBgImageUrl(optionEl) ||
      extractBgImageUrl(bgHolder);

    if (!text) {
      const alt = img?.getAttribute('alt')?.trim() || '';
      if (alt && !/^option\s*(image|\d+)?$/i.test(alt)) {
        text = alt;
      }
    }

    if (!text) {
      const aria = optionEl.getAttribute('aria-label')?.trim() || '';
      const cleanedAria = aria.replace(/^Option\s*\d+(?:\s*[,:\-]\s*|$)/i, '').trim();
      if (cleanedAria) {
        text = cleanedAria;
      }
    }

    if (!text && imageUrl) {
      text = `Image ${index + 1}`;
    }

    return {
      text,
      imageUrl: imageUrl && /^https:\/\//i.test(imageUrl) ? imageUrl : null
    };
  }

  function extractWaygroundQuestion(doc = document) {
    if (!isGameplayUrl(global.location?.href)) return null;
    if (hasActiveMemeOrFeedback(doc)) return null;

    const container = findActiveQuizContainer(doc);
    if (!container) return null;

    const options = findWaygroundOptions(container);
    const fibInput = options.length === 0
      ? Array.from(container.querySelectorAll('input[data-cy="fib-text-input"], input.fib-text-input'))
        .find(el => isElementVisible(el) && !el.disabled)
      : null;

    if (options.length === 0 && !fibInput) {
      return null;
    }

    const quesId =
      container.getAttribute?.('data-quesid') ||
      doc.querySelector('[data-quesid]')?.getAttribute('data-quesid') ||
      '';
    const counter = extractQuestionCounter(container, doc);
    const title = extractQuestionTitle(container, doc);
    const imageUrl = extractQuestionImageUrl(container, doc);

    if (options.length > 0) {
      const parsedOptions = options.map((el, idx) => extractOptionLabelAndImage(el, idx));
      const choices = parsedOptions.map(o => o.text);
      const optionImages = parsedOptions.map(o => o.imageUrl);

      if (choices.some(c => !c)) {
        return null;
      }
      if (!title && !imageUrl && !optionImages.some(Boolean)) {
        return null;
      }

      const submitBtn = findSubmitButton(doc, { allowDisabled: true });
      const isMultiSelect =
        options.some(el => el.classList.contains('is-msq') || Boolean(el.querySelector('.option-checkbox'))) ||
        Boolean(submitBtn) ||
        /select all correct|chọn tất cả đáp án/i.test(container.textContent || '');

      const type = isMultiSelect ? 'multiple_select_quiz' : 'quiz';
      // Counter excluded from dedup key so late counter animation updates don't re-trigger AI.
      const key = JSON.stringify({ quesId, type, title, imageUrl, choices, optionImages });

      return {
        key,
        quesId,
        counter,
        type,
        title,
        imageUrl,
        choices,
        optionImages,
        optionElements: options
      };
    }

    if (!title && !imageUrl) {
      return null;
    }

    const key = JSON.stringify({ quesId, counter, type: 'open_ended', title, imageUrl });
    return {
      key,
      quesId,
      counter,
      type: 'open_ended',
      title,
      imageUrl,
      choices: [],
      optionImages: [],
      inputElement: fibInput
    };
  }

  function verifyQuestionStillMatches(expected, live) {
    if (!expected || !live) return false;
    if (expected.key === live.key) return true;
    if (expected.type !== live.type) return false;
    if (expected.type === 'open_ended') {
      return normalizeText(expected.title) === normalizeText(live.title) && expected.imageUrl === live.imageUrl;
    }
    if (!Array.isArray(live.choices) || live.choices.length !== expected.choices.length) return false;
    return expected.choices.every((choice, idx) => normalizeText(choice) === normalizeText(live.choices[idx]));
  }

  function cleanupWaygroundHighlights(doc = document) {
    doc.querySelectorAll('.qp-checkmark').forEach(el => el.remove());
    doc.querySelectorAll('[data-qp-highlighted="true"]').forEach(el => {
      el.removeAttribute('data-qp-highlighted');
      el.style.outline = '';
      el.style.outlineOffset = '';
      el.style.boxShadow = '';
    });
  }

  function highlightWaygroundOptions(elements, indices, silentMode = false) {
    cleanupWaygroundHighlights();
    if (silentMode || !Array.isArray(elements)) return;

    for (const idx of indices) {
      const el = elements[idx];
      if (!el || !el.isConnected) continue;
      el.setAttribute('data-qp-highlighted', 'true');
      el.style.outline = '3px solid #22c55e';
      el.style.outlineOffset = '-2px';
      el.style.boxShadow = '0 0 18px 4px rgba(34, 197, 94, 0.65)';

      const badge = document.createElement('span');
      badge.className = 'qp-checkmark';
      badge.textContent = '✅';
      badge.style.cssText = [
        'position:absolute',
        'top:8px',
        'left:8px',
        'font-size:18px',
        'line-height:1',
        'z-index:20',
        'pointer-events:none',
        'filter:drop-shadow(0 1px 4px rgba(0,0,0,0.6))'
      ].join(';');
      if (getComputedStyle(el).position === 'static') {
        el.style.position = 'relative';
      }
      el.appendChild(badge);
    }
  }

  function activateElementClick(el) {
    if (!el || !el.isConnected || el.disabled || el.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    if (typeof el.scrollIntoView === 'function') {
      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > (global.innerHeight || 900)) {
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    }
    if (typeof el.focus === 'function') {
      try { el.focus({ preventScroll: true }); } catch (_) {}
    }
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    }
    return true;
  }

  function isOptionSelected(el) {
    return el.getAttribute('aria-selected') === 'true' || el.classList.contains('is-selected');
  }

  function waitForSubmitAndClick(isCurrentNonce, doc = document, expectedQuestion = null, maxAttempts = 25) {
    let attempts = 0;
    const poll = () => {
      if (!isCurrentNonce()) return;
      if (expectedQuestion) {
        const live = extractWaygroundQuestion(doc);
        if (!verifyQuestionStillMatches(expectedQuestion, live)) return;
      }
      const submitBtn = findSubmitButton(doc, { allowDisabled: false });
      if (submitBtn) {
        activateElementClick(submitBtn);
        return;
      }
      attempts += 1;
      if (attempts < maxAttempts) {
        setTimeout(poll, 80);
      }
    };
    setTimeout(poll, 80);
  }

  function clickWaygroundAnswer(liveQuestion, result, isCurrentNonce, doc = document) {
    if (!liveQuestion || !result || !isCurrentNonce()) return false;

    if (liveQuestion.type === 'open_ended') {
      const input = liveQuestion.inputElement;
      if (!input || !input.isConnected || input.disabled) return false;
      const value = String(result.text || '').trim();
      if (!value) return false;
      input.focus();
      const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (nativeSetter) {
        nativeSetter.call(input, value);
      } else {
        input.value = value;
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      waitForSubmitAndClick(isCurrentNonce, doc, liveQuestion);
      return true;
    }

    const elements = liveQuestion.optionElements || [];
    const indices = Array.isArray(result.indices) ? result.indices : [];
    if (!indices.length || indices.some(i => !elements[i])) return false;

    if (liveQuestion.type === 'quiz') {
      return activateElementClick(elements[indices[0]]);
    }

    const targetSet = new Set(indices);
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (isOptionSelected(el) !== targetSet.has(i)) {
        activateElementClick(el);
      }
    }
    waitForSubmitAndClick(isCurrentNonce, doc, liveQuestion);
    return true;
  }

  global.QuizPeekWayground = {
    isWaygroundHost,
    isGameplayUrl,
    normalizeText,
    extractReadableText,
    findActiveQuizContainer,
    findWaygroundOptions,
    findSubmitButton,
    extractWaygroundQuestion,
    verifyQuestionStillMatches,
    highlightWaygroundOptions,
    cleanupWaygroundHighlights,
    activateElementClick,
    clickWaygroundAnswer
  };
})(globalThis);
