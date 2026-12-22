/**
 * Renders every story in the light and dark themes and runs axe against the
 * WCAG 2.x A and AA rules. Colour contrast is checked separately by
 * scripts/check-contrast.mjs, because jsdom computes no layout or colours.
 */
import {composeStories} from '@storybook/react-vite';
import {cleanup, render} from '@testing-library/react';
import axe from 'axe-core';
import type {ComponentType} from 'react';
import {afterEach, describe, expect, test} from 'vitest';

type StoryModule = Parameters<typeof composeStories>[0];

const modules = import.meta.glob<StoryModule>('../src/**/*.stories.tsx', {eager: true});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-theme');
});

for(const [path, module] of Object.entries(modules)) {
  describe(path.replace('../src/', ''), () => {
    for(const theme of ['light', 'dark'] as const) {
      const stories = composeStories(module, {initialGlobals: {theme}});
      for(const [name, Story] of Object.entries(stories) as Array<[string, ComponentType]>) {
        test(`${name} (${theme})`, async () => {
          render(<Story />);
          const results = await axe.run(document.body, {
            runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']},
            rules: {'color-contrast': {enabled: false}}
          });
          const problems = results.violations.map(v =>
            `${v.id}: ${v.help}\n${v.nodes.map(n => `  ${n.target.join(' ')}`).join('\n')}`);
          expect(problems, problems.join('\n\n')).toEqual([]);
        });
      }
    }
  });
}
