import { IconCloudOff, IconInbox } from '@tabler/icons-react';

export function EmptyState({ title, detail, action }: { title: string; detail: string; action?: React.ReactNode }) {
  return (
    <div className="empty-state">
      <IconInbox size={30} stroke={1.5} aria-hidden="true" />
      <strong>{title}</strong>
      <p>{detail}</p>
      {action}
    </div>
  );
}

export function LoadingRows({ count = 3 }: { count?: number }) {
  return (
    <div className="loading-rows" aria-label="正在加载">
      {Array.from({ length: count }, (_, index) => (
        <div className="skeleton-row" key={index} />
      ))}
    </div>
  );
}

export function OfflineBanner() {
  return (
    <div className="inline-notice">
      <IconCloudOff size={18} stroke={1.8} />
      当前离线，数据会先保存到本机。
    </div>
  );
}
