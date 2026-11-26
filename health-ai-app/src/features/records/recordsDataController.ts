import type { DashboardData } from '../../domain/dashboard/dashboard.ts';
import type { RecordsDataSource } from '../../application/recordsData.ts';

export interface RecordsDataState {
  date: string | null;
  data: DashboardData | null;
  loading: boolean;
  error: boolean;
  dates: string[];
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

type DashboardFlight = { date: string; dirty: boolean; work: Promise<void> };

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
  private dashboardFlight: DashboardFlight | null = null;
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
        this.dashboardFlight = null;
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
  readonly refreshData = (): Promise<void> => {
    const { enabled, date } = this.context;
    if (this.disposed || !enabled || !date) return Promise.resolve();
    const existing = this.dashboardFlight;
    if (existing?.date === date) {
      existing.dirty = true;
      return existing.work;
    }
    const flight: DashboardFlight = { date, dirty: false, work: Promise.resolve() };
    this.dashboardFlight = flight;
    flight.work = Promise.resolve().then(() => this.runDashboardFlight(flight));
    return flight.work;
  };

  private async runDashboardFlight(flight: DashboardFlight): Promise<void> {
    try {
      do {
        flight.dirty = false;
        const { date } = flight;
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
      } while (flight.dirty && !this.disposed && this.context.enabled && this.context.date === flight.date);
    } finally {
      if (this.dashboardFlight === flight) this.dashboardFlight = null;
    }
  }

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
    this.context = { enabled: false, date: null, today: null };
    this.dashboardGeneration += 1;
    this.datesGeneration += 1;
    this.dashboardFlight = null;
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
