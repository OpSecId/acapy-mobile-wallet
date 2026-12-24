import type {Meta, StoryObj} from '@storybook/react-vite';
import {Checkbox} from './Checkbox';
import {Select, SelectItem} from './Select';
import {Switch} from './Switch';
import {TextArea} from './TextArea';
import {TextField} from './TextField';

const meta = {
  title: 'Components/Form controls',
  decorators: [Story => <div className="flex max-w-sm flex-col gap-6"><Story /></div>]
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const TextFields: Story = {
  render: () => (
    <>
      <TextField label="Wallet name" placeholder="My wallet" />
      <TextField label="Email" type="email" description="Used only for account recovery." />
      <TextField label="Invitation URL" isInvalid errorMessage="This is not a valid invitation URL." defaultValue="htp:/bad" />
      <TextField label="Wallet ID" isDisabled defaultValue="a1b2c3" />
    </>
  )
};

export const TextAreas: Story = {
  render: () => (
    <>
      <TextArea label="Notes" description="Only you see these." placeholder="Where you met, what they issue…" />
      <TextArea label="Notes" isInvalid errorMessage="Notes can be at most 1000 characters." defaultValue="Too long" />
      <TextArea label="Notes" isDisabled defaultValue="Read only" rows={2} />
    </>
  )
};

export const Checkboxes: Story = {
  render: () => (
    <>
      <Checkbox>Remember this device</Checkbox>
      <Checkbox defaultSelected>Share my name</Checkbox>
      <Checkbox isIndeterminate>Select all attributes</Checkbox>
      <Checkbox isDisabled>Unavailable option</Checkbox>
    </>
  )
};

export const Switches: Story = {
  render: () => (
    <>
      <Switch defaultSelected>Notifications for new offers</Switch>
      <Switch>Notifications for new connections</Switch>
      <Switch isDisabled>Biometric unlock (not supported)</Switch>
    </>
  )
};

const LANGUAGES = [
  {id: 'en', name: 'English'},
  {id: 'fr', name: 'Français'},
  {id: 'es', name: 'Español'}
];

export const Selects: Story = {
  render: () => (
    <>
      <Select label="Language" items={LANGUAGES} defaultSelectedKey="en">
        {item => <SelectItem id={item.id}>{item.name}</SelectItem>}
      </Select>
      <Select label="Credential to share" placeholder="Choose a credential" description="Only matching credentials are listed.">
        <SelectItem id="degree">University degree</SelectItem>
        <SelectItem id="licence">Driver's licence</SelectItem>
      </Select>
    </>
  )
};
