import { describe, expect, it } from 'vitest';
import { createId } from './id';

describe('本地记录 ID', () => {
  it('安全来源优先使用浏览器 randomUUID', () => {
    expect(createId({ randomUUID: () => 'browser-id', getRandomValues: (array) => array })).toBe('browser-id');
  });

  it('局域网 HTTP 没有 randomUUID 时用 getRandomValues 生成 UUID v4', () => {
    const id = createId({
      getRandomValues: (array) => {
        const bytes = array as Uint8Array;
        bytes.forEach((_, index) => { bytes[index] = index; });
        return array;
      }
    });
    expect(id).toBe('00010203-0405-4607-8809-0a0b0c0d0e0f');
  });
});
