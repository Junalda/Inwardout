/**
 * FormSubmit (formsubmit.co) is the default mailbox delivery.
 * The ajax endpoint can answer HTTP 200 with `"success": "false"` while it
 * is still waiting for the inbox owner to open the activation email, so a
 * 2xx status alone is not treated as delivery.
 */

/** Inbox used when CONTACT_TO_EMAIL is unset. */
export const DEFAULT_CONTACT_TO_EMAIL = 'jan@inwardout.life';

/** One mailbox, safe to place in a FormSubmit URL path. */
const INBOX_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function isSafeInbox(value: string): boolean {
  return value.length <= 254 && INBOX_RE.test(value);
}

export function formSubmitEndpoint(inbox: string): string {
  return `https://formsubmit.co/ajax/${inbox}`;
}

/**
 * FormSubmit rejects requests that have no Origin and Referer. Only this
 * site's own hosts are forwarded. Anything else uses the production site.
 */
const TRUSTED_HOSTS = new Set(['www.inwardout.life', 'staging.inwardout.life']);
const FALLBACK_ORIGIN = 'https://www.inwardout.life';

export function formSubmitSiteHeaders(requestOrigin: string | undefined): { origin: string; referer: string } {
  const origin = trustedOrigin(requestOrigin) ?? FALLBACK_ORIGIN;
  return { origin, referer: `${origin}/contact` };
}

function trustedOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return undefined;
    if (!TRUSTED_HOSTS.has(url.hostname)) return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

/** Provider message from a rejected FormSubmit body, for server logs only. */
export function formSubmitFailureMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const record = body as { success?: unknown; message?: unknown };
  const rejected = record.success === false || record.success === 'false' || record.success === undefined;
  if (!rejected || typeof record.message !== 'string') return undefined;
  const message = record.message.replace(/\s+/g, ' ').trim();
  return message ? message.slice(0, 300) : undefined;
}

export type FormSubmitOutcome = 'sent' | 'activation' | 'failed';

export function classifyFormSubmit(status: number, body: unknown): FormSubmitOutcome {
  if (accepted(status, body)) return 'sent';
  if (needsActivation(body)) return 'activation';
  return 'failed';
}

function accepted(status: number, body: unknown): boolean {
  if (status < 200 || status >= 300) return false;
  if (!body || typeof body !== 'object') return false;
  const success = (body as { success?: unknown }).success;
  return success === true || success === 'true';
}

function needsActivation(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const message = (body as { message?: unknown }).message;
  return typeof message === 'string' && /activat/i.test(message);
}
