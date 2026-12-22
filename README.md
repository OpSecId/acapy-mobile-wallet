# ACA-Py Cloud Wallet

A cloud wallet for [ACA-Py](https://github.com/openwallet-foundation/acapy):
an installable web app (PWA) and the server that connects it to a multi-tenant
ACA-Py agent. Each wallet user gets an ACA-Py subwallet; the server talks to
ACA-Py's admin API and receives its webhooks, and the browser talks only to the
server.

> Status: early. Only the design system exists so far.

## Planned architecture

| Part | Technology |
|---|---|
| Web app (`apps/web`) | React, Vite, Apollo Client, installable and offline-capable shell |
| Server (`apps/server`) | TypeScript on Node, GraphQL Yoga with Pothos, Askar storage |
| API | GraphQL with trusted documents: the server accepts only operations built into the app |
| Live updates | GraphQL subscriptions while the app is open, Web Push while it is closed |
| Design system (`packages/ui`) | React Aria Components, Tailwind CSS, Storybook |

The browser holds only a session cookie. ACA-Py tokens, the admin API key and
the webhook secret stay on the server. Webhooks are authenticated with a key
per tenant, derived from one server secret.

## Repository layout

```
packages/
  ui/    design system: tokens, themes, components, Storybook
```

## Getting started

Requires Node 22 or later and pnpm 9.

```sh
pnpm install
pnpm storybook        # component docs at http://localhost:6006
pnpm test             # contrast check and accessibility tests
pnpm lint
pnpm typecheck
```

## Design system

`packages/ui` holds the tokens (colour, type, spacing, radius, elevation,
motion), light and dark themes, and accessible components for the wallet's
screens. Every colour pairing the components use is checked against WCAG 2.2 AA
by `pnpm --filter @acapy-cloud-wallet/ui test:contrast`, and every story is
checked with axe in both themes.

The brand colours, font and logo mark are **placeholders**. The ACA-Py logo
and orange accent were chosen in
[openwallet-foundation/acapy#3929](https://github.com/openwallet-foundation/acapy/issues/3929)
but have no published colour values or files yet. Replace the values in
`packages/ui/src/styles/tokens.css` and the mark in
`packages/ui/src/brand/PlaceholderLogo.tsx` when they are released.

Deployers can rebrand the wallet by overriding the `--cw-brand-*` tokens and
passing their own app name and logo to `BrandProvider`.

## License

[Apache License 2.0](LICENSE)
