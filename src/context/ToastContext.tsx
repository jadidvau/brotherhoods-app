import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

interface ToastContextValue {
  showToast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

let counter = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = React.useRef<Map<number, number>>(new Map());
  const recentRef = React.useRef<Map<string, number>>(new Map());

  const scheduleDismiss = useCallback((id: number) => {
    const existing = timersRef.current.get(id);
    if (existing) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
      timersRef.current.delete(id);
    }, 3400);
    timersRef.current.set(id, timer);
  }, []);

  const showToast = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      const normalized = message.trim();
      if (!normalized) return;
      const key = `${kind}::${normalized}`;
      const now = Date.now();
      const lastShown = recentRef.current.get(key) ?? 0;

      // Prevent rapid duplicate stacks of the exact same message
      if (now - lastShown < 2500) {
        return;
      }
      recentRef.current.set(key, now);

      setToasts((prev) => {
        const existingItem = prev.find((item) => item.kind === kind && item.message === normalized);
        if (existingItem) {
          scheduleDismiss(existingItem.id);
          return prev;
        }
        const id = counter++;
        scheduleDismiss(id);
        return [...prev.slice(-2), { id, message: normalized, kind }];
      });
    },
    [scheduleDismiss]
  );

  const dismiss = (id: number) => {
    const existing = timersRef.current.get(id);
    if (existing) {
      window.clearTimeout(existing);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-[440px] flex flex-col gap-2 pointer-events-none">
        {toasts.map((toast) => {
          const Icon =
            toast.kind === 'success' ? CheckCircle2 : toast.kind === 'error' ? AlertCircle : Info;
          const colors =
            toast.kind === 'success'
              ? 'bg-emerald-900 text-white border-emerald-700'
              : toast.kind === 'error'
              ? 'bg-red-900 text-white border-red-700'
              : 'bg-slate-900 text-white border-slate-700';
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-lg text-sm font-medium animate-fade-up ${colors}`}
            >
              <Icon className="w-4 h-4 shrink-0 text-amber-300" />
              <span className="flex-1 leading-snug">{toast.message}</span>
              <button
                onClick={() => dismiss(toast.id)}
                className="p-1 -mr-1 rounded-lg hover:bg-white/10 transition-colors"
                aria-label="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
