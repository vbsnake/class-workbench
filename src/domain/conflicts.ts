export interface MergeResult<T extends Record<string, unknown>> {
  merged: T;
  conflictingFields: string[];
}

export function mergeRecordFields<T extends Record<string, unknown>>(
  base: T,
  local: T,
  remote: T,
  protectedFields: string[] = []
): MergeResult<T> {
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  const merged = { ...remote } as T;
  const conflictingFields: string[] = [];
  for (const key of keys) {
    const baseValue = JSON.stringify(base[key]);
    const localValue = JSON.stringify(local[key]);
    const remoteValue = JSON.stringify(remote[key]);
    const localChanged = localValue !== baseValue;
    const remoteChanged = remoteValue !== baseValue;
    if (localChanged && !remoteChanged) merged[key as keyof T] = local[key as keyof T];
    if (localChanged && remoteChanged && localValue !== remoteValue) {
      if (protectedFields.includes(key) || typeof local[key] === 'object' || typeof local[key] === 'string') {
        conflictingFields.push(key);
      }
    }
  }
  return { merged, conflictingFields };
}

export function deduplicateOperations<T extends { operationId: string }>(operations: T[]) {
  const seen = new Set<string>();
  return operations.filter((operation) => {
    if (seen.has(operation.operationId)) return false;
    seen.add(operation.operationId);
    return true;
  });
}
