import { useEffect } from 'react';
import { CheckCircle2, X } from 'lucide-react';

/** Small bottom-centre confirmation. Shown only by callers after a real, confirmed result; dismisses itself after a few seconds. */
export default function Toast({ message, children, onDismiss, durationMs = 6000 }: { message: string; children?: React.ReactNode; onDismiss: () => void; durationMs?: number }) {
  useEffect(() => {
    const t = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(t);
  }, [onDismiss, durationMs]);
  return (
    <div className="fixed bottom-6 inset-x-0 z-[60] flex justify-center px-4 pointer-events-none">
      <div role="status" aria-live="polite" className="pointer-events-auto flex items-center gap-3 rounded-xl bg-stone-900 text-white shadow-xl px-4 py-3 text-sm max-w-md">
        <CheckCircle2 className="w-5 h-5 text-green-400 shrink-0" />
        <span className="font-medium">{message}</span>
        {children}
        <button type="button" onClick={onDismiss} aria-label="Dismiss notification" className="ml-1 text-stone-400 hover:text-white"><X className="w-4 h-4" /></button>
      </div>
    </div>
  );
}
