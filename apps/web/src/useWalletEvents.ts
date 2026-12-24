import {useApolloClient, useSubscription} from '@apollo/client/react';
import {useState} from 'react';
import type {WalletEventsSubscription as WalletEventsResult} from './gql/graphql';
import {WalletEventsSubscription} from './operations';

export type WalletEvent = WalletEventsResult['walletEvents'];

const MAX_EVENTS = 50;

/** Which open queries each webhook topic makes stale. */
const REFETCH: Record<string, string[]> = {
  connections: ['Connections', 'Conversations'],
  out_of_band: ['Connections'],
  basicmessages: ['Messages', 'Conversations']
};

/**
 * One live stream of agent events for the signed-in wallet. Keeps the recent
 * events in memory and refetches the open queries they affect.
 */
export function useWalletEvents() {
  const client = useApolloClient();
  const [events, setEvents] = useState<WalletEvent[]>([]);
  const {error} = useSubscription(WalletEventsSubscription, {
    onData: ({data}) => {
      const event = data.data?.walletEvents;
      if(!event) {
        return;
      }
      setEvents(current => [event, ...current].slice(0, MAX_EVENTS));
      // The webhook log (developer tools) changes with every event. Only open
      // queries are named: Apollo warns about the others.
      const open = new Set([...client.getObservableQueries('active')].map(query => query.queryName));
      const stale = [...REFETCH[event.topic] ?? [], 'WebhookLog'].filter(name => open.has(name));
      if(stale.length > 0) {
        void client.refetchQueries({include: stale});
      }
    }
  });
  return {events, error};
}
