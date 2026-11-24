import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { callDeepSeekChat, MAX_RESPONSE_BYTES } from '../src/infrastructure/deepseek/client.ts';
import { DEEPSEEK_CHAT_COMPLETIONS_URL } from '../src/infrastructure/deepseek/config.ts';
import { parseFoodRecognition, stripCodeFence } from '../src/infrastructure/deepseek/foodRecognition.ts';
import { buildVisionRequestBody } from '../src/infrastructure/deepseek/visionRequest.ts';
import { TEST_KEY, VALID_RECOGNITION, fakeFetch, hangUntilAborted, okCompletion } from './helpers/nodeAdapters.ts';

const body = () => buildVisionRequestBody({ base64Jpeg: 'QUJDRA==', jsonMode: false });

describe('视觉请求体', () => {
  test('符合官方 vision 格式：model、user 消息内 text + image_url data URL', () => {
    const b = body() as unknown as {
      model: string;
      messages: { role: string; content: unknown }[];
      thinking: unknown;
      response_format?: unknown;
      stream: boolean;
    };
    assert.equal(b.model, 'deepseek-flash');
    assert.equal(b.stream, false);
    assert.deepEqual(b.thinking, { type: 'disabled' });
    assert.equal(b.response_format, undefined);
    const [sys, user] = b.messages;
    assert.equal(sys?.role, 'system');
    assert.equal(typeof sys?.content, 'string', 'system 消息不能带图片');
    assert.equal(user?.role, 'user');
    const parts = user?.content as { type: string; image_url?: { url: string } }[];
    assert.equal(parts[0]?.type, 'text');
    assert.equal(parts[1]?.type, 'image_url');
    assert.equal(parts[1]?.image_url?.url, 'data:image/jpeg;base64,QUJDRA==');
  });

  test('jsonMode 开启时附带 response_format，且提示词包含 json 字样', () => {
    const b = buildVisionRequestBody({ base64Jpeg: 'QUJDRA==', jsonMode: true });
    assert.deepEqual(b.response_format, { type: 'json_object' });
    assert.match(JSON.stringify(b.messages), /json/i);
  });

  test('m0-food-v2 要求逐项营养，并把补充说明作为食物线索随同照片发送', () => {
    const b = buildVisionRequestBody({ base64Jpeg: 'QUJDRA==', jsonMode: false, userDescription: '一碗螺蛳粉' });
    const messages = b.messages as { role: string; content: unknown }[];
    const system = messages[0]?.content as string;
    const user = messages[1]?.content as { text: string; type: string }[];
    assert.match(system, /kcal/); assert.match(system, /protein_g/); assert.match(system, /fat_g/); assert.match(system, /carbs_g/);
    assert.match(user[0]?.text ?? '', /用户补充线索：一碗螺蛳粉/);
    assert.equal(user[1]?.type, 'image_url');
  });

  test('拒绝非法 base64', () => {
    assert.throws(() => buildVisionRequestBody({ base64Jpeg: 'not base64!', jsonMode: false }));
  });
});

