/**
 * Server-only contact form delivery. Secrets are read via astro:env/server
 * and never reach the browser.
 *
 * Priority when CONTACT_PROVIDER is unset:
 * 1. Resend, when RESEND_API_KEY and CONTACT_FROM_EMAIL are both set.
 * 2. An HTTPS webhook, when CONTACT_WEBHOOK_URL is set.
 * 3. FormSubmit, to CONTACT_TO_EMAIL or jan@inwardout.life.
 *
 * Forcing CONTACT_PROVIDER to "resend" or "webhook" turns the FormSubmit
 * default off. The form is then inactive until that provider is complete.
 * FormSubmit emails a one-time activation link to the inbox. Until that
 * link is opened, delivery fails and the form shows an error. Success is
 * returned only when the provider confirms the send.
 */
import { request as httpsRequest } from 'node:https';
import {
  CONTACT_PROVIDER,
  RESEND_API_KEY,
  CONTACT_TO_EMAIL,
  CONTACT_FROM_EMAIL,
  CONTACT_WEBHOOK_URL,
  CONTACT_WEBHOOK_TOKEN,
} from 'astro:env/server';
import {
  classifyFormSubmit,
  DEFAULT_CONTACT_TO_EMAIL,
  formSubmitEndpoint,
  formSubmitFailureMessage,
  formSubmitSiteHeaders,
  isSafeInbox,
} from './formsubmit';
import type { ContactRequest } from './validation';

type Provider =
  | { kind: 'resend'; apiKey: string; to: string; from: string }
  | { kind: 'webhook'; url: string; token: string | undefined }
  | { kind: 'formsubmit'; to: string };

const val = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

/** Configured inbox, or the practice address when the env var is empty. */
function inbox(): string {
  return val(CONTACT_TO_EMAIL) ?? DEFAULT_CONTACT_TO_EMAIL;
}

function resend(): Provider | null {
  const apiKey = val(RESEND_API_KEY);
  const from = val(CONTACT_FROM_EMAIL);
  const to = inbox();
  return apiKey && to && from ? { kind: 'resend', apiKey, to, from } : null;
}

function formsubmit(): Provider | null {
  const to = inbox();
  return isSafeInbox(to) ? { kind: 'formsubmit', to } : null;
}

function webhook(): Provider | null {
  const url = val(CONTACT_WEBHOOK_URL);
  if (!url) return null;
  try {
    if (new URL(url).protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return { kind: 'webhook', url, token: val(CONTACT_WEBHOOK_TOKEN) };
}

export function getProvider(): Provider | null {
  if (CONTACT_PROVIDER === 'resend') return resend();
  if (CONTACT_PROVIDER === 'webhook') return webhook();
  return resend() ?? webhook() ?? formsubmit();
}

/** True when a delivery provider is fully configured. */
export function isContactFormActive(): boolean {
  return getProvider() !== null;
}

/**
 * FormSubmit is called from the visitor's browser. Vercel's server address is
 * stopped by Cloudflare before FormSubmit can see Origin or Referer.
 */
export function formSubmitBrowserEndpoint(): string | null {
  const provider = getProvider();
  return provider?.kind === 'formsubmit' ? formSubmitEndpoint(provider.to) : null;
}

const FORMAT_LABEL: Record<ContactRequest['format'], string> = {
  online: 'Online',
  'online-bodywork': 'Online and bodywork',
  'not-sure': 'Not sure yet',
};

function plainText(r: ContactRequest): string {
  return [
    'New request for an introductory conversation (InWardOut website)',
    '',
    `Name: ${r.name}`,
    `Email: ${r.email}`,
    `Company / role: ${r.company || '-'}`,
    `Preferred format: ${FORMAT_LABEL[r.format]}`,
    '',
    'What would you like to explore?',
    r.message,
  ].join('\n');
}

export type DeliveryResult =
  | { outcome: 'sent' }
  | { outcome: 'activation' }
  | { outcome: 'failed'; detail: string };

/** HTTPS POST that preserves Origin and Referer. Returns the parsed JSON body when there is one. */
function postFormSubmit(
  url: string,
  headers: Record<string, string>,
  body: string,
  signal: AbortSignal,
): Promise<{ status: number; body: unknown; text: string }> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = httpsRequest(
      {
        hostname: target.hostname,
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: unknown = null;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            parsed = null;
          }
          resolve({ status: res.statusCode ?? 0, body: parsed, text });
        });
      },
    );
    const abort = () => req.destroy(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    req.on('error', reject);
    req.end(body);
  });
}

