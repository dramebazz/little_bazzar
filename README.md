# Little Bazaar

A simple reselling storefront with a customer catalog, cash-on-delivery checkout, and a private seller area for products and orders.

## Development commands

- `pnpm dev` starts the local development server on `PORT` (default `3000`).
- `pnpm check` runs TypeScript checks.
- `pnpm test` runs the automated tests.
- `pnpm build:static` builds the Vite storefront for Vercel into `dist/public`.
- `pnpm build` builds the standalone storefront and server bundle.
- `pnpm admin:hash-password` prompts for a password twice without echoing it, then prints its salted scrypt hash.

## Vercel + MongoDB Atlas

The Vercel deployment serves the Vite storefront from `dist/public` and routes `/api/*` to `api/[...path].ts`. Node.js 22 is pinned in `package.json`; the SPA fallback leaves API paths available to the serverless function.

Create a MongoDB Atlas database (for example, `little_bazaar`) and a database user that can access only that database. Set `MONGODB_URI` to the connection string with the database name in its path, for example `mongodb+srv://…@cluster.example.net/little_bazaar?retryWrites=true&w=majority`. Allow the Vercel deployment to reach the cluster through Atlas Network Access. Prefer restricted IP access where practical; if your hosting plan does not provide fixed egress IPs and broad access is unavoidable, use a dedicated least-privilege database user and a strong password.

Set these four variables in Vercel **Production** (and in **Preview** if you want preview deployments to use the database):

| Variable | What to enter |
| --- | --- |
| `MONGODB_URI` | The private Atlas connection string, including the database name. |
| `APP_SESSION_SECRET` | A fresh secret from `openssl rand -hex 32`. |
| `STORE_ADMIN_EMAIL` | The one email address allowed to manage the shop. |
| `STORE_ADMIN_PASSWORD_HASH` | Run `pnpm admin:hash-password` in a terminal, then paste the printed hash—not the original password. |

Product photos are compressed and stored with the product document. Small cached thumbnails are used in catalog, admin, and order views; full product photos load on the detail page. Existing MongoDB and MySQL products get thumbnails generated when those views are next loaded. The admin form accepts up to five JPG, PNG, WEBP, or GIF photos (up to 3 MB each before compression) and an optional HTTPS YouTube, Vimeo, or direct MP4/WEBM/OGG video URL. No separate media-storage service is required. Admins can cancel shipped orders with a reason, but delivered orders cannot be cancelled; cancelling an already-shipped order does not add the item back to stock. Only cancelled orders can be permanently deleted, and their line items are removed with them.

For MySQL deployments, apply the schema changes with `pnpm db:migrate` after setting `DATABASE_URL`.

### Customer email links

Password reset and passwordless sign-in links are sent through Gmail SMTP; no paid email provider is required. Use a personal Gmail account with 2-Step Verification enabled and create an [App Password](https://support.google.com/accounts/answer/185833). Add these server-only variables to Vercel Production (and Preview if used):

| Variable | What to enter |
| --- | --- |
| `GMAIL_USER` | The Gmail address that will send reset links. |
| `GMAIL_APP_PASSWORD` | The Google App Password, not your normal Gmail password. |
| `PUBLIC_APP_URL` | The deployed site origin, such as `https://your-store.vercel.app`. |

Reset links expire after 30 minutes; sign-in links expire after 15 minutes. Both can only be used once, and sign-in link requests are rate-limited per email address. Never put secrets in source files or prefix them with `VITE_`.

The optional map and auxiliary-service variables are documented in `.env.example`. Email/password sign-in does not require third-party identity credentials.

## Deploy

From the extracted project directory:

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build:static
pnpm dlx vercel link
pnpm dlx vercel deploy --prod
```

After adding the four required variables, redeploy and verify `https://<your-vercel-domain>/api/health`, open `/admin`, sign in with the configured owner email/password, add a product, then place a test cash-on-delivery order. The source ZIP contains no Atlas URI, session secret, password or live hosting credentials.
