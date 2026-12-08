/**
 * predict-cost Edge Function.
 *
 *  - Requires a signed-in user (JWT verified by the platform AND re-checked here with auth.getUser()).
 *  - CORS limited to ALLOWED_ORIGINS (no wildcard). Rate limited per user through the database function check_rate_limit().
 *  - Validates every input. Never returns fake data silently: the response says whether it came from the trained ML model service
 *    (ML_SERVICE_URL + ML_SERVICE_TOKEN configured and reachable) or from the temporary heuristic, and why.
 *
 * Secrets (set with `supabase secrets set`, never in frontend code):
 *   ALLOWED_ORIGINS   e.g. https://app.example.com,http://localhost:5173
 *   ML_SERVICE_URL    e.g. https://ml.example.com        (optional)
 *   ML_SERVICE_TOKEN  shared secret for the ML service   (optional)
 * SUPABASE_URL and SUPABASE_ANON_KEY are injected by the platform. The service-role key is NOT used.
 */
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { corsHeadersFor, heuristicPredict, isOriginAllowed, parseAllowedOrigins, parseMlResponse, validateInput } from '../_shared/predictCore.ts';

const RATE_LIMIT = 20;        // requests
const RATE_WINDOW_S = 60;     // per minute per user
const ML_TIMEOUT_MS = 8000;
const MAX_BODY_BYTES = 4096;

serve(async (req: Request) => {
  const allowed = parseAllowedOrigins(Deno.env.get('ALLOWED_ORIGINS'));
  const origin = req.headers.get('Origin');
  const cors = corsHeadersFor(origin, allowed);
  const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });

  if (!isOriginAllowed(origin, allowed)) return json(403, { error: 'Origin not allowed.' });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' }, { Allow: 'POST, OPTIONS' });

  // ---- authentication
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json(401, { error: 'Sign in to use the cost prediction service.' });
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return json(500, { error: 'Server is not configured.' });
  const sb = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: userData, error: userErr } = await sb.auth.getUser();
  if (userErr || !userData?.user) return json(401, { error: 'Your session is invalid or expired. Please sign in again.' });

  // ---- rate limit (per user)
  const { data: allowedByLimit, error: rlErr } = await sb.rpc('check_rate_limit', { p_bucket: 'predict-cost', p_limit: RATE_LIMIT, p_window_seconds: RATE_WINDOW_S });
  if (rlErr) return json(503, { error: 'Rate limiter unavailable. Apply the latest database migrations.' });
  if (allowedByLimit === false) return json(429, { error: 'Too many requests. Please wait a minute and try again.' }, { 'Retry-After': String(RATE_WINDOW_S) });

  // ---- body
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return json(413, { error: 'Request body too large.' });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return json(400, { error: 'Body must be valid JSON.' }); }
  const v = validateInput(body);
  if (!v.ok) return json(400, { error: 'Invalid input.', details: v.errors });

  // ---- trained model (optional)
  const mlUrl = Deno.env.get('ML_SERVICE_URL');
  const mlToken = Deno.env.get('ML_SERVICE_TOKEN');
  let mlProblem: string | null = null;
  if (mlUrl && mlToken) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), ML_TIMEOUT_MS);
      const res = await fetch(`${mlUrl.replace(/\/+$/, '')}/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mlToken}` },
        body: JSON.stringify(v.value),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const parsed = parseMlResponse(await res.json());
        if (parsed.ok) return json(200, { ...parsed.value, request_id: crypto.randomUUID(), generated_at: new Date().toISOString() });
        mlProblem = parsed.error;
      } else {
        mlProblem = `ML service responded with HTTP ${res.status}.`;
      }
    } catch (e) {
      mlProblem = e instanceof DOMException && e.name === 'AbortError' ? 'ML service timed out.' : 'ML service unreachable.';
    }
  } else {
    mlProblem = 'ML service is not configured (ML_SERVICE_URL / ML_SERVICE_TOKEN not set).';
  }

  // ---- temporary heuristic, clearly labelled with the reason the ML model was not used
  const h = heuristicPredict(v.value);
  return json(200, { ...h, ml_unavailable_reason: mlProblem, request_id: crypto.randomUUID(), generated_at: new Date().toISOString() });
});
