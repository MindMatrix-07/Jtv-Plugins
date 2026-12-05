# JTV Plugins control room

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
