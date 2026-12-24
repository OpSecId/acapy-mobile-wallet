import SchemaBuilder from '@pothos/core';
import type {AuthenticationResponseJSON, RegistrationResponseJSON} from '@simplewebauthn/server';
import {GraphQLError} from 'graphql';
import {AcapyError} from './acapy/AcapyAdmin';
import {toConnection, type ConnRecord, type Connection} from './acapy/connections';
import {InvitationError} from './acapy/invitations';
import {
  authError, type AuthService, type PasskeyUserDetails, type RegistrationMode, type ResolvedSession
} from './auth/AuthService';
import type {AccountRecord, PasskeyRecord, VerifiedAddress} from './auth/records';
import type {EventBus, WalletEvent} from './events/bus';
import type {Presence} from './events/presence';
import type {ResponseCookies} from './http/cookies';
import {
  ContactError, MAX_NICKNAME_LENGTH, MAX_NOTES_LENGTH, type ContactRecord, type ContactStore
} from './contacts/ContactStore';
import type {PublicFetcher} from './invitations/publicFetch';
import {resolveInvitation} from './invitations/resolveInvitation';
import type {ShortLinks} from './invitations/ShortLinks';
import type {RateLimiter} from './limits/RateLimiter';
import type {MessageSender} from './messages/MessageSender';
import {
  MAX_MESSAGE_LENGTH, type ConversationRecord, type MessageRecord, type MessageStore
} from './messages/MessageStore';
import {PushSubscriptionError, type PushService} from './push/PushService';
import type {VerificationKind} from './accountVerification/addresses';
import type {AccountVerificationService} from './accountVerification/AccountVerificationService';
import type {TopicRegistration, WebhookDispatcher} from './webhooks/WebhookDispatcher';
import type {WebhookLog, WebhookLogEntry, WebhookOutcome} from './webhooks/WebhookLog';

export interface CookieSettings {
  sessionName: string;
  ceremonyName: string;
  secure: boolean;
  sessionMaxAgeSeconds: number;
  ceremonyMaxAgeSeconds: number;
}

/** Calls the signed-in tenant's ACA-Py API, refreshing its token when needed. */
export type TenantApi = <T>(method: string, path: string, body?: unknown) => Promise<T>;

export interface Context {
  auth: AuthService;
  /** The signed-in account, or null. */
  account: AccountRecord | null;
  /** The signed-in session with its ACA-Py tenant, or null. */
  session: ResolvedSession | null;
  /** The signed-in tenant's ACA-Py API, or null. */
  tenant: TenantApi | null;
  events: EventBus;
  /** Counts each wallet's open apps, so Web Push goes only to closed ones. */
  presence: Presence;
  push: PushService;
  webhookLog: WebhookLog;
  dispatcher: WebhookDispatcher;
  sessionToken?: string;
  ceremonyToken?: string;
  cookies: ResponseCookies;
  cookieSettings: CookieSettings;
  /** The client's address (an IPv6 /64), the key for per-client rate limits. */
  clientAddress: string;
  limiter: RateLimiter;
  messages: MessageStore;
  sender: MessageSender;
  shortLinks: ShortLinks;
  /** Opens links users scan or paste, keeping to public https addresses. */
  fetcher: PublicFetcher;
  contacts: ContactStore;
  accountVerification: AccountVerificationService;
}

// Each request reads the wallet's contact details once, however many connections it shows.
const contactDetails = new WeakMap<Context, Promise<Map<string, ContactRecord>>>();

function contactOf(ctx: Context, connectionId: string): Promise<ContactRecord | undefined> {
  if(!ctx.session) {
    return Promise.resolve(undefined);
  }
  let details = contactDetails.get(ctx);
  if(!details) {
    details = ctx.contacts.list(ctx.session.tenant.walletId);
    contactDetails.set(ctx, details);
  }
  return details.then(map => map.get(connectionId));
}

const builder = new SchemaBuilder<{
  Context: Context;
  DefaultFieldNullability: false;
  Scalars: {
    DateTime: {Input: Date; Output: Date | string};
    JSON: {Input: unknown; Output: unknown};
  };
}>({defaultFieldNullability: false});

builder.scalarType('DateTime', {
  description: 'An ISO 8601 date and time, in UTC.',
  serialize: value => (typeof value === 'string' ? new Date(value) : value).toISOString(),
  parseValue: value => {
    const date = new Date(String(value));
    if(Number.isNaN(date.getTime())) {
      throw new TypeError('Invalid DateTime.');
    }
    return date;
  }
});

builder.scalarType('JSON', {
  description: 'A JSON value: WebAuthn options and responses, passed through unchanged.',
  serialize: value => value,
  parseValue: value => value
});

