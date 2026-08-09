import { useCallback, useEffect, useState } from 'react';
import { localRepository, repositoryEvents } from '../data/localRepository';
import type { EntityType, WorkbenchRecord } from '../domain/types';
import { useApp } from '../app/AppContext';

export function useRecords<T extends object>(entityType: EntityType, includeDeleted = false) {
  const { userId } = useApp();
  const [records, setRecords] = useState<WorkbenchRecord<T>[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const next = await localRepository.list(
      userId,
      entityType,
      { includeDeleted }
    );
    setRecords(next as unknown as WorkbenchRecord<T>[]);
    setLoading(false);
  }, [entityType, includeDeleted, userId]);

  useEffect(() => {
    void refresh();
    repositoryEvents.addEventListener('changed', refresh);
    return () => repositoryEvents.removeEventListener('changed', refresh);
  }, [refresh]);

  return { records, loading, refresh };
}

export function useClassRecords<T extends { classId?: string }>(entityType: EntityType, includeDeleted = false) {
  const { currentClassId } = useApp();
  const result = useRecords<T>(entityType, includeDeleted);
  return {
    ...result,
    records: result.records.filter((record) => record.data.classId === currentClassId)
  };
}
