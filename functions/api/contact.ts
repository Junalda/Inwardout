// Cloudflare Pages Function: port van src/pages/api/contact.ts (Vercel) voor /api/contact.
// Zelfde validatie, origin check, statuscodes, JSON en 303 redirects.
// Providers (zelfde volgorde als src/lib/contact/server.ts):
//  1. Resend als RESEND_API_KEY en CONTACT_FROM_EMAIL gezet zijn
//  2. Webhook als CONTACT_WEBHOOK_URL gezet is
//  3. FormSubmit naar CONTACT_TO_EMAIL of jan@inwardout.life (standaard)
// CONTACT_PROVIDER kan "resend" of "webhook" afdwingen.
import { normalise, validate, type ContactRequest } from '../../src/lib/contact/validation';
import {
  classifyFormSubmit,
  DEFAULT_CONTACT_TO_EMAIL,
  formSubmitEndpoint,
  formSubmitSiteHeaders,
  isSafeInbox,
} from '../../src/lib/contact/formsubmit';
const routes = { contactSent: '/contact/sent', contactNotSent: '/contact/not-sent' };

interface Env {
  CONTACT_PROVIDER?: string;
  RESEND_API_KEY?: string;
  CONTACT_TO_EMAIL?: string;
  CONTACT_FROM_EMAIL?: string;
  CONTACT_WEBHOOK_URL?: string;
  CONTACT_WEBHOOK_TOKEN?: string;
}

const MAX_BODY_BYTES = 20_000;
type Outcome = 'sent' | 'inactive' | 'activation' | 'invalid' | 'error';
type Provider =
  | { kind: 'resend'; apiKey: string; to: string; from: string }
  | { kind: 'webhook'; url: string; token: string | undefined }
  | { kind: 'formsubmit'; to: string };

const val = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);
const inbox = (env: Env) => val(env.CONTACT_TO_EMAIL) ?? DEFAULT_CONTACT_TO_EMAIL;

function resend(env: Env): Provider | null {
  const apiKey = val(env.RESEND_API_KEY);
  const from = val(env.CONTACT_FROM_EMAIL);
  return apiKey && from ? { kind: 'resend', apiKey, to: inbox(env), from } : null;
}
function formsubmit(env: Env): Provider | null {
  const to = inbox(env);
  return isSafeInbox(to) ? { kind: 'formsubmit', to } : null;
}
function webhook(env: Env): Provider | null {
  const url = val(env.CONTACT_WEBHOOK_URL);
  if (!url) return null;
  try { if (new URL(url).protocol !== 'https:') return null; } catch { return null; }
  return { kind: 'webhook', url, token: val(env.CONTACT_WEBHOOK_TOKEN) };
}
function getProvider(env: Env): Provider | null {
  if (env.CONTACT_PROVIDER === 'resend') return resend(env);
  if (env.CONTACT_PROVIDER === 'webhook') return webhook(env);
  return resend(env) ?? webhook(env) ?? formsubmit(env);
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

async function deliver(env: Env, request: ContactRequest, submissionId: string, requestOrigin: string) {
  const provider = getProvider(env);
  if (!provider) return { outcome: 'failed' as const };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    if (provider.kind === 'resend') {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: controller.signal,
        headers: { Authorization: `Bearer ${provider.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': submissionId },
        body: JSON.stringify({
          from: provider.from,
          to: provider.to.split(',').map((s) => s.trim()).filter(Boolean),
          reply_to: request.email,
          subject: `Introductory conversation request: ${request.name}`,
          text: plainText(request),
        }),
      });
      return { outcome: res.ok ? ('sent' as const) : ('failed' as const) };
    }
    if (provider.kind === 'formsubmit') {
      // Workers fetch keeps Origin and Referer, unlike Node's https module.
      const site = formSubmitSiteHeaders(requestOrigin);
      const r = {
        name: request.name, email: request.email, company: request.company,
        format: FORMAT_LABEL[request.format], message: request.message,
        _subject: 'Introductory conversation request (InWardOut website)', _template: 'box', _captcha: 'false',
      };
      const res = await fetch(formSubmitEndpoint(provider.to), {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: site.origin, Referer: site.referer },
        body: JSON.stringify(r),
      });
      let body: unknown = null;
      try { body = await res.json(); } catch { body = null; }
      return { outcome: classifyFormSubmit(res.status, body) };
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (provider.token) headers.Authorization = `Bearer ${provider.token}`;
    const res = await fetch(provider.url, {
      method: 'POST', signal: controller.signal, headers,
      body: JSON.stringify({ source: 'inwardout-website', submissionId, submittedAt: new Date().toISOString(), ...request, formatLabel: FORMAT_LABEL[request.format] }),
    });
    return { outcome: res.ok ? ('sent' as const) : ('failed' as const) };
  } catch (err) {
    console.error('[contact] delivery error', err);
    return { outcome: 'failed' as const };
  } finally {
    clearTimeout(timer);
  }
}

function respond(wantsJson: boolean, outcome: Outcome, status: number, extra: Record<string, unknown> = {}) {
  if (wantsJson) {
    return new Response(JSON.stringify({ ok: outcome === 'sent', outcome, ...extra }), {
      status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const location = outcome === 'sent' ? routes.contactSent : `${routes.contactNotSent}?reason=${outcome}`;
  return new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const type = request.headers.get('content-type') ?? '';
  const wantsJson = type.includes('application/json');
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return respond(wantsJson, 'invalid', 403);
  if (!getProvider(env)) return respond(wantsJson, 'inactive', 503);
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > MAX_BODY_BYTES) return respond(wantsJson, 'invalid', 413);
  let raw: Record<string, unknown>;
  try {
    if (wantsJson) {
      const parsed: unknown = await request.json();
      raw = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } else if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
      raw = Object.fromEntries((await request.formData()).entries());
    } else {
      return respond(wantsJson, 'invalid', 415);
    }
  } catch {
    return respond(wantsJson, 'invalid', 400);
  }
  const result = validate(normalise(raw as any));
  if (!result.ok) return respond(wantsJson, 'invalid', 422, result.spam ? {} : { errors: result.errors });
  const idRaw = typeof raw.submissionId === 'string' ? raw.submissionId : '';
  const submissionId = /^[a-zA-Z0-9-]{8,64}$/.test(idRaw) ? idRaw : crypto.randomUUID();
  const sent = await deliver(env, result.data, submissionId, url.origin);
  if (sent.outcome === 'sent') return respond(wantsJson, 'sent', 200);
  if (sent.outcome === 'activation') return respond(wantsJson, 'activation', 502);
  return respond(wantsJson, 'error', 502);
};

export const onRequest: PagesFunction<Env> = async ({ request }) => {
  if (request.method === 'POST') return new Response(null, { status: 405 }); // handled by onRequestPost
  return new Response(JSON.stringify({ ok: false, outcome: 'invalid' }), {
    status: 405, headers: { Allow: 'POST', 'Content-Type': 'application/json; charset=utf-8' },
  });
};
