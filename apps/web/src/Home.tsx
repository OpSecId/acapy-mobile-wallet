import {AppShell, Button, type NavItem} from '@acapy-cloud-wallet/ui';
import {Wallet} from 'lucide-react';
import {ActivityFeed} from './ActivityFeed';
import type {MeQuery} from './gql/graphql';
import type {useAuth} from './useAuth';

const NAV: NavItem[] = [{id: 'credentials', label: 'Credentials', icon: <Wallet size={22} />, href: '/'}];

type Account = NonNullable<MeQuery['me']>;

/** Signed-in screen: for now, the live feed of agent events. */
export function Home({account, auth}: {account: Account; auth: ReturnType<typeof useAuth>}) {
  return (
    <AppShell
      nav={NAV}
      currentId="credentials"
      actions={
        <Button variant="ghost" size="sm" onPress={() => void auth.signOut()} isPending={auth.pending === 'signOut'}>
          Sign out
        </Button>
      }>
      <p className="mb-6 text-base text-fg-muted">Signed in as <span className="font-medium text-fg">{account.displayName}</span></p>
      <ActivityFeed />
      {auth.error && <p role="alert" className="mt-4 text-center text-sm text-danger-text">{auth.error}</p>}
    </AppShell>
  );
}
