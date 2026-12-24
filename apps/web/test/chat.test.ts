import {describe, expect, test} from 'vitest';
import {contactDetail, dayLabel, enterSends, groupByDay, listTime, statusText, type ChatMessage} from '../src/chat';
import {contactName, toContacts, type Contact} from '../src/contacts';
import {contactHref, parseHash} from '../src/useHashRoute';

// Local times: the helpers count calendar days where the user is.
const NOW = new Date(2026, 11, 23, 15, 0);
const at = (day: number, hour = 10, minute = 42) => new Date(2026, 11, day, hour, minute).toISOString();

const message = (id: string, createdAt: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  __typename: 'Message', id, connectionId: 'c-1', direction: 'RECEIVED', content: id, status: 'RECEIVED',
  createdAt, sentAt: null, ...extra
});

const connection = (id: string, label: string | null, createdAt: string | null, state: Contact['state'] = 'ACTIVE',
  invitationId: string | null = null, nickname: string | null = null) =>
  ({__typename: 'Connection' as const, id, label, state, createdAt, invitationId, nickname, notes: null});

const conversation = (connectionId: string, lastMessageAt: string, extra = {}) => ({
  __typename: 'Conversation' as const, connectionId, preview: 'Hello', lastMessageId: 'r:1',
  lastDirection: 'RECEIVED' as const, lastStatus: 'RECEIVED' as const, lastMessageAt, unreadCount: 0, ...extra
});

describe('times', () => {
  test('list rows show the time today, then Yesterday, the weekday, the date', () => {
    // The space before AM differs between ICU versions.
    expect(listTime(at(23), NOW, 'en-US')).toMatch(/^10:42\sAM$/);
    expect(listTime(at(22, 23, 59), NOW, 'en-US')).toBe('Yesterday');
    expect(listTime(at(18), NOW, 'en-US')).toBe('Friday');
    expect(listTime(at(10), NOW, 'en-US')).toBe('Dec 10, 2026');
  });

  test('day headings say Today and Yesterday, then the date, with the year only when it differs', () => {
    expect(dayLabel(at(23, 0, 1), NOW, 'en-US')).toBe('Today');
    expect(dayLabel(at(22), NOW, 'en-US')).toBe('Yesterday');
    expect(dayLabel(at(1), NOW, 'en-US')).toBe('Tuesday, December 1');
    expect(dayLabel(new Date(2025, 0, 5).toISOString(), NOW, 'en-US')).toBe('Sunday, January 5, 2025');
  });
});

describe('messages', () => {
  test('are grouped by calendar day, oldest first, whatever order they come in', () => {
    const groups = groupByDay([message('c', at(23, 9)), message('a', at(22, 23)), message('b', at(23, 8))]);
    expect(groups.map(group => group.messages.map(m => m.id))).toEqual([['a'], ['b', 'c']]);
  });

  test('sent messages say how far they got; received ones say nothing', () => {
    expect(statusText('PENDING')).toBe('Sending…');
    expect(statusText('SENT')).toBe('Sent');
    expect(statusText('FAILED')).toBe('Not sent');
    expect(statusText('RECEIVED')).toBeNull();
  });

  test('Enter sends with a keyboard, but adds a line on a touch screen, with Shift, or while composing', () => {
    expect(enterSends({key: 'Enter', shiftKey: false}, false)).toBe(true);
    expect(enterSends({key: 'Enter', shiftKey: true}, false)).toBe(false);
    expect(enterSends({key: 'Enter', shiftKey: false, isComposing: true}, false)).toBe(false);
    expect(enterSends({key: 'Enter', shiftKey: false}, true)).toBe(false);
    expect(enterSends({key: 'a', shiftKey: false}, false)).toBe(false);
  });
});

describe('contacts', () => {
  test('join connections with their conversations, most recent activity first', () => {
    const contacts = toContacts([
      connection('quiet', 'Quiet Co', at(20)),
      connection('chatty', 'Chatty Co', at(1)),
      connection('new', 'New Co', at(22), 'PENDING', 'invitation-1')
    ], [conversation('chatty', at(23), {unreadCount: 3}), conversation('gone', at(23, 12))]);
    expect(contacts.map(c => c.id)).toEqual(['chatty', 'new', 'quiet']);
    expect(contacts[0]).toMatchObject({name: 'Chatty Co', unreadCount: 3, lastMessage: {preview: 'Hello'}, invitationId: null});
    expect(contacts[1]).toMatchObject({lastMessage: null, unreadCount: 0, invitationId: 'invitation-1'});
  });

  test('a connection without a label gets a placeholder name', () => {
    expect(contactName({label: null})).toBe('Unnamed connection');
    expect(contactName({label: '  '})).toBe('Unnamed connection');
    expect(contactName({label: 'Example University'})).toBe('Example University');
  });

  test('the user\'s nickname for a contact comes before the name they gave, which stays known', () => {
    const [nicknamed, plain, unnamed] = toContacts([
      connection('a', ' Example University ', at(3), 'ACTIVE', null, 'Uni'),
      connection('b', 'City Library', at(2)),
      connection('c', null, at(1))
    ], []);
    expect(nicknamed).toMatchObject({name: 'Uni', theirName: 'Example University', nickname: 'Uni'});
    expect(plain).toMatchObject({name: 'City Library', theirName: 'City Library', nickname: null});
    expect(unnamed).toMatchObject({name: 'Unnamed connection', theirName: null});
  });

  test('a row shows the last message, marking the user\'s own, or when they were added', () => {
    const [received, sent, failed, none] = toContacts([
      connection('a', 'A', at(1)), connection('b', 'B', at(2)), connection('c', 'C', at(3)),
      connection('d', 'D', new Date(2026, 11, 4).toISOString())
    ], [
      conversation('a', at(23, 12)),
      conversation('b', at(23, 11), {lastDirection: 'SENT', lastStatus: 'SENT'}),
      conversation('c', at(23, 10), {lastDirection: 'SENT', lastStatus: 'FAILED'})
    ]);
    expect(contactDetail(received!)).toBe('Hello');
    expect(contactDetail(sent!)).toBe('You: Hello');
    expect(contactDetail(failed!)).toBe('Not sent: Hello');
    expect(contactDetail(none!, 'en-US')).toBe('Added Dec 4, 2026');
  });
});

describe('routes', () => {
  test('a contact\'s page has their connection ID in the hash', () => {
    expect(parseHash('#/connections/abc-123')).toEqual({route: 'contact', id: 'abc-123'});
    expect(parseHash(contactHref('a/b c'))).toEqual({route: 'contact', id: 'a/b c'});
    expect(parseHash('#/connections')).toEqual({route: 'connections', id: null});
    expect(parseHash('#/settings/webhooks')).toEqual({route: 'webhooks', id: null});
    expect(parseHash('#/connections/%E0%A4%A')).toEqual({route: 'connections', id: null});
    expect(parseHash('#/nowhere')).toEqual({route: 'credentials', id: null});
  });
});
