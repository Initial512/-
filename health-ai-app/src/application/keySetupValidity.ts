// Like the Key gate and single-test guard, this fences this process's one app credential.
// Recreating AppDeps / its SecureStore adapter must not revive an old validation.
let generation = 0;

export const keySetupGeneration = (): number => generation;

/** Fence deletion's start and finish inside the Key gate; partial storage failure also fails closed. */
export function invalidateKeySetups(): void {
  generation += 1;
}
