import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {ScannerFrame, type ScannerFrameProps} from './ScannerFrame';

const meta = {
  title: 'Wallet/Scanner frame',
  component: ScannerFrame,
  args: {status: 'scanning'},
  decorators: [Story => <div className="max-w-sm"><Story /></div>]
} satisfies Meta<typeof ScannerFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

function ScanningDemo(props: ScannerFrameProps) {
  const [torch, setTorch] = useState(false);
  return <ScannerFrame {...props} isTorchOn={torch} onToggleTorch={() => setTorch(on => !on)} />;
}

export const Scanning: Story = {
  render: args => <ScanningDemo {...args} />
};

export const Starting: Story = {args: {status: 'starting'}};

export const Denied: Story = {args: {status: 'denied'}};

export const Failed: Story = {args: {status: 'error'}};
