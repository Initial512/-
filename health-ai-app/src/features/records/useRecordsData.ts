import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import type { RecordsDataSource } from '../../application/recordsData.ts';
import { RecordsDataController, type RecordsDataContext, type RecordsDataState } from './recordsDataController.ts';

const empty: RecordsDataState = { date: null, data: null, loading: false, error: false, dates: [] };
const noopSubscribe = () => () => undefined;
const noopSnapshot = () => empty;

export function useRecordsData(source: RecordsDataSource | null, context: RecordsDataContext) {
  const { enabled, date, today } = context;
  const controller = useMemo(() => source ? new RecordsDataController(source) : null, [source]);
  const state = useSyncExternalStore(
    controller?.subscribe ?? noopSubscribe,
    controller?.getSnapshot ?? noopSnapshot,
    controller?.getSnapshot ?? noopSnapshot,
  );

  useLayoutEffect(() => {
    controller?.activate();
    return () => controller?.dispose();
  }, [controller]);

  useLayoutEffect(() => {
    if (controller) void controller.setContext({ enabled, date, today });
  }, [controller, enabled, date, today]);

  return {
    ...state,
    refreshAll: controller?.refreshAll ?? noop,
    refreshData: controller?.refreshData ?? noop,
    mealChanged: controller?.mealChanged ?? noop,
  };
}

async function noop(): Promise<void> {}
