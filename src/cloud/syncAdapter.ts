import type { AttachmentRecord, DeviceState, OutboxOperation, WorkbenchRecord } from '../domain/types';

export interface CloudDevice {
  id: string;
  name: string;
  platform: string;
  firstLoginAt: string;
  lastSyncAt: string | null;
  revokedAt: string | null;
}

export interface AppliedOperation {
  operationId: string;
  entityId: string;
  version: number;
  updatedAt: string;
}

export interface RemoteConflict {
  operationId: string;
  localRecord: WorkbenchRecord;
  remoteRecord: WorkbenchRecord;
}

export interface PushResult {
  applied: AppliedOperation[];
  conflicts: RemoteConflict[];
}

export interface PullResult {
  cursor: number;
  changes: WorkbenchRecord[];
}

export interface SyncAdapter {
  push(operations: OutboxOperation[]): Promise<PushResult>;
  pull(afterCursor: number): Promise<PullResult>;
  pullAttachments(): Promise<AttachmentRecord[]>;
  registerDevice(device: DeviceState): Promise<void>;
  listDevices(): Promise<CloudDevice[]>;
  revokeDevice(deviceId: string): Promise<void>;
  uploadAttachment(attachment: AttachmentRecord): Promise<string>;
  downloadAttachment(remotePath: string): Promise<Blob>;
  subscribe(userId: string, notify: () => void): () => void;
}
