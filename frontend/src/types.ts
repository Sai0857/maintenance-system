export type UserRole = "employee" | "manager" | "technician" | "dept_head" | "admin";

export type Priority = "low" | "medium" | "high" | "critical";

export type ComplaintStatus =
  | "submitted"
  | "under_verification"
  | "approved"
  | "rejected"
  | "more_info_required"
  | "assigned"
  | "accepted"
  | "in_progress"
  | "on_hold"
  | "waiting_for_parts"
  | "resolved"
  | "not_resolved"
  | "employee_confirmation"
  | "closed"
  | "reopened";

export type PhotoType = "before" | "after" | "progress" | "info";

export interface Department {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  escalation_email?: string | null;
  is_active: boolean;
}

export interface ManagerProfile {
  id: number;
  managed_department_id?: number | null;
  escalation_level: number;
  can_approve_critical: boolean;
}

export interface TechnicianProfile {
  id: number;
  team_name: string;
  specialty: string;
  is_available: boolean;
  max_active_tasks: number;
}

export interface Employee {
  id: number;
  employee_id: string;
  full_name: string;
  email: string;
  phone?: string | null;
  department_id: number;
  department?: Department | null;
  designation: string;
  role: UserRole;
  is_active: boolean;
  manager_profile?: ManagerProfile | null;
  technician_profile?: TechnicianProfile | null;
  active_task_count?: number;
}

export interface PasswordResetRequest {
  employee: Employee;
  requested_at: string;
}

export interface Category {
  id: number;
  slug: string;
  name: string;
  description?: string | null;
  icon: string;
  default_department_id?: number | null;
  default_department?: Department | null;
  default_team_name?: string | null;
  requires_safety_notice: boolean;
  is_active: boolean;
  sort_order: number;
}

export interface SlaRule {
  id: number;
  category_id?: number | null;
  category?: Category | null;
  priority: Priority;
  verify_within_hours: number;
  resolve_within_hours: number;
  escalate_to_role: string;
  is_active: boolean;
}

export interface Asset {
  id: number;
  asset_code: string;
  qr_payload: string;
  name: string;
  category_id: number;
  category?: Category | null;
  building: string;
  floor: string;
  room: string;
  workstation?: string | null;
  serial_number?: string | null;
  status: string;
}

export type AssetRegistrationDetails = Pick<Asset,
  "asset_code" | "name" | "category_id" | "building" | "floor" | "room" |
  "workstation" | "serial_number"
>;

export interface AssetRegistrationRequest {
  id: number;
  details: AssetRegistrationDetails;
  requester: Employee;
  created_at: string;
}

export interface ComplaintPhoto {
  id: number;
  complaint_id: number;
  uploaded_by_pk: number;
  photo_type: PhotoType;
  file_name: string;
  original_name: string;
  mime_type: string;
  file_size_bytes: number;
  caption?: string | null;
  created_at: string;
  url: string;
}

export interface StatusHistoryItem {
  id: number;
  complaint_id: number;
  previous_status?: string | null;
  new_status: ComplaintStatus;
  changed_by_pk: number;
  changed_by?: Employee | null;
  comments?: string | null;
  created_at: string;
}

export interface AssignmentItem {
  id: number;
  complaint_id: number;
  technician_pk: number;
  technician?: Employee | null;
  assigned_by_pk: number;
  assigned_by?: Employee | null;
  team_name: string;
  notes?: string | null;
  is_active: boolean;
  assigned_at: string;
  accepted_at?: string | null;
  unassigned_at?: string | null;
}

export interface ComplaintComment {
  id: number;
  complaint_id: number;
  author_pk: number;
  author?: Employee | null;
  comment_type: string;
  is_internal: boolean;
  body: string;
  created_at: string;
}

export interface Feedback {
  id: number;
  complaint_id: number;
  employee_pk: number;
  rating: number;
  timeliness_rating?: number | null;
  quality_rating?: number | null;
  comments?: string | null;
  created_at: string;
}

