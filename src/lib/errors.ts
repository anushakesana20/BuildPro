/**
 * Turns Supabase/Postgres/Auth errors into messages a person can act on. Never exposes SQL, table internals or stack traces,
 * and never reports success: callers must treat any non-null result as a failure.
 */
export interface ErrorLike { message?: string; code?: string; status?: number; details?: string | null; hint?: string | null }

export function isFunctionMissing(err: ErrorLike | null | undefined): boolean {
  if (!err) return false;
  return err.code === 'PGRST202' || err.code === '42883' || /could not find the function|function .* does not exist/i.test(err.message ?? '');
}

/** a table / view that the app expects does not exist (PostgREST PGRST205, Postgres 42P01) */
export function isRelationMissing(err: ErrorLike | null | undefined): boolean {
  if (!err) return false;
  return err.code === 'PGRST205' || err.code === '42P01' || /could not find the table|relation .* does not exist/i.test(err.message ?? '');
}

export function describeDbError(err: ErrorLike | null | undefined, action = 'complete the request'): string {
  if (!err) return `Could not ${action}.`;
  const m = err.message ?? '';
  const c = err.code ?? '';
  if (c === '28000' || /jwt|not authenticated|must be signed in|authentication required/i.test(m)) return 'Your session has expired. Please sign in again.';
  if (c === '42501' || /row-level security|permission denied|not owned by you|administrator access required/i.test(m)) return 'You do not have permission to do that.';
  if (c === '23505') return 'That record already exists.';
  if (c === '23503') return 'A related record is missing or still in use.';
  if (c === '23514' || /violates check constraint/i.test(m)) return 'Some of the values are outside the allowed range. Please review the form.';
  if (c === '22023' || c === '22P02') return m && !/syntax|invalid input syntax/i.test(m) ? m : 'Some of the values are not valid.';
  if (c === 'P0002') return 'That record no longer exists.';
  if (isFunctionMissing(err) || isRelationMissing(err)) return 'The server is missing a required database update. Ask the administrator to apply the latest migrations.';
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(m)) return 'Could not reach the server. Check your internet connection and try again.';
  if (/timeout|timed out/i.test(m)) return 'The server took too long to respond. Please try again.';
  return `Could not ${action}. Please try again.`;
}

/** Friendly text for Supabase Auth errors. */
export function describeAuthError(err: ErrorLike | string | null | undefined): string {
  const m = typeof err === 'string' ? err : (err?.message ?? '');
  if (/invalid login credentials/i.test(m)) return 'Incorrect email or password. If you do not have an account yet, please sign up.';
  if (/email not confirmed/i.test(m)) return 'Please confirm your email address first. Check your inbox for the confirmation link.';
  if (/user already registered|already been registered/i.test(m)) return 'An account with this email already exists. Try signing in or resetting your password.';
  if (/password should be at least|weak password|password is too short/i.test(m)) return 'That password is too weak. Use at least 8 characters with letters and numbers.';
  if (/rate limit|too many requests|over_email_send_rate_limit/i.test(m)) return 'Too many attempts. Please wait a few minutes and try again.';
  if (/invalid email|unable to validate email/i.test(m)) return 'Please enter a valid email address.';
  if (/same password|different from the old password/i.test(m)) return 'Your new password must be different from the old one.';
  if (/session.*(missing|expired)|jwt expired|invalid or expired/i.test(m)) return 'This link has expired or was already used. Request a new one.';
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(m)) return 'Could not reach the server. Check your internet connection and try again.';
  return m || 'Something went wrong. Please try again.';
}

/** Client-side password rule (the server enforces its own minimum as well). */
export function validatePassword(pw: string): string | null {
  if (pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 72) return 'Password must be at most 72 characters.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must include at least one letter and one number.';
  return null;
}

export function validateEmail(email: string): string | null {
  const e = email.trim();
  if (!e) return 'Email is required.';
  if (e.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return 'Please enter a valid email address.';
  return null;
}

/** Only same-origin, in-app paths are accepted as a post-login redirect (prevents open redirects). */
export function safeRedirectPath(p: unknown, fallback = '/dashboard'): string {
  if (typeof p !== 'string') return fallback;
  if (!p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /[\u0000-\u001f]/.test(p)) return fallback;
  if (/^\/(login|signup|forgot-password|reset-password)(\/|$|\?)/.test(p)) return fallback;
  return p;
}
