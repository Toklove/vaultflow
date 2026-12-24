import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (opts: { title: string; description?: string; variant?: ToastVariant }) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    ({
      title,
      description,
      variant = 'info',
    }: {
      title: string;
      description?: string;
      variant?: ToastVariant;
    }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setItems((prev) => [...prev.slice(-4), { id, title, description, variant }]);
      window.setTimeout(() => remove(id), 3800);
    },
    [remove],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      toast,
      success: (title, description) => toast({ title, description, variant: 'success' }),
      error: (title, description) => toast({ title, description, variant: 'error' }),
      info: (title, description) => toast({ title, description, variant: 'info' }),
      warning: (title, description) => toast({ title, description, variant: 'warning' }),
    }),
    [toast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-5 bottom-5 z-50 flex w-full max-w-sm flex-col gap-2.5"
      >
        {items.map((item) => {
          const styles: Record<
            ToastVariant,
            { border: string; icon: React.ReactNode; titleColor: string }
          > = {
            success: {
              border: 'border-emerald-500/30',
              icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />,
              titleColor: 'text-emerald-200',
            },
            error: {
              border: 'border-rose-500/35',
              icon: <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />,
              titleColor: 'text-rose-200',
            },
            warning: {
              border: 'border-amber-500/35',
              icon: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />,
              titleColor: 'text-amber-200',
            },
            info: {
              border: 'border-cyan-500/30',
              icon: <Info className="h-4 w-4 shrink-0 text-cyan-400" />,
              titleColor: 'text-slate-100',
            },
          };
          const cfg = styles[item.variant];

          return (
            <div
              key={item.id}
              className={`pointer-events-auto flex items-start gap-3 rounded-xl border ${cfg.border} bg-[#161F30]/95 px-4 py-3 shadow-2xl shadow-black/50 backdrop-blur-md transition-all`}
            >
              <div className="mt-0.5">{cfg.icon}</div>
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-medium ${cfg.titleColor}`}>{item.title}</p>
                {item.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                    {item.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => remove(item.id)}
                className="rounded-md p-0.5 text-slate-500 transition hover:bg-white/5 hover:text-slate-300"
                aria-label="关闭通知"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

export default ToastProvider;
