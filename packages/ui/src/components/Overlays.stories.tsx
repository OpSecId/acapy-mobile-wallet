import type {Meta, StoryObj} from '@storybook/react-vite';
import {Ellipsis} from 'lucide-react';
import {Button} from './Button';
import {Dialog, DialogTrigger} from './Dialog';
import {IconButton} from './IconButton';
import {Menu, MenuItem, MenuTrigger} from './Menu';
import {Sheet} from './Sheet';
import {toasts} from './Toast';

const meta = {
  title: 'Components/Overlays'
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ConfirmDialog: Story = {
  name: 'Dialog',
  render: () => (
    <DialogTrigger defaultOpen>
      <Button variant="danger">Delete credential</Button>
      <Dialog
        title="Delete this credential?"
        role="alertdialog"
        actions={({close}) => (
          <>
            <Button variant="secondary" onPress={close}>Cancel</Button>
            <Button variant="danger" onPress={close}>Delete</Button>
          </>
        )}>
        The University degree from Example University will be removed from this wallet. You can ask the issuer
        for it again later.
      </Dialog>
    </DialogTrigger>
  )
};

export const BottomSheet: Story = {
  name: 'Sheet',
  render: () => (
    <DialogTrigger defaultOpen>
      <Button variant="secondary">Add a connection</Button>
      <Sheet title="Add a connection">
        {({close}) => (
          <div className="flex flex-col gap-2">
            <Button size="lg" isFullWidth onPress={close}>Scan a QR code</Button>
            <Button size="lg" variant="secondary" isFullWidth onPress={close}>Paste an invitation</Button>
          </div>
        )}
      </Sheet>
    </DialogTrigger>
  )
};

export const ActionMenu: Story = {
  name: 'Menu',
  render: () => (
    <MenuTrigger defaultOpen>
      <IconButton aria-label="Credential actions" variant="secondary"><Ellipsis aria-hidden="true" size={20} /></IconButton>
      <Menu aria-label="Credential actions">
        <MenuItem id="details">View details</MenuItem>
        <MenuItem id="share">Share</MenuItem>
        <MenuItem id="delete" isDanger>Delete</MenuItem>
      </Menu>
    </MenuTrigger>
  )
};

export const Toasts: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      <Button variant="secondary" onPress={() => toasts.add({title: 'Credential saved', tone: 'success'}, {timeout: 5000})}>
        Success toast
      </Button>
      <Button variant="secondary" onPress={() => toasts.add({
        title: 'Connection lost',
        description: 'Trying again in a few seconds.',
        tone: 'warning'
      }, {timeout: 5000})}>
        Warning toast
      </Button>
      <Button variant="secondary" onPress={() => toasts.add({
        title: 'Could not accept the offer',
        description: 'The issuer did not respond.',
        tone: 'danger'
      })}>
        Error toast (stays until dismissed)
      </Button>
    </div>
  )
};
