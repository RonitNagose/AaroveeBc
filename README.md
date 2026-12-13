# Aarovee BC Service

## Local setup

1. Copy `.env.example` to `.env`. Fill in the MongoDB Atlas URI, a random `JWT_SECRET` of at least 32 characters, a base64-encoded 32-byte `GROUP_PASSWORD_ENCRYPTION_KEY` (for example, generate one with `openssl rand -base64 32`), and the initial administrator name, email, and password.
2. In Atlas, create a database user with only the permissions the app needs and allow network access only from the machine or hosting provider running the API.
3. Keep `.env` private. Never expose the MongoDB URI, JWT secret, group-password encryption key, or admin password in source control or a `VITE_` variable. Back up the encryption key securely: losing it prevents decrypting group passwords.
4. Run `npm run dev:all`. Vite runs the frontend and proxies `/api` requests to the Express API.

The API creates the configured initial administrator on first successful database connection. There is no public admin registration. Login sessions are stored in HttpOnly, SameSite cookies; HTTPS is required in production.

Set `VITE_API_ENABLED=false` only for local UI previews. That mode uses browser-local demo data and is not connected to MongoDB.

## Deploy on Vercel

Import the GitHub repository as a Vercel project. `vercel.json` runs `npm run build:vercel`, which builds the frontend and copies its static files into `public/`; the Express app is exported for Vercel Functions. Configure these environment variables in Vercel (never upload `.env`):

- `MONGODB_URI`: Atlas connection string. Keep the existing database name if you want to use current data.
- `JWT_SECRET`: random value of at least 32 characters.
- `GROUP_PASSWORD_ENCRYPTION_KEY`: use the same key as the existing deployment to preserve group-password access.
- `VITE_API_ENABLED=true`: required at build time.
- `CORS_ORIGIN`: deployed site origin.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME`: only required to create the first admin. When using the existing database, retain its existing admin account.

Allow the Vercel deployment to connect to Atlas, preferably using static outbound IPs where available. Vercel supplies `PORT`; the local server falls back to `API_PORT` or 3001. After deployment, check `/api/health`, `/`, and `/admin`.

For a traditional Node host, run `npm run build` and `NODE_ENV=production npm start`. `npm run api:check` and `npm run lint` provide standalone code checks.

## Current functionality and limitations

- The same password field is used for both roles: a group password opens that group's read-only member view, while the administrator password opens the admin dashboard at `/admin`. Group passwords must be unique and different from the administrator password.
- Admins can manage group and member details and assign multiple ranks to members. Group passwords are encrypted at rest and shown only in the authenticated admin interface. Changing a group's password invalidates existing member sessions. Existing groups need a password set by editing them before members can sign in.
- Configure regular Atlas backups and rotate any database credential that was pasted into a shareable or tracked file.
