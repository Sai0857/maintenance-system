import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Building2,
  Camera,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  FilePlus2,
  Home,
  KeyRound,
  LogOut,
  MapPin,
  Monitor,
  MoreHorizontal,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Smartphone,
  User,
  Wrench,
} from "lucide-react";
import { api, getStoredToken, onSessionEnded, setStoredToken } from "./api";
import { ComplaintDetailModal } from "./components/ComplaintDetailModal";
import { LoginView } from "./components/LoginView";
import { ReportIssueView } from "./components/ReportIssueView";
import { CategoryIcon, PriorityBadge, StatusBadge } from "./components/StatusPipeline";
import { ThemeSwitch } from "./components/ThemeSwitch";
import { handleWorkspaceBack, openSection, useBackAction } from "./workspaceBack";
import { useSwipeRefresh } from "./useSwipeRefresh";

const AdminConsoleView = lazy(() =>
  import("./components/AdminConsoleView").then((m) => ({ default: m.AdminConsoleView }))
);
const AnalyticsView = lazy(() =>
  import("./components/AnalyticsView").then((m) => ({ default: m.AnalyticsView }))
);
const AssetsQrView = lazy(() =>
  import("./components/AssetsQrView").then((m) => ({ default: m.AssetsQrView }))
);
import type {
  Asset,
  Category,
  ComplaintSummary,
  Department,
  Employee,
  NotificationItem,
} from "./types";
import {
  formatRelativeTime,
  complaintSla,
  isDepartmentJob,
  ROLE_META,
} from "./utils";

type NavSection =
  | "home"
  | "report"
  | "tickets"
  | "analytics"
  | "assets"
  | "admin"
  | "alerts"
  | "profile"
  | "more";

const PAGE_SIZE = 100;

async function loadComplaints(limit: number) {
  // Fetch one extra item to distinguish a full last page from more history.
  const rows = new Map<number, ComplaintSummary>();
  const token = getStoredToken();
  for (let offset = 0; offset <= limit;) {
    const size = Math.min(500, limit + 1 - offset);
    const page = await api.listComplaints({ limit: size, offset });
    if (getStoredToken() !== token) throw new Error("Session changed.");
    for (const item of page) rows.set(item.id, item);
    if (page.length < size) break;
    offset += size;
  }
  return { items: Array.from(rows.values()).slice(0, limit), hasMore: rows.size > limit };
}

const statusGroups = {
  awaiting: ["submitted", "under_verification"],
  active: ["assigned", "accepted", "in_progress", "on_hold", "waiting_for_parts"],
  completed: ["resolved", "employee_confirmation", "closed"],
};

function matchesStatus(c: ComplaintSummary, group: string, user: Employee) {
  if (group === "available") return isDepartmentJob(c, user);
  if (group === "active" || group === "awaiting" || group === "completed") {
    return statusGroups[group].includes(c.status);
  }
  return !group || group.split(",").includes(c.status);
}

