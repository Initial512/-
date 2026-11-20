import { createContext, useContext } from 'react';
import type { AccountUser } from './api.ts';
export type AccountEntryMode = 'login' | 'register' | 'account';
export const AccountContext = createContext<{
  open: (mode?: AccountEntryMode) => void;
  user: AccountUser | null;
  newlyRegistered?: boolean;
} | null>(null);
export const useAccountEntry = () => useContext(AccountContext);
