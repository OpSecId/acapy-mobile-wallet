import type {StorybookConfig} from '@storybook/react-vite';

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.mdx', '../src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
  typescript: {
    // react-docgen reads prop types without needing the TypeScript compiler API.
    reactDocgen: 'react-docgen'
  }
};

export default config;
