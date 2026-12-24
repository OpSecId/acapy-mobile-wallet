import {useQuery} from '@apollo/client/react';
import {Badge, Button, TextField, toasts} from '@acapy-mobile-wallet/ui';
import {Cloud, KeyRound, Plus} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import {BackupWarning} from './BackupWarning';
import {MeQuery, PasskeysQuery} from './operations';
import {hasErrorCode, isAlreadyRegistered, isCancelled, usePasskeyChanges} from './passkeys';

const date = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'});

/** A message for a failed change, or null when the user cancelled the passkey prompt. */
function describe(error: unknown): string | null {
  if(isCancelled(error)) {
    return null;
  }
  if(isAlreadyRegistered(error)) {
    return 'This device already has a passkey for your wallet.';
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}

/**
 * The account's passkeys, with adding and removing. Changes need a verified
 * account and a confirmation with an existing passkey.
 */
export function PasskeysSetting() {
  const {data, loading} = useQuery(PasskeysQuery);
  const {data: me} = useQuery(MeQuery);
  const changes = usePasskeyChanges();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const verified = Boolean(me?.me?.verified);
  const passkeys = data?.passkeys ?? [];

  async function run(key: string, change: () => Promise<unknown>, done: string) {
    setPending(key);
    setError(null);
    try {
      await change();
      toasts.add({title: done, tone: 'success'}, {timeout: 4000});
      return true;
    } catch(caught) {
      setError(hasErrorCode(caught, 'NOT_VERIFIED') ?
        'Verify your account with an email address or phone number first.' :
        describe(caught));
      return false;
    } finally {
      setPending(null);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if(await run('add', () => changes.add(name), 'Passkey added')) {
      setAdding(false);
      setName('');
    }
  }

  return (
    <section aria-labelledby="passkeys-heading" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
      <h3 id="passkeys-heading" className="text-base font-semibold text-fg">Passkeys</h3>
      <BackupWarning inSettings />
      {loading && !data ? <p className="text-sm text-fg-muted">Loading passkeys…</p> : (
        <ul className="flex flex-col gap-1" aria-label="Your passkeys">
          {passkeys.map(passkey => (
            <li key={passkey.id} className="flex items-center gap-3 py-2">
              <KeyRound size={20} aria-hidden="true" className="shrink-0 text-fg-muted" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium text-fg">
                  <span className="truncate">{passkey.name}</span>
                  {passkey.synced ?
                    <Badge tone="success" icon={<Cloud size={12} />}>Synced</Badge> :
                    <Badge>This device only</Badge>}
                </p>
                <p className="text-sm text-fg-muted">
                  Added {date.format(new Date(passkey.createdAt))}
                  {passkey.lastUsedAt && ` · Last used ${date.format(new Date(passkey.lastUsedAt))}`}
                </p>
              </div>
              {passkeys.length > 1 && (
                <Button size="sm" variant="secondary" isDisabled={!verified || pending !== null}
                  isPending={pending === passkey.id} aria-label={`Remove ${passkey.name}`}
                  onPress={() => void run(passkey.id, () => changes.remove(passkey.id), `Removed ${passkey.name}`)}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <form onSubmit={event => void add(event)} aria-label="Add a passkey" className="flex flex-col gap-3">
          <TextField label="Name" description="To tell it apart, such as Work laptop."
            placeholder={`Passkey ${passkeys.length + 1}`} value={name} onChange={setName} maxLength={64} autoFocus />
          <div className="flex gap-2">
            <Button type="submit" size="sm" isPending={pending === 'add'}>Continue</Button>
            <Button size="sm" variant="secondary" onPress={() => {
              setAdding(false);
              setError(null);
            }}>Cancel</Button>
          </div>
          <p className="text-sm text-fg-muted">
            You first confirm with a passkey you have, then create the new one. To add a passkey on another device,
            sign in there and add it from that device.
          </p>
        </form>
      ) : (
        <div className="flex flex-col gap-2">
          <Button size="sm" variant="secondary" isDisabled={!verified || pending !== null}
            onPress={() => setAdding(true)} className="self-start">
            <Plus size={18} aria-hidden="true" />Add a passkey
          </Button>
          {!verified && (
            <p className="text-sm text-fg-muted">Verify your account below to add or remove passkeys.</p>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    </section>
  );
}
