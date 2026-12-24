/**
 * The webhook topics ACA-Py sends to a controller, read from acapy-agent
 * 1.6.3: record topics (a record changed state; the payload is the record)
 * and event topics (something happened; the payload describes it). Each
 * record topic's ID field is its record's RECORD_ID_NAME in ACA-Py.
 */
export interface TopicInfo {
  kind: 'record' | 'event';
  /** The payload field holding this topic's own record ID, when it has one. */
  idField?: string;
  description: string;
}

export const ACAPY_TOPICS: Record<string, TopicInfo> = {
  // Records
  connections: {kind: 'record', idField: 'connection_id', description: 'Connection (DID Exchange) state changes.'},
  out_of_band: {kind: 'record', idField: 'oob_id', description: 'Out-of-band invitation state changes.'},
  oob_invitation: {kind: 'record', idField: 'invitation_id', description: 'Out-of-band invitation records.'},
  issue_credential_v2_0: {kind: 'record', idField: 'cred_ex_id', description: 'Credential exchange (Issue Credential 2.0).'},
  issue_credential_v2_0_indy: {kind: 'record', idField: 'cred_ex_indy_id', description: 'Indy format details of a credential exchange.'},
  issue_credential_v2_0_anoncreds: {
    kind: 'record', idField: 'cred_ex_anoncreds_id', description: 'AnonCreds format details of a credential exchange.'
  },
  issue_credential_v2_0_ld_proof: {
    kind: 'record', idField: 'cred_ex_ld_proof_id', description: 'LD proof (W3C) format details of a credential exchange.'
  },
  present_proof_v2_0: {kind: 'record', idField: 'pres_ex_id', description: 'Presentation exchange (Present Proof 2.0).'},
  issuer_cred_rev: {kind: 'record', idField: 'record_id', description: 'Issuer credential revocation records.'},
  revocation_registry: {kind: 'record', idField: 'record_id', description: 'Revocation registry records.'},
  mediation: {kind: 'record', idField: 'mediation_id', description: 'Mediation requests and grants.'},
  endorse_transaction: {kind: 'record', idField: 'transaction_id', description: 'Endorser transaction records.'},
  discover_feature: {kind: 'record', idField: 'discovery_exchange_id', description: 'Discover Features 1.0 exchanges.'},
  discover_feature_v2_0: {kind: 'record', idField: 'discovery_exchange_id', description: 'Discover Features 2.0 exchanges.'},
  // Events
  basicmessages: {kind: 'event', idField: 'message_id', description: 'A basic message arrived.'},
  problem_report: {kind: 'event', description: 'A problem report arrived.'},
  ping: {kind: 'event', description: 'A trust ping or its response arrived.'},
  actionmenu: {kind: 'event', description: 'An action menu arrived.'},
  'get-active-menu': {kind: 'event', description: 'The other party asked for the active action menu.'},
  'perform-menu-action': {kind: 'event', description: 'The other party performed a menu action.'},
  keylist: {kind: 'event', description: 'A mediator keylist was updated.'},
  forward: {kind: 'event', description: 'A forward message was received (mediators).'},
  connection_reuse: {kind: 'event', idField: 'connection_id', description: 'An invitation was answered over an existing connection.'},
  connection_reuse_accepted: {kind: 'event', idField: 'connection_id', description: 'A connection reuse was accepted.'},
  'revocation-notification': {kind: 'event', description: 'A credential was revoked (Revocation Notification 1.0).'},
  'revocation-notification-v2': {kind: 'event', description: 'A credential was revoked (Revocation Notification 2.0).'}
};

/** For topics without a known ID field: the first of these that is present. */
const FALLBACK_ID_FIELDS = ['connection_id', 'oob_id', 'cred_ex_id', 'pres_ex_id', 'message_id', 'thread_id'];

/** The ID of the record a webhook is about, or null. */
export function recordIdOf(topic: string, payload: Record<string, unknown>): string | null {
  const idField = ACAPY_TOPICS[topic]?.idField;
  const fields = idField ? [idField] : FALLBACK_ID_FIELDS;
  const id = fields.map(field => payload[field]).find(value => typeof value === 'string');
  return (id as string | undefined) ?? null;
}
