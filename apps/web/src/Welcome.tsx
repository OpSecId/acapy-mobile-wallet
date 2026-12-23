import {Button, TextField, useBrand} from '@acapy-mobile-wallet/ui';
import {browserSupportsWebAuthn} from '@simplewebauthn/browser';
import {TriangleAlert} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import type {useAuth} from './useAuth';

/** Signed-out screen: create a wallet with a new passkey, or sign in with one. */
export function Welcome({auth}: {auth: ReturnType<typeof useAuth>}) {
  const brand = useBrand();
  const [name, setName] = useState('');
  const supported = browserSupportsWebAuthn();

  function onCreate(e: FormEvent) {
    e.preventDefault();
    void auth.register(name);
  }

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

      <form onSubmit={onCreate} className="flex flex-col gap-3">
        <TextField
          label="Your name"
          description="Shown on your passkey, to tell it apart from others. Optional."
          value={name}
          onChange={setName}
          maxLength={64}
          autoComplete="name"
        />
        <Button type="submit" size="lg" isFullWidth isPending={auth.pending === 'register'}
          isDisabled={!supported || (auth.pending !== null && auth.pending !== 'register')}>
          Create a wallet
        </Button>
      </form>

      <div className="flex flex-col gap-3">
        <div aria-hidden="true" className="flex items-center gap-3 text-sm text-fg-muted">
          <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
        </div>
        <Button variant="secondary" size="lg" isFullWidth onPress={() => void auth.signIn()}
          isPending={auth.pending === 'signIn'}
          isDisabled={!supported || (auth.pending !== null && auth.pending !== 'signIn')}>
          Sign in with a passkey
        </Button>
      </div>

      {auth.error && <p role="alert" className="text-center text-sm text-danger-text">{auth.error}</p>}
    </main>
  );
}
