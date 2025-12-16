// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.QUIZPEEK_PLAYWRIGHT || 'playwright');

const EXT_DIR = path.resolve(__dirname, '..');
const adapterSource = fs.readFileSync(path.join(EXT_DIR, 'wayground-adapter.js'), 'utf8');

function resolveExtBrowserExecutable() {
  const candidates = [
    process.env.QUIZPEEK_EXT_BROWSER,
    (() => {
      try {
        return chromium.executablePath();
      } catch (_) {
        return null;
      }
    })()
  ];

  const msPlaywrightDir = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'ms-playwright')
    : null;
  if (msPlaywrightDir && fs.existsSync(msPlaywrightDir)) {
    for (const entry of fs.readdirSync(msPlaywrightDir)) {
      if (entry.startsWith('chromium-')) {
        candidates.push(path.join(msPlaywrightDir, entry, 'chrome-win64', 'chrome.exe'));
      }
    }
  }

  candidates.push(process.env.QUIZPEEK_BROWSER);

  for (const p of candidates.filter(Boolean)) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+fKQAAAAASUVORK5CYII=',
  'base64'
);

let browser;
before(async () => {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.QUIZPEEK_BROWSER || resolveExtBrowserExecutable()
  });
});

after(async () => {
  await browser?.close();
});

async function withWaygroundAdapterPage(url, bodyHtml, run) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await context.route('https://wayground.com/**', route =>
      route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html><head><style>
          body{margin:0;background:#111;color:#fff;font:16px Arial}
          main#screen-game{padding:24px}
          button.option{display:block;width:320px;min-height:48px;margin:8px 0;text-align:left;position:relative}
          button[disabled]{opacity:.5}
        </style></head><body>${bodyHtml}</body></html>`
      })
    );
    await context.route('https://quizizz.com/media/**', route =>
      route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 })
    );

    const page = await context.newPage();
    await page.goto(url);
    await page.addScriptTag({ content: adapterSource });
    await run(page);
  } finally {
    await context.close();
  }
}

test('adapter extracts is-mcq question, strips gesture numbers, highlights and clicks once', async () => {
  const html = `
    <main id="screen-game">
      <div><span>1 / 8</span></div>
      <div data-testid="quiz-container" data-quesid="q-mcq-1">
        <div data-testid="question-container">
          <div id="questionText"><p>Thủ đô của Việt Nam là gì?</p></div>
        </div>
        <div role="listbox">
          <button role="option" aria-selected="false" aria-label="Option 1, Đà Nẵng" class="option is-selectable is-mcq">
            <div aria-hidden="true"><div id="optionText"><p>Đà Nẵng</p></div><div class="gesture-ed">1</div></div>
          </button>
          <button role="option" aria-selected="false" aria-label="Option 2, Hà Nội" class="option is-selectable is-mcq">
            <div aria-hidden="true"><div id="optionText"><p>Hà Nội</p></div><div class="gesture-ed">2</div></div>
          </button>
          <button role="option" aria-selected="false" aria-label="Option 3, Huế" class="option is-selectable is-mcq">
            <div aria-hidden="true"><div id="optionText"><p>Huế</p></div><div class="gesture-ed">3</div></div>
          </button>
        </div>
      </div>
    </main>
    <script>
      window.optionClicks = [0, 0, 0];
      document.querySelectorAll('button[role="option"]').forEach((btn, idx) => {
        btn.addEventListener('click', () => {
          window.optionClicks[idx] += 1;
          btn.setAttribute('aria-selected', 'true');
        });
      });
    </script>
  `;

  await withWaygroundAdapterPage('https://wayground.com/join/game/test1', html, async page => {
    const extracted = await page.evaluate(() => {
      const q = window.QuizPeekWayground.extractWaygroundQuestion(document);
      return {
        quesId: q.quesId,
        counter: q.counter,
        type: q.type,
        title: q.title,
        choices: q.choices
      };
    });

    assert.equal(extracted.quesId, 'q-mcq-1');
    assert.equal(extracted.counter, '1 / 8');
    assert.equal(extracted.type, 'quiz');
    assert.equal(extracted.title, 'Thủ đô của Việt Nam là gì?');
    assert.deepEqual(extracted.choices, ['Đà Nẵng', 'Hà Nội', 'Huế']);

    const afterAction = await page.evaluate(() => {
      const q = window.QuizPeekWayground.extractWaygroundQuestion(document);
      window.QuizPeekWayground.highlightWaygroundOptions(q.optionElements, [1], false);
      const clicked = window.QuizPeekWayground.clickWaygroundAnswer(q, { indices: [1] }, () => true, document);
      const highlighted = document.querySelectorAll('[data-qp-highlighted="true"]').length;
      const checkmarks = document.querySelectorAll('.qp-checkmark').length;
      return { clicked, highlighted, checkmarks, optionClicks: window.optionClicks };
    });

    assert.equal(afterAction.clicked, true);
    assert.equal(afterAction.highlighted, 1);
    assert.equal(afterAction.checkmarks, 1);
    assert.deepEqual(afterAction.optionClicks, [0, 1, 0]);
  });
});

test('adapter handles multiple_select_quiz, avoids double-toggling selected option, waits for Submit', async () => {
  const html = `
    <main id="screen-game">
      <div data-testid="quiz-container" data-quesid="q-msq-1">
        <div>Select all correct options</div>
        <div data-testid="question-container">
          <div id="questionText"><p>Chọn các số chẵn:</p></div>
        </div>
        <div role="listbox">
          <button role="option" aria-selected="true" class="option is-selectable is-msq is-selected">
            <div class="option-checkbox"></div><div id="optionText">2</div>
          </button>
          <button role="option" aria-selected="false" class="option is-selectable is-msq">
            <div class="option-checkbox"></div><div id="optionText">3</div>
          </button>
          <button role="option" aria-selected="false" class="option is-selectable is-msq">
            <div class="option-checkbox"></div><div id="optionText">4</div>
          </button>
        </div>
        <button data-cy="submit-button" aria-label="Submit" disabled>
          <span data-testid="button-text">Submit</span>
        </button>
      </div>
    </main>
    <script>
      window.optionClicks = [0, 0, 0];
      window.submitClicks = 0;
      const submit = document.querySelector('[data-cy="submit-button"]');
      document.querySelectorAll('button[role="option"]').forEach((btn, idx) => {
        btn.addEventListener('click', () => {
          window.optionClicks[idx] += 1;
          const next = btn.getAttribute('aria-selected') !== 'true';
          btn.setAttribute('aria-selected', next ? 'true' : 'false');
          btn.classList.toggle('is-selected', next);
          submit.disabled = false;
        });
      });
      submit.addEventListener('click', () => { window.submitClicks += 1; });
    </script>
  `;

  await withWaygroundAdapterPage('https://wayground.com/join/game/msq', html, async page => {
    const res = await page.evaluate(() => {
      const q = window.QuizPeekWayground.extractWaygroundQuestion(document);
      const ok = window.QuizPeekWayground.clickWaygroundAnswer(q, { indices: [0, 2] }, () => true, document);
      return { type: q.type, ok };
    });

    assert.equal(res.type, 'multiple_select_quiz');
    assert.equal(res.ok, true);

    await page.waitForFunction(() => window.submitClicks === 1);
    const state = await page.evaluate(() => ({
      optionClicks: window.optionClicks,
      submitClicks: window.submitClicks,
      selectedStates: Array.from(document.querySelectorAll('[role="option"]')).map(el => el.getAttribute('aria-selected'))
    }));
    assert.deepEqual(state.optionClicks, [0, 0, 1]);
    assert.equal(state.submitClicks, 1);
    assert.deepEqual(state.selectedStates, ['true', 'false', 'true']);
  });
});

test('adapter extracts image-only question cleanly and ignores pill text and zoom button', async () => {
  const html = `
    <main id="screen-game">
      <div><span>2 / 8</span></div>
      <div data-testid="quiz-container" data-quesid="q-img-only">
        <div data-testid="question-container">
          <div>Select all correct options</div>
          <div data-testid="question-container-media">
            <img alt="Question image" src="https://quizizz.com/media/resource/q2.png" width="240" height="120" />
            <button class="zoom-btn">Zoom</button>
          </div>
        </div>
        <div role="listbox">
          <button role="option" aria-selected="false" class="option is-selectable is-mcq"><div id="optionText">Red</div></button>
          <button role="option" aria-selected="false" class="option is-selectable is-mcq"><div id="optionText">Blue</div></button>
        </div>
      </div>
    </main>
  `;

  await withWaygroundAdapterPage('https://wayground.com/join/game/img', html, async page => {
    const q = await page.evaluate(() => {
      const parsed = window.QuizPeekWayground.extractWaygroundQuestion(document);
      return {
        title: parsed.title,
        imageUrl: parsed.imageUrl,
        choices: parsed.choices,
        counter: parsed.counter
      };
    });

    assert.equal(q.title, '');
    assert.equal(q.imageUrl, 'https://quizizz.com/media/resource/q2.png');
    assert.deepEqual(q.choices, ['Red', 'Blue']);
    assert.equal(q.counter, '2 / 8');
  });
});

test('adapter reads KaTeX math options cleanly without duplicating katex-mathml', async () => {
  const html = `
    <main id="screen-game">
      <div data-testid="quiz-container" data-quesid="q-katex">
        <div id="questionText">Simplify <span class="katex"><span class="katex-mathml"><annotation encoding="application/x-tex">2^3</annotation></span><span class="katex-html">2^3</span></span></div>
        <div role="listbox">
          <button role="option" class="option is-selectable is-mcq">
            <div id="optionText">
              <span class="katex">
                <span class="katex-mathml">x2</span>
                <span class="katex-html">x<span class="msupsub"><span style="top:-0.36em">2</span></span></span>
              </span>
            </div>
          </button>
          <button role="option" class="option is-selectable is-mcq">
            <div id="optionText">8</div>
          </button>
        </div>
      </div>
    </main>
  `;

  await withWaygroundAdapterPage('https://wayground.com/join/game/math', html, async page => {
    const q = await page.evaluate(() => {
      const parsed = window.QuizPeekWayground.extractWaygroundQuestion(document);
      return { title: parsed.title, choices: parsed.choices };
    });

    assert.equal(q.title, 'Simplify 2^3');
    assert.deepEqual(q.choices, ['x^2', '8']);
  });
});

test('adapter types open_ended fib-text-input answer and clicks Submit once', async () => {
  const html = `
    <main id="screen-game">
      <div data-testid="quiz-container" data-quesid="q-fib-1">
        <div id="questionText">Type the value of 6 * 7:</div>
        <input data-cy="fib-text-input" class="fib-text-input" type="text" value="" />
        <button data-cy="submit-button" aria-label="Submit" disabled><span>Submit</span></button>
      </div>
    </main>
    <script>
      window.submittedValue = null;
      window.submitClicks = 0;
      const input = document.querySelector('[data-cy="fib-text-input"]');
      const btn = document.querySelector('[data-cy="submit-button"]');
      input.addEventListener('input', () => {
        btn.disabled = input.value.trim().length === 0;
      });
      btn.addEventListener('click', () => {
        window.submitClicks += 1;
        window.submittedValue = input.value;
      });
    </script>
  `;

  await withWaygroundAdapterPage('https://wayground.com/join/game/fib', html, async page => {
    const ok = await page.evaluate(() => {
      const q = window.QuizPeekWayground.extractWaygroundQuestion(document);
      if (q.type !== 'open_ended') return false;
      return window.QuizPeekWayground.clickWaygroundAnswer(q, { text: '42' }, () => true, document);
    });
    assert.equal(ok, true);
    await page.waitForFunction(() => window.submitClicks === 1);
    const out = await page.evaluate(() => ({ submitClicks: window.submitClicks, submittedValue: window.submittedValue }));
    assert.deepEqual(out, { submitClicks: 1, submittedValue: '42' });
  });
});

test('adapter returns null on meme feedback overlay and nps/summary URLs', async () => {
  const html = `
    <main id="screen-game">
      <img alt="Meme image" src="https://quizizz.com/media/meme.png" width="120" height="120" />
      <div data-testid="quiz-container" data-quesid="q-hidden">
        <div id="questionText">Question?</div>
        <div role="listbox"><button role="option" class="option is-selectable">A</button></div>
      </div>
    </main>
  `;

  await withWaygroundAdapterPage('https://wayground.com/join/game/meme', html, async page => {
    const onMeme = await page.evaluate(() => window.QuizPeekWayground.extractWaygroundQuestion(document));
    assert.equal(onMeme, null);
  });

  const cleanHtml = `
    <main id="screen-game">
      <div data-testid="quiz-container" data-quesid="q-end">
        <div id="questionText">Question?</div>
        <div role="listbox"><button role="option" class="option is-selectable">A</button></div>
      </div>
    </main>
  `;
  for (const url of ['https://wayground.com/join/game?page=nps', 'https://wayground.com/join/game?page=summary']) {
    await withWaygroundAdapterPage(url, cleanHtml, async page => {
      const extracted = await page.evaluate(() => window.QuizPeekWayground.extractWaygroundQuestion(document));
      assert.equal(extracted, null);
    });
  }

  const feedbackHtml = `
    <main id="screen-game">
      <div data-testid="quiz-container" data-quesid="q-fb">
        <div id="questionText">Question?</div>
        <div role="listbox"><button role="option" class="option is-selectable is-correct">A</button></div>
      </div>
    </main>
  `;
  await withWaygroundAdapterPage('https://wayground.com/join/game/fb', feedbackHtml, async page => {
    const extracted = await page.evaluate(() => window.QuizPeekWayground.extractWaygroundQuestion(document));
    assert.equal(extracted, null);
  });
});

test('real unpacked MV3 extension solves Wayground DOM end-to-end with cancellation guards, pacing, cache, and popup UI', async () => {
  const extBrowser = resolveExtBrowserExecutable();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizpeek-wg-ext-'));
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    executablePath: extBrowser,
    args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`]
  });

  try {
    const errors = [];
    context.on('page', page => {
      page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
    });

    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const extensionId = worker.url().split('/')[2];

    await worker.evaluate(async () => {
      await chrome.storage.sync.set({
        geminiApiKey: 'fixture-api-key',
        waygroundAutoSolve: true,
        highlightOption: true,
        autoClickOption: true,
        silentMode: false,
        fastMode: true,
        answerDetailLevel: 'concise'
      });

      globalThis.testResult = { indices: [1], abstain: false, explanation: 'Fixture answer' };
      globalThis.testRequests = [];
      globalThis.testRequestTimes = [];
      globalThis.testLatency = 0;
      globalThis.testStatus = 200;
      globalThis.testRetryAfter = '3';
      globalThis.testAbortedCount = 0;

      globalThis.fetch = async (url, init = {}) => {
        globalThis.testRequests.push(String(url));
        globalThis.testRequestTimes.push(Date.now());
        if (globalThis.testLatency > 0) {
          await new Promise((resolve, reject) => {
            const t = setTimeout(resolve, globalThis.testLatency);
            init.signal?.addEventListener(
              'abort',
              () => {
                clearTimeout(t);
                globalThis.testAbortedCount += 1;
                reject(new DOMException('Aborted by controller', 'AbortError'));
              },
              { once: true }
            );
          });
        }
        if (globalThis.testStatus === 429) {
          return new Response(
            JSON.stringify({ error: { message: 'Quota exceeded for RPM' } }),
            {
              status: 429,
              headers: {
                'Content-Type': 'application/json',
                'Retry-After': String(globalThis.testRetryAfter || '3')
              }
            }
          );
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: { parts: [{ text: JSON.stringify(globalThis.testResult) }] }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };
    });

    const fixtureHtml = `<!doctype html><html><head><style>
      body{margin:0;background:#0f172a;color:#fff;font:16px Arial}
      main#screen-game{padding:24px}
      button.option{display:block;width:320px;min-height:48px;margin:8px 0;position:relative}
      button[disabled]{opacity:.5}
    </style></head><body>
      <main id="screen-game"></main>
      <script>
        window.clickLog = [];
        window.submitClicks = 0;
        window.renderQuestion = function(spec) {
          const main = document.getElementById('screen-game');
          if (!spec) { main.innerHTML = ''; return; }
          const msq = spec.type === 'multiple_select_quiz';
          main.innerHTML = \`
            <div><span>\${spec.counter || '1 / 5'}</span></div>
            <div data-testid="quiz-container" data-quesid="\${spec.id}">
              <div data-testid="question-container">
                <div id="questionText"><p>\${spec.title}</p></div>
              </div>
              <div role="listbox">
                \${spec.choices.map((c, idx) => \`
                  <button role="option" aria-selected="false" class="option is-selectable \${msq ? 'is-msq' : 'is-mcq'}" data-idx="\${idx}">
                    \${msq ? '<div class="option-checkbox"></div>' : ''}
                    <div aria-hidden="true"><div id="optionText">\${c}</div><div class="gesture-ed">\${idx + 1}</div></div>
                  </button>\`).join('')}
              </div>
              \${msq ? '<button data-cy="submit-button" aria-label="Submit" disabled><span data-testid="button-text">Submit</span></button>' : ''}
            </div>\`;
          const submit = main.querySelector('[data-cy="submit-button"]');
          main.querySelectorAll('button[role="option"]').forEach((btn, idx) => {
            btn.addEventListener('click', () => {
              window.clickLog.push({ q: spec.id, idx });
              const sel = btn.getAttribute('aria-selected') !== 'true';
              btn.setAttribute('aria-selected', sel ? 'true' : 'false');
              btn.classList.toggle('is-selected', sel);
              if (submit) submit.disabled = false;
            });
          });
          if (submit) {
            submit.addEventListener('click', () => {
              window.submitClicks += 1;
              window.clickLog.push({ q: spec.id, submit: true });
            });
          }
        };

        window.renderQuestion({
          id: 'q1',
          counter: '1 / 5',
          type: 'quiz',
          title: '2 + 2 = ?',
          choices: ['3', '4', '5']
        });
      </script>
    </body></html>`;

    await context.route('https://wayground.com/**', route =>
      route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixtureHtml })
    );

    const page = await context.newPage();
    await page.goto('https://wayground.com/join/game/e2e');

    // 1. Initial auto-solve on Q1 uses default gemini-3.5-flash-lite immediately
    await page.waitForFunction(() => window.clickLog.length === 1);
    assert.deepEqual(await page.evaluate(() => window.clickLog), [{ q: 'q1', idx: 1 }]);
    const firstReqUrl = await worker.evaluate(() => globalThis.testRequests[0]);
    assert.match(firstReqUrl, /models\/gemini-3\.5-flash-lite:generateContent/);
    const q1Highlight = await page.evaluate(() => ({
      highlighted: document.querySelectorAll('[data-qp-highlighted="true"]').length,
      checkmarks: document.querySelectorAll('.qp-checkmark').length
    }));
    assert.deepEqual(q1Highlight, { highlighted: 1, checkmarks: 1 });

    // 2. Late/in-flight request cancellation when DOM switches quickly from q2 (slow) to q3 (fast)
    await worker.evaluate(() => {
      globalThis.testLatency = 1400;
      globalThis.testResult = { indices: [0], abstain: false, explanation: 'Stale Q2' };
    });
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q2', counter: '2 / 5', type: 'quiz', title: 'Slow Q2', choices: ['A', 'B', 'C'] })
    );
    await page.waitForTimeout(450);

    await worker.evaluate(() => {
      globalThis.testLatency = 0;
      globalThis.testResult = { indices: [2], abstain: false, explanation: 'Fast Q3' };
    });
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q3', counter: '3 / 5', type: 'quiz', title: 'Fast Q3', choices: ['X', 'Y', 'Z'] })
    );
    await page.waitForFunction(() => window.clickLog.length === 2);
    await page.waitForTimeout(1600);
    assert.deepEqual(await page.evaluate(() => window.clickLog), [
      { q: 'q1', idx: 1 },
      { q: 'q3', idx: 2 }
    ]);
    const abortedCount = await worker.evaluate(() => globalThis.testAbortedCount);
    assert.ok(abortedCount >= 1, `Expected slow request to be aborted, got ${abortedCount}`);

    // 3. Delayed countdown cancelled both when question changes and when autoClickOption flips to false
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ answerDelay: 1.5, autoClickOption: true });
      globalThis.testResult = { indices: [0], abstain: false, explanation: 'Delayed Q4' };
    });
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q4', counter: '4 / 5', type: 'quiz', title: 'Delayed Q4', choices: ['One', 'Two', 'Three'] })
    );
    await page.waitForFunction(() => {
      const host = document.getElementById('quizpeek-root');
      return host?.shadowRoot?.textContent?.includes('⏳');
    });
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ autoClickOption: false });
    });
    await page.waitForTimeout(1800);
    assert.deepEqual(
      await page.evaluate(() => window.clickLog),
      [
        { q: 'q1', idx: 1 },
        { q: 'q3', idx: 2 }
      ],
      'Turning off autoClickOption mid-countdown must cancel delayed click'
    );

    // 3b. Delayed countdown cancelled when DOM switches to another question before countdown completes
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ answerDelay: 1.5, autoClickOption: true });
      globalThis.testResult = { indices: [0], abstain: false, explanation: 'Old Q4b' };
    });
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q4b', counter: '4 / 5', type: 'quiz', title: 'Old Delayed Q4b', choices: ['A', 'B'] })
    );
    await page.waitForFunction(() => document.getElementById('quizpeek-root')?.shadowRoot?.textContent?.includes('⏳'));
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ answerDelay: 0 });
      globalThis.testResult = { indices: [1], abstain: false, explanation: 'New Q4c' };
    });
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q4c', counter: '4 / 5', type: 'quiz', title: 'Replacement Q4c', choices: ['L', 'R'] })
    );
    await page.waitForFunction(() => window.clickLog.some(e => e.q === 'q4c'));
    await page.waitForTimeout(1700);
    assert.deepEqual(
      await page.evaluate(() => window.clickLog),
      [
        { q: 'q1', idx: 1 },
        { q: 'q3', idx: 2 },
        { q: 'q4c', idx: 1 }
      ],
      'Switching question mid-countdown must cancel delayed click for previous question'
    );

    // 4. Positive answerDelay execution + Multi-select MSQ Submit flow
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ autoClickOption: true, answerDelay: 0.5 });
      globalThis.testResult = { indices: [0, 2], abstain: false, explanation: 'Both 0 and 2' };
    });
    await page.evaluate(() =>
      window.renderQuestion({
        id: 'q5',
        counter: '5 / 5',
        type: 'multiple_select_quiz',
        title: 'Multi Q5',
        choices: ['Alpha', 'Beta', 'Gamma']
      })
    );
    await page.waitForFunction(() => window.submitClicks === 1, null, { timeout: 5000 });
    assert.deepEqual(await page.evaluate(() => window.clickLog.slice(-3)), [
      { q: 'q5', idx: 0 },
      { q: 'q5', idx: 2 },
      { q: 'q5', submit: true }
    ]);

    // 5. Abstention does NOT click any option
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ answerDelay: 0, autoClickOption: true });
      globalThis.testResult = { indices: [1], abstain: true, explanation: 'Uncertain' };
    });
    const prevLogLen = await page.evaluate(() => window.clickLog.length);
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q6', counter: '6 / 6', type: 'quiz', title: 'Ambiguous?', choices: ['A', 'B'] })
    );
    await page.waitForFunction(() => {
      const host = document.getElementById('quizpeek-root');
      return host?.shadowRoot?.textContent?.includes('chưa chắc chắn');
    });
    assert.equal(await page.evaluate(() => window.clickLog.length), prevLogLen);

    // 6. waygroundAutoSolve: false ignores DOM change until manual Alt+K trigger
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ waygroundAutoSolve: false });
      globalThis.testResult = { indices: [0], abstain: false, explanation: 'Manual solve OK' };
    });
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q7', counter: '7 / 7', type: 'quiz', title: 'Manual Q7', choices: ['Yes', 'No'] })
    );
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => window.clickLog.length), prevLogLen);

    await page.keyboard.press('Alt+k');
    await page.waitForFunction(len => window.clickLog.length === len + 1, prevLogLen);
    assert.deepEqual(await page.evaluate(() => window.clickLog.at(-1)), { q: 'q7', idx: 0 });

    // 7. LRU cache hits 0 extra fetch calls when identical question reappears
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ waygroundAutoSolve: true, silentMode: false, answerDelay: 0 });
    });
    const fetchCountBeforeCache = await worker.evaluate(() => globalThis.testRequests.length);
    const clicksBeforeCache = await page.evaluate(() => window.clickLog.length);
    await page.evaluate(() =>
      window.renderQuestion({
        id: 'q1-replay',
        counter: '8 / 12',
        type: 'quiz',
        title: '2 + 2 = ?',
        choices: ['3', '4', '5']
      })
    );
    await page.waitForFunction(len => window.clickLog.length === len + 1, clicksBeforeCache);
    assert.equal(
      await worker.evaluate(() => globalThis.testRequests.length),
      fetchCountBeforeCache,
      'Repeated question must be served from cache without calling Gemini API'
    );
    assert.deepEqual(await page.evaluate(() => window.clickLog.at(-1)), { q: 'q1-replay', idx: 1 });

    // 8. Request pacing (minRequestInterval: 1.5s) spaces rapid back-to-back questions
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ minRequestInterval: 1.5 });
      globalThis.testResult = { indices: [0], abstain: false, explanation: 'Paced' };
    });
    const clicksBeforePace = await page.evaluate(() => window.clickLog.length);
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q9-pace1', counter: '9 / 12', type: 'quiz', title: 'Pace 1?', choices: ['P1A', 'P1B'] })
    );
    await page.waitForFunction(len => window.clickLog.length === len + 1, clicksBeforePace);
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q10-pace2', counter: '10 / 12', type: 'quiz', title: 'Pace 2?', choices: ['P2A', 'P2B'] })
    );
    await page.waitForFunction(() => document.getElementById('quizpeek-root')?.shadowRoot?.textContent?.includes('Giãn nhịp'));
    await page.waitForFunction(len => window.clickLog.length === len + 2, clicksBeforePace, { timeout: 6000 });
    const paceGap = await worker.evaluate(() => {
      const times = globalThis.testRequestTimes;
      return times[times.length - 1] - times[times.length - 2];
    });
    assert.ok(paceGap >= 1200, `Expected paced request gap >= 1200ms, got ${paceGap}ms`);

    // 9. HTTP 429 activates Retry-After cooldown and delays the next automatic solve cleanly
    await worker.evaluate(async () => {
      await chrome.storage.sync.set({ minRequestInterval: 0 });
      globalThis.testStatus = 429;
      globalThis.testRetryAfter = '3';
    });
    const fetchBefore429 = await worker.evaluate(() => globalThis.testRequests.length);
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q11-429', counter: '11 / 12', type: 'quiz', title: 'Rate limited?', choices: ['X', 'Y'] })
    );
    await page.waitForFunction(() => document.getElementById('quizpeek-root')?.shadowRoot?.textContent?.includes('429'));
    assert.equal(await worker.evaluate(() => globalThis.testRequests.length), fetchBefore429 + 1, '429 must not retry right away');

    await worker.evaluate(() => {
      globalThis.testStatus = 200;
      globalThis.testResult = { indices: [1], abstain: false, explanation: 'After cooldown' };
    });
    const clicksBeforeRecover = await page.evaluate(() => window.clickLog.length);
    await page.evaluate(() =>
      window.renderQuestion({ id: 'q12-recover', counter: '12 / 12', type: 'quiz', title: 'After 429?', choices: ['R1', 'R2'] })
    );
    await page.waitForFunction(() => document.getElementById('quizpeek-root')?.shadowRoot?.textContent?.includes('hết giới hạn 429'));
    await page.waitForFunction(len => window.clickLog.length === len + 1, clicksBeforeRecover, { timeout: 7000 });
    assert.deepEqual(await page.evaluate(() => window.clickLog.at(-1)), { q: 'q12-recover', idx: 1 });

    // 10. Popup renders cleanly with default gemini-3.5-flash-lite & 0s cooldown and persists toggles
    const popupPage = await context.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    assert.equal(await popupPage.isVisible('#btn-solve-dom'), true);
    assert.equal(await popupPage.isVisible('#wg-cooldown'), true);
    assert.equal(await popupPage.inputValue('#ai-model'), 'gemini-3.5-flash-lite');
    assert.equal(await popupPage.inputValue('#wg-cooldown'), '0');
    await popupPage.click('#wg-silent');
    await popupPage.waitForTimeout(100);
    const storedSilent = await worker.evaluate(async () => (await chrome.storage.sync.get('silentMode')).silentMode);
    assert.equal(storedSilent, true);
    await popupPage.close();

    // A newer selection cancels the previous request and owns the HUD.
    const initialAborts = await worker.evaluate(() => globalThis.testAbortedCount);
    const initialRequests = await worker.evaluate(() => globalThis.testRequests.length);
    await worker.evaluate(() => { globalThis.testLatency = 3000; });
    const selectQuestion = async (question) => {
      await page.evaluate((text) => {
        let selectionText = document.getElementById('selected-question');
        if (!selectionText) {
          selectionText = document.createElement('p');
          selectionText.id = 'selected-question';
          document.body.append(selectionText);
        }
        selectionText.textContent = text;
        const range = document.createRange();
        range.selectNodeContents(selectionText);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
      }, question);
      await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'q', code: 'KeyQ', altKey: true
      })));
    };
    await page.bringToFront();
    await selectQuestion('First selected question');
    await worker.evaluate(async (count) => {
      const deadline = Date.now() + 2000;
      while (globalThis.testRequests.length === count && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      if (globalThis.testRequests.length !== count + 1) throw new Error('First selection did not start one request');
      globalThis.testLatency = 0;
      globalThis.testResult = 'Kết quả của vùng chọn mới';
    }, initialRequests);
    await selectQuestion('Second selected question');
    await page.waitForFunction(() => document.getElementById('quizpeek-root')?.shadowRoot
      ?.getElementById('qp-content-body').textContent.includes('Kết quả của vùng chọn mới'));
    assert.equal(await worker.evaluate(() => globalThis.testAbortedCount), initialAborts + 1);
    assert.equal(await worker.evaluate(() => globalThis.testRequests.length), initialRequests + 2);

    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
});
