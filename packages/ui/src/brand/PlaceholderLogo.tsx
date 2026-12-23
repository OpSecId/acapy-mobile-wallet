import type {SVGProps} from 'react';

/**
 * PLACEHOLDER mark: three arcs forming an implied trust triangle (issuer,
 * holder, verifier), in the spirit of the ACA-Py logo chosen in
 * openwallet-foundation/acapy#3929. It is not the official logo. Replace it
 * when the official files are published.
 */
export function PlaceholderLogo({title = 'ACA-Py Mobile Wallet', ...props}: SVGProps<SVGSVGElement> & {title?: string}) {
  return (
    <svg viewBox="0 0 48 48" fill="none" strokeWidth={5} strokeLinecap="round" role="img" {...props}>
      <title>{title}</title>
      <path d="M28.66 6.61 A18 18 0 0 1 41.39 28.66" stroke="var(--cw-brand-mark)" />
      <path d="M36.73 36.73 A18 18 0 0 1 11.27 36.73" stroke="currentColor" />
      <path d="M6.61 28.66 A18 18 0 0 1 19.34 6.61" stroke="currentColor" />
    </svg>
  );
}
