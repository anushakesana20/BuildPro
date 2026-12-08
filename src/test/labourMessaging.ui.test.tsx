// @vitest-environment jsdom
// Flow tests: Labour Directory -> click a worker -> complete profile page -> send a message from that page; plus the inbox.
// The network layer (@/lib/db, @/lib/messaging calls, auth) is mocked so success / failure / slow / delivered states can be forced.
// Server-side security rules (RLS, impersonation, demo profiles) are tested against real Postgres in messagingDb.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { LabourPublic, WorkerConversation, WorkerMessage } from '@/types';

const auth = vi.hoisted(() => ({ session: null as unknown, user: null as { id: string } | null }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
const db = vi.hoisted(() => ({ fetchLabourPublic: vi.fn(), fetchLabourPublicById: vi.fn() }));
vi.mock('@/lib/db', () => db);
const msg = vi.hoisted(() => ({
  fetchMessageableLabourIds: vi.fn(), sendWorkerMessage: vi.fn(), fetchMessageStatus: vi.fn(), listMyConversations: vi.fn(), fetchConversationMessages: vi.fn(),
  markMessagesDelivered: vi.fn(), markConversationRead: vi.fn(), replyInConversation: vi.fn(),
}));
vi.mock('@/lib/messaging', async (orig) => ({ ...(await orig<typeof import('@/lib/messaging')>()), ...msg }));

import Labour from '@/pages/Labour';
import LabourProfile from '@/pages/LabourProfile';
import Messages from '@/pages/Messages';
import { MessagingSetupError } from '@/lib/messaging';
import SendMessageSection, { MSG_SENT, MSG_UNAVAILABLE } from '@/components/SendMessageSection';
import { DEMO_SUCCESS } from '@/components/DemoMessageSection';
import fs from 'node:fs';
import path from 'node:path';

const ID = { mason: '11111111-1111-4111-8111-111111111111', elec: '22222222-2222-4222-8222-222222222222', real: '33333333-3333-4333-8333-333333333333' };
const demoDesc = (spec: string, skills: string, services: string) =>
  `Specialization: ${spec}. A careful professional who plans every job. Skills: ${skills}. Services offered: ${services}. Service areas: Arundelpet, Brodipet (Guntur). Languages: Telugu, Hindi. Indicative daily wage (demo figure): Rs. 1,050. Fictional demonstration profile for a college project.`;
const base = { profile_photo: null, contact: null, verified_at: null, is_verified: false };
const WORKERS: LabourPublic[] = [
  { ...base, id: ID.mason, name: 'Chandrasekhar Valluri', category: 'Mason', trade: 'Mason', location: 'Guntur', experience: 14, rating: 4.7, completed_jobs: 212, availability: 'Available', is_demo: true, verification_status: 'sample',
    description: demoDesc('Load-bearing brickwork for G+1 homes', 'brick masonry, cement plastering', 'wall construction, compound walls') },
  { ...base, id: ID.elec, name: 'Sireesha Gadde', category: 'Electrician', trade: 'Electrician', location: 'Vijayawada', experience: 9, rating: 4.5, completed_jobs: 138, availability: 'Busy', is_demo: true, verification_status: 'sample',
    description: demoDesc('Concealed conduit wiring', 'conduit wiring, earthing', 'new-house wiring, fault tracing') },
  { ...base, id: ID.real, name: 'Ravi Teja Kodali', category: 'Plumber', trade: 'Plumber', location: 'Tenali', experience: 6, rating: 4.4, completed_jobs: 31, availability: 'Available', is_demo: false, verification_status: 'verified', is_verified: true,
    description: 'Handles bathroom and kitchen plumbing for new houses.' },
];

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname}{l.search}</div>; }
function App({ at = '/labour' }: { at?: string }) {
  return (
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/labour" element={<Labour />} />
        <Route path="/labour/:id" element={<LabourProfile />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/login" element={<div>Login page</div>} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
}
/** visible page text, without the test-only URL display */
const pageText = () => { const c = document.body.cloneNode(true) as HTMLElement; c.querySelectorAll('[data-testid="where"]').forEach(e => e.remove()); return c.textContent ?? ''; };
const deferred = <T,>() => { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

beforeEach(() => {
  sessionStorage.clear();
  auth.session = null; auth.user = null;
  db.fetchLabourPublic.mockResolvedValue(WORKERS);
  db.fetchLabourPublicById.mockImplementation(async (_sb: unknown, id: string) => WORKERS.find(w => w.id === id) ?? null);
  msg.fetchMessageableLabourIds.mockResolvedValue(new Set([ID.real]));
  msg.fetchMessageStatus.mockResolvedValue('submitted');
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Labour Directory', () => {
  it('loads compact cards (name, trade, location, experience, short description, View Profile) with no labels, warnings, ratings or contact details', async () => {
    render(<App />);
    const cards = await screen.findAllByTestId('worker-card');
    expect(cards).toHaveLength(3);
    const c = cards[0];                                  // most experienced first
    expect(within(c).getByRole('heading', { name: 'Chandrasekhar Valluri' })).toBeTruthy();
    expect(c.textContent).toMatch(/Mason/); expect(c.textContent).toMatch(/Guntur/); expect(c.textContent).toMatch(/14 yrs experience/);
    expect(c.textContent).toMatch(/Load-bearing brickwork for G\+1 homes/);
    expect(within(c).getByRole('link', { name: /View Profile/ })).toBeTruthy();
    const page = pageText();
    expect(page).not.toMatch(/fictional|disclaimer|no verified workers/i);
    expect(c.textContent).toMatch(/Sample profile: not a real worker/);      // demo profiles are clearly marked
    expect(cards.map(x => x.textContent).join(' ')).toMatch(/Verified worker/);   // a real verified worker is clearly marked too
    expect(page).not.toMatch(/4\.7|212|\d{10}|whatsapp|tel:/i);              // no ratings / jobs / phone numbers on these cards (the fixtures have no phone numbers)
    expect(document.querySelector('a[href^="tel:"]')).toBeNull();
  });
  it('does not put a message form on the cards', async () => {
    render(<App />); await screen.findAllByTestId('worker-card');
    expect(screen.queryByRole('textbox', { name: /message/i })).toBeNull(); expect(screen.queryByText('Send Message')).toBeNull(); expect(screen.queryByPlaceholderText(/write your message/i)).toBeNull();
  });
  it('search, trade, location, experience and availability filters work; Clear all resets', async () => {
    render(<App />); await screen.findAllByTestId('worker-card');
    fireEvent.change(screen.getByLabelText('Search workers'), { target: { value: 'sireesha' } });
    expect(screen.getAllByTestId('worker-card')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Search workers'), { target: { value: 'conduit' } });          // skills are searchable
    expect(screen.getAllByTestId('worker-card')).toHaveLength(1);
    fireEvent.click(screen.getByText('Clear all'));
    expect(screen.getAllByTestId('worker-card')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Trade / Skill'), { target: { value: 'Plumber' } });
    expect(screen.getAllByTestId('worker-card')).toHaveLength(1);
    fireEvent.click(screen.getByText('Clear all'));
    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Vijayawada' } });
    expect(screen.getAllByTestId('worker-card')).toHaveLength(1);
    fireEvent.click(screen.getByText('Clear all'));
    fireEvent.change(screen.getByLabelText('Min Experience'), { target: { value: '10' } });
    expect(screen.getAllByTestId('worker-card')).toHaveLength(1);
    fireEvent.click(screen.getByText('Clear all'));
    fireEvent.change(screen.getByLabelText('Availability'), { target: { value: 'Busy' } });
    expect(screen.getAllByTestId('worker-card')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Search workers'), { target: { value: 'zzzz' } });
    expect(screen.getByText('No workers match your filters.')).toBeTruthy();
  });
  it('shows every trade and city present in the data (including ones the old lists lacked) and has no "Verified workers only" filter', async () => {
    render(<App />); await screen.findAllByTestId('worker-card');
    expect(within(screen.getByLabelText('Location')).getByRole('option', { name: 'Tenali' })).toBeTruthy();
    expect(screen.queryByText(/verified workers only/i)).toBeNull();
  });
  it('shows a load error with Try again, not an empty-directory claim', async () => {
    db.fetchLabourPublic.mockRejectedValueOnce(new Error('Could not load the labour directory.'));
    render(<App />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByText('Try again'));
    expect(await screen.findAllByTestId('worker-card')).toHaveLength(3);
  });
});

describe('Directory -> worker profile page', () => {
  it('clicking a card opens THAT worker\'s details, fetched by that worker\'s id; different cards open different workers', async () => {
    render(<App />);
    const cards = await screen.findAllByTestId('worker-card');
    fireEvent.click(cards[1]);                           // Sireesha
    expect(await screen.findByRole('heading', { level: 1, name: 'Sireesha Gadde' })).toBeTruthy();
    expect(db.fetchLabourPublicById).toHaveBeenLastCalledWith(expect.anything(), ID.elec);
    expect(screen.getByTestId('where').textContent).toMatch(new RegExp(`^/labour/${ID.elec}`));
    fireEvent.click(screen.getByText('Back to Labour Directory'));
    const again = await screen.findAllByTestId('worker-card');
    fireEvent.click(within(again[0]).getByRole('link', { name: /View Profile/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Chandrasekhar Valluri' })).toBeTruthy();
    expect(db.fetchLabourPublicById).toHaveBeenLastCalledWith(expect.anything(), ID.mason);
  });
  it('shows all available details, drops internal text, and shows NO rating / jobs / badges / contact for fictional profiles', async () => {
    render(<App at={`/labour/${ID.mason}`} />);
    await screen.findByRole('heading', { level: 1, name: 'Chandrasekhar Valluri' });
    const t = pageText();
    for (const x of ['Mason', 'Guntur', '14 years of experience', 'Available', 'Load-bearing brickwork for G+1 homes', 'A careful professional who plans every job.', 'brick masonry', 'cement plastering', 'wall construction', 'compound walls', 'Arundelpet', 'Brodipet', 'Telugu', 'Hindi'])
      expect(t, x).toContain(x);
    expect(screen.getByTestId('badge-sample').textContent).toBe('Sample profile: not a real worker'); expect(screen.queryByTestId('badge-verified')).toBeNull();
    expect(t).not.toMatch(/fictional|indicative daily wage|4\.7|212 completed/i);
    expect(t).not.toMatch(/\d{10}|whatsapp/i); expect(document.querySelector('a[href^="tel:"]')).toBeNull(); expect(screen.queryByTestId('call-button')).toBeNull();   // a demo profile never gets a Call button
  });
  it('shows rating and completed jobs only for a genuine profile that has them', async () => {
    render(<App at={`/labour/${ID.real}`} />);
    await screen.findByRole('heading', { level: 1, name: 'Ravi Teja Kodali' });
    expect(document.body.textContent).toMatch(/4\.4 rating/); expect(document.body.textContent).toMatch(/31 completed jobs/);
    expect(screen.getByTestId('badge-verified').textContent).toBe('Verified worker'); expect(screen.queryByTestId('badge-sample')).toBeNull();
  });
  it('Back returns to the directory with the same filters and search', async () => {
    render(<App />);
    await screen.findAllByTestId('worker-card');
    fireEvent.change(screen.getByLabelText('Trade / Skill'), { target: { value: 'Mason' } });
    fireEvent.click(within(screen.getByTestId('worker-card')).getByRole('link', { name: /View Profile/ }));
    await screen.findByRole('heading', { level: 1, name: 'Chandrasekhar Valluri' });
    fireEvent.click(screen.getByText('Back to Labour Directory'));
    await screen.findAllByTestId('worker-card');
    expect((screen.getByLabelText('Trade / Skill') as HTMLSelectElement).value).toBe('Mason');
    expect(screen.getAllByTestId('worker-card')).toHaveLength(1);
  });
  it('handles unknown and malformed ids without crashing', async () => {
    const { unmount } = render(<App at="/labour/99999999-9999-4999-8999-999999999999" />);
    expect(await screen.findByText(/could not be found/)).toBeTruthy(); unmount();
    render(<App at="/labour/not-a-uuid" />);
    expect(await screen.findByText(/could not be found/)).toBeTruthy();
    expect(db.fetchLabourPublicById).toHaveBeenCalledTimes(1);                        // the malformed id never reaches the database
  });
});

describe('Send Message - frontend-only demo on every profile page', () => {
  const profileFor = async (id: string, name: string) => { render(<App at={`/labour/${id}`} />); await screen.findByRole('heading', { level: 1, name }); };
  const openModal = async () => { fireEvent.click(screen.getByRole('button', { name: 'Send Message' })); return await screen.findByRole('dialog'); };
  const type = (dlg: HTMLElement, v: string) => fireEvent.change(within(dlg).getByPlaceholderText('Type your message...'), { target: { value: v } });
  const sendBtn = (dlg: HTMLElement) => within(dlg).getByRole('button', { name: 'Send' }) as HTMLButtonElement;
  const noBackendCalls = () => {
    for (const fn of Object.values(msg)) expect(fn).not.toHaveBeenCalled();                 // no messaging RPC / lookup of any kind
    expect(db.fetchLabourPublicById).toHaveBeenCalledTimes(1);                              // only the profile itself was loaded
  };

  it('works on the demo (fictional) profiles, signed out, with no restriction text: button is enabled and opens a centered modal', async () => {
    for (const [id, name] of [[ID.mason, 'Chandrasekhar Valluri'], [ID.elec, 'Sireesha Gadde']] as const) {   // demo profiles
      await profileFor(id, name);
      const btn = screen.getByRole('button', { name: 'Send Message' }) as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
      expect(pageText()).not.toMatch(/not available|cannot receive|sign in|log in/i);
      expect(screen.queryByText(MSG_UNAVAILABLE)).toBeNull();
      const dlg = await openModal();
      expect(dlg.getAttribute('aria-modal')).toBe('true');
      expect(dlg.parentElement?.className).toMatch(/fixed inset-0.*items-center justify-center/);
      cleanup(); vi.clearAllMocks(); db.fetchLabourPublicById.mockImplementation(async (_sb: unknown, i: string) => WORKERS.find(w => w.id === i) ?? null);
    }
  });
  it('the modal shows the title "Send Message", the worker\'s name, a "Type your message..." textarea, Send and Cancel/Close', async () => {
    await profileFor(ID.mason, 'Chandrasekhar Valluri');
    expect(screen.queryByRole('dialog')).toBeNull();
    const dlg = await openModal();
    expect(within(dlg).getByRole('heading', { name: 'Send Message' })).toBeTruthy();
    expect(within(dlg).getByText('Chandrasekhar Valluri')).toBeTruthy();
    const area = within(dlg).getByPlaceholderText('Type your message...') as HTMLTextAreaElement;
    expect(area.tagName).toBe('TEXTAREA'); expect(document.activeElement).toBe(area);
    expect(sendBtn(dlg)).toBeTruthy(); expect(within(dlg).getByRole('button', { name: 'Cancel' })).toBeTruthy(); expect(within(dlg).getByRole('button', { name: 'Close' })).toBeTruthy();
    type(dlg, 'Hello, are you free next week?');
    expect(area.value).toBe('Hello, are you free next week?');                              // typing is allowed on a fictional profile
  });
  it('rejects empty and whitespace-only messages: the modal stays open and no confirmation appears', async () => {
    await profileFor(ID.mason, 'Chandrasekhar Valluri'); const dlg = await openModal();
    fireEvent.click(sendBtn(dlg));
    expect(await within(dlg).findByText(/type a message before sending/i)).toBeTruthy();
    type(dlg, '  \n\t ');
    fireEvent.click(sendBtn(dlg));
    expect(within(dlg).getByText(/type a message before sending/i)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy(); expect(screen.queryByText(DEMO_SUCCESS)).toBeNull();
    type(dlg, 'x');                                                                           // typing clears the error
    expect(within(dlg).queryByText(/type a message before sending/i)).toBeNull();
  });
  it('a valid message closes the modal and shows "Message submitted successfully!" - and nothing is sent, stored or looked up', async () => {
    for (const [id, name] of [[ID.mason, 'Chandrasekhar Valluri'], [ID.elec, 'Sireesha Gadde']] as const) {   // demo profiles, signed out
      await profileFor(id, name); const dlg = await openModal();
      type(dlg, 'Need two masons for a G+1 house in Guntur.');
      fireEvent.click(sendBtn(dlg));
      expect(await screen.findByText('Message submitted successfully!')).toBeTruthy();
      expect(DEMO_SUCCESS).toBe('Message submitted successfully!');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(pageText()).not.toMatch(/deliver|worker (has|will) (receive|read)|inbox|conversation/i);   // no delivery claims
      noBackendCalls();
      expect(screen.getByTestId('where').textContent).toBe(`/labour/${id}`);                  // no sign-in redirect
      for (const store of [sessionStorage, localStorage]) for (let i = 0; i < store.length; i++) expect(store.getItem(store.key(i)!)).not.toContain('Need two masons');   // not stored
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Send Message' }));   // focus returns to the button
      const again = await openModal();
      expect((within(again).getByPlaceholderText('Type your message...') as HTMLTextAreaElement).value).toBe('');   // the message was discarded
      cleanup(); vi.clearAllMocks(); db.fetchLabourPublicById.mockImplementation(async (_sb: unknown, i: string) => WORKERS.find(w => w.id === i) ?? null);
    }
  });
  it('the confirmation can be dismissed, and Cancel / Close / Escape / backdrop close the modal without any confirmation', async () => {
    await profileFor(ID.mason, 'Chandrasekhar Valluri');
    for (const how of ['cancel', 'close', 'escape', 'backdrop'] as const) {
      const dlg = await openModal(); type(dlg, 'draft');
      if (how === 'cancel') fireEvent.click(within(dlg).getByRole('button', { name: 'Cancel' }));
      if (how === 'close') fireEvent.click(within(dlg).getByRole('button', { name: 'Close' }));
      if (how === 'escape') fireEvent.keyDown(document, { key: 'Escape' });
      if (how === 'backdrop') fireEvent.mouseDown(dlg.parentElement!);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.queryByText(DEMO_SUCCESS)).toBeNull();
    }
    const dlg = await openModal(); type(dlg, 'hello'); fireEvent.click(sendBtn(dlg));
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText(DEMO_SUCCESS)).toBeNull();
    noBackendCalls();
  });
  it('the demo component is frontend-only by construction: no Supabase, auth, messaging client, RPC or browser storage in its source', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../components/DemoMessageSection.tsx'), 'utf8');
    const modal = fs.readFileSync(path.resolve(__dirname, '../components/SendMessageModal.tsx'), 'utf8');
    const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');   // ignore comments
    for (const text of [code(src), code(modal)]) expect(text).not.toMatch(/@\/lib\/(supabase|messaging|db)|AuthContext|supabase|\.rpc\(|sessionStorage|localStorage|fetch\(/);
  });
  it('the Labour Directory cards still have no message button or form', async () => {
    render(<App />); await screen.findAllByTestId('worker-card');
    expect(screen.queryByRole('button', { name: /send message/i })).toBeNull(); expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// The database-backed flow is no longer used by the profile page but is kept intact (SendMessageSection + RPCs + inbox) so it can be switched back on.
const MessagesStub = () => { const l = useLocation(); const st = l.state as { notice?: string } | null; return <div data-testid="messages-page">{l.pathname + l.search}{st?.notice && <p role="status">{st.notice}</p>}</div>; };
describe('Real messaging section (used for verified, linked workers)', () => {
  const Harness = ({ canMessage = true }: { canMessage?: boolean }) => (
    <MemoryRouter initialEntries={[`/labour/${ID.real}`]}>
      <Routes>
        <Route path="/labour/:id" element={<SendMessageSection labourId={ID.real} workerName="Ravi Teja Kodali" canMessage={canMessage} />} />
        <Route path="/login" element={<div>Login page</div>} />
        <Route path="/messages" element={<MessagesStub />} />
      </Routes>
    </MemoryRouter>
  );
  const openModal = async () => { fireEvent.click(screen.getByRole('button', { name: 'Send Message' })); return await screen.findByRole('dialog'); };
  const type = (dlg: HTMLElement, v: string) => fireEvent.change(within(dlg).getByPlaceholderText('Write your message here...'), { target: { value: v } });
  const sendBtn = (dlg: HTMLElement) => within(dlg).getByRole('button', { name: /^(Send|Sending…)$/ }) as HTMLButtonElement;
  const signIn = () => { auth.session = { access_token: 't' }; auth.user = { id: 'u-customer' }; };
  const ok = { conversation_id: 'c1', message_id: 'm1', status: 'submitted' as const, created_at: '' };

  it('opens a modal (title "Send a Message"), validates, and a signed-out visitor is sent to sign in with the draft kept, then the modal re-opens', async () => {
    render(<Harness />); const dlg = await openModal();
    expect(within(dlg).getByRole('heading', { name: 'Send a Message' })).toBeTruthy();
    fireEvent.click(sendBtn(dlg));
    expect(await within(dlg).findByText(/write a message before sending/i)).toBeTruthy();
    type(dlg, 'Need a plumber next week'); fireEvent.click(sendBtn(dlg));
    expect(await screen.findByText('Login page')).toBeTruthy();
    expect(msg.sendWorkerMessage).not.toHaveBeenCalled();
    cleanup(); signIn(); render(<Harness />);
    const again = await screen.findByRole('dialog');
    expect((within(again).getByPlaceholderText('Write your message here...') as HTMLTextAreaElement).value).toBe('Need a plumber next week');
  });
  it('shows Sending…, blocks double submission, shows success only after the server confirms, then closes', async () => {
    signIn(); render(<Harness />); const dlg = await openModal();
    const d = deferred<typeof ok>(); msg.sendWorkerMessage.mockReturnValue(d.promise);
    type(dlg, '  Need a plumber for a G+1 house.  ');
    fireEvent.click(sendBtn(dlg)); fireEvent.click(sendBtn(dlg)); fireEvent.submit(dlg.querySelector('form')!);
    expect(await within(dlg).findByText('Sending…')).toBeTruthy();
    expect(msg.sendWorkerMessage).toHaveBeenCalledTimes(1);
    expect(msg.sendWorkerMessage).toHaveBeenCalledWith(expect.anything(), ID.real, 'Need a plumber for a G+1 house.');
    expect(screen.queryByText(MSG_SENT)).toBeNull();
    d.resolve(ok);
    expect(await screen.findByText('Message sent successfully!')).toBeTruthy();
    expect((await screen.findByTestId('messages-page')).textContent).toContain('/messages?c=c1');       // the customer lands in the conversation
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
  it('a failed send keeps the modal open and the typed text and never shows success', async () => {
    signIn(); render(<Harness />); const dlg = await openModal();
    msg.sendWorkerMessage.mockRejectedValueOnce(new Error('Could not send your message. Check your connection and try again.'));
    type(dlg, 'Please call me back about the roof'); fireEvent.click(sendBtn(dlg));
    expect((await within(dlg).findByRole('alert')).textContent).toMatch(/Could not send your message/);
    expect((within(dlg).getByPlaceholderText('Write your message here...') as HTMLTextAreaElement).value).toBe('Please call me back about the roof');
    expect(screen.queryByText(MSG_SENT)).toBeNull();
  });
  it('a profile that cannot receive messages has a disabled button and the restriction text', async () => {
    signIn(); render(<Harness canMessage={false} />);
    expect((screen.getByRole('button', { name: 'Send Message' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(MSG_UNAVAILABLE)).toBeTruthy();
    expect(msg.sendWorkerMessage).not.toHaveBeenCalled();
  });
});

describe('Verified real worker profile: Call button and private messaging', () => {
  const real = () => WORKERS.find(w => w.id === ID.real)!;
  const serve = (over: Partial<LabourPublic>) => db.fetchLabourPublicById.mockImplementation(async (_s: unknown, id: string) => (id === ID.real ? { ...real(), ...over } : WORKERS.find(w => w.id === id) ?? null));
  const open = async () => { render(<App at={`/labour/${ID.real}`} />); await screen.findByRole('heading', { level: 1, name: 'Ravi Teja Kodali' }); };
  it('shows the registered phone number and a tel: Call button', async () => {
    serve({ contact: '+91 98765 43210' }); await open();
    expect((screen.getByTestId('call-button') as HTMLAnchorElement).getAttribute('href')).toBe('tel:+919876543210');
    expect(screen.getByTestId('worker-phone').textContent).toBe('+91 98765 43210');
  });
  it('no phone, no Call button when the stored value is not a usable number, and never for an unverified profile', async () => {
    serve({ contact: 'not a number' }); await open(); expect(screen.queryByTestId('call-button')).toBeNull(); cleanup();
    serve({ contact: '9876543210', is_verified: false, verification_status: 'pending' }); await open(); expect(screen.queryByTestId('call-button')).toBeNull();
  });
  it('a linked worker gets the REAL message dialog (not the demo popup)', async () => {
    serve({ contact: '9876543210' }); msg.fetchMessageableLabourIds.mockResolvedValue(new Set([ID.real])); await open();
    fireEvent.click(screen.getByRole('button', { name: 'Send Message' })); const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByPlaceholderText('Write your message here...')).toBeTruthy(); expect(within(dlg).queryByPlaceholderText('Type your message...')).toBeNull();
  });
  it('a verified worker without a linked account cannot be messaged and the demo popup is not offered', async () => {
    serve({ contact: '9876543210' }); msg.fetchMessageableLabourIds.mockResolvedValue(new Set()); await open();
    expect((screen.getByRole('button', { name: 'Send Message' }) as HTMLButtonElement).disabled).toBe(true); expect(screen.getByText(MSG_UNAVAILABLE)).toBeTruthy();
  });
  it('a demo profile never triggers a messaging lookup', async () => {
    render(<App at={`/labour/${ID.mason}`} />); await screen.findByRole('heading', { level: 1, name: 'Chandrasekhar Valluri' }); expect(msg.fetchMessageableLabourIds).not.toHaveBeenCalled();
  });
});

describe('Inbox (workers and customers)', () => {
  const conv = (o: Partial<WorkerConversation> = {}): WorkerConversation => ({ conversation_id: 'c1', my_role: 'worker', other_name: 'Asha Customer', labour_id: ID.real, trade: 'Plumber', last_message: 'Need a plumber', last_message_at: '2026-11-22T08:00:00Z', last_sender_is_me: false, unread_count: 2, ...o });
  const m = (o: Partial<WorkerMessage>): WorkerMessage => ({ id: 'm1', conversation_id: 'c1', sender_id: 'u-customer', recipient_id: 'u-worker', body: 'Need a plumber', status: 'delivered', created_at: '2026-11-22T08:00:00Z', delivered_at: null, read_at: null, ...o });
  beforeEach(() => {
    auth.session = { access_token: 't' }; auth.user = { id: 'u-worker' };
    msg.markMessagesDelivered.mockResolvedValue(undefined); msg.markConversationRead.mockResolvedValue(undefined);
    msg.listMyConversations.mockResolvedValue([conv()]);
    msg.fetchConversationMessages.mockResolvedValue([m({})]);
  });
  it('loading the inbox marks messages delivered; shows the unread count, sender and preview', async () => {
    render(<App at="/messages" />);
    expect(await screen.findByText('Asha Customer')).toBeTruthy();
    expect(msg.markMessagesDelivered).toHaveBeenCalled();
    expect(screen.getByLabelText('2 unread')).toBeTruthy(); expect(screen.getByText('Need a plumber')).toBeTruthy();
  });
  it('opening a conversation shows the full history with times, marks it read, and refreshes the unread count', async () => {
    render(<App at="/messages" />);
    fireEvent.click(await screen.findByText('Asha Customer'));
    expect(await screen.findByRole('list', { name: 'Messages' })).toBeTruthy();
    await waitFor(() => expect(msg.markConversationRead).toHaveBeenCalledWith(expect.anything(), 'c1'));
    expect(msg.fetchConversationMessages).toHaveBeenCalledWith(expect.anything(), 'c1');
  });
  it('the worker can reply: empty reply is rejected, a real reply is sent and the thread reloads; a failure keeps the text', async () => {
    render(<App at="/messages?c=c1" />);
    await screen.findByRole('list', { name: 'Messages' });
    fireEvent.click(screen.getByRole('button', { name: /Send Reply/ }));
    expect(await screen.findByText(/write a message before sending/i)).toBeTruthy(); expect(msg.replyInConversation).not.toHaveBeenCalled();
    const box = screen.getByPlaceholderText('Write a reply...');
    msg.replyInConversation.mockRejectedValueOnce(new Error('Could not send your reply.'));
    fireEvent.change(box, { target: { value: 'Yes, I can come on Monday.' } }); fireEvent.click(screen.getByRole('button', { name: /Send Reply/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not send your reply/);
    expect((box as HTMLTextAreaElement).value).toBe('Yes, I can come on Monday.');
    msg.replyInConversation.mockResolvedValueOnce({ conversation_id: 'c1', message_id: 'm2', status: 'submitted', created_at: '' });
    msg.fetchConversationMessages.mockResolvedValue([m({}), m({ id: 'm2', sender_id: 'u-worker', recipient_id: 'u-customer', body: 'Yes, I can come on Monday.', status: 'submitted' })]);
    fireEvent.click(screen.getByRole('button', { name: /Send Reply/ }));
    await waitFor(() => expect(msg.replyInConversation).toHaveBeenLastCalledWith(expect.anything(), 'c1', 'Yes, I can come on Monday.'));
    expect(await screen.findByText(/Submitted/)).toBeTruthy();                       // own message status label
    expect((box as HTMLTextAreaElement).value).toBe('');
  });
  it('the original customer sees the worker\'s reply in the same conversation, with delivery state on their own messages', async () => {
    auth.user = { id: 'u-customer' };
    msg.listMyConversations.mockResolvedValue([conv({ my_role: 'customer', other_name: 'Ravi Teja Kodali', unread_count: 1, last_sender_is_me: false, last_message: 'Yes, I can come on Monday.' })]);
    msg.fetchConversationMessages.mockResolvedValue([m({ status: 'read' }), m({ id: 'm2', sender_id: 'u-worker', recipient_id: 'u-customer', body: 'Yes, I can come on Monday.', status: 'delivered' })]);
    render(<App at="/messages?c=c1" />);
    expect(await screen.findByText('Yes, I can come on Monday.', { selector: 'p.text-sm' })).toBeTruthy();
    expect(screen.getByText(/· Read/)).toBeTruthy();                                   // customer's own message was read by the worker
  });
  it('empty state: says there are no conversations yet and tells the user how to start one', async () => {
    msg.listMyConversations.mockResolvedValueOnce([]);
    render(<App at="/messages" />);
    expect(await screen.findByText('No conversations yet')).toBeTruthy();                                  // the heading the page really shows
    expect(screen.getByText(/open their profile in the Labour Directory and choose Send Message/i)).toBeTruthy();   // useful guidance is kept
    expect(screen.getByText(/customers.{0,3} messages to you will appear here/i)).toBeTruthy();            // ...for workers too
    expect((screen.getByRole('link', { name: /Browse the Labour Directory/i }) as HTMLAnchorElement).getAttribute('href')).toBe('/labour');
    expect(screen.queryByRole('alert')).toBeNull();                                                         // an empty inbox is not an error
  });
  it('error state: shows the reason, offers Try again, hides the empty-state text, and recovers when the retry works', async () => {
    msg.listMyConversations.mockRejectedValueOnce(new Error('Could not load your messages.'));
    render(<App at="/messages" />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not load your messages/);
    expect(screen.getByText(/cannot be shown right now/i)).toBeTruthy();
    expect(screen.queryByText('No conversations yet')).toBeNull();                                         // a failed load is not shown as "empty"
    msg.listMyConversations.mockResolvedValue([conv()]);
    fireEvent.click(screen.getByRole('button', { name: /Try again/i }));
    expect(await screen.findByText('Asha Customer')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
  it('setup state: a database without the messaging migration is explained, not shown as empty or as a crash', async () => {
    msg.listMyConversations.mockRejectedValue(new MessagingSetupError());
    render(<App at="/messages" />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/not set up/i);
    expect(screen.queryByText('No conversations yet')).toBeNull();
  });
});
