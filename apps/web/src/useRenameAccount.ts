import {useMutation} from '@apollo/client/react';
import {useState} from 'react';
import {RenameAccountMutation} from './operations';

type SignalDetails = {rpId: string; userId: string; name: string; displayName: string};

/**
 * Asks the browser to show the new name on the account's passkey (WebAuthn
 * Signal API). Returns false where the browser cannot.
 */
async function renamePasskey(details: SignalDetails): Promise<boolean> {
  const signal = (globalThis.PublicKeyCredential as unknown as {
    signalCurrentUserDetails?: (details: SignalDetails) => Promise<void>;
  } | undefined)?.signalCurrentUserDetails;
  if(!signal) {
    return false;
  }
  try {
    await signal.call(globalThis.PublicKeyCredential, details);
    return true;
  } catch {
    return false;
  }
}

/** Renames the wallet, and its passkey where the browser supports it. */
export function useRenameAccount() {
  const [mutate, {loading, error}] = useMutation(RenameAccountMutation);
  const [status, setStatus] = useState<string | null>(null);

  /** Returns whether the wallet was renamed. */
  async function rename(displayName: string): Promise<boolean> {
    setStatus(null);
    const result = await mutate({variables: {displayName}}).catch(() => null);
    if(!result?.data) {
      return false;
    }
    const updated = await renamePasskey(result.data.renameAccount.passkey);
    setStatus(updated ? 'Saved. Your passkey shows the new name too.' :
      'Saved. Your passkey manager may still show the old name.');
    return true;
  }

  return {rename, loading, error, status, clearStatus: () => setStatus(null)};
}
