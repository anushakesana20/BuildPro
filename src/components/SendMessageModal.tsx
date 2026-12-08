import { useEffect, useRef } from 'react';
import { AlertCircle, Loader2, Send, X } from 'lucide-react';

/**
 * Centered message dialog. Fully controlled by SendMessageSection (which owns the draft, the request and the result), so the typed
 * text survives a failed send and the dialog only closes after the server has confirmed the message.
 * Keyboard: Escape closes (not while sending), Tab stays inside the dialog. Clicking the backdrop closes (not while sending).
 */
export default function SendMessageModal({ workerName, text, onTextChange, onSend, onClose, sending = false, error = null, fieldError = null,
  title = 'Send a Message', placeholder = 'Write your message here...', maxLength = 2000 }: {
  workerName: string; text: string; onTextChange: (v: string) => void; onSend: () => void; onClose: () => void;
  sending?: boolean; error?: string | null; fieldError?: string | null; title?: string; placeholder?: string; maxLength?: number;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    areaRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) { onClose(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const f = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button, textarea, [href], input, select, [tabindex]:not([tabindex="-1"])')).filter(el => !(el as HTMLButtonElement).disabled);
      if (f.length === 0) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sending, onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={e => { if (e.target === e.currentTarget && !sending) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="msg-modal-title" className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 px-6 pt-5">
          <div>
            <h2 id="msg-modal-title" className="text-lg font-semibold text-stone-900">{title}</h2>
            <p className="text-sm text-stone-500 mt-0.5">Worker: <span className="font-medium text-stone-700">{workerName}</span></p>
          </div>
          <button type="button" onClick={onClose} disabled={sending} aria-label="Close" className="p-1.5 -mr-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 disabled:opacity-40"><X className="w-5 h-5" /></button>
        </div>

        <form className="px-6 pb-6 pt-4" noValidate onSubmit={e => { e.preventDefault(); onSend(); }}>
          <label htmlFor="msg-body" className="sr-only">Message to {workerName}</label>
          <textarea id="msg-body" ref={areaRef} value={text} rows={6} disabled={sending} maxLength={maxLength + 500}
            onChange={e => onTextChange(e.target.value)} placeholder={placeholder} aria-invalid={!!fieldError} aria-describedby={fieldError ? 'msg-error' : undefined}
            className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-500 outline-none disabled:bg-stone-50 disabled:text-stone-400 resize-y" />
          <div className="flex items-center justify-between mt-1 text-xs text-stone-400">
            <span id="msg-error" role={fieldError ? 'alert' : undefined} className="text-red-600">{fieldError}</span>
            <span>{text.trim().length}/{maxLength}</span>
          </div>

          {error && <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{error}</div>}

          <div className="mt-5 flex justify-end gap-3">
            <button type="button" onClick={onClose} disabled={sending} className="px-4 py-2 rounded-lg text-sm font-medium border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={sending} className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-medium px-5 py-2 rounded-lg text-sm transition-colors">
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}{sending ? 'Sending…' : 'Send'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
