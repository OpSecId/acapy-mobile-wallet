import {setProjectAnnotations} from '@storybook/react-vite';
import * as previewAnnotations from '../.storybook/preview';

// jsdom lacks these browser APIs, which React Aria's overlays use.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

window.matchMedia ??= (query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent: () => false
});

Element.prototype.scrollIntoView ??= function() {};

setProjectAnnotations([previewAnnotations]);

// axe probes <canvas> for icon fonts; jsdom has no canvas, so answer "none".
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
