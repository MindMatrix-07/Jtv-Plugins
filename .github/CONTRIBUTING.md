# Contributing

Use a Git commit email associated with your GitHub account, or your GitHub-provided noreply address. A display name alone does not link a commit to your account. Never use the `your-email@example.com` placeholder.

Before submitting changes, run `npm run check` and `npm test`. Use `node scripts/dev.mjs --demo` for local browser checks with sample identities; never use real phone OTPs or account passwords in automated tests. Check both colour modes and a narrow mobile viewport when changing the interface.

Keep secrets out of commits. Browser preview must retain channel ownership checks, and source URLs must stay out of dashboard state and page URLs. Changes to `server/backend.js` also require an Edge Function deployment; a website deployment alone does not update that function.

Attribute AI-assisted work accurately. Codex is OpenAI's coding agent, represented on GitHub by [@codex](https://github.com/codex). Preserve the existing upstream credits and licences.