const VerifiedAddressRef = builder.objectRef<VerifiedAddress>('VerifiedAddress').implement({
  description: 'An email address or phone number the account holder confirmed with a code.',
  fields: t => ({
    value: t.exposeString('value', {description: 'The email address in lowercase, or the phone number in E.164.'}),
    verifiedAt: t.expose('verifiedAt', {type: 'DateTime'})
  })
});

const AccountRef = builder.objectRef<AccountRecord>('Account').implement({
  description: 'A wallet user.',
  fields: t => ({
    id: t.exposeID('id'),
    displayName: t.exposeString('displayName'),
    createdAt: t.expose('createdAt', {type: 'DateTime'}),
    email: t.field({type: VerifiedAddressRef, nullable: true, resolve: account => account.email ?? null}),
    phone: t.field({type: VerifiedAddressRef, nullable: true, resolve: account => account.phone ?? null}),
    verified: t.boolean({
      description: 'Whether the account has a verified email address or phone number.',
      resolve: account => Boolean(account.email || account.phone)
    })
  })
});

const AccountVerificationChannelsRef = builder.objectRef<Record<VerificationKind, boolean>>('AccountVerificationChannels').implement({
  description: 'What this server can send verification codes to.',
  fields: t => ({
    email: t.exposeBoolean('email'),
    phone: t.exposeBoolean('phone')
  })
});

const AccountVerificationStartedRef = builder.objectRef<{value: string; expiresAt: string}>('AccountVerificationStarted').implement({
  description: 'A code is on its way.',
  fields: t => ({
    sentTo: t.exposeString('value', {description: 'The address or number, as the server reads it.'}),
    expiresAt: t.expose('expiresAt', {type: 'DateTime'})
  })
});

const PasskeyRef = builder.objectRef<PasskeyRecord>('Passkey').implement({
  description: 'A passkey that signs in to this account.',
  fields: t => ({
    id: t.exposeID('credentialId', {description: 'The credential ID, base64url.'}),
    name: t.string({resolve: passkey => passkey.name ?? 'Passkey 1'}),
    createdAt: t.expose('createdAt', {type: 'DateTime'}),
    lastUsedAt: t.expose('lastUsedAt', {type: 'DateTime', nullable: true}),
    synced: t.boolean({
      description: 'Whether its passkey manager backs it up, such as to the user\'s cloud account. ' +
        'One that is not lives on one device only.',
      resolve: passkey => passkey.backedUp
    })
  })
});

const PasskeysChangedRef = builder.objectRef<{passkeys: PasskeyRecord[]; rpId: string; userId: string}>('PasskeysChanged')
  .implement({
    description: 'The account\'s passkeys after a change, and what the browser needs to tell its passkey manager ' +
      '(PublicKeyCredential.signalAllAcceptedCredentials).',
    fields: t => ({
      passkeys: t.field({type: [PasskeyRef], resolve: result => result.passkeys}),
      rpId: t.exposeString('rpId'),
      userId: t.exposeString('userId', {description: 'The WebAuthn user handle, base64url.'})
    })
  });

function clearCeremony(ctx: Context): void {
  ctx.cookies.clear(ctx.cookieSettings.ceremonyName, {secure: ctx.cookieSettings.secure});
}

function requireAccount(ctx: {account: AccountRecord | null}): AccountRecord {
  if(!ctx.account) {
    throw authError('Not signed in.');
  }
  return ctx.account;
}

const PasskeyUserDetailsRef = builder.objectRef<PasskeyUserDetails>('PasskeyUserDetails').implement({
  description: 'What the browser needs to rename the account\'s passkey (PublicKeyCredential.signalCurrentUserDetails).',
  fields: t => ({
    rpId: t.exposeString('rpId'),
    userId: t.exposeString('userId', {description: 'The WebAuthn user handle, base64url.'}),
    name: t.exposeString('name'),
    displayName: t.exposeString('displayName')
  })
});

const AccountRenamedRef = builder.objectRef<{account: AccountRecord; passkey: PasskeyUserDetails}>('AccountRenamed')
  .implement({
    fields: t => ({
      account: t.field({type: AccountRef, resolve: result => result.account}),
      passkey: t.field({type: PasskeyUserDetailsRef, resolve: result => result.passkey})
    })
  });

const WalletEventRef = builder.objectRef<WalletEvent>('WalletEvent').implement({
  description: 'An event from the ACA-Py agent for the signed-in wallet.',
  fields: t => ({
    topic: t.exposeString('topic', {description: 'The webhook topic, such as connections or out_of_band.'}),
    state: t.exposeString('state', {nullable: true, description: 'The record\'s new state, when it has one.'}),
    recordId: t.exposeString('recordId', {nullable: true, description: 'The ID of the record that changed.'}),
    receivedAt: t.expose('receivedAt', {type: 'DateTime'})
  })
});

