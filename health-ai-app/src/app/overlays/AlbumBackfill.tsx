import { memo, useMemo, useState } from 'react';
import { DatePickerSheet } from '../../features/records/DatePickerSheet.tsx';
import type { usePhotoCapture } from '../usePhotoCapture.ts';

type BackfillSheetProps = {
  visible: boolean;
  today: string;
  recordDates: string[];
  minSelectableDate: (day: string) => string;
  onClose: () => void;
  onConfirm: ReturnType<typeof usePhotoCapture>['actions']['confirmBackfill'];
};

const noop = () => undefined;

const AlbumBackfillSheet = memo(function AlbumBackfillSheet({
  visible, today, recordDates, minSelectableDate, onClose, onConfirm,
}: BackfillSheetProps) {
  const recordDatesSet = useMemo(() => new Set(recordDates), [recordDates]);
  return <DatePickerSheet visible={visible} resetOnOpen selected={today} today={today} recordDates={recordDatesSet}
    onClose={onClose} onPick={noop}
    backfill={{ minDate: minSelectableDate(today), onConfirm }} />;
}, (prev, next) => !prev.visible && !next.visible);

export function AlbumBackfill({ photo, today, recordDates, minSelectableDate }: {
  photo: ReturnType<typeof usePhotoCapture>;
  today: string | null;
  recordDates: string[];
  minSelectableDate: (day: string) => string;
}) {
  const { state: { albumBackfill }, actions: photoActions } = photo;
  const visible = !!albumBackfill;
  const [mounted, setMounted] = useState(Boolean(today && visible));
  if (today && visible && !mounted) setMounted(true);
  else if (!today && mounted) setMounted(false);
  if (!today || !mounted) return null;
  return <AlbumBackfillSheet visible={visible} today={today} recordDates={recordDates}
    minSelectableDate={minSelectableDate} onClose={photoActions.closeBackfill} onConfirm={photoActions.confirmBackfill} />;
}
