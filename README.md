# 🏠 Roommate Manager

A web application that helps university students living in shared dorm apartments manage their household:
expenses and bills, payments between roommates, supplies and chores, visitors and safety, entry schedule, house rules,
group chat/polls and notifications — with a separate area for the **Dorm Admin**.

**Course:** CSE251 – Software Engineering · Faculty of Computer Science & Engineering, Alamein University

| Link | URL |
|---|---|
| 🌐 Live website | _add the Render URL here_ |
| 🎬 Demo video | _add the video link here_ |
| 🎨 Clickable UI prototype | _add the GitHub Pages link here_ (folder `prototype/`) |

## Team

| Member | Subsystems (branch) | Functional requirements |
|---|---|---|
| Sondos | SS1 Accounts · SS2 Households (`sondos`) | FR 1–4 |
| Abdo | SS3 Expenses · SS4 Bills (`abdo`) | FR 5–6 |
| Ammar | SS5 Payments · SS6 Documents (`ammar`) | FR 7–10 |
| Aya | SS7 Household Management · SS12 Visitors & Safety (`aya`) | FR 11–12, 21–22 |
| Jana | SS8 Access · SS9 Rules (`jana`) | FR 13–16 |
| Shada | SS10 Communication · SS11 Notifications (`shada`) | FR 17–20 |

## Tech stack
* **Frontend:** HTML + CSS + vanilla JavaScript single-page app (`public/`)
* **Backend:** Node.js + Express REST API (`server/`), real-time chat & alerts with Server-Sent Events
* **Database:** SQLite via the `node:sqlite` module built into Node 22.5+ (`data/roommate.db`, created and seeded automatically)
* **Architecture:** one route module per subsystem (`server/routes/*.js`) ↔ one page module (`public/js/pages/*.js`); shared helpers in `server/util.js`, `server/debts.js`, background reminders in `server/jobs.js`

## How to run
Requirements: **Node.js 22.5+ (22 LTS or newer)**

```bash
git clone <repo-url>
cd roommate-manager
npm install
npm start            # → http://localhost:3000
```
The database file is created on the first start and filled with demo data (`npm run seed:reset` wipes and re-seeds).
Run the automated API tests with `npm test`.

### Demo accounts
| Role | Email | Password |
|---|---|---|
| Dorm Admin | `admin@aiu.edu.eg` | `Admin@123` |
| Student (Palm House) | `ammar.moustafa.2025@aiu.edu.eg`, `aya.ali.2025@aiu.edu.eg`, `abdurahman.mohmmed.2025@aiu.edu.eg`, `jana.abdelal.2025@aiu.edu.eg` | `Student@123` |
| Student (Olive House) | `shada.shabaan.2025@aiu.edu.eg`, `sondos.ali.2025@aiu.edu.eg` | `Student@123` |
| Unassigned student | `nour.hassan.2025@aiu.edu.eg` | `Student@123` |

To try registration use the unregistered resident ID `24100620` with any `@aiu.edu.eg` email. All IDs and names in the seed data are demo data.

## Features by user type
**Student** – profile · expenses (equal split) · bills (view) · shared bills (equal / custom / %) · payments & settlement confirmation · receipts · reports + PDF · supplies with low-stock alerts · chores with rotation · visitor requests · incident reporting + SOS · student ID · entry hours / guests / entry log · house rules, penalties, rewards · complaints · group chat with files · polls · notifications + preferences · reminders with snooze.

**Dorm Admin** – create households · assign / move / remove students (capacity and unpaid-balance checks) · review complaints and request penalties · manage bills · approve visitors · handle incidents/SOS · verify student IDs.

## Requirement → code map
| Subsystem | Backend | Frontend |
|---|---|---|
| SS1 Accounts (FR 1–2) | `server/routes/accounts.js` | `public/js/pages/accounts.js` |
| SS2 Households (FR 3–4) | `server/routes/households.js` | `public/js/pages/households.js` |
| SS3 Expenses (FR 5) / SS4 Bills (FR 6) | `routes/expenses.js`, `routes/bills.js` | `pages/expenses.js` |
| SS5 Payments (FR 7–8) / SS6 Documents (FR 9–10) | `routes/payments.js`, `routes/documents.js`, `server/debts.js` | `pages/payments.js` |
| SS7 Household Mgmt (FR 11–12) | `routes/household-mgmt.js` | `pages/household-mgmt.js` |
| SS12 Visitors & Safety (FR 21–22) | `routes/safety.js` | `pages/safety.js` |
| SS8 Access (FR 13–14) / SS9 Rules (FR 15–16) | `routes/access.js`, `routes/rules.js` | `pages/access.js` |
| SS10 Communication (FR 17–18) / SS11 Notifications (FR 19–20) | `routes/communication.js`, `routes/notifications.js`, `server/jobs.js` | `pages/communication.js`, `pages/notifications.js` |

Non-functional requirements covered: role-based access control on every endpoint, salted `scrypt` password hashes, account lock after 5 failed logins, input validation on server and client, file-size/type limits, responsive layout, urgent alerts pushed in real time.

## Documentation
* [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) – free hosting (Render + GitHub Pages)
* [`docs/DEMO_VIDEO_SCRIPT.md`](docs/DEMO_VIDEO_SCRIPT.md) – what to show in the demo video
* [`docs/DESIGN_NOTES.md`](docs/DESIGN_NOTES.md) – design decisions and assumptions

## Git workflow
`main` holds the integrated project. Every member has a branch named after them (`sondos`, `abdo`, `ammar`, `aya`, `jana`, `shada`) containing the commits for their subsystems; branches are merged into `main` by pull request.
