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
