import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import SendMessageModal from '@/components/SendMessageModal';
import Toast from '@/components/Toast';

export const DEMO_SUCCESS = 'Message submitted successfully!';
const MAX_LENGTH = 2000;

/**
 * FRONTEND-ONLY DEMO of "Send Message" on a worker profile.
 * Nothing is sent, stored or looked up: no Supabase client, no messaging RPCs, no sign-in, no worker-account checks, no sessionStorage.
 * It works for every profile. The only logic is: the message must not be empty, then the dialog closes and a confirmation appears.
 * (The real, database-backed flow is still in SendMessageSection.tsx; swap the import in LabourProfile.tsx to restore it.)
 */
export default function DemoMessageSection({ workerName }: { workerName: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => { if (wasOpen.current && !open) trigger.current?.focus(); wasOpen.current = open; }, [open]);
  const dismissToast = useCallback(() => setDone(false), []);
  const close = useCallback(() => { setOpen(false); setFieldError(null); }, []);

  const send = () => {
    const value = text.trim();
    if (!value) { setFieldError('Please type a message before sending.'); return; }
    if (value.length > MAX_LENGTH) { setFieldError(`Your message is too long. Please keep it under ${MAX_LENGTH.toLocaleString('en-IN')} characters.`); return; }
    setText(''); setFieldError(null); setOpen(false); setDone(true);   // demo only: the message is discarded
  };

  return (
    <section aria-labelledby="send-message-h" className="bg-white rounded-xl border border-stone-200 p-6">
      <h2 id="send-message-h" className="text-xl font-semibold text-stone-900 mb-1">Send a Message</h2>
      <p className="text-sm text-stone-500 mb-4">Write a message to {workerName}.</p>
      <button ref={trigger} type="button" onClick={() => { setFieldError(null); setDone(false); setOpen(true); }}
        className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-700 text-white font-medium px-5 py-2.5 rounded-lg text-sm transition-colors">
        <MessageSquare className="w-4 h-4" />Send Message
      </button>

      {open && (
        <SendMessageModal title="Send Message" placeholder="Type your message..." maxLength={MAX_LENGTH} workerName={workerName} text={text} fieldError={fieldError}
          onClose={close} onSend={send} onTextChange={v => { setText(v); if (fieldError) setFieldError(null); }} />
      )}
      {done && <Toast message={DEMO_SUCCESS} onDismiss={dismissToast} />}
    </section>
  );
}
