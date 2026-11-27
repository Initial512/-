import { DatePickerSheet } from '../../features/records/DatePickerSheet.tsx';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

export function AlbumBackfill({ photo, today, recordDates, minSelectableDate }: {
  photo: ReturnType<typeof usePhotoCapture>;
  today: string | null;
  recordDates: string[];
  minSelectableDate: (day: string) => string;
}) {
  const { state: { albumBackfill }, actions: photoActions } = photo;
  return today ? <DatePickerSheet visible={!!albumBackfill} resetOnOpen selected={today} today={today} recordDates={new Set(recordDates)}
    onClose={photoActions.closeBackfill} onPick={() => undefined}
    backfill={{ minDate: minSelectableDate(today), onConfirm: photoActions.confirmBackfill }} /> : null;
}
