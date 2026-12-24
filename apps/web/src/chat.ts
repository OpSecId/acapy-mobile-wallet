import type {Contact} from './contacts';
import type {MessagesQuery} from './gql/graphql';

export type ChatMessage = MessagesQuery['messages'][number];

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Whole days from `date` to `now`, by the calendar: 0 today, 1 yesterday. */
function daysAgo(date: Date, now: Date): number {
  return Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
}

/** A time for a list row: "10:42" today, "Yesterday", the weekday this week, else the date. */
export function listTime(iso: string, now = new Date(), locale?: string): string {
  const date = new Date(iso);
  const days = daysAgo(date, now);
  if(days <= 0) {
    return new Intl.DateTimeFormat(locale, {timeStyle: 'short'}).format(date);
  }
  if(days === 1) {
    return 'Yesterday';
  }
  if(days < 7) {
    return new Intl.DateTimeFormat(locale, {weekday: 'long'}).format(date);
  }
  return new Intl.DateTimeFormat(locale, {dateStyle: 'medium'}).format(date);
}

/** A heading for a day of messages: "Today", "Yesterday", or the date. */
export function dayLabel(iso: string, now = new Date(), locale?: string): string {
  const date = new Date(iso);
  const days = daysAgo(date, now);
  if(days <= 0) {
    return 'Today';
  }
  if(days === 1) {
    return 'Yesterday';
  }
  return new Intl.DateTimeFormat(locale, {weekday: 'long', month: 'long', day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric'}).format(date);
}

/** The time a message shows: "10:42". */
export const messageTime = (iso: string, locale?: string) =>
  new Intl.DateTimeFormat(locale, {timeStyle: 'short'}).format(new Date(iso));

/** Messages, oldest first, in groups by calendar day. */
export function groupByDay(messages: readonly ChatMessage[]): Array<{day: string; messages: ChatMessage[]}> {
  const groups: Array<{day: string; messages: ChatMessage[]}> = [];
  const sorted = [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for(const message of sorted) {
    const date = new Date(message.createdAt);
    const day = String(startOfDay(date));
    const last = groups[groups.length - 1];
    if(last && last.day === day) {
      last.messages.push(message);
    } else {
      groups.push({day, messages: [message]});
    }
  }
  return groups;
}

/** What a sent message's status says, or null for a received one. */
export function statusText(status: ChatMessage['status']): string | null {
  switch(status) {
    case 'PENDING':
      return 'Sending…';
    case 'SENT':
      return 'Sent';
    case 'FAILED':
      return 'Not sent';
    default:
      return null;
  }
}

/** A contact row's second line: the last message, or how long they have been connected. */
export function contactDetail(contact: Contact, locale?: string): string | undefined {
  const last = contact.lastMessage;
  if(last) {
    if(last.direction === 'SENT') {
      return last.status === 'FAILED' ? `Not sent: ${last.preview}` : `You: ${last.preview}`;
    }
    return last.preview;
  }
  if(contact.addedAt) {
    return `Added ${new Intl.DateTimeFormat(locale, {dateStyle: 'medium'}).format(new Date(contact.addedAt))}`;
  }
  return undefined;
}

/**
 * Whether Enter sends. On a touch screen Enter adds a line and the button
 * sends; with a keyboard Enter sends and Shift+Enter adds a line. Never while
 * an input method is composing text.
 */
export function enterSends(event: {key: string; shiftKey: boolean; isComposing?: boolean}, coarsePointer: boolean) {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && !coarsePointer;
}

/** The longest message, as the server allows. */
export const MAX_MESSAGE_LENGTH = 2000;
/** Show the character count from this many characters on. */
export const COUNT_FROM = 1800;
