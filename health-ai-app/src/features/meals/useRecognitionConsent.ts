import { useEffect, useRef, useState } from 'react';
import { createRecognitionConsentIntent, type RecognitionConsentIntent } from '../../application/recognitionConsentIntent.ts';

export function useRecognitionConsent() {
  const active = useRef<RecognitionConsentIntent | null>(null);
  const [intent, setIntent] = useState<RecognitionConsentIntent | null>(null);
  useEffect(() => () => active.current?.cancel(), []);
  return {
    intent,
    open() {
      active.current?.cancel();
      active.current = createRecognitionConsentIntent();
      setIntent(active.current);
    },
    close() {
      active.current?.cancel();
      active.current = null;
      setIntent(null);
    },
  };
}