function failureDetail(status: number | undefined, text: string | undefined, err?: unknown): string {
  const message = formSubmitFailureMessage(safeJson(text));
  const snippet = (message ?? text ?? (err instanceof Error ? err.name : 'unknown')).replace(/\s+/g, ' ').trim().slice(0, 180);
  return status === undefined ? snippet : `${status} ${snippet}`;
}

function safeJson(text: string | undefined): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function deliver(request: ContactRequest, submissionId: string, requestOrigin?: string): Promise<DeliveryResult> {
  const provider = getProvider();
  if (!provider) return { outcome: 'failed', detail: 'no provider' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    if (provider.kind === 'resend') {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${provider.apiKey}`,
          'Content-Type': 'application/json',
          // Resend de-duplicates repeated sends with the same key.
          'Idempotency-Key': submissionId,
        },
        body: JSON.stringify({
          from: provider.from,
          to: provider.to.split(',').map((s) => s.trim()).filter(Boolean),
          reply_to: request.email,
          subject: `Introductory conversation request: ${request.name}`,
          text: plainText(request),
        }),
      });
      if (!res.ok) {
        console.error(`[contact] resend delivery failed with status ${res.status}`);
        return { outcome: 'failed', detail: `resend ${res.status}` };
      }
      return { outcome: 'sent' };
    }

    if (provider.kind === 'formsubmit') {
      const fields: Record<string, string> = {
        name: request.name,
        email: request.email,
        message: request.message,
        'Preferred format': FORMAT_LABEL[request.format],
        _replyto: request.email,
        _subject: `Introductory conversation request: ${request.name}`,
        _template: 'box',
        // The request is already validated server-side. FormSubmit's captcha
        // cannot be completed from this function.
        _captcha: 'false',
      };
      if (request.company) fields['Company / role'] = request.company;

      const site = formSubmitSiteHeaders(requestOrigin);
      // fetch() may drop Origin and Referer. FormSubmit rejects the post without them.
      const posted = await postFormSubmit(
        formSubmitEndpoint(provider.to),
        {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: site.origin,
          Referer: site.referer,
        },
        JSON.stringify(fields),
        controller.signal,
      );
      const outcome = classifyFormSubmit(posted.status, posted.body);
      if (outcome === 'sent') return { outcome: 'sent' };
      const detail = failureDetail(posted.status, posted.text);
      console.error(
        `[contact] formsubmit delivery failed via ${new URL(site.origin).host}${outcome === 'activation' ? ' (mailbox activation still required)' : ''}: ${detail}`,
      );
      if (outcome === 'activation') return { outcome: 'activation' };
      return { outcome: 'failed', detail };
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (provider.token) headers.Authorization = `Bearer ${provider.token}`;
    const res = await fetch(provider.url, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify({
        source: 'inwardout-website',
        submissionId,
        submittedAt: new Date().toISOString(),
        ...request,
        formatLabel: FORMAT_LABEL[request.format],
      }),
    });
    if (!res.ok) {
      console.error(`[contact] webhook delivery failed with status ${res.status}`);
      return { outcome: 'failed', detail: `webhook ${res.status}` };
    }
    return { outcome: 'sent' };
  } catch (err) {
    const detail = failureDetail(undefined, undefined, err);
    console.error(`[contact] ${provider.kind} delivery error: ${detail}`);
    return { outcome: 'failed', detail };
  } finally {
    clearTimeout(timer);
  }
}
