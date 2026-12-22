import type {Meta, StoryObj} from '@storybook/react-vite';
import {Bell, Inbox, ScanQrCode, Settings, Users, Wallet} from 'lucide-react';
import {Button} from '../components/Button';
import {IconButton} from '../components/IconButton';
import {AppShell, type NavItem} from './AppShell';
import {CredentialCard} from './CredentialCard';
import {EmptyState} from './EmptyState';

const meta = {
  title: 'Wallet/App shell',
  parameters: {layout: 'fullscreen'}
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const NAV: NavItem[] = [
  {id: 'credentials', label: 'Credentials', icon: <Wallet size={22} />, href: '#credentials'},
  {id: 'connections', label: 'Connections', icon: <Users size={22} />, href: '#connections'},
  {id: 'scan', label: 'Scan', icon: <ScanQrCode size={22} />, href: '#scan'},
  {id: 'activity', label: 'Activity', icon: <Bell size={22} />, href: '#activity', count: 2}
];

const settings = <IconButton aria-label="Settings"><Settings aria-hidden="true" size={20} /></IconButton>;

export const WithCredentials: Story = {
  render: () => (
    <AppShell nav={NAV} currentId="credentials" actions={settings}>
      <h2 className="mb-4 text-xl font-semibold">Credentials</h2>
      <div className="flex flex-col gap-4">
        <CredentialCard name="Bachelor of Science" issuerName="Example University" status="valid"
          issuedLabel="Issued 3 Dec 2026" onPress={() => {}} />
        <CredentialCard name="Driver's licence" issuerName="Department of Transport" status="expired"
          brandColor="#1f6f5c" onPress={() => {}} />
      </div>
    </AppShell>
  )
};

export const Empty: Story = {
  render: () => (
    <AppShell nav={NAV} currentId="credentials" actions={settings}>
      <EmptyState
        icon={<Inbox size={28} />}
        title="No credentials yet"
        description="Scan a QR code from an issuer to receive your first credential."
        action={<Button>Scan a QR code</Button>}
      />
    </AppShell>
  )
};
