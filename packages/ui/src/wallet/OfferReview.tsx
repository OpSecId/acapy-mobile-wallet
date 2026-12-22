import {useId} from 'react';
import {Avatar} from '../components/Avatar';
import {Button} from '../components/Button';
import {AttributeList, type Attribute} from './AttributeList';

export interface OfferReviewProps {
  issuerName: string;
  issuerLogoUrl?: string;
  credentialName: string;
  attributes: Attribute[];
  onAccept: () => void;
  onDecline: () => void;
  /** Which action is in progress, if any. Both buttons ignore presses meanwhile. */
  pendingAction?: 'accept' | 'decline';
}

/** Review screen for a credential offer: who offers what, then accept or decline. */
export function OfferReview(
  {issuerName, issuerLogoUrl, credentialName, attributes, onAccept, onDecline, pendingAction}: OfferReviewProps
) {
  const busy = pendingAction !== undefined;
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-6">
      <header className="flex flex-col items-center gap-3 text-center">
        <Avatar name={issuerName} src={issuerLogoUrl} size="lg" isDecorative />
        <div className="flex flex-col gap-1">
          <p className="text-sm text-fg-muted">{issuerName} is offering you</p>
          <h2 id={titleId} className="text-xl font-semibold text-fg">{credentialName}</h2>
        </div>
      </header>
      <AttributeList attributes={attributes} />
      <div className="flex flex-col gap-2">
        <Button size="lg" isFullWidth onPress={onAccept} isPending={pendingAction === 'accept'}
          isDisabled={busy && pendingAction !== 'accept'}>
          Accept credential
        </Button>
        <Button size="lg" variant="ghost" isFullWidth onPress={onDecline} isPending={pendingAction === 'decline'}
          isDisabled={busy && pendingAction !== 'decline'}>
          Decline
        </Button>
      </div>
    </section>
  );
}
