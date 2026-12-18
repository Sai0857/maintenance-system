import type { Asset, Category, ComplaintStatus, ComplaintSummary, Employee, Priority, UserRole } from "./types";

export function isReportableAsset(asset: Asset, categories: Category[]) {
  return asset.category?.slug === "it_computer" || categories.some((category) => category.id === asset.category_id);
}

export function isDepartmentJob(complaint: ComplaintSummary, user: Employee): boolean {
  return user.role === "technician"
    && !complaint.assigned_technician
    && complaint.target_department?.id === user.department_id
    && ["approved", "reopened"].includes(complaint.status);
}

export const ROLE_META: Record<
  UserRole,
  { label: string; shortLabel: string; badgeClass: string; accent: string }
> = {
  employee: {
    label: "Employee",
    shortLabel: "Employee",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    accent: "text-blue-600",
  },
  manager: {
    label: "Manager",
    shortLabel: "Manager",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    accent: "text-indigo-600",
  },
  technician: {
    label: "Technical Support",
    shortLabel: "Technician",
    badgeClass: "bg-teal-50 text-teal-700 border-teal-200",
    accent: "text-teal-600",
  },
  dept_head: {
    label: "Department Head",
    shortLabel: "Dept Head",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    accent: "text-amber-700",
  },
  admin: {
    label: "Super Admin",
    shortLabel: "Admin",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    accent: "text-rose-600",
  },
};

export const STATUS_META: Record<
  ComplaintStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  submitted: {
    label: "Awaiting Approval",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    dotClass: "bg-blue-500",
  },
  under_verification: {
    label: "Under Review",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    dotClass: "bg-indigo-500",
  },
  approved: {
    label: "Approved for Support",
    badgeClass: "bg-cyan-50 text-cyan-800 border-cyan-200",
    dotClass: "bg-cyan-500",
  },
  rejected: {
    label: "Rejected",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-500",
  },
  more_info_required: {
    label: "More Info Required",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
  },
  assigned: {
    label: "Assigned",
    badgeClass: "bg-violet-50 text-violet-700 border-violet-200",
    dotClass: "bg-violet-500",
  },
  accepted: {
    label: "Accepted",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    dotClass: "bg-sky-500",
  },
  in_progress: {
    label: "In Progress",
    badgeClass: "bg-teal-50 text-teal-700 border-teal-200",
    dotClass: "bg-teal-500",
  },
  on_hold: {
    label: "On Hold",
    badgeClass: "bg-orange-50 text-orange-700 border-orange-200",
    dotClass: "bg-orange-500",
  },
  waiting_for_parts: {
    label: "Waiting for Parts",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-300",
    dotClass: "bg-amber-600",
  },
  resolved: {
    label: "Resolved",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500",
  },
  not_resolved: {
    label: "Cannot Be Resolved",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-500",
  },
  employee_confirmation: {
    label: "Employee Confirmation",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500",
  },
  closed: {
    label: "Closed",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
    dotClass: "bg-slate-500",
  },
  reopened: {
    label: "Disputed",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
    dotClass: "bg-red-500",
  },
};

export const PRIORITY_META: Record<
  Priority,
  { label: string; badgeClass: string; barColor: string }
> = {
  low: {
    label: "Low",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    barColor: "#64748B",
  },
  medium: {
    label: "Medium",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    barColor: "#2563EB",
  },
  high: {
    label: "High",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    barColor: "#D97706",
  },
  critical: {
    label: "Critical",
    badgeClass: "bg-red-50 text-red-700 border-red-200 font-semibold",
    barColor: "#DC2626",
  },
};

export function parseUtcDate(iso: string): Date {
  // Backend stores UTC naive datetimes; append Z if no timezone offset is present
  const normalized = /[Zz]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`;
  return new Date(normalized);
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = parseUtcDate(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return "";
  const d = parseUtcDate(iso);
  const diffMs = Date.now() - d.getTime();
  const mins = Math.round(diffMs / 60000);
  if (Math.abs(mins) < 1) return "just now";
  if (mins > 0 && mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs > 0 && hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days > 0 && days < 30) return `${days}d ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function complaintSla(c: ComplaintSummary) {
  if (["resolved", "employee_confirmation", "closed", "rejected", "not_resolved"].includes(c.status)) {
    const text = c.status === "not_resolved" ? "Returned to reporter"
      : c.status === "rejected" ? "Rejected" : "Completed";
    return { text, due: null };
  }
  const review = ["submitted", "under_verification", "more_info_required"].includes(c.status)
    && c.sla_verify_due_at && (!c.sla_resolve_due_at ||
      parseUtcDate(c.sla_verify_due_at) <= parseUtcDate(c.sla_resolve_due_at));
  const due = review ? c.sla_verify_due_at : c.sla_resolve_due_at;
  if (!due) return { text: "No SLA", due: null };
  return { text: `${review ? "Review" : "Resolution"} · ${formatSlaRemaining(due)}`, due };
}

function formatSlaRemaining(dueIso: string): string {
  const diffMs = parseUtcDate(dueIso).getTime() - Date.now();
  const absMins = Math.round(Math.abs(diffMs) / 60000);
  const hrs = Math.floor(absMins / 60);
  const mins = absMins % 60;
  const label = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  return diffMs < 0 ? `Overdue by ${label}` : `${label} left`;
}

/**
 * Downscales large mobile camera photos client-side before upload so slow
 * mobile networks transfer quickly while preserving clear inspection detail.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1600,
  quality = 0.85
): Promise<File> {
  if (!file.type.startsWith("image/") || file.size <= 450 * 1024) {
    return file;
  }
  try {
    const imgUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image decode failed"));
      el.src = imgUrl;
    }).finally(() => URL.revokeObjectURL(imgUrl));

    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) return file;
    const scale = Math.min(1, maxDimension / Math.max(w, h));
    if (scale === 1 && file.size <= 1.2 * 1024 * 1024) return file;

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const outType = file.type === "image/webp" ? "image/webp" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outType, quality)
    );
    if (!blob || blob.size >= file.size) return file;
    const ext = outType === "image/webp" ? "webp" : "jpg";
    const baseName = file.name.replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}.${ext}`, { type: outType });
  } catch {
    return file;
  }
}
