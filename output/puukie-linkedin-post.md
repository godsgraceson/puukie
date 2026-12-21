What’s harder when you’re on campus late? Getting food to your hostel, or finding a ride back?

We’re building puukie for Pondicherry University. Your campus partner for food delivery and campus rides.

WHAT WORKS LOCALLY

• Students can browse menus, place a test food order, or request a ride as guests.
• Kitchens can accept orders and mark them ready. Approved riders can claim deliveries, and students can follow the status.
• Admins can approve riders and manage the catalog. Docker Compose runs the React site, Express API, and PostgreSQL together for local testing.

WHAT WE’RE BUILDING NEXT

Payments are on the roadmap. We’ll start with a sandbox for food orders. Puukie will calculate the total on the server and open a provider-hosted UPI or card checkout. A signed notification from the provider will confirm the payment, and repeat notifications will count only once. We’ll test failed payments, delayed confirmations, cancellations, and refunds before opening live checkout.

WHAT WOULD BREAK FIRST AT 1 MILLION DAILY USERS?

If one million people made 30 API requests each per day, that’s about 350 requests per second on average. A 10× lunch surge would bring it to about 3,500. Those are assumptions for a load test.

We’d start by caching menus, measuring checkout latency, and moving notifications to background workers. Order placement and rider claims would keep their database transactions. We’d also measure kitchen prep times and rider availability as we expand campus by campus.

Pondicherry University students, come try the demo, propose a fix, or build a piece of puukie with us. Swipe through the diagrams and pick an area.

A · Make hostel food ordering easier
B · Improve ride matching and pickup
C · Design a clearer payment or refund flow
D · Find the first bottleneck under load

Comment with your letter and one change you’d make. If you’ve scaled a marketplace or delivery app, what would you measure first?

#PondicherryUniversity #StudentBuilders #SystemDesign #BuildInPublic
