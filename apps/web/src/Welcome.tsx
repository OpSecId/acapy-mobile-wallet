import {Button, useBrand} from '@acapy-mobile-wallet/ui';
import {browserSupportsWebAuthn} from '@simplewebauthn/browser';
import {TriangleAlert} from 'lucide-react';
import {useState} from 'react';
import {hasDeviceHint, leadingAction, type LeadingAction} from './deviceHint';
import {InstallButton} from './InstallApp';
import type {useAuth} from './useAuth';

const linkClass = 'rounded-sm font-medium text-accent-text underline-offset-2 hover:underline ' +
  'focus-visible:focus-ring disabled:opacity-50 disabled:no-underline';

/**
 * Signed-out screen: one main button and one link. It leads with signing in
 * on a browser used with a wallet before, and with creating a wallet
 * elsewhere. Creating goes straight to the passkey prompt; the wallet gets a
 * dated name, renamed in Settings. A sign-in that finds no passkey offers to
 * create one, in place.
 */
export function Welcome({auth}: {auth: ReturnType<typeof useAuth>}) {
  const brand = useBrand();
  const supported = browserSupportsWebAuthn();
  const [hint] = useState(hasDeviceHint);

  const signInMissed = auth.failure?.kind === 'signIn' && auth.failure.reason !== 'error';
  const lead: LeadingAction = signInMissed ? 'create' : leadingAction(hint);
  const leadPending = lead === 'create' ? 'register' : 'signIn';
  const busy = auth.pending !== null;
  const signIn = () => void auth.signIn();
  const create = () => void auth.register();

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

      <div className="flex flex-col items-center gap-4">
        {signInMissed && (
          <p role="status" className="animate-fade-in text-center text-base text-fg">
            {auth.failure?.reason === 'notRegistered' ?
              'That passkey isn’t registered with this wallet. You can create a new wallet instead.' :
              'No passkey found on this device? Create a new wallet in one step.'}
          </p>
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
        <p className="text-center text-sm text-fg-muted">
          {lead === 'signIn' ? 'New here? ' : signInMissed ? 'Or ' : 'Already have a wallet? '}
          <button type="button" className={linkClass} disabled={!supported || busy}
            onClick={lead === 'create' ? signIn : create}>
            {auth.pending !== null && auth.pending !== leadPending ? 'Waiting for your passkey\u2026' :
              lead === 'signIn' ? 'Create a wallet' : signInMissed ? 'try signing in again' : 'Sign in with a passkey'}
          </button>
        </p>
      </div>

      {auth.error && auth.failure?.reason !== 'notRegistered' && (
        <p role="alert" className="animate-fade-in text-center text-sm text-danger-text">{auth.error}</p>
      )}

      <InstallButton />
    </main>
  );
}
