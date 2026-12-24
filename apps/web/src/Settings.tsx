import {Switch} from '@acapy-mobile-wallet/ui';
import {ChevronRight} from 'lucide-react';
import {AccountNameSetting} from './AccountNameSetting';
import {InstallSetting} from './InstallApp';
import {NotificationsSetting} from './NotificationsSetting';
import {PasskeysSetting} from './PasskeysSetting';
import {useDeveloperTools} from './useDeveloperTools';
import {VerifyAccountSetting} from './VerifyAccountSetting';

/**
 * The wallet's settings: its name, passkeys, verifying the account, notifications,
 * installing the app, and developer tools under Advanced.
 */
export function Settings({displayName}: {displayName: string}) {
  const [developerTools, setDeveloperTools] = useDeveloperTools();
  return (
    <section aria-labelledby="settings-heading" className="flex flex-col gap-6">
      <h2 id="settings-heading" className="text-lg font-semibold text-fg">Settings</h2>
      <AccountNameSetting displayName={displayName} />
      <PasskeysSetting />
      <VerifyAccountSetting />
      <NotificationsSetting />
      <InstallSetting />

      <section aria-labelledby="advanced-heading" className="rounded-lg border border-border bg-surface p-4">
        <h3 id="advanced-heading" className="mb-3 text-base font-semibold text-fg">Advanced</h3>
        <Switch isSelected={developerTools} onChange={setDeveloperTools}>Developer tools</Switch>
        <p className="mt-2 text-sm text-fg-muted">
          Shows what the wallet&apos;s agent reports, for troubleshooting. Applies to this device only.
        </p>
        {developerTools && (
          <a
            href="#/settings/webhooks"
            className={
              'mt-4 flex min-h-11 items-center justify-between rounded-md px-3 text-base text-fg ' +
              'hover:bg-surface-hover focus-visible:focus-ring'
            }>
            Webhook log
            <ChevronRight size={20} aria-hidden="true" className="text-fg-muted" />
          </a>
        )}
      </section>
    </section>
  );
}
