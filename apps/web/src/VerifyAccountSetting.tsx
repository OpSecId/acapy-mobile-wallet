import {useMutation, useQuery} from '@apollo/client/react';
import {Badge, Button, TextField, toasts} from '@acapy-mobile-wallet/ui';
import {CheckCircle2, Mail, Smartphone} from 'lucide-react';
import {useState, type FormEvent, type ReactNode} from 'react';
import {
  ConfirmEmailMutation, ConfirmPhoneMutation, MeQuery, RemoveEmailMutation, RemovePhoneMutation,
  StartEmailVerificationMutation, StartPhoneVerificationMutation, AccountVerificationChannelsQuery
} from './operations';

type Kind = 'email' | 'phone';

const TEXT: Record<Kind, {
  title: string; add: string; field: string; description: string; type: string; autoComplete: string;
  sentTo: (to: string) => string; verified: string; removed: string;
}> = {
  email: {
    title: 'Email', add: 'Add email', field: 'Email address', description: 'We send a code to check it is yours.',
    type: 'email', autoComplete: 'email', sentTo: to => `We sent a code to ${to}.`,
    verified: 'Email address verified', removed: 'Email address removed'
  },
  phone: {
    title: 'Phone', add: 'Add phone', field: 'Phone number',
    description: 'With + and the country code, such as +1 555 010 4477. We text a code to check it is yours.',
    type: 'tel', autoComplete: 'tel', sentTo: to => `We texted a code to ${to}.`,
    verified: 'Phone number verified', removed: 'Phone number removed'
  }
};

/**
 * Verifying the account with an email address or phone number. Each kind
 * shows only when the server can send codes to it.
 */
export function VerifyAccountSetting() {
  const {data: me} = useQuery(MeQuery);
  const {data: channels} = useQuery(AccountVerificationChannelsQuery);
  const account = me?.me;
  if(!account || !channels || (!channels.accountVerificationChannels.email && !channels.accountVerificationChannels.phone)) {
    return null;
  }
  return (
    <section aria-labelledby="verify-heading" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 id="verify-heading" className="text-base font-semibold text-fg">Verify your account</h3>
        {account.verified ?
          <Badge tone="success" icon={<CheckCircle2 size={14} />}>Verified</Badge> :
          <Badge>Not verified</Badge>}
      </div>
      <p className="text-sm text-fg-muted">
        A verified email address or phone number confirms the account is yours.
      </p>
      {channels.accountVerificationChannels.email &&
        <VerifyRow kind="email" icon={<Mail size={20} />} value={account.email?.value ?? null} />}
      {channels.accountVerificationChannels.phone &&
        <VerifyRow kind="phone" icon={<Smartphone size={20} />} value={account.phone?.value ?? null} />}
    </section>
  );
}

type Step = {name: 'idle'} | {name: 'address'} | {name: 'code'; sentTo: string};

function VerifyRow({kind, icon, value}: {kind: Kind; icon: ReactNode; value: string | null}) {
  const text = TEXT[kind];
  const [step, setStep] = useState<Step>({name: 'idle'});
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [startEmail, emailStart] = useMutation(StartEmailVerificationMutation);
  const [startPhone, phoneStart] = useMutation(StartPhoneVerificationMutation);
  const [confirmEmail, emailConfirm] = useMutation(ConfirmEmailMutation);
  const [confirmPhone, phoneConfirm] = useMutation(ConfirmPhoneMutation);
  const [removeEmail, emailRemove] = useMutation(RemoveEmailMutation);
  const [removePhone, phoneRemove] = useMutation(RemovePhoneMutation);
  const starting = kind === 'email' ? emailStart : phoneStart;
  const confirming = kind === 'email' ? emailConfirm : phoneConfirm;
  const removing = kind === 'email' ? emailRemove : phoneRemove;

  function reset() {
    setStep({name: 'idle'});
    setAddress('');
    setCode('');
    starting.reset();
    confirming.reset();
  }

  async function send(event?: FormEvent) {
    event?.preventDefault();
    confirming.reset();
    const result = await (kind === 'email' ?
      startEmail({variables: {email: address}}).then(r => r.data?.startEmailVerification) :
      startPhone({variables: {phone: address}}).then(r => r.data?.startPhoneVerification)).catch(() => null);
    if(result) {
      setCode('');
      setStep({name: 'code', sentTo: result.sentTo});
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    const result = await (kind === 'email' ?
      confirmEmail({variables: {code}}).then(r => r.data?.confirmEmail) :
      confirmPhone({variables: {code}}).then(r => r.data?.confirmPhone)).catch(() => null);
    if(result) {
      toasts.add({title: text.verified, tone: 'success'}, {timeout: 4000});
      reset();
    }
  }

  async function remove() {
    const result = await (kind === 'email' ? removeEmail() : removePhone()).catch(() => null);
    if(result && !result.error) {
      toasts.add({title: text.removed}, {timeout: 4000});
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="text-fg-muted">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-fg">{text.title}</p>
          <p className="truncate text-sm text-fg-muted">{value ?? 'Not added'}</p>
        </div>
        {step.name === 'idle' && (value ? (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onPress={() => setStep({name: 'address'})}>Change</Button>
            <Button size="sm" variant="secondary" isPending={removing.loading} onPress={() => void remove()}>
              Remove
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="secondary" onPress={() => setStep({name: 'address'})}>{text.add}</Button>
        ))}
      </div>
      {removing.error && <p role="alert" className="text-sm text-danger-text">{removing.error.message}</p>}

      {step.name === 'address' && (
        <form onSubmit={event => void send(event)} aria-label={text.add} className="flex flex-col gap-3">
          <TextField label={text.field} description={text.description} type={text.type}
            autoComplete={text.autoComplete} value={address} onChange={value => {
              setAddress(value);
              starting.reset();
            }}
            isRequired autoFocus isInvalid={Boolean(starting.error)} errorMessage={starting.error?.message} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" isPending={starting.loading}>Send code</Button>
            <Button size="sm" variant="secondary" onPress={reset}>Cancel</Button>
          </div>
        </form>
      )}

      {step.name === 'code' && (
        <form onSubmit={event => void confirm(event)} aria-label={`Confirm ${text.field.toLowerCase()}`}
          className="flex flex-col gap-3">
          <p role="status" className="text-sm text-fg">{text.sentTo(step.sentTo)} It works for 10 minutes.</p>
          <TextField label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={7}
            value={code} onChange={value => {
              setCode(value);
              confirming.reset();
            }}
            isRequired autoFocus isInvalid={Boolean(confirming.error)} errorMessage={confirming.error?.message} />
          {starting.error && <p role="alert" className="text-sm text-danger-text">{starting.error.message}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" isPending={confirming.loading}>Confirm</Button>
            <Button size="sm" variant="secondary" isPending={starting.loading} onPress={() => void send()}>
              Send a new code
            </Button>
            <Button size="sm" variant="secondary" onPress={() => setStep({name: 'address'})}>
              {kind === 'email' ? 'Use another address' : 'Use another number'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
