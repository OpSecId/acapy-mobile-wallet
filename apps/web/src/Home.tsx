import {AppShell, Button, type NavItem} from '@acapy-mobile-wallet/ui';
import {Link2, Settings as SettingsIcon, Wallet} from 'lucide-react';
import {ActivityFeed} from './ActivityFeed';
import {BackupWarning} from './BackupWarning';
import {Chat} from './Chat';
import {Connections} from './Connections';
import {useContacts} from './contacts';
import {NameWalletCard} from './NameWalletCard';
import {Settings} from './Settings';
import {useDeveloperTools} from './useDeveloperTools';
import {useHashRoute} from './useHashRoute';
import {useWalletEvents} from './useWalletEvents';
import {WebhookLog} from './WebhookLog';
import type {MeQuery} from './gql/graphql';
import type {useAuth} from './useAuth';


type Account = NonNullable<MeQuery['me']>;

/** Signed-in screen. The credentials section shows the agent's live events until credentials arrive. */
export function Home({account, auth}: {account: Account; auth: ReturnType<typeof useAuth>}) {
  const {route, id} = useHashRoute();
  const {events, error} = useWalletEvents();
  const [developerTools] = useDeveloperTools();
  const {unreadCount} = useContacts();
  const nav: NavItem[] = [
    {id: 'credentials', label: 'Credentials', icon: <Wallet size={22} />, href: '#/'},
    {id: 'connections', label: 'Connections', icon: <Link2 size={22} />, href: '#/connections', count: unreadCount}
  ];
  const section = route === 'connections' ? <Connections /> :
    route === 'contact' && id ? <Chat contactId={id} /> :
    route === 'settings' || (route === 'webhooks' && !developerTools) ? <Settings displayName={account.displayName} /> :
      route === 'webhooks' ? <WebhookLog /> :
        <ActivityFeed events={events} error={error} />;
  return (
    <AppShell
      nav={nav}
      currentId={route === 'contact' ? 'connections' : route}
      actions={
        <>
          <a
            href="#/settings"
            aria-label="Settings"
            aria-current={route === 'settings' || route === 'webhooks' ? 'page' : undefined}
            className="flex size-10 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover focus-visible:focus-ring">
            <SettingsIcon size={20} aria-hidden="true" />
          </a>
          <Button variant="ghost" size="sm" onPress={() => void auth.signOut()} isPending={auth.pending === 'signOut'}>
            Sign out
          </Button>
        </>
      }>
      <p className="mb-6 text-base text-fg-muted">Signed in as <span className="font-medium text-fg">{account.displayName}</span></p>
      {auth.justRegistered && <NameWalletCard displayName={account.displayName} onDone={auth.dismissNamePrompt} />}
      {route === 'credentials' && <BackupWarning />}
      {section}
      {auth.error && <p role="alert" className="mt-4 text-center text-sm text-danger-text">{auth.error}</p>}
    </AppShell>
  );
}
