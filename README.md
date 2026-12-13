# Aarovee BC Service

## Local setup

1. Copy `.env.example` to `.env`. Fill in the MongoDB Atlas URI, a random `JWT_SECRET` of at least 32 characters, a base64-encoded 32-byte `GROUP_PASSWORD_ENCRYPTION_KEY` (for example, generate one with `openssl rand -base64 32`), and the initial administrator name, email, and password.
2. In Atlas, create a database user with only the permissions the app needs and allow network access only from the machine or hosting provider running the API.
3. Keep `.env` private. Never expose the MongoDB URI, JWT secret, group-password encryption key, or admin password in source control or a `VITE_` variable. Back up the encryption key securely: losing it prevents decrypting group passwords.
4. Run `npm run dev:all`. Vite runs the frontend and proxies `/api` requests to the Express API.

The API creates the configured initial administrator on first successful database connection. There is no public admin registration. Login sessions are stored in HttpOnly, SameSite cookies; HTTPS is required in production.

Set `VITE_API_ENABLED=false` only for local UI previews. That mode uses browser-local demo data and is not connected to MongoDB.

## Production build

Run `npm run build`, then start the combined API and built frontend with `NODE_ENV=production npm start`. The app serves its frontend and `/api` from the same origin, and listens on the host-provided `PORT` (falling back to `API_PORT` or 3001 locally). Configure production environment variables in the hosting provider (do not upload `.env`), use HTTPS, set `CORS_ORIGIN` to the deployed origin, set `VITE_API_ENABLED=true` before the frontend build, and set Atlas network access to the API host.

The frontend and API are built together. Deploy the project with production dependencies and the generated `dist/` and `dist-server/` folders. `npm run api:check` and `npm run lint` provide standalone code checks.

## Current functionality and limitations

- The same password field is used for both roles: a group password opens that group's read-only member view, while the administrator password opens the admin dashboard at `/admin`. Group passwords must be unique and different from the administrator password.
- Admins can manage group and member details and assign multiple ranks to members. Group passwords are encrypted at rest and shown only in the authenticated admin interface. Changing a group's password invalidates existing member sessions. Existing groups need a password set by editing them before members can sign in.
- Configure regular Atlas backups and rotate any database credential that was pasted into a shareable or tracked file.
