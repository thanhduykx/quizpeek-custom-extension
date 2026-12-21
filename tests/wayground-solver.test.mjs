// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SolverError,
  loadImageAsInlineData,
  solveWaygroundQuestion,
  validateImageUrl
} from '../core/solver.js';

function makeGeminiOkResponse(jsonPayload, extra = {}) {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [{ text: JSON.stringify(jsonPayload) }]
          },
          ...extra.candidate
        }
      ],
      ...(extra.promptFeedback ? { promptFeedback: extra.promptFeedback } : {})
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    }
  );
}

const baseConfig = {
  geminiApiKey: 'test-api-key-123',
  fastMode: true,
  answerDetailLevel: 'concise'
};

test('solves single-choice quiz question with valid index and fastMode payload', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  let capturedPayload = null;
  let capturedUrl = '';
  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedPayload = JSON.parse(init.body);
    return makeGeminiOkResponse({
      abstain: false,
      indices: [2],
      explanation: 'Paris is the capital of France.'
    });
  };

  const result = await solveWaygroundQuestion(
    {
      requestId: 'q-1|0',
      type: 'quiz',
      title: 'What is the capital of France?',
      choices: ['Berlin', 'Madrid', 'Paris', 'Rome']
    },
    baseConfig
  );

  assert.match(capturedUrl, /models\/gemini-3\.5-flash-lite:generateContent\?key=test-api-key-123/);
  assert.equal(result.model, 'gemini-3.5-flash-lite');
  assert.equal(capturedPayload.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(capturedPayload.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  assert.equal(result.type, 'quiz');
  assert.equal(result.isMultiSelect, false);
  assert.deepEqual(result.indices, [2]);
  assert.deepEqual(result.answers, ['Paris']);
  assert.equal(result.explanation, 'Paris is the capital of France.');
});

test('solves multiple_select_quiz with multiple indices', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
    makeGeminiOkResponse({
      abstain: false,
      indices: [0, 2],
      explanation: '2 and 3 are prime numbers.'
    });

  const result = await solveWaygroundQuestion(
    {
      requestId: 'q-msq|0',
      type: 'multiple_select_quiz',
      title: 'Select all prime numbers',
      choices: ['2', '4', '3', '9']
    },
    baseConfig
  );

  assert.equal(result.isMultiSelect, true);
  assert.deepEqual(result.indices, [0, 2]);
  assert.deepEqual(result.answers, ['2', '3']);
});

test('solves open_ended question and ignores thought parts', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                { thought: true, text: '{"ignored":true}' },
                { text: JSON.stringify({ abstain: false, text: '42', explanation: '6 * 7 = 42' }) }
              ]
            }
          }
        ]
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const result = await solveWaygroundQuestion(
    {
      requestId: 'q-fib|0',
      type: 'open_ended',
      title: 'What is 6 * 7?',
      choices: []
    },
    baseConfig
  );

  assert.equal(result.type, 'open_ended');
  assert.equal(result.text, '42');
  assert.deepEqual(result.indices, []);
  assert.deepEqual(result.answers, ['42']);
});

test('rejects abstention, non-STOP finishReason, blocked promptFeedback, and invalid JSON', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const question = {
    requestId: 'q-err|0',
    type: 'quiz',
    title: 'Sample?',
    choices: ['A', 'B']
  };

  globalThis.fetch = async () => makeGeminiOkResponse({ abstain: true, indices: [0], explanation: 'Unsure' });
  await assert.rejects(solveWaygroundQuestion(question, baseConfig), err => err instanceof SolverError && err.code === 'ABSTAIN');

  globalThis.fetch = async () =>
    makeGeminiOkResponse({ abstain: false, indices: [0], explanation: '' }, { candidate: { finishReason: 'MAX_TOKENS' } });
  await assert.rejects(solveWaygroundQuestion(question, baseConfig), err => err instanceof SolverError && err.code === 'INCOMPLETE');

  globalThis.fetch = async () =>
    makeGeminiOkResponse({ abstain: false, indices: [0], explanation: '' }, { promptFeedback: { blockReason: 'SAFETY' } });
  await assert.rejects(solveWaygroundQuestion(question, baseConfig), err => err instanceof SolverError && err.code === 'INCOMPLETE');

  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{not-valid-json' }] } }]
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  await assert.rejects(solveWaygroundQuestion(question, baseConfig), err => err instanceof SolverError && err.code === 'INVALID_JSON');
});

