import {useApolloClient, useMutation} from '@apollo/client/react';
import {useCallback, useEffect, useState} from 'react';
import {registerSW} from 'virtual:pwa-register';
import {AddPushSubscriptionMutation, PushPublicKeyQuery, RemovePushSubscriptionMutation} from './operations';

/**
 * Whether this browser sends the wallet's notifications. `unsupported`
 * includes iOS before the app is added to the Home Screen.
 */
export type PushStatus = 'checking' | 'unsupported' | 'denied' | 'off' | 'on';

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator &&
  'PushManager' in window && 'Notification' in window;

/**
 * Registers the service worker (offline shell and notifications) and follows
 * its "open this section" messages. A new version takes over at the next
 * launch.
 */
export function registerServiceWorker(): void {
  if(!('serviceWorker' in navigator)) {
    return;
  }
  registerSW({immediate: true});
  navigator.serviceWorker.addEventListener('message', event => {
    const data = event.data as {type?: unknown; path?: unknown} | null;
    if(data?.type === 'navigate' && typeof data.path === 'string' && data.path.startsWith('#/')) {
      window.location.hash = data.path;
    }
  });
}

function base64urlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}

/** The subscription as the server takes it. */
function toInput(subscription: PushSubscription) {
  const {endpoint, keys} = subscription.toJSON();
  if(!endpoint || !keys?.p256dh || !keys.auth) {
    throw new Error('The browser returned an incomplete push subscription.');
  }
  return {endpoint, p256dh: keys.p256dh, auth: keys.auth};
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if(!supported()) {
    return null;
  }
  const registration = await navigator.serviceWorker.getRegistration();
  return registration ? registration.pushManager.getSubscription() : null;
}

/**
 * Stops this browser's notifications: tells the server, then unsubscribes.
 * Called at sign-out, so the next person on this browser does not get them.
 */
export async function stopPush(remove: (endpoint: string) => Promise<unknown>): Promise<void> {
  const subscription = await currentSubscription();
  if(subscription) {
    await remove(subscription.endpoint).catch(() => {});
    await subscription.unsubscribe();
  }
}

/** The notifications setting for the signed-in wallet, on this browser. */
export function usePushNotifications() {
  const client = useApolloClient();
  const [add] = useMutation(AddPushSubscriptionMutation);
  const [remove] = useMutation(RemovePushSubscriptionMutation);
  const [status, setStatus] = useState<PushStatus>(supported() ? 'checking' : 'unsupported');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The browser's subscription is the source of truth: save it again, in
  // case the server dropped it or another account on this browser took it.
  useEffect(() => {
    if(!supported()) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const subscription = Notification.permission === 'granted' ? await currentSubscription() : null;
      if(subscription) {
        await add({variables: {subscription: toInput(subscription)}}).catch(() => {});
      }
      if(!cancelled) {
        setStatus(Notification.permission === 'denied' ? 'denied' : subscription ? 'on' : 'off');
      }
    })().catch(() => !cancelled && setStatus('off'));
    return () => {
      cancelled = true;
    };
  }, [add]);

  const run = useCallback(async (fn: () => Promise<PushStatus>) => {
    setPending(true);
    setError(null);
    try {
      setStatus(await fn());
    } catch(e) {
      setError(e instanceof Error ? e.message : 'Could not change notifications.');
    } finally {
      setPending(false);
    }
  }, []);

  const enable = () => run(async () => {
    // Asked only here, from the user's tap: browsers block prompts on page load.
    const permission = await Notification.requestPermission();
    if(permission !== 'granted') {
      return permission === 'denied' ? 'denied' : 'off';
    }
    const {data} = await client.query({query: PushPublicKeyQuery, fetchPolicy: 'network-only'});
    const registration = await navigator.serviceWorker.ready;
    // A subscription made with an older server key cannot be reused.
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: base64urlToBytes(data!.pushPublicKey)
    });
    try {
      await add({variables: {subscription: toInput(subscription)}});
    } catch(e) {
      await subscription.unsubscribe().catch(() => {});
      throw e;
    }
    return 'on';
  });

  const disable = () => run(async () => {
    await stopPush(endpoint => remove({variables: {endpoint}}));
    return 'off';
  });

  return {status, pending, error, enable, disable};
}
