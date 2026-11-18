import { useMemo, useRef } from 'react';

/** 按下到抬起之间手指或目标移动超过这个距离，就当作滑动而不是点按。 */
export const TAP_SLOP_DP = 10;
/** 页面滚动（含惯性）结束后的这段时间内，落在选项上的触摸不改选择。 */
export const SCROLL_SETTLE_MS = 300;

export type TouchPoint = { pageX: number; pageY: number; locationX: number; locationY: number; at: number; scrolling?: boolean };
export type ScrollState = { scrolling: boolean; endedAt: number | null };

/** 只有「页面静止时按下、原地抬起」才算主动点按；没有按下记录（无障碍/测试直接 press）照常放行。 */
export function isDeliberateTap(start: TouchPoint | null, end: Omit<TouchPoint, 'at' | 'scrolling'> | null, scroll: ScrollState | null): boolean {
  if (scroll?.scrolling) return false;
  if (!start) return true;
  if (start.scrolling) return false;
  if (scroll?.endedAt != null && start.at - scroll.endedAt < SCROLL_SETTLE_MS) return false;
  if (!end) return true;
  const moved = Math.max(
    Math.abs(end.pageX - start.pageX), Math.abs(end.pageY - start.pageY),
    Math.abs(end.locationX - start.locationX), Math.abs(end.locationY - start.locationY),
  );
  return moved <= TAP_SLOP_DP;
}

export type ScrollTapGuard = { read: () => ScrollState };

/** 给外层 ScrollView 用：拖动和惯性滚动期间标记为滚动中，结束时记下时间。 */
export function useScrollTapGuard(now: () => number = Date.now) {
  const state = useRef<ScrollState>({ scrolling: false, endedAt: null });
  return useMemo(() => {
    const begin = () => { state.current = { scrolling: true, endedAt: state.current.endedAt }; };
    const end = () => { state.current = { scrolling: false, endedAt: now() }; };
    return {
      guard: { read: () => state.current } satisfies ScrollTapGuard,
      scrollProps: { onScrollBeginDrag: begin, onScrollEndDrag: end, onMomentumScrollBegin: begin, onMomentumScrollEnd: end },
    };
  }, [now]);
}
