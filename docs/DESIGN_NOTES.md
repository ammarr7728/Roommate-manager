# Design notes & assumptions

* **Two roles.** Student and Dorm Admin (the "house admin" of the updated requirements). The Maintenance Worker role was removed in the feedback round, so it is not implemented.
* **Bills vs. shared bills.** *Bills* (FR 6: rent, electricity, water, gas, internet) are created and managed only by the Dorm Admin; students view them. *Shared bills* (FR 7) are created by a student who paid and wants the others to pay their part.
* **Debts are the single source of truth for money.** An expense (FR 5) or a shared bill (FR 7) creates one `debts` row per sharer (debtor → payer). A payment (FR 8) is recorded by the debtor, confirmed by the receiver, and only then reduces `debts.remaining`. Balances (FR 5.5, 8.4) are the net of open debts per roommate pair. A student with open debts cannot be removed from a house (FR 3.5).
* **Edit rules.** Only the creator may edit or delete an expense/shared bill, and only while no payment exists for it.
* **Complaints → penalties.** A complaint about a roommate must reference one of the house rules. When the admin marks it *Confirmed* they may request a penalty, which creates a pending violation of that rule.
* **Polls.** One vote per member, changeable until the poll closes; counts are visible to everybody only after it closes (manually by the creator or automatically at the deadline).
* **Routine rotation.** When the assignee completes a rotating routine it moves to the next member (by user id order); completed routines re-open automatically in the second half of the next cycle.
* **Visitors.** Request → admin approves/rejects → host checks in/out. A visitor still inside 1 hour after the planned departure is flagged *overstay* and the host and admin are notified.
* **Student ID photos** are visible only to their owner and the admin (NFR 4.5).
* **Notifications.** Created by the server for events and by `server/jobs.js` for time-based ones (bill due in 2 days / overdue, payment due tomorrow, unpaid debt, overdue chore, reminders, poll deadline, overstay). Safety alerts cannot be switched off.
* **Password reset.** There is no mail server in the free hosting, so in `DEMO_MODE` the reset link is shown on screen (and printed in the server log). Plug SMTP into `routes/accounts.js` for production.
* **Deployment note.** SQLite is a file; on a free Render instance it resets on redeploy and the demo data is re-seeded.