const RegistrationModeRef = builder.enumType('RegistrationMode', {
  description: 'Who can create a wallet on this server. Existing users can always sign in.',
  values: {
    OPEN: {value: 'open', description: 'Anyone can create a wallet.'},
    INVITE: {value: 'invite', description: 'Creating a wallet needs an invite code.'},
    CLOSED: {value: 'closed', description: 'No new wallets.'}
  } as const satisfies Record<string, {value: RegistrationMode; description: string}>
});

const ConnectionStateRef = builder.enumType('ConnectionState', {
  description: 'Where a connection stands, from the user\'s point of view.',
  values: {
    PENDING: {description: 'The connection is being set up.'},
    ACTIVE: {description: 'The connection is ready.'},
    FAILED: {description: 'Setting up the connection failed, or the other party ended it.'}
  } as const
});

const ConnectionRef = builder.objectRef<Connection>('Connection').implement({
  description: 'A DIDComm connection between this wallet and another party, such as an issuer.',
  fields: t => ({
    id: t.exposeID('id'),
    label: t.exposeString('label', {nullable: true, description: 'The name the other party gave.'}),
    state: t.expose('state', {type: ConnectionStateRef}),
    createdAt: t.expose('createdAt', {type: 'DateTime', nullable: true}),
    invitationId: t.exposeID('invitationId', {
      nullable: true, description: 'The out-of-band invitation it came from, such as one from createInvitation.'
    }),
    nickname: t.string({
      nullable: true,
      description: 'What the user calls them, in place of their label. Only this wallet sees it.',
      resolve: async (connection, _args, ctx) => (await contactOf(ctx, connection.id))?.nickname ?? null
    }),
    notes: t.string({
      nullable: true,
      description: 'The user\'s notes about them. Only this wallet sees them.',
      resolve: async (connection, _args, ctx) => (await contactOf(ctx, connection.id))?.notes ?? null
    })
  })
});

const OUTCOMES: Record<WebhookOutcome, string> = {
  handled: 'HANDLED', ignored: 'IGNORED', not_implemented: 'NOT_IMPLEMENTED', unknown_topic: 'UNKNOWN_TOPIC',
  error: 'ERROR'
};

interface ContactInvitation {
  url: string;
  invitationUrl: string;
  invitationId: string;
  expiresAt: string;
}

const ContactInvitationRef = builder.objectRef<ContactInvitation>('ContactInvitation').implement({
  description: 'A single-use invitation to connect with this wallet, for someone else to scan.',
  fields: t => ({
    url: t.exposeString('url', {description: 'The short link to the invitation: what the QR code shows.'}),
    invitationUrl: t.exposeString('invitationUrl', {description: 'The full out-of-band invitation URL.'}),
    invitationId: t.exposeID('invitationId', {
      description: 'The invitation message ID: the invitationId of the connection it leads to.'
    }),
    expiresAt: t.expose('expiresAt', {type: 'DateTime', description: 'When the short link stops working.'})
  })
});

const WebhookOutcomeRef = builder.enumType('WebhookOutcome', {
  description: 'What the server did with a webhook.',
  values: {
    HANDLED: {description: 'A feature handled it.'},
    IGNORED: {description: 'Its handler had nothing to do for this state.'},
    NOT_IMPLEMENTED: {description: 'No feature handles this topic yet.'},
    UNKNOWN_TOPIC: {description: 'The topic is not one this server knows.'},
    ERROR: {description: 'Its handler failed.'}
  } as const
});

const MessageDirectionRef = builder.enumType('MessageDirection', {
  values: {
    RECEIVED: {value: 'received', description: 'From the other party.'},
    SENT: {value: 'sent', description: 'From this wallet.'}
  } as const
});

const MessageStatusRef = builder.enumType('MessageStatus', {
  values: {
    RECEIVED: {value: 'received', description: 'A message from the other party.'},
    PENDING: {value: 'pending', description: 'Waiting to be sent; retried automatically.'},
    SENT: {value: 'sent', description: 'Handed to the agent. Basic messages have no delivery receipt.'},
    FAILED: {value: 'failed', description: 'Could not be sent. retryMessage tries again.'}
  } as const
});

const MessageRef = builder.objectRef<MessageRecord>('Message').implement({
  description: 'A DIDComm basic message to or from a connection.',
  fields: t => ({
    id: t.exposeID('id'),
    connectionId: t.exposeID('connectionId'),
    direction: t.field({type: MessageDirectionRef, resolve: message => message.direction}),
    content: t.exposeString('content'),
    status: t.field({type: MessageStatusRef, resolve: message => message.status}),
    createdAt: t.expose('createdAt', {type: 'DateTime', description: 'When it was received, or written.'}),
    sentAt: t.field({
      type: 'DateTime', nullable: true,
      description: 'The sender\'s time for received messages; when it was handed to the agent for sent ones.',
      resolve: message => message.sentAt
    })
  })
});

