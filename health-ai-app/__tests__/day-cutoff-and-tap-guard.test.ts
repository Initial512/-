import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeStatisticsDate } from '../src/domain/time/statisticsDate.ts';
import { submitPhoto } from '../src/application/submitPhoto.ts';
import { isDeliberateTap, SCROLL_SETTLE_MS, TAP_SLOP_DP } from '../src/features/meals/scrollTapGuard.ts';
import { makeEnv, writeFakePhoto } from './helpers/nodeAdapters.ts';

const TAIPEI = 480;
// 2026-11-19 02:19（台北）= 2026-11-18 18:19 UTC
const at0219 = Date.UTC(2026, 10, 18, 18, 19);

test('凌晨 02:19 属于前一统计日（PRD 04:00 日界），04:00 起才是 11-19；自然日已是 11-19', () => {
  assert.equal(computeStatisticsDate(at0219, TAIPEI), '2026-11-18');
  assert.equal(computeStatisticsDate(at0219, TAIPEI, 0), '2026-11-19');
  assert.equal(computeStatisticsDate(Date.UTC(2026, 10, 18, 19, 59), TAIPEI), '2026-11-18');
  assert.equal(computeStatisticsDate(Date.UTC(2026, 10, 18, 20, 0), TAIPEI), '2026-11-19');
  // 首页凌晨提示的判据：两种算法只在本地 00:00–03:59 不同
  for (const [utcHour, expectNote] of [[15, false], [16, true], [19, true], [20, false], [23, false]] as const) {
    const t = Date.UTC(2026, 10, 18, utcHour, 30);
    assert.equal(computeStatisticsDate(t, TAIPEI, 0) !== computeStatisticsDate(t, TAIPEI), expectNote, `UTC ${utcHour}:30`);
  }
});

test('凌晨保存的餐食：statistics_date 为前一统计日，captured_at 与时区按真实时刻保存', async () => {
  const env = await makeEnv();
  try {
    env.clock.t = at0219;
    const { mealId } = await submitPhoto(env.deps, {
      clientOpId: 'late-night', sourceUri: await writeFakePhoto(env.srcDir, 'late.jpg'),
      captureSource: 'library', width: 10, height: 10, capturedAtUtc: at0219,
    });
    const row = await env.deps.db.getFirstAsync<{ statistics_date: string; captured_at_utc: number; local_tz_offset_min: number }>(
      'SELECT statistics_date, captured_at_utc, local_tz_offset_min FROM meals WHERE id = ?', [mealId]);
    assert.equal(row?.captured_at_utc, at0219);
    assert.equal(row?.local_tz_offset_min, TAIPEI);
    assert.equal(row?.statistics_date, '2026-11-18');
  } finally { env.cleanup(); }
});

const p = (x: number, y: number, lx = 20, ly = 20) => ({ pageX: x, pageY: y, locationX: lx, locationY: ly });

test('餐次点按守卫：静止原地点按生效；滚动中、惯性刚停、滑开或目标在指下移动都不改餐次', () => {
  const start = { ...p(100, 500), at: 10_000 };
  assert.equal(isDeliberateTap(start, p(102, 503, 22, 23), { scrolling: false, endedAt: null }), true);
  assert.equal(isDeliberateTap(start, p(100, 500), { scrolling: false, endedAt: 10_000 - SCROLL_SETTLE_MS - 1 }), true);
  assert.equal(isDeliberateTap(start, p(100, 500), { scrolling: true, endedAt: null }), false, '抬起时仍在滚动');
  assert.equal(isDeliberateTap({ ...start, scrolling: true }, p(100, 500), { scrolling: false, endedAt: 10_050 }), false, '按下时在惯性滚动（按下即停住滚动）');
  assert.equal(isDeliberateTap(start, p(100, 500), { scrolling: false, endedAt: 10_000 - 100 }), false, '滚动刚停 100ms');
  assert.equal(isDeliberateTap(start, p(100, 500), { scrolling: false, endedAt: 10_200 }), false, '按住期间页面滚过');
  assert.equal(isDeliberateTap(start, p(100, 500 - TAP_SLOP_DP - 1), null), false, '手指滑开');
  assert.equal(isDeliberateTap(start, p(100, 500, 20, 20 + TAP_SLOP_DP + 1), null), false, '手指不动但内容在指下移动');
  assert.equal(isDeliberateTap(null, null, null), true, '无障碍/程序化点按照常生效');
  assert.equal(isDeliberateTap(null, null, { scrolling: true, endedAt: null }), false);
});
