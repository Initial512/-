/** Release Metro replacement. Synthetic credentials are never stored by this build. */
export class SyntheticAccountBackend {
  constructor() { throw new Error('Account API configuration is required'); }
}
