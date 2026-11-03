import type { DashboardData } from '../../domain/dashboard/dashboard.ts';
import { addDays } from '../../domain/time/display.ts';
import type { AppDeps } from '../../application/deps.ts';
import { loadDashboard } from '../../infrastructure/persistence/dashboardRepository.ts';
import { listRecordDates } from '../../infrastructure/persistence/mealRepository.ts';

export interface RecordsDataState {
  date: string | null;
  data: DashboardData | null;
  loading: boolean;
  error: boolean;
  dates: string[];
}

export interface RecordsDataSource {
  loadDashboard(date: string): Promise<DashboardData>;
  listRecordDates(today: string): Promise<string[]>;
}

export interface RecordsDataContext {
  enabled: boolean;
  date: string | null;
  today: string | null;
}

const emptyState: RecordsDataState = {
  date: null,
  data: null,
  loading: false,
  error: false,
  dates: [],
};

/**
 * Owns records-page reads independently from the general App snapshot. Dashboard and
 * date-marker queries have separate generations because changing the selected day
 * does not change the date-marker range.
 */
export class RecordsDataController {
  private readonly source: RecordsDataSource;
  private state: RecordsDataState = emptyState;
  private context: RecordsDataContext = { enabled: false, date: null, today: null };
  private dashboardGeneration = 0;
  private datesGeneration = 0;
  private dashboardError = false;
  private datesError = false;
  private disposed = false;
  private readonly listeners = new Set<() => void>();

  constructor(source: RecordsDataSource) {
    this.source = source;
  }

  readonly getSnapshot = (): RecordsDataState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly setContext = async (next: RecordsDataContext): Promise<void> => {
    if (this.disposed) return;
    const previous = this.context;
    this.context = next;

    if (!next.enabled || !next.date || !next.today) {
      if (previous.enabled) {
        this.dashboardGeneration += 1;
        this.datesGeneration += 1;
        this.publish({ loading: false });
      }
      return;
    }

    const entered = !previous.enabled;
    const dateChanged = previous.date !== next.date;
    const todayChanged = previous.today !== next.today;
    if (entered || todayChanged) {
      await this.refreshAll();
    } else if (dateChanged) {
      await this.refreshData();
    }
  };

  /** Refresh only the selected day's meals, used for queue state transitions. */
  readonly refreshData = async (): Promise<void> => {
    const { enabled, date } = this.context;
    if (this.disposed || !enabled || !date) return;
    const generation = ++this.dashboardGeneration;
    this.dashboardError = false;
    this.publish({ date, data: this.state.date === date ? this.state.data : null, loading: true });

    try {
      const data = await this.source.loadDashboard(date);
      if (!this.isCurrentDashboard(generation, date)) return;
      this.dashboardError = false;
      this.publish({ date, data, loading: false });
    } catch {
      if (!this.isCurrentDashboard(generation, date)) return;
      this.dashboardError = true;
      this.publish({ date, data: null, loading: false });
    }
  };

  /** Refresh meals and date markers after entry, resume, rollover, or meal mutation. */
  readonly refreshAll = async (): Promise<void> => {
    if (this.disposed || !this.context.enabled || !this.context.date || !this.context.today) return;
    await Promise.all([this.refreshData(), this.refreshDates()]);
  };

  readonly refreshDates = async (): Promise<void> => {
    const { enabled, today } = this.context;
    if (this.disposed || !enabled || !today) return;
    const generation = ++this.datesGeneration;
    this.datesError = false;
    this.publish({});

    try {
      const dates = await this.source.listRecordDates(today);
      if (!this.isCurrentDates(generation, today)) return;
      this.datesError = false;
      this.publish({ dates });
    } catch {
      if (!this.isCurrentDates(generation, today)) return;
      this.datesError = true;
      this.publish({});
    }
  };

  readonly mealChanged = (): Promise<void> => this.refreshAll();

  readonly queueChanged = (): Promise<void> => this.refreshData();

  readonly dispose = (): void => {
    this.disposed = true;
    this.dashboardGeneration += 1;
    this.datesGeneration += 1;
    this.listeners.clear();
  };

  /** React development Strict Mode may replay effect setup after its cleanup. */
  readonly activate = (): void => {
    if (!this.disposed) return;
    this.disposed = false;
    this.dashboardGeneration += 1;
    this.datesGeneration += 1;
  };

  private isCurrentDashboard(generation: number, date: string): boolean {
    return !this.disposed && this.context.enabled && this.context.date === date && this.dashboardGeneration === generation;
  }

  private isCurrentDates(generation: number, today: string): boolean {
    return !this.disposed && this.context.enabled && this.context.today === today && this.datesGeneration === generation;
  }

  private publish(patch: Partial<RecordsDataState>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch, error: this.dashboardError || this.datesError };
    for (const listener of this.listeners) listener();
  }
}

export function createRecordsDataController(deps: AppDeps): RecordsDataController {
  return new RecordsDataController({
    loadDashboard: (date) => loadDashboard(deps.db, deps.now(), deps.tzOffsetMin(), date),
    listRecordDates: (today) => listRecordDates(deps.db, addDays(today, -400), today),
  });
}
