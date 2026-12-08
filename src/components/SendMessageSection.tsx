import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MessageSquare } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { sendWorkerMessage, validateMessage } from '@/lib/messaging';
import SendMessageModal from '@/components/SendMessageModal';

export const MSG_SENT = 'Message sent successfully!';
export const MSG_UNAVAILABLE = 'Messaging is not available for this profile.';

/**
 * "Send a Message" section at the bottom of the worker profile page. The "Send Message" button opens a centered dialog.
 * The dialog closes and "Message sent successfully!" appears ONLY after the server's response confirms the message was stored
 * (the messaging RPC returns the new message id). On any failure the dialog stays open with the typed text and a clear error.
 * Signed-out visitors are sent to the existing sign-in page with the draft kept; they return to the profile with the dialog re-opened.
 */
export default function SendMessageSection({ labourId, workerName, canMessage }: { labourId: string; workerName: string; canMessage: boolean }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const draftKey = `buildpro:message-draft:${labourId}`;
  const resumeKey = `buildpro:message-resume:${labourId}`;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(() => { try { return sessionStorage.getItem(draftKey) ?? ''; } catch { return ''; } });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => { try { if (text) sessionStorage.setItem(draftKey, text); else sessionStorage.removeItem(draftKey); } catch { /* storage unavailable */ } }, [text, draftKey]);

  // coming back from sign-in: re-open the dialog with the saved draft
  useEffect(() => {
    if (!session || !canMessage) return;
    try { if (sessionStorage.getItem(resumeKey)) { sessionStorage.removeItem(resumeKey); setOpen(true); } } catch { /* storage unavailable */ }
  }, [session, canMessage, resumeKey]);

  useEffect(() => { if (wasOpen.current && !open) trigger.current?.focus(); wasOpen.current = open; }, [open]);

  const close = useCallback(() => { if (!inFlight.current) { setOpen(false); setError(null); setFieldError(null); } }, []);

  const send = async () => {
    if (inFlight.current || !canMessage) return;              // no repeated submissions
    const v = validateMessage(text);
    if (!v.ok) { setFieldError(v.error); setError(null); return; }
    setFieldError(null); setError(null);
    if (!session) {
      try { sessionStorage.setItem(resumeKey, '1'); } catch { /* storage unavailable */ }
      navigate('/login', { state: { from: location.pathname + location.search } });   // existing sign-in flow; draft is kept
      return;
    }
    inFlight.current = true; setSending(true);
    try {
      const r = await sendWorkerMessage(supabase, labourId, v.value);   // resolves only with the server's confirmation (new message id)
      setText(''); setOpen(false);
      // only reached after the server confirmed the message was stored: go to the conversation, which shows the success notice
      navigate(`/messages?c=${r.conversation_id}`, { state: { notice: MSG_SENT } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Your message could not be sent. Please try again.');   // dialog stays open, text kept
    } finally { inFlight.current = false; setSending(false); }
  };

  return (
    <section aria-labelledby="send-message-h" className="bg-white rounded-xl border border-stone-200 p-6">
      <h2 id="send-message-h" className="text-xl font-semibold text-stone-900 mb-1">Send a Message</h2>
      <p className="text-sm text-stone-500 mb-4">Contact {workerName} privately through BuildPro.</p>
      <button ref={trigger} type="button" disabled={!canMessage} onClick={() => { setError(null); setFieldError(null); setOpen(true); }}
        className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium px-5 py-2.5 rounded-lg text-sm transition-colors">
        <MessageSquare className="w-4 h-4" />Send Message
      </button>
      {!canMessage && <p className="mt-3 text-sm text-stone-500">{MSG_UNAVAILABLE}</p>}

      {open && canMessage && (
        <SendMessageModal workerName={workerName} text={text} sending={sending} error={error} fieldError={fieldError} onClose={close} onSend={send}
          onTextChange={v => { setText(v); if (fieldError) setFieldError(null); if (error) setError(null); }} />
      )}
    </section>
  );
}
