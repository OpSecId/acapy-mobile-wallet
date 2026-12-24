import {useQuery} from '@apollo/client/react';
import {Button, Spinner} from '@acapy-mobile-wallet/ui';
import {useEffect, useRef, useState} from 'react';
import {Home} from './Home';
import {captureInvite} from './invite';
import {MeQuery} from './operations';
import {useAuth} from './useAuth';
import {useOnline} from './useOnline';
import {Welcome} from './Welcome';

export function App() {
  const me = useQuery(MeQuery);
  const auth = useAuth();
  const online = useOnline();
  // Read once, so an invite link's hash is cleared whether or not someone is signed in.
  const [invite, setInvite] = useState(captureInvite);
  const {refetch} = me;
  const unreachable = Boolean(me.error && !me.data);

  // Try again as soon as the connection comes back.
  const wasOnline = useRef(online);
  useEffect(() => {
    if(online && !wasOnline.current && unreachable) {
      void refetch();
    }
    wasOnline.current = online;
  }, [online, unreachable, refetch]);

  if(me.loading && !me.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner size="lg" label="Loading" />
      </div>
    );
  }
  if(unreachable && !online) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-lg font-semibold text-fg">You're offline</h1>
        <p className="max-w-sm text-base text-fg-muted">
          The wallet needs a connection to sign in and load your data. It will try again when you are back online.
        </p>
      </main>
    );
  }
  if(unreachable) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p role="alert" className="text-base text-danger-text">Cannot reach the wallet server.</p>
        <Button variant="secondary" onPress={() => void me.refetch()}>Try again</Button>
      </main>
    );
  }
  return me.data?.me ? <Home account={me.data.me} auth={auth} /> :
    <Welcome auth={auth} invite={invite} onInviteChange={setInvite} />;
}
