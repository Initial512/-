import React, { Profiler, memo, type ComponentType } from 'react';

export interface ConsumerMetrics {
  renders: number;
  commits: number;
  actualDurationMs: number;
  baseDurationMs: number;
}

export const benchTracking = {
  active: false,
  consumers: new Map<string, ConsumerMetrics>(),
  refChanges: {
    session: 0,
    sessionData: 0,
    sessionHome: 0,
    queue: 0,
    photo: 0,
    photoState: 0,
    photoActions: 0,
    appRouterCalls: 0,
  },
  lastRefs: {} as Record<string, unknown>,
  latestProps: {} as Record<string, Record<string, unknown>>,
};

export function resetBenchMetrics() {
  benchTracking.consumers.clear();
  benchTracking.refChanges = {
    session: 0,
    sessionData: 0,
    sessionHome: 0,
    queue: 0,
    photo: 0,
    photoState: 0,
    photoActions: 0,
    appRouterCalls: 0,
  };
  benchTracking.lastRefs = {};
}

function getBucket(name: string): ConsumerMetrics {
  let b = benchTracking.consumers.get(name);
  if (!b) {
    b = { renders: 0, commits: 0, actualDurationMs: 0, baseDurationMs: 0 };
    benchTracking.consumers.set(name, b);
  }
  return b;
}

function recordRef(key: keyof typeof benchTracking.refChanges, value: unknown) {
  if (!benchTracking.active) {
    benchTracking.lastRefs[key] = value;
    return;
  }
  if (key in benchTracking.lastRefs && benchTracking.lastRefs[key] !== value) {
    benchTracking.refChanges[key] += 1;
  }
  benchTracking.lastRefs[key] = value;
}

export function wrapBenchComponent<P extends object>(
  name: string,
  Comp: ComponentType<P>,
  captureProps = false,
): ComponentType<P> {
  const isMemo = (Comp as unknown as { $$typeof?: symbol }).$$typeof === Symbol.for('react.memo');
  const Inner = isMemo ? (Comp as unknown as { type: ComponentType<P> }).type : Comp;
  const Wrapped = (props: P) => {
    if (captureProps) benchTracking.latestProps[name] = props as Record<string, unknown>;
    if (name === 'AppRouter') {
      const p = props as Record<string, unknown>;
      const session = p.session as { data?: unknown; home?: unknown } | undefined;
      const photo = p.photo as { state?: unknown; actions?: unknown } | undefined;
      if (benchTracking.active) benchTracking.refChanges.appRouterCalls += 1;
      recordRef('session', session);
      recordRef('sessionData', session?.data);
      recordRef('sessionHome', session?.home);
      recordRef('queue', p.queue);
      recordRef('photo', photo);
      recordRef('photoState', photo?.state);
      recordRef('photoActions', photo?.actions);
    }
    if (benchTracking.active) getBucket(name).renders += 1;
    return React.createElement(
      Profiler,
      {
        id: name,
        onRender: (_id: string, _phase: 'mount' | 'update' | 'nested-update', actualDuration: number, baseDuration: number) => {
          if (!benchTracking.active) return;
          const b = getBucket(name);
          b.commits += 1;
          b.actualDurationMs += actualDuration;
          b.baseDurationMs += baseDuration;
        },
      },
      React.createElement(Inner, props),
    );
  };
  return isMemo ? memo(Wrapped) : Wrapped;
}
