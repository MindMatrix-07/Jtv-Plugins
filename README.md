# Jio-linked personal channel accounts

## Website stream preview

Play beside channel Status opens an isolated browser player. The server returns a saved source only after validating the account and channel ownership (or administrator session). No public source endpoint or media proxy is added. HLS.js 1.7.4 is pinned and bundled locally with its license; browsers with native HLS can fall back to it. M3U playlists provide a channel selector for HLS entries. Stream links are never inserted into page URLs or the channel list, but the authorized browser necessarily receives them for playback.

The source must support HTTPS and browser CORS. Custom headers that browsers prohibit cannot be reproduced; native HLS cannot attach custom headers. The player reports these limits, unsupported media, blocked requests, and timeouts. Closing or stopping destroys playback and aborts pending loads. Only the isolated /player page allows media connections to arbitrary HTTPS sources; dashboard CSP remains restricted.

## Contributors

- [MindMatrix-07](https://github.com/MindMatrix-07) — project owner and direction.
- [Codex (OpenAI)](https://github.com/codex) — AI-assisted development and testing.
- [F-e-n-y-x and upstream contributors](https://github.com/F-e-n-y-x/JioTV-AndroidTV-) — original Android app.
## Policies and app agreement

Public pages at /privacy and /terms explain account and channel data, administrator access to saved links, current retention and deletion controls, and responsibility for user-added streams. No contact information is published. App 2.0.43 requires an unchecked agreement box before account fields appear; this is a per-dialog gate, with no separate uploaded consent-history record.

## Account recovery

Forgot ID and Forgot password on the public sign-in page (and in app 2.0.43) open `/recover?mode=id` or `/recover?mode=password`. Both verify the registered mobile number through the existing rate-limited OTP service. An ID is returned only after successful verification. Password recovery then provides a five-minute, single-use grant to set a new password; the current password cannot be displayed.

Recovery challenges are purpose-bound and separate from signup challenges. Grant hashes, expiry and the verified Auth UUID live in a service-only table with RLS and no browser grants. The server atomically claims the grant before changing the password through Auth's admin API. It accepts no client-selected account ID/phone at reset time. Older portal access tokens are rejected using a password-change cutoff; installed channel credentials and saved channels are retained. Administrators continue using the separate environment-managed sign-in and cannot reset that password through mobile recovery.

Endpoints: `POST /api/account/recovery/send` (`phone`, `kind`); `POST /api/account/recovery/verify` (`challengeId`, `kind`, `otp`); `POST /api/account/recovery/reset` (`resetTicket`, `password`, `confirmPassword`). No password or reset grant is put into a URL or persistent browser storage. Real OTP delivery must be checked by the account owner; automated recovery tests use the local simulated identity service.

The public website now accepts the account ID and password created in the Android app. The main JTV Channels plugin is built into app 2.0.40-custom and newer; ordinary users do not copy plugin URLs or access keys.

1. Sign in to Jio in the Android app with your own number.
2. Open Custom channels > Main channel plugin > Create my channel account.
3. Verify the prefilled Jio number with one code and choose a password. The app displays a stable JTV-... ID and connects the main plugin automatically.
4. Sign in on the public website using that ID and password to manage your own channels.
5. The app receives the user's channels plus any admin-shared/assigned channels when it refreshes.

The website defaults to user sign-in. Administrator sign-in at `/admin` opens the admin workspace, where Review links reveals source URLs and headers for any channel. Users cannot inspect another user's sources or assign themselves global access.

## Jio connection for channel details and EPG

In Add/Edit channel, use **Jio channel details & EPG** to sign in to Jio with your number and code. This retains a usable Jio session for channel search and guide requests. Typing a channel name shows matches; one exact match links automatically, while ambiguous matches require selection. Selecting a match copies the Jio name, logo, category, language, channel number, STB number, aspect ratio and EPG channel ID, and loads today's current/upcoming programmes in IST. The custom stream URL and its headers remain unchanged.

The portal and Jio sign-ins serve different purposes: ID/password or admin credentials authorize portal access, while the Jio connection links a verified number to the channel-linking flow. The catalogue and EPG are public Jio data and do not require authentication tokens. Sessions belong to the signed-in Auth UUID; users and administrators connect independently. The backend encrypts Jio credentials using AES-GCM with the account UUID as authenticated data and a key derived from its server-only service credential. The browser receives only connection status and a masked phone. The session table has RLS enabled with no client grants. Rotating the service credential requires users to reconnect Jio.

New app account registration retains its verified Jio session after the account password authenticates successfully. Existing accounts can connect from the website. Sessions expire after at most 12 hours (earlier if the access token says so); reconnect when expired or rejected by Jio. Disconnect removes the saved connection. Existing channel metadata remains saved. EPG preview does not replace the app's guide sources: the plugin supplies `jioChannelId`, which the app uses to associate its programme guide with your custom stream.

Authenticated routes under either `/api/account` or `/api/admin`: `GET/DELETE /jio/connection`, `POST /jio/connect/send`, `POST /jio/connect/verify`, `GET /jio?q=…`, `GET /jio/epg?channelId=…`. OTP sending is a deliberate user action. Automated tests use a simulated Jio identity service; real OTP delivery and a real connected Jio lookup require the account owner.

Jio's public CDN returns HTTP 450 to both Supabase and Vercel cloud fetches, including Mumbai. Website catalogue and guide requests therefore run directly from the user's browser. Jio explicitly enables CORS for these public endpoints; these requests use `credentials: omit`, no custom authentication headers, and no referrer. A same-origin `/jio/source` request first validates the portal login and the saved Jio connection. Saved Jio credentials never leave the backend. The public catalogue and guide themselves do not require those credentials. The website CSP permits connections only to its own origin and the exact official Jio CDN host. This requires the user's network to reach Jio; a blocked network gets a specific error rather than an empty channel list.

## Identity and ownership

A phone number sent by a client is not trusted as proof. Account creation requires successful server-side verification of a Jio OTP with a time-limited, rate-limited challenge. The app prefills the number from its Jio phone sign-in. Shared server-login credentials cannot establish a personal phone identity; those users must first sign in with their own Jio number. Jio credentials are retained only as encrypted sessions in the server-managed connection table for channel lookup and EPG; they are never returned to browser clients or written into user profiles.

Supabase Auth handles password hashing and sessions. An internal, deterministic email identifier derived from the verified phone is used solely for Auth's password grant; it is not a contact address and no email is sent. The real Jio number, public account ID and Auth user UUID are mapped in the private jtv_users table. Passwords and OTP values are not stored in application tables or APK preferences. Existing IDs are retained for an already registered phone. Existing accounts are not silently password-reset by registration.

Per-user channel writes force the main plugin, owner UUID and private audience on the server, regardless of client-supplied ownership or audience fields. Admin edits preserve ownership. Table and RPC access remain revoked from anon/authenticated roles; the authenticated backend applies ownership checks using the Auth user UUID, not user-editable JWT metadata. New identity/ownership lookups are indexed.

Account routes: POST /api/account/jio/send; POST /api/account/jio/register; POST /api/account/login; GET /api/account/session; GET /api/account/state; POST /api/account/channels; DELETE /api/account/channels/:id. Browser sessions use a separate HttpOnly user cookie. Native sign-in receives an encrypted-at-rest plugin credential in the app; browsers do not receive that credential. Admin review: GET /api/admin/channels/:id/review.

Validation: tests use a simulated Jio verifier and never send real codes. Initial live Jio OTP delivery and physical TV signup need to be checked by the account owner. Supabase's advisor currently reports that project-level leaked-password checking is disabled; this can be configured in Auth settings. See https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection .

---

# JTV Plugins control room

The public `/` page is for user ID/password sign-in. Administrators sign in separately at `/admin`.

Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_AUTH_SECRET` in Vercel's production environment settings. Store the password and proof as secrets; never put them in public assets or Git. Redeploy after changing them. `.env.example` contains placeholders only.

The proxy checks the environment password and signs its HttpOnly admin cookie. Changing that password invalidates existing admin cookies. The backend requires a private proxy proof whose SHA-256 hash is configured in `server/index.ts`, along with the fixed Supabase admin user UUID. If rotating `ADMIN_AUTH_SECRET`, update that hash and deploy the backend too. The first successful login synchronizes the configured admin's Supabase Auth password with the environment password. Direct backend login without the proof is rejected, and legacy admin setup is disabled.

Vercel admin portal and compatible channel-provider API for the MindMatrix JTV Android app (2.0.39-custom and newer).

- Create plugins and copy their install URLs.
- Manage channels with Jio name/logo/category/language/number/EPG lookup.
- Share a channel with all enabled users of its plugin, or assign it to selected users.
- Issue one-time user/plugin access keys and revoke them when needed.
- Keep saved stream URLs and upstream headers out of catalogue responses and admin tables/forms. A blank stream field on edit preserves the existing value.

## Deployment

This repository is connected to Vercel. It serves the static files in public/ and the serverless proxy in api/handler.js. No Vercel database credentials are required: the proxy calls the authenticated Supabase Edge Function jtv-plugins on the configured project. SUPABASE_URL can optionally override the project URL in the proxy.

Supabase hosts Auth, the PostgreSQL tables and the Edge Function. The server source is server/index.ts plus server/backend.js; deploy both as the jtv-plugins function. JWT gateway verification is disabled because the function performs its own authentication for both admin JWTs and opaque plugin keys. Every sensitive route validates authentication. Never remove these application checks.

The initial schema is in supabase/migrations/. It enables RLS on all tables and denies direct table/RPC access to anon and authenticated roles. The Edge Function uses its server-injected SUPABASE_SERVICE_ROLE_KEY; this key is never sent to Vercel clients or included in this repository.

The first admin sets a password using the private one-time setup link provided separately. Only the admin_email in jtv_settings is permitted to sign in. The setup credential is stored only as a SHA-256 digest and is disabled after initialization. Admin sessions use HttpOnly, SameSite=Strict cookies; production cookies are Secure. Admin mutations also require a same-origin request.

## App setup

1. Add a user in Users & access.
2. Add channels and choose All users or Specific users.
3. Issue an access key for that user and plugin; copy the key before closing the one-time display.
4. In the Android app open Settings > Manage custom channels > Install channel plugin.
5. Enter the copied HTTPS plugin URL and user access key.

Plugins refresh on app foreground start or manual refresh. Metadata is cached; playback resolves online with membership checked again. Keys are stored hashed on the backend, and the Android app stores its key encrypted with Android Keystore.

Plugin routes:

- GET /api/plugin/:slug/manifest
- GET /api/plugin/:slug/channels
- POST /api/plugin/:slug/play, JSON body {"channelId":"..."}

All require Authorization: Bearer <user-access-key>. Never put an admin credential in the APK. Responses use private, no-store caching. This keeps links out of the app UI and persisted plugin catalogue, but does not make playback URLs impossible to inspect or provide DRM or legal immunity.

## Development and checks

Node 22 or later; no runtime npm dependencies.

```
npm run check
npm test
npm run dev
```

Local sample-data preview (no production database mutations):

```
node scripts/dev.mjs --demo
```

The sample preview prints its local-only test credentials and labels the UI Local preview. Production ships with no sample channels/users/keys. Browser QA outputs are ignored under output/playwright/.
