import type {Meta, StoryObj} from '@storybook/react-vite';
import {ShieldCheck} from 'lucide-react';
import {Avatar} from './Avatar';
import {Badge} from './Badge';
import {Skeleton} from './Skeleton';
import {Spinner} from './Spinner';
import {Tab, TabList, TabPanel, Tabs} from './Tabs';

const meta = {
  title: 'Components/Display'
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Badges: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Badge>Neutral</Badge>
      <Badge tone="accent">New</Badge>
      <Badge tone="success" icon={<ShieldCheck size={14} />}>Valid</Badge>
      <Badge tone="warning">Expired</Badge>
      <Badge tone="danger">Revoked</Badge>
      <Badge tone="info">Pending</Badge>
    </div>
  )
};

export const Avatars: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Avatar name="Example University" size="sm" />
      <Avatar name="Department of Transport" />
      <Avatar name="Acme" size="lg" />
    </div>
  )
};

export const Loading: Story = {
  render: () => (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <Spinner label="Loading credentials" size="sm" />
        <Spinner label="Loading credentials" />
        <Spinner label="Loading credentials" size="lg" />
      </div>
      <div className="flex max-w-sm items-center gap-3" role="status" aria-label="Loading connections">
        <Skeleton isCircle className="size-10" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      </div>
    </div>
  )
};

export const TabsExample: Story = {
  name: 'Tabs',
  render: () => (
    <Tabs className="max-w-md">
      <TabList aria-label="Credential details">
        <Tab id="attributes">Attributes</Tab>
        <Tab id="history">History</Tab>
        <Tab id="issuer">Issuer</Tab>
      </TabList>
      <TabPanel id="attributes" className="text-base text-fg-muted">Name, degree and date of graduation.</TabPanel>
      <TabPanel id="history" className="text-base text-fg-muted">Shared twice, most recently yesterday.</TabPanel>
      <TabPanel id="issuer" className="text-base text-fg-muted">Example University, connected since 2026.</TabPanel>
    </Tabs>
  )
};
