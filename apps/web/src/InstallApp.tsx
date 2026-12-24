import {Button, Dialog} from '@acapy-mobile-wallet/ui';
import {Download, Share, SquarePlus} from 'lucide-react';
import {useState} from 'react';
import {useInstall} from './install';

/** The Share → Add to Home Screen steps, for iPhone and iPad. */
function AppleSteps({isOpen, onOpenChange}: {isOpen: boolean; onOpenChange: (open: boolean) => void}) {
  return (
    <Dialog title="Add to Home Screen" isOpen={isOpen} onOpenChange={onOpenChange}
      actions={({close}) => <Button onPress={close}>Done</Button>}>
      <ol className="flex flex-col gap-4 text-fg">
        <li className="flex items-start gap-3">
          <Share aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-accent-text" />
          <span>Tap <strong>Share</strong> in the browser&apos;s toolbar. In Safari it may be under the <strong>&hellip;</strong> button.</span>
        </li>
        <li className="flex items-start gap-3">
          <SquarePlus aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-accent-text" />
          <span>Choose <strong>Add to Home Screen</strong>. Scroll down the menu if you don&apos;t see it.</span>
        </li>
        <li className="flex items-start gap-3">
          <Download aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-accent-text" />
          <span>Tap <strong>Add</strong>, then open the wallet from your Home Screen.</span>
        </li>
      </ol>
      <p className="mt-4 text-sm">Notifications work only in the app opened from the Home Screen.</p>
    </Dialog>
  );
}

/** Starts installing: the browser's prompt, or the steps on iPhone and iPad. */
function useInstallAction() {
  const {method, install} = useInstall();
  const [steps, setSteps] = useState(false);
  const start = () => (method === 'ios' ? setSteps(true) : void install());
  const dialog = <AppleSteps isOpen={steps} onOpenChange={setSteps} />;
  return {method, start, dialog};
}

/** A quiet "Install the app" button for the sign-in screen, when installing is possible. */
export function InstallButton() {
  const {method, start, dialog} = useInstallAction();
  if(method !== 'prompt' && method !== 'ios') {
    return null;
  }
  return (
    <div className="flex justify-center">
      <Button variant="ghost" size="sm" onPress={start}>
        <Download aria-hidden="true" size={16} />
        Install the app
      </Button>
      {dialog}
    </div>
  );
}

/** Installing the app, in Settings. */
export function InstallSetting() {
  const {method, start, dialog} = useInstallAction();
  const hint = {
    installed: 'You’re using the installed app.',
    prompt: 'Open the wallet from your Home Screen or app list, like any other app. It also loads when you’re offline.',
    ios: 'Add the wallet to your Home Screen to open it like an app and get notifications.',
    unavailable: 'This browser can’t install the app, or it is already installed. ' +
      'Chrome, Edge and Safari on iPhone and iPad can install it.'
  }[method];
  return (
    <section aria-labelledby="install-heading" className="rounded-lg border border-border bg-surface p-4">
      <h3 id="install-heading" className="text-base font-semibold text-fg">App</h3>
      <p className="mt-2 text-sm text-fg-muted">{hint}</p>
      {(method === 'prompt' || method === 'ios') && (
        <Button className="mt-3" size="sm" onPress={start}>
          <Download aria-hidden="true" size={16} />
          Install the app
        </Button>
      )}
      {dialog}
    </section>
  );
}
