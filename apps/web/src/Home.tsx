import {AppShell, Button, type NavItem} from '@acapy-mobile-wallet/ui';
import {Link2, Wallet} from 'lucide-react';
import {ActivityFeed} from './ActivityFeed';
import {Connections} from './Connections';
import {NotificationsSetting} from './NotificationsSetting';
import {useHashRoute} from './useHashRoute';
import {useWalletEvents} from './useWalletEvents';
import type {MeQuery} from './gql/graphql';
import type {useAuth} from './useAuth';

const NAV: NavItem[] = [
  {id: 'credentials', label: 'Credentials', icon: <Wallet size={22} />, href: '#/'},
  {id: 'connections', label: 'Connections', icon: <Link2 size={22} />, href: '#/connections'}
];

type Account = NonNullable<MeQuery['me']>;

/** Signed-in screen. The credentials section shows the agent's live events until credentials arrive. */
export function Home({account, auth}: {account: Account; auth: ReturnType<typeof useAuth>}) {
  const route = useHashRoute();
  const {events, error} = useWalletEvents();
  return (
    <AppShell
      nav={NAV}
      currentId={route}
      actions={
        <Button variant="ghost" size="sm" onPress={() => void auth.signOut()} isPending={auth.pending === 'signOut'}>
          Sign out
        </Button>
      }>
      <p className="mb-6 text-base text-fg-muted">Signed in as <span className="font-medium text-fg">{account.displayName}</span></p>
      <NotificationsSetting />
      {route === 'connections' ? <Connections /> : <ActivityFeed events={events} error={error} />}
      {auth.error && <p role="alert" className="mt-4 text-center text-sm text-danger-text">{auth.error}</p>}
    </AppShell>
  );
}
