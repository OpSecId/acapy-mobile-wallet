import {Button, TextField} from '@acapy-mobile-wallet/ui';
import {useState, type FormEvent} from 'react';
import {useRenameAccount} from './useRenameAccount';

/** The wallet's name, shown on its passkey. New wallets get a generated one. */
export function AccountNameSetting({displayName}: {displayName: string}) {
  const [name, setName] = useState(displayName);
  const {rename, loading, error, status, clearStatus} = useRenameAccount();
  const trimmed = name.trim();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void rename(trimmed);
  }

  return (
    <form onSubmit={onSubmit} aria-label="Wallet name"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <TextField label="Wallet name" description="Shown on your passkey, to tell it apart from others."
        value={name} onChange={value => {
          setName(value);
          clearStatus();
        }} maxLength={64} autoComplete="off" />
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" isPending={loading}
          isDisabled={!trimmed || trimmed === displayName.trim()}>
          Save
        </Button>
        {status && <p role="status" className="animate-fade-in text-sm text-fg-muted">{status}</p>}
      </div>
      {error && <p role="alert" className="text-sm text-danger-text">{error.message}</p>}
    </form>
  );
}
