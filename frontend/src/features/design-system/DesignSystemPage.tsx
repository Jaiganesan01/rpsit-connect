import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Layers,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Type,
} from 'lucide-react';
import { useI18n, useTheme, useToast } from '@/app/providers';
import { getNavigationForRole } from '@/app/router/navigation';
import { APP_ROUTES, useRouter } from '@/app/router/RouterProvider';
import {
  DataTable,
  Pagination,
  PriorityBadge,
  StatCard,
  TicketStatusBadge,
  type DataTableColumn,
  type SortDirection,
} from '@/components/data-display';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { AppShell, NotificationMenu, PageHeader } from '@/components/layout';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  DropdownMenu,
  Input,
  Modal,
  SearchInput,
  Select,
  Tabs,
  Textarea,
} from '@/components/ui';
import { getDepartmentSelectOptions } from '@/data/departments';
import {
  ROLE_LABELS,
  type TicketPriority,
  type TicketStatus,
  type UserRole,
} from '@/types/domain';

interface TokenRow {
  token: string;
  cssVar: string;
  hexLight: string;
  usage: string;
}

const COLOR_TOKENS: TokenRow[] = [
  { token: 'Deep Navy', cssVar: '--color-navy', hexLight: '#142B45', usage: 'Sidebar, high-authority surfaces, avatars' },
  { token: 'Primary Blue', cssVar: '--color-primary', hexLight: '#2878B9', usage: 'Primary CTAs, active navigation, focus rings' },
  { token: 'Success Green', cssVar: '--color-success', hexLight: '#16A36A', usage: 'Resolved / verified states, success accents' },
  { token: 'Warning Amber', cssVar: '--color-warning', hexLight: '#E8A33B', usage: 'Pending, reopened, medium priority cues' },
  { token: 'Danger Red', cssVar: '--color-danger', hexLight: '#D94C4C', usage: 'Critical priority, rejected, destructive actions' },
  { token: 'Background', cssVar: '--color-background', hexLight: '#F5F7FA', usage: 'Main workspace canvas behind white cards' },
  { token: 'Surface White', cssVar: '--color-surface', hexLight: '#FFFFFF', usage: 'Cards, tables, top bar, modals, menus' },
  { token: 'Primary Text', cssVar: '--color-text-primary', hexLight: '#1F2937', usage: 'Headings, body copy, table values' },
  { token: 'Secondary Text', cssVar: '--color-text-secondary', hexLight: '#64748B', usage: 'Descriptions, labels, metadata, timestamps' },
  { token: 'Border', cssVar: '--color-border', hexLight: '#E2E8F0', usage: 'Hairline card, header, and table dividers' },
];

const ALL_STATUSES: TicketStatus[] = [
  'submitted',
  'ai_classified',
  'pending_assignment',
  'assigned',
  'in_progress',
  'resolved',
  'verified_closed',
  'reopened',
  'rejected',
];

const ALL_PRIORITIES: TicketPriority[] = ['low', 'medium', 'high', 'critical'];

const ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
  { value: 'principal', label: ROLE_LABELS.principal },
  { value: 'system_admin', label: ROLE_LABELS.system_admin },
  { value: 'hod', label: ROLE_LABELS.hod },
  { value: 'facility_manager', label: ROLE_LABELS.facility_manager },
  { value: 'technician', label: ROLE_LABELS.technician },
  { value: 'faculty_staff', label: ROLE_LABELS.faculty_staff },
  { value: 'student', label: ROLE_LABELS.student },
];

const DEPARTMENT_OPTIONS = getDepartmentSelectOptions();
const TABLE_PAGE_SIZE = 5;

