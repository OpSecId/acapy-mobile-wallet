import {AppShell, Button, EmptyState, type NavItem} from '@acapy-cloud-wallet/ui';
import {Inbox, Wallet} from 'lucide-react';
import type {MeQuery} from './gql/graphql';
import type {useAuth} from './useAuth';

const NAV: NavItem[] = [{id: 'credentials', label: 'Credentials', icon: <Wallet size={22} />, href: '/'}];

type Account = NonNullable<MeQuery['me']>;

/** Signed-in screen. Placeholder until the wallet flows arrive. */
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
      <EmptyState
        icon={<Inbox size={28} />}
        title="Your wallet is ready"
        description="Connecting to issuers and receiving credentials comes next."
      />
      {auth.error && <p role="alert" className="mt-4 text-center text-sm text-danger-text">{auth.error}</p>}
    </AppShell>
  );
}
