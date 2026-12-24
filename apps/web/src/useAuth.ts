import {CombinedGraphQLErrors} from '@apollo/client/errors';
import {useApolloClient, useMutation} from '@apollo/client/react';
import {startAuthentication, startRegistration, WebAuthnError} from '@simplewebauthn/browser';
import type {
  AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON
} from '@simplewebauthn/browser';
import {useState} from 'react';
import {
  BeginRegistrationMutation, BeginSignInMutation, FinishRegistrationMutation, FinishSignInMutation,
  RemovePushSubscriptionMutation, SignOutMutation
} from './operations';
import {clearDeviceHint, setDeviceHint} from './deviceHint';
import {stopPush} from './push';

/**
 * How a sign-in or registration ended without success. `cancelled` covers
 * "no passkey found" too: browsers report both the same way, on purpose.
 * `inviteInvalid`: the invite code is wrong, expired or used up.
 */
export type AuthFailure = 'cancelled' | 'notRegistered' | 'inviteInvalid' | 'error';

const hasCode = (error: unknown, code: string) =>
  CombinedGraphQLErrors.is(error) && error.errors.some(e => e.extensions?.code === code);

function classify(error: unknown): AuthFailure {
  if(error instanceof WebAuthnError && error.code === 'ERROR_CEREMONY_ABORTED') {
    return 'cancelled';
  }
  if(error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'cancelled'; // cancelled, timed out, or no passkey for this site
  }
  if(hasCode(error, 'PASSKEY_NOT_REGISTERED')) {
    return 'notRegistered';
  }
  if(hasCode(error, 'INVITE_INVALID')) {
    return 'inviteInvalid';
  }
  return 'error';
}

/** A message for the user, or null when they cancelled the passkey prompt. */
function describeError(error: unknown): string | null {
  if(classify(error) === 'cancelled') {
    return null;
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}

/** Passkey registration, sign-in and sign-out, with pending and error state. */
export function useAuth() {
  const client = useApolloClient();
  const [beginRegistration] = useMutation(BeginRegistrationMutation);
  const [finishRegistration] = useMutation(FinishRegistrationMutation);
  const [beginSignIn] = useMutation(BeginSignInMutation);
  const [finishSignIn] = useMutation(FinishSignInMutation);
  const [signOutMutation] = useMutation(SignOutMutation);
  const [removePush] = useMutation(RemovePushSubscriptionMutation);
  const [pending, setPending] = useState<'register' | 'signIn' | 'signOut' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<{kind: 'register' | 'signIn'; reason: AuthFailure} | null>(null);
  // In memory only: the "Name your wallet" card shows once, right after creating a wallet.
  const [justRegistered, setJustRegistered] = useState(false);

  /** Runs one action. Resolves to how it failed, or null when it succeeded. */
  async function run(kind: NonNullable<typeof pending>, fn: () => Promise<void>): Promise<AuthFailure | null> {
    setPending(kind);
    setError(null);
    setFailure(null);
    try {
      await fn();
      if(kind !== 'signOut') {
        setDeviceHint();
      }
      setJustRegistered(kind === 'register');
      // Everything cached belonged to the previous session.
      await client.resetStore();
      return null;
    } catch(e) {
      const reason = classify(e);
      if(kind !== 'signOut') {
        setFailure({kind, reason});
      }
      if(kind === 'signIn' && reason === 'notRegistered') {
        clearDeviceHint(); // the hint said "signed in here before", and that passkey is gone
      }
      setError(describeError(e));
      return reason;
    } finally {
      setPending(null);
    }
  }

  return {
    pending,
    error,
    /** How the last sign-in or registration failed, for the sign-in screen's fallback. */
    failure,
    /** Whether a wallet was just created in this session, and the name prompt not yet answered. */
    justRegistered,
    dismissNamePrompt: () => setJustRegistered(false),
    /**
     * An empty name gets a generated one from the server, such as "Amber
     * Falcon". `inviteCode` is needed when the server takes invites only.
     */
    register: (displayName = '', inviteCode?: string | null) => run('register', async () => {
      const begin = await beginRegistration({variables: {displayName, inviteCode: inviteCode ?? null}});
      const optionsJSON = begin.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON;
      const response: RegistrationResponseJSON = await startRegistration({optionsJSON});
      await finishRegistration({variables: {response}});
    }),
    signIn: () => run('signIn', async () => {
      const begin = await beginSignIn();
      const optionsJSON = begin.data!.beginSignIn as PublicKeyCredentialRequestOptionsJSON;
      const response: AuthenticationResponseJSON = await startAuthentication({optionsJSON});
      await finishSignIn({variables: {response}});
    }),
    signOut: () => run('signOut', async () => {
      // The next person to use this browser must not get this wallet's notifications.
      await stopPush(endpoint => removePush({variables: {endpoint}})).catch(() => {});
      await signOutMutation();
    })
  };
}