describe('DeepSeek 客户端', () => {
  test('成功：URL、鉴权头、内容与 usage 解析', async () => {
    const ff = fakeFetch(async () => okCompletion(VALID_RECOGNITION));
    const r = await callDeepSeekChat({ apiKey: TEST_KEY, body: body(), fetchImpl: ff.fetchImpl });
    assert.ok(r.ok);
    assert.equal(ff.calls[0]?.url, DEEPSEEK_CHAT_COMPLETIONS_URL);
    assert.equal(ff.calls[0]?.headers.Authorization, `Bearer ${TEST_KEY}`);
    assert.equal(r.model, 'deepseek-flash');
    assert.equal(r.finishReason, 'stop');
    assert.equal(r.usage?.totalTokens, 952);
    assert.equal(r.usage?.promptTokens, 812);
    assert.ok(!JSON.stringify(r).includes(TEST_KEY), '结果对象不得包含 Key');
  });

  test('usage 缺失时为 null 而不是报错', async () => {
    const ff = fakeFetch(async () => ({
      status: 200,
      body: JSON.stringify({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] }),
    }));
    const r = await callDeepSeekChat({ apiKey: TEST_KEY, body: body(), fetchImpl: ff.fetchImpl });
    assert.ok(r.ok);
    assert.equal(r.usage, null);
  });

  test('本地身份门控拒绝请求时标记 transportBlocked，不伪装成 HTTP 400', async () => {
    const r = await callDeepSeekChat({ apiKey: TEST_KEY, body: body() });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.errorClass, 'transport_blocked');
      assert.equal(r.httpStatus, null);
      assert.equal(r.transportBlocked, true);
      assert.match(r.message, /构建禁止真实 AI 网络请求/);
    }
  });

  const cases: [number, string][] = [
    [400, 'bad_request'],
    [401, 'auth'],
    [402, 'insufficient_balance'],
    [422, 'invalid_params'],
    [429, 'rate_limited'],
    [500, 'server'],
    [503, 'server'],
  ];
  for (const [status, cls] of cases) {
    test(`HTTP ${status} → ${cls}`, async () => {
      const ff = fakeFetch(async () => ({
        status,
        body: JSON.stringify({ error: { message: `Authentication Fails, your api key: ${TEST_KEY} is invalid` } }),
      }));
      const r = await callDeepSeekChat({ apiKey: TEST_KEY, body: body(), fetchImpl: ff.fetchImpl });
      assert.equal(r.ok, false);
      if (r.ok) return;
      assert.equal(r.errorClass, cls);
      assert.equal(r.httpStatus, status);
      assert.ok(!r.message.includes(TEST_KEY), '错误信息必须脱敏');
    });
  }

  test('超时：挂起的请求在 timeoutMs 后被中止并分类为 timeout', async () => {
    const ff = fakeFetch(async (_c, signal) => hangUntilAborted(signal));
    const r = await callDeepSeekChat({ apiKey: TEST_KEY, body: body(), fetchImpl: ff.fetchImpl, timeoutMs: 30 });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.errorClass, 'timeout');
  });

  test('取消：外部 AbortSignal 中止并分类为 cancelled', async () => {
    const ff = fakeFetch(async (_c, signal) => hangUntilAborted(signal));
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 10);
    const r = await callDeepSeekChat({ apiKey: TEST_KEY, body: body(), fetchImpl: ff.fetchImpl, signal: ac.signal });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.errorClass, 'cancelled');
  });

  test('断网：fetch 抛 TypeError → network', async () => {
    const ff = fakeFetch(async () => {
      throw new TypeError('Network request failed');
    });
    const r = await callDeepSeekChat({ apiKey: TEST_KEY, body: body(), fetchImpl: ff.fetchImpl });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.errorClass, 'network');
  });

  test('200 但响应体不是 JSON → response_parse', async () => {
    const ff = fakeFetch(async () => ({ status: 200, body: '<html>gateway</html>' }));
    const r = await callDeepSeekChat({ apiKey: TEST_KEY, body: body(), fetchImpl: ff.fetchImpl });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.errorClass, 'response_parse');
  });

  test('Content-Length 超限时在读取响应体前拒绝', async () => {
    let read = false;
    const result = await callDeepSeekChat({ apiKey: TEST_KEY, body: body(), fetchImpl: async () => ({
      status: 200,
      headers: { get: () => String(MAX_RESPONSE_BYTES + 1) },
      text: async () => { read = true; return '{}'; },
    }) });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.errorClass, 'response_parse');
    assert.equal(read, false);
  });

  test('无 Content-Length 时也限制已读取响应体', async () => {
    const result = await callDeepSeekChat({ apiKey: TEST_KEY, body: body(), fetchImpl: async () => ({
      status: 200, text: async () => 'x'.repeat(MAX_RESPONSE_BYTES + 1),
    }) });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.errorClass, 'response_parse');
  });
});

