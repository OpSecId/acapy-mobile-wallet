/** ACA-Py connection records, as the wallet shows them. */

/** The fields of ACA-Py's ConnRecord that the wallet reads. */
export interface ConnRecord {
  connection_id: string;
  state?: string;
  their_label?: string;
  alias?: string;
  created_at?: string;
  /** The ID of the out-of-band invitation the connection came from. */
  invitation_msg_id?: string;
}

export type ConnectionState = 'PENDING' | 'ACTIVE' | 'FAILED';

export interface Connection {
  id: string;
  label: string | null;
  state: ConnectionState;
  createdAt: string | null;
  invitationId: string | null;
}

/** ACA-Py's states (RFC 160 and RFC 23 names) reduced to what the user needs. */
export function connectionState(state: string | undefined): ConnectionState {
  switch(state) {
    case 'active':
    case 'completed':
      return 'ACTIVE';
    case 'abandoned':
    case 'error':
      return 'FAILED';
    default:
      return 'PENDING';
  }
}

/**
 * ACA-Py's timestamps look like "2026-12-22 21:18:57.123456Z": a space before
 * the time and microseconds. Returns an ISO string, or null when unreadable.
 */
export function acapyTime(value: string | undefined): string | null {
  if(!value) {
    return null;
  }
  const date = new Date(value.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1'));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toConnection(record: ConnRecord): Connection {
  return {
    id: record.connection_id,
    label: record.alias ?? record.their_label ?? null,
    state: connectionState(record.state),
    createdAt: acapyTime(record.created_at),
    invitationId: record.invitation_msg_id ?? null
  };
}
