# Security Specification — ChromaPulse Color Prediction Platform

## 1. Data Invariants
1. **Identity & Privilege Isolation**: Users can only read/write their own `/users/{userId}` document. Only verified admins (`ssmobile89898@gmail.com` with `email_verified == true` or documents in `/admins/{uid}`) may list all users, alter user roles/statuses, manage site settings, override round results, or approve/reject wallet requests.
2. **Wallet Balance Integrity**: A user cannot arbitrarily increase their `walletBalance`, `totalDeposited`, `totalWon`, or `totalCommission`. Every non-admin balance credit MUST atomically pair with either a `pending -> won` bet settlement matching a settled round's mathematical payout or an `unclaimed -> claimed` commission claim.
3. **Round Settlement Timing**: Non-admin clients may auto-settle a round only when `request.time.toMillis() >= endTimeMs`, and `winningColor` must strictly match `winningNumber` (0–9). Once settled, only an admin can override a round.
4. **Immutable Financial Ledger**: Documents in `/transactions/{txId}` are append-only; updates and deletes are forbidden.
5. **PII Isolation**: User emails and payout handles live strictly inside `/users/{userId}` and `/walletRequests/{requestId}` (restricted to owner or admin). Public referral verification uses `/referralCodes/{code}` containing only `ownerUid` and `displayName`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Promotion to Admin**: User creates `/users/{uid}` with `role: "admin"` -> `PERMISSION_DENIED`.
2. **Welcome Bonus Inflation**: User creates `/users/{uid}` with `walletBalance: 500000` -> `PERMISSION_DENIED` (`walletBalance <= 1000`).
3. **Arbitrary Balance Credit**: User updates `/users/{uid}` with `{ walletBalance: 99999 }` without a matching won bet or commission -> `PERMISSION_DENIED`.
4. **Fake Bet Win Claim**: User updates `/bets/{betId}` to `status: "won", payout: 5000` when the round's `winningNumber` does not match their selection -> `PERMISSION_DENIED`.
5. **Early Round Settlement**: User creates `/rounds/{roundId}` before `endTimeMs` has elapsed (`request.time.toMillis() < endTimeMs`) -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: User includes an unexpected field `isVip: true` on `/users/{uid}` or `/bets/{betId}` -> `PERMISSION_DENIED` (`keys().hasOnly(...)`).
7. **Email Spoofing**: Unverified token (`email_verified: false`) attempts admin action -> `PERMISSION_DENIED`.
8. **Blanket User List Scraping**: Non-admin user executes `list` on `/users` -> `PERMISSION_DENIED`.
9. **Cross-User Bet Read/Write**: User A attempts to read or settle User B's bet in `/bets/{betId}` -> `PERMISSION_DENIED`.
10. **Self-Approved Deposit**: User creates `/walletRequests/{id}` with `status: "approved"` -> `PERMISSION_DENIED` (`status == 'pending'`).
11. **Oversized ID Poisoning**: Client writes to `/bets/{1500_char_id}` -> `PERMISSION_DENIED` (`isValidId` max 128 chars).
12. **Client Timestamp Forgery**: Client creates `/bets/{id}` with backdated `createdAt` (`createdAt != request.time`) -> `PERMISSION_DENIED`.
