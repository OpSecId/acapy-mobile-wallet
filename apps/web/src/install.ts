import {useSyncExternalStore} from 'react';

/**
 * How this browser can install the app:
 * - `installed`: it is running as the installed app.
 * - `prompt`: the browser offered to install it (Chrome, Edge, Samsung Internet).
 * - `ios`: iPhone or iPad, where the user adds it from the Share menu.
 * - `unavailable`: no way to install it from here, or already installed.
 */
export type InstallMethod = 'installed' | 'prompt' | 'ios' | 'unavailable';

/** Chromium's install offer. Not in the DOM typings: it is not a standard. */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{outcome: 'accepted' | 'dismissed'}>;
}

/** iPhone, iPod or iPad. iPadOS reports itself as a Mac, but a Mac has no touch screen. */
export function isAppleMobile(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export function installMethod({standalone, canPrompt, appleMobile}: {
  standalone: boolean;
  canPrompt: boolean;
  appleMobile: boolean;
}): InstallMethod {
  if(standalone) {
    return 'installed';
  }
  if(canPrompt) {
    return 'prompt';
  }
  return appleMobile ? 'ios' : 'unavailable';
}

type InstallWindow = Pick<Window, 'addEventListener' | 'matchMedia'> & {
  navigator: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & {standalone?: boolean};
};

/**
 * Watches for the browser's install offer, which comes once, early, and only
 * to listeners already there: create this before the app renders. The offer
 * is held back from the browser's own banner, for the app's button to use.
 */
export function createInstallState(win: InstallWindow) {
  let offer: BeforeInstallPromptEvent | null = null;
  let justInstalled = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach(listener => listener());
  const standaloneQuery = win.matchMedia('(display-mode: standalone)');
  const appleMobile = isAppleMobile(win.navigator.userAgent, win.navigator.maxTouchPoints);

  win.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    offer = event as BeforeInstallPromptEvent;
    emit();
  });
  win.addEventListener('appinstalled', () => {
    offer = null;
    justInstalled = true;
    emit();
  });
  standaloneQuery.addEventListener('change', emit);

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    method(): InstallMethod {
      if(justInstalled) {
        return 'unavailable'; // installed, but this tab is still the browser
      }
      return installMethod({
        // navigator.standalone: iOS Safari's own flag for a Home Screen app.
        standalone: standaloneQuery.matches || win.navigator.standalone === true,
        canPrompt: offer !== null,
        appleMobile
      });
    },
    /** Shows the browser's install prompt. An offer can be used only once. */
    async install(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
      const current = offer;
      if(!current) {
        return 'unavailable';
      }
      offer = null;
      emit();
      await current.prompt();
      const {outcome} = await current.userChoice;
      return outcome;
    }
  };
}

export type InstallState = ReturnType<typeof createInstallState>;

let state: InstallState | null = null;

/** Starts watching for the install offer. Call once, before rendering. */
export function startInstallWatch(): void {
  if(!state && typeof window !== 'undefined') {
    state = createInstallState(window);
  }
}

const noSubscription = () => () => {};

/** How the app can be installed here, and the browser's prompt when there is one. */
export function useInstall() {
  const method = useSyncExternalStore(
    state?.subscribe ?? noSubscription, () => state?.method() ?? 'unavailable', () => 'unavailable' as const);
  return {method, install: () => state?.install() ?? Promise.resolve('unavailable' as const)};
}