const ConversationRef = builder.objectRef<ConversationRecord>('Conversation').implement({
  description: 'The basic messages with one connection.',
  fields: t => ({
    connectionId: t.exposeID('connectionId'),
    preview: t.exposeString('preview', {description: 'The start of the last message.'}),
    lastMessageId: t.exposeID('lastMessageId'),
    lastDirection: t.field({type: MessageDirectionRef, resolve: c => c.lastDirection}),
    lastStatus: t.field({type: MessageStatusRef, resolve: c => c.lastStatus}),
    lastMessageAt: t.expose('lastMessageAt', {type: 'DateTime'}),
    unreadCount: t.exposeInt('unreadCount')
  })
});

const WebhookLogEntryRef = builder.objectRef<WebhookLogEntry>('WebhookLogEntry').implement({
  description: 'A webhook call from the agent for the signed-in wallet, for the developer view.',
  fields: t => ({
    id: t.exposeID('id', {description: 'Sortable: newer entries have greater IDs.'}),
    receivedAt: t.expose('receivedAt', {type: 'DateTime'}),
    topic: t.exposeString('topic'),
    state: t.exposeString('state', {nullable: true}),
    recordId: t.exposeString('recordId', {nullable: true}),
    handler: t.exposeString('handler', {nullable: true}),
    outcome: t.field({
      type: WebhookOutcomeRef,
      resolve: entry => OUTCOMES[entry.outcome] as 'HANDLED' | 'IGNORED' | 'NOT_IMPLEMENTED' | 'UNKNOWN_TOPIC' | 'ERROR'
    }),
    summary: t.exposeString('summary', {nullable: true}),
    error: t.exposeString('error', {nullable: true}),
    durationMs: t.exposeFloat('durationMs'),
    payload: t.field({
      type: 'JSON', nullable: true,
      description: 'The webhook body with secret-looking fields redacted; a string when it was cut short.',
      resolve: entry => entry.payload
    }),
    payloadTruncated: t.exposeBoolean('payloadTruncated')
  })
});

const WebhookTopicRef = builder.objectRef<TopicRegistration>('WebhookTopic').implement({
  description: 'An agent webhook topic and the handler registered for it.',
  fields: t => ({
    topic: t.exposeString('topic'),
    handler: t.exposeString('handler'),
    implemented: t.exposeBoolean('implemented', {description: 'Whether a feature handles this topic yet.'})
  })
});

const PushSubscriptionInputRef = builder.inputType('PushSubscriptionInput', {
  description: 'A browser\'s Web Push subscription, from PushSubscription.toJSON().',
  fields: t => ({
    endpoint: t.string({required: true, description: 'The push service URL for this browser.'}),
    p256dh: t.string({required: true, description: 'The browser\'s P-256 public key, base64url.'}),
    auth: t.string({required: true, description: 'The authentication secret, base64url.'})
  })
});

function requireTenant(ctx: Context): TenantApi {
  if(!ctx.tenant) {
    throw authError('Not signed in.');
  }
  return ctx.tenant;
}

const isNotFound = (error: unknown) => error instanceof AcapyError && error.status === 404;

/** The signed-in wallet's ID. */
function requireWallet(ctx: Context): string {
  if(!ctx.session) {
    throw authError('Not signed in.');
  }
  return ctx.session.tenant.walletId;
}

const messageNotFound = () => new GraphQLError('No such message.', {extensions: {code: 'NOT_FOUND'}});

const notFound = () => new GraphQLError('No such connection.', {extensions: {code: 'NOT_FOUND'}});

const connectionPath = (id: string) => `/connections/${encodeURIComponent(id)}`;

/** Checks the outline of a WebAuthn response from the browser. */
function credentialResponse<T>(value: unknown): T {
  const ok = typeof value === 'object' && value !== null &&
    typeof (value as {id?: unknown}).id === 'string' &&
    typeof (value as {response?: unknown}).response === 'object';
  if(!ok) {
    throw new GraphQLError('Malformed passkey response.', {extensions: {code: 'BAD_USER_INPUT'}});
  }
  return value as T;
}

function signIn(ctx: Context, token: string): void {
  const {cookies, cookieSettings: c} = ctx;
  cookies.set(c.sessionName, token, {maxAgeSeconds: c.sessionMaxAgeSeconds, secure: c.secure});
  cookies.clear(c.ceremonyName, {secure: c.secure});
}

function startCeremony(ctx: Context, token: string): void {
  const {cookies, cookieSettings: c} = ctx;
  cookies.set(c.ceremonyName, token, {maxAgeSeconds: c.ceremonyMaxAgeSeconds, secure: c.secure});
}

