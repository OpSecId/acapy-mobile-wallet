import type {Meta, StoryObj} from '@storybook/react-vite';
import {ConnectionRow} from './ConnectionRow';
import {CredentialCard} from './CredentialCard';
import {NotificationItem} from './NotificationItem';

const meta = {
  title: 'Wallet/Lists and cards',
  decorators: [Story => <div className="max-w-md"><Story /></div>]
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const CredentialCards: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <CredentialCard name="Bachelor of Science" issuerName="Example University" status="valid"
        issuedLabel="Issued 3 Dec 2026" onPress={() => {}} />
      <CredentialCard name="Driver's licence" issuerName="Department of Transport" status="expired"
        issuedLabel="Issued 14 Jan 2021" brandColor="#1f6f5c" onPress={() => {}} />
      <CredentialCard name="Employee badge" issuerName="Acme Corp" status="revoked" brandColor="#5b3cc4" />
      <CredentialCard name="Library card" issuerName="City Library" status="pending" />
    </div>
  )
};

export const ConnectionRows: Story = {
  render: () => (
    <ul className="flex flex-col">
      <li><ConnectionRow label="Example University" state="active" detail="Last used yesterday" onPress={() => {}} /></li>
      <li>
        <ConnectionRow label="City Library" state="active" detail="Your card is ready to collect." time="10:42"
          unreadCount={2} onPress={() => {}} />
      </li>
      <li><ConnectionRow label="Acme Corp HR" state="active" detail="You: Thanks!" time="Yesterday" onPress={() => {}} /></li>
      <li><ConnectionRow label="Department of Transport" state="pending" detail="Waiting for a response" /></li>
      <li><ConnectionRow label="Acme Corp" state="error" detail="Could not reach this agent" /></li>
    </ul>
  )
};

export const Notifications: Story = {
  render: () => (
    <ul className="flex flex-col">
      <li><NotificationItem kind="offer" title="New credential offer" body="Example University offers a Bachelor of Science." timeLabel="2 min ago" isUnread /></li>
      <li><NotificationItem kind="request" title="Information request" body="Acme Corp asks for proof of degree." timeLabel="1 hour ago" isUnread /></li>
      <li><NotificationItem kind="connection" title="Connected to City Library" timeLabel="Yesterday" /></li>
      <li><NotificationItem kind="info" title="Notifications are on" timeLabel="Last week" /></li>
    </ul>
  )
};
