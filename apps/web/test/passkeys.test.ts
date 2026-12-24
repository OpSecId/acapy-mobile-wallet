import {CombinedGraphQLErrors} from '@apollo/client/errors';
import {describe, expect, test} from 'vitest';
import {hasErrorCode, isAlreadyRegistered, isCancelled, needsBackupWarning} from '../src/passkeys';

describe('backup warning', () => {
  test('shows when no passkey is synced, and not before passkeys load', () => {
    expect(needsBackupWarning(undefined)).toBe(false);
    expect(needsBackupWarning([])).toBe(false);
    expect(needsBackupWarning([{synced: false}])).toBe(true);
    expect(needsBackupWarning([{synced: false}, {synced: false}])).toBe(true);
    expect(needsBackupWarning([{synced: false}, {synced: true}])).toBe(false);
  });
});

describe('errors', () => {
  test('server codes, a cancelled prompt and an authenticator that already has a passkey are told apart', () => {
    const stepUp = new CombinedGraphQLErrors({errors: [{message: 'Confirm', extensions: {code: 'STEP_UP_REQUIRED'}}]});
    expect(hasErrorCode(stepUp, 'STEP_UP_REQUIRED')).toBe(true);
    expect(hasErrorCode(stepUp, 'NOT_VERIFIED')).toBe(false);
    expect(hasErrorCode(new Error('x'), 'STEP_UP_REQUIRED')).toBe(false);
    expect(isCancelled(new DOMException('cancelled', 'NotAllowedError'))).toBe(true);
    expect(isAlreadyRegistered(new DOMException('held', 'InvalidStateError'))).toBe(true);
    expect(isCancelled(new DOMException('held', 'InvalidStateError'))).toBe(false);
  });
});