describe('识别结果解析（不可信输入校验）', () => {
  test('合法 JSON 通过', () => {
    const r = parseFoodRecognition(VALID_RECOGNITION);
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.value.food_items[0]?.display_name, '米饭');
      assert.equal(r.value.food_items[0]?.kcal, 195);
      assert.equal(r.value.food_items[0]?.protein_g, 4);
    }
  });

  test('历史 v1 记录仍可读，但缺失营养不会被填造', () => {
    const old = JSON.parse(VALID_RECOGNITION) as { food_items: Record<string, unknown>[] };
    for (const key of ['kcal', 'protein_g', 'fat_g', 'carbs_g']) delete old.food_items[0]![key];
    const result = parseFoodRecognition(JSON.stringify(old));
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual([result.value.food_items[0]?.kcal, result.value.food_items[0]?.protein_g,
      result.value.food_items[0]?.fat_g, result.value.food_items[0]?.carbs_g], [null, null, null, null]);
  });

  test('营养字段不完整拒绝；单项超上界判失败，宏量总和超份量按比例缩放', () => {
    const mutate = (fn: (o: Record<string, unknown>) => void) => {
      const o = JSON.parse(VALID_RECOGNITION) as Record<string, unknown>;
      fn(o); return JSON.stringify(o);
    };
    const foods = (o: Record<string, unknown>) => (o.food_items as Record<string, unknown>[])[0]!;
    assert.equal(parseFoodRecognition(mutate(o => { delete foods(o).fat_g; })).ok, false);
    // 热量超过「份量 × 12 kcal/g」：不再静默夹到上限，整份结果判为无法可靠解析。
    assert.equal(parseFoodRecognition(mutate(o => { foods(o).kcal = 99999; })).ok, false);
    assert.equal(parseFoodRecognition(mutate(o => { foods(o).protein_g = 99999; })).ok, false);
    const result = parseFoodRecognition(mutate(o => {
      const item = foods(o); item.kcal = 1800; item.protein_g = 100; item.fat_g = 100; item.carbs_g = 100;
    }));
    assert.equal(result.ok, true);
    if (result.ok) {
      const item = result.value.food_items[0]!;
      assert.equal(item.kcal, 1800);
      assert.equal(item.protein_g! + item.fat_g! + item.carbs_g!, 150);
    }
  });

  test('允许 ```json 代码块围栏', () => {
    assert.equal(stripCodeFence('```json\n{"a":1}\n```'), '{"a":1}');
    assert.ok(parseFoodRecognition('```json\n' + VALID_RECOGNITION + '\n```').ok);
  });

  const mutate = (fn: (o: Record<string, unknown>) => void): string => {
    const o = JSON.parse(VALID_RECOGNITION) as Record<string, unknown>;
    fn(o);
    return JSON.stringify(o);
  };
  const item0 = (o: Record<string, unknown>) => (o.food_items as Record<string, unknown>[])[0]!;

  const bad: [string, string][] = [
    ['非 JSON', '这是一份米饭'],
    ['顶层为数组', '[]'],
    ['缺少 food_items', mutate((o) => delete o.food_items)],
    ['区间不满足 lower<=est<=upper', mutate((o) => (item0(o).portion_lower_g = 300))],
    ['负份量', mutate((o) => (item0(o).estimated_portion_g = -1))],
    ['份量为字符串', mutate((o) => (item0(o).estimated_portion_g = '150'))],
    ['空名称', mutate((o) => (item0(o).display_name = ' '))],
    ['布尔字段类型错误', mutate((o) => (o.unreliable_image = 'false'))],
    ['条目过多', mutate((o) => (o.food_items = Array.from({ length: 21 }, () => item0(o))))],
    ['超长名称', mutate((o) => (item0(o).display_name = 'x'.repeat(201)))],
  ];
  for (const [name, content] of bad) {
    test(`拒绝：${name}`, () => {
      assert.equal(parseFoodRecognition(content).ok, false);
    });
  }
});
