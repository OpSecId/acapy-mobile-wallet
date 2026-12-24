import {graphql} from './gql';

export const MeQuery = graphql(`
  query Me {
    me {
      id
      displayName
      createdAt
    }
  }
`);

export const BeginRegistrationMutation = graphql(`
  mutation BeginRegistration($displayName: String!) {
    beginRegistration(displayName: $displayName)
  }
`);

export const FinishRegistrationMutation = graphql(`
  mutation FinishRegistration($response: JSON!) {
    finishRegistration(response: $response) {
      id
      displayName
      createdAt
    }
  }
`);

export const BeginSignInMutation = graphql(`
  mutation BeginSignIn {
    beginSignIn
  }
`);

export const FinishSignInMutation = graphql(`
  mutation FinishSignIn($response: JSON!) {
    finishSignIn(response: $response) {
      id
      displayName
      createdAt
    }
  }
`);

export const SignOutMutation = graphql(`
  mutation SignOut {
    signOut
  }
`);

export const WalletEventsSubscription = graphql(`
  subscription WalletEvents {
    walletEvents {
      topic
      state
      recordId
      receivedAt
    }
  }
`);

export const ConnectionsQuery = graphql(`
  query Connections {
    connections {
      id
      label
      state
      createdAt
    }
  }
`);

export const AcceptInvitationMutation = graphql(`
  mutation AcceptInvitation($invitation: String!) {
    acceptInvitation(invitation: $invitation) {
      id
      label
      state
      createdAt
    }
  }
`);

export const RemoveConnectionMutation = graphql(`
  mutation RemoveConnection($id: ID!) {
    removeConnection(id: $id)
  }
`);

export const PushPublicKeyQuery = graphql(`
  query PushPublicKey {
    pushPublicKey
  }
`);

export const AddPushSubscriptionMutation = graphql(`
  mutation AddPushSubscription($subscription: PushSubscriptionInput!) {
    addPushSubscription(subscription: $subscription)
  }
`);

export const RemovePushSubscriptionMutation = graphql(`
  mutation RemovePushSubscription($endpoint: String!) {
    removePushSubscription(endpoint: $endpoint)
  }
`);
