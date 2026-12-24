# ACA-Py Mobile Wallet

A mobile wallet for [ACA-Py](https://github.com/openwallet-foundation/acapy):
an installable web app (PWA) and the server that connects it to a multi-tenant
ACA-Py agent. Each wallet user gets an ACA-Py subwallet; the server talks to
ACA-Py's admin API and receives its webhooks, and the browser talks only to the
server.

> Status: early. Passkey accounts, ACA-Py subwallets, live agent events,
> connections (by invitation link or QR code), notifications while the app is
> closed (Web Push), an offline shell and a webhook log for developers work;
> credentials are being planned.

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
  server/   GraphQL API (Yoga + Pothos); talks to ACA-Py
docker/     development ACA-Py agent (Docker Compose)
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

The sign-in screen has one main button. On a browser used with a wallet
before it is "Sign in with a passkey", elsewhere "Create a wallet"; the other
action is a link below it. The browser remembers only that it was used before
(no name or account), and forgets it when its passkey turns out not to be
registered. Creating a wallet goes straight to the passkey prompt; the server
names the wallet from two curated word lists, such as "Amber Falcon"
(`apps/server/src/auth/names.ts`). Right after, the app offers once to name
it; users can also rename it in Settings. Renaming also renames the passkey
where the browser supports the WebAuthn Signal API. A sign-in that finds no
passkey offers to create a wallet in place.

The server's Askar store (SQLite in development, Postgres by URI in production)
is encrypted with `MOBILE_WALLET_STORE_KEY`. Losing that key loses the store.

## Who can create a wallet

Every new wallet is an ACA-Py subwallet, so a public server should not let
anyone create them without limit. `MOBILE_WALLET_REGISTRATION` sets who can:

- `open` (the default): anyone. Fine for local development and closed networks.
- `invite`: people with an invite code. **Use this for public deployments.**
- `closed`: no one. Existing users can still sign in.

Create invites on the server with `pnpm invite`:

    pnpm invite --uses 5 --expires 7d   # prints the code and an invite link
    pnpm invite --list                  # live invites, without their codes
    pnpm invite --revoke <id>

A code looks like `K7QM-2HZD`. Only its hash is stored, so it is printed once,
with a link (`https://wallet.example.org/#/invite/K7QM-2HZD`) that opens the
app ready to create a wallet. Opening the app without a link asks for the code.
A use is taken only when the wallet is created, not when the passkey prompt
opens.

Rate limits apply in every mode, per client address: 10 wallet creations
started and 3 finished an hour, 30 sign-ins started every 10 minutes, and 60
short link reads a minute. Each wallet creates at most 30 invitations every 10
minutes. The
whole server creates at most 100 wallets an hour. IPv6 clients count by their
/64 network. Behind a reverse proxy, set `MOBILE_WALLET_TRUSTED_PROXIES` to the
number of proxies that append to `X-Forwarded-For` (usually 1); otherwise
every client looks like the proxy. With the default, 0, the header is ignored,
so clients cannot fake their address. The limits are counted in memory, per
server process.

## Passkeys

Settings lists the account's passkeys: name, when added and last used, and
whether the passkey manager syncs it ("Synced") or it lives on this device
only. A verified account can add passkeys and remove any but the last. Each
change first needs a confirmation with one of the account's passkeys, which
counts for 5 minutes in that session only, so a stolen session cookie cannot
add a passkey. New passkeys share the account's user handle, and an
authenticator that already holds one is excluded. After a removal, the app
tells the passkey manager which passkeys still work (WebAuthn Signal API).

When no passkey is synced, Home and Settings warn that losing the device
loses the wallet, and point to adding a passkey on another device: sign in
there, using the existing passkey through the browser's other-device option,
and add one from that device.

## Verifying the account

In Settings, the account holder can add an email address and a phone number.
Each is confirmed with a 6-digit code that works for 10 minutes and allows 5
wrong tries; a new code replaces the last. The account is verified once either
is confirmed. Codes are stored only as an HMAC. A confirmed address or number
belongs to one account; that it is taken is told only once its code is
confirmed, so asking for a code does not reveal which addresses have wallets.
Codes are rate limited: 5 an hour per account and 3 per address or number,
and the server sends at most 100 text messages an hour.

| Setting | Values |
| --- | --- |
| `MOBILE_WALLET_EMAIL_TRANSPORT` | `smtp`, or `log` (development); unset turns email off |
| `MOBILE_WALLET_SMTP_URL` | such as `smtps://user:password@smtp.example.org` (secret) |
| `MOBILE_WALLET_EMAIL_FROM` | such as `ACA-Py Mobile Wallet <no-reply@example.org>` |
| `MOBILE_WALLET_SMS_PROVIDER` | `twilio`, or `log` (development); unset turns phone off |
| `MOBILE_WALLET_TWILIO_ACCOUNT_SID` | the Twilio account SID |
| `MOBILE_WALLET_TWILIO_AUTH_TOKEN` | the Twilio auth token (secret) |
| `MOBILE_WALLET_TWILIO_FROM` | a sending number in E.164, or a Messaging Service SID (`MG...`) |

The `log` transports write messages, codes included, to the server log, and
are refused unless `MOBILE_WALLET_ORIGIN` is on localhost. Settings shows
only the kinds the server can send.

## ACA-Py tenants and webhooks

Registering an account creates an ACA-Py subwallet for it, in managed key mode
so the agent can handle messages while the user is away. The server generates
the subwallet's key and keeps it in the Askar store. At sign-in the server
fetches a tenant token and keeps it in the server-side session only; if ACA-Py
rejects it, the server fetches a new one and retries once.

Each subwallet's webhook URL is `{MOBILE_WALLET_WEBHOOK_BASE_URL}/webhooks#{key}`,
where the key is an HMAC of the wallet ID under `MOBILE_WALLET_WEBHOOK_SECRET`.
ACA-Py sends the key back as `X-API-Key` with each webhook to
`/webhooks/topic/{topic}/`, and the server checks it against `X-Wallet-Id`, so
a leaked key exposes one tenant only and the admin API key never leaves the
server. Accepted events reach that tenant's open apps through the
`walletEvents` subscription, as a topic, a state and a record ID.

## Contacts

Two wallets connect when one shows its code and the other scans it.

**My code** creates a single-use out-of-band invitation (DID Exchange 1.1 and
1.0, accepted automatically) and shows a QR code of its short link,
`{MOBILE_WALLET_ORIGIN}/oob/{id}` (Aries RFC 0434), with Copy link and Share.
Asked for `application/json`, the short link answers with the invitation;
otherwise it redirects to the long `?oob=` URL. Short links are kept in the
Askar store for `MOBILE_WALLET_SHORT_LINK_TTL_HOURS` (default 24), then answer
404. When someone connects, the code screen says so: the new connection's
`invitationId` matches the invitation's.

The server serves short links, so in production the reverse proxy must send
`/oob/` to the server as well as `/graphql` and `/webhooks/`. In development,
Vite proxies `/oob` to it. The service worker never caches `/oob/`.

**Scan a code** (or paste a link) accepts:
- out-of-band invitation JSON, or a URL with an `oob` parameter;
- a VCALM interaction URL (`?iuv=1`, optionally behind `interaction:` or
  `web+interaction:`): the server fetches its protocols and uses `didcomm`,
  following `interact` for at most two hops. An interaction offering no
  DIDComm is refused for now;
- any other https URL, as a short link: JSON with the invitation, or a
  redirect to an `oob` URL.

Links are fetched by the server, with only https to public addresses (http to
localhost is allowed when `MOBILE_WALLET_ORIGIN` is localhost). Every address
a name resolves to is checked when connecting, redirects are checked one by
one, and each scan makes at most 5 requests of at most 64 KB, 5 s each.
Legacy `c_i` and `d_m` invitations are not supported. QR codes are read with
the browser's BarcodeDetector, or a zxing polyfill whose wasm is served from
the app, not from a CDN.

Contacts see the account's name: a new subwallet's ACA-Py label is the
account's display name, and renaming the account renames the label (best
effort; a failure is retried at the next rename). Wallets created before this
take the account name at their next rename.

