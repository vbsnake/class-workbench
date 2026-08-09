import { describe, expect, it } from 'vitest';
import { createPinVerifier, decryptBytes, encryptBytes, verifyPin } from './crypto';

describe('PIN 与备份加密', () => {
  it('PIN 不保存明文并可进行常量时间式比较', async () => {
    const verifier = await createPinVerifier('2580');
    expect(verifier.hash).not.toContain('2580');
    expect(await verifyPin('2580', verifier.salt, verifier.hash)).toBe(true);
    expect(await verifyPin('2581', verifier.salt, verifier.hash)).toBe(false);
  });

  it('AES-GCM 可解密正确密码并拒绝错误密码', async () => {
    const source = new TextEncoder().encode('班级工作台完整备份');
    const encrypted = await encryptBytes(source, 'safe-pass-2026');
    expect(encrypted).not.toEqual(source);
    expect(new TextDecoder().decode(await decryptBytes(encrypted, 'safe-pass-2026'))).toBe('班级工作台完整备份');
    await expect(decryptBytes(encrypted, 'wrong-pass')).rejects.toThrow('密码错误');
  });
});
