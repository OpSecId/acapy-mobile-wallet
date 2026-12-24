import {describe, expect, test} from 'vitest';
import {createInstallState, installMethod, isAppleMobile} from '../src/install';

const UA = {
  iPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ' +
    'Version/18.2 Mobile/15E148 Safari/604.1',
  iPad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) ' +
    'Version/18.2 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/131.0.0.0 Mobile Safari/537.36'
};

/** A window with a standalone media query that tests can flip. */
function fakeWindow({userAgent = UA.android, maxTouchPoints = 5, standalone = false, iosStandalone}: {
  userAgent?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
  iosStandalone?: boolean;
} = {}) {
  const target = new EventTarget();
  const query = Object.assign(new EventTarget(), {matches: standalone});
  const win = {
    addEventListener: target.addEventListener.bind(target),
    matchMedia: () => query,
    navigator: {userAgent, maxTouchPoints, standalone: iosStandalone}
  } as unknown as Parameters<typeof createInstallState>[0];
  return {win, target, query};
}

/** Chromium's install offer, answering with `outcome`. */
function offer(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const event = new Event('beforeinstallprompt', {cancelable: true});
  let prompted = 0;
  Object.assign(event, {
    prompt: async () => void prompted++,
    userChoice: Promise.resolve({outcome})
  });
  return {event, prompted: () => prompted};
}

describe('install method', () => {
  test('the installed app comes first, then the browser\'s prompt, then the iOS steps', () => {
    expect(installMethod({standalone: true, canPrompt: true, appleMobile: true})).toBe('installed');
    expect(installMethod({standalone: false, canPrompt: true, appleMobile: false})).toBe('prompt');
    expect(installMethod({standalone: false, canPrompt: false, appleMobile: true})).toBe('ios');
    expect(installMethod({standalone: false, canPrompt: false, appleMobile: false})).toBe('unavailable');
  });

  test('iPhone and iPad are told apart from a Mac by touch', () => {
    expect(isAppleMobile(UA.iPhone, 5)).toBe(true);
    expect(isAppleMobile(UA.iPad, 5)).toBe(true);
    expect(isAppleMobile(UA.iPad, 0)).toBe(false); // a Mac
    expect(isAppleMobile(UA.android, 5)).toBe(false);
  });
});

describe('install state', () => {
  test('holds back the browser\'s offer and uses it once, on request', async () => {
    const {win, target} = fakeWindow();
    const state = createInstallState(win);
    let changes = 0;
    state.subscribe(() => changes++);
    expect(state.method()).toBe('unavailable');
    const {event, prompted} = offer('accepted');
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(state.method()).toBe('prompt');
    expect(await state.install()).toBe('accepted');
    expect(prompted()).toBe(1);
    expect(state.method()).toBe('unavailable');
    expect(await state.install()).toBe('unavailable');
    expect(changes).toBe(2);
  });

  test('reports a dismissed prompt', async () => {
    const {win, target} = fakeWindow();
    const state = createInstallState(win);
    target.dispatchEvent(offer('dismissed').event);
    expect(await state.install()).toBe('dismissed');
  });

  test('after installing, the browser tab stops offering it', () => {
    const {win, target} = fakeWindow();
    const state = createInstallState(win);
    target.dispatchEvent(offer().event);
    target.dispatchEvent(new Event('appinstalled'));
    expect(state.method()).toBe('unavailable');
  });

  test('running as the installed app, on any platform', () => {
    expect(createInstallState(fakeWindow({standalone: true}).win).method()).toBe('installed');
    expect(createInstallState(fakeWindow({userAgent: UA.iPhone, iosStandalone: true}).win).method())
      .toBe('installed');
  });

  test('follows the display mode when it changes', () => {
    const {win, query} = fakeWindow();
    const state = createInstallState(win);
    let changes = 0;
    state.subscribe(() => changes++);
    query.matches = true;
    query.dispatchEvent(new Event('change'));
    expect(changes).toBe(1);
    expect(state.method()).toBe('installed');
  });

  test('iPhone and iPad get the Share menu steps', () => {
    expect(createInstallState(fakeWindow({userAgent: UA.iPhone}).win).method()).toBe('ios');
    expect(createInstallState(fakeWindow({userAgent: UA.iPad}).win).method()).toBe('ios');
  });

  test('unsubscribing stops updates', () => {
    const {win, target} = fakeWindow();
    const state = createInstallState(win);
    let changes = 0;
    const unsubscribe = state.subscribe(() => changes++);
    unsubscribe();
    target.dispatchEvent(offer().event);
    expect(changes).toBe(0);
  });
});
