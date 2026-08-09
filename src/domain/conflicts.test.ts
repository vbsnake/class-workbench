import { describe, expect, it } from 'vitest';
import { deduplicateOperations, mergeRecordFields } from './conflicts';

describe('冲突检测和幂等', () => {
  it('自动合并两端修改的不同字段', () => {
    const result = mergeRecordFields(
      { name: '原名', seat: '1-1', note: '原备注' },
      { name: '本机名', seat: '1-1', note: '原备注' },
      { name: '原名', seat: '2-3', note: '原备注' },
      ['name', 'note']
    );
    expect(result.merged).toEqual({ name: '本机名', seat: '2-3', note: '原备注' });
    expect(result.conflictingFields).toEqual([]);
  });

  it('同一重要字段并发修改时保留冲突', () => {
    const result = mergeRecordFields(
      { name: '原名', note: '原备注' },
      { name: '本机名', note: '原备注' },
      { name: '云端名', note: '原备注' },
      ['name']
    );
    expect(result.conflictingFields).toEqual(['name']);
  });

  it('相同 operationId 只提交一次', () => {
    expect(deduplicateOperations([
      { operationId: 'same', value: 1 },
      { operationId: 'same', value: 1 },
      { operationId: 'new', value: 2 }
    ])).toHaveLength(2);
  });
});
