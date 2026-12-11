/**
 * Security Rules Verification Spec for ChromaPulse
 * Documents expected ALLOW / DENY assertions for all Dirty Dozen payloads.
 */
export interface SecurityAssertion {
  id: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actor: 'anonymous' | 'unverified' | 'userA' | 'userB' | 'admin';
  expected: 'ALLOW' | 'PERMISSION_DENIED';
  description: string;
}

export const SECURITY_TEST_SUITE: SecurityAssertion[] = [
  { id: 'DD-01', collection: 'users', operation: 'create', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects user creation with role: admin' },
  { id: 'DD-02', collection: 'users', operation: 'create', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects user creation with walletBalance > 1000' },
  { id: 'DD-03', collection: 'users', operation: 'update', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects direct walletBalance credit without atomic bet/commission claim' },
  { id: 'DD-04', collection: 'bets', operation: 'update', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects bet win claim whose payout disagrees with round winningNumber' },
  { id: 'DD-05', collection: 'rounds', operation: 'create', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects non-admin round settlement before endTimeMs' },
  { id: 'DD-06', collection: 'users', operation: 'create', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects shadow fields outside strict allowlist' },
  { id: 'DD-07', collection: 'siteSettings', operation: 'update', actor: 'unverified', expected: 'PERMISSION_DENIED', description: 'Rejects unverified email token even if email matches admin' },
  { id: 'DD-08', collection: 'users', operation: 'list', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects non-admin collection listing on /users' },
  { id: 'DD-09', collection: 'bets', operation: 'get', actor: 'userB', expected: 'PERMISSION_DENIED', description: 'Rejects reading another user bet document' },
  { id: 'DD-10', collection: 'walletRequests', operation: 'create', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects creating wallet request with pre-approved status' },
  { id: 'DD-11', collection: 'bets', operation: 'create', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects oversized or invalid document IDs (>128 chars)' },
  { id: 'DD-12', collection: 'bets', operation: 'create', actor: 'userA', expected: 'PERMISSION_DENIED', description: 'Rejects forged client createdAt timestamp != request.time' },
];
