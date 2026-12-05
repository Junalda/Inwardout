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
