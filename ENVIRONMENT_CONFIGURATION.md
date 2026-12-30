# RPSIT CONNECT — Environment Configuration

Refer to `.env.example` for the full list of supported environment variables.

## 1. Environment Profiles
- **Development (`APP_ENV=development`):** `COOKIE_SECURE=false`, SQLite or local PostgreSQL, `INTELLIGENCE_SCHEDULER_ENABLED=false`, `EMAIL_ENABLED=false`.
- **Staging (`APP_ENV=staging`):** HTTPS required (`COOKIE_SECURE=true`), `TRUSTED_HOSTS` and `ALLOWED_ORIGINS` set to staging domain, isolated staging PostgreSQL.
- **Production (`APP_ENV=production`):** Enforced by `Settings.validate_production_safety`:
  - `APP_DEBUG=false`
  - `COOKIE_SECURE=true`
  - `JWT_SECRET_KEY` and `STORAGE_SIGNING_SECRET` ≥ 32 characters without `CHANGE_ME`
  - `ALLOWED_ORIGINS` must not contain `*`
  - `TRUSTED_HOSTS` restricted to production hostnames

## 2. Generating & Rotating Secrets
Generate cryptographically random secrets:
```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```
Store secrets in the hosting provider's secret manager (never commit `.env`). To rotate `JWT_SECRET_KEY`, update the secret and redeploy (existing access/refresh sessions will require re-authentication).

## 3. Optional External Providers
- **Speech-to-Text (`SPEECH_*`):** `groq`, `openai`, or `openai_compatible` + `SPEECH_API_KEY`.
- **Vision (`VISION_*`):** `openai`, `groq`, or `openai_compatible` + `VISION_API_KEY`.
- **Classification (`CLASSIFIER_*`):** `openai`, `groq`, or `openai_compatible` + `CLASSIFIER_API_KEY`.
- **Email (`EMAIL_ENABLED=true`):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM_ADDRESS`.
- **Web Push (`PUSH_ENABLED=true`):** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
