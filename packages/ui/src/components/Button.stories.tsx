import type {Meta, StoryObj} from '@storybook/react-vite';
import {Plus, Settings, Trash2} from 'lucide-react';
import {Button} from './Button';
import {IconButton} from './IconButton';

const meta = {
  title: 'Components/Button',
  component: Button,
  args: {children: 'Accept credential', variant: 'primary', size: 'md'},
  argTypes: {
    variant: {control: 'inline-radio', options: ['primary', 'secondary', 'ghost', 'danger']},
    size: {control: 'inline-radio', options: ['sm', 'md', 'lg']}
  }
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {};

export const Variants: Story = {
  render: args => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} variant="primary">Primary</Button>
      <Button {...args} variant="secondary">Secondary</Button>
      <Button {...args} variant="ghost">Ghost</Button>
      <Button {...args} variant="danger"><Trash2 aria-hidden="true" size={16} />Delete</Button>
    </div>
  )
};

export const Sizes: Story = {
  render: args => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} size="sm">Small</Button>
      <Button {...args} size="md">Medium</Button>
      <Button {...args} size="lg">Large</Button>
    </div>
  )
};

export const States: Story = {
  render: args => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} isPending>Accepting</Button>
      <Button {...args} isDisabled>Disabled</Button>
      <Button {...args} variant="secondary" isPending>Loading</Button>
    </div>
  )
};

export const FullWidth: Story = {
  args: {isFullWidth: true, size: 'lg'},
  decorators: [Story => <div className="max-w-sm"><Story /></div>]
};

export const IconButtons: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <IconButton aria-label="Settings"><Settings aria-hidden="true" size={20} /></IconButton>
      <IconButton aria-label="Add" variant="primary"><Plus aria-hidden="true" size={20} /></IconButton>
      <IconButton aria-label="Add" variant="secondary"><Plus aria-hidden="true" size={20} /></IconButton>
      <IconButton aria-label="Delete" variant="danger"><Trash2 aria-hidden="true" size={20} /></IconButton>
    </div>
  )
};
