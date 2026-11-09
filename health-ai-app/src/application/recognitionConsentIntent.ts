/** One in-memory intent belongs to one opening of a fee confirmation dialog. */
export function createRecognitionConsentIntent() {
  let available = true;
  return {
    isAvailable: () => available,
    cancel: () => { available = false; },
    consume() {
      if (!available) return false;
      available = false;
      return true;
    },
  };
}

export type RecognitionConsentIntent = ReturnType<typeof createRecognitionConsentIntent>;
