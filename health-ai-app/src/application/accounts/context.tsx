import { createContext, useContext } from 'react';
import type { AccountUser } from './api.ts';
export const AccountContext = createContext<{ open: () => void; logout?: () => Promise<void>; handleBack?: () => boolean; user: AccountUser | null } | null>(null);
export const useAccountEntry = () => useContext(AccountContext);
