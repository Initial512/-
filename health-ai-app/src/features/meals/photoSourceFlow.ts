/** UI entry only: choosing a source never saves a meal or authorizes an AI request. */
export type PhotoSource = 'camera' | 'library';
export function createPhotoSourceController(publish: (visible: boolean) => void) {
  let visible = false;
  let selected: PhotoSource | null = null;
  let busy = false;
  return {
    open() { if (busy || visible || selected) return; visible = true; selected = null; publish(true); },
    hasSelection() { return selected !== null || busy; },
    cancel() { visible = false; selected = null; publish(false); },
    choose(source: PhotoSource) { if (!visible || busy) return; selected = source; visible = false; publish(false); },
    /** Called by an effect after the closed sheet has been committed, not from the option's press. */
    async flush(pick: (source: PhotoSource) => void | Promise<void>) {
      if (visible || busy || !selected) return;
      const source = selected; selected = null; busy = true;
      try { await pick(source); } finally { busy = false; }
    },
  };
}
export async function selectPhotoSource<T>(source: PhotoSource, ports: {
  requestCameraPermission(): Promise<boolean>;
  camera(): Promise<{ canceled: boolean; assets: T[] | null }>;
  library(): Promise<{ canceled: boolean; assets: T[] | null }>;
}): Promise<{ kind: 'selected'; asset: T } | { kind: 'denied' | 'cancelled' }> {
  if (source === 'camera' && !(await ports.requestCameraPermission())) return { kind: 'denied' };
  const result = source === 'camera' ? await ports.camera() : await ports.library();
  const asset = result.canceled ? undefined : result.assets?.[0];
  return asset ? { kind: 'selected', asset } : { kind: 'cancelled' };
}
