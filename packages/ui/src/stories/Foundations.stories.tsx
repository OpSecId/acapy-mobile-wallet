import type {Meta, StoryObj} from '@storybook/react-vite';

const meta = {
  title: 'Foundations/Tokens',
  parameters: {layout: 'padded'}
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const SWATCHES: Array<{group: string; tokens: Array<[string, string]>}> = [
  {
    group: 'Surfaces',
    tokens: [
      ['bg', '--cw-bg'], ['surface', '--cw-surface'], ['surface-raised', '--cw-surface-raised'],
      ['surface-sunken', '--cw-surface-sunken'], ['surface-hover', '--cw-surface-hover'],
      ['surface-pressed', '--cw-surface-pressed']
    ]
  },
  {
    group: 'Text and borders',
    tokens: [
      ['fg', '--cw-fg'], ['fg-muted', '--cw-fg-muted'], ['fg-disabled', '--cw-fg-disabled'],
      ['border', '--cw-border'], ['border-strong', '--cw-border-strong']
    ]
  },
  {
    group: 'Brand (placeholder)',
    tokens: [
      ['accent', '--cw-brand-accent'], ['accent-hover', '--cw-brand-accent-hover'],
      ['accent-pressed', '--cw-brand-accent-pressed'], ['on-accent', '--cw-brand-on-accent'],
      ['accent-subtle', '--cw-brand-accent-subtle'], ['accent-text', '--cw-brand-accent-text'],
      ['brand-mark', '--cw-brand-mark']
    ]
  },
  {
    group: 'Status',
    tokens: [
      ['success-subtle', '--cw-success-subtle'], ['success-text', '--cw-success-text'],
      ['warning-subtle', '--cw-warning-subtle'], ['warning-text', '--cw-warning-text'],
      ['danger-subtle', '--cw-danger-subtle'], ['danger-text', '--cw-danger-text'],
      ['danger-solid', '--cw-danger-solid'], ['info-subtle', '--cw-info-subtle'], ['info-text', '--cw-info-text']
    ]
  }
];

export const Colours: Story = {
  render: () => (
    <div className="flex flex-col gap-8">
      <p className="max-w-prose text-base text-fg-muted">
        Semantic colour tokens. Switch the theme in the toolbar to see the dark values. Brand values are
        placeholders until the ACA-Py identity publishes official colours.
      </p>
      {SWATCHES.map(({group, tokens}) => (
        <section key={group} className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-fg">{group}</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {tokens.map(([name, variable]) => (
              <li key={name} className="overflow-hidden rounded-md border border-border bg-surface">
                <span aria-hidden="true" className="block h-14 border-b border-border" style={{background: `var(${variable})`}} />
                <span className="flex flex-col px-3 py-2">
                  <span className="text-sm font-medium text-fg">{name}</span>
                  <code className="text-xs text-fg-muted">{variable}</code>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
};

const TYPE_SCALE = [
  ['text-3xl', 'Page heading'], ['text-2xl', 'Section heading'], ['text-xl', 'Screen title'],
  ['text-lg', 'Card and dialog title'], ['text-base', 'Body and input text'], ['text-sm', 'Labels and secondary text'],
  ['text-xs', 'Captions and timestamps']
] as const;

export const Typography: Story = {
  render: () => (
    <ul className="flex flex-col gap-4">
      {TYPE_SCALE.map(([cls, use]) => (
        <li key={cls} className="flex flex-col gap-1 border-b border-border pb-4">
          <span className={`${cls} font-semibold text-fg`}>The quick brown fox shares a credential</span>
          <span className="text-sm text-fg-muted"><code>{cls}</code>: {use}</span>
        </li>
      ))}
    </ul>
  )
};

export const RadiusAndElevation: Story = {
  name: 'Radius and elevation',
  render: () => (
    <div className="flex flex-col gap-8">
      <ul className="flex flex-wrap gap-4">
        {['rounded-sm', 'rounded-md', 'rounded-lg', 'rounded-xl', 'rounded-full'].map(cls => (
          <li key={cls} className="flex flex-col items-center gap-2">
            <span aria-hidden="true" className={`size-16 border-2 border-border-strong bg-surface ${cls}`} />
            <code className="text-xs text-fg-muted">{cls}</code>
          </li>
        ))}
      </ul>
      <ul className="flex flex-wrap gap-6">
        {['shadow-1', 'shadow-2', 'shadow-3'].map(cls => (
          <li key={cls} className="flex flex-col items-center gap-2">
            <span aria-hidden="true" className={`size-20 rounded-lg bg-surface-raised ${cls}`} />
            <code className="text-xs text-fg-muted">{cls}</code>
          </li>
        ))}
      </ul>
    </div>
  )
};
