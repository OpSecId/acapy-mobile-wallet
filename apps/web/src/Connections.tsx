import {useMutation, useQuery} from '@apollo/client/react';
import {
  Button, ConnectionRow, Dialog, EmptyState, Sheet, Skeleton, TextField, toasts, type ConnectionState
} from '@acapy-mobile-wallet/ui';
import {Link2, Plus, QrCode, ScanLine} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import type {ConnectionsQuery as ConnectionsResult} from './gql/graphql';
import {AcceptInvitationMutation, ConnectionsQuery, RemoveConnectionMutation} from './operations';
import {QrScanner} from './QrScanner';
import {ShowCodeSheet} from './ShowCodeSheet';

type Connection = ConnectionsResult['connections'][number];

const ROW_STATE: Record<Connection['state'], ConnectionState> = {ACTIVE: 'active', PENDING: 'pending', FAILED: 'error'};

const date = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'});

const nameOf = (connection: {label?: string | null}) => connection.label ?? 'Unnamed connection';

/** The wallet's connections: adding by showing this wallet's code or scanning someone's, and removing. */
export function Connections() {
  const {data, loading, error, refetch} = useQuery(ConnectionsQuery);
  const [adding, setAdding] = useState(false);
  const [showingCode, setShowingCode] = useState(false);
  const [selected, setSelected] = useState<Connection | null>(null);

  return (
    <section aria-labelledby="connections-heading">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="connections-heading" className="text-lg font-semibold text-fg">Connections</h2>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onPress={() => setShowingCode(true)}>
            <QrCode size={18} aria-hidden="true" />My code
          </Button>
          <Button size="sm" onPress={() => setAdding(true)}><Plus size={18} aria-hidden="true" />Add</Button>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading connections">
          <Skeleton className="h-16" /><Skeleton className="h-16" />
        </div>
      ) : error && !data ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p role="alert" className="text-base text-danger-text">Cannot load your connections.</p>
          <Button variant="secondary" onPress={() => void refetch()}>Try again</Button>
        </div>
      ) : data?.connections.length ? (
        <ul className="flex flex-col gap-1">
          {data.connections.map(connection => (
            <li key={connection.id}>
              <ConnectionRow
                label={nameOf(connection)}
                state={ROW_STATE[connection.state]}
                detail={connection.createdAt ? `Added ${date.format(new Date(connection.createdAt))}` : undefined}
                onPress={() => setSelected(connection)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<Link2 size={28} />}
          title="No connections yet"
          description="Show your code to someone, or scan theirs, to connect."
          action={
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="secondary" onPress={() => setShowingCode(true)}>Show my code</Button>
              <Button onPress={() => setAdding(true)}>Scan a code</Button>
            </div>
          }
        />
      )}

      <AddConnectionSheet isOpen={adding} onOpenChange={setAdding} />
      {showingCode && <ShowCodeSheet onClose={() => setShowingCode(false)} />}
      {selected && <ConnectionDialog connection={selected} onClose={() => setSelected(null)} />}
    </section>
  );
}

function AddConnectionSheet({isOpen, onOpenChange}: {isOpen: boolean; onOpenChange: (open: boolean) => void}) {
  const [invitation, setInvitation] = useState('');
  const [scanning, setScanning] = useState(false);
  const [accept, {loading, error, reset}] = useMutation(AcceptInvitationMutation, {
    refetchQueries: ['Connections']
  });

  function close(open: boolean) {
    if(!open) {
      setInvitation('');
      setScanning(false);
      reset();
    }
    onOpenChange(open);
  }

  async function submit(value: string) {
    setScanning(false);
    const result = await accept({variables: {invitation: value}}).catch(() => null);
    if(result && !result.error) {
      const connection = result.data?.acceptInvitation;
      toasts.add({
        title: connection ? `Connecting to ${nameOf(connection)}` : 'Invitation accepted',
        tone: 'success'
      }, {timeout: 5000});
      close(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void submit(invitation);
  }

  return (
    <Sheet title="Add connection" isOpen={isOpen} onOpenChange={close} isDismissable>
      <div className="flex flex-col gap-4">
        {scanning ? (
          <>
            <QrScanner onDetect={value => {
              setInvitation(value);
              void submit(value);
            }} />
            <Button variant="secondary" onPress={() => setScanning(false)}>Paste a link instead</Button>
          </>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <TextField
              label="Invitation link"
              description="An invitation or interaction link from the person or organization you're connecting to."
              value={invitation}
              onChange={value => {
                setInvitation(value);
                reset();
              }}
              isRequired
              autoFocus
              isInvalid={Boolean(error)}
              errorMessage={error?.message}
            />
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <Button type="submit" isPending={loading}>Connect</Button>
              <Button variant="secondary" onPress={() => setScanning(true)}>
                <ScanLine size={18} aria-hidden="true" />Scan QR code
              </Button>
            </div>
          </form>
        )}
      </div>
    </Sheet>
  );
}

function ConnectionDialog({connection, onClose}: {connection: Connection; onClose: () => void}) {
  const [remove, {loading, error}] = useMutation(RemoveConnectionMutation, {refetchQueries: ['Connections']});
  const name = nameOf(connection);

  return (
    <Dialog
      title={name}
      isOpen
      onOpenChange={open => !open && onClose()}
      isDismissable
      actions={({close}) => (
        <>
          <Button variant="secondary" onPress={close}>Close</Button>
          <Button
            variant="danger"
            isPending={loading}
            onPress={async () => {
              const result = await remove({variables: {id: connection.id}}).catch(() => null);
              if(result && !result.error) {
                toasts.add({title: `Removed ${name}`}, {timeout: 5000});
                close();
              }
            }}>
            Remove connection
          </Button>
        </>
      )}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-fg-muted">Status</dt>
        <dd className="text-fg">{{ACTIVE: 'Connected', PENDING: 'Connecting', FAILED: 'Failed'}[connection.state]}</dd>
        {connection.createdAt && (
          <>
            <dt className="text-fg-muted">Added</dt>
            <dd className="text-fg">{date.format(new Date(connection.createdAt))}</dd>
          </>
        )}
      </dl>
      <p className="mt-4 text-sm text-fg-muted">
        Removing the connection deletes it from your wallet. Credentials you already hold stay.
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-danger-text">{error.message}</p>}
    </Dialog>
  );
}
