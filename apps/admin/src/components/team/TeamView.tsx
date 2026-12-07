"use client";

import { useState } from "react";
import useSWR from "swr";
import { Plus, Pencil, UserCheck, UserX, Trash2, Shield, Eye, Pen, Ban } from "lucide-react";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input, Select } from "@/components/ui/FormField";
import { usePaged } from "@/hooks/usePaged";
import { formatDate } from "@/lib/format";
import { unwrap } from "@/lib/api/client";
import {
  listTeam,
  createTeamMember,
  updateTeamMember,
  activateTeamMember,
  deactivateTeamMember,
  deleteTeamMember,
  ADMIN_SECTIONS,
  SECTION_LABELS,
  type AdminUserRow,
  type AdminRole,
  type PermissionLevel,
  type CreateAdminUserPayload,
} from "@/lib/api/team";
import type { ColumnDef } from "@tanstack/react-table";
import { cn } from "@/lib/cn";

// ── Role badge ────────────────────────────────────────────────────────────────

const ROLE_COLORS: Record<AdminRole, string> = {
  SUPER_ADMIN: "bg-purple-100 text-purple-700",
  ADMIN: "bg-blue-100 text-blue-700",
  MANAGER: "bg-amber-100 text-amber-700",
  VIEWER: "bg-zinc-100 text-zinc-600",
};

function RoleBadge({ role }: { role: AdminRole }) {
  const labels: Record<AdminRole, string> = {
    SUPER_ADMIN: "Super Admin",
    ADMIN: "Admin",
    MANAGER: "Manager",
    VIEWER: "Viewer",
  };
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold", ROLE_COLORS[role])}>
      <Shield className="h-3 w-3" />
      {labels[role]}
    </span>
  );
}

// ── Permission grid ───────────────────────────────────────────────────────────

const PERM_LEVELS: { value: PermissionLevel; label: string; icon: typeof Eye }[] = [
  { value: "write", label: "Write", icon: Pen },
  { value: "read", label: "Read", icon: Eye },
  { value: "none", label: "None", icon: Ban },
];

