/** 只负责系统事件，不参与本机读取；领取时仍须逐项核对授权。 */
export function createQueueTriggers(schedule: (trigger: string) => Promise<void>, initialAppState: string) {
  let backgrounded = initialAppState === 'background';
  let online: boolean | null = null;
  return {
    start: () => schedule('app_start'),
    appState(next: string): Promise<void> {
      const resume = backgrounded && next === 'active';
      if (next === 'background') backgrounded = true;
      else if (next === 'active') backgrounded = false;
      return resume ? schedule('app_resume') : Promise.resolve();
    },
    network(next: boolean): Promise<void> {
      const restored = online === false && next;
      online = next;
      return restored ? schedule('network_restored') : Promise.resolve();
    },
  };
}
