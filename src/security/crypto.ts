const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array) {
  let binary = '';
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary);
}

function fromBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function deriveKey(secret: string, salt: Uint8Array, usage: KeyUsage[]) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, [
    'deriveKey'
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 210_000, salt: salt as BufferSource },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export async function createPinVerifier(pin: string) {
  if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN 必须为 4 至 8 位数字');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const material = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, [
    'deriveBits'
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 210_000, salt },
    material,
    256
  );
  return { salt: toBase64(salt), hash: toBase64(new Uint8Array(bits)) };
}

export async function verifyPin(pin: string, saltBase64: string, expectedBase64: string) {
  const salt = fromBase64(saltBase64);
  const material = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, [
    'deriveBits'
  ]);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', iterations: 210_000, salt },
      material,
      256
    )
  );
  const expected = fromBase64(expectedBase64);
  if (bits.length !== expected.length) return false;
  let mismatch = 0;
  for (let index = 0; index < bits.length; index += 1) mismatch |= bits[index] ^ expected[index];
  return mismatch === 0;
}

export async function encryptBytes(bytes: Uint8Array, password: string) {
  if (password.length < 8) throw new Error('备份密码至少需要 8 位');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ['encrypt']);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes as BufferSource)
  );
  const header = encoder.encode('CWBK1');
  const result = new Uint8Array(header.length + salt.length + iv.length + cipher.length);
  result.set(header, 0);
  result.set(salt, header.length);
  result.set(iv, header.length + salt.length);
  result.set(cipher, header.length + salt.length + iv.length);
  return result;
}

export async function decryptBytes(bytes: Uint8Array, password: string) {
  const signature = new TextDecoder().decode(bytes.slice(0, 5));
  if (signature !== 'CWBK1') throw new Error('不是受支持的班级工作台备份文件');
  const salt = bytes.slice(5, 21);
  const iv = bytes.slice(21, 33);
  const cipher = bytes.slice(33);
  const key = await deriveKey(password, salt, ['decrypt']);
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher as BufferSource)
    );
  } catch {
    throw new Error('备份密码错误或文件已损坏');
  }
}

export async function sha256(blob: Blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function bytesToBase64(bytes: Uint8Array) {
  return toBase64(bytes);
}

export function base64ToBytes(value: string) {
  return fromBase64(value);
}