A contact's details (Edit, in the contact's details) hold a nickname, shown in
place of the name they gave wherever the contact appears, and private notes.
They are stored in the Askar store, encrypted at rest, one record per wallet
and connection, and never reach the other party or ACA-Py. A nickname is one
line of at most 80 characters, and notes at most 1000. Deleting the
connection, in the app or in the agent, deletes them.

## Webhook handlers

Every webhook topic ACA-Py sends (26 in acapy-agent 1.6.3, listed in
`apps/server/src/webhooks/topics.ts`) has a handler, registered by
`WebhookDispatcher`. A feature adds a subclass of `WebhookHandler` for its
topics and lists it in `FEATURE_HANDLERS`; every other topic gets
`NotImplementedHandler`, which only records the call. Handlers can act in the
wallet's ACA-Py tenant (`this.acapy(walletId)`), notify its user
(`this.notify(event)`) and log. Today the feature handlers are
`ConnectionsHandler` and `BasicMessagesHandler`.

ACA-Py gets its response as soon as the webhook's key is checked; handling
runs after. A handler that throws is logged and recorded, and never fails
the webhook. Each call is then published live to the wallet's open apps.

## Basic messages

Wallets exchange DIDComm basic messages (RFC 0095) with their connections.
ACA-Py keeps no copy of them, so the server stores both directions in the
Askar store, encrypted at rest, with one conversation record per connection
for the list and unread counts. A message webhook sent again is stored once.
The push sent while no app is open says only "New message", and the webhook
log redacts message text. Deleting a connection, in the app or in the agent,
deletes its messages.

