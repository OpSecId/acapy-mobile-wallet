import {useId} from 'react';
import {TriangleAlert} from 'lucide-react';
import {Label, Radio, RadioGroup, Text} from 'react-aria-components';
import {Avatar} from '../components/Avatar';
import {Button} from '../components/Button';

export interface CredentialOption {
  id: string;
  /** The credential's name, such as "University degree". */
  label: string;
  /** Extra context, such as the issuer and date. */
  detail?: string;
}

export interface RequestedItem {
  id: string;
  /** What the verifier asks for, such as "Proof of degree". */
  label: string;
  /** The attribute names that would be shared. */
  attributes: string[];
  /** Credentials in the wallet that can answer this item. */
  options: CredentialOption[];
}

export interface PresentationRequestReviewProps {
  verifierName: string;
  verifierLogoUrl?: string;
  /** Why the verifier is asking, if it said. */
  purpose?: string;
  items: RequestedItem[];
  /** The chosen credential for each item, by item id. */
  selection: Record<string, string | undefined>;
  onSelectionChange: (itemId: string, optionId: string) => void;
  onShare: () => void;
  onDecline: () => void;
  pendingAction?: 'share' | 'decline';
}

/**
 * Review screen for a presentation request: what is asked, which credential
 * answers each item, then share or decline. Share stays disabled until every
 * item has a credential.
 */
export function PresentationRequestReview({
  verifierName, verifierLogoUrl, purpose, items, selection, onSelectionChange, onShare, onDecline, pendingAction
}: PresentationRequestReviewProps) {
  const missing = items.filter(item => item.options.length === 0);
  const complete = items.every(item => selection[item.id]);
  const busy = pendingAction !== undefined;
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-6">
      <header className="flex flex-col items-center gap-3 text-center">
        <Avatar name={verifierName} src={verifierLogoUrl} size="lg" isDecorative />
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-xl font-semibold text-fg">{verifierName} is asking for information</h2>
          {purpose && <p className="text-sm text-fg-muted">{purpose}</p>}
        </div>
      </header>

      {missing.length > 0 && (
        <div role="alert" className="flex gap-3 rounded-md bg-warning-subtle p-4 text-sm text-warning-text">
          <TriangleAlert aria-hidden="true" size={20} className="shrink-0" />
          <p>
            You have no credential for: {missing.map(item => item.label).join(', ')}. You can decline this
            request.
          </p>
        </div>
      )}

      <ul className="flex flex-col gap-4">
        {items.map(item => (
          <li key={item.id} className="rounded-lg border border-border bg-surface p-4">
            <RadioGroup
              value={selection[item.id] ?? null}
              onChange={value => onSelectionChange(item.id, value)}
              isDisabled={busy || item.options.length === 0}
              className="flex flex-col gap-3">
              <Label className="text-base font-semibold text-fg">{item.label}</Label>
              <Text slot="description" className="text-sm text-fg-muted">
                Shares: {item.attributes.join(', ')}
              </Text>
              {item.options.length === 0 ? (
                <p className="text-sm text-warning-text">No matching credential</p>
              ) : item.options.map(option => (
                <Radio
                  key={option.id}
                  value={option.id}
                  className={
                    'group flex cursor-default items-center gap-3 rounded-md border border-border p-3 outline-none ' +
                    'motion-colors data-hovered:bg-surface-hover data-selected:border-accent ' +
                    'data-selected:bg-accent-subtle data-focus-visible:focus-ring data-disabled:opacity-50'
                  }>
                  <span
                    aria-hidden="true"
                    className={
                      'size-5 shrink-0 rounded-full border-2 border-border-strong bg-surface motion-colors ' +
                      'group-data-selected:border-[6px] group-data-selected:border-accent'
                    }
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-base text-fg">{option.label}</span>
                    {option.detail && <span className="text-sm text-fg-muted">{option.detail}</span>}
                  </span>
                </Radio>
              ))}
            </RadioGroup>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-2">
        <Button size="lg" isFullWidth onPress={onShare} isPending={pendingAction === 'share'}
          isDisabled={!complete || (busy && pendingAction !== 'share')}>
          Share
        </Button>
        <Button size="lg" variant="ghost" isFullWidth onPress={onDecline} isPending={pendingAction === 'decline'}
          isDisabled={busy && pendingAction !== 'decline'}>
          Decline
        </Button>
      </div>
    </section>
  );
}
