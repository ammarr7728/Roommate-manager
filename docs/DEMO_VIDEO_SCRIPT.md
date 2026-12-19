# Demo video script (≈ 12–15 min)

Open three things side by side: the website, VS Code (the repo), and a DB viewer (e.g. the VS Code extension *SQLite Viewer* on `data/roommate.db`, or `sqlite3 data/roommate.db` in a terminal).

## 1. Intro (1 min)
Project name, team, tech: Node.js + Express (backend), SQLite (database), vanilla JS single-page app (frontend). Show the folder structure: `server/routes/*` = one file per subsystem (SS1…SS12), `public/js/pages/*` = the matching pages.

## 2. Student user — log in as a student (see `DEMO_ACCOUNTS.private.md`; do not show the password on screen)
Walk through every sidebar page; for each say which FR it covers and open the matching route file briefly:
| Page | Backend file | Show |
|---|---|---|
| Register / login / forgot password | `routes/accounts.js` | wrong password ×5 → account locked; reset link (start with `DEMO_MODE=true` so the link shows on the page) |
| Profile | `accounts.js` | edit phone; ID/email read-only |
| My House, Complaints | `routes/households.js` | complaint against a roommate + violated rule |
| Expenses | `routes/expenses.js` | add 100 EGP split 3 ways → 33.33/33.33/33.34; only creator can edit |
| Bills | `routes/bills.js` | students view only; status overdue |
| Payments | `routes/payments.js` | shared bill (custom/percent), record payment, receiver confirms, balance drops |
| Receipts, Reports | `routes/documents.js` | upload, link to bill, monthly report, export PDF |
| Supplies, Routines | `routes/household-mgmt.js` | duplicate warning, low-stock notification, rotation on completion |
| Visitors, Safety | `routes/safety.js` | visitor request, incident alert, **SOS** (1 click) |
| Access, House Rules | `routes/access.js`, `routes/rules.js` | student ID, entry hours, entry outside hours flagged; rule → violation → reward |
| Chat (open two browsers: Ammar + Aya) | `routes/communication.js` | real-time message via Server-Sent Events |
| Polls | `communication.js` | vote, change vote, results only after close |
| Notifications, Reminders | `routes/notifications.js`, `jobs.js` | preferences, snooze; click *Run jobs* below |

## 3. Dorm Admin — log in as the Dorm Admin (see `DEMO_ACCOUNTS.private.md`)
Dashboard, Households (create / assign / move / remove — try exceeding capacity), Complaints (review → Confirmed → request penalty), Bills (select household, add/edit/mark paid), Visitors (approve/reject), Incidents (acknowledge the SOS), Student IDs (verify). Show that the admin cannot see student-only pages and students cannot call admin endpoints (403).

## 4. Database live (required)
With the DB viewer open on `expenses`, `expense_shares`, `debts`: add an expense in the website → refresh the viewer → the 1 expense row + 3 shares + 2 debts appear. Repeat with a payment (`payments` row pending → confirmed, `debts.remaining` decreases) and a chat message (`messages`).

## 5. Backend explanation (3–4 min)
* `server/db.js` schema, `server/util.js` (auth token, `hid()` house scoping, `notify()`), `server/debts.js` (expenses and shared bills both create debts; settlements update them), `server/jobs.js` (reminders every 30 s; admin endpoint `POST /api/admin/run-jobs` runs them instantly).
* Run `npm test` — 28 end-to-end API tests, all green.

## 6. Prototype + deployment (1 min)
Open the Pages prototype link, click through; open the Render URL.