export function DesignSystemPage() {
  const { t, language, setLanguage } = useI18n();
  const { theme, setTheme } = useTheme();
  const { addToast } = useToast();
  const { navigate } = useRouter();

  const [role, setRole] = useState<UserRole>('principal');
  const [activeNavId, setActiveNavId] = useState('dashboard');
  const [activeTab, setActiveTab] = useState('tokens');
  const [globalSearch, setGlobalSearch] = useState('');
  const [tokenPage, setTokenPage] = useState(1);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [sampleInput, setSampleInput] = useState('');
  const [sampleNote, setSampleNote] = useState('');
  const [sampleChecked, setSampleChecked] = useState(true);

  const navigation = useMemo(() => getNavigationForRole(role), [role]);

  const filteredTokens = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = q
      ? COLOR_TOKENS.filter(
          (row) =>
            row.token.toLowerCase().includes(q) ||
            row.cssVar.toLowerCase().includes(q) ||
            row.usage.toLowerCase().includes(q),
        )
      : COLOR_TOKENS;
    return [...list].sort((a, b) =>
      sortDir === 'asc'
        ? a.token.localeCompare(b.token)
        : b.token.localeCompare(a.token),
    );
  }, [globalSearch, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredTokens.length / TABLE_PAGE_SIZE));
  const safePage = Math.min(tokenPage, totalPages);
  const pagedTokens = filteredTokens.slice(
    (safePage - 1) * TABLE_PAGE_SIZE,
    safePage * TABLE_PAGE_SIZE,
  );

  const columns: DataTableColumn<TokenRow>[] = [
    {
      key: 'token',
      header: 'Token Name',
      sortable: true,
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <span
            className="h-5 w-5 shrink-0 rounded-sm border border-border-strong"
            style={{ backgroundColor: row.hexLight }}
            aria-hidden="true"
          />
          <span className="font-medium text-text-primary">{row.token}</span>
        </div>
      ),
    },
    {
      key: 'cssVar',
      header: 'CSS Variable',
      render: (row) => (
        <code className="rounded-sm bg-surface-hover px-1.5 py-0.5 font-mono text-xs text-text-primary">
          {row.cssVar}
        </code>
      ),
    },
    {
      key: 'hexLight',
      header: 'Light Hex',
      render: (row) => (
        <span className="font-mono text-xs text-text-secondary">{row.hexLight}</span>
      ),
    },
    {
      key: 'usage',
      header: 'Recommended Usage',
      render: (row) => <span className="text-text-secondary">{row.usage}</span>,
    },
  ];

  return (
    <AppShell
      role={role}
      navigation={navigation}
      activeNavId={activeNavId}
      onSelectNavItem={(id) => {
        setActiveNavId(id);
        addToast({
          title: 'Navigation Preview',
          description: `Selected "${id}" route placeholder (pages implemented in upcoming prompts).`,
          variant: 'info',
          durationMs: 2800,
        });
      }}
      topBarLeftSlot={
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="h-4 w-4" />}
          onClick={() => navigate(APP_ROUTES.home)}
          className="px-2 sm:px-3"
        >
          <span className="hidden sm:inline">Landing Page</span>
          <span className="sm:hidden">Home</span>
        </Button>
      }
      searchSlot={
        <SearchInput
          value={globalSearch}
          onChange={(val) => {
            setGlobalSearch(val);
            setTokenPage(1);
          }}
          placeholder="Filter design tokens..."
          ariaLabel="Filter design tokens"
          clearLabel={t('common.clearSearch', 'Clear search')}
        />
      }
      notificationSlot={<NotificationMenu items={[]} />}
    >
      <PageHeader
        breadcrumbs={[
          { label: t('brand.name', 'RPSIT CONNECT'), onClick: () => navigate(APP_ROUTES.home) },
          { label: 'Design System' },
        ]}
        title="UI/UX Design System"
        description={t(
          'brand.tagline',
          'One Campus. One Platform. Faster Solutions.',
        )}
        actions={
          <>
            <Select
              aria-label="Preview role navigation"
              containerClassName="w-full sm:w-56"
              value={role}
              onChange={(event) => {
                const nextRole = event.target.value as UserRole;
                setRole(nextRole);
                setActiveNavId('dashboard');
              }}
              options={ROLE_OPTIONS}
            />
            <Button
              variant="primary"
              className="w-full sm:w-auto"
              onClick={() => setIsModalOpen(true)}
              leftIcon={<Sparkles className="h-4 w-4" />}
            >
              Open Modal
            </Button>
          </>
        }
      />

      <section
        aria-label="Design system overview"
        className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          label="Core Color Tokens"
          value={COLOR_TOKENS.length}
          helperText="Light & dark mode variables"
          tone="primary"
          icon={<Palette className="h-5 w-5" />}
        />
        <StatCard
          label="Lifecycle Status Badges"
          value={ALL_STATUSES.length}
          helperText="Aligned with DATABASE_DESIGN.md"
          tone="success"
          icon={<CheckCircle2 className="h-5 w-5" />}
        />
        <StatCard
          label="Role Navigation Profiles"
          value={ROLE_OPTIONS.length}
          helperText="Backend RBAC enforced separately"
          tone="warning"
          icon={<Layers className="h-5 w-5" />}
        />
        <StatCard
          label="Theme & Language"
          value={`${theme.toUpperCase()} / ${language.toUpperCase()}`}
          helperText="English & Tamil typography ready"
          tone="default"
          icon={<Type className="h-5 w-5" />}
        />
      </section>

      <Tabs
        ariaLabel="Design system sections"
        activeId={activeTab}
        onChange={setActiveTab}
        className="mb-6"
        items={[
          { id: 'tokens', label: 'Colors & Typography', icon: <Palette className="h-4 w-4" /> },
          { id: 'components', label: 'Controls & Badges', icon: <SlidersHorizontal className="h-4 w-4" /> },
          { id: 'states', label: 'Feedback States', icon: <Layers className="h-4 w-4" /> },
        ]}
      />

      {activeTab === 'tokens' && (
        <div className="space-y-6">
          <div className="sm:hidden">
            <SearchInput
              value={globalSearch}
              onChange={(val) => {
                setGlobalSearch(val);
                setTokenPage(1);
              }}
              placeholder="Filter design tokens..."
              ariaLabel="Filter design tokens"
              clearLabel={t('common.clearSearch', 'Clear search')}
            />
          </div>

          <div className="space-y-3">
            <DataTable
              caption="RPSIT CONNECT centralized color tokens"
              columns={columns}
              rows={pagedTokens}
              rowKey={(row) => row.cssVar}
              sortKey="token"
              sortDirection={sortDir}
              onSortChange={() => setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
              emptyTitle="No matching tokens"
              emptyDescription="Clear the filter input to view all design system color tokens."
              mobileCardRender={(row) => (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-4 w-4 rounded-sm border border-border-strong"
                        style={{ backgroundColor: row.hexLight }}
                        aria-hidden="true"
                      />
                      <span className="type-label">{row.token}</span>
                    </div>
                    <span className="font-mono text-xs text-text-secondary">{row.hexLight}</span>
                  </div>
                  <code className="block font-mono text-xs text-text-secondary">{row.cssVar}</code>
                  <p className="type-helper">{row.usage}</p>
                </div>
              )}
            />

            <Pagination
              page={safePage}
              totalPages={totalPages}
              totalItems={filteredTokens.length}
              pageSize={TABLE_PAGE_SIZE}
              onPageChange={setTokenPage}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Typography Scale (Inter + Noto Sans Tamil)</CardTitle>
              <CardDescription>
                Consistent hierarchy with Tamil-safe line heights across breakpoints.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="border-b border-border pb-3">
                <span className="type-helper font-mono">.type-page-title</span>
                <p className="type-page-title mt-1">RPSIT CONNECT — Smart Campus Platform</p>
              </div>
              <div className="border-b border-border pb-3">
                <span className="type-helper font-mono">.type-section-title</span>
                <p className="type-section-title mt-1">ஒரு வளாகம். ஒரு தளம். விரைவான தீர்வுகள்.</p>
              </div>
              <div className="border-b border-border pb-3">
                <span className="type-helper font-mono">.type-card-title</span>
                <p className="type-card-title mt-1">Card Heading — Crisp &amp; Readable</p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <span className="type-helper font-mono">.type-body</span>
                  <p className="type-body mt-1 text-text-secondary">
                    Enterprise body text optimized for long ticket descriptions, resolution notes, and bilingual readability.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setLanguage(language === 'en' ? 'ta' : 'en')}
                  >
                    Switch Language ({language === 'en' ? 'தமிழ்' : 'English'})
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                  >
                    Toggle Theme ({theme})
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'components' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Buttons &amp; Interactive Actions</CardTitle>
              <CardDescription>All variants enforce visible focus rings and touch-friendly heights.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => addToast({ title: 'Primary action triggered', variant: 'success' })}>
                  Primary
                </Button>
                <Button variant="navy" onClick={() => addToast({ title: 'Navy action triggered', variant: 'info' })}>
                  Navy
                </Button>
                <Button variant="secondary" onClick={() => setIsModalOpen(true)}>
                  Secondary
                </Button>
                <Button variant="outline" onClick={() => setIsConfirmOpen(true)}>
                  Confirm Dialog
                </Button>
                <Button variant="ghost" onClick={() => addToast({ title: 'Ghost action triggered', variant: 'info' })}>
                  Ghost
                </Button>
                <Button variant="danger" onClick={() => setIsConfirmOpen(true)}>
                  Danger
                </Button>
                <Button disabled>Disabled</Button>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
                <Avatar name="Campus User" size="sm" />
                <Avatar name="Department Head" size="md" />
                <Avatar name="Principal Office" size="lg" />
                <DropdownMenu
                  align="start"
                  trigger={({ isOpen, toggle, menuId }) => (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={toggle}
                      aria-expanded={isOpen}
                      aria-controls={menuId}
                    >
                      Open Dropdown Menu
                    </Button>
                  )}
                  items={[
                    {
                      id: 'toast-info',
                      label: 'Show Info Toast',
                      onSelect: () => addToast({ title: 'Informational toast', variant: 'info' }),
                    },
                    {
                      id: 'toast-warn',
                      label: 'Show Warning Toast',
                      onSelect: () => addToast({ title: 'Warning toast example', variant: 'warning' }),
                    },
                    {
                      id: 'toast-err',
                      label: 'Show Error Toast',
                      danger: true,
                      dividerBefore: true,
                      onSelect: () => addToast({ title: 'Error toast example', variant: 'error' }),
                    },
                  ]}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Status &amp; Priority Badges</CardTitle>
              <CardDescription>WCAG AA contrast-tuned labels matching canonical backend enums.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <p className="type-label text-text-secondary">Ticket Lifecycle Statuses</p>
                <div className="flex flex-wrap gap-2">
                  {ALL_STATUSES.map((status) => (
                    <TicketStatusBadge key={status} status={status} />
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-4">
                <p className="type-label text-text-secondary">Priority Indicators (Icon + Text)</p>
                <div className="flex flex-wrap gap-2">
                  {ALL_PRIORITIES.map((priority) => (
                    <PriorityBadge key={priority} priority={priority} />
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-4">
                <p className="type-label text-text-secondary">Generic Badges</p>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="neutral">Neutral</Badge>
                  <Badge variant="navy">Navy</Badge>
                  <Badge variant="primary">Primary</Badge>
                  <Badge variant="success" dot>On Track</Badge>
                  <Badge variant="warning" dot>At Risk</Badge>
                  <Badge variant="danger" dot>Breached</Badge>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Accessible Form Controls</CardTitle>
              <CardDescription>
                Automatic label association, helper text, error live regions, and character counts.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Example Text Field"
                placeholder="Enter a value..."
                value={sampleInput}
                onChange={(e) => setSampleInput(e.target.value)}
                helperText="Keyboard focus ring and error states are centralized."
                required
              />
              <Select
                label="Example Department Selector"
                placeholder="Select a department"
                options={DEPARTMENT_OPTIONS}
              />
              <div className="md:col-span-2">
                <Textarea
                  label="Example Description Field"
                  placeholder="Describe details clearly..."
                  value={sampleNote}
                  onChange={(e) => setSampleNote(e.target.value)}
                  maxLength={240}
                  showCount
                  helperText="Supports English and Tamil input smoothly."
                />
              </div>
              <div className="md:col-span-2">
                <Checkbox
                  checked={sampleChecked}
                  onChange={(e) => setSampleChecked(e.target.checked)}
                  label="Require explicit user review before AI-assisted submission"
                  description="Mirrors the core RPSIT CONNECT human-in-the-loop requirement."
                />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'states' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <LoadingState
            title="Loading tickets..."
            description="Reusable spinner and status role for async API requests."
          />
          <EmptyState
            title="No complaints found"
            description="Displays clear guidance when a list or filtered view returns zero records."
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => addToast({ title: 'Empty state action clicked', variant: 'info' })}
              >
                Clear Filters
              </Button>
            }
          />
          <ErrorState
            title="Unable to load data"
            message="Consistent error presentation with sanitized copy and traceable reference ID."
            requestId="req-example-id"
            onRetry={() => addToast({ title: 'Retry handler invoked', variant: 'info' })}
          />
        </div>
      )}

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Accessible Modal Dialog"
        description="Includes focus trapping, Escape key dismissal, backdrop click, and scroll containment."
        footer={
          <>
            <Button variant="secondary" onClick={() => setIsModalOpen(false)}>
              {t('common.close', 'Close')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setIsModalOpen(false);
                addToast({ title: 'Modal action confirmed', variant: 'success' });
              }}
            >
              {t('common.confirm', 'Confirm')}
            </Button>
          </>
        }
      >
        <p className="type-body text-text-secondary">
          This reusable dialog primitive will power ticket assignment, rejection reasons, department management, and AI draft confirmation screens across RPSIT CONNECT.
        </p>
      </Modal>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={() => {
          setIsConfirmOpen(false);
          addToast({
            title: 'Confirmed',
            description: 'Destructive confirmation dialog executed cleanly.',
            variant: 'warning',
          });
        }}
        tone="danger"
        title="Confirm Action"
        description="Are you sure you want to proceed? Confirmation dialogs guard irreversible transitions such as ticket rejection or user deactivation."
        confirmLabel="Proceed"
        cancelLabel={t('common.cancel', 'Cancel')}
      />
    </AppShell>
  );
}
