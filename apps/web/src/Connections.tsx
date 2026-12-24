import {useMutation} from '@apollo/client/react';
import {
  Button, ConnectionRow, Dialog, EmptyState, Sheet, Skeleton, TextArea, TextField, toasts, type ConnectionState
} from '@acapy-mobile-wallet/ui';
import {Link2, Pencil, Plus, QrCode, ScanLine} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import {contactDetail, listTime} from './chat';
import {contactName, useContacts, type Contact} from './contacts';
import {AcceptInvitationMutation, RemoveConnectionMutation, UpdateContactMutation} from './operations';
import {QrScanner} from './QrScanner';
import {ShowCodeSheet} from './ShowCodeSheet';
import {contactHref} from './useHashRoute';

const ROW_STATE: Record<Contact['state'], ConnectionState> = {ACTIVE: 'active', PENDING: 'pending', FAILED: 'error'};

const date = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'});

/**
 * The wallet's contacts, most recent activity first, with their last message
 * and unread count. A contact opens their page; adding is by showing this
 * wallet's code or scanning someone's.
 */
export function Connections() {
  const {contacts, loading, error, refetch} = useContacts();
  const [adding, setAdding] = useState(false);
  const [showingCode, setShowingCode] = useState(false);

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

      {loading ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading connections">
          <Skeleton className="h-16" /><Skeleton className="h-16" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p role="alert" className="text-base text-danger-text">Cannot load your connections.</p>
          <Button variant="secondary" onPress={() => void refetch()}>Try again</Button>
        </div>
      ) : contacts?.length ? (
        <ul className="flex flex-col gap-1">
          {contacts.map(contact => (
            <li key={contact.id}>
              <ConnectionRow
                label={contact.name}
                state={ROW_STATE[contact.state]}
                detail={contactDetail(contact)}
                time={contact.lastMessage ? listTime(contact.lastMessage.at) : undefined}
                unreadCount={contact.unreadCount}
                onPress={() => {
                  window.location.hash = contactHref(contact.id);
                }}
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
        title: connection ? `Connecting to ${contactName(connection)}` : 'Invitation accepted',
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

/** A contact's details, and removing them. On the contact's page, behind its info button. */
/** A contact's details, with editing what the user keeps about them and removing them. */
export function ContactDetailsDialog({contact, onClose}: {contact: Contact; onClose: () => void}) {
  const [editing, setEditing] = useState(false);
  return editing ?
    <EditContactDialog contact={contact} onDone={() => setEditing(false)} onClose={onClose} /> :
    <ViewContactDialog contact={contact} onEdit={() => setEditing(true)} onClose={onClose} />;
}

function ViewContactDialog({contact, onEdit, onClose}: {contact: Contact; onEdit: () => void; onClose: () => void}) {
  const [remove, {loading, error}] = useMutation(RemoveConnectionMutation, {
    refetchQueries: ['Connections', 'Conversations']
  });
  const {name} = contact;

  return (
    <Dialog
      title={name}
      isOpen
      onOpenChange={open => !open && onClose()}
      isDismissable
      actions={({close}) => (
        <>
          <Button variant="secondary" onPress={close}>Close</Button>
          <Button variant="secondary" onPress={onEdit}><Pencil size={18} aria-hidden="true" />Edit</Button>
          <Button
            variant="danger"
            isPending={loading}
            onPress={async () => {
              const result = await remove({variables: {id: contact.id}}).catch(() => null);
              if(result && !result.error) {
                toasts.add({title: `Removed ${name}`}, {timeout: 5000});
                close();
                window.location.hash = '#/connections';
              }
            }}>
            Remove connection
          </Button>
        </>
      )}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {contact.nickname && contact.theirName && contact.theirName !== contact.nickname && (
          <>
            <dt className="text-fg-muted">Calls themselves</dt>
            <dd className="text-fg">{contact.theirName}</dd>
          </>
        )}
        <dt className="text-fg-muted">Status</dt>
        <dd className="text-fg">{{ACTIVE: 'Connected', PENDING: 'Connecting', FAILED: 'Failed'}[contact.state]}</dd>
        {contact.addedAt && (
          <>
            <dt className="text-fg-muted">Added</dt>
            <dd className="text-fg">{date.format(new Date(contact.addedAt))}</dd>
          </>
        )}
      </dl>
      {contact.notes && (
        <section aria-label="Your notes" className="mt-4 rounded-md bg-surface-sunken p-3">
          <p className="whitespace-pre-wrap break-words text-sm text-fg">{contact.notes}</p>
        </section>
      )}
      <p className="mt-4 text-sm text-fg-muted">
        Removing the connection deletes it and your messages with it from your wallet. Credentials you already hold
        stay.
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-danger-text">{error.message}</p>}
    </Dialog>
  );
}

const MAX_NICKNAME_LENGTH = 80;
const MAX_NOTES_LENGTH = 1000;

function EditContactDialog({contact, onDone, onClose}: {contact: Contact; onDone: () => void; onClose: () => void}) {
  const [nickname, setNickname] = useState(contact.nickname ?? '');
  const [notes, setNotes] = useState(contact.notes ?? '');
  // The server answers with the contact's id: Apollo updates every screen showing them.
  const [update, {loading, error}] = useMutation(UpdateContactMutation);
  const formId = `edit-contact-${contact.id}`;

  async function save(event: FormEvent) {
    event.preventDefault();
    const result = await update({variables: {connectionId: contact.id, nickname, notes}}).catch(() => null);
    if(result && !result.error) {
      toasts.add({title: 'Saved', tone: 'success'}, {timeout: 3000});
      onDone();
    }
  }

  return (
    <Dialog
      title={`Edit ${contact.name}`}
      isOpen
      onOpenChange={open => !open && onClose()}
      isDismissable
      actions={() => (
        <>
          <Button variant="secondary" onPress={onDone}>Cancel</Button>
          <Button type="submit" form={formId} isPending={loading}>Save</Button>
        </>
      )}>
      <form id={formId} onSubmit={event => void save(event)} className="flex flex-col gap-4">
        <TextField
          label="Nickname"
          description={contact.theirName ?
            `What you call them. They call themselves ${contact.theirName}. Only you see this.` :
            'What you call them. Only you see this.'}
          placeholder={contact.theirName ?? undefined}
          value={nickname}
          onChange={setNickname}
          maxLength={MAX_NICKNAME_LENGTH}
          autoFocus
        />
        <TextArea
          label="Notes"
          description="Only you see these."
          value={notes}
          onChange={setNotes}
          maxLength={MAX_NOTES_LENGTH}
        />
        {error && <p role="alert" className="text-sm text-danger-text">{error.message}</p>}
      </form>
    </Dialog>
  );
}
