import { createContext, useContext } from 'react';
import type { EngineState, SyncEngine } from '../sync/syncEngine';
import type { ClassData, WorkbenchRecord } from '../domain/types';

export interface DailyIntent {
  tab: 'leave' | 'discipline' | 'points' | 'finance';
  status?: 'all' | 'awaiting' | 'returned';
  token: number;
}

export interface AppContextValue {
  userId: string;
  email: string;
  deviceId: string;
  currentClassId: string;
  currentClass: WorkbenchRecord<ClassData> | null;
  classes: WorkbenchRecord<ClassData>[];
  selectClass: (classId: string) => Promise<void>;
  syncEngine: SyncEngine;
  syncState: EngineState;
  notify: (message: string, tone?: 'default' | 'error' | 'success') => void;
  dailyIntent: DailyIntent | null;
  openDaily: (tab?: DailyIntent['tab'], status?: DailyIntent['status']) => void;
  lock: () => void;
  logout: (clearLocal: boolean) => Promise<void>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('AppContext 不可用');
  return value;
}
