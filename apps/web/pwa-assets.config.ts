import {defineConfig, minimal2023Preset} from '@vite-pwa/assets-generator/config';

// Generates the app icons in public/ from public/icon.svg. Run with
// "pnpm --filter @acapy-mobile-wallet/web icons" after changing the icon.
// The icon is a full tile with the mark already inside the maskable safe
// zone, so no icon gets extra padding.
const tile = {padding: 0, resizeOptions: {background: '#0a0d12'}};

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    transparent: {...minimal2023Preset.transparent, ...tile},
    maskable: {...minimal2023Preset.maskable, ...tile},
    apple: {...minimal2023Preset.apple, ...tile}
  },
  images: ['public/icon.svg']
});