builder.queryType({
  fields: t => ({
    me: t.field({
      type: AccountRef,
      nullable: true,
      description: 'The signed-in account, or null when signed out.',
      resolve: (_root, _args, {account}) => account
    }),
    passkeys: t.field({
      type: [PasskeyRef],
      description: 'The signed-in account\'s passkeys, oldest first.',
      resolve: (_root, _args, ctx) => ctx.auth.passkeys(requireAccount(ctx).id)
    }),
    accountVerificationChannels: t.field({
      type: AccountVerificationChannelsRef,
      description: 'What this server can send verification codes to.',
      resolve: (_root, _args, {accountVerification}) => accountVerification.channels
    }),
    registrationMode: t.field({
      type: RegistrationModeRef,
      description: 'Who can create a wallet, so the sign-in screen offers the right actions.',
      resolve: (_root, _args, {auth}) => auth.registrationMode
    }),
    pushPublicKey: t.string({
      description: 'The server\'s VAPID public key (base64url), the applicationServerKey for PushManager.subscribe.',
      resolve: (_root, _args, {push}) => push.publicKey
    }),
    webhookLog: t.field({
      type: [WebhookLogEntryRef],
      description: 'The signed-in wallet\'s recent webhook calls, newest first. Kept for 7 days, at most 500.',
      args: {
        limit: t.arg.int({defaultValue: 50, description: 'At most 200.'}),
        before: t.arg.id({description: 'Only entries older than this entry ID, for the next page.'})
      },
      resolve: async (_root, {limit, before}, {session, webhookLog}) => {
        if(!session) {
          throw authError('Not signed in.');
        }
        return webhookLog.list(session.tenant.walletId, {limit: limit ?? 50, before: before ? String(before) : null});
      }
    }),
    webhookTopics: t.field({
      type: [WebhookTopicRef],
      description: 'Every agent webhook topic this server registers, and whether a feature handles it.',
      resolve: (_root, _args, {account, dispatcher}) => {
        if(!account) {
          throw authError('Not signed in.');
        }
        return dispatcher.registrations();
      }
    }),
    connections: t.field({
      type: [ConnectionRef],
      description: 'This wallet\'s connections, newest first.',
      resolve: async (_root, _args, ctx) => {
        const {results} = await requireTenant(ctx)<{results: ConnRecord[]}>('GET', '/connections?limit=1000');
        return results.map(toConnection)
          .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
      }
    }),
    conversations: t.field({
      type: [ConversationRef],
      description: 'This wallet\'s basic message conversations, most recent first.',
      resolve: (_root, _args, ctx) => ctx.messages.conversations(requireWallet(ctx))
    }),
    messages: t.field({
      type: [MessageRef],
      description: 'Basic messages with a connection, newest first.',
      args: {
        connectionId: t.arg.id({required: true}),
        limit: t.arg.int({defaultValue: 50, description: 'At most 200.'}),
        before: t.arg.id({description: 'Only messages older than this message ID, for the next page.'})
      },
      resolve: (_root, {connectionId, limit, before}, ctx) => ctx.messages.list(requireWallet(ctx), String(connectionId), {
        limit: limit ?? 50, before: before ? String(before) : null
      })
    }),
    connection: t.field({
      type: ConnectionRef,
      nullable: true,
      args: {id: t.arg.id({required: true})},
      resolve: async (_root, {id}, ctx) => {
        try {
          return toConnection(await requireTenant(ctx)<ConnRecord>('GET', connectionPath(String(id))));
        } catch(error) {
          if(isNotFound(error)) {
            return null;
          }
          throw error;
        }
      }
    })
  })
});

