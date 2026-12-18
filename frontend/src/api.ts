import type {
  AnalyticsOverview,
  Asset,
  AssetRegistrationDetails,
  AssetRegistrationRequest,
  AuditLogEntry,
  Category,
  ComplaintComment,
  ComplaintDetail,
  ComplaintPhoto,
  ComplaintStatus,
  ComplaintSummary,
  Department,
  Employee,
  NotificationItem,
  PhotoType,
  PasswordResetRequest,
  Priority,
  SlaRule,
  TriageSuggestion,
  UserRole,
} from "./types";
import { downloadAndroidReport } from "./androidReportDownload";

const TOKEN_KEY = "ecmms_access_token";
let sessionRequests = new AbortController();
let sessionToken = getStoredToken();

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token === sessionToken && token === getStoredToken()) return;
  sessionRequests.abort();
  sessionRequests = new AbortController();
  sessionToken = token;
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function onSessionEnded(listener: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.storageArea !== localStorage || (event.key !== TOKEN_KEY && event.key !== null)) return;
    if (getStoredToken() === sessionToken) return;
    sessionRequests.abort();
    sessionRequests = new AbortController();
    sessionToken = null;
    listener();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener("ecmms-session-ended", listener);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener("ecmms-session-ended", listener);
  };
}

