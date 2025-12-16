// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.QUIZPEEK_PLAYWRIGHT || 'playwright');

// Exercise real Chromium layout, Range geometry and composed-tree behavior.
// Messages are captured locally; no provider requests or exam sites are used.
const source = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const instrumented = source.replace('  // Công cụ khoanh vùng câu hỏi',
  '  window.readFixture = extractContentFromRect;\n  // Công cụ khoanh vùng câu hỏi');
let browser;
before(async () => { browser = await chromium.launch({ headless: true, executablePath: process.env.QUIZPEEK_BROWSER || undefined }); });
after(async () => { await browser?.close(); });

async function fixture(html, run) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 750 } });
  try {
    await page.setContent(`<style>body{margin:20px;font:18px Arial}#question{width:600px}button,label{display:block;margin:8px 0}</style><main id="question">${html}</main>`);
    await page.evaluate(() => {
      window.messages = [];
      window.chrome = { runtime: {
        sendMessage: message => window.messages.push(message),
        onMessage: { addListener: listener => { window.receiveMessage = listener; } }
      } };
    });
    await page.addScriptTag({ content: instrumented });
    await run(page);
  } finally { await page.close(); }
}

async function read(page) {
  return page.evaluate(() => window.readFixture(0, 0, innerWidth, innerHeight));
}

test('nested formatting, div text, buttons and repeated choices survive extraction', async () => {
  await fixture('<div>Câu hỏi <b>in đậm</b> và <em>in nghiêng</em>?</div><button>A. Giống nhau</button><button>B. Giống nhau</button><div>Trùng</div><div>Trùng</div>', async page => {
    assert.deepEqual(await read(page), { hasVisual: false, text: 'Câu hỏi in đậm và in nghiêng?\nA. Giống nhau\nB. Giống nhau\nTrùng\nTrùng' });
  });
});

test('inline formatting preserves words split across tags', async () => {
  await fixture('<div>inter<b>net</b> protocol</div>', async page => {
    assert.equal((await read(page)).text, 'internet protocol');
  });
});

test('hidden, transparent, clipped and off-screen text is excluded', async () => {
  await fixture('<div>Visible</div><div hidden>Hidden</div><div style="opacity:0">Transparent</div><div style="visibility:hidden">Invisible</div><div style="height:0;overflow:hidden">Clipped</div><div style="position:absolute;left:2000px">Outside</div>', async page => {
    assert.deepEqual(await read(page), { hasVisual: false, text: 'Visible' });
  });
});

test('reads open shadow roots and slots once, excluding extension UI', async () => {
  await fixture('<div id="component"><span slot="answer">A. Slotted answer</span></div>', async page => {
    await page.evaluate(() => {
      document.getElementById('component').attachShadow({ mode: 'open' }).innerHTML = '<div>Shadow question?</div><slot name="answer"></slot>';
      window.receiveMessage({ action: 'SHOW_ANSWER', answer: 'Extension UI' });
    });
    assert.deepEqual(await read(page), { hasVisual: false, text: 'Shadow question?\nA. Slotted answer' });
  });
});

test('fresh read reflects replacement DOM without stale questions or class selectors', async () => {
  await fixture('<div class="old">Old question</div>', async page => {
    assert.equal((await read(page)).text, 'Old question');
    await page.evaluate(() => { document.getElementById('question').innerHTML = '<article class="new-random"><header>New <b>question</b>?</header><section>A. First</section><section>B. Second</section></article>'; });
    assert.equal((await read(page)).text, 'New question?\nA. First\nB. Second');
  });
});

for (const [name, html] of [
  ['canvas', '<canvas width="200" height="80"></canvas>'],
  ['SVG', '<svg width="200" height="80"><text y="30">Equation</text></svg>'],
  ['iframe', '<iframe srcdoc="Frame question"></iframe>'],
  ['CSS image', '<div style="height:60px;background-image:linear-gradient(red,blue)">Image question</div>'],
  ['pseudo label', '<style>#choice::before{content:"A. "}</style><div id="choice">Answer</div>'],
  ['form value', '<input value="Must use image">']
]) {
  test(`${name} requests image fallback`, async () => {
    await fixture(html, async page => { assert.equal((await read(page)).hasVisual, true); });
  });
}

test('visual reordering and excessive DOM depth choose the image path', async () => {
  await fixture('<div style="display:flex;flex-direction:row-reverse"><span>A. One</span><span>B. Two</span></div>', async page => {
    assert.equal((await read(page)).hasVisual, true);
    await page.evaluate(() => {
      const root = document.getElementById('question');
      root.replaceChildren();
      let current = root;
      for (let i = 0; i < 180; i++) current = current.appendChild(document.createElement('div'));
      current.textContent = 'Deeply nested question';
    });
    assert.equal((await read(page)).hasVisual, true);
  });
});

test('text clipped outside the selected part of a scroll container is excluded', async () => {
  await fixture('<div style="width:100px;overflow:hidden;white-space:nowrap">Visible beginning followed by clipped answer</div>', async page => {
    const result = await page.evaluate(() => readFixture(200, 0, 500, 100));
    assert.deepEqual(result, { hasVisual: false, text: '' });
  });
});

test('labels stay separate; radio values are not mistaken for answer text', async () => {
  await fixture('<div>Which option?</div><label><input type="radio" value="internal-id">A. First</label><label><input type="checkbox" value="secret">B. Second</label>', async page => {
    assert.deepEqual(await read(page), { hasVisual: false, text: 'Which option?\nA. First\nB. Second' });
  });
});

test('selection excludes surrounding page text and flags partially cut-off lines', async () => {
  await fixture('<div>Question to capture completely?</div><div style="margin-top:80px">Unrelated footer</div>', async page => {
    const result = await page.evaluate(() => {
      const rect = document.querySelector('#question > div').getBoundingClientRect();
      return { full: readFixture(rect.left - 2, rect.top - 2, rect.width + 4, rect.height + 4), partial: readFixture(rect.left, rect.top, 35, rect.height) };
    });
    assert.deepEqual(result.full, { hasVisual: false, text: 'Question to capture completely?' });
    assert.equal(result.partial.hasVisual, true);
  });
});

test('limits oversized input and rejects invalid capture coordinates', async () => {
  await fixture('<div>Question</div>', async page => {
    assert.deepEqual(await page.evaluate(() => readFixture(NaN, 0, 100, 100)), { hasVisual: true, text: '' });
    await page.evaluate(() => { document.getElementById('question').textContent = 'X'.repeat(61000); });
    assert.equal((await read(page)).hasVisual, true);
  });
});

test('snip flow sends complete extracted text; graphics choose crop flow', async () => {
  await fixture('<div>Question with <b>nested text</b>?</div><button>A. One</button><button>B. Two</button>', async page => {
    const snip = () => page.evaluate(() => {
      receiveMessage({ action: 'START_SNIP' });
      const overlay = document.querySelector('#quizpeek-root').shadowRoot.querySelector('.qp-snip-overlay');
      overlay.dispatchEvent(new MouseEvent('mousedown', { clientX: 5, clientY: 5 }));
      overlay.dispatchEvent(new MouseEvent('mouseup', { clientX: 650, clientY: 500 }));
      return messages.at(-1);
    });
    assert.deepEqual(await snip(), { action: 'SOLVE_TEXT', text: 'Question with nested text?\nA. One\nB. Two' });
    await page.evaluate(() => { document.getElementById('question').insertAdjacentHTML('beforeend', '<canvas></canvas>'); });
    assert.equal((await snip()).action, 'CROP_AND_SOLVE');
  });
});
