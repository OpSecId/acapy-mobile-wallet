import {CombinedGraphQLErrors} from '@apollo/client/errors';
import {useApolloClient} from '@apollo/client/react';
import {startAuthentication, startRegistration, WebAuthnError} from '@simplewebauthn/browser';
import type {
  AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON
} from '@simplewebauthn/browser';
import {
  BeginAddPasskeyMutation, BeginStepUpMutation, FinishAddPasskeyMutation, FinishStepUpMutation, PasskeysQuery,
  RemovePasskeyMutation
} from './operations';

/** Whether the account's passkeys all live on one device each: losing it loses the wallet. */
export const needsBackupWarning = (passkeys: ReadonlyArray<{synced: boolean}> | undefined) =>
  Boolean(passkeys?.length) && !passkeys!.some(passkey => passkey.synced);

export const hasErrorCode = (error: unknown, code: string) =>
  CombinedGraphQLErrors.is(error) && error.errors.some(e => e.extensions?.code === code);

/** The user closed the browser's passkey prompt, or it timed out. */
export const isCancelled = (error: unknown) =>
  (error instanceof WebAuthnError && error.code === 'ERROR_CEREMONY_ABORTED') ||
  (error instanceof DOMException && error.name === 'NotAllowedError');

/** The browser refused because this authenticator already holds one of the account's passkeys. */
export const isAlreadyRegistered = (error: unknown) =>
  (error instanceof WebAuthnError && error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') ||
  (error instanceof DOMException && error.name === 'InvalidStateError');

type SignalDetails = {rpId: string; userId: string; allAcceptedCredentialIds: string[]};

/**
 * Tells the passkey manager which of the account's passkeys still work, so a
 * removed one stops being offered (WebAuthn Signal API). Does nothing where
 * the browser cannot.
 */
async function signalAccepted(details: SignalDetails): Promise<void> {
  const signal = (globalThis.PublicKeyCredential as unknown as {
    signalAllAcceptedCredentials?: (details: SignalDetails) => Promise<void>;
  } | undefined)?.signalAllAcceptedCredentials;
  await signal?.call(globalThis.PublicKeyCredential, details).catch(() => {});
}

/**
 * Adding and removing passkeys. Each change first confirms with one of the
 * account's passkeys when the server asks (STEP_UP_REQUIRED), then tries
 * again. A confirmation counts for a few minutes.
 */
export function usePasskeyChanges() {
  const client = useApolloClient();

  async function stepUp(): Promise<void> {
    const begin = await client.mutate({mutation: BeginStepUpMutation});
    const optionsJSON = begin.data!.beginStepUp as PublicKeyCredentialRequestOptionsJSON;
    const response: AuthenticationResponseJSON = await startAuthentication({optionsJSON});
    await client.mutate({mutation: FinishStepUpMutation, variables: {response}});
  }

  async function withStepUp<T>(change: () => Promise<T>): Promise<T> {
    try {
      return await change();
    } catch(error) {
      if(!hasErrorCode(error, 'STEP_UP_REQUIRED')) {
        throw error;
      }
      await stepUp();
      return change();
    }
  }

  return {
    add: (name: string) => withStepUp(async () => {
      const begin = await client.mutate({mutation: BeginAddPasskeyMutation, variables: {name: name.trim() || null}});
      const optionsJSON = begin.data!.beginAddPasskey as PublicKeyCredentialCreationOptionsJSON;
      const response: RegistrationResponseJSON = await startRegistration({optionsJSON});
      const finish = await client.mutate({
        mutation: FinishAddPasskeyMutation, variables: {response}, refetchQueries: [PasskeysQuery]
      });
      return finish.data!.finishAddPasskey;
    }),
    remove: (id: string) => withStepUp(async () => {
      const result = await client.mutate({
        mutation: RemovePasskeyMutation, variables: {id}, refetchQueries: [PasskeysQuery]
      });
      const {passkeys, rpId, userId} = result.data!.removePasskey;
      await signalAccepted({rpId, userId, allAcceptedCredentialIds: passkeys.map(p => p.id)});
    })
  };
}
