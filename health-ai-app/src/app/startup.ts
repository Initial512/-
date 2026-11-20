/**
 * W1-13：首次使用判断（纯函数）。只有真正的新装才进 W1 欢迎页。
 * 覆盖安装的 0.1.3 用户只要有任何一样：餐食、Key、健康档案、看过引导，就直接回首页，不重新进入首次引导。
 * 档案读不出来（planning 为 null）时也回首页，不冒险把旧用户带进引导。
 */
export interface StartupFacts {
  planningReadable: boolean;
  hasProfile: boolean;
  onboardingSeen: boolean;
  mealCount: number;
  hasKey: boolean;
}

export function shouldShowWelcome(f: StartupFacts): boolean {
  return f.planningReadable && !f.hasProfile && !f.onboardingSeen && f.mealCount === 0 && !f.hasKey;
}

export function initialAppRoute(facts: StartupFacts, managed: boolean, newlyRegistered: boolean, cleared: boolean) {
  if (managed) {
    return newlyRegistered && facts.planningReadable && !facts.hasProfile
      ? { name: 'health', onboarding: true } as const
      : { name: 'home' } as const;
  }
  return { name: cleared || shouldShowWelcome(facts) ? 'welcome' : 'home' } as const;
}
