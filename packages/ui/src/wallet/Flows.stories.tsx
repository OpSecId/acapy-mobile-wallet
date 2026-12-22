import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {OfferReview} from './OfferReview';
import {PresentationRequestReview, type RequestedItem} from './PresentationRequestReview';

const meta = {
  title: 'Wallet/Review flows',
  decorators: [Story => <div className="max-w-md"><Story /></div>]
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const ATTRIBUTES = [
  {name: 'Name', value: 'Alex Example'},
  {name: 'Degree', value: 'Bachelor of Science'},
  {name: 'Field', value: 'Computer Science'},
  {name: 'Graduated', value: '2026-06-15'}
];

export const Offer: Story = {
  render: () => (
    <OfferReview issuerName="Example University" credentialName="Bachelor of Science" attributes={ATTRIBUTES}
      onAccept={() => {}} onDecline={() => {}} />
  )
};

export const OfferAccepting: Story = {
  name: 'Offer, accepting',
  render: () => (
    <OfferReview issuerName="Example University" credentialName="Bachelor of Science" attributes={ATTRIBUTES}
      onAccept={() => {}} onDecline={() => {}} pendingAction="accept" />
  )
};

const ITEMS: RequestedItem[] = [
  {
    id: 'degree',
    label: 'Proof of degree',
    attributes: ['Name', 'Degree', 'Graduated'],
    options: [
      {id: 'bsc', label: 'Bachelor of Science', detail: 'Example University, 2026'},
      {id: 'msc', label: 'Master of Science', detail: 'Another University, 2028'}
    ]
  },
  {
    id: 'age',
    label: 'Proof of age over 18',
    attributes: ['Over 18'],
    options: [{id: 'licence', label: "Driver's licence", detail: 'Department of Transport'}]
  }
];

function RequestDemo({items}: {items: RequestedItem[]}) {
  const [selection, setSelection] = useState<Record<string, string | undefined>>({age: 'licence'});
  return (
    <PresentationRequestReview
      verifierName="Acme Corp"
      purpose="To verify your application for the analyst role."
      items={items}
      selection={selection}
      onSelectionChange={(itemId, optionId) => setSelection(prev => ({...prev, [itemId]: optionId}))}
      onShare={() => {}}
      onDecline={() => {}}
    />
  );
}

export const PresentationRequest: Story = {
  render: () => <RequestDemo items={ITEMS} />
};

export const PresentationRequestMissing: Story = {
  name: 'Presentation request, missing credential',
  render: () => <RequestDemo items={[...ITEMS, {id: 'licence', label: 'Professional licence', attributes: ['Licence number'], options: []}]} />
};
