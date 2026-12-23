import {createContext, useContext, type CSSProperties, type ReactNode} from 'react';
import {PlaceholderLogo} from './PlaceholderLogo';

export interface Brand {
  /** Full name, shown in the header and used as the logo's accessible name. */
  appName: string;
  /** Short name for tight spaces, like a PWA home screen label. */
  shortName: string;
  /** Renders the logo mark at the given pixel size. */
  renderLogo: (size: number) => ReactNode;
}

export const defaultBrand: Brand = {
  appName: 'ACA-Py Mobile Wallet',
  shortName: 'Mobile Wallet',
  renderLogo: size => <PlaceholderLogo width={size} height={size} />
};

/**
 * Brand colour and font overrides, applied as CSS custom properties. Each key
 * maps to a --cw-brand-* token in tokens.css. Values can use light-dark().
 */
export interface BrandTokens {
  accent?: string;
  accentHover?: string;
  accentPressed?: string;
  onAccent?: string;
  accentSubtle?: string;
  accentText?: string;
  mark?: string;
  fontSans?: string;
}

const TOKEN_VARS: Record<keyof BrandTokens, string> = {
  accent: '--cw-brand-accent',
  accentHover: '--cw-brand-accent-hover',
  accentPressed: '--cw-brand-accent-pressed',
  onAccent: '--cw-brand-on-accent',
  accentSubtle: '--cw-brand-accent-subtle',
  accentText: '--cw-brand-accent-text',
  mark: '--cw-brand-mark',
  fontSans: '--cw-brand-font-sans'
};

/** Converts brand token overrides to an inline style object. */
export function brandStyle(tokens: BrandTokens): CSSProperties {
  const style: Record<string, string> = {};
  for(const [key, value] of Object.entries(tokens)) {
    if(value) {
      style[TOKEN_VARS[key as keyof BrandTokens]] = value;
    }
  }
  if(tokens.fontSans) {
    // font-family is inherited as a computed value, so set it here too.
    style.fontFamily = 'var(--cw-brand-font-sans)';
  }
  return style as CSSProperties;
}

const BrandContext = createContext<Brand>(defaultBrand);

export interface BrandProviderProps {
  brand?: Partial<Brand>;
  /** Colour and font overrides for everything inside the provider. */
  tokens?: BrandTokens;
  children: ReactNode;
}

/**
 * Supplies the app name, logo and brand tokens. Deployers rebrand by passing
 * their own values; the semantic tokens and every component follow.
 */
export function BrandProvider({brand, tokens, children}: BrandProviderProps) {
  const value = {...defaultBrand, ...brand};
  return (
    <BrandContext.Provider value={value}>
      {tokens ? <div style={brandStyle(tokens)} className="contents">{children}</div> : children}
    </BrandContext.Provider>
  );
}

export function useBrand(): Brand {
  return useContext(BrandContext);
}
