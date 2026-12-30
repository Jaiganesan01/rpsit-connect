import { useEffect, useState } from 'react';
import { Lock, Save } from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { ErrorState, LoadingState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import { canEditRolePermissions } from './adminConfig';
import { AdminPortalShell } from './AdminPortalShell';
import type { PermissionAdminRecord, RoleAdminRecord } from './adminTypes';

export function AdminRolesPage() {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [roles, setRoles] = useState<RoleAdminRecord[]>([]);
  const [permissions, setPermissions] = useState<PermissionAdminRecord[]>([]);
  const [draftMap, setDraftMap] = useState<Record<string, string[]>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [savingRoleId, setSavingRoleId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    Promise.all([
      adminApi.listRoles(controller.signal),
      adminApi.listPermissions(controller.signal),
    ])
      .then(([roleRes, permRes]) => {
        setRoles(roleRes.data);
        setPermissions(permRes.data);
        const initial: Record<string, string[]> = {};
        for (const r of roleRes.data) initial[r.id] = [...r.permission_keys];
        setDraftMap(initial);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'RBAC role & permission APIs (/api/v1/roles, /api/v1/permissions) are not connected yet.'
            : 'Unable to load role permissions.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const togglePerm = (roleId: string, key: string) => {
    setDraftMap((prev) => {
      const current = new Set(prev[roleId] ?? []);
      if (current.has(key)) current.delete(key);
      else current.add(key);
      return { ...prev, [roleId]: Array.from(current) };
    });
  };

  const handleSave = async (role: RoleAdminRecord) => {
    setSavingRoleId(role.id);
    try {
      await adminApi.updateRolePermissions(role.id, draftMap[role.id] ?? []);
      addToast({ title: `Permissions updated for ${role.name}`, variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Permission update denied',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setSavingRoleId(null);
    }
  };

  return (
    <AdminPortalShell activeNavId="roles">
      <PageHeader
        breadcrumbs={[{ label: 'Administration' }, { label: 'Roles & Permissions' }]}
        title="Role & Permission Management"
        description="Principal holds full Super Admin authority. Non-Principal administrators cannot modify or bypass Principal permissions. All edits are audit-logged and enforced on the backend."
      />

      {isLoading ? (
        <LoadingState title="Loading RBAC matrix..." />
      ) : errorMessage ? (
        <ErrorState title="RBAC matrix unavailable" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <div className="space-y-5">
          {roles.map((role) => {
            const editable = canEditRolePermissions(user?.role, role.key);
            const selected = new Set(draftMap[role.id] ?? []);
            return (
              <Card key={role.id}>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      {role.name}
                      <Badge variant={role.key === 'principal' ? 'navy' : 'neutral'}>
                        Level {role.hierarchy_level}
                      </Badge>
                      {!editable && (
                        <Badge variant="warning" icon={<Lock className="h-3 w-3" />}>
                          Protected
                        </Badge>
                      )}
                    </CardTitle>
                    {role.description && <CardDescription>{role.description}</CardDescription>}
                  </div>
                  {editable && (
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Save className="h-3.5 w-3.5" />}
                      isLoading={savingRoleId === role.id}
                      onClick={() => void handleSave(role)}
                    >
                      Save Permissions
                    </Button>
                  )}
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {permissions.map((perm) => (
                      <Checkbox
                        key={perm.key}
                        label={perm.key}
                        description={perm.description}
                        checked={selected.has(perm.key)}
                        disabled={!editable || savingRoleId === role.id}
                        onChange={() => togglePerm(role.id, perm.key)}
                      />
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </AdminPortalShell>
  );
}
