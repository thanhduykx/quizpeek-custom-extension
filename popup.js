// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
// QuizPeek Pro - Popup Script

document.addEventListener('DOMContentLoaded', async () => {
  const apiKeyInput = document.getElementById('api-key');
  const btnTogglePwd = document.getElementById('btn-toggle-pwd');
  const aiModelSelect = document.getElementById('ai-model');
  const customModelBox = document.getElementById('custom-model-box');
  const customModelInput = document.getElementById('custom-model-input');
  const answerDetailSelect = document.getElementById('answer-detail');
  const customPromptInput = document.getElementById('custom-prompt');
  const fastModeCheckbox = document.getElementById('fast-mode');
  const btnSave = document.getElementById('btn-save');
  const saveStatus = document.getElementById('save-status');
  const actionStatus = document.getElementById('action-status');
  const keyStatus = document.getElementById('key-status');
  const geminiSettings = document.getElementById('gemini-settings');

  document.getElementById('extension-version').textContent = `v${chrome.runtime.getManifest().version}`;
  keyStatus.addEventListener('click', () => {
    geminiSettings.open = true;
    apiKeyInput.focus();
  });

  function renderKeyStatus(key) {
    const configured = Boolean(key?.trim());
    keyStatus.dataset.configured = String(configured);
    keyStatus.textContent = configured ? 'Đã lưu key' : 'Cấu hình key';
  }

  const wgAutoSolveCheckbox = document.getElementById('wg-auto-solve');
  const wgHighlightCheckbox = document.getElementById('wg-highlight');
  const wgAutoclickCheckbox = document.getElementById('wg-autoclick');
  const wgSilentCheckbox = document.getElementById('wg-silent');
  const wgDelaySlider = document.getElementById('wg-delay');
  const wgDelayVal = document.getElementById('wg-delay-val');
  const wgCooldownSlider = document.getElementById('wg-cooldown');
  const wgCooldownVal = document.getElementById('wg-cooldown-val');

  const wgLiveCard = document.getElementById('wg-live-card');
  const wgLiveQ = document.getElementById('wg-live-q');
  const wgLiveA = document.getElementById('wg-live-a');

  const btnSolveDom = document.getElementById('btn-solve-dom');
  const btnSnip = document.getElementById('btn-snip');
  const btnFullTab = document.getElementById('btn-full-tab');

  function formatDelay(val) {
    return val > 0 ? `${val}s` : 'Tức thì';
  }

  function formatCooldown(val) {
    return val > 0 ? `${val}s` : 'Tắt';
  }

  function renderWaygroundState(state) {
    if (!state?.question && !state?.answer) {
      wgLiveCard.classList.add('hidden');
      return;
    }
    wgLiveCard.classList.remove('hidden');
    const prefix = state.question?.counter ? `[${state.question.counter}] ` : '';
    wgLiveQ.textContent = prefix + (state.question?.title || '(Câu hỏi hình ảnh)');
    wgLiveA.textContent = state.answer || 'Đang giải...';
  }

  const config = await chrome.storage.sync.get({
    geminiApiKey: '',
    geminiModel: 'gemini-3.5-flash-lite',
    answerDetailLevel: 'concise',
    customPrompt: '',
    fastMode: false,
    waygroundAutoSolve: true,
    highlightOption: true,
    autoClickOption: true,
    answerDelay: 0,
    minRequestInterval: 0,
    silentMode: false
  });

  apiKeyInput.value = config.geminiApiKey || '';
  renderKeyStatus(config.geminiApiKey);
  fastModeCheckbox.checked = config.fastMode === true;

  wgAutoSolveCheckbox.checked = config.waygroundAutoSolve !== false;
  wgHighlightCheckbox.checked = config.highlightOption !== false;
  wgAutoclickCheckbox.checked = config.autoClickOption !== false;
  wgSilentCheckbox.checked = Boolean(config.silentMode);
  const initialDelay = Math.max(0, Math.min(15, Number(config.answerDelay) || 0));
  wgDelaySlider.value = String(initialDelay);
  wgDelayVal.textContent = formatDelay(initialDelay);
  const rawCooldown = config.minRequestInterval === undefined ? 0 : Number(config.minRequestInterval);
  const initialCooldown = Math.max(0, Math.min(15, Number.isFinite(rawCooldown) ? rawCooldown : 0));
  wgCooldownSlider.value = String(initialCooldown);
  wgCooldownVal.textContent = formatCooldown(initialCooldown);

  const standardModels = [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-3.1-pro-preview',
    'gemini-2.5-flash',
    'gemini-2.5-pro'
  ];
  if (standardModels.includes(config.geminiModel)) {
    aiModelSelect.value = config.geminiModel;
    customModelBox.style.display = 'none';
  } else {
    aiModelSelect.value = 'custom';
    customModelBox.style.display = 'block';
    customModelInput.value = config.geminiModel || '';
  }

  aiModelSelect.addEventListener('change', () => {
    if (aiModelSelect.value === 'custom') {
      customModelBox.style.display = 'block';
      customModelInput.focus();
    } else {
      customModelBox.style.display = 'none';
    }
  });

  answerDetailSelect.value = config.answerDetailLevel || 'concise';
  customPromptInput.value = config.customPrompt || '';

  // Live toggle persistence (như kAIhoot) để bật/tắt tức thì trên tab đang mở
  wgAutoSolveCheckbox.addEventListener('change', () => {
    chrome.storage.sync.set({ waygroundAutoSolve: wgAutoSolveCheckbox.checked });
  });
  wgHighlightCheckbox.addEventListener('change', () => {
    chrome.storage.sync.set({ highlightOption: wgHighlightCheckbox.checked });
  });
  wgAutoclickCheckbox.addEventListener('change', () => {
    chrome.storage.sync.set({ autoClickOption: wgAutoclickCheckbox.checked });
  });
  wgSilentCheckbox.addEventListener('change', () => {
    chrome.storage.sync.set({ silentMode: wgSilentCheckbox.checked });
  });
  let delayDebounce = null;
  wgDelaySlider.addEventListener('input', () => {
    const val = parseFloat(wgDelaySlider.value) || 0;
    wgDelayVal.textContent = formatDelay(val);
    clearTimeout(delayDebounce);
    delayDebounce = setTimeout(() => {
      chrome.storage.sync.set({ answerDelay: val });
    }, 180);
  });

  let cooldownDebounce = null;
  wgCooldownSlider.addEventListener('input', () => {
    const val = parseFloat(wgCooldownSlider.value);
    const safeVal = Number.isFinite(val) ? val : 0;
    wgCooldownVal.textContent = formatCooldown(safeVal);
    clearTimeout(cooldownDebounce);
    cooldownDebounce = setTimeout(() => {
      chrome.storage.sync.set({ minRequestInterval: safeVal });
    }, 180);
  });

  btnTogglePwd.addEventListener('click', () => {
    if (apiKeyInput.type === 'password') {
      apiKeyInput.type = 'text';
      btnTogglePwd.textContent = 'Ẩn';
    } else {
      apiKeyInput.type = 'password';
      btnTogglePwd.textContent = 'Hiện';
    }
  });

  btnSave.addEventListener('click', async () => {
    const key = apiKeyInput.value.trim();
    let model = aiModelSelect.value;
    if (model === 'custom') {
      model = customModelInput.value.trim() || 'gemini-3.5-flash-lite';
    }
    const detail = answerDetailSelect.value;
    const prompt = customPromptInput.value.trim();
    const fastMode = fastModeCheckbox.checked;
    const rawCooldownVal = parseFloat(wgCooldownSlider.value);

    await chrome.storage.sync.set({
      geminiApiKey: key,
      geminiModel: model,
      answerDetailLevel: detail,
      customPrompt: prompt,
      fastMode: fastMode,
      waygroundAutoSolve: wgAutoSolveCheckbox.checked,
      highlightOption: wgHighlightCheckbox.checked,
      autoClickOption: wgAutoclickCheckbox.checked,
      answerDelay: parseFloat(wgDelaySlider.value) || 0,
      minRequestInterval: Number.isFinite(rawCooldownVal) ? rawCooldownVal : 0,
      silentMode: wgSilentCheckbox.checked
    });

    renderKeyStatus(key);
    saveStatus.textContent = 'Đã lưu cấu hình.';
    saveStatus.className = 'save-status success';
    setTimeout(() => {
      saveStatus.textContent = '';
    }, 2500);
  });

  let activeTabId = null;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      activeTabId = tab.id;
      const state = await chrome.tabs.sendMessage(tab.id, { action: 'GET_WAYGROUND_STATE' }).catch(() => null);
      if (state) renderWaygroundState(state);
    }
  } catch (_) {}

  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (sender.tab?.id && activeTabId && sender.tab.id !== activeTabId) return;
    if (msg.action === 'WAYGROUND_STATE_UPDATED') {
      renderWaygroundState(msg.state);
    }
  });

  btnSolveDom.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id) {
      chrome.runtime.sendMessage({ action: 'SOLVE_DOM_FROM_POPUP', tabId: tab.id });
      window.close();
    }
  });

  btnSnip.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id) {
      chrome.runtime.sendMessage({ action: 'SNIP_FROM_POPUP', tabId: tab.id });
      window.close();
    }
  });

  btnFullTab.addEventListener('click', async () => {
    btnFullTab.disabled = true;
    actionStatus.textContent = '';
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error('Không tìm thấy tab cần chụp.');
      const result = await chrome.runtime.sendMessage({ action: 'FULL_TAB_SOLVE_FROM_POPUP', tabId: tab.id });
      if (!result?.ok) throw new Error(result?.error || 'Không thể mở công cụ chụp.');
      window.close();
    } catch (error) {
      actionStatus.textContent = error.message;
      btnFullTab.disabled = false;
    }
  });
});
