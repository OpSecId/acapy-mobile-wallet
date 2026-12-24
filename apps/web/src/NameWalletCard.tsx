import {Button, TextField} from '@acapy-mobile-wallet/ui';
import {useState, type FormEvent} from 'react';
import {useRenameAccount} from './useRenameAccount';

/**
 * Shown once, right after a wallet is created: offers to replace its
 * generated name. Keeping the name is one tap; it can change in Settings.
 */
export function NameWalletCard({displayName, onDone}: {displayName: string; onDone: () => void}) {
  const [name, setName] = useState(displayName);
  const {rename, loading, error} = useRenameAccount();
  const trimmed = name.trim();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if(trimmed === displayName.trim() || await rename(trimmed)) {
      onDone();
    }
  }

  return (
    <form onSubmit={onSubmit} aria-labelledby="name-wallet-heading"
      className="mb-6 flex animate-fade-in flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <h2 id="name-wallet-heading" className="text-base font-semibold text-fg">Name your wallet</h2>
      <TextField label="Wallet name" description="Shown on your passkey. You can change it later in Settings."
        value={name} onChange={setName} maxLength={64} autoComplete="off" />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="sm" isPending={loading} isDisabled={!trimmed}>Save</Button>
        <Button variant="ghost" size="sm" isDisabled={loading} onPress={onDone}>Keep &ldquo;{displayName}&rdquo;</Button>
      </div>
      {error && <p role="alert" className="text-sm text-danger-text">{error.message}</p>}
    </form>
  );
}
