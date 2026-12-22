import type {ReactNode} from 'react';
import {Link} from 'react-aria-components';
import {useBrand} from '../brand/BrandProvider';
import {cx} from '../lib/cx';

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  href: string;
  /** Shows a count badge, such as unread notifications. */
  count?: number;
}

export interface AppShellProps {
  nav: NavItem[];
  /** The id of the current section. */
  currentId: string;
  /** Page title; defaults to the app name. */
  title?: string;
  /** Header actions on the right, such as a settings button. */
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * The app frame: header with the brand, scrolling content, and a bottom
 * navigation bar sized for thumbs, clear of the home indicator.
 */
export function AppShell({nav, currentId, title, actions, children}: AppShellProps) {
  const brand = useBrand();
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-fg">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/90 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-3 px-4">
          <span aria-hidden="true" className="flex text-fg">{brand.renderLogo(28)}</span>
          <h1 className="flex-1 truncate text-lg font-semibold">{title ?? brand.appName}</h1>
          {actions}
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-4">{children}</main>

      <nav
        aria-label="Main"
        className="sticky bottom-0 z-30 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <ul className="mx-auto flex max-w-2xl">
          {nav.map(item => {
            const isCurrent = item.id === currentId;
            return (
              <li key={item.id} className="flex-1">
                <Link
                  href={item.href}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={cx(
                    'relative flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium outline-none ' +
                    'motion-colors data-hovered:text-fg data-focus-visible:focus-ring data-focus-visible:-outline-offset-2',
                    isCurrent ? 'text-accent-text' : 'text-fg-muted')}>
                  <span aria-hidden="true" className="relative flex">
                    {item.icon}
                    {item.count ? (
                      <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[0.625rem] font-semibold text-on-accent">
                        {item.count > 99 ? '99+' : item.count}
                      </span>
                    ) : null}
                  </span>
                  {item.label}
                  {item.count ? <span className="sr-only">, {item.count} new</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
