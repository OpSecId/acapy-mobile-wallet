import {Switch} from '@acapy-mobile-wallet/ui';
import {usePushNotifications} from './push';

/** Turns this browser's notifications on or off while the app is closed. */
export function NotificationsSetting() {
  const push = usePushNotifications();
  const hint = {
    checking: null,
    unsupported: 'This browser cannot show notifications. On iPhone or iPad, add the wallet to your Home Screen first.',
    denied: 'Notifications are blocked for this site. Allow them in your browser settings, then try again.',
    off: 'Get a notification when something happens in your wallet while the app is closed.',
    on: 'You get a notification on this device when something happens while the app is closed.'
  }[push.status];
  return (
    <section aria-label="Notifications" className="mb-6 rounded-lg border border-border bg-surface p-4">
      <Switch
        isSelected={push.status === 'on'}
        isDisabled={push.pending || push.status === 'checking' || push.status === 'unsupported'}
        onChange={on => void (on ? push.enable() : push.disable())}>
        Notifications
      </Switch>
      {hint && <p className="mt-2 text-sm text-fg-muted">{hint}</p>}
      {push.error && <p role="alert" className="mt-2 text-sm text-danger-text">{push.error}</p>}
    </section>
  );
}
