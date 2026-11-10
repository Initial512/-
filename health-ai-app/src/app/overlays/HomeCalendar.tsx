import { resolveHomeDate } from '../../features/dashboard/homeDate.ts';
import { DatePickerSheet } from '../../features/records/DatePickerSheet.tsx';
import type { useLocalSnapshot } from '../useLocalSnapshot.ts';

export function HomeCalendar({ home, today, homeRecordDates, selectHomeDate }: {
  home: ReturnType<typeof useLocalSnapshot>['home'];
  today: string | null;
  homeRecordDates: string[];
  selectHomeDate: (date: string) => void;
}) {
  const { date: homeDate, calendar: homeCalendar, setCalendar: setHomeCalendar } = home;
  return homeCalendar && today ? <DatePickerSheet visible selected={resolveHomeDate(homeDate, today)} today={today}
    recordDates={new Set(homeRecordDates)}
    onClose={() => setHomeCalendar(false)} onPick={selectHomeDate} /> : null;
}
