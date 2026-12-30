import type { ReactNode } from 'react';
import { Globe, Home, Menu, Moon, Sun } from 'lucide-react';
import { useI18n } from '@/app/providers/I18nProvider';
import { useTheme } from '@/app/providers/ThemeProvider';
import { APP_ROUTES, useRouter } from '@/app/router/RouterProvider';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { Button } from '@/components/ui/Button';

export interface TopBarProps {
  onOpenMobileMenu: () => void;
  searchSlot?: ReactNode;
  notificationSlot?: ReactNode;
  profileSlot?: ReactNode;
  leftSlot?: ReactNode;
}

export function TopBar({
  onOpenMobileMenu,
  searchSlot,
  notificationSlot,
  profileSlot,
  leftSlot,
}: TopBarProps) {
  const { navigate } = useRouter();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { language, setLanguage, t } = useI18n();

  const toggleLanguage = () => {
    setLanguage(language === 'en' ? 'ta' : 'en');
  };

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border bg-surface px-4 md:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          onClick={onOpenMobileMenu}
          aria-label={t('common.openMenu', 'Open navigation menu')}
          className="lg:hidden"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </Button>

        <div className="lg:hidden shrink-0">
          <BrandLogo size="sm" showText title="RPSIT CONNECT" />
        </div>

        {leftSlot}

        {searchSlot && (
          <div className="hidden min-w-0 flex-1 max-w-md sm:block">{searchSlot}</div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate(APP_ROUTES.home)}
          aria-label="Go to Home Page"
          leftIcon={<Home className="h-4 w-4" />}
          className="px-2.5"
        >
          <span className="text-xs font-semibold">Home</span>
        </Button>

        <Button
          variant="ghost"
          size="sm"
          onClick={toggleLanguage}
          aria-label={`${t('common.language', 'Language')}: ${language === 'en' ? 'English' : 'Tamil'}`}
          leftIcon={<Globe className="h-4 w-4" />}
          className="px-2.5"
        >
          <span className="text-xs font-semibold uppercase">
            {language === 'en' ? 'EN' : 'TA'}
          </span>
        </Button>

        <Button
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          aria-label={
            resolvedTheme === 'dark'
              ? t('common.lightMode', 'Light mode')
              : t('common.darkMode', 'Dark mode')
          }
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
          ) : (
            <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
          )}
        </Button>

        {notificationSlot}
        {profileSlot && (
          <div className="ms-1 border-s border-border ps-2">{profileSlot}</div>
        )}
      </div>
    </header>
  );
}
