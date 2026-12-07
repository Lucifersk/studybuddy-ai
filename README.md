# Buddy AI

A clean full-stack starter running on
[vinext](https://github.com/cloudflare/vinext), with optional Cloudflare D1 and
Drizzle support.

## Prerequisites

- Node.js `>=22.13.0`

## Quick Start

```bash
npm install
npm run dev
npm run build
```

This starter does not use `wrangler.jsonc`.

## Groq AI setup

Put `GROQ_API_KEY` in an ignored `.env.local` file for local development, then restart `npm run dev`. Set the same secret in the hosting provider's server environment for deployment. Never use a `NEXT_PUBLIC_` prefix or commit the key.

```dotenv
GROQ_API_KEY=your_key_here
```

With that key present, the `auto` provider setting uses Groq for notes/PDF flashcards and quizzes, lecture notes and chapters, Ask Buddy, and lecture transcription. Text requests use `openai/gpt-oss-20b` with structured JSON; audio uses `whisper-large-v3-turbo`. You can select providers separately with `STUDY_GENERATION_PROVIDER`, `LECTURE_NOTES_PROVIDER`, and `TRANSCRIPTION_PROVIDER`, or override model IDs using the Groq variables in `.env.example`. Groq text model overrides must support strict JSON schema output.

## Included Shape

- edit site code under `app/`
- `.openai/hosting.json` declares optional Sites D1 and R2 bindings
- `vite.config.ts` simulates declared bindings for local development
- `db/schema.ts` defines the user-owned study persistence model
- `drizzle/` contains the D1 migrations applied by Sites at deployment
- `drizzle.config.ts` supports local migration generation when needed

## Google and email login

Authentication now uses Supabase Auth. Set `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `.env.local`; use the project's
publishable key, never its service-role key. Restart `npm run dev` after editing
the environment. The `/login` page offers Google OAuth and email OTP. The
existing app helper names in `app/chatgpt-auth.ts` are retained temporarily for
call-site compatibility; identity is now verified with Supabase `getUser()`.

In Supabase Auth settings:

1. Enable Google and enter the Client ID and Client Secret from Google Cloud.
   Set Google's authorized redirect URI to the Supabase callback URL shown in
   the Supabase Google provider settings.
2. Enable the Email provider. The app calls `signInWithOtp` and verifies a
   six-digit token, but Supabase's default email template sends a sign-in link.
   Configure a custom SMTP sender first: Supabase Dashboard → Authentication →
   Emails → SMTP Settings. The dashboard does not allow editing template bodies
   while the default SMTP sender is in use. Then edit **both** Authentication →
   Emails → Templates → **Magic link or OTP** and **Confirm sign up**. Replace
   the link in each body (`{{ .ConfirmationURL }}`) with a visible code, for
   example `<p>Your Buddy AI code: <strong>{{ .Token }}</strong></p>`. Use a
   suitable subject such as `Your Buddy AI sign-in code` or `Confirm your Buddy
   AI account`. The first template is used for existing users; the second can
   be used for newly created users. Save both and request a fresh code; an
   email sent before the change will still contain its old sign-in link. Do
   not put SMTP credentials or Supabase secret keys in `NEXT_PUBLIC_*` values.
3. Set the Site URL to the deployment origin. Add
   `http://localhost:3000/auth/callback` and
   `https://YOUR-DOMAIN/auth/callback` to the redirect allow list.

The `/auth/start` route opens the same-origin login page. Google returns through
`/auth/callback`; email OTP verification signs in within the browser. The
`proxy.ts` refreshes session cookies before server pages and APIs read them.
Never use an email address supplied by a browser request as the ownership key;
use the verified Supabase user ID.

**Existing data:** Previous ChatGPT Sites user IDs differ from Supabase IDs.
Saved data will not appear under a new Supabase account until a deliberate,
verified identity migration is performed. Do not auto-link by matching email.

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the vinext build output
- `npm test`: build the starter and verify its rendered loading skeleton
- `npm run db:generate`: generate Drizzle migrations after schema changes

## Study persistence

Authenticated study data is still stored in the Sites-managed Cloudflare D1
binding named `DB`. Guest sessions never write to D1. Every protected API route
derives its owner ID from the verified Supabase session; no client-provided
user ID is accepted.

### Vercel deployment

The app can also be built with Next.js for Vercel while keeping the existing D1
database. `vercel.json` selects `npm run build:vercel` as its build command. The server
bundle routes D1 calls through the authenticated `/__internal/d1` endpoint in
`worker/index.ts`; the browser never receives the database token.

Set these server-only environment variables in Vercel:

- `CLOUDFLARE_D1_PROXY_URL` — the HTTPS URL of the Cloudflare Worker ending in
  `/__internal/d1`.
- `CLOUDFLARE_D1_PROXY_TOKEN` — a random token of at least 32 characters.

Set the same token as the Cloudflare Worker secret `BUDDY_D1_PROXY_TOKEN`. The
Worker must retain its `DB` D1 binding. Never prefix either token with
`NEXT_PUBLIC_`. Deploy the updated Worker before routing production traffic
through Vercel. D1 remains the source of saved study data, so no data copy is
needed for this hosting move.

Set `GUEST_QUOTA_HASH_SECRET` to a separate random value of at least 32
characters in both Vercel and the current Cloudflare runtime. It is used to
hash anonymous-user IP quota keys and must not be committed to the repository.

For audio segments above Vercel's default function request limit, enable
`VERCEL_SUPPORT_LARGE_REQUEST_BODY=1` and configure the transcription function
to use Node.js with 4 GB performance memory in Vercel. The code caps each audio
request at 20 MiB and each audio segment at 19 MiB to leave room for multipart
form data. These larger Vercel limits are platform settings and must be enabled
in the Vercel project before large segments can reach the route.

After changing `db/schema.ts`, run `npm run db:generate`, inspect the generated
SQL under `drizzle/`, and include it with the deployment. Sites applies those
migrations to the managed D1 database. The original PDF binary is not stored;
Buddy AI persists the extracted text actually studied plus filename, page, mode,
range, and word-count metadata.

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)
