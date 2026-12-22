/** GraphQL documents and passkey flows shared by the tests. */
import type {PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON} from '@simplewebauthn/server';
import type {createClient} from './harness';
import type {SoftAuthenticator} from './softAuthenticator';

export const ME = 'query Me { me { id displayName } }';
export const BEGIN_REG = 'mutation BeginRegistration($displayName: String!) { beginRegistration(displayName: $displayName) }';
export const FINISH_REG = 'mutation FinishRegistration($response: JSON!) { finishRegistration(response: $response) { id displayName } }';
export const BEGIN_SIGN_IN = 'mutation BeginSignIn { beginSignIn }';
export const FINISH_SIGN_IN = 'mutation FinishSignIn($response: JSON!) { finishSignIn(response: $response) { id displayName } }';
export const SIGN_OUT = 'mutation SignOut { signOut }';
export const WALLET_EVENTS = 'subscription WalletEvents { walletEvents { topic state recordId receivedAt } }';
export const DOCS = [ME, BEGIN_REG, FINISH_REG, BEGIN_SIGN_IN, FINISH_SIGN_IN, SIGN_OUT, WALLET_EVENTS];

type Client = ReturnType<typeof createClient>;

export async function register(client: Client, authenticator: SoftAuthenticator, name = 'Alex') {
  const begin = await client.call(BEGIN_REG, {displayName: name});
  const options = begin.data!.beginRegistration as PublicKeyCredentialCreationOptionsJSON;
  return client.call(FINISH_REG, {response: authenticator.register(options)});
}

export async function signIn(client: Client, authenticator: SoftAuthenticator) {
  const begin = await client.call(BEGIN_SIGN_IN);
  const options = begin.data!.beginSignIn as PublicKeyCredentialRequestOptionsJSON;
  return client.call(FINISH_SIGN_IN, {response: authenticator.authenticate(options)});
}
