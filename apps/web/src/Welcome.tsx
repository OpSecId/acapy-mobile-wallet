import {useQuery} from '@apollo/client/react';
import {Button, TextField, useBrand} from '@acapy-mobile-wallet/ui';
import {browserSupportsWebAuthn} from '@simplewebauthn/browser';
import {TriangleAlert} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import {hasDeviceHint, leadingAction, type LeadingAction} from './deviceHint';
import {InstallButton} from './InstallApp';
import {clearInvite, saveInvite} from './invite';
import {RegistrationModeQuery} from './operations';
import type {useAuth} from './useAuth';

const linkClass = 'rounded-sm font-medium text-accent-text underline-offset-2 hover:underline ' +
  'focus-visible:focus-ring disabled:opacity-50 disabled:no-underline';

/**
 * Signed-out screen: one main button and one link. It leads with signing in
 * on a browser used with a wallet before, and with creating a wallet
 * elsewhere or after an invite link. Creating goes straight to the passkey
 * prompt; the wallet gets a generated name, renamed in Settings. A sign-in
 * that finds no passkey offers to create one, in place.
 *
 * The server's registration mode shapes it: with invites only, creating
 * without a code from a link asks for one in place; when closed, only
 * signing in is offered.
 */
export function Welcome({auth, invite, onInviteChange}: {
  auth: ReturnType<typeof useAuth>;
  /** An invite code from a link, or typed earlier in this tab. */
  invite: string | null;
  onInviteChange: (code: string | null) => void;
}) {
  const brand = useBrand();
  const supported = browserSupportsWebAuthn();
  const [hint] = useState(hasDeviceHint);
  // Until the server answers, assume open: it enforces its mode either way.
  const mode = useQuery(RegistrationModeQuery).data?.registrationMode ?? 'OPEN';
  const [askCode, setAskCode] = useState(false);
  const [code, setCode] = useState('');

  const inviteRejected = auth.failure?.kind === 'register' && auth.failure.reason === 'inviteInvalid';
  const closed = mode === 'CLOSED';
  const needsCode = mode === 'INVITE' && !invite;
  const signInMissed = auth.failure?.kind === 'signIn' && auth.failure.reason !== 'error';
  const lead: LeadingAction = closed ? 'signIn' : signInMissed || invite ? 'create' : leadingAction(hint);
  const leadPending = lead === 'create' ? 'register' : 'signIn';
  const busy = auth.pending !== null;
  const signIn = () => void auth.signIn();
  async function createWith(inviteCode: string | null) {
    const failure = await auth.register('', inviteCode);
    if(failure === null || failure === 'inviteInvalid') {
      // Used, or turned down: either way it is done with. After a refusal the user can type another.
      clearInvite();
      onInviteChange(null);
      setAskCode(failure === 'inviteInvalid');
    }
  }
  const create = () => {
    if(needsCode) {
      setAskCode(true);
      return;
    }
    void createWith(invite);
  };
  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    const typed = code.trim();
    saveInvite(typed); // a reload during the passkey prompt keeps it
    onInviteChange(typed);
    void createWith(typed);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-8 px-6 py-12">
      <header className="flex flex-col items-center gap-3 text-center">
        <span aria-hidden="true" className="text-fg">{brand.renderLogo(56)}</span>
        <h1 className="text-2xl font-semibold text-fg">{brand.appName}</h1>
        <p className="text-base text-fg-muted">Keep your digital credentials safe, and share them when you choose.</p>
      </header>

      {!supported && (
        <p role="alert" className="flex gap-3 rounded-md bg-warning-subtle p-4 text-sm text-warning-text">
          <TriangleAlert aria-hidden="true" size={20} className="shrink-0" />
          This browser does not support passkeys. Try a recent version of Safari, Chrome, Edge or Firefox.
        </p>
      )}

      {needsCode && (askCode || inviteRejected) ? (
        <form onSubmit={submitCode} aria-label="Create a wallet with an invite code"
          className="flex animate-fade-in flex-col gap-4">
          <p className="text-center text-base text-fg">New wallets on this server need an invite code.</p>
          <TextField label="Invite code" description="From your invite, such as K7QM-2HZD."
            value={code} onChange={setCode} autoFocus autoComplete="off" maxLength={32}
            isInvalid={inviteRejected} errorMessage={inviteRejected ? auth.error ?? undefined : undefined} />
          <Button type="submit" size="lg" isFullWidth
            isDisabled={!supported || !code.trim() || (busy && auth.pending !== 'register')}
            isPending={auth.pending === 'register'}>
            Create a wallet
          </Button>
          <p className="text-center text-sm text-fg-muted">
            Already have a wallet?{' '}
            <button type="button" className={linkClass} disabled={!supported || busy} onClick={signIn}>
              {auth.pending === 'signIn' ? 'Waiting for your passkey…' : 'Sign in with a passkey'}
            </button>
          </p>
        </form>
      ) : (
        <div className="flex flex-col items-center gap-4">
          {signInMissed && (
            <p role="status" className="animate-fade-in text-center text-base text-fg">
              {closed ?
                auth.failure?.reason === 'notRegistered' ?
                  'That passkey isn’t registered with this wallet.' :
                  'No passkey found? Try again, or use the device that has your passkey.' :
                auth.failure?.reason === 'notRegistered' ?
                  'That passkey isn’t registered with this wallet. You can create a new wallet instead.' :
                  'No passkey found on this device? Create a new wallet in one step.'}
            </p>
          )}
          {!signInMissed && mode === 'INVITE' && invite && (
            <p role="status" className="text-center text-base text-fg">You’re invited to create a wallet.</p>
          )}
          {/* The key remounts the button when the fallback appears, so it takes focus then, not on load. */}
          <Button
            key={signInMissed ? 'fallback' : 'lead'}
            autoFocus={signInMissed}
            size="lg"
            isFullWidth
            isDisabled={!supported || (busy && auth.pending !== leadPending)}
            isPending={auth.pending === leadPending}
            onPress={lead === 'create' ? create : signIn}>
            {lead === 'create' ? 'Create a wallet' : 'Sign in with a passkey'}
          </Button>
          {closed ? (
            <p className="text-center text-sm text-fg-muted">This wallet isn’t accepting new accounts.</p>
          ) : (
            <p className="text-center text-sm text-fg-muted">
              {lead === 'signIn' ? 'New here? ' : signInMissed ? 'Or ' : 'Already have a wallet? '}
              <button type="button" className={linkClass} disabled={!supported || busy}
                onClick={lead === 'create' ? signIn : create}>
                {auth.pending !== null && auth.pending !== leadPending ? 'Waiting for your passkey…' :
                  lead === 'signIn' ? 'Create a wallet' : signInMissed ? 'try signing in again' : 'Sign in with a passkey'}
              </button>
            </p>
          )}
        </div>
      )}

      {auth.error && auth.failure?.reason !== 'notRegistered' && !inviteRejected && (
        <p role="alert" className="animate-fade-in text-center text-sm text-danger-text">{auth.error}</p>
      )}

      <InstallButton />
    </main>
  );
}