test('rejects empty, duplicate, out-of-bounds, and multi-index on single-choice quiz', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const singleQ = {
    requestId: 'q-idx|0',
    type: 'quiz',
    title: 'Pick one',
    choices: ['A', 'B', 'C']
  };

  for (const badIndices of [[], [1, 1], [-1], [3], [0, 1]]) {
    globalThis.fetch = async () =>
      makeGeminiOkResponse({ abstain: false, indices: badIndices, explanation: 'bad' });
    await assert.rejects(
      solveWaygroundQuestion(singleQ, baseConfig),
      err => err instanceof SolverError && err.code === 'INVALID_INDICES'
    );
  }
});

test('retries once without thinkingConfig on HTTP 400 thinking error', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const seenPayloads = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    seenPayloads.push(body);
    if (seenPayloads.length === 1) {
      return new Response(
        JSON.stringify({ error: { message: 'Unknown field thinkingConfig in generationConfig' } }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return makeGeminiOkResponse({ abstain: false, indices: [1], explanation: 'Fallback ok' });
  };

  const result = await solveWaygroundQuestion(
    {
      requestId: 'q-retry|0',
      type: 'quiz',
      title: '1 + 1 = ?',
      choices: ['1', '2']
    },
    baseConfig
  );

  assert.equal(seenPayloads.length, 2);
  assert.ok('thinkingConfig' in seenPayloads[0].generationConfig);
  assert.ok(!('thinkingConfig' in seenPayloads[1].generationConfig));
  assert.deepEqual(result.indices, [1]);
});

test('loadImageAsInlineData enforces HTTPS host validation, MIME, streaming size cap, redirects, and abort', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  for (const badUrl of [
    'http://wayground.com/a.png',
    'https://localhost/a.png',
    'https://127.0.0.1/a.png',
    'https://192.168.1.5/a.png',
    'https://10.0.0.1/a.png'
  ]) {
    assert.throws(() => validateImageUrl(badUrl), err => err instanceof SolverError && err.code === 'UNSAFE_IMAGE_HOST');
  }

  // Rejects non-image MIME
  globalThis.fetch = async () =>
    new Response('<html>bad</html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' }
    });
  await assert.rejects(
    loadImageAsInlineData('https://media.quizizz.com/q.png'),
    err => err instanceof SolverError && err.code === 'IMAGE_FETCH'
  );

  // Rejects oversized streamed body without content-length
  globalThis.fetch = async () => {
    const bigChunk = new Uint8Array(9 * 1024 * 1024);
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(bigChunk);
        controller.close();
      }
    });
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'image/png' }
    });
  };
  await assert.rejects(
    loadImageAsInlineData('https://media.quizizz.com/huge.png'),
    err => err instanceof SolverError && err.code === 'TOO_LARGE'
  );

  // Rejects redirect landing on local/private host
  globalThis.fetch = async () => {
    const res = new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { 'Content-Type': 'image/png' }
    });
    Object.defineProperty(res, 'url', { value: 'https://127.0.0.1/internal.png' });
    return res;
  };
  await assert.rejects(
    loadImageAsInlineData('https://quizizz.com/media/resource/img'),
    err => err instanceof SolverError && err.code === 'UNSAFE_IMAGE_HOST'
  );

  // Accepts safe HTTPS redirect and image bytes
  globalThis.fetch = async () => {
    const res = new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { 'Content-Type': 'image/png' }
    });
    Object.defineProperty(res, 'url', { value: 'https://media.quizizz.com/actual.png' });
    return res;
  };
  const inlinePart = await loadImageAsInlineData('https://quizizz.com/media/resource/img');
  assert.equal(inlinePart.inline_data.mime_type, 'image/png');
  assert.equal(typeof inlinePart.inline_data.data, 'string');
  assert.ok(inlinePart.inline_data.data.length > 0);

  // Respects AbortSignal cancellation
  const abortController = new AbortController();
  globalThis.fetch = async (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      abortController.abort();
    });
  await assert.rejects(
    loadImageAsInlineData('https://media.quizizz.com/q.png', { signal: abortController.signal }),
    err => err?.name === 'AbortError'
  );
});

