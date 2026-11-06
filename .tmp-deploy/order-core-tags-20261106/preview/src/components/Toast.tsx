import { createContext, useCallback, useContext, useState } from 'react';

type ToastType = 'success' | 'error' | 'warning' | 'info';

interface Toast {
  id: number;
  type: ToastType;
  message: string;
  duration?: number;
}

interface ToastContextValue {
  toasts: Toast[];
  showToast: (type: ToastType, message: string, duration?: number) => void;
  removeToast: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let toastId = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((type: ToastType, message: string, duration = 4000) => {
    const id = ++toastId;
    setToasts((prev) => [...prev, { id, type, message, duration }]);

    if (duration > 0) {
      setTimeout(() => {
        setToasts((prev) => prev.filter((toast) => toast.id !== id));
      }, duration);
    }
  }, []);

  const removeToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, showToast, removeToast }}>
      {children}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}

function ToastContainer({ toasts, onRemove }: { toasts: Toast[]; onRemove: (id: number) => void }) {
  if (toasts.length === 0) return null;

  const getIcon = (type: ToastType) => {
    switch (type) {
      case 'success':
        return '✓';
      case 'error':
        return '✕';
      case 'warning':
        return '!';
      case 'info':
      default:
        return 'i';
    }
  };

  const getClassName = (type: ToastType) => {
    switch (type) {
      case 'success':
        return 'elite-toast-success';
      case 'error':
        return 'elite-toast-error';
      case 'warning':
        return 'elite-toast-warning';
      case 'info':
      default:
        return 'elite-toast-info';
    }
  };

  return (
    <div className="elite-toast-container">
      {toasts.map((toast) => (
        <div key={toast.id} className={getClassName(toast.type)} onClick={() => onRemove(toast.id)} style={{ cursor: 'pointer' }}>
          <span className="text-lg">{getIcon(toast.type)}</span>
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}

export function Spinner({ size = 'md', className = '' }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const sizeClass = size === 'sm' ? 'elite-spinner-sm' : size === 'lg' ? 'elite-spinner-lg' : '';
  return <div className={`elite-spinner ${sizeClass} ${className}`} />;
}

export function Skeleton({ width = '100%', height = '1rem', className = '' }: { width?: string; height?: string; className?: string }) {
  return <div className={`elite-skeleton ${className}`} style={{ width, height }} />;
}

export function ProgressBar({ className = '' }: { className?: string }) {
  return (
    <div className={`elite-progress ${className}`}>
      <div className="elite-progress-bar" />
    </div>
  );
}

export function EmptyState({
  icon = '•',
  title = '暂无数据',
  description = '当前没有可显示的内容',
  action,
  actionLabel,
}: {
  icon?: string;
  title?: string;
  description?: string;
  action?: () => void;
  actionLabel?: string;
}) {
  return (
    <div className="elite-empty-state">
      <div className="elite-empty-state-icon">{icon}</div>
      <h3 className="elite-empty-state-title">{title}</h3>
      <p className="elite-empty-state-desc">{description}</p>
      {action && actionLabel ? (
        <button onClick={action} className="btn-elite-primary mt-6">
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export default ToastProvider;
