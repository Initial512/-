import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MAX_ATTEMPTS,
  backoffMs,
  canTransition,
  decideAfterFailure,
} from '../src/domain/jobs/jobPolicy.ts';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';

describe('jobPolicy', () => {
  test('退避时间指数增长并有上限', () => {
    assert.equal(backoffMs(1), 30_000);
    assert.equal(backoffMs(2), 120_000);
    assert.equal(backoffMs(3), 480_000);
    assert.equal(backoffMs(20), 30 * 60_000);
  });

  test('可重试错误在上限内进入 retry_wait，达到上限进入 failed_final', () => {
    const now = 1_000;
    const d1 = decideAfterFailure('rate_limited', 1, now);
    assert.deepEqual(d1, { state: 'retry_wait', attempts: 1, nextAttemptAt: now + 30_000, pauseKey: false });
    const d3 = decideAfterFailure('server', MAX_ATTEMPTS, now);
    assert.equal(d3.state, 'failed_final');
    assert.equal(d3.nextAttemptAt, null);
  });

  test('401/402 暂停 Key 且不消耗重试次数', () => {
    for (const c of ['auth', 'insufficient_balance'] as const) {
      const d = decideAfterFailure(c, 1, 5);
      assert.equal(d.pauseKey, true);
      assert.equal(d.attempts, 0);
      assert.equal(d.state, 'queued');
    }
  });

  test('用户取消回到 queued，不计次数', () => {
    assert.deepEqual(decideAfterFailure('cancelled', 2, 9), { state: 'queued', attempts: 1, nextAttemptAt: 9, pauseKey: false });
  });

  test('不可重试错误直接 failed_final', () => {
    for (const c of ['bad_request', 'invalid_params', 'response_parse', 'photo_missing', 'photo_unreadable'] as const) {
      assert.equal(decideAfterFailure(c, 1, 0).state, 'failed_final', c);
    }
  });

  test('状态迁移白名单', () => {
    assert.ok(canTransition('queued', 'processing'));
    assert.ok(canTransition('processing', 'completed'));
    assert.ok(!canTransition('completed', 'processing'));
    assert.ok(!canTransition('cancelled', 'queued'));
  });
});

describe('statisticsDate', () => {
  test('东八区 04:00 日界：凌晨 03:59 归前一天，04:00 归当天', () => {
    // 2026-10-26 03:59 北京时间 = 2026-10-25 19:59 UTC
    assert.equal(computeStatisticsDate(Date.UTC(2026, 9, 25, 19, 59), 480), '2026-10-25');
    assert.equal(computeStatisticsDate(Date.UTC(2026, 9, 25, 20, 0), 480), '2026-10-26');
  });
  test('日界可配置为 00:00', () => {
    assert.equal(computeStatisticsDate(Date.UTC(2026, 9, 25, 16, 0), 480, 0), '2026-10-26');
  });
});
