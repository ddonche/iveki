# Iveki

Iveki is a social network for exploring ideas and sharing knowledge. This first version supports accounts, public profiles, following, and chronological posts.

## Run locally

Use Node.js 24 and PostgreSQL. An existing PostgreSQL database works, or start the included local development database with `docker compose up -d db`.

1. Copy `.env.example` to `.env` and set `DATABASE_URL` for your development database.
2. Run `npm ci`, then `npm run db:migrate`.
3. Run `npm run dev` and open [Iveki locally](http://localhost:3000).

Local development supports username and password for testing until a sign-in provider is configured. The local server saves avatar and banner uploads under `.data/media`. `npm test` compiles the app and exercises routes and migrations using an embedded PostgreSQL engine. The test suite uses its own temporary state.

## Google sign-in through Sheriff

Register Iveki as a **Confidential** application at [Sheriff Cloud Developers](https://sheriffcloud.com/developers). Use the exact `APP_ORIGIN/auth/callback` URL, which is `https://iveki.fly.dev/auth/callback` for the current Fly deployment. Configure the app's `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` in Fly Secrets. The Sheriff issuer is the default. `OIDC_ISSUER` and `OIDC_LABEL` allow a different OIDC provider in another environment.

**Join Iveki** starts the Sheriff authorization flow. After Google sign-in and consent at Sheriff, the first callback creates an Iveki account with a generated handle. Members can customize the public profile afterward. Iveki requests only OIDC identity and uses PKCE, state, nonce, and a signed ID token. Future sign-ins use the same Iveki account by matching the provider issuer and subject.

With SSO enabled, all new accounts join through the provider. Existing Iveki password accounts can still sign in through **Use an existing Iveki password**. Linking credentials to the same account is a separate feature.

## Deployment

Fly.io for the app and a dedicated Supabase project for PostgreSQL and object storage are the proposed hosted setup. The included Dockerfile builds the app and runs it as a non-root Node user. Set `APP_ORIGIN` to the canonical HTTPS origin, `PORT` to the internal port, and configure `DATABASE_URL` with verified TLS. For an IPv4 host, Supabase's session pooler is a connection option. Run `npm run db:migrate` against the target database before starting the first release or after adding migrations. The readiness endpoint checks that the required schema is present.

For profile images, set `SUPABASE_STORAGE_URL` to the Supabase project URL, `SUPABASE_STORAGE_BUCKET` to a private bucket, and `SUPABASE_STORAGE_KEY` to the server-side service-role JWT. If the bucket restricts upload MIME types, include `image/gif` for animated attachments and `audio/webm`, `audio/mp4`, `video/webm`, and `video/mp4` for recordings. Allow recording objects up to 8 MB. Leave the `iveki` database schema outside the Supabase Data API's exposed schemas. Configure secrets through the host, and set `TRUST_PROXY=1` only behind a trusted single proxy. The app exposes `/healthz` for readiness checks.

Production deploys run manually from the Deploy Iveki workflow on the protected main branch. The workflow tests the selected commit and requires approval in the production environment before Fly credentials are released. Keep direct Fly access for owner recovery.

See [Iveki architecture](docs/architecture.md) for the contracts and roadmap.
