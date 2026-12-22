import {Button} from 'react-aria-components';
import {Avatar} from '../components/Avatar';
import {Badge, type BadgeTone} from '../components/Badge';
import {cx} from '../lib/cx';

export type CredentialStatus = 'valid' | 'expired' | 'revoked' | 'pending';

const STATUS: Record<CredentialStatus, {label: string; tone: BadgeTone}> = {
  valid: {label: 'Valid', tone: 'success'},
  expired: {label: 'Expired', tone: 'warning'},
  revoked: {label: 'Revoked', tone: 'danger'},
  pending: {label: 'Pending', tone: 'info'}
};

export interface CredentialCardProps {
  /** The credential's display name, such as "Driver's licence". */
  name: string;
  issuerName: string;
  issuerLogoUrl?: string;
  status: CredentialStatus;
  /** Already formatted for the user's locale, such as "Issued 3 Dec 2026". */
  issuedLabel?: string;
  /**
   * The issuer's branding colour, from its credential branding (OCA) if any.
   * It only colours a decorative band: no text is placed on it, so any colour
   * is safe.
   */
  brandColor?: string;
  onPress?: () => void;
  className?: string;
}

/** A credential in the wallet, shown as a card. Pressable when `onPress` is set. */
export function CredentialCard(
  {name, issuerName, issuerLogoUrl, status, issuedLabel, brandColor, onPress, className}: CredentialCardProps
) {
  const {label, tone} = STATUS[status];
  const content = (
    <>
      <span
        aria-hidden="true"
        className="block h-16 w-full bg-accent-subtle"
        style={brandColor ? {backgroundColor: brandColor} : undefined}
      />
      <span className="flex items-start gap-3 p-4">
        <Avatar name={issuerName} src={issuerLogoUrl} isDecorative className="-mt-9 border-4 border-surface" size="lg" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-base font-semibold text-fg">{name}</span>
          <span className="truncate text-sm text-fg-muted">{issuerName}</span>
          {issuedLabel && <span className="text-xs text-fg-muted">{issuedLabel}</span>}
        </span>
        <Badge tone={tone}>{label}</Badge>
      </span>
    </>
  );
  const base = cx(
    'flex w-full flex-col overflow-hidden rounded-lg border border-border bg-surface text-left shadow-1',
    className);
  if(!onPress) {
    return <article aria-label={`${name}, from ${issuerName}, ${label}`} className={base}>{content}</article>;
  }
  return (
    <Button
      onPress={onPress}
      aria-label={`${name}, from ${issuerName}, ${label}`}
      className={cx(base,
        'cursor-default outline-none motion-colors data-hovered:shadow-2 data-pressed:bg-surface-hover ' +
        'data-focus-visible:focus-ring')}>
      {content}
    </Button>
  );
}
