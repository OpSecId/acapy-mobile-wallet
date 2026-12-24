import {graphql} from './gql';

export const MeQuery = graphql(`
  query Me {
    me {
      id
      displayName
      createdAt
      verified
      email {
        value
        verifiedAt
      }
      phone {
        value
        verifiedAt
      }
    }
  }
`);

export const AccountVerificationChannelsQuery = graphql(`
  query AccountVerificationChannels {
    accountVerificationChannels {
      email
      phone
    }
  }
`);

export const StartEmailVerificationMutation = graphql(`
  mutation StartEmailVerification($email: String!) {
    startEmailVerification(email: $email) {
      sentTo
      expiresAt
    }
  }
`);

export const StartPhoneVerificationMutation = graphql(`
  mutation StartPhoneVerification($phone: String!) {
    startPhoneVerification(phone: $phone) {
      sentTo
      expiresAt
    }
  }
`);

export const ConfirmEmailMutation = graphql(`
  mutation ConfirmEmail($code: String!) {
    confirmEmail(code: $code) {
      id
      verified
      email {
        value
        verifiedAt
      }
      phone {
        value
        verifiedAt
      }
    }
  }
`);

export const ConfirmPhoneMutation = graphql(`
  mutation ConfirmPhone($code: String!) {
    confirmPhone(code: $code) {
      id
      verified
      email {
        value
        verifiedAt
      }
      phone {
        value
        verifiedAt
      }
    }
  }
`);

export const RemoveEmailMutation = graphql(`
  mutation RemoveEmail {
    removeEmail {
      id
      verified
      email {
        value
        verifiedAt
      }
      phone {
        value
        verifiedAt
      }
    }
  }
`);

export const RemovePhoneMutation = graphql(`
  mutation RemovePhone {
    removePhone {
      id
      verified
      email {
        value
        verifiedAt
      }
      phone {
        value
        verifiedAt
      }
    }
  }
`);

export const RegistrationModeQuery = graphql(`
  query RegistrationMode {
    registrationMode
  }
`);

export const BeginRegistrationMutation = graphql(`
  mutation BeginRegistration($displayName: String!, $inviteCode: String) {
    beginRegistration(displayName: $displayName, inviteCode: $inviteCode)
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
      invitationId
      nickname
      notes
    }
  }
`);

export const UpdateContactMutation = graphql(`
  mutation UpdateContact($connectionId: ID!, $nickname: String, $notes: String) {
    updateContact(connectionId: $connectionId, nickname: $nickname, notes: $notes) {
      id
      nickname
      notes
    }
  }
`);

export const CreateInvitationMutation = graphql(`
  mutation CreateInvitation {
    createInvitation {
      url
      invitationId
      expiresAt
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

export const WebhookLogQuery = graphql(`
  query WebhookLog($limit: Int, $before: ID) {
    webhookLog(limit: $limit, before: $before) {
      id
      receivedAt
      topic
      state
      recordId
      handler
      outcome
      summary
      error
      durationMs
      payload
      payloadTruncated
    }
  }
`);

export const WebhookTopicsQuery = graphql(`
  query WebhookTopics {
    webhookTopics {
      topic
      handler
      implemented
    }
  }
`);

export const ClearWebhookLogMutation = graphql(`
  mutation ClearWebhookLog {
    clearWebhookLog
  }
`);

export const RenameAccountMutation = graphql(`
  mutation RenameAccount($displayName: String!) {
    renameAccount(displayName: $displayName) {
      account {
        id
        displayName
        createdAt
      }
      passkey {
        rpId
        userId
        name
        displayName
      }
    }
  }
`);

export const ConversationsQuery = graphql(`
  query Conversations {
    conversations {
      connectionId
      preview
      lastMessageId
      lastDirection
      lastStatus
      lastMessageAt
      unreadCount
    }
  }
`);

export const MessagesQuery = graphql(`
  query Messages($connectionId: ID!, $limit: Int, $before: ID) {
    messages(connectionId: $connectionId, limit: $limit, before: $before) {
      id
      connectionId
      direction
      content
      status
      createdAt
      sentAt
    }
  }
`);

export const SendMessageMutation = graphql(`
  mutation SendMessage($connectionId: ID!, $content: String!) {
    sendMessage(connectionId: $connectionId, content: $content) {
      id
      connectionId
      direction
      content
      status
      createdAt
      sentAt
    }
  }
`);

export const RetryMessageMutation = graphql(`
  mutation RetryMessage($id: ID!) {
    retryMessage(id: $id) {
      id
      status
    }
  }
`);

export const MarkConversationReadMutation = graphql(`
  mutation MarkConversationRead($connectionId: ID!) {
    markConversationRead(connectionId: $connectionId)
  }
`);

export const PasskeysQuery = graphql(`
  query Passkeys {
    passkeys {
      id
      name
      createdAt
      lastUsedAt
      synced
    }
  }
`);

export const BeginStepUpMutation = graphql(`
  mutation BeginStepUp {
    beginStepUp
  }
`);

export const FinishStepUpMutation = graphql(`
  mutation FinishStepUp($response: JSON!) {
    finishStepUp(response: $response)
  }
`);

export const BeginAddPasskeyMutation = graphql(`
  mutation BeginAddPasskey($name: String) {
    beginAddPasskey(name: $name)
  }
`);

export const FinishAddPasskeyMutation = graphql(`
  mutation FinishAddPasskey($response: JSON!) {
    finishAddPasskey(response: $response) {
      id
      name
      createdAt
      lastUsedAt
      synced
    }
  }
`);

export const RemovePasskeyMutation = graphql(`
  mutation RemovePasskey($id: ID!) {
    removePasskey(id: $id) {
      passkeys {
        id
        name
        createdAt
        lastUsedAt
        synced
      }
      rpId
      userId
    }
  }
`);
