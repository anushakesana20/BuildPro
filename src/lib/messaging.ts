/**
 * Client for private worker messaging. Every write goes through a database function that takes the sender from the signed-in
 * session (nobody can choose the sender or the recipient). Every function THROWS an Error with a person-readable message on
 * failure, so the UI can never show a success message after a failed request.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MessageStatus, WorkerConversation, WorkerMessage } from '@/types';
import { describeDbError, isFunctionMissing, isRelationMissing, type ErrorLike } from '@/lib/errors';

/** Thrown (instead of a vague error) when the messaging tables/functions are not in the connected Supabase database. */
export const MESSAGING_MIGRATION = '20261123000001_worker_messaging.sql';
export const MESSAGING_SETUP_MESSAGE = `Messaging is not set up in this database yet: the migration ${MESSAGING_MIGRATION} has not been applied to your Supabase project. An administrator must apply it (see docs/MESSAGES_SETUP.md).`;
export class MessagingSetupError extends Error { constructor() { super(MESSAGING_SETUP_MESSAGE); this.name = 'MessagingSetupError'; } }
export const isMessagingSetupError = (e: unknown): e is MessagingSetupError => e instanceof MessagingSetupError;

function fail(err: ErrorLike, action: string): never {
  if (isFunctionMissing(err) || isRelationMissing(err)) throw new MessagingSetupError();
  throw new Error(describeDbError(err, action));
}

type Sb = SupabaseClient;
export const MAX_MESSAGE_LENGTH = 2000;

export type MessageCheck = { ok: true; value: string } | { ok: false; error: string };
/** Same rules as the database: trimmed, not empty, at most 2,000 characters. */
export function validateMessage(raw: string): MessageCheck {
  const value = raw.trim();
  if (!value) return { ok: false, error: 'Please write a message before sending.' };
  if (value.length > MAX_MESSAGE_LENGTH) return { ok: false, error: `Your message is too long. Please keep it under ${MAX_MESSAGE_LENGTH.toLocaleString('en-IN')} characters.` };
  return { ok: true, value };
}

export interface SendResult { conversation_id: string; message_id: string; status: MessageStatus; created_at: string }

/** ids of labour profiles that currently have a genuine linked worker account (ids only) */
export async function fetchMessageableLabourIds(sb: Sb): Promise<Set<string>> {
  const { data, error } = await sb.from('labour_messageable').select('labour_id').limit(2000);
  if (error) fail(error, 'check whether this worker can receive messages');
  return new Set(((data ?? []) as { labour_id: string }[]).map(r => r.labour_id));
}

export async function sendWorkerMessage(sb: Sb, labourId: string, body: string): Promise<SendResult> {
  const v = validateMessage(body);
  if (!v.ok) throw new Error(v.error);
  const { data, error } = await sb.rpc('send_worker_message', { p_labour_id: labourId, p_body: v.value });
  if (error) fail(error, 'send your message');
  if (!data || typeof data !== 'object' || !('message_id' in data)) throw new Error('The server did not confirm that the message was saved. Please try again.');
  return data as SendResult;
}

export async function replyInConversation(sb: Sb, conversationId: string, body: string): Promise<SendResult> {
  const v = validateMessage(body);
  if (!v.ok) throw new Error(v.error);
  const { data, error } = await sb.rpc('reply_in_conversation', { p_conversation_id: conversationId, p_body: v.value });
  if (error) fail(error, 'send your reply');
  if (!data || typeof data !== 'object' || !('message_id' in data)) throw new Error('The server did not confirm that the reply was saved. Please try again.');
  return data as SendResult;
}

/** Current status of one message, as visible to its sender. 'delivered' / 'read' only appear once the recipient's inbox really loaded it. */
export async function fetchMessageStatus(sb: Sb, messageId: string): Promise<MessageStatus | null> {
  const { data, error } = await sb.from('messages').select('status').eq('id', messageId).maybeSingle();
  if (error) fail(error, 'check the message status');
  return ((data as { status: MessageStatus } | null)?.status) ?? null;
}

export async function listMyConversations(sb: Sb): Promise<WorkerConversation[]> {
  const { data, error } = await sb.rpc('list_my_conversations');
  if (error) fail(error, 'load your messages');
  return (data ?? []) as WorkerConversation[];
}

export async function fetchConversationMessages(sb: Sb, conversationId: string): Promise<WorkerMessage[]> {
  const { data, error } = await sb.from('messages').select('*').eq('conversation_id', conversationId).order('created_at', { ascending: true }).limit(500);
  if (error) fail(error, 'load the conversation');
  return (data ?? []) as WorkerMessage[];
}

export async function unreadMessageCount(sb: Sb): Promise<number> {
  const { data, error } = await sb.rpc('unread_message_count');
  if (error) fail(error, 'check for new messages');
  return Number(data ?? 0);
}

/** The recipient's inbox has loaded their messages: they are now genuinely "delivered". */
export async function markMessagesDelivered(sb: Sb): Promise<void> {
  const { error } = await sb.rpc('mark_messages_delivered');
  if (error) fail(error, 'update message status');
}

export async function markConversationRead(sb: Sb, conversationId: string): Promise<void> {
  const { error } = await sb.rpc('mark_conversation_read', { p_conversation_id: conversationId });
  if (error) fail(error, 'mark the conversation as read');
}

export async function adminLinkWorkerAccount(sb: Sb, labourId: string, email: string): Promise<void> {
  const { error } = await sb.rpc('admin_link_worker_account', { p_labour_id: labourId, p_email: email });
  if (error) fail(error, 'link the worker account');
}
export async function adminUnlinkWorkerAccount(sb: Sb, labourId: string): Promise<void> {
  const { error } = await sb.rpc('admin_unlink_worker_account', { p_labour_id: labourId });
  if (error) fail(error, 'unlink the worker account');
}
export async function fetchLinkedLabourIds(sb: Sb): Promise<Set<string>> {
  const { data, error } = await sb.from('worker_accounts').select('labour_id').limit(2000);
  if (error) fail(error, 'load linked worker accounts');
  return new Set(((data ?? []) as { labour_id: string }[]).map(r => r.labour_id));
}
