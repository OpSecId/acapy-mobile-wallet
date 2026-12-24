import {useQuery} from '@apollo/client/react';
import type {ConnectionsQuery as ConnectionsResult, ConversationsQuery as ConversationsResult} from './gql/graphql';
import {ConnectionsQuery, ConversationsQuery} from './operations';

type Connection = ConnectionsResult['connections'][number];
type Conversation = ConversationsResult['conversations'][number];

/**
 * Someone the wallet is connected to, as every screen shows them. Today a
 * contact is one DIDComm connection and its messages. Contact details the
 * user manages later (a nickname, notes, favourites) belong here, so the
 * screens that show contacts do not change.
 */
export interface Contact {
  /** The connection ID. */
  id: string;
  /** What to call them: the user's nickname for them, their label, or a placeholder. */
  name: string;
  /** The name they gave, when they gave one. */
  theirName: string | null;
  /** What the user calls them. Only this wallet sees it. */
  nickname: string | null;
  /** The user's notes about them. Only this wallet sees them. */
  notes: string | null;
  state: Connection['state'];
  addedAt: string | null;
  /** The out-of-band invitation the connection came from, such as this wallet's code. */
  invitationId: string | null;
  lastMessage: {
    preview: string;
    direction: Conversation['lastDirection'];
    status: Conversation['lastStatus'];
    at: string;
  } | null;
  unreadCount: number;
}

/** The name to show for a connection. */
export const contactName = (connection: Pick<Connection, 'label'>) => connection.label?.trim() || 'Unnamed connection';

/**
 * Joins connections with their conversations. Most recent activity first: the
 * last message, or when the connection was added.
 */
export function toContacts(connections: readonly Connection[], conversations: readonly Conversation[]): Contact[] {
  const byConnection = new Map(conversations.map(conversation => [conversation.connectionId, conversation]));
  return connections.map(connection => {
    const conversation = byConnection.get(connection.id);
    return {
      id: connection.id,
      name: connection.nickname || contactName(connection),
      theirName: connection.label?.trim() || null,
      nickname: connection.nickname ?? null,
      notes: connection.notes ?? null,
      state: connection.state,
      addedAt: connection.createdAt ?? null,
      invitationId: connection.invitationId ?? null,
      lastMessage: conversation ? {
        preview: conversation.preview,
        direction: conversation.lastDirection,
        status: conversation.lastStatus,
        at: conversation.lastMessageAt
      } : null,
      unreadCount: conversation?.unreadCount ?? 0
    };
  }).sort((a, b) => activity(b).localeCompare(activity(a)));
}

const activity = (contact: Contact) => contact.lastMessage?.at ?? contact.addedAt ?? '';

/** The wallet's contacts. Messages failing to load leave the contacts usable, without previews. */
export function useContacts() {
  const connections = useQuery(ConnectionsQuery);
  const conversations = useQuery(ConversationsQuery);
  const contacts = connections.data ?
    toContacts(connections.data.connections, conversations.data?.conversations ?? []) :
    null;
  return {
    contacts,
    loading: connections.loading && !connections.data,
    error: connections.data ? undefined : connections.error,
    unreadCount: contacts?.reduce((total, contact) => total + contact.unreadCount, 0) ?? 0,
    refetch: () => Promise.all([connections.refetch(), conversations.refetch()])
  };
}