test('solves image-only question without text title by attaching inline image', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  let geminiParts = null;
  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.startsWith('https://quizizz.com/media/')) {
      return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' }
      });
    }
    geminiParts = JSON.parse(init.body).contents[0].parts;
    return makeGeminiOkResponse({ abstain: false, indices: [0], explanation: 'Matches chart.' });
  };

  const result = await solveWaygroundQuestion(
    {
      requestId: 'q-img|0',
      type: 'quiz',
      title: '',
      imageUrl: 'https://quizizz.com/media/resource/question.jpg',
      choices: ['Option A', 'Option B']
    },
    baseConfig
  );

  assert.equal(geminiParts.length, 3);
  assert.equal(geminiParts[2].inline_data.mime_type, 'image/jpeg');
  assert.deepEqual(result.indices, [0]);
});

test('loads distinct images concurrently, reuses duplicate URLs and preserves option order', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });

  const shared = 'https://quizizz.com/media/shared.jpg';
  const other = 'https://quizizz.com/media/other.jpg';
  const pendingImages = new Map();
  const requestedImages = [];
  let payload;
  globalThis.fetch = async (url, init) => {
    if (url.startsWith('https://quizizz.com/')) {
      requestedImages.push(url);
      return new Promise(resolve => pendingImages.set(url, resolve));
    }
    payload = JSON.parse(init.body);
    return makeGeminiOkResponse({ abstain: false, indices: [1], explanation: '' });
  };

  const answer = solveWaygroundQuestion({
    requestId: 'q-media', type: 'quiz', title: 'Compare the images', imageUrl: shared,
    choices: ['Image 1', 'Image 2'], optionImages: [shared, other]
  }, { geminiApiKey: baseConfig.geminiApiKey });

  assert.deepEqual(requestedImages, [shared, other]);
  const image = (byte) => new Response(new Uint8Array([byte]), {
    headers: { 'Content-Type': 'image/jpeg' }
  });
  pendingImages.get(other)(image(2));
  pendingImages.get(shared)(image(1));
  assert.deepEqual((await answer).indices, [1]);
  const parts = payload.contents[0].parts;
  assert.deepEqual([parts[1].text, parts[3].text, parts[5].text], [
    'Question image:', 'Option 0 image:', 'Option 1 image:'
  ]);
  assert.equal(parts[2].inline_data.data, parts[4].inline_data.data);
  assert.equal('thinkingConfig' in payload.generationConfig, false);
});

test('does not call Gemini when any detected option image fails to load', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const imageUrl = 'https://quizizz.com/media/missing.jpg';
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(url);
    return new Response('', { status: 404 });
  };

  await assert.rejects(solveWaygroundQuestion({
    requestId: 'q-missing-media', type: 'quiz', title: 'Choose the diagram',
    choices: ['Option A', 'Option B'], optionImages: [imageUrl, null]
  }, baseConfig), { code: 'IMAGE_FETCH' });
  assert.deepEqual(requests, [imageUrl]);
});

test('handles HTTP 429 without blind 400ms retry and parses Retry-After / retryDelay', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const q = {
    requestId: 'q-429|0',
    type: 'quiz',
    title: 'Rate limit test',
    choices: ['A', 'B']
  };

  // Case 1: Retry-After header
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response(
      JSON.stringify({ error: { message: 'Quota exceeded' } }),
      { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '17' } }
    );
  };
  await assert.rejects(
    solveWaygroundQuestion(q, baseConfig),
    err => err instanceof SolverError && err.code === '429' && err.retryAfterMs === 17000 && /17s/.test(err.message)
  );
  assert.equal(fetchCount, 1, 'HTTP 429 must not blindly retry after 400ms');

  // Case 2: Gemini "Please retry in 14.2s" in message
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ error: { message: 'You exceeded your current quota. Please retry in 14.2s.' } }),
      { status: 429, headers: { 'Content-Type': 'application/json' } }
    );
  await assert.rejects(
    solveWaygroundQuestion(q, baseConfig),
    err => err instanceof SolverError && err.code === '429' && err.retryAfterMs === 14200 && /15s/.test(err.message)
  );

  // Case 3: HTTP 500 transient error still retries once cleanly
  let transientCalls = 0;
  globalThis.fetch = async () => {
    transientCalls += 1;
    if (transientCalls === 1) {
      return new Response(JSON.stringify({ error: { message: 'Backend unavailable' } }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return makeGeminiOkResponse({ abstain: false, indices: [0], explanation: 'Recovered' });
  };
  const recovered = await solveWaygroundQuestion(q, baseConfig);
  assert.equal(transientCalls, 2);
  assert.deepEqual(recovered.indices, [0]);
});

