import { memo, useCallback, useMemo } from 'react';
import { resolveHomeDate } from '../../features/dashboard/homeDate.ts';
import { DatePickerSheet } from '../../features/records/DatePickerSheet.tsx';
import type { useLocalSnapshot } from '../useLocalSnapshot.ts';

export const HomeCalendar = memo(function HomeCalendar({ home, today, homeRecordDates, selectHomeDate }: {
  home: ReturnType<typeof useLocalSnapshot>['home'];
  today: string | null;
  homeRecordDates: string[];
  selectHomeDate: (date: string) => void;
}) {
  const { date: homeDate, calendar: homeCalendar, setCalendar: setHomeCalendar } = home;
  const recordDatesSet = useMemo(() => new Set(homeRecordDates), [homeRecordDates]);
  const handleClose = useCallback(() => setHomeCalendar(false), [setHomeCalendar]);
  return today ? <DatePickerSheet visible={homeCalendar} resetOnOpen selected={resolveHomeDate(homeDate, today)} today={today}
    recordDates={recordDatesSet}
    onClose={handleClose} onPick={selectHomeDate} /> : null;
});