builder.mutationType({
  fields: t => ({
    renameAccount: t.field({
      type: AccountRenamedRef,
      description: 'Renames the signed-in account (1 to 64 characters).',
      args: {displayName: t.arg.string({required: true})},
      resolve: async (_root, {displayName}, {account, auth}) => {
        if(!account) {
          throw authError('Not signed in.');
        }
        return auth.renameAccount(account.id, displayName);
      }
    }),
    beginStepUp: t.field({
      type: 'JSON',
      description: 'Starts confirming with one of this account\'s passkeys, which adding or removing passkeys ' +
        'needs. Returns WebAuthn request options.',
      resolve: async (_root, _args, ctx) => {
        const account = requireAccount(ctx);
        ctx.limiter.enforce('beginSignIn', ctx.clientAddress);
        const {options, ceremonyToken} = await ctx.auth.beginStepUp(account);
        startCeremony(ctx, ceremonyToken);
        return options;
      }
    }),
    finishStepUp: t.field({
      type: 'DateTime',
      description: 'Verifies the confirmation. Returns until when passkeys can be changed without another.',
      args: {response: t.arg({type: 'JSON', required: true})},
      resolve: async (_root, {response}, ctx) => {
        const until = await ctx.auth.finishStepUp(ctx.sessionToken, requireAccount(ctx), ctx.ceremonyToken,
          credentialResponse<AuthenticationResponseJSON>(response));
        clearCeremony(ctx);
        return until;
      }
    }),
    beginAddPasskey: t.field({
      type: 'JSON',
      description: 'Starts adding a passkey. Needs a verified account (NOT_VERIFIED) and a confirmation in the ' +
        'last 5 minutes (STEP_UP_REQUIRED). Returns WebAuthn creation options.',
      args: {name: t.arg.string({description: 'Such as "Work laptop". Defaults to "Passkey 2" and so on.'})},
      resolve: async (_root, {name}, ctx) => {
        const {options, ceremonyToken} = await ctx.auth.beginAddPasskey(ctx.sessionToken, requireAccount(ctx), name);
        startCeremony(ctx, ceremonyToken);
        return options;
      }
    }),
    finishAddPasskey: t.field({
      type: PasskeyRef,
      description: 'Verifies and saves the new passkey.',
      args: {response: t.arg({type: 'JSON', required: true})},
      resolve: async (_root, {response}, ctx) => {
        const passkey = await ctx.auth.finishAddPasskey(ctx.sessionToken, requireAccount(ctx), ctx.ceremonyToken,
          credentialResponse<RegistrationResponseJSON>(response));
        clearCeremony(ctx);
        return passkey;
      }
    }),
    removePasskey: t.field({
      type: PasskeysChangedRef,
      description: 'Removes one of this account\'s passkeys, never the last. Needs what beginAddPasskey needs.',
      args: {id: t.arg.id({required: true})},
      resolve: async (_root, {id}, ctx) => {
        const account = requireAccount(ctx);
        const passkeys = await ctx.auth.removePasskey(ctx.sessionToken, account, String(id));
        return {passkeys, ...ctx.auth.passkeySignal(account)};
      }
    }),
    startEmailVerification: t.field({
      type: AccountVerificationStartedRef,
      description: 'Sends a code to an email address, to verify the account. Rate limited.',
      args: {email: t.arg.string({required: true})},
      resolve: (_root, {email}, ctx) => ctx.accountVerification.start(requireAccount(ctx), 'email', email)
    }),
    startPhoneVerification: t.field({
      type: AccountVerificationStartedRef,
      description: 'Texts a code to a phone number in international form, to verify the account. Rate limited.',
      args: {phone: t.arg.string({required: true})},
      resolve: (_root, {phone}, ctx) => ctx.accountVerification.start(requireAccount(ctx), 'phone', phone)
    }),
    confirmEmail: t.field({
      type: AccountRef,
      description: 'Checks the code sent by startEmailVerification and saves the address. Five tries per code.',
      args: {code: t.arg.string({required: true})},
      resolve: (_root, {code}, ctx) => ctx.accountVerification.confirm(requireAccount(ctx).id, 'email', code)
    }),
    confirmPhone: t.field({
      type: AccountRef,
      description: 'Checks the code sent by startPhoneVerification and saves the number. Five tries per code.',
      args: {code: t.arg.string({required: true})},
      resolve: (_root, {code}, ctx) => ctx.accountVerification.confirm(requireAccount(ctx).id, 'phone', code)
    }),
    removeEmail: t.field({
      type: AccountRef,
      description: 'Takes the verified email address off the account.',
      resolve: (_root, _args, ctx) => ctx.accountVerification.remove(requireAccount(ctx).id, 'email')
    }),
    removePhone: t.field({
      type: AccountRef,
      description: 'Takes the verified phone number off the account.',
      resolve: (_root, _args, ctx) => ctx.accountVerification.remove(requireAccount(ctx).id, 'phone')
    }),
    beginRegistration: t.field({
      type: 'JSON',
      description: 'Starts creating an account with a new passkey. Returns WebAuthn creation options. ' +
        'An empty name gets a generated one, such as "Amber Falcon". In registration mode INVITE, ' +
        'inviteCode must be a live invite code. Rate limited per client.',
      args: {
        displayName: t.arg.string({required: true}),
        inviteCode: t.arg.string({description: 'Such as "K7QM-2HZD". Case and separators do not matter.'})
      },
      resolve: async (_root, {displayName, inviteCode}, ctx) => {
        ctx.limiter.enforce('beginRegistration', ctx.clientAddress);
        const {options, ceremonyToken} = await ctx.auth.beginRegistration(displayName, inviteCode);
        startCeremony(ctx, ceremonyToken);
        return options;
      }
    }),
    finishRegistration: t.field({
      type: AccountRef,
      description: 'Verifies the new passkey, creates the account and signs in.',
      args: {response: t.arg({type: 'JSON', required: true})},
      resolve: async (_root, {response}, ctx) => {
        ctx.limiter.enforce('finishRegistration', ctx.clientAddress);
        const {token, account} = await ctx.auth.finishRegistration(
          ctx.ceremonyToken, credentialResponse<RegistrationResponseJSON>(response));
        signIn(ctx, token);
        return account;
      }
    }),
    beginSignIn: t.field({
      type: 'JSON',
      description: 'Starts signing in with a passkey. Returns WebAuthn request options.',
      resolve: async (_root, _args, ctx) => {
        ctx.limiter.enforce('beginSignIn', ctx.clientAddress);
        const {options, ceremonyToken} = await ctx.auth.beginSignIn();
        startCeremony(ctx, ceremonyToken);
        return options;
      }
    }),
    finishSignIn: t.field({
      type: AccountRef,
      description: 'Verifies the passkey and signs in.',
      args: {response: t.arg({type: 'JSON', required: true})},
      resolve: async (_root, {response}, ctx) => {
        const {token, account} = await ctx.auth.finishSignIn(
          ctx.ceremonyToken, credentialResponse<AuthenticationResponseJSON>(response));
        signIn(ctx, token);
        return account;
      }
    }),
    acceptInvitation: t.field({
      type: ConnectionRef,
      nullable: true,
      description: 'Accepts an out-of-band invitation link or JSON, and connects to the party that sent it. ' +
        'Returns the connection, or null when the invitation sets up no connection.',
      args: {invitation: t.arg.string({required: true})},
      resolve: async (_root, {invitation}, ctx) => {
        const tenant = requireTenant(ctx);
        let message;
        try {
          message = await resolveInvitation(invitation, ctx.fetcher);
        } catch(error) {
          if(error instanceof InvitationError) {
            throw new GraphQLError(error.message, {extensions: {code: 'BAD_USER_INPUT'}});
          }
          throw error;
        }
        let record: {connection_id?: string};
        try {
          record = await tenant('POST',
            '/out-of-band/receive-invitation?auto_accept=true&use_existing_connection=true', message);
        } catch(error) {
          if(error instanceof AcapyError && error.status >= 400 && error.status < 500) {
            throw new GraphQLError('This invitation could not be accepted.', {extensions: {code: 'BAD_USER_INPUT'}});
          }
          throw error;
        }
        if(!record.connection_id) {
          return null;
        }
        return toConnection(await tenant<ConnRecord>('GET', connectionPath(record.connection_id)));
      }
    }),
    createInvitation: t.field({
      type: ContactInvitationRef,
      description: 'Creates a single-use invitation for someone to connect with this wallet, and its short link.',
      resolve: async (_root, _args, ctx) => {
        const tenant = requireTenant(ctx);
        const walletId = requireWallet(ctx);
        const label = ctx.account?.displayName;
        ctx.limiter.enforce('createInvitation', walletId);
        const record = await tenant<{invi_msg_id: string; invitation: Record<string, unknown>; invitation_url: string}>(
          'POST', '/out-of-band/create-invitation?auto_accept=true', {
            handshake_protocols: ['https://didcomm.org/didexchange/1.1', 'https://didcomm.org/didexchange/1.0'],
            ...label ? {my_label: label} : {}
          });
        const {record: link, url} = await ctx.shortLinks.create(walletId, record.invitation, record.invitation_url);
        return {url, invitationUrl: record.invitation_url, invitationId: record.invi_msg_id, expiresAt: link.expiresAt};
      }
    }),
    updateContact: t.field({
      type: ConnectionRef,
      description: 'Changes what this wallet keeps about a connection. ' +
        'A value replaces, null or an empty string clears, and a field left out stays.',
      args: {
        connectionId: t.arg.id({required: true}),
        nickname: t.arg.string({description: `At most ${MAX_NICKNAME_LENGTH} characters, on one line.`}),
        notes: t.arg.string({description: `At most ${MAX_NOTES_LENGTH} characters.`})
      },
      resolve: async (_root, {connectionId, nickname, notes}, ctx) => {
        const walletId = requireWallet(ctx);
        let record: ConnRecord;
        try {
          record = await requireTenant(ctx)<ConnRecord>('GET', connectionPath(String(connectionId)));
        } catch(error) {
          throw isNotFound(error) ? notFound() : error;
        }
        try {
          await ctx.contacts.update(walletId, String(connectionId), {nickname, notes});
        } catch(error) {
          if(error instanceof ContactError) {
            throw new GraphQLError(error.message, {extensions: {code: 'BAD_USER_INPUT'}});
          }
          throw error;
        }
        contactDetails.delete(ctx);
        return toConnection(record);
      }
    }),
    removeConnection: t.field({
      type: 'Boolean',
      description: 'Deletes a connection from this wallet.',
      args: {id: t.arg.id({required: true})},
      resolve: async (_root, {id}, ctx) => {
        try {
          await requireTenant(ctx)('DELETE', connectionPath(String(id)));
        } catch(error) {
          throw isNotFound(error) ? notFound() : error;
        }
        const walletId = requireWallet(ctx);
        ctx.sender.forget(walletId, String(id));
        await ctx.messages.removeConnection(walletId, String(id));
        await ctx.contacts.remove(walletId, String(id));
        return true;
      }
    }),
    addPushSubscription: t.field({
      type: 'Boolean',
      description: 'Sends this wallet\'s notifications to a browser while none of its apps is open.',
      args: {subscription: t.arg({type: PushSubscriptionInputRef, required: true})},
      resolve: async (_root, {subscription}, {session, push}) => {
        if(!session) {
          throw authError('Not signed in.');
        }
        try {
          await push.subscribe({accountId: session.account.id, walletId: session.tenant.walletId}, subscription);
        } catch(error) {
          if(error instanceof PushSubscriptionError) {
            throw new GraphQLError(error.message, {extensions: {code: 'BAD_USER_INPUT'}});
          }
          throw error;
        }
        return true;
      }
    }),
    removePushSubscription: t.field({
      type: 'Boolean',
      description: 'Stops notifications to a browser. Returns false when this account has no such subscription.',
      args: {endpoint: t.arg.string({required: true})},
      resolve: async (_root, {endpoint}, {account, push}) => {
        if(!account) {
          throw authError('Not signed in.');
        }
        return push.unsubscribe(account.id, endpoint);
      }
    }),
    sendMessage: t.field({
      type: MessageRef,
      description: `Sends a basic message to a connection, at most ${MAX_MESSAGE_LENGTH} characters. ` +
        'Returns it as PENDING at once; walletEvents reports it SENT or FAILED.',
      args: {connectionId: t.arg.id({required: true}), content: t.arg.string({required: true})},
      resolve: async (_root, {connectionId, content}, ctx) => {
        const walletId = requireWallet(ctx);
        if(!content.trim()) {
          throw new GraphQLError('The message is empty.', {extensions: {code: 'BAD_USER_INPUT'}});
        }
        if(content.length > MAX_MESSAGE_LENGTH) {
          throw new GraphQLError(`A message can be at most ${MAX_MESSAGE_LENGTH} characters.`,
            {extensions: {code: 'BAD_USER_INPUT'}});
        }
        // Also proves the connection is this wallet's: a tenant sees only its own.
        try {
          await requireTenant(ctx)('GET', connectionPath(String(connectionId)));
        } catch(error) {
          throw isNotFound(error) ? notFound() : error;
        }
        const message = await ctx.messages.compose(walletId, String(connectionId), content);
        ctx.sender.enqueue(message);
        return message;
      }
    }),
    retryMessage: t.field({
      type: MessageRef,
      description: 'Sends a FAILED message again.',
      args: {id: t.arg.id({required: true})},
      resolve: async (_root, {id}, ctx) => {
        const walletId = requireWallet(ctx);
        const message = await ctx.messages.get(walletId, String(id));
        if(!message) {
          throw messageNotFound();
        }
        if(message.status !== 'failed') {
          throw new GraphQLError('Only a message that failed can be sent again.', {extensions: {code: 'BAD_USER_INPUT'}});
        }
        const retried = await ctx.messages.update(walletId, message.id, {status: 'pending', attempts: 0});
        if(!retried) {
          throw messageNotFound();
        }
        ctx.sender.enqueue(retried);
        return retried;
      }
    }),
    markConversationRead: t.field({
      type: 'Boolean',
      description: 'Marks the messages with a connection as read. False when there are none.',
      args: {connectionId: t.arg.id({required: true})},
      resolve: (_root, {connectionId}, ctx) => ctx.messages.markRead(requireWallet(ctx), String(connectionId))
    }),
    clearWebhookLog: t.field({
      type: 'Boolean',
      description: 'Deletes the signed-in wallet\'s webhook log.',
      resolve: async (_root, _args, {session, webhookLog}) => {
        if(!session) {
          throw authError('Not signed in.');
        }
        await webhookLog.clear(session.tenant.walletId);
        return true;
      }
    }),
    signOut: t.field({
      type: 'Boolean',
      description: 'Ends this browser\'s session.',
      resolve: async (_root, _args, ctx) => {
        if(!ctx.account) {
          throw authError('Not signed in.');
        }
        await ctx.auth.endSession(ctx.sessionToken);
        ctx.cookies.clear(ctx.cookieSettings.sessionName, {secure: ctx.cookieSettings.secure});
        return true;
      }
    })
  })
});

builder.subscriptionType({
  fields: t => ({
    walletEvents: t.field({
      type: WalletEventRef,
      description: 'Events from the agent for the signed-in wallet, as they arrive.',
      subscribe: (_root, _args, {session, events, presence}) => {
        if(!session) {
          throw authError('Not signed in.');
        }
        const {walletId} = session.tenant;
        return presence.track(walletId, events.subscribe('wallet-event', walletId));
      },
      resolve: event => event
    })
  })
});

export const schema = builder.toSchema();
