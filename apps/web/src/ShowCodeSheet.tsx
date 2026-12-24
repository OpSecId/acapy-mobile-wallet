import {useMutation, useQuery} from '@apollo/client/react';
import {Button, Sheet, Skeleton, toasts} from '@acapy-mobile-wallet/ui';
import {CheckCircle2, Copy, RefreshCw, Share2} from 'lucide-react';
import {useEffect, useRef} from 'react';
import {ConnectionsQuery, CreateInvitationMutation} from './operations';
import {QrImage} from './QrImage';

const canShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/**
 * This wallet's code for someone else to scan: a fresh single-use invitation
 * each time it opens. Says so when someone connects with it.
 */
export function ShowCodeSheet({onClose}: {onClose: () => void}) {
  const [create, {data, loading, error}] = useMutation(CreateInvitationMutation);
  const code = data?.createInvitation;
  // Connections refresh with the wallet's events; find the one this code made.
  const {data: connections} = useQuery(ConnectionsQuery);
  const connection = code && connections?.connections.find(c => c.invitationId === code.invitationId);

  // One invitation per opening, even when React runs effects twice in development.
  const started = useRef(false);
  useEffect(() => {
    if(!started.current) {
      started.current = true;
      void create().catch(() => {});
    }
  }, [create]);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toasts.add({title: 'Link copied', tone: 'success'}, {timeout: 3000});
    } catch {
      toasts.add({title: 'Could not copy the link', tone: 'danger'}, {timeout: 5000});
    }
  }

  async function share(url: string) {
    try {
      await navigator.share({title: 'Connect with me', url});
    } catch {
      // Cancelled, or the browser refused: the link is still on screen.
    }
  }

  return (
    <Sheet title="My code" isOpen onOpenChange={open => !open && onClose()} isDismissable>
      <div className="flex flex-col items-center gap-4">
        {connection ? (
          <div role="status" className="flex flex-col items-center gap-2 py-6 text-center">
            <CheckCircle2 size={40} className="text-success-text" aria-hidden="true" />
            <p className="text-base font-medium text-fg">
              {connection.state === 'ACTIVE' ? 'Connected to' : 'Connecting to'} {connection.label ?? 'a new contact'}
            </p>
          </div>
        ) : code ? (
          <>
            <QrImage value={code.url} label="QR code to connect with this wallet" />
            <p className="text-center text-sm text-fg-muted">
              Ask the other person to scan this code with their wallet. It works once.
            </p>
          </>
        ) : error ? (
          <p role="alert" className="py-6 text-center text-base text-danger-text">{error.message}</p>
        ) : (
          <div className="w-full max-w-72" aria-busy="true" aria-label="Creating your code">
            <Skeleton className="aspect-square w-full" />
          </div>
        )}

        <div className="flex w-full flex-col gap-2 sm:flex-row-reverse">
          {code && !connection && canShare() && (
            <Button onPress={() => void share(code.url)}><Share2 size={18} aria-hidden="true" />Share</Button>
          )}
          {code && !connection && (
            <Button variant="secondary" onPress={() => void copy(code.url)}>
              <Copy size={18} aria-hidden="true" />Copy link
            </Button>
          )}
          {(connection || error || code) && (
            <Button variant="secondary" isPending={loading} onPress={() => void create().catch(() => {})}>
              <RefreshCw size={18} aria-hidden="true" />New code
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
