import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, Inbox, Loader2, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import type { MessageStatus, WorkerConversation, WorkerMessage } from '@/types';
import { MAX_MESSAGE_LENGTH, MESSAGING_MIGRATION, fetchConversationMessages, isMessagingSetupError, listMyConversations, markConversationRead, markMessagesDelivered, replyInConversation, validateMessage } from '@/lib/messaging';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const STATUS_LABEL: Record<MessageStatus, string> = { submitted: 'Submitted', delivered: 'Delivered', read: 'Read' };
type ListState = 'loading' | 'ready' | 'error' | 'setup';
type ThreadState = 'idle' | 'loading' | 'ready' | 'error';

/** Inbox + conversation view for everyone: customers see their threads with workers, registered workers see messages sent to them. */
export default function Messages() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const arrivalNotice = (location.state as { notice?: string } | null)?.notice ?? '';
  const selectedId = params.get('c');
  const [convs, setConvs] = useState<WorkerConversation[]>([]);
  const [listState, setListState] = useState<ListState>('loading');
  const [listError, setListError] = useState('');
  const [messages, setMessages] = useState<WorkerMessage[]>([]);
  const [threadState, setThreadState] = useState<ThreadState>('idle');
  const [threadError, setThreadError] = useState('');
  const [reply, setReply] = useState('');
  const [replyError, setReplyError] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const setup = listState === 'setup';
  const [arrival, setArrival] = useState(arrivalNotice);
  useEffect(() => { if (!arrival) return; const t = window.setTimeout(() => setArrival(''), 6000); return () => window.clearTimeout(t); }, [arrival]);

  const loadList = useCallback(async () => {
    try {
      // loading the inbox is what makes received messages "delivered"; a failure here must not hide the inbox
      await markMessagesDelivered(supabase).catch(e => { if (isMessagingSetupError(e)) throw e; });
      setConvs(await listMyConversations(supabase)); setListState('ready'); setListError('');
    } catch (e) {
      if (isMessagingSetupError(e)) { setListState('setup'); setListError(e.message); return; }
      setListError(e instanceof Error ? e.message : 'Could not load your messages.'); setListState(s => (s === 'loading' ? 'error' : s));
    }
  }, []);
  useEffect(() => {
    loadList();
    const t = window.setInterval(() => { if (!setup) loadList(); }, 30_000);   // periodic refresh (polling, not real-time push); stops when setup is missing
    return () => window.clearInterval(t);
  }, [loadList, setup]);

  const loadThread = useCallback(async (id: string) => {
    setThreadState('loading');
    try {
      setMessages(await fetchConversationMessages(supabase, id)); setThreadError(''); setThreadState('ready');
      await markConversationRead(supabase, id).catch(() => undefined);
      setConvs(await listMyConversations(supabase));
    } catch (e) {
      if (isMessagingSetupError(e)) { setListState('setup'); setListError(e.message); setThreadState('idle'); return; }
      setThreadError(e instanceof Error ? e.message : 'Could not load this conversation.'); setThreadState('error');
    }
  }, []);
  useEffect(() => { setReply(''); setReplyError(''); setNotice(''); setMessages([]); setThreadState('idle'); if (selectedId && !setup) loadThread(selectedId); }, [selectedId, loadThread, setup]);
  useEffect(() => { if (!notice) return; const t = window.setTimeout(() => setNotice(''), 5000); return () => window.clearTimeout(t); }, [notice]);

  const current = convs.find(c => c.conversation_id === selectedId) ?? null;
  // an id in the address bar that is not one of MY conversations (someone else's, deleted, or mistyped): the database returns nothing for it
  const notAccessible = !!selectedId && listState === 'ready' && !current && threadState !== 'loading';

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlight.current || !selectedId) return;
    const v = validateMessage(reply);
    if (!v.ok) { setReplyError(v.error); return; }
    inFlight.current = true; setSending(true); setReplyError(''); setNotice('');
    try { await replyInConversation(supabase, selectedId, v.value); }
    catch (err) { setReplyError(err instanceof Error ? err.message : 'Your reply could not be sent.'); return; }   // nothing was saved: no success text; the draft stays
    finally { inFlight.current = false; setSending(false); }
    setReply(''); setNotice('Reply sent.');           // reached only after the server confirmed the message was stored
    await loadThread(selectedId);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <h1 className="text-3xl font-bold text-stone-900 mb-6">Messages</h1>
      {arrival && <div role="status" className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800 flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{arrival}</div>}
      {setup && (
        <div role="alert" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="w-4 h-4" />Messaging is not set up on this server yet</p>
          <p className="mt-1">{listError}</p>
          <p className="mt-1 text-xs">For the administrator: run <code>{MESSAGING_MIGRATION}</code> in the Supabase SQL editor, then reload this page. Steps are in <code>docs/MESSAGES_SETUP.md</code>. Nothing you typed was lost or sent.</p>
          <button type="button" onClick={() => { setListState('loading'); loadList(); }} className="mt-2 underline text-xs">Check again</button>
        </div>
      )}
      {listState === 'error' && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{listError} <button onClick={loadList} className="underline">Try again</button></div>}
      {listState === 'ready' && listError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">Could not refresh your messages: {listError} <button onClick={loadList} className="underline">Try again</button></div>}
      <div className="grid md:grid-cols-[320px_1fr] gap-5">
        <aside className={`bg-white rounded-xl border border-stone-200 overflow-hidden ${selectedId ? 'hidden md:block' : ''}`} aria-label="Conversations">
          {listState === 'loading' ? <p role="status" className="p-6 text-sm text-stone-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading messages...</p>
            : setup || listState === 'error' ? <p className="p-6 text-sm text-stone-500">Your conversations cannot be shown right now.</p>
            : convs.length === 0 ? (
              <div className="p-8 text-center text-stone-500"><Inbox className="w-8 h-8 mx-auto mb-2 text-stone-300" /><p className="text-sm font-medium text-stone-700">No conversations yet</p>
                <p className="text-sm mt-1">To contact a registered worker, open their profile in the Labour Directory and choose Send Message. If you are a worker, customers’ messages to you will appear here.</p>
                <Link to="/labour" className="inline-block mt-3 text-amber-600 text-sm font-medium">Browse the Labour Directory</Link></div>
            ) : (
              <ul className="divide-y divide-stone-100">
                {convs.map(c => (
                  <li key={c.conversation_id}>
                    <button type="button" onClick={() => setParams({ c: c.conversation_id })} aria-current={c.conversation_id === selectedId}
                      className={`w-full text-left px-4 py-3 hover:bg-stone-50 ${c.conversation_id === selectedId ? 'bg-amber-50' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`truncate ${c.unread_count > 0 ? 'font-semibold text-stone-900' : 'font-medium text-stone-800'}`}>{c.other_name}</span>
                        {c.unread_count > 0 && <span aria-label={`${c.unread_count} unread`} className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-amber-600 text-white text-xs flex items-center justify-center">{c.unread_count}</span>}
                      </div>
                      <div className="text-xs text-stone-500">{c.my_role === 'customer' ? (c.trade ? `${c.trade} · worker` : 'Worker') : 'Customer'}</div>
                      <p className="text-sm text-stone-500 truncate">{c.last_sender_is_me ? 'You: ' : ''}{c.last_message}</p>
                      <p className="text-xs text-stone-400 mt-0.5">{when(c.last_message_at)}</p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </aside>

        <section className={`bg-white rounded-xl border border-stone-200 flex flex-col min-h-[420px] ${selectedId ? '' : 'hidden md:flex'}`} aria-label="Conversation">
          {!selectedId ? <div className="m-auto text-sm text-stone-400 p-8">Select a conversation to read it.</div>
            : notAccessible ? (
              <div role="alert" className="m-auto p-8 text-center text-sm text-stone-600">
                <p>This conversation was not found, or you do not have access to it.</p>
                <button type="button" onClick={() => setParams({})} className="mt-2 text-amber-600 font-medium">Back to your conversations</button>
              </div>
            ) : (
            <>
              <div className="flex items-center gap-3 px-4 py-3 border-b border-stone-100">
                <button type="button" onClick={() => setParams({})} className="md:hidden p-1 text-stone-500" aria-label="Back to conversations"><ArrowLeft className="w-5 h-5" /></button>
                <div><div className="font-semibold text-stone-900">{current?.other_name ?? 'Conversation'}</div>{current && <div className="text-xs text-stone-500">{current.my_role === 'customer' ? (current.trade ? `${current.trade} · worker` : 'Worker') : 'Customer'}</div>}</div>
              </div>
              {threadState === 'loading' && messages.length === 0 && <p role="status" className="m-4 text-sm text-stone-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading conversation...</p>}
              {threadState === 'error' && <div role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{threadError} <button type="button" onClick={() => loadThread(selectedId)} className="underline">Try again</button></div>}
              {threadState === 'ready' && messages.length === 0 && <p className="m-4 text-sm text-stone-500">There are no messages in this conversation yet.</p>}
              <ol className="flex-1 overflow-y-auto p-4 space-y-3" aria-label="Messages">
                {messages.map(m => {
                  const mine = m.sender_id === user?.id;
                  return (
                    <li key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[80%] rounded-2xl px-4 py-2 ${mine ? 'bg-amber-600 text-white' : 'bg-stone-100 text-stone-800'}`}>
                        <p className="text-sm whitespace-pre-wrap break-words">{m.body}</p>
                        <p className={`text-[11px] mt-1 ${mine ? 'text-amber-100' : 'text-stone-400'}`}>{when(m.created_at)}{mine && ` · ${STATUS_LABEL[m.status]}`}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
              <form onSubmit={send} noValidate className="border-t border-stone-100 p-4">
                <label htmlFor="reply-body" className="sr-only">Reply</label>
                <textarea id="reply-body" rows={3} value={reply} disabled={sending || setup} maxLength={MAX_MESSAGE_LENGTH + 500} onChange={e => { setReply(e.target.value); setReplyError(''); }}
                  placeholder="Write a reply..." className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-500 outline-none disabled:bg-stone-50" />
                {replyError && <p role="alert" className="text-sm text-red-600 mt-1">{replyError}</p>}
                {notice && <p role="status" className="text-sm text-green-700 mt-1 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" />{notice}</p>}
                <button type="submit" disabled={sending || setup} className="mt-2 inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-medium px-4 py-2 rounded-lg">
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}{sending ? 'Sending…' : 'Send Reply'}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
