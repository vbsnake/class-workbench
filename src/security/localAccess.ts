import { db } from '../data/database';
import type { DeviceState } from '../domain/types';
import { createPinVerifier, verifyPin } from './crypto';
import { createId } from './id';

const LAST_DEVICE_KEY = 'class-workbench-last-device';
const LOCAL_USER_PREFIX = 'local-workspace-';

export function isLocalWorkspaceUser(userId: string) {
  return userId === 'local-demo-user' || userId.startsWith(LOCAL_USER_PREFIX);
}

async function storedDeviceId() {
  const setting = await db.settings.get(LAST_DEVICE_KEY);
  if (typeof setting?.value === 'string') return setting.value;
  const legacyId = localStorage.getItem(LAST_DEVICE_KEY);
  if (legacyId) {
    await db.settings.put({ key: LAST_DEVICE_KEY, value: legacyId });
    localStorage.removeItem(LAST_DEVICE_KEY);
  }
  return legacyId;
}

function platformName() {
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    ?? navigator.platform
    ?? 'Web';
  return `${platform} 浏览器`;
}

export async function initializeDevice(userId: string, deviceName?: string) {
  const storedId = await storedDeviceId();
  const existing = storedId ? await db.devices.get(storedId) : undefined;
  if (existing && existing.userId === userId && !existing.revokedAt) return existing;
  const timestamp = new Date().toISOString();
  const state: DeviceState = {
    id: createId(),
    userId,
    deviceName: deviceName || platformName(),
    platform: navigator.userAgent,
    firstLoginAt: timestamp,
    lastSyncAt: null,
    lastSyncCursor: 0,
    pinSalt: null,
    pinHash: null,
    offlineInitialized: isLocalWorkspaceUser(userId),
    revokedAt: null
  };
  await db.devices.add(state);
  await db.settings.put({ key: LAST_DEVICE_KEY, value: state.id });
  return state;
}

export async function initializeLocalWorkspace() {
  const existing = await currentDevice();
  if (existing && isLocalWorkspaceUser(existing.userId) && !existing.revokedAt) return existing;
  return initializeDevice(`${LOCAL_USER_PREFIX}${createId()}`, '本机工作台');
}

export async function currentDevice() {
  const id = await storedDeviceId();
  return id ? db.devices.get(id) : undefined;
}

export async function setLocalPin(pin: string) {
  const device = await currentDevice();
  if (!device) throw new Error('当前设备尚未初始化');
  const verifier = await createPinVerifier(pin);
  await db.devices.update(device.id, { pinSalt: verifier.salt, pinHash: verifier.hash });
}

export async function checkLocalPin(pin: string) {
  const device = await currentDevice();
  if (!device?.pinSalt || !device.pinHash) return false;
  return verifyPin(pin, device.pinSalt, device.pinHash);
}

export async function clearCurrentDevice() {
  const id = await storedDeviceId();
  if (!id) return;
  const device = await db.devices.get(id);
  if (device) {
    await db.transaction(
      'rw',
      db.records,
      db.outbox,
      db.conflicts,
      db.attachments,
      db.devices,
      async () => {
        await db.records.where('userId').equals(device.userId).delete();
        await db.outbox.where('userId').equals(device.userId).delete();
        await db.conflicts.where('userId').equals(device.userId).delete();
        await db.attachments.where('userId').equals(device.userId).delete();
        await db.devices.delete(device.id);
      }
    );
  }
  await db.settings.delete(LAST_DEVICE_KEY);
  localStorage.removeItem(LAST_DEVICE_KEY);
}
