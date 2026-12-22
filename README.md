# ACA-Py Cloud Wallet

A cloud wallet for [ACA-Py](https://github.com/openwallet-foundation/acapy):
an installable web app (PWA) and the server that connects it to a multi-tenant
ACA-Py agent. Each wallet user gets an ACA-Py subwallet; the server talks to
ACA-Py's admin API and receives its webhooks, and the browser talks only to the
server.

> Status: early. Passkey accounts and sessions work; ACA-Py integration and
> wallet features are next.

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
apps/
  server/   GraphQL API (Yoga + Pothos); talks to ACA-Py (not yet)
  web/      React app (Vite + Apollo Client)
packages/
  ui/       design system: tokens, themes, components, Storybook
```

## Accounts and sessions

Users sign in with a passkey only: no passwords and no usernames. Passkeys are
discoverable, so the browser offers the right one without the app remembering
who the user is. Sessions live on the server, in the Askar store; the browser
holds an HttpOnly, SameSite=Strict cookie. Open the app at
`http://localhost:5173` (not `127.0.0.1`): passkeys are bound to the hostname.

The server's Askar store (SQLite in development, Postgres by URI in production)
is encrypted with `CLOUD_WALLET_STORE_KEY`. Losing that key loses the store.

## Trusted documents

The server runs only the GraphQL operations the web app was built with.
GraphQL Code Generator writes `apps/web/src/gql/persisted-documents.json`
(hash to operation text) and embeds each hash in its document. Apollo Client
sends only the hash, for queries, mutations and subscriptions alike; the server
rejects any request that carries query text or an unknown hash. Write
operations with the generated `graphql()` function, then run
`pnpm --filter @acapy-cloud-wallet/web codegen` (the `dev`, `build` and `test`
scripts do this for you).

## Getting started

Requires Node 22 or later and pnpm 9.

```sh
pnpm install
pnpm setup:env        # creates .env with fresh development secrets
pnpm dev              # server on :4000, web app on http://localhost:5173
pnpm storybook        # component docs at http://localhost:6006
pnpm test             # contrast, accessibility, server and end-to-end tests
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