function PermissionGrid({
  permissions,
  onChange,
  disabled,
}: {
  permissions: Record<string, PermissionLevel>;
  onChange: (section: string, level: PermissionLevel) => void;
  disabled?: boolean;
}) {
  return (
    <div className="rounded-xl border border-zinc-200 overflow-hidden">
      <div className="grid grid-cols-[1fr_auto] bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-500 uppercase tracking-wide border-b border-zinc-200">
        <span>Section</span>
        <span className="w-56 text-center">Permission</span>
      </div>
      {ADMIN_SECTIONS.map((section) => {
        const current = permissions[section] ?? "read";
        return (
          <div key={section} className="grid grid-cols-[1fr_auto] items-center px-4 py-2.5 border-b border-zinc-100 last:border-0 hover:bg-zinc-50/50">
            <span className="text-sm font-medium text-secondary">{SECTION_LABELS[section]}</span>
            <div className="flex gap-1">
              {PERM_LEVELS.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(section, value)}
                  className={cn(
                    "flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-medium transition-colors",
                    current === value
                      ? value === "write" ? "bg-primary text-white" : value === "read" ? "bg-blue-100 text-blue-700" : "bg-zinc-200 text-zinc-500"
                      : "text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600",
                    disabled && "cursor-not-allowed opacity-50"
                  )}
                >
                  <Icon className="h-3 w-3" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Create / Edit modal ───────────────────────────────────────────────────────

const DEFAULT_PERMISSIONS = (): Record<string, PermissionLevel> =>
  Object.fromEntries(ADMIN_SECTIONS.map((s) => [s, "read"])) as Record<string, PermissionLevel>;

function MemberModal({
  open,
  onClose,
  member,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  member: AdminUserRow | null; // null = create mode
  onSaved: () => void;
}) {
  const isEdit = member !== null;

  const [form, setForm] = useState(() => ({
    email: member?.email ?? "",
    firstName: member?.firstName ?? "",
    lastName: member?.lastName ?? "",
    role: (member?.role ?? "VIEWER") as AdminRole,
    password: "",
    useCustomPerms: !!member?.permissions,
  }));

  const [customPerms, setCustomPerms] = useState<Record<string, PermissionLevel>>(
    () => ({ ...DEFAULT_PERMISSIONS(), ...(member?.permissions ?? {}) }) as Record<string, PermissionLevel>
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"basic" | "permissions">("basic");

  function setField<K extends keyof typeof form>(k: K, v: (typeof form)[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function handleSave() {
    if (!form.firstName.trim() || !form.lastName.trim()) return setError("First and last name are required");
    if (!isEdit && !form.password.trim()) return setError("Password is required for new users");
    if (!isEdit && form.password.length < 8) return setError("Password must be at least 8 characters");
    if (!isEdit && !form.email.trim()) return setError("Email is required");

    setSaving(true);
    setError("");

    try {
      if (isEdit) {
        await unwrap(
          updateTeamMember(member.id, {
            firstName: form.firstName,
            lastName: form.lastName,
            role: form.role,
            permissions: form.useCustomPerms ? customPerms : null,
            ...(form.password ? { password: form.password } : {}),
          })
        );
      } else {
        const payload: CreateAdminUserPayload = {
          email: form.email,
          password: form.password,
          firstName: form.firstName,
          lastName: form.lastName,
          role: form.role,
          ...(form.useCustomPerms ? { permissions: customPerms } : {}),
        };
        await unwrap(createTeamMember(payload));
      }
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={isEdit ? `Edit ${member.firstName} ${member.lastName}` : "Invite Team Member"}
      description={isEdit ? "Update role, permissions, or reset password" : "Create a new admin account with specific access levels"}
      className="max-w-2xl"
    >
      {/* Tabs */}
      <div className="mb-5 flex gap-1 rounded-xl bg-zinc-100 p-1">
        {(["basic", "permissions"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={cn(
              "flex-1 rounded-lg py-1.5 text-sm font-medium transition-colors",
              tab === t ? "bg-white text-secondary shadow-sm" : "text-zinc-500 hover:text-zinc-700"
            )}
          >
            {t === "basic" ? "Basic Info" : "Section Permissions"}
          </button>
        ))}
      </div>

      {tab === "basic" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label="First name" value={form.firstName} onChange={(e) => setField("firstName", e.target.value)} placeholder="Jane" required />
            <Input label="Last name" value={form.lastName} onChange={(e) => setField("lastName", e.target.value)} placeholder="Doe" required />
          </div>
          {!isEdit && (
            <Input label="Email" type="email" value={form.email} onChange={(e) => setField("email", e.target.value)} placeholder="jane@nutropact.com" required />
          )}
          <Select label="Role" value={form.role} onChange={(e) => setField("role", e.target.value as AdminRole)}>
            <option value="VIEWER">Viewer — read-only across all sections</option>
            <option value="MANAGER">Manager — can create/edit, limited on sensitive sections</option>
            <option value="ADMIN">Admin — full access except super-admin actions</option>
            <option value="SUPER_ADMIN">Super Admin — unrestricted access</option>
          </Select>
          <Input
            label={isEdit ? "New password (leave blank to keep current)" : "Password"}
            type="password"
            value={form.password}
            onChange={(e) => setField("password", e.target.value)}
            placeholder="Minimum 8 characters"
            autoComplete="new-password"
          />
        </div>
      )}

      {tab === "permissions" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-secondary">Custom permissions</p>
              <p className="text-xs text-zinc-500">Override the role defaults for individual sections</p>
            </div>
            <button
              type="button"
              onClick={() => setField("useCustomPerms", !form.useCustomPerms)}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200",
                form.useCustomPerms ? "bg-primary" : "bg-zinc-200"
              )}
              role="switch"
              aria-checked={form.useCustomPerms}
            >
              <span className={cn("pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow ring-0 transition duration-200", form.useCustomPerms ? "translate-x-5" : "translate-x-0")} />
            </button>
          </div>
          {form.useCustomPerms ? (
            <PermissionGrid
              permissions={customPerms}
              onChange={(section, level) => setCustomPerms((p) => ({ ...p, [section]: level }))}
            />
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500">
              Custom permissions are off — the <strong>{form.role}</strong> role defaults will apply.
              <br />Toggle the switch above to set per-section access.
            </div>
          )}
        </div>
      )}

      {error && <p className="mt-3 text-sm text-error">{error}</p>}

      <div className="mt-6 flex justify-end gap-3">
        <button type="button" onClick={onClose} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
          Cancel
        </button>
        <button type="button" onClick={handleSave} disabled={saving} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-50">
          {saving ? "Saving…" : isEdit ? "Save changes" : "Create member"}
        </button>
      </div>
    </Modal>
  );
}

// ── Main view ─────────────────────────────────────────────────────────────────

export function TeamView() {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUserRow | null>(null);
  const [deleting, setDeleting] = useState<AdminUserRow | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const t = usePaged<AdminUserRow, { role: string; isActive: string }>(
    "team",
    (q) => listTeam({ page: q.page, limit: q.limit, search: q.search, role: q.role as AdminRole || undefined, isActive: q.isActive ? q.isActive === "true" : undefined }),
    { role: "", isActive: "" }
  );

  async function handleToggleActive(member: AdminUserRow) {
    setActionLoading(member.id + "-toggle");
    try {
      if (member.isActive) {
        await unwrap(deactivateTeamMember(member.id));
      } else {
        await unwrap(activateTeamMember(member.id));
      }
      await t.mutate();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setActionLoading(null);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setActionLoading(deleting.id + "-delete");
    try {
      await unwrap(deleteTeamMember(deleting.id));
      setDeleting(null);
      await t.mutate();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setActionLoading(null);
    }
  }

  const columns: ColumnDef<AdminUserRow>[] = [
    {
      header: "Member",
      id: "name",
      cell: ({ row }) => {
        const m = row.original;
        return (
          <div>
            <div className="font-semibold text-secondary">{m.firstName} {m.lastName}</div>
            <div className="text-xs text-zinc-500">{m.email}</div>
          </div>
        );
      },
    },
    {
      header: "Role",
      id: "role",
      cell: ({ row }) => <RoleBadge role={row.original.role} />,
    },
    {
      header: "Permissions",
      id: "permissions",
      cell: ({ row }) => {
        const m = row.original;
        if (m.role === "SUPER_ADMIN") return <span className="text-xs text-zinc-400">Unrestricted</span>;
        if (m.permissions) return <span className="text-xs text-primary font-medium">Custom</span>;
        return <span className="text-xs text-zinc-400">Role defaults</span>;
      },
    },
    {
      header: "2FA",
      id: "2fa",
      cell: ({ row }) => (
        <span className={cn("text-xs font-medium", row.original.twoFaEnabled ? "text-green-600" : "text-zinc-400")}>
          {row.original.twoFaEnabled ? "Enabled" : "Off"}
        </span>
      ),
    },
    {
      header: "Last login",
      id: "lastLogin",
      accessorFn: (m) => m.lastLoginAt ?? "",
      cell: ({ row }) => <span className="text-sm text-zinc-500">{row.original.lastLoginAt ? formatDate(row.original.lastLoginAt) : "Never"}</span>,
    },
    {
      header: "Status",
      id: "status",
      cell: ({ row }) => <StatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} />,
    },
    {
      header: "",
      id: "actions",
      cell: ({ row }) => {
        const m = row.original;
        const busy = actionLoading?.startsWith(m.id);
        return (
          <div className="flex items-center gap-1 justify-end">
            <button
              type="button"
              onClick={() => { setEditing(m); setModalOpen(true); }}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-secondary"
              title="Edit"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => handleToggleActive(m)}
              className={cn("rounded-lg p-1.5 hover:bg-zinc-100 disabled:opacity-50", m.isActive ? "text-zinc-400 hover:text-amber-600" : "text-zinc-400 hover:text-green-600")}
              title={m.isActive ? "Deactivate" : "Reactivate"}
            >
              {m.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => setDeleting(m)}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-error disabled:opacity-50"
              title="Delete permanently"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="Team"
        subtitle="Manage admin accounts and their section-level access"
        actions={
          <button
            type="button"
            onClick={() => { setEditing(null); setModalOpen(true); }}
            className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" /> Add member
          </button>
        }
      />

      <DataTable
        columns={columns}
        data={t.rows}
        loading={t.loading}
        error={t.error}
        getRowId={(m) => m.id}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        search={{ value: t.search, onChange: t.setSearch, placeholder: "Name or email…" }}
        emptyTitle="No team members found"
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-40">
              <select
                aria-label="Filter by role"
                value={t.filters.role}
                onChange={(e) => t.setFilter("role", e.target.value)}
                className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-secondary focus:outline-none focus:ring-2 focus:ring-primary/30"
              >
                <option value="">All roles</option>
                <option value="SUPER_ADMIN">Super Admin</option>
                <option value="ADMIN">Admin</option>
                <option value="MANAGER">Manager</option>
                <option value="VIEWER">Viewer</option>
              </select>
            </div>
            <div className="w-40">
              <select
                aria-label="Filter by status"
                value={t.filters.isActive}
                onChange={(e) => t.setFilter("isActive", e.target.value)}
                className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-secondary focus:outline-none focus:ring-2 focus:ring-primary/30"
              >
                <option value="">All statuses</option>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </div>
          </div>
        }
      />

      {/* Create / Edit modal */}
      <MemberModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setEditing(null); }}
        member={editing}
        onSaved={() => t.mutate()}
      />

      {/* Delete confirm */}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.firstName ?? ""} ${deleting?.lastName ?? ""}?`}
        description="This permanently removes the admin account. Audit logs will be retained but the user link will be removed. This action cannot be undone."
        confirmLabel="Delete permanently"
        destructive
        onConfirm={handleDelete}
      />
    </>
  );
}
