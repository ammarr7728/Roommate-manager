# Deployment (free)

## Website — Render.com (free web service)
1. Push the repo to GitHub (public).
2. On https://render.com → **New → Blueprint** → pick the repository. `render.yaml` already holds the settings
   (build `npm install`, start `npm start`, health check `/api/health`).
   *(Manual alternative: New → Web Service, Runtime Node, Build `npm install`, Start `npm start`, Plan Free.)*
3. Wait for the first deploy. The app seeds demo data automatically on first start.
4. Open `https://<your-service>.onrender.com` — log in with the demo accounts (kept privately by the team; on Render the passwords are in the service Environment tab: `ADMIN_PASSWORD`, `STUDENT_PASSWORD`).

Notes
* Free instances sleep after ~15 min idle (first request takes ~30 s) and the SQLite file is reset on each redeploy — fine for a demo, the seed data is recreated.
* Environment variables: `SESSION_SECRET` (any long random text), `DEMO_MODE=true` (shows the password-reset link on screen instead of e-mailing it), `DB_PATH` (optional database file path).

## UI prototype — GitHub Pages
The folder `prototype/` is a static, clickable copy of every page (no backend needed).
Repo → **Settings → Pages → Deploy from a branch → `main` / `/prototype`**. The link will be `https://<user>.github.io/<repo>/`.
Rebuild it after UI changes: start the server on a fresh DB, then `BASE=http://localhost:3000 node scripts/build-prototype.js`.
