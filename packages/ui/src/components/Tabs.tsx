import {
  Tab as RACTab, TabList as RACTabList, TabPanel as RACTabPanel, Tabs as RACTabs,
  type TabListProps, type TabPanelProps, type TabProps, type TabsProps
} from 'react-aria-components';
import {withBase} from '../lib/cx';

/** Groups a TabList with its TabPanels. Arrow keys move between tabs. */
export function Tabs({className, ...props}: TabsProps) {
  return <RACTabs {...props} className={withBase(className, 'flex flex-col gap-4')} />;
}

export function TabList<T extends object>({className, ...props}: TabListProps<T>) {
  return <RACTabList {...props} className={withBase(className, 'flex gap-1 border-b border-border')} />;
}

export function Tab({className, ...props}: TabProps) {
  return (
    <RACTab
      {...props}
      className={withBase(className,
        'relative -mb-px flex h-11 cursor-default items-center border-b-2 border-transparent px-3 text-sm ' +
        'font-medium text-fg-muted outline-none motion-colors data-hovered:text-fg ' +
        'data-selected:border-accent data-selected:text-fg data-focus-visible:focus-ring ' +
        'data-disabled:text-fg-disabled')}
    />
  );
}

export function TabPanel({className, ...props}: TabPanelProps) {
  return <RACTabPanel {...props} className={withBase(className, 'outline-none data-focus-visible:focus-ring')} />;
}
