import { useEffect, useRef } from 'react';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useI18n } from '@/app/providers/I18nProvider';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { ROLE_LABELS, type UserRole } from '@/types/domain';
import type { NavSectionConfig } from '@/types/navigation';

export interface SidebarProps {
  sections: NavSectionConfig[];
  activeId: string;
  onSelectItem: (itemId: string, href: string) => void;
  role: UserRole;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  sections,
  activeId,
  onSelectItem,
  role,
  isCollapsed,
  onToggleCollapse,
  isMobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { t } = useI18n();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isMobileOpen) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      const timer = window.setTimeout(() => closeButtonRef.current?.focus(), 0);
      return () => window.clearTimeout(timer);
    }
    previousFocusRef.current?.focus();
    previousFocusRef.current = null;
    return undefined;
  }, [isMobileOpen]);

  const navContent = (mobileView: boolean) => {
    const collapsed = !mobileView && isCollapsed;

    return (
      <div className="flex h-full flex-col bg-sidebar text-sidebar-text border-e border-sidebar-border">
        {/* Brand Header */}
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-sidebar-border px-4',
            collapsed ? 'justify-center px-2' : 'justify-between gap-2',
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo size="sm" tone="dark" />

            {!collapsed && (
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-tight text-white truncate">
                  {t('brand.name', 'RPSIT CONNECT')}
                </p>
                <p className="text-[11px] text-sidebar-text-muted truncate">
                  {ROLE_LABELS[role]}
                </p>
              </div>
            )}
          </div>

          {mobileView && (
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onCloseMobile}
              aria-label={t('common.closeMenu', 'Close navigation menu')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-sidebar-text-muted hover:bg-sidebar-hover hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Navigation Sections */}
        <nav
          aria-label="Main navigation"
          className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
        >
          {sections.map((section) => (
            <div key={section.id} className="space-y-1">
              {!collapsed && section.fallbackHeading && (
                <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-text-muted">
                  {section.headingKey
                    ? t(section.headingKey, section.fallbackHeading)
                    : section.fallbackHeading}
                </p>
              )}

              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const isActive = item.id === activeId;
                  const Icon = item.icon;
                  const label = t(item.labelKey, item.fallbackLabel);

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-current={isActive ? 'page' : undefined}
                        title={collapsed ? label : undefined}
                        onClick={() => {
                          onSelectItem(item.id, item.href);
                          if (mobileView) onCloseMobile();
                        }}
                        className={cn(
                          'flex min-h-[42px] w-full items-center gap-3 rounded-md text-sm font-medium transition-colors cursor-pointer',
                          collapsed ? 'justify-center px-2' : 'px-3',
                          isActive
                            ? 'bg-sidebar-active text-sidebar-active-text border-s-[3px] border-danger'
                            : 'text-sidebar-text hover:bg-sidebar-hover hover:text-white',
                        )}
                      >
                        <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                        {!collapsed && (
                          <span className="min-w-0 flex-1 truncate text-start">
                            {label}
                          </span>
                        )}
                        {!collapsed && item.badgeCount !== undefined && item.badgeCount > 0 && (
                          <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none text-white">
                            {item.badgeCount}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Desktop Collapse Control */}
        {!mobileView && (
          <div className="shrink-0 border-t border-sidebar-border p-3">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={
                collapsed
                  ? t('common.expandSidebar', 'Expand sidebar')
                  : t('common.collapseSidebar', 'Collapse sidebar')
              }
              aria-expanded={!collapsed}
              className={cn(
                'flex min-h-[40px] w-full items-center gap-2.5 rounded-md text-xs font-medium text-sidebar-text-muted transition-colors hover:bg-sidebar-hover hover:text-white cursor-pointer',
                collapsed ? 'justify-center px-2' : 'px-3',
              )}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <>
                  <PanelLeftClose className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {t('common.collapseSidebar', 'Collapse sidebar')}
                  </span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop / Laptop Fixed Sidebar */}
      <aside
        className={cn(
          'hidden lg:fixed lg:inset-y-0 lg:start-0 lg:z-30 lg:block transition-[width] duration-200',
          isCollapsed ? 'lg:w-[var(--sidebar-collapsed-width)]' : 'lg:w-[var(--sidebar-width)]',
        )}
      >
        {navContent(false)}
      </aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="absolute inset-0 bg-[var(--color-backdrop)]"
            aria-hidden="true"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-[min(280px,84vw)] shadow-lg">
            {navContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
