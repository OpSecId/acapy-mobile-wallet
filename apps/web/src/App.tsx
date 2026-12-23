import {useQuery} from '@apollo/client/react';
import {Button, Spinner} from '@acapy-mobile-wallet/ui';
import {Home} from './Home';
import {MeQuery} from './operations';
import {useAuth} from './useAuth';
import {Welcome} from './Welcome';

export function App() {
  const me = useQuery(MeQuery);
  const auth = useAuth();

  if(me.loading && !me.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner size="lg" label="Loading" />
      </div>
    );
  }
  if(me.error && !me.data) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p role="alert" className="text-base text-danger-text">Cannot reach the wallet server.</p>
        <Button variant="secondary" onPress={() => void me.refetch()}>Try again</Button>
      </main>
    );
  }
  return me.data?.me ? <Home account={me.data.me} auth={auth} /> : <Welcome auth={auth} />;
}
