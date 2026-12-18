import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Building2,
  Clock,
  FolderCog,
  History,
  Plus,
  ShieldCheck,
  Users,
} from "lucide-react";
import { api } from "../api";
import type {
  AuditLogEntry,
  Category,
  Department,
  Employee,
  PasswordResetRequest,
  SlaRule,
  UserRole,
} from "../types";
import { formatDateTime, ROLE_META, STATUS_META } from "../utils";

interface AdminConsoleViewProps {
  currentUserId: number;
  departments: Department[];
  categories: Category[];
  memberRequests: Employee[];
  memberRequestsError: string;
  onRefreshMemberRequests: () => Promise<void>;
  onMetadataChanged: () => void;
}

export function AdminConsoleView({
  currentUserId,
  departments,
  memberRequests,
  memberRequestsError,
  onRefreshMemberRequests,
  onMetadataChanged,
}: AdminConsoleViewProps) {
  const [tab, setTab] = useState<"users" | "departments" | "categories" | "sla" | "audit">("users");
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [slaRules, setSlaRules] = useState<SlaRule[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [enablingMember, setEnablingMember] = useState<number | null>(null);
  const pendingMemberIds = new Set(memberRequests.map((member) => member.id));
  const [resetEmployee, setResetEmployee] = useState<Employee | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetRequests, setResetRequests] = useState<PasswordResetRequest[] | null>(null);
  const [resetRequestsError, setResetRequestsError] = useState("");
  const resetDialog = useRef<HTMLDialogElement>(null);
  const requestVersion = useRef(0);

  const loadResetRequests = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const requests = await api.adminPasswordResetRequests();
      if (version !== requestVersion.current) return;
      setResetRequests(requests);
      setResetRequestsError("");
    } catch (err) {
      if (version !== requestVersion.current) return;
      setResetRequestsError(err instanceof Error ? err.message : "Could not load password reset requests.");
    }
  }, []);

  useEffect(() => {
    if (tab !== "users") return;
    void loadResetRequests();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadResetRequests();
    }, 15000);
    return () => {
      window.clearInterval(timer);
      ++requestVersion.current;
    };
  }, [tab, loadResetRequests]);

  useEffect(() => {
    if (resetEmployee && !resetDialog.current?.open) resetDialog.current?.showModal();
  }, [resetEmployee]);

  const openReset = (employee: Employee) => {
    setResetError("");
    setResetPassword("");
    setResetEmployee(employee);
  };

  // Create Employee Form
  const [empId, setEmpId] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [deptId, setDeptId] = useState<number>(departments[0]?.id || 1);
  const [designation, setDesignation] = useState("");
  const [role, setRole] = useState<UserRole>("employee");
  const [password, setPassword] = useState("Pass@123");
  const [teamName, setTeamName] = useState("");
  const [specialty, setSpecialty] = useState("");

  // Create Dept Form
  const [dCode, setDCode] = useState("");
  const [dName, setDName] = useState("");
  const [dEmail, setDEmail] = useState("");

  // Create Category Form
  const [cSlug, setCSlug] = useState("");
  const [cName, setCName] = useState("");
  const [cDeptId, setCDeptId] = useState<number>(departments[0]?.id || 1);
  const [cTeam, setCTeam] = useState("");
  const [cSafety, setCSafety] = useState(false);

  const loadAdminData = async () => {
    try {
      const [emps, cats, rules, logs] = await Promise.all([
        api.adminEmployees(),
        api.categories(true),
        api.slaRules(),
        api.adminAuditLogs(),
      ]);
      setEmployees(emps);
      setAllCategories(cats);
      setSlaRules(rules);
      setAuditLogs(logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin console.");
    }
  };

  useEffect(() => {
    loadAdminData();
  }, []);

  const flashSuccess = (msg: string) => {
    setSuccess(msg);
    setError(null);
    setTimeout(() => setSuccess(null), 4000);
  };

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!resetEmployee || resetBusy) return;
    setResetBusy(true);
    setResetError("");
    try {
      const result = await api.adminResetPassword(resetEmployee.id, resetPassword);
      resetDialog.current?.close();
      setResetRequests((requests) => requests?.filter(({ employee }) => employee.id !== resetEmployee.id) ?? null);
      void loadResetRequests();
      flashSuccess(result.message);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "Unable to reset the password.");
    } finally {
      setResetBusy(false);
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminCreateEmployee({
        employee_id: empId,
        full_name: fullName,
        email,
        phone: phone.trim() || undefined,
        department_id: deptId,
        designation: designation || "Staff",
        role,
        password,
        team_name: role === "technician" ? teamName || undefined : undefined,
        specialty: role === "technician" ? specialty || undefined : undefined,
      });
      setEmpId("");
      setFullName("");
      setEmail("");
      setPhone("");
      setDesignation("");
      await loadAdminData();
      flashSuccess("Employee account provisioned successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create employee.");
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminCreateDepartment({
        code: dCode,
        name: dName,
        escalation_email: dEmail || undefined,
      });
      setDCode("");
      setDName("");
      setDEmail("");
      onMetadataChanged();
      await loadAdminData();
      flashSuccess("Department added.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create department.");
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminCreateCategory({
        slug: cSlug || cName.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
        name: cName,
        icon: "wrench",
        default_department_id: cDeptId,
        default_team_name: cTeam || undefined,
        requires_safety_notice: cSafety,
        sort_order: allCategories.length + 1,
      });
      setCSlug("");
      setCName("");
      setCTeam("");
      setCSafety(false);
      onMetadataChanged();
      await loadAdminData();
      flashSuccess("Complaint category & routing rule created.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create category.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Admin Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Super Admin Configuration Console</h2>
            <p className="text-xs text-slate-500">
              Manage employee master records, departments, routing rules, SLA targets &amp; audit logs
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          {[
            { id: "users", label: "Employees", icon: Users },
            { id: "departments", label: "Departments", icon: Building2 },
            { id: "categories", label: "Categories & Routing", icon: FolderCog },
            { id: "sla", label: "SLA Rules", icon: Clock },
            { id: "audit", label: "Audit Trail", icon: History },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === t.id ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
                {t.id === "users" && memberRequests.length > 0 && (
                  <span aria-label={`${memberRequests.length} new member requests`}
                    className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    {memberRequests.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-800">
          {success}
        </div>
      )}

      {tab === "users" && (
        <div className="space-y-5">
          <section aria-labelledby="member-requests" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <h3 id="member-requests" className="text-sm font-bold text-slate-900">New Member Requests</h3>
            {memberRequestsError && (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-rose-700">
                <span>Could not load member requests. {memberRequestsError}</span>
                <button type="button" className="font-semibold underline" onClick={onRefreshMemberRequests}>Retry member requests</button>
              </div>
            )}
            {!memberRequestsError && memberRequests.length === 0 && <p className="text-xs text-slate-600">No new member requests.</p>}
            {memberRequests.map((member) => (
              <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{member.full_name} · {member.employee_id}</p>
                  <p className="break-all text-xs text-slate-600">{member.email} · {member.department?.name}</p>
                </div>
                <button type="button" disabled={enablingMember !== null}
                  onClick={async () => {
                    setEnablingMember(member.id);
                    setError(null);
                    try {
                      await api.adminToggleEmployeeActive(member.id, true);
                      onMetadataChanged();
                      await Promise.all([loadAdminData(), onRefreshMemberRequests()]);
                      flashSuccess(`Enabled ${member.full_name}.`);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "Could not enable this account.");
                    } finally {
                      setEnablingMember(null);
                    }
                  }}
                  className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                  {enablingMember === member.id ? "Enabling…" : "Enable Account"}
                </button>
              </div>
            ))}
          </section>
          <section aria-labelledby="password-reset-requests" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <h3 id="password-reset-requests" className="text-sm font-bold text-slate-900">Password Reset Requests</h3>
            {resetRequestsError && (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-rose-700">
                <span>{resetRequestsError}</span>
                <button type="button" onClick={loadResetRequests} className="font-semibold underline">Retry</button>
              </div>
            )}
            {!resetRequestsError && !resetRequests && <p className="text-xs text-slate-600">Loading requests…</p>}
            {!resetRequestsError && resetRequests?.length === 0 && <p className="text-xs text-slate-600">No pending requests.</p>}
            {resetRequests?.map(({ employee, requested_at }) => (
              <div key={employee.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{employee.full_name} · {employee.employee_id}</p>
                  <p className="break-all text-xs text-slate-600">{employee.email} · {formatDateTime(requested_at)}</p>
                </div>
                {employee.id === currentUserId ? (
                  <span className="text-xs text-slate-600">Change your password in Profile.</span>
                ) : (
                  <button type="button" onClick={() => openReset(employee)}
                    className="min-h-11 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    Reset password
                  </button>
                )}
              </div>
            ))}
          </section>
          <form
            onSubmit={handleCreateEmployee}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              Add Employee / Role Account
            </h3>
            <div className="grid grid-cols-1 @min-[32rem]:grid-cols-2 @min-[48rem]:grid-cols-4 gap-3 text-xs">
              <input
                required
                value={empId}
                onChange={(e) => setEmpId(e.target.value)}
                placeholder="Employee ID (e.g. EMP-1009)"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono uppercase"
              />
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full Name"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              />
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Work Email"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              />
              <input
                type="tel"
                aria-label="Work phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={40}
                placeholder="Work Phone (optional)"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              />
              <select
                value={deptId}
                onChange={(e) => {
                  const department = departments.find((item) => item.id === Number(e.target.value));
                  if (!department) return;
                  setDeptId(department.id);
                  if (department.code !== "IT" && role === "manager") setRole("employee");
                }}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <input
                required
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="Designation"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <option value="employee">Employee</option>
                {departments.find((item) => item.id === deptId)?.code === "IT" && (
                  <option value="manager">IT Manager</option>
                )}
                <option value="technician">Technical Support</option>
                <option value="dept_head">Department Head</option>
                <option value="admin">Super Admin</option>
              </select>
              <input
                required
                type="password"
                minLength={6}
                maxLength={72}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Initial Password"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              />
              <button
                type="submit"
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
              >
                Provision User
              </button>
            </div>
            {role === "technician" && (
              <div className="grid grid-cols-1 @min-[36rem]:grid-cols-2 gap-3 text-xs pt-1">
                <input
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Support Team (e.g. IT Field Support)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
                <input
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  placeholder="Specialty (e.g. Printers & Networking)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </div>
            )}
          </form>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Employee ID</th>
                    <th className="py-3 px-4">Name &amp; Email</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.filter((e) => !pendingMemberIds.has(e.id)).map((e) => (
                    <tr key={e.id}>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">
                        {e.employee_id}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{e.full_name}</div>
                        <div className="text-slate-500">
                          {e.designation} · {e.email}
                        </div>
                        {e.phone && <div className="text-slate-500">{e.phone}</div>}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{e.department?.name}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            ROLE_META[e.role].badgeClass
                          }`}
                        >
                          {e.role === "manager"
                            ? e.department?.code === "IT" ? "IT Manager" : "Manager access blocked"
                            : ROLE_META[e.role].label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold ${
                            e.is_active ? "text-teal-700" : "text-slate-400"
                          }`}
                        >
                          {e.is_active ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="space-x-2 py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={resetBusy || e.id === currentUserId}
                          onClick={() => openReset(e)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          Reset password
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.adminToggleEmployeeActive(e.id, !e.is_active);
                            await loadAdminData();
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {e.is_active ? "Deactivate" : "Enable"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <dialog ref={resetDialog} aria-labelledby="reset-dialog-title"
            onCancel={(event) => { if (resetBusy) event.preventDefault(); }}
            onClose={() => { setResetEmployee(null); setResetPassword(""); setResetError(""); }}
            className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60">
            {resetEmployee && (
              <form onSubmit={handleResetPassword} className="space-y-3">
                <h2 id="reset-dialog-title" className="text-base font-bold">Reset password</h2>
                <p className="text-sm font-medium">{resetEmployee.full_name} · {resetEmployee.employee_id}</p>
                <p className="text-xs text-slate-600">Verify the employee’s identity before resetting their password.</p>
                <label className="grid gap-1.5 text-sm font-medium">
                  New password
                  <input type="password" autoComplete="new-password" autoFocus
                    minLength={8} maxLength={72} required readOnly={resetBusy} value={resetPassword}
                    onChange={(event) => setResetPassword(event.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm" />
                </label>
                {resetError && <p role="alert" className="text-xs text-rose-700">{resetError}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" disabled={resetBusy} onClick={() => resetDialog.current?.close()}
                    className="min-h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold">Cancel</button>
                  <button type="submit" disabled={resetBusy} className="min-h-11 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white disabled:opacity-60">
                    {resetBusy ? "Resetting…" : "Set password"}
                  </button>
                </div>
              </form>
            )}
          </dialog>
        </div>
      )}

      {tab === "departments" && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateDept}
            className="grid grid-cols-1 @min-[32rem]:grid-cols-2 @min-[48rem]:grid-cols-4 gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-xs"
          >
            <input
              required
              value={dCode}
              onChange={(e) => setDCode(e.target.value)}
              placeholder="Code (e.g. SEC)"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono uppercase"
            />
            <input
              required
              value={dName}
              onChange={(e) => setDName(e.target.value)}
              placeholder="Department Name"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
            <input
              value={dEmail}
              onChange={(e) => setDEmail(e.target.value)}
              placeholder="Escalation Email (optional)"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
            <button
              type="submit"
              className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700"
            >
              Add Department
            </button>
          </form>

          <div className="grid grid-cols-1 @min-[36rem]:grid-cols-2 @min-[56rem]:grid-cols-3 gap-3">
            {departments.map((d) => (
              <div
                key={d.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs text-xs space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-blue-700">{d.code}</span>
                  <span className="rounded bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">
                    Active
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900">{d.name}</div>
                <p className="text-slate-500">{d.description || "Operational support department"}</p>
                {d.escalation_email && (
                  <p className="font-mono text-[11px] text-slate-400">{d.escalation_email}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "categories" && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateCategory}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 text-xs"
          >
            <h3 className="font-bold uppercase tracking-wider text-slate-500">
              Add Configurable Complaint Category &amp; Auto-Routing Rule
            </h3>
            <div className="grid grid-cols-1 @min-[32rem]:grid-cols-2 @min-[48rem]:grid-cols-4 gap-3">
              <input
                required
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                placeholder="Category Name"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              />
              <select
                value={cDeptId}
                onChange={(e) => setCDeptId(Number(e.target.value))}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    Route to: {d.name}
                  </option>
                ))}
              </select>
              <input
                value={cTeam}
                onChange={(e) => setCTeam(e.target.value)}
                placeholder="Default Team (optional)"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              />
              <button
                type="submit"
                className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700"
              >
                Create Category
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={cSafety}
                onChange={(e) => setCSafety(e.target.checked)}
              />
              Display Critical Emergency Procedure Alert for High/Critical submissions
            </label>
          </form>

          <div className="grid grid-cols-1 @min-[44rem]:grid-cols-2 gap-3">
            {allCategories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-xs text-xs"
              >
                <div className="space-y-1 pr-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{cat.name}</span>
                    {cat.requires_safety_notice && (
                      <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                        Emergency Alert
                      </span>
                    )}
                  </div>
                  <div className="text-slate-500">
                    Routes to: <strong>{cat.default_department?.name || "Reporter Dept"}</strong> ·
                    Team: {cat.default_team_name || "General"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await api.adminUpdateCategory(cat.id, { is_active: !cat.is_active });
                    onMetadataChanged();
                    await loadAdminData();
                  }}
                  className={`shrink-0 rounded-lg border px-3 py-1.5 font-semibold ${
                    cat.is_active
                      ? "border-teal-200 bg-teal-50 text-teal-700"
                      : "border-slate-200 bg-slate-100 text-slate-500"
                  }`}
                >
                  {cat.is_active ? "Enabled" : "Disabled"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "sla" && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 text-xs text-slate-500">
            Configure target verification and resolution SLA deadlines per priority &amp; category.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="py-3 px-4">Scope / Category</th>
                  <th className="py-3 px-4">Priority</th>
                  <th className="py-3 px-4">Verify Within (hrs)</th>
                  <th className="py-3 px-4">Resolve Within (hrs)</th>
                  <th className="py-3 px-4 text-right">Update</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {slaRules.map((rule) => (
                  <SlaRow
                    key={rule.id}
                    rule={rule}
                    onSaved={async () => {
                      await loadAdminData();
                      flashSuccess("SLA deadline rule updated.");
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "audit" && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Complaint</th>
                  <th className="py-3 px-4">Transition</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-500">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-bold text-blue-700">{log.complaint_code}</div>
                      <div className="truncate max-w-[200px] text-slate-600">
                        {log.complaint_title}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-semibold text-slate-800">
                      {log.previous_status
                        ? `${STATUS_META[log.previous_status as keyof typeof STATUS_META]?.label || log.previous_status} → `
                        : ""}
                      {STATUS_META[log.new_status as keyof typeof STATUS_META]?.label ||
                        log.new_status}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {log.changed_by}{" "}
                      <span className="font-mono text-slate-400">({log.changed_by_id})</span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{log.comments || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function SlaRow({ rule, onSaved }: { rule: SlaRule; onSaved: () => void }) {
  const [verifyH, setVerifyH] = useState(rule.verify_within_hours);
  const [resolveH, setResolveH] = useState(rule.resolve_within_hours);
  const [saving, setSaving] = useState(false);

  return (
    <tr>
      <td className="py-2.5 px-4 font-semibold text-slate-800">
        {rule.category ? rule.category.name : "Global Default"}
      </td>
      <td className="py-2.5 px-4 uppercase font-mono font-semibold text-slate-700">
        {rule.priority}
      </td>
      <td className="py-2.5 px-4">
        <input
          type="number"
          step="0.5"
          min="0.5"
          value={verifyH}
          onChange={(e) => setVerifyH(Number(e.target.value))}
          className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono"
        />
      </td>
      <td className="py-2.5 px-4">
        <input
          type="number"
          step="0.5"
          min="1"
          value={resolveH}
          onChange={(e) => setResolveH(Number(e.target.value))}
          className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono"
        />
      </td>
      <td className="py-2.5 px-4 text-right">
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await api.adminUpdateSlaRule(rule.id, {
                verify_within_hours: verifyH,
                resolve_within_hours: resolveH,
                escalate_to_role: rule.escalate_to_role,
                is_active: true,
              });
              onSaved();
            } finally {
              setSaving(false);
            }
          }}
          className="rounded-lg bg-slate-900 px-3 py-1 font-semibold text-white hover:bg-slate-800"
        >
          {saving ? "..." : "Save"}
        </button>
      </td>
    </tr>
  );
}
