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
import {stopPush} from './push';

/** A message for the user, or null when they cancelled the passkey prompt. */
function describeError(error: unknown): string | null {
  if(error instanceof WebAuthnError && error.code === 'ERROR_CEREMONY_ABORTED') {
    return null;
  }
  if(error instanceof DOMException && error.name === 'NotAllowedError') {
    return null; // cancelled or timed out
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

  async function run(kind: NonNullable<typeof pending>, fn: () => Promise<void>) {
    setPending(kind);
    setError(null);
    try {
      await fn();
      // Everything cached belonged to the previous session.
      await client.resetStore();
    } catch(e) {
      setError(describeError(e));
    } finally {
      setPending(null);
    }
  }

  return {
    pending,
    error,
    register: (displayName: string) => run('register', async () => {
      const begin = await beginRegistration({variables: {displayName}});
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