export default function App() {
  const [user, setUser] = useState<Employee | null>(null);
  const [startup, setStartup] = useState<"checking" | "ready" | "unavailable">("checking");

  const signOut = () => {
    setStoredToken(null);
    setUser(null);
    setStartup("ready");
  };

  useEffect(() => onSessionEnded(() => {
    setUser(null);
    setStartup("ready");
  }), []);

  useEffect(() => {
    if (startup !== "checking") return;
    const token = getStoredToken();
    if (!token) {
      setStartup("ready");
      return;
    }
    let disposed = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    api.me(controller.signal)
      .then((me) => {
        if (token !== getStoredToken() || controller.signal.aborted) return;
        setUser(me);
        setStartup("ready");
      })
      .catch(() => {
        if (token === getStoredToken() && !disposed) setStartup("unavailable");
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [startup]);

  if (startup === "unavailable") {
    return (
      <main className="grid min-h-dvh place-items-center bg-slate-100 p-4">
        <section role="alert" className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">Couldn’t reconnect to ECMMS</h1>
          <p className="mt-2 text-sm text-slate-600">Check your connection and retry to resume your session.</p>
          <div className="mt-5 flex gap-3 text-sm font-semibold">
            <button className="min-h-11 rounded-xl bg-blue-600 px-5 text-white" onClick={() => setStartup("checking")}>Retry</button>
            <button className="min-h-11 rounded-xl border border-slate-200 px-5 text-slate-700" onClick={signOut}>Sign out</button>
          </div>
        </section>
      </main>
    );
  }
  if (startup === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs font-medium text-slate-500">
        Initializing ECMMS workspace...
      </div>
    );
  }
  if (!user) {
    return <LoginView onLoginSuccess={(token, loggedInUser) => {
      setStoredToken(token);
      setUser(loggedInUser);
    }} />;
  }
  return <Workspace key={user.id} user={user} onLogout={signOut} />;
}

function Workspace({ user, onLogout }: { user: Employee; onLogout: () => void }) {
  const homeSection = user.role === "dept_head" ? "analytics" : "home";
  const [trail, setTrail] = useState<NavSection[]>([homeSection]);
  const section = trail[trail.length - 1];
  const setSection = (next: NavSection) => setTrail((previous) => openSection(previous, next));
  const goBack = () => setTrail((previous) => previous.length > 1 ? previous.slice(0, -1) : previous);
  const [mobilePreview, setMobilePreview] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [complaintCategories, setComplaintCategories] = useState<Category[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [technicians, setTechnicians] = useState<Employee[]>([]);
  const [complaints, setComplaints] = useState<ComplaintSummary[]>([]);
  const [moreComplaints, setMoreComplaints] = useState(false);
  const complaintLimit = useRef(PAGE_SIZE);
  const [inbox, setInbox] = useState<{ items: NotificationItem[]; unread_count: number }>({
    items: [], unread_count: 0,
  });
  const { items: notifications, unread_count: unreadCount } = inbox;
  const inboxRevision = useRef(0);
  const [memberRequests, setMemberRequests] = useState<Employee[]>([]);
  const [memberRequestsError, setMemberRequestsError] = useState("");
  const [dismissedJobAlerts, setDismissedJobAlerts] = useState<number[]>([]);
  const [checkingSla, setCheckingSla] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);

  // Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<number>(0);
  const [priorityFilter, setPriorityFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);

  const [selectedComplaintId, setSelectedComplaintId] = useState<number | null>(null);
  const [preselectedAsset, setPreselectedAsset] = useState<Asset | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [assetRefresh, setAssetRefresh] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadingToken = useRef<string | null>(null);
  const workspaceRevision = useRef(0);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);
  useBackAction(trail.length > 1, goBack);
  useBackAction(notifPopoverOpen, () => setNotifPopoverOpen(false), 10);

  const contentRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
    setNotifPopoverOpen(false);
  }, [section]);

  // Change password state
  const [currentPwd, setCurrentPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [pwdMsg, setPwdMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshMemberRequests = useCallback(async () => {
    const token = getStoredToken();
    try {
      const requests = await api.adminEmployeeRequests();
      if (token !== getStoredToken()) return;
      setMemberRequests(requests);
      setMemberRequestsError("");
    } catch (err) {
      if (token !== getStoredToken()) return;
      setMemberRequestsError(err instanceof Error ? err.message : "The request failed.");
    }
  }, []);

  const loadWorkspaceData = useCallback((activeUser: Employee, limit = complaintLimit.current): Promise<void> => {
    const token = getStoredToken();
    if (!token) return Promise.resolve();
    const revision = ++workspaceRevision.current;
    const inboxAtStart = inboxRevision.current;
    setRefreshing(true);
    setLoadError(null);
    const techniciansRequest = activeUser.role === "admin"
      ? api.technicians().then((values) => ({ values })).catch((error: unknown) => ({ error }))
      : Promise.resolve({ values: [] as Employee[] });
    const request = Promise.all([
      api.categories(),
      api.complaintCategories(),
      api.departments(),
      api.assets(),
      api.notifications(),
      loadComplaints(limit),
      techniciansRequest,
    ]).then(([cats, complaintCats, depts, asts, notifRes, list, techs]) => {
      if (token !== getStoredToken() || revision !== workspaceRevision.current) return;
      setCategories(cats);
      setComplaintCategories(complaintCats);
      setDepartments(depts);
      setAssets(asts);
      if (inboxAtStart === inboxRevision.current) setInbox(notifRes);
      complaintLimit.current = limit;
      setComplaints(list.items);
      setMoreComplaints(list.hasMore);
      if ("values" in techs) setTechnicians(techs.values);
      else setLoadError(techs.error instanceof Error ? techs.error.message : "Failed to refresh technicians.");
    }).catch((error: unknown) => {
      if (token !== getStoredToken() || revision !== workspaceRevision.current) return;
      setLoadError(error instanceof Error ? error.message : "Failed to refresh workspace data.");
    }).finally(() => {
      if (revision === workspaceRevision.current) {
        loadingToken.current = null;
        setRefreshing(false);
      }
    });
    loadingToken.current = token;
    return request;
  }, []);

  const refreshable = section === "home" || section === "tickets" || section === "alerts" || section === "assets";
  const refreshList = () => {
    if (loadingToken.current || !getStoredToken()) return;
    if (section === "assets" && user.role === "admin") setAssetRefresh((revision) => revision + 1);
    void loadWorkspaceData(user);
  };
  const swipeRefresh = useSwipeRefresh(section, refreshable, refreshing, refreshList);

  useEffect(() => {
    if (loadingToken.current !== getStoredToken()) void loadWorkspaceData(user);
  }, [user, loadWorkspaceData]);

  useEffect(() => {
    if (user?.role !== "admin") return;
    void refreshMemberRequests();
  }, [user, refreshMemberRequests]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let polling = false;
    const refreshUpdates = () => {
      if (document.visibilityState !== "visible" || polling || loadingToken.current) return;
      const revision = workspaceRevision.current;
      const inboxAtStart = inboxRevision.current;
      polling = true;
      Promise.all([
        loadComplaints(complaintLimit.current),
        api.notifications(),
        user.role === "admin" ? refreshMemberRequests() : Promise.resolve(),
      ]).then(([list, notifications]) => {
        if (!active || revision !== workspaceRevision.current) return;
        setComplaints(list.items);
        setMoreComplaints(list.hasMore);
        if (inboxAtStart === inboxRevision.current) setInbox(notifications);
      }).catch(() => {
        // Keep the last successful response visible during a temporary connection failure.
      }).finally(() => { polling = false; });
    };
    const interval = setInterval(refreshUpdates, user.role === "technician" ? 5000 : 15000);
    document.addEventListener("visibilitychange", refreshUpdates);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshUpdates);
    };
  }, [user, refreshMemberRequests]);

  useEffect(() => {
    if (!notifPopoverOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifPopoverOpen(false);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [notifPopoverOpen]);

  const clearFilters = (status = "", overdue = false) => {
    setStatusFilter(status);
    setOverdueOnly(overdue);
    setCategoryFilter(0);
    setPriorityFilter("");
    setSearchTerm("");
  };

  const openTickets = (status = "", overdue = false) => {
    clearFilters(status, overdue);
    setSection("tickets");
  };

  const filteredComplaints = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return complaints.filter((c) => {
      if (!matchesStatus(c, statusFilter, user)) return false;
      if (categoryFilter && c.category?.id !== categoryFilter) return false;
      if (priorityFilter && c.priority !== priorityFilter) return false;
      if (overdueOnly && !c.is_overdue) return false;
      if (!query) return true;
      return [
        c.complaint_code, c.title, c.description, c.location_building, c.location_floor,
        c.location_room, c.location_workstation, c.reporter?.full_name, c.category?.name,
        c.assigned_technician?.full_name, c.asset?.asset_code, c.asset?.name, c.asset?.serial_number,
      ].some((value) => value?.toLowerCase().includes(query));
    });
  }, [complaints, user, statusFilter, categoryFilter, priorityFilter, overdueOnly, searchTerm]);

  const stats = useMemo(() => {
    const count = (group: string) => complaints.filter((c) => matchesStatus(c, group, user)).length;
    return {
      total: complaints.length,
      awaitingApproval: count("awaiting"),
      inProgress: count("active"),
      completed: count("completed"),
      available: user.role === "technician" ? count("available") : 0,
      overdue: complaints.filter((c) => c.is_overdue).length,
      waiting: count("more_info_required"),
    };
  }, [complaints, user]);

  const roleMeta = ROLE_META[user.role];
  const canViewAnalytics = ["manager", "dept_head", "admin"].includes(user.role);
  const canViewAdmin = user.role === "admin";
  const managerReadOnly = user.role === "manager";
  const jobAlert = user.role === "technician" ? notifications.find((item) =>
    item.event_type === "new_complaint" && !item.is_read && !dismissedJobAlerts.includes(item.id)
    && complaints.some((complaint) => complaint.id === item.complaint_id && isDepartmentJob(complaint, user))
  ) : undefined;
  const dismissJobAlert = (alert: NotificationItem) => {
    setDismissedJobAlerts((ids) => [...ids, alert.id]);
    void markNotificationRead(alert);
  };
  const memberRequestBadge = user.role === "admin" && memberRequests.length > 0 && (
    <span aria-label={`${memberRequests.length} new member requests`}
      className="ml-auto rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
      {memberRequests.length}
    </span>
  );

  async function markNotificationRead(item: NotificationItem) {
    if (item.is_read) return;
    try {
      const updated = await api.markRead(item.id);
      inboxRevision.current++;
      setInbox((current) => {
        if (!current.items.some((n) => n.id === item.id && !n.is_read)) return current;
        return {
          items: current.items.map((n) => n.id === item.id ? updated : n),
          unread_count: Math.max(0, current.unread_count - 1),
        };
      });
    } catch {
      setToast("Couldn’t mark the notification as read. Please try again.");
    }
  }

  const openNotification = (item: NotificationItem) => {
    setNotifPopoverOpen(false);
    void markNotificationRead(item);
    if (item.complaint_id) setSelectedComplaintId(item.complaint_id);
    if (item.event_type === "asset_registration_requested") setSection("assets");
    if (item.event_type === "account_registration_requested" || item.event_type === "password_reset_requested") {
      setSection("admin");
    }
  };

  const markAllRead = async () => {
    setMarkingAll(true);
    try {
      await api.markAllRead();
      inboxRevision.current++;
      setInbox((current) => ({
        items: current.items.map((item) => ({ ...item, is_read: true })),
        unread_count: 0,
      }));
    } catch {
      setToast("Couldn’t mark all notifications as read. Please try again.");
    } finally {
      setMarkingAll(false);
    }
  };

  const handleRunEscalation = async () => {
    setCheckingSla(true);
    try {
      const res = await api.runEscalations();
      await loadWorkspaceData(user);
      setToast(res.newly_escalated_count
        ? `Escalated ${res.newly_escalated_count} overdue complaint(s): ${res.escalated_complaint_codes.join(", ")}`
        : "SLA check completed — no new overdue escalations.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Couldn’t check deadlines. Please try again.");
    } finally {
      setCheckingSla(false);
    }
  };

  const navItems: { id: NavSection; label: string; icon: React.ElementType; show: boolean }[] = [
    { id: "home", label: "Dashboard", icon: Home, show: true },
    { id: "report", label: "Report Issue", icon: FilePlus2, show: !managerReadOnly },
    {
      id: "tickets",
      label: user.role === "technician" ? "Jobs" : user.role === "employee" ? "My Complaints" : "Complaints",
      icon: ClipboardList,
      show: true,
    },
    { id: "assets", label: "QR Assets", icon: QrCode, show: !managerReadOnly },
    { id: "analytics", label: "Analytics & Reports", icon: BarChart3, show: canViewAnalytics },
    { id: "admin", label: "Admin Console", icon: Settings, show: canViewAdmin },
  ];

  const renderComplaintsList = (items: ComplaintSummary[]) => {
    if (items.length === 0) {
      return (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
          No complaints match the current filter criteria.
        </div>
      );
    }
    return (
      <div className="space-y-2.5">
        {items.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setSelectedComplaintId(c.id)}
            className="w-full wrap-anywhere text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-xs hover:border-blue-400 hover:shadow-sm transition-all"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-blue-700">
                  {c.complaint_code}
                </span>
                <StatusBadge status={c.status} />
                {isDepartmentJob(c, user) && (
                  <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                    Available to accept
                  </span>
                )}
                <PriorityBadge priority={c.priority} />
                {c.is_escalated && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700 border border-red-200">
                    <ShieldAlert className="h-3 w-3" />
                    Escalated
                  </span>
                )}
                {c.is_overdue && !c.is_escalated && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-200">
                    Overdue
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-400">
                {formatRelativeTime(c.created_at)}
              </span>
            </div>

            <h3 className="mt-2 wrap-anywhere text-sm font-bold text-slate-900">{c.title}</h3>
            <p className="mt-1 line-clamp-1 text-xs text-slate-500">{c.description}</p>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                  <CategoryIcon icon={c.category?.icon} className="h-3.5 w-3.5 text-slate-500" />
                  {c.category?.name}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  {c.location_building} · {c.location_room}
                </span>
                {c.photo_count > 0 && (
                  <span className="inline-flex items-center gap-1 text-blue-600 font-medium">
                    <Camera className="h-3.5 w-3.5" />
                    {c.photo_count}
                  </span>
                )}
              </div>

              <div className="flex min-w-0 flex-wrap items-center gap-3">
                {c.assigned_technician && (
                  <span className="inline-flex min-w-0 items-center gap-1 wrap-anywhere text-teal-700 font-medium">
                    <Wrench className="h-3 w-3 shrink-0" />
                    {c.assigned_technician.full_name}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 font-mono ${
                    c.is_overdue ? "text-rose-600 font-semibold" : "text-slate-400"
                  }`}
                >
                  <Clock className="h-3 w-3" />
                  {complaintSla(c).text}
                </span>
              </div>
            </div>
          </button>
        ))}
      </div>
    );
  };

  const renderMainContent = () => {
    if (section === "more") {
      return (
        <nav aria-label="More workspace pages" className="mx-auto max-w-xl space-y-2">
          {[...navItems.slice(3), { id: "profile" as const, label: "Profile", icon: User, show: true }]
            .filter((item) => item.show)
            .map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" onClick={() => setSection(id)}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 text-left text-sm font-semibold text-slate-800 hover:bg-blue-50">
                <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-blue-700" />
                {label}
                {id === "admin" && memberRequestBadge}
              </button>
            ))}
        </nav>
      );
    }
    if (section === "report" && !managerReadOnly) {
      return (
        <ReportIssueView
          currentUser={user}
          categories={complaintCategories}
          assets={assets}
          preselectedAsset={preselectedAsset}
          onClearPreselectedAsset={() => setPreselectedAsset(null)}
          onSubmitted={() => loadWorkspaceData(user)}
          onBack={goBack}
          onOpenComplaint={(id) => {
            setSelectedComplaintId(id);
            setTrail((previous) => openSection(previous.slice(0, -1), "tickets"));
          }}
        />
      );
    }

    if (section === "analytics" && canViewAnalytics) {
      return (
        <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500">Loading Analytics...</div>}>
          <AnalyticsView departments={departments} categories={categories} />
        </Suspense>
      );
    }

    if (section === "assets" && !managerReadOnly) {
      return (
        <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500">Loading QR Registry...</div>}>
          <AssetsQrView
            currentUser={user}
            assets={assets}
            categories={categories}
            complaintCategories={complaintCategories}
            refreshVersion={assetRefresh}
            onAssetCreated={() => loadWorkspaceData(user)}
            onReportForAsset={(asset) => {
              setPreselectedAsset(asset);
              setSection("report");
            }}
          />
        </Suspense>
      );
    }

    if (section === "admin" && canViewAdmin) {
      return (
        <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500">Loading Admin Console...</div>}>
          <AdminConsoleView
            currentUserId={user.id}
            departments={departments}
            categories={categories}
            memberRequests={memberRequests}
            memberRequestsError={memberRequestsError}
            onRefreshMemberRequests={refreshMemberRequests}
            onMetadataChanged={() => loadWorkspaceData(user)}
          />
        </Suspense>
      );
    }

    if (section === "alerts") {
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Notifications</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead} disabled={markingAll}
                className="text-xs font-semibold text-blue-600"
              >
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
              No notifications yet.
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => openNotification(n)}
                className={`w-full text-left rounded-2xl border p-4 text-xs transition-colors ${
                  n.is_read
                    ? "border-slate-200 bg-white text-slate-600"
                    : "border-blue-200 bg-blue-50/70 text-slate-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{n.title}</span>
                  <span className="text-[10px] text-slate-400">
                    {formatRelativeTime(n.created_at)}
                  </span>
                </div>
                <p className="mt-1">{n.message}</p>
              </button>
            ))
          )}
        </div>
      );
    }

    if (section === "profile") {
      return (
        <div className="mx-auto max-w-md space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-lg font-bold text-white">
                {user.full_name.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">{user.full_name}</h2>
                <p className="font-mono text-xs text-slate-500">{user.employee_id}</p>
              </div>
            </div>
            <div className="space-y-2 border-t border-slate-100 pt-3 text-xs [&>div]:gap-3 [&>div>span:last-child]:min-w-0 [&>div>span:last-child]:wrap-anywhere [&>div>span:last-child]:text-right">
              <div className="flex justify-between">
                <span className="text-slate-500">Role</span>
                <span className="font-semibold text-slate-900">{roleMeta.label}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Department</span>
                <span className="font-semibold text-slate-900">{user.department?.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Designation</span>
                <span className="font-semibold text-slate-900">{user.designation}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Email</span>
                <span className="font-semibold text-slate-900">{user.email}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPwdMsg(null);
              setPwdBusy(true);
              try {
                const res = await api.changePassword(currentPwd, newPwd);
                setStoredToken(res.access_token);
                setCurrentPwd("");
                setNewPwd("");
                setPwdMsg({ type: "ok", text: res.message });
              } catch (err) {
                setPwdMsg({
                  type: "err",
                  text: err instanceof Error ? err.message : "Failed to update password.",
                });
              } finally {
                setPwdBusy(false);
              }
            }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
              <KeyRound className="h-4 w-4 text-blue-600" />
              Change Account Password
            </div>
            {pwdMsg && (
              <div
                className={`rounded-xl px-3 py-2 text-xs font-medium ${
                  pwdMsg.type === "ok"
                    ? "border border-teal-200 bg-teal-50 text-teal-800"
                    : "border border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {pwdMsg.text}
              </div>
            )}
            <input
              type="password"
              required
              minLength={4}
              value={currentPwd}
              onChange={(e) => setCurrentPwd(e.target.value)}
              placeholder="Current password"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
            />
            <input
              type="password"
              required
              minLength={6}
              maxLength={72}
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder="New password (min 6 characters)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={pwdBusy}
              className="w-full rounded-xl bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {pwdBusy ? "Updating..." : "Update Password"}
            </button>
          </form>
        </div>
      );
    }

    // Home or Tickets View
    return (
      <div className="space-y-5">
        {section === "home" && (
          <>
            {/* Welcome & Quick Action Banner */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 p-5 text-white shadow-md">
              <div>
                <div className="flex items-center gap-2 text-xs text-blue-300">
                  <span className="font-mono font-semibold">{user.employee_id}</span>
                  <span>·</span>
                  <span>{user.department?.name}</span>
                </div>
                <h1 className="mt-1 text-xl font-extrabold">
                  Welcome back, {user.full_name.split(" ")[0]}
                </h1>
                <p className="mt-0.5 text-xs text-slate-300">
                  {user.role === "employee"
                    ? "Report workplace issues with photos or QR codes and track repairs in real time."
                    : user.role === "manager"
                    ? "Review new complaints and approve them for technical support."
                    : user.role === "technician"
                    ? "Accept jobs from your department queue and update repair progress."
                    : "Monitor organizational SLAs, overdue escalations, and operational compliance."}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {!managerReadOnly && <button
                  type="button"
                  onClick={() => setSection("report")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-500"
                >
                  <Plus className="h-4 w-4" />
                  Report Workplace Issue
                </button>}
                {canViewAnalytics && !managerReadOnly && (
                  <button
                    type="button"
                    onClick={handleRunEscalation}
                    disabled={checkingSla}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/20"
                  >
                    <ShieldAlert className="h-4 w-4 text-amber-300" />
                    {checkingSla ? "Checking deadlines…" : "Check SLA Escalations"}
                  </button>
                )}
              </div>
            </div>

            {/* Action-Needed Callout for Employee */}
            {user.role === "employee" && stats.waiting > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                  <span>
                    More details needed for <strong>{stats.waiting}</strong> {stats.waiting === 1 ? "complaint" : "complaints"}.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openTickets("more_info_required")}
                  className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                >
                  Review Now
                </button>
              </div>
            )}

            {moreComplaints && (
              <p className="text-xs font-medium text-slate-600">
                Counts and filters cover the latest {complaints.length} complaints. Load older complaints below to include them.
              </p>
            )}

            {/* Role KPI Strip */}
            <div className="grid grid-cols-2 gap-3 @min-[36rem]:grid-cols-4">
              {user.role === "employee" ? (
                <>
                  <StatCard label="Total Submitted" value={stats.total} tone="blue" onClick={() => openTickets()} />
                  <StatCard label="Awaiting Approval" value={stats.awaitingApproval} tone="amber" onClick={() => openTickets("awaiting")} />
                  <StatCard label="In Progress" value={stats.inProgress} tone="teal" onClick={() => openTickets("active")} />
                  <StatCard label="Resolved / Closed" value={stats.completed} tone="slate" onClick={() => openTickets("completed")} />
                </>
              ) : user.role === "technician" ? (
                <>
                  <StatCard label="Available in Your Department" value={stats.available} tone="blue" onClick={() => openTickets("available")} />
                  <StatCard label="Active Tasks" value={stats.inProgress} tone="teal" onClick={() => openTickets("active")} />
                  <StatCard label="Overdue SLA" value={stats.overdue} tone="rose" onClick={() => openTickets("", true)} />
                  <StatCard label="Completed" value={stats.completed} tone="slate" onClick={() => openTickets("completed")} />
                </>
              ) : (
                <>
                  <StatCard label="Awaiting Approval" value={stats.awaitingApproval} tone="amber" onClick={() => openTickets("awaiting")} />
                  <StatCard label="Waiting for Details" value={stats.waiting} tone="blue" onClick={() => openTickets("more_info_required")} />
                  <StatCard label="In Progress" value={stats.inProgress} tone="teal" onClick={() => openTickets("active")} />
                  <StatCard label="SLA Overdue" value={stats.overdue} tone="rose" onClick={() => openTickets("", true)} />
                </>
              )}
            </div>
          </>
        )}

        {/* Filter Bar */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-3">
          <div className="grid grid-cols-2 items-center gap-2.5 @min-[42rem]:flex @min-[42rem]:flex-wrap">
            <div className="relative col-span-2 min-w-0 @min-[42rem]:flex-1 @min-[42rem]:basis-52">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search ID, issue, asset or location"
                aria-label="Search complaints"
                className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2 text-sm font-medium"
            >
              <option value="">All Statuses</option>
              <option value="awaiting">Awaiting Approval</option>
              {user.role === "technician" && <option value="available">Department Queue</option>}
              <option value="approved">Approved for Support</option>
              <option value="reopened">Disputed</option>
              <option value="more_info_required">Waiting for Details</option>
              <option value="active">In Progress (incl. holds)</option>
              <option value="assigned,accepted,in_progress">Active Execution</option>
              <option value="on_hold,waiting_for_parts">On Hold / Waiting Parts</option>
              <option value="resolved,employee_confirmation">Resolved</option>
              <option value="completed">Completed</option>
              <option value="not_resolved">Cannot Be Resolved</option>
              <option value="closed">Closed</option>
              <option value="rejected">Rejected</option>
            </select>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(Number(e.target.value))}
              className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2 text-sm font-medium"
            >
              <option value={0}>All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2 text-sm font-medium"
            >
              <option value="">All Priorities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={overdueOnly}
                onChange={(e) => setOverdueOnly(e.target.checked)}
              />
              Overdue Only
            </label>

            {(statusFilter || categoryFilter || priorityFilter || overdueOnly || searchTerm) && (
              <button
                type="button"
                onClick={() => clearFilters()}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 px-2"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 px-1">
          <span aria-live="polite">
            Showing <strong>{filteredComplaints.length}</strong> of {complaints.length} {moreComplaints ? "loaded complaints" : "complaints"}
          </span>
          <button
            type="button"
            onClick={refreshList}
            disabled={refreshing}
            className="inline-flex min-h-11 items-center gap-1 font-medium text-slate-600 hover:text-blue-600"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {(moreComplaints || complaintLimit.current > PAGE_SIZE) && (
          <div className="flex flex-wrap gap-2 text-xs font-semibold text-blue-700">
            {moreComplaints && <button type="button" disabled={refreshing}
              onClick={() => loadWorkspaceData(user, complaintLimit.current + PAGE_SIZE)}
              className="min-h-11 rounded-xl border border-blue-200 bg-blue-50 px-3 disabled:opacity-50">
              Load older complaints
            </button>}
            {complaintLimit.current > PAGE_SIZE && <button type="button" disabled={refreshing}
              onClick={() => loadWorkspaceData(user, PAGE_SIZE)}
              className="min-h-11 rounded-xl px-3 hover:bg-blue-50 disabled:opacity-50">
              Latest {PAGE_SIZE} only
            </button>}
          </div>
        )}

        {user.role === "technician" ? (
          <>
            <section className="space-y-2" aria-label="Department queue">
              <h2 className="text-sm font-bold text-slate-900">Department Queue</h2>
              {renderComplaintsList(filteredComplaints.filter((c) => isDepartmentJob(c, user)))}
            </section>
            {statusFilter !== "available" && <section className="space-y-2" aria-label="My jobs and reports">
              <h2 className="text-sm font-bold text-slate-900">My Jobs and Reports</h2>
              {renderComplaintsList(filteredComplaints.filter((c) => !isDepartmentJob(c, user)))}
            </section>}
          </>
        ) : renderComplaintsList(filteredComplaints)}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <div
        className={
          mobilePreview
            ? "workspace-shell phone-preview relative mx-auto flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-slate-50 lg:my-4 lg:h-[calc(100dvh-2rem)] lg:rounded-[2.2rem] lg:border-[8px] lg:border-slate-900 lg:shadow-2xl"
            : "workspace-shell flex h-dvh flex-col lg:h-auto lg:min-h-dvh lg:flex-row"
        }
      >
      {jobAlert && !selectedComplaintId && (
        <aside role="status" className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-40 ml-auto max-w-sm rounded-2xl border border-sky-300 bg-white p-4 shadow-xl lg:right-5">
          <div className="flex items-start gap-3">
            <Bell className="mt-0.5 h-5 w-5 shrink-0 text-sky-700" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900">New approved complaint</p>
              <p className="mt-1 break-words text-xs text-slate-700">{jobAlert.message}</p>
            </div>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600"
              onClick={() => dismissJobAlert(jobAlert)}>Dismiss</button>
            <button type="button" className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white"
              onClick={() => {
                dismissJobAlert(jobAlert);
                setSelectedComplaintId(jobAlert.complaint_id ?? null);
              }}>View Job</button>
          </div>
        </aside>
      )}
      {/* Toast Banner */}
      {toast && (
        <div role="status" className={`fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 mx-auto w-fit max-w-[calc(100%-1.5rem)] wrap-anywhere rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl ${mobilePreview ? "" : "lg:bottom-6"}`}>
          {toast}
        </div>
      )}

        {/* Desktop Sidebar (hidden in mobile viewport or mobilePreview) */}
        {!mobilePreview && (
          <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white no-print">
            <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold tracking-tight text-slate-900">ECMMS</div>
                <div className="text-[10px] font-medium text-slate-400">
                  Workplace Maintenance
                </div>
              </div>
            </div>

            <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
              {navItems
                .filter((item) => item.show)
                .map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSection(item.id)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-blue-50 text-blue-700"
                          : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${active ? "text-blue-600" : "text-slate-400"}`} />
                      {item.label}
                      {item.id === "admin" && memberRequestBadge}
                    </button>
                  );
                })}
            </nav>

            <div className="border-t border-slate-100 p-4 space-y-3">
              <button
                type="button"
                onClick={() => setSection("profile")}
                className="w-full text-left rounded-xl bg-slate-50 p-3 text-xs hover:bg-slate-100 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 truncate">{user.full_name}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${roleMeta.badgeClass}`}
                  >
                    {roleMeta.shortLabel}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">{user.employee_id}</div>
                <div className="text-[11px] text-slate-400 truncate">{user.department?.name}</div>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-rose-600"
              >
                <LogOut className="h-3.5 w-3.5" />
                Switch / Sign Out
              </button>
            </div>
          </aside>
        )}

        {/* Main Column */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-slate-50">
          {/* Top Header */}
          <header className="sticky top-0 z-30 flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 sm:px-5 no-print">
            <div className="flex min-w-0 items-center gap-2.5">
              {trail.length > 1 && (
                <button type="button" aria-label="Go back" onClick={handleWorkspaceBack}
                  className={`grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 ${mobilePreview ? "" : "lg:hidden"}`}>
                  <ArrowLeft size={18} aria-hidden="true" />
                </button>
              )}
              <div
                className={`${
                  mobilePreview ? "flex" : "flex lg:hidden"
                } h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white`}
              >
                <Building2 className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-sm font-bold text-slate-900 capitalize">
                  {section === "home"
                    ? `${roleMeta.shortLabel} Workspace`
                    : section === "report"
                    ? "New Complaint"
                    : section === "tickets"
                    ? user.role === "technician"
                      ? "Jobs"
                      : user.role === "employee" ? "My Complaints" : "Complaints"
                    : navItems.find((item) => item.id === section)?.label ?? section}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Toggle Mobile Phone App Preview on desktop */}
              <button
                type="button"
                onClick={() => setMobilePreview(!mobilePreview)}
                title="Toggle Mobile App Preview"
                className="hidden lg:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {mobilePreview ? (
                  <>
                    <Monitor className="h-3.5 w-3.5 text-blue-600" />
                    Web Dashboard
                  </>
                ) : (
                  <>
                    <Smartphone className="h-3.5 w-3.5 text-blue-600" />
                    Mobile App View
                  </>
                )}
              </button>

              <ThemeSwitch />

              {/* Notification Bell */}
              <div className={mobilePreview ? "hidden" : "relative hidden lg:block"} ref={notifContainerRef}>
                <button
                  type="button"
                  aria-label="Toggle Notifications"
                  onClick={() => setNotifPopoverOpen(!notifPopoverOpen)}
                  className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifPopoverOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl z-40">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                      <span className="text-xs font-bold text-slate-900">
                        Alerts ({unreadCount} unread)
                      </span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllRead} disabled={markingAll}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-[min(18rem,55dvh)] overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400">
                          All caught up!
                        </div>
                      ) : (
                        notifications.slice(0, 12).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => openNotification(n)}
                            className={`w-full text-left px-4 py-3 text-xs hover:bg-slate-50 ${
                              n.is_read ? "bg-white text-slate-600" : "bg-blue-50/50 text-slate-900"
                            }`}
                          >
                            <div className="flex justify-between gap-2">
                              <span className="font-semibold">{n.title}</span>
                              <span className="text-[10px] text-slate-400">
                                {formatRelativeTime(n.created_at)}
                              </span>
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">
                              {n.message}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                    <button type="button" onClick={() => setSection("alerts")}
                      className="min-h-11 w-full border-t border-slate-100 text-xs font-semibold text-blue-700 hover:bg-blue-50">
                      View notifications
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Content Scroll Area */}
          <main
            ref={contentRef}
            {...swipeRefresh.touchHandlers}
            className={`@container min-h-0 min-w-0 flex-1 overscroll-y-contain p-3 ${
              mobilePreview ? "overflow-y-auto" : "overflow-y-auto sm:p-5 lg:overflow-y-visible"
            }`}
          >
            {loadError && (
              <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
                <span>{loadError}</span>
                <button
                  type="button"
                  onClick={() => loadWorkspaceData(user)}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700"
                >
                  Retry
                </button>
              </div>
            )}
            {renderMainContent()}
            {refreshable && (
              <div className={`mt-4 flex justify-center ${mobilePreview ? "" : "lg:hidden"}`}>
                <button type="button" onClick={refreshList} disabled={refreshing}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-60">
                  <RefreshCw aria-hidden="true" className={`size-4 ${refreshing ? "motion-safe:animate-spin" : ""}`} />
                  {refreshing ? "Refreshing…" : "Swipe up or tap to refresh"}
                </button>
              </div>
            )}
          </main>
          {swipeRefresh.hint && (
            <div role="status" className="pointer-events-none absolute inset-x-0 bottom-16 z-40 mx-auto w-fit rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 shadow-lg">
              {swipeRefresh.hint === "release" ? "Release to refresh" : "Keep pulling to refresh"}
            </div>
          )}

          {/* Mobile Bottom Navigation Bar */}
          <nav
            aria-label="Mobile navigation"
            className={`${
              mobilePreview ? "flex" : "flex lg:hidden"
            } z-30 shrink-0 border-t border-slate-200 bg-white px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] no-print`}
          >
            {[
              { id: "home", label: "Home", icon: Home },
              { id: "report", label: "Report", icon: FilePlus2 },
              {
                id: "tickets",
                label: user.role === "technician" ? "Jobs" : "Tickets",
                icon: ClipboardList,
              },
              { id: "alerts", label: "Alerts", icon: Bell, badge: unreadCount },
              ...(canViewAdmin ? [{ id: "admin", label: "Admin", icon: Settings, badge: memberRequests.length }] : []),
              ...(managerReadOnly ? [{ id: "analytics", label: "Reports", icon: BarChart3 }] : []),
              { id: "more", label: "More", icon: MoreHorizontal },
            ].filter((tab) => (!managerReadOnly || tab.id !== "report") &&
              (!canViewAdmin || tab.id !== "report")).map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.id ||
                (tab.id === "more" && (section === "assets" || section === "profile" ||
                  (section === "analytics" && !managerReadOnly)));
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id as NavSection)}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold ${
                    active ? "bg-blue-50 text-blue-700" : "text-slate-600"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {tab.badge ? (
                    <span className="absolute left-1/2 top-0.5 ml-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white">
                      {tab.badge > 99 ? "99+" : tab.badge}
                    </span>
                  ) : null}
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
        {/* Complaint Detail & Action Modal */}
        <ComplaintDetailModal
          key={selectedComplaintId}
          complaintId={selectedComplaintId}
          inMobilePreview={mobilePreview}
          currentUser={user}
          technicians={technicians}
          onClose={() => setSelectedComplaintId(null)}
          onUpdated={() => loadWorkspaceData(user)}
        />
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  tone: "blue" | "amber" | "teal" | "rose" | "slate";
  onClick: () => void;
}) {
  const tones = {
    blue: "border-blue-100 bg-white text-blue-700",
    amber: "border-amber-100 bg-white text-amber-700",
    teal: "border-teal-100 bg-white text-teal-700",
    rose: "border-rose-200 bg-rose-50/40 text-rose-700",
    slate: "border-slate-200 bg-white text-slate-800",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-2xl border p-4 text-left shadow-xs hover:border-blue-300 transition-all ${tones[tone]}`}
    >
      <div className="text-[11px] font-semibold text-slate-500">{label}</div>
      <div className="mt-1.5 text-2xl font-extrabold">{value}</div>
    </button>
  );
}
