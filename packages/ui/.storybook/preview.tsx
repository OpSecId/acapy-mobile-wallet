import type {Decorator, Preview} from '@storybook/react-vite';
import {useEffect, type ReactNode} from 'react';
import {BrandProvider, type BrandTokens} from '../src/brand/BrandProvider';
import {ToastRegion} from '../src/components/Toast';
import '../src/styles/index.css';

/** An example deployer rebrand, to show that theming reaches every component. */
const EXAMPLE_REBRAND: BrandTokens = {
  accent: 'light-dark(#0f5e8c, #7cc4f0)',
  accentHover: 'light-dark(#0b4a6f, #a6d8f6)',
  accentPressed: 'light-dark(#08384f, #cbe9fa)',
  onAccent: 'light-dark(#ffffff, #0a0d12)',
  accentSubtle: 'light-dark(#ecf6fc, #0a2536)',
  accentText: 'light-dark(#0f5e8c, #a6d8f6)',
  mark: '#1689c8'
};

/** Sets data-theme on <html>, so portalled overlays get the theme too. */
function ThemeRoot({theme, children}: {theme: string; children: ReactNode}) {
  useEffect(() => {
    const root = document.documentElement;
    if(theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', theme);
    }
  }, [theme]);
  return children;
}

const withTheme: Decorator = (Story, context) => (
  <ThemeRoot theme={context.globals.theme as string}><Story /></ThemeRoot>
);

const withBrand: Decorator = (Story, context) => {
  const rebrand = context.globals.brand === 'example';
  return (
    <BrandProvider
      brand={rebrand ? {appName: 'Example Org Wallet', shortName: 'Example'} : undefined}
      tokens={rebrand ? EXAMPLE_REBRAND : undefined}>
      <Story />
      <ToastRegion />
    </BrandProvider>
  );
};

const preview: Preview = {
  decorators: [withBrand, withTheme],
  globalTypes: {
    theme: {
      description: 'Colour theme',
      toolbar: {
        title: 'Theme',
        icon: 'mirror',
        items: [
          {value: 'light', title: 'Light'},
          {value: 'dark', title: 'Dark'},
          {value: 'system', title: 'Follow system'}
        ],
        dynamicTitle: true
      }
    },
    brand: {
      description: 'Brand tokens',
      toolbar: {
        title: 'Brand',
        icon: 'paintbrush',
        items: [
          {value: 'default', title: 'ACA-Py (placeholder)'},
          {value: 'example', title: 'Example rebrand'}
        ],
        dynamicTitle: true
      }
    }
  },
  initialGlobals: {
    theme: 'light',
    brand: 'default'
  },
  parameters: {
    layout: 'padded',
    backgrounds: {disable: true},
    a11y: {
      // Fail the story's accessibility check on any axe violation.
      test: 'error'
    },
    controls: {
      matchers: {color: /(background|color)$/i}
    }
  }
};

export default preview;
