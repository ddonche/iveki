# The Inoran Digital Economy

## Overview

The **Republic of Inora** (`p/republic-of-inora`) will establish a functioning digital economy within Iveki as part of its broader experiment in participatory governance, economics, and civic education.

The economy uses a native digital currency: the **Inoran Mark** (plural **Inoran Marks**, provisional code **IM**). Unlike cryptocurrency, Inoran Marks operate entirely within Iveki’s infrastructure without blockchain technology, mining, external wallets, or transaction fees.

Although the currency is simulated, the productivity, commerce, scarcity, economic decisions, and their consequences arise from real human participation.

---

## Five-Metric Separation

Inoran Marks operate independently of Iveki’s participation, recognition, and privilege systems:

- **Statistics** record raw lifetime activity totals.
- **Points** measure lifetime participation (never decrease when currency is spent). New posts, forum topics, and replies each earn one point and zero Inoran Marks.
- **Achievements** recognize milestones and accomplishments.
- **Reputation** reflects peer-evaluated contribution quality and unlocks privileges.
- **Inoran Marks (IM)** represent spendable economic resources.

Currency can **never** be used to purchase reputation, moderation authority, or earned privileges.

---

## Founding Monetary Policy

- **Initial supply:** **1,000,000,000.000 Inoran Marks**, deposited into the **National Treasury**.
- **Precision:** Divisible into thousandths (`0.001 IM`), stored internally as exact 64-bit integer **milli-Marks** (`bigint`, where `1.000 IM = 1,000 mIM`, initial supply = `1,000,000,000,000 mIM`) to eliminate floating-point drift.
- **Fixed cap:** No additional currency may be created without an authorized monetary policy action. The government distributes existing currency from the Treasury rather than minting new money on every payout.
- **Policy authority:** Initial rates and policies are set by the founder/site admin and may later be amended through Inora’s governance system.

---

## Civic Work & Safeguards

Members can earn Inoran Marks by performing productive civic work that grows Iveki’s encyclopedia and community.

Qualifying activities (starting with easily verifiable micro-tasks in Phase 1):

- Completing missing Wiki infobox fields (e.g., `0.010 IM` per field).
- Writing Wiki article introductions and sections.
- Adding Rabbit Hole facts (`0.010 IM`), a source to your own fact (`0.010 IM`), or a source to another member's unsourced fact (`0.020 IM`, 15 reputation).
- Providing reliable sources and verifying existing information (future phases).
- Translating educational content and approved public works projects (future phases).

### Settlement & Anti-Abuse Design

- **Immediate payouts:** Qualifying civic work settles immediately from the National Treasury so feedback stays responsive.
- **Configurable rates:** Compensation rates live in a database policy table editable by site admins (and later governance proposals).
- **Activity review flags:** Accounts crossing configurable velocity or daily earning thresholds are automatically flagged for human inspection — without blocking legitimate high-output contributors.
- **Clawbacks & payout holds:** If review confirms spam, duplicate farming, or fraudulent contributions, an admin can pause civic payouts for the account and post an auditable offsetting clawback entry returning funds to the National Treasury.

---

## Double-Entry Ledger Architecture

All balances and transfers live in an append-only, auditable **double-entry ledger** inside PostgreSQL:

- Every economic event is an immutable **journal transaction** containing two or more **ledger entries** whose signed `amount_milli` values sum to `0`.
- Account mutations run inside serializable/row-locked database transactions (`FOR UPDATE` in deterministic account ID order to prevent deadlocks).
- System accounts (`mint`, `treasury`, and future `tax_revenue` / `escrow` accounts) and personal citizen accounts share the same ledger contract.
- Core invariant at all times: `Treasury Reserves + Public Circulation === Authorized Supply`.

### Account Provisioning

Every Iveki member has a personal **Bank of Inora** account provisioned automatically (lazily on first view, payout, or incoming transfer) so Civic Work payouts, member transfers, and future tipping work without friction. Participation in Inoran economic governance and voting belongs to Citizens of `p/republic-of-inora`.

---

## The Bank of Inora

An integrated digital banking interface designed to feel like a clean, genuine banking experience:

- **Account overview:** Current balance, lifetime earned, lifetime spent/sent, and recent activity summary.
- **Member transfers:** Send Inoran Marks directly to any member (with optional memo; foundation for future tipping on posts/articles/replies).
- **Clean daily-rolled statements:**
  - Individual ledger records are preserved in the database for full auditability and exact clawbacks.
  - In the UI statement, **Civic Work** payouts are rolled up into **one summary row per day** (e.g., `Dec 7, 2026 · Civic Work (88 infobox fields) · +0.880 IM`) with click-to-expand detail, preventing micro-edits from flooding the ledger view.
  - Peer-to-peer **Transfers**, **Tips**, **Marketplace payments**, and **Treasury adjustments** each appear as individual line items.

---

## The National Treasury Dashboard

A publicly accessible transparency dashboard (linked from the Bank and `p/republic-of-inora`) displaying:

- Total authorized monetary supply.
- Current National Treasury reserves.
- Currency in public circulation.
- Government revenue and expenditures.
- Civic work expenditures (by period and category).
- Historical financial records and policy changes.

---

## Future Phases (Post-Initial Implementation)

- **The Inoran Marketplace:** Creators voluntarily accept Inoran Marks (alone or alongside conventional currency) for courses, private lessons, seminars, digital products, memberships, commissions, and services. Market prices are set freely by sellers, with no official real-world exchange rate or cash redemption mechanism.
- **Tipping:** One-click Mark tips on helpful posts, replies, questions, and Wiki revisions.
- **Economic Governance:** Proposals, deliberation, and citizen votes on taxation, civic work compensation, public budgets, monetary issuance, and economic policy.

---

## Initial Implementation Roadmap (Phase 1)

1. Create the double-entry ledger schema, National Treasury, and founding `1,000,000,000.000 IM` supply.
2. Provision personal member accounts lazily on first use.
3. Implement atomic member-to-member transfers with memos and balance checks.
4. Wire configurable Civic Work compensation rates into **Wiki Contributions** (`infobox` and `intro` payouts from the National Treasury).
5. Add automated velocity/threshold review flags and admin payout-hold / clawback controls.
6. Build the **Bank of Inora** UI (balance, send transfer, income/spend summary, and daily rolled-up Civic Work statement with expandable details).
7. Build the public **National Treasury** dashboard.
8. Add administrative monetary policy controls (edit civic work rates, inspect flagged accounts, view ledger audit summary).
