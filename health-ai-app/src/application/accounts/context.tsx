import { createContext, useContext } from 'react';
import type { AccountUser } from './api.ts';
import type { AccountState } from './session.ts';
export type AccountEntryMode = 'login' | 'register' | 'account';
export const AccountContext = createContext<{
  open: (mode?: AccountEntryMode) => void;
  signOut?: () => Promise<void>;
  user: AccountUser | null;
  phase?: AccountState['phase'];
  appVisible?: boolean;
  profileSetupRequired?: boolean;
  markProfileSetupHandled?: () => void;
  markProfileSetupCompleted?: () => void;
} | null>(null);
export const useAccountEntry = () => useContext(AccountContext);
