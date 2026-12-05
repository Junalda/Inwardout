# InWardOut: website

Website for **InWardOut**, the practice of Jan Leyssens: personal coaching and bodywork for CEOs,
entrepreneurs and other leaders. Built with **Astro 7, TypeScript (strictest) and Tailwind CSS 4**,
ready for hosting on **Vercel**.

> Status: review demo. Every page is `noindex` and the contact form sends nothing until it is configured.
> Open points are in [`CONTENT_REVIEW.md`](./CONTENT_REVIEW.md), go-live steps in [`LAUNCH_CHECKLIST.md`](./LAUNCH_CHECKLIST.md).

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Home: who it is for, the vision, Jan, programmes, process, invitation |
| `/approach` | How Jan works: five themes, bodywork explained, values |
| `/programmes` | Both twelve-week programmes, comparison, after three months |
| `/about` | Jan Leyssens: background, way of working, values, location |
| `/faq` | Questions and answers (accessible accordion) |
| `/contact` | Request an introductory conversation (form) |
| `/start` | Standalone conversion page: one promise, repeated introductory-conversation CTA, minimal navigation |
| `/privacy` | Draft privacy notice (noindex, not in sitemap) |
| `/contact/sent`, `/contact/not-sent` | Result pages for form posts without JavaScript (noindex) |
| `/404` | Not found |

## Getting started

Requires Node.js 22.12 or newer.

```bash
npm install
cp .env.example .env     # optional; every value has a safe default
npm run dev              # http://localhost:4321
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with the contact endpoint (http://localhost:4321) |
| `npm run check` | Type check (`astro check`, TypeScript strictest) |
| `npm run build` | Production build (Vercel output in `.vercel/output`) |
| `npm run check:links` | After a build: internal links, anchors, one H1 per page, unique titles and descriptions, robots meta, no visible prices or placeholders, JSON-LD |
| `npm run verify` | All of the above in sequence |

Note: the Vercel adapter does not support `astro preview`. Use `npm run dev` to view the demo locally,
or deploy a Vercel preview.

## Where to change what

| What | Where |
| --- | --- |
| All English copy (per page) | `src/content/en/*.ts` |
| Routes, navigation, primary CTA target, flags | `src/data/settings.ts` |
| Programme facts, **price publication**, group sessions | `src/data/programmes.ts` |
| Colours, fonts, type scale, spacing | `@theme` block in `src/styles/global.css` |
| Contact form rules (client and server) | `src/lib/contact/validation.ts` |
| Form delivery (FormSubmit, or Resend / webhook) | `src/lib/contact/server.ts`, endpoint `src/pages/api/contact.ts` |
| Structured data (schema.org) | `src/lib/structured-data.ts` |
| OG image, favicon, touch icon | `public/`, regenerate with `node scripts/generate-brand-assets.mjs` (needs Playwright) |

**Later Dutch version:** copy `src/content/en/` to `src/content/nl/`, translate it, register it in
`src/content/index.ts` (the `Content` type keeps the shape identical) and add localised routes.
No language switcher is shown yet.

## Configuration (environment variables)

See [`.env.example`](./.env.example). On Vercel: *Project → Settings → Environment Variables*, then redeploy.

| Variable | Default | Effect |
| --- | --- | --- |
| `SITE_URL` | empty | Real domain. Enables canonical URLs, absolute OG URLs and the sitemap. |
| `PUBLIC_ALLOW_INDEXING` | `false` | Indexing is only allowed when this is `true` **and** `SITE_URL` is set. |
| `PUBLIC_BOOKING_URL` | empty | If set, every "Request an introductory conversation" CTA links there instead of `/contact`. |
| `PUBLIC_ANALYTICS_ENABLED` | `false` | Loads Vercel Web Analytics and sends CTA events. |
| `CONTACT_TO_EMAIL` | `jan@inwardout.life` | Inbox for form requests. |
| `RESEND_API_KEY`, `CONTACT_FROM_EMAIL` | empty | When both are set, requests are emailed via Resend instead of FormSubmit. |
| `CONTACT_WEBHOOK_URL`, `CONTACT_WEBHOOK_TOKEN` | empty | When Resend is not set, POST JSON to this HTTPS webhook instead of FormSubmit. |
| `CONTACT_PROVIDER` | auto | Force `resend` or `webhook`. Forcing either one turns the FormSubmit default off. |

Server variables are read through `astro:env/server` and never reach the browser.

### Contact form behaviour

- **Default:** a valid request is emailed to `jan@inwardout.life` through FormSubmit (`https://formsubmit.co/ajax/jan@inwardout.life`), unless `CONTACT_TO_EMAIL` sets a different inbox. FormSubmit sends one activation email to that address. Until the link in it is opened, the form shows an error and asks the visitor to email Jan directly. Nothing is marked successful unless FormSubmit confirms the send.
- **Resend or webhook:** when those variables are complete they take priority over FormSubmit. Forcing `CONTACT_PROVIDER` to `resend` or `webhook` without a complete setup leaves the form inactive (`503`, and the "not active yet" notice).
- The success message appears **only** after the provider confirms delivery. Provider errors stay on the form.
- Validation is shared between browser and server (`validation.ts`). There is a honeypot field,
  a same-origin check, a body size limit, protection against double submission (button lock plus an
  idempotency key for Resend) and a fallback for posts without JavaScript (303 redirect to the result pages).
- No personal data is logged; on failure only the provider status is logged.

### Analytics and CTA events

Off by default; no analytics script is included at all. When `PUBLIC_ANALYTICS_ENABLED=true`, Vercel Web
Analytics (cookieless) is loaded and clicks on elements with `data-cta` are sent as event `cta_click`
with `{ cta, page }` only, for example `home-hero-primary`, `header-primary` or `start-closing-primary`.
The form only sends its status (`sent`, `error`, …). Form content and email addresses are never sent.

## Design notes

- Brand palette from the homepage mockup: cream `#F5F1E8`, forest `#253930`, accent orange `#D24100`.
  Headlines are Fraunces 72pt Soft Bold; UI and body are Figtree. Both are self-hosted from `public/fonts`
  (Latin subset, `font-display: swap`, SIL Open Font License).
- The header and footer use logo 07, Wordmark Vertical Lines (`src/assets/brand/`). The favicon is monogram 08.
- Photographs of Jan live in `src/assets/photos/` and are rendered with `astro:assets` `<Image>` (`Portrait.astro`),
  which emits resized WebP. Below-the-fold portraits use `loading="lazy"`.
- Minimal client JavaScript: mobile menu, FAQ accordion, form enhancement. Everything also works without JavaScript.
- `prefers-reduced-motion` is respected, focus is always visible, and there is a skip link.

## Origin

This code was first developed in the repository `Junalda/Anytimestarterspage` (branch `claude/elegant-gauss-20h40m`) and moved here as a clean start.
