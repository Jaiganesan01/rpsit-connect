import { ChevronDown, LogOut, Settings, UserCircle } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { DropdownMenu, type DropdownMenuItem } from '@/components/ui/DropdownMenu';
import { ROLE_LABELS, type UserRole } from '@/types/domain';

export interface UserProfileMenuProps {
  name: string;
  email?: string;
  role: UserRole;
  avatarSrc?: string;
  onProfile?: () => void;
  onSettings?: () => void;
  onSignOut?: () => void;
}

export function UserProfileMenu({
  name,
  email,
  role,
  avatarSrc,
  onProfile,
  onSettings,
  onSignOut,
}: UserProfileMenuProps) {
  const roleLabel = ROLE_LABELS[role];

  const items: DropdownMenuItem[] = [];
  if (onProfile) {
    items.push({
      id: 'profile',
      label: 'Profile',
      icon: <UserCircle className="h-4 w-4" />,
      onSelect: onProfile,
    });
  }
  if (onSettings) {
    items.push({
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="h-4 w-4" />,
      onSelect: onSettings,
    });
  }
  if (onSignOut) {
    items.push({
      id: 'signout',
      label: 'Sign out',
      icon: <LogOut className="h-4 w-4" />,
      onSelect: onSignOut,
      danger: true,
      dividerBefore: items.length > 0,
    });
  }

  return (
    <DropdownMenu
      align="end"
      header={
        <div className="space-y-0.5">
          <p className="type-label truncate">{name}</p>
          {email && <p className="type-helper truncate">{email}</p>}
          <p className="text-[11px] font-medium text-primary truncate">{roleLabel}</p>
        </div>
      }
      items={items}
      trigger={({ isOpen, toggle, menuId }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          aria-controls={menuId}
          aria-label={`Account menu for ${name}`}
          className="inline-flex min-h-[40px] items-center gap-2.5 rounded-md px-2 py-1 text-start transition-colors hover:bg-surface-hover cursor-pointer"
        >
          <Avatar name={name} src={avatarSrc} size="sm" />
          <div className="hidden min-w-0 md:block">
            <p className="text-[13px] font-medium leading-tight text-text-primary truncate max-w-[140px]">
              {name}
            </p>
            <p className="text-[11px] leading-tight text-text-secondary truncate max-w-[140px]">
              {roleLabel}
            </p>
          </div>
          <ChevronDown
            className="hidden h-4 w-4 shrink-0 text-text-secondary md:block"
            aria-hidden="true"
          />
        </button>
      )}
    />
  );
}
