import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useI18n } from '@/app/providers/I18nProvider';
import type { UserRole } from '@/types/domain';
import type { NavSectionConfig } from '@/types/navigation';
import { MobileBottomNav } from './MobileBottomNav';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

export interface AppShellProps {
  role: UserRole;
  navigation: NavSectionConfig[];
  activeNavId: string;
  onSelectNavItem: (itemId: string, href: string) => void;
  searchSlot?: ReactNode;
  notificationSlot?: ReactNode;
  profileSlot?: ReactNode;
  topBarLeftSlot?: ReactNode;
  showMobileBottomNav?: boolean;
  children: ReactNode;
}

export function AppShell({
  role,
  navigation,
  activeNavId,
  onSelectNavItem,
  searchSlot,
  notificationSlot,
  profileSlot,
  topBarLeftSlot,
  showMobileBottomNav = true,
  children,
}: AppShellProps) {
  const { t } = useI18n();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  useEffect(() => {
    if (!isMobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileOpen(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isMobileOpen]);

  return (
    <div className="min-h-[100dvh] bg-background text-text-primary">
      <a href="#main-content" className="skip-link">
        {t('common.skipToContent', 'Skip to main content')}
      </a>

      <Sidebar
        sections={navigation}
        activeId={activeNavId}
        onSelectItem={onSelectNavItem}
        role={role}
        isCollapsed={isCollapsed}
        onToggleCollapse={() => setIsCollapsed((prev) => !prev)}
        isMobileOpen={isMobileOpen}
        onCloseMobile={() => setIsMobileOpen(false)}
      />

      <div
        className={cn(
          'flex min-h-[100dvh] flex-col transition-[padding] duration-200',
          isCollapsed
            ? 'lg:ps-[var(--sidebar-collapsed-width)]'
            : 'lg:ps-[var(--sidebar-width)]',
        )}
      >
        <TopBar
          onOpenMobileMenu={() => setIsMobileOpen(true)}
          searchSlot={searchSlot}
          notificationSlot={notificationSlot}
          profileSlot={profileSlot}
          leftSlot={topBarLeftSlot}
        />

        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            'mx-auto w-full max-w-[var(--content-max-width)] flex-1 px-4 py-6 outline-none md:px-6 lg:px-8',
            showMobileBottomNav && 'pb-24 lg:pb-8',
          )}
        >
          {children}
        </main>
      </div>

      {showMobileBottomNav && (
        <MobileBottomNav
          sections={navigation}
          activeId={activeNavId}
          onSelectItem={onSelectNavItem}
          onOpenMore={() => setIsMobileOpen(true)}
        />
      )}
    </div>
  );
}