async function fetchResponse(path: string, options: RequestInit = {}): Promise<Response> {
  const token = getStoredToken() === sessionToken ? sessionToken : null;
  const headers = new Headers(options.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const signal = options.signal ?? sessionRequests.signal;
  let res: Response;
  try {
    res = await fetch(path, { ...options, headers, signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Couldn’t reach ECMMS. Check your connection and try again.");
  }
  if (!res.ok) {
    // A forbidden action does not invalidate an otherwise valid login.
    if (token && token === sessionToken && token === getStoredToken() &&
        (res.status === 401 || (path === "/api/auth/me" && res.status === 403))) {
      setStoredToken(null);
      window.dispatchEvent(new Event("ecmms-session-ended"));
    }
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        message = data.detail;
      } else if (Array.isArray(data?.detail)) {
        message = data.detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join("; ");
      }
    } catch {
      // ignore json error
    }
    throw new Error(message);
  }
  return res;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetchResponse(path, options);
  return response.json() as Promise<T>;
}

export const api = {
  complaintPhoto: async (fileName: string, signal: AbortSignal) => {
    const response = await fetchResponse(`/api/uploads/${encodeURIComponent(fileName)}`, {
      signal,
      cache: "no-store",
    });
    return response.blob();
  },
  login: (employee_id: string, password: string) =>
    request<{ access_token: string; token_type: string; user: Employee }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ employee_id, password }),
    }),

  me: (signal: AbortSignal) => request<Employee>("/api/auth/me", { signal }),

  authOptions: () => request<{
    departments: Pick<Department, "id" | "name">[];
    demo: { employee_id: string; password: string } | null;
  }>("/api/auth/options"),

  register: (payload: {
    employee_id: string; full_name: string; email: string; department_id: number; password: string;
  }) => request<{ message: string }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  }),

  forgotPassword: (employee_id: string, email: string) =>
    request<{ message: string }>("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ employee_id, email }),
    }),

  changePassword: (current_password: string, new_password: string) =>
    request<{ message: string; access_token: string }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),

  // Meta
  categories: (includeInactive = false) =>
    request<Category[]>(`/api/meta/categories?include_inactive=${includeInactive}`),
  complaintCategories: () => request<Category[]>("/api/meta/categories?for_complaints=true"),
  departments: () => request<Department[]>("/api/meta/departments"),
  technicians: () => request<Employee[]>("/api/meta/technicians"),
  assets: () => request<Asset[]>("/api/meta/assets"),
  assetRegistrationRequests: () => request<AssetRegistrationRequest[]>("/api/admin/asset-requests"),
  requestAssetRegistration: (payload: AssetRegistrationDetails) =>
    request<AssetRegistrationRequest>("/api/meta/asset-requests", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  claimComplaint: (id: number) =>
    request<ComplaintDetail>(`/api/complaints/${id}/claim`, { method: "POST" }),
  lookupAsset: (code: string) =>
    request<Asset>(`/api/meta/assets/lookup?code=${encodeURIComponent(code)}`),
  slaRules: () => request<SlaRule[]>("/api/meta/sla-rules"),

  // Complaints
  listComplaints: (params?: {
    status?: string;
    category_id?: number;
    priority?: string;
    department_id?: number;
    overdue_only?: boolean;
    mine_only?: boolean;
    search?: string;
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set("status", params.status);
    if (params?.category_id) sp.set("category_id", String(params.category_id));
    if (params?.priority) sp.set("priority", params.priority);
    if (params?.department_id) sp.set("department_id", String(params.department_id));
    if (params?.overdue_only) sp.set("overdue_only", "true");
    if (params?.mine_only) sp.set("mine_only", "true");
    if (params?.search) sp.set("search", params.search);
    if (params?.limit) sp.set("limit", String(params.limit));
    if (params?.offset) sp.set("offset", String(params.offset));
    const qs = sp.toString();
    return request<ComplaintSummary[]>(`/api/complaints${qs ? `?${qs}` : ""}`);
  },

  suggestTriage: (title: string, description: string) =>
    request<TriageSuggestion>("/api/complaints/suggest-triage", {
      method: "POST",
      body: JSON.stringify({ title, description }),
    }),

  createComplaint: (payload: {
    contact_email: string;
    contact_phone: string;
    category_id: number;
    title: string;
    description: string;
    priority: Priority;
    location_building: string;
    location_floor: string;
    location_room: string;
    location_workstation?: string;
    location_notes?: string;
    gps_lat?: number;
    gps_lng?: number;
    asset_id?: number;
  }) =>
    request<ComplaintDetail>("/api/complaints", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getComplaint: (id: number) => request<ComplaintDetail>(`/api/complaints/${id}`),

  uploadPhoto: (complaintId: number, file: File, photoType: PhotoType, caption?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("photo_type", photoType);
    if (caption) fd.append("caption", caption);
    return request<ComplaintPhoto>(`/api/complaints/${complaintId}/photos`, {
      method: "POST",
      body: fd,
    });
  },

  verifyComplaint: (
    complaintId: number,
    payload: {
      action: "start_review" | "approve" | "reject" | "request_info";
      priority?: Priority;
      target_department_id?: number;
      comments?: string;
      rejection_reason?: string;
    }
  ) =>
    request<ComplaintDetail>(`/api/complaints/${complaintId}/verify`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateComplaintPriority: (complaintId: number, priority: Priority) =>
    request<ComplaintDetail>(`/api/complaints/${complaintId}/priority`, {
      method: "PATCH",
      body: JSON.stringify({ priority }),
    }),

  respondInfo: (complaintId: number, message: string) =>
    request<ComplaintDetail>(`/api/complaints/${complaintId}/respond-info`, {
      method: "POST",
      body: JSON.stringify({ message }),
    }),

  assignComplaint: (
    complaintId: number,
    payload: {
      technician_pk: number;
      team_name?: string;
      notes?: string;
      priority?: Priority;
    }
  ) =>
    request<ComplaintDetail>(`/api/complaints/${complaintId}/assign`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateTechnicianStatus: (
    complaintId: number,
    payload: {
      status: ComplaintStatus;
      comments?: string;
      parts_required?: string;
      resolution_notes?: string;
    }
  ) =>
    request<ComplaintDetail>(`/api/complaints/${complaintId}/technician-status`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  raiseDispute: (complaintId: number, comments: string) =>
    request<ComplaintDetail>(`/api/complaints/${complaintId}/confirm`, {
      method: "POST",
      body: JSON.stringify({ confirmed: false, comments }),
    }),

  addComment: (
    complaintId: number,
    payload: { body: string; comment_type?: string; is_internal?: boolean }
  ) =>
    request<ComplaintComment>(`/api/complaints/${complaintId}/comments`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Notifications
  notifications: (unreadOnly = false) =>
    request<{ unread_count: number; items: NotificationItem[] }>(
      `/api/notifications?unread_only=${unreadOnly}`
    ),
  markRead: (id: number) =>
    request<NotificationItem>(`/api/notifications/${id}/read`, { method: "POST" }),
  markAllRead: () =>
    request<{ marked_read: number }>("/api/notifications/read-all", { method: "POST" }),
  runEscalations: () =>
    request<{ checked_at: string; newly_escalated_count: number; escalated_complaint_codes: string[] }>(
      "/api/notifications/escalate",
      { method: "POST" }
    ),

  // Analytics
  analyticsOverview: (params?: { department_id?: number; category_id?: number; days?: number }) => {
    const sp = new URLSearchParams();
    if (params?.department_id) sp.set("department_id", String(params.department_id));
    if (params?.category_id) sp.set("category_id", String(params.category_id));
    if (params?.days) sp.set("days", String(params.days));
    const qs = sp.toString();
    return request<AnalyticsOverview>(`/api/analytics/overview${qs ? `?${qs}` : ""}`);
  },

  downloadReport: async (
    format: "csv" | "xlsx",
    params?: { department_id?: number; category_id?: number; days?: number }
  ) => {
    const sp = new URLSearchParams({ format });
    if (params?.department_id) sp.set("department_id", String(params.department_id));
    if (params?.category_id) sp.set("category_id", String(params.category_id));
    if (params?.days) sp.set("days", String(params.days));
    const signal = sessionRequests.signal;
    const token = getStoredToken() === sessionToken ? sessionToken : null;
    if (token) {
      const androidDownload = downloadAndroidReport(sp.toString(), token, signal);
      if (androidDownload) return androidDownload;
    }
    const res = await fetchResponse(`/api/analytics/export?${sp.toString()}`, { signal });
    const blob = await res.blob();
    if (signal.aborted) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ecmms-report.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Admin
  adminEmployees: () => request<Employee[]>("/api/admin/employees"),
  adminEmployeeRequests: () => request<Employee[]>("/api/admin/employee-requests"),
  adminPasswordResetRequests: () => request<PasswordResetRequest[]>("/api/admin/password-reset-requests"),
  adminResetPassword: (employeeId: number, password: string) =>
    request<{ message: string }>(`/api/admin/employees/${employeeId}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  adminCreateEmployee: (payload: {
    employee_id: string;
    full_name: string;
    email: string;
    phone?: string;
    department_id: number;
    designation: string;
    role: UserRole;
    password: string;
    team_name?: string;
    specialty?: string;
  }) =>
    request<Employee>("/api/admin/employees", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  adminToggleEmployeeActive: (empPk: number, is_active: boolean) =>
    request<Employee>(`/api/admin/employees/${empPk}`, {
      method: "PATCH",
      body: JSON.stringify({ is_active }),
    }),
  adminCreateDepartment: (payload: {
    code: string;
    name: string;
    description?: string;
    escalation_email?: string;
  }) =>
    request<Department>("/api/admin/departments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  adminCreateCategory: (payload: {
    slug: string;
    name: string;
    description?: string;
    icon: string;
    default_department_id?: number;
    default_team_name?: string;
    requires_safety_notice: boolean;
    sort_order: number;
  }) =>
    request<Category>("/api/admin/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  adminUpdateCategory: (id: number, payload: Partial<Category>) =>
    request<Category>(`/api/admin/categories/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  adminUpdateSlaRule: (
    id: number,
    payload: {
      verify_within_hours: number;
      resolve_within_hours: number;
      escalate_to_role: string;
      is_active: boolean;
    }
  ) =>
    request<SlaRule>(`/api/admin/sla-rules/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  adminCreateAsset: (payload: AssetRegistrationDetails) =>
    request<Asset>("/api/admin/assets", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  adminAuditLogs: () => request<AuditLogEntry[]>("/api/admin/audit-logs"),
};
