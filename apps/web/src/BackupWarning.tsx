import {useQuery} from '@apollo/client/react';
import {AlertTriangle} from 'lucide-react';
import {MeQuery, PasskeysQuery} from './operations';
import {needsBackupWarning} from './passkeys';

/**
 * Warns when no passkey of the account is synced: each lives on one device,
 * so losing it loses the wallet. Away from Settings, it links there.
 */
export function BackupWarning({inSettings = false}: {inSettings?: boolean}) {
  const {data} = useQuery(PasskeysQuery);
  const {data: me} = useQuery(MeQuery);
  if(!needsBackupWarning(data?.passkeys)) {
    return null;
  }
  const verified = Boolean(me?.me?.verified);
  return (
    <div role="note" aria-label="Back up your wallet"
      className="mb-6 flex gap-3 rounded-lg border border-warning-solid bg-warning-subtle p-4">
      <AlertTriangle size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-warning-text" />
      <div className="flex flex-col gap-2">
        <p className="text-sm text-fg">
          Your passkey is only on this device. If you lose the device, you lose your wallet. Add a passkey on another
          device.
        </p>
        {!inSettings && (
          <a href="#/settings" className="text-sm font-medium text-accent-text underline focus-visible:focus-ring">
            {verified ? 'Add a passkey' : 'Verify your account, then add a passkey'}
          </a>
        )}
      </div>
    </div>
  );
}
