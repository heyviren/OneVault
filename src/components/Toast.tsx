import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

interface Action {
  label: string;
  run: () => void;
}
interface ToastApi {
  show: (message: string, action?: Action) => void;
}

const ToastContext = createContext<ToastApi>({ show: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const [action, setAction] = useState<Action>();
  const timer = useRef<number>(undefined);

  const show = useCallback((m: string, a?: Action) => {
    setMessage(m);
    setAction(a);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(null), a ? 6000 : 2400);
  }, []);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div className={`toast ${message ? 'toast--visible' : ''}`} role="status" aria-live="polite">
        {message}
        {message && action && <button className="toast__action" onClick={() => { setMessage(null); action.run(); }}>{action.label}</button>}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