Sending is queued: `sendMessage` stores the message as pending and returns.
Each connection's messages are handed to the agent one at a time, in order;
different connections and wallets send in parallel. ACA-Py accepts a message
for a connection that is not ready and drops it, so the server checks the
connection first. A failed attempt is retried after 5 s, 30 s, 2 min and
10 min, then the message is marked failed and `retryMessage` sends it again.
Messages to a deleted connection fail at once. "Sent" means handed to the
agent: basic messages have no delivery receipt. The queue lives in memory in
one server process and picks up pending messages at startup.

In the web app, Connections lists contacts by latest activity, with the last
message and an unread count (also on the Connections tab). A contact opens
their page (`#/connections/<id>`): the conversation, a box to write, and
their details behind the info button. Screens read contacts through one
model, `apps/web/src/contacts.ts`, where contact details the user manages
later belong.

## Logging and the webhook log

The server logs structured JSON with pino (readable lines under `pnpm dev`).
Set the level with `MOBILE_WALLET_LOG_LEVEL` (default `info`) and readable
output with `MOBILE_WALLET_LOG_FORMAT=pretty`. Keys, tokens, secrets, cookies
and push endpoints are redacted from log lines, and webhook payloads are never
logged.

Each wallet also keeps its own webhook log in the Askar store: time, topic,
state, record ID, handler, outcome, duration and the payload, with
secret-looking fields (keys, secrets, tokens, JWTs, seeds, signatures)
redacted and payloads cut at 16 KB. Entries are kept for 7 days, at most 500
per wallet. Users see it under Settings, Advanced, Developer tools, Webhook
log.

## Notifications (Web Push)

When none of a wallet's apps is open, events worth the user's attention go to
the browsers that turned on notifications in the app. Each topic's webhook
handler decides what is worth a notification; today that is a new connection
becoming active. An app counts as open while its `walletEvents` subscription
is connected.

The push carries only the event's topic, state and record ID, so the browser
vendor's push service sees no labels or credential data, and the service
worker (`apps/web/public/sw.js`) shows generic text. The server posts only to
https endpoints at the major browsers' push services, and deletes a
subscription when its push service answers 404 or 410. Signing out removes
the browser's subscription.

The server's VAPID key pair, which identifies it to push services, is derived
from `MOBILE_WALLET_WEBHOOK_SECRET` under its own label, so there is no key to
store. Rotating the webhook secret therefore also ends every push
subscription; users turn notifications on again. Push services contact the
server's operator at `MOBILE_WALLET_VAPID_SUBJECT` (a `mailto:` or `https:`
URL, not on localhost), which defaults to the wallet's origin when that is
public https. On iPhone and iPad, notifications work only once the app is
added to the Home Screen.

## Offline and installing

The web app is installable (it has a web app manifest and icons) and its
service worker, `apps/web/src/sw/sw.ts`, caches the built app shell, so the
app opens without a network. Page loads try the network first and fall back
to the cached shell; built files come from the cache. Wallet data
(`/graphql`) and short links (`/oob/`) are never cached: offline, the app says so and tries again when
the connection returns. A new version takes over at the next launch. In
development the service worker caches nothing.

Where the browser offers to install the app (Chrome, Edge, Samsung Internet),
the sign-in screen and Settings show "Install the app", which opens the
browser's own prompt (`apps/web/src/install.ts`). On iPhone and iPad, which
have no install prompt, the button shows the Share → Add to Home Screen
steps. Web Push on iOS works only in the Home Screen app.

The icons in `apps/web/public` are generated from the **placeholder**
`icon.svg`; after replacing it, run `pnpm --filter @acapy-mobile-wallet/web icons`.

## Trusted documents

The server runs only the GraphQL operations the web app was built with.
GraphQL Code Generator writes `apps/web/src/gql/persisted-documents.json`
(hash to operation text) and embeds each hash in its document. Apollo Client
sends only the hash, for queries, mutations and subscriptions alike; the server
rejects any request that carries query text or an unknown hash. Write
operations with the generated `graphql()` function, then run
`pnpm --filter @acapy-mobile-wallet/web codegen` (the `dev`, `build` and `test`
scripts do this for you).

## Getting started

Requires Node 22 or later and pnpm 9.

```sh
pnpm install
pnpm setup:env        # creates .env with fresh development secrets
pnpm acapy:up         # development ACA-Py agent (Docker), admin API on :8020
pnpm dev              # server on :4000, web app on http://localhost:5173
pnpm storybook        # component docs at http://localhost:6006
pnpm test             # contrast, accessibility, server and end-to-end tests
pnpm test:integration # server against the development agent (needs acapy:up)
pnpm lint
pnpm typecheck
```

`pnpm setup:env` fills in any empty value from `.env.example` and never
changes values already set. The development agent runs multi-tenant with no
ledger and reaches the server at `host.docker.internal:4000`. Stop it with
`pnpm acapy:down`; its wallet data stays in a Docker volume.

## Design system

`packages/ui` holds the tokens (colour, type, spacing, radius, elevation,
motion), light and dark themes, and accessible components for the wallet's
screens. Every colour pairing the components use is checked against WCAG 2.2 AA
by `pnpm --filter @acapy-mobile-wallet/ui test:contrast`, and every story is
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
