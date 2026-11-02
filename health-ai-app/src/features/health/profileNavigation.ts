/** Wizard stays inside one health route, so returning never pushes another overview. */
export function initialProfileMode(onboarding: boolean, initialStep?: number): 'overview' | 'edit' {
  return !onboarding && initialStep === undefined ? 'overview' : 'edit';
}
export function confirmedProfileDestination(onboarding: boolean): 'home' | 'overview' {
  return onboarding ? 'home' : 'overview';
}