export interface ComplaintSummary {
  id: number;
  complaint_code: string;
  title: string;
  description: string;
  priority: Priority;
  status: ComplaintStatus;
  location_building: string;
  location_floor: string;
  location_room: string;
  location_workstation?: string | null;
  location_notes?: string | null;
  reopened_count: number;
  is_escalated: boolean;
  escalated_at?: string | null;
  sla_verify_due_at?: string | null;
  sla_resolve_due_at?: string | null;
  created_at: string;
  updated_at: string;
  verified_at?: string | null;
  assigned_at?: string | null;
  accepted_at?: string | null;
  started_at?: string | null;
  resolved_at?: string | null;
  closed_at?: string | null;
  reporter?: Employee | null;
  reporter_department?: Department | null;
  target_department?: Department | null;
  category?: Category | null;
  asset?: Asset | null;
  assigned_technician?: Employee | null;
  assigned_team?: string | null;
  photo_count: number;
  is_overdue: boolean;
}

export interface ComplaintDetail extends ComplaintSummary {
  contact_email?: string | null;
  contact_phone?: string | null;
  approved_at?: string | null;
  gps_lat?: number | null;
  gps_lng?: number | null;
  rejection_reason?: string | null;
  resolution_notes?: string | null;
  parts_required?: string | null;
  verified_by?: Employee | null;
  photos: ComplaintPhoto[];
  assignments: AssignmentItem[];
  status_history: StatusHistoryItem[];
  comments: ComplaintComment[];
  feedback?: Feedback | null;
}

export interface NotificationItem {
  id: number;
  recipient_pk: number;
  complaint_id?: number | null;
  event_type: string;
  title: string;
  message: string;
  channel: string;
  delivery_status: string;
  is_read: boolean;
  created_at: string;
  read_at?: string | null;
}

export interface TriageSuggestion {
  suggested_category_id?: number | null;
  suggested_category_name?: string | null;
  suggested_priority: Priority;
  safety_alert: boolean;
  safety_message?: string | null;
  confidence_note: string;
}

export interface AnalyticsOverview {
  kpis: {
    total_complaints: number;
    open_complaints: number;
    pending_verification: number;
    in_progress: number;
    awaiting_confirmation: number;
    resolved_complaints?: number;
    closed_complaints: number;
    rejected_complaints: number;
    overdue_count: number;
    overdue_pct: number;
    escalated_count: number;
    reopened_count: number;
    reopened_rate_pct: number;
    avg_verify_hours?: number | null;
    avg_accept_hours?: number | null;
    avg_resolve_hours?: number | null;
    avg_satisfaction_rating?: number | null;
    feedback_count: number;
  };
  by_status: { status: string; count: number }[];
  by_priority: { priority: Priority; count: number; avg_resolve_hours?: number | null }[];
  by_category: {
    category: string;
    count: number;
    open: number;
    overdue: number;
    avg_resolve_hours?: number | null;
  }[];
  by_department: {
    department: string;
    total: number;
    open: number;
    overdue: number;
    closed: number;
  }[];
  daily_trend: { date: string; submitted: number; resolved: number }[];
  technician_leaderboard: {
    employee_id: string;
    full_name: string;
    team_name: string;
    assigned_total: number;
    active_tasks: number;
    resolved_tasks: number;
    avg_resolve_hours?: number | null;
    avg_rating?: number | null;
  }[];
  repeat_hotspots: {
    key: string;
    label: string;
    sub_location: string;
    category: string;
    count: number;
    open_count: number;
    latest_at: string;
  }[];
}

export interface AuditLogEntry {
  id: number;
  complaint_id: number;
  complaint_code: string;
  complaint_title: string;
  previous_status?: string | null;
  new_status: string;
  changed_by: string;
  changed_by_id: string;
  comments?: string | null;
  created_at: string;
}
