import {graphql} from './gql';

export const StatusQuery = graphql(`
  query Status {
    status {
      name
      version
      time
    }
  }
`);

export const SendTestEventMutation = graphql(`
  mutation SendTestEvent($message: String!) {
    sendTestEvent(message: $message) {
      id
      message
      createdAt
    }
  }
`);

export const EventsSubscription = graphql(`
  subscription Events {
    events {
      id
      message
      createdAt
    }
  }
`);
