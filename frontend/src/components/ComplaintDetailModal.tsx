import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Hammer,
  History,
  Image as ImageIcon,
  MapPin,
  MessageSquare,
  Package,
  PauseCircle,
  QrCode,
  RefreshCw,
  Send,
  ShieldAlert,
  Star,
  Upload,
  UserCheck,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import type {
  ComplaintDetail,
  Department,
  Employee,
  PhotoType,
  Priority,
} from "../types";
import {
  compressImageFile,
  formatDateTime,
  formatRelativeTime,
  formatSlaRemaining,
  STATUS_META,
} from "../utils";
import { CameraCaptureModal } from "./CameraCaptureModal";
import { PriorityBadge, StatusBadge, StatusPipeline } from "./StatusPipeline";

interface ComplaintDetailModalProps {
  complaintId: number | null;
  inMobilePreview: boolean;
  currentUser: Employee;
  departments: Department[];
  technicians: Employee[];
  onClose: () => void;
  onUpdated: () => void;
}

export function ComplaintDetailModal({
  complaintId,
  inMobilePreview,
  currentUser,
  departments,
  technicians,
  onClose,
  onUpdated,
}: ComplaintDetailModalProps) {
  const [complaint, setComplaint] = useState<ComplaintDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"workflow" | "photos" | "history">("workflow");

  // Manager controls
  const [mgrPriority, setMgrPriority] = useState<Priority>("medium");
  const [mgrDeptId, setMgrDeptId] = useState<number>(0);
  const [mgrNote, setMgrNote] = useState("");
  const [rejectMode, setRejectMode] = useState(false);
  const [infoMode, setInfoMode] = useState(false);
  const [selectedTechPk, setSelectedTechPk] = useState<number>(0);
  const [assignNotes, setAssignNotes] = useState("");

  // Employee Info Reply / Confirm / Reopen / Rating
  const [infoReply, setInfoReply] = useState("");
  const [confirmMode, setConfirmMode] = useState<"none" | "confirm" | "reopen">("none");
  const [confirmComment, setConfirmComment] = useState("");
  const [rating, setRating] = useState(5);
  const [timelinessRating, setTimelinessRating] = useState(5);
  const [qualityRating, setQualityRating] = useState(5);

  // Technician Workbench
  const [techNote, setTechNote] = useState("");
  const [partsRequired, setPartsRequired] = useState("");
  const [resolutionNotes, setResolutionNotes] = useState("");

  // Photo upload & comments
  const [uploadPhotoType, setUploadPhotoType] = useState<PhotoType>("progress");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [isInternalNote, setIsInternalNote] = useState(false);

  const loadDetail = async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getComplaint(id);
      setComplaint(data);
      setMgrPriority(data.priority);
      setMgrDeptId(data.target_department?.id || 0);
      setPartsRequired(data.parts_required || "");
      setResolutionNotes(data.resolution_notes || "");
      if (data.assigned_technician?.id) {
        setSelectedTechPk(data.assigned_technician.id);
      } else if (technicians.length > 0 && !selectedTechPk) {
        setSelectedTechPk(technicians[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load complaint details.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (complaintId !== null) {
      setRejectMode(false);
      setInfoMode(false);
      setConfirmMode("none");
      loadDetail(complaintId);
    } else {
      setComplaint(null);
    }
  }, [complaintId]);

  useEffect(() => {
    if (complaintId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [complaintId, onClose]);

  if (complaintId === null) return null;

  const runAction = async (fn: () => Promise<ComplaintDetail | void>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (res && "id" in res) {
        setComplaint(res);
      } else if (complaintId) {
        await loadDetail(complaintId);
      }
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoUpload = async (file: File, type: PhotoType) => {
    if (!complaint) return;
    await runAction(async () => {
      const optimized = await compressImageFile(file);
      await api.uploadPhoto(complaint.id, optimized, type);
      return api.getComplaint(complaint.id);
    });
  };

  const isManagerOrAdmin = currentUser.role === "manager" || currentUser.role === "admin";
  const isReporter = complaint?.reporter?.id === currentUser.id || currentUser.role === "admin";
  const isAssignedTech =
    (currentUser.role === "technician" && complaint?.assigned_technician?.id === currentUser.id) ||
    isManagerOrAdmin;

  const canVerify =
    complaint &&
    isManagerOrAdmin &&
    ["submitted", "under_verification", "more_info_required", "reopened"].includes(complaint.status);

  const canAssign =
    complaint &&
    isManagerOrAdmin &&
    ["approved", "assigned", "accepted", "on_hold", "waiting_for_parts", "reopened"].includes(
      complaint.status
    );

  const canTechWork =
    complaint &&
    isAssignedTech &&
    ["assigned", "accepted", "in_progress", "on_hold", "waiting_for_parts", "reopened"].includes(
      complaint.status
    );

  const canEmployeeConfirm =
    complaint &&
    isReporter &&
    ["resolved", "employee_confirmation"].includes(complaint.status);

  const beforePhotos = complaint?.photos.filter((p) => p.photo_type === "before") || [];
  const afterPhotos = complaint?.photos.filter((p) => p.photo_type === "after") || [];

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="complaint-detail-title" className={(inMobilePreview ? "absolute" : "fixed") + " inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"}>
      <div className="@container flex h-full min-w-0 w-full max-w-3xl flex-col bg-slate-50 shadow-2xl">
        {/* Sticky Top Bar */}
        <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-200 bg-white px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 @min-[36rem]:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-blue-700">
                {complaint?.complaint_code || "..."}
              </span>
              {complaint && <StatusBadge status={complaint.status} />}
              {complaint && <PriorityBadge priority={complaint.priority} />}
              {complaint?.is_escalated && (
                <span className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                  <ShieldAlert className="h-3 w-3" />
                  Escalated
                </span>
              )}
              {complaint?.is_overdue && !complaint?.is_escalated && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  <Clock className="h-3 w-3" />
                  SLA Overdue
                </span>
              )}
            </div>
            <h2 id="complaint-detail-title" className="mt-1 wrap-anywhere text-base font-bold text-slate-900">
              {complaint?.title || "Loading complaint..."}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close complaint details"
            className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] @min-[36rem]:p-5">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {loading && !complaint ? (
            <div className="py-16 text-center text-sm text-slate-500">Loading ticket details...</div>
          ) : (
            complaint && (
              <>
                {/* 8-Stage Pipeline */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <StatusPipeline status={complaint.status} />
                </div>

                {/* Tabs */}
                <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
                  {[
                    { id: "workflow", label: "Details", icon: Wrench },
                    {
                      id: "photos",
                      label: `Photos (${complaint.photos.length})`,
                      icon: ImageIcon,
                    },
                    {
                      id: "history",
                      label: `History (${complaint.status_history.length})`,
                      icon: History,
                    },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id as typeof activeTab)}
                        className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold transition-colors ${
                          active
                            ? "bg-blue-600 text-white shadow-xs"
                            : "text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {activeTab === "workflow" && (
                  <div className="space-y-4">
                    {/* Info & Metadata Grid */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-4">
                      <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                        {complaint.description}
                      </p>

                      <div className="grid grid-cols-1 @min-[36rem]:grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs">
                        <div className="flex items-start gap-2">
                          <UserCheck className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                          <div>
                            <div className="text-slate-400">Reported By</div>
                            <div className="font-semibold text-slate-800">
                              {complaint.reporter?.full_name} ({complaint.reporter?.employee_id})
                            </div>
                            <div className="text-slate-500">
                              {complaint.reporter_department?.name} ·{" "}
                              {formatDateTime(complaint.created_at)}
                            </div>
                            {(currentUser.id === complaint.assigned_technician?.id ||
                              currentUser.id === complaint.reporter?.id) && (
                              <div className="mt-1 grid gap-0.5 break-all text-blue-700">
                                {complaint.contact_email && (
                                  <a href={`mailto:${complaint.contact_email}`}>{complaint.contact_email}</a>
                                )}
                                {complaint.contact_phone && (
                                  <a href={`tel:${complaint.contact_phone}`}>{complaint.contact_phone}</a>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-start gap-2">
                          <MapPin className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                          <div>
                            <div className="text-slate-400">Location &amp; Asset</div>
                            <div className="font-semibold text-slate-800">
                              {complaint.location_building} · {complaint.location_floor}
                            </div>
                            <div className="text-slate-500">
                              {complaint.location_room}
                              {complaint.location_workstation
                                ? ` · ${complaint.location_workstation}`
                                : ""}
                            </div>
                            {complaint.asset && (
                              <span className="mt-1 inline-flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-blue-700">
                                <QrCode className="h-3 w-3" />
                                {complaint.asset.asset_code} — {complaint.asset.name}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-start gap-2">
                          <Wrench className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                          <div>
                            <div className="text-slate-400">Routing &amp; Assignment</div>
                            <div className="font-semibold text-slate-800">
                              Dept: {complaint.target_department?.name}
                            </div>
                            <div className="text-slate-500">
                              Tech:{" "}
                              {complaint.assigned_technician
                                ? `${complaint.assigned_technician.full_name} (${complaint.assigned_team})`
                                : "Unassigned"}
                            </div>
                            {complaint.approved_at && complaint.assigned_technician && (
                              <div className="mt-1 grid gap-0.5 break-all text-blue-700">
                                <a href={`mailto:${complaint.assigned_technician.email}`}>{complaint.assigned_technician.email}</a>
                                {complaint.assigned_technician.phone && (
                                  <a href={`tel:${complaint.assigned_technician.phone}`}>{complaint.assigned_technician.phone}</a>
                                )}
                              </div>
                            )}
                            <div className="mt-1 text-slate-500">
                              {complaint.approved_at && <div>Approved {formatDateTime(complaint.approved_at)}</div>}
                              {complaint.resolved_at && <div>Work completed {formatDateTime(complaint.resolved_at)}</div>}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-start gap-2">
                          <Clock className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                          <div>
                            <div className="text-slate-400">SLA Target Resolution</div>
                            <div
                              className={`font-semibold ${
                                complaint.is_overdue ? "text-rose-600" : "text-slate-800"
                              }`}
                            >
                              {formatSlaRemaining(
                                complaint.sla_resolve_due_at,
                                ["resolved", "closed", "rejected"].includes(complaint.status)
                              )}
                            </div>
                            <div className="text-slate-500">
                              Due {formatDateTime(complaint.sla_resolve_due_at)}
                            </div>
                          </div>
                        </div>
                      </div>

                      {complaint.rejection_reason && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                          <strong className="block font-semibold text-rose-800">
                            Rejection Reason:
                          </strong>
                          {complaint.rejection_reason}
                        </div>
                      )}

                      {complaint.parts_required && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                          <strong className="inline-flex items-center gap-1 font-semibold">
                            <Package className="h-3.5 w-3.5" />
                            Parts / Materials Required:
                          </strong>{" "}
                          {complaint.parts_required}
                        </div>
                      )}

                      {complaint.resolution_notes && (
                        <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900">
                          <strong className="block font-semibold text-teal-800">
                            Technician Resolution Remarks:
                          </strong>
                          {complaint.resolution_notes}
                        </div>
                      )}

                      {complaint.feedback && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800">
                          <div className="flex items-center justify-between">
                            <strong className="font-semibold">Employee Service Rating</strong>
                            <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                              {complaint.feedback.rating} / 5
                            </span>
                          </div>
                          {complaint.feedback.comments && (
                            <p className="mt-1 text-slate-600">{complaint.feedback.comments}</p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* EMPLOYEE ACTION: Respond to Info Request */}
                    {complaint.status === "more_info_required" && isReporter && (
                      <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/60 p-4 space-y-3">
                        <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
                          <AlertTriangle className="h-4 w-4 text-amber-600" />
                          Manager Requested Additional Information
                        </div>
                        <textarea
                          rows={2}
                          value={infoReply}
                          onChange={(e) => setInfoReply(e.target.value)}
                          placeholder="Provide the requested details or observations..."
                          className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-50">
                            <Upload className="h-3.5 w-3.5" />
                            Attach Extra Photo
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handlePhotoUpload(f, "info");
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            disabled={busy || infoReply.trim().length < 2}
                            onClick={() =>
                              runAction(async () => {
                                const res = await api.respondInfo(complaint.id, infoReply.trim());
                                setInfoReply("");
                                return res;
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Submit Info &amp; Resume Verification
                          </button>
                        </div>
                      </div>
                    )}

                    {/* EMPLOYEE ACTION: Confirm Closure or Reopen */}
                    {canEmployeeConfirm && (
                      <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50/70 p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 text-sm font-bold text-emerald-950">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            Work Marked Resolved — Confirm Completion
                          </div>
                        </div>
                        <p className="text-xs text-emerald-900">
                          Please verify the repair on site (or inspect the After photo) and confirm
                          closure, or reopen with remarks if the issue persists.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmMode(confirmMode === "confirm" ? "none" : "confirm")
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            Confirm Resolved &amp; Rate Service
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmMode(confirmMode === "reopen" ? "none" : "reopen")
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                          >
                            <RefreshCw className="h-4 w-4" />
                            Issue Persists · Reopen
                          </button>
                        </div>

                        {confirmMode === "confirm" && (
                          <div className="mt-2 rounded-xl border border-emerald-200 bg-white p-3.5 space-y-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Overall Service Rating
                              </label>
                              <div className="flex items-center gap-1.5">
                                {[1, 2, 3, 4, 5].map((s) => (
                                  <button
                                    key={s}
                                    type="button"
                                    onClick={() => setRating(s)}
                                    className="p-0.5"
                                  >
                                    <Star
                                      className={`h-6 w-6 ${
                                        s <= rating
                                          ? "fill-amber-400 text-amber-500"
                                          : "text-slate-300"
                                      }`}
                                    />
                                  </button>
                                ))}
                                <span className="ml-2 text-xs font-semibold text-slate-600">
                                  {rating} / 5
                                </span>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3 text-xs">
                              <div>
                                <label className="block font-medium text-slate-600 mb-1">
                                  Timeliness ({timelinessRating}/5)
                                </label>
                                <input
                                  type="range"
                                  min={1}
                                  max={5}
                                  value={timelinessRating}
                                  onChange={(e) => setTimelinessRating(Number(e.target.value))}
                                  className="w-full accent-emerald-600"
                                />
                              </div>
                              <div>
                                <label className="block font-medium text-slate-600 mb-1">
                                  Repair Quality ({qualityRating}/5)
                                </label>
                                <input
                                  type="range"
                                  min={1}
                                  max={5}
                                  value={qualityRating}
                                  onChange={(e) => setQualityRating(Number(e.target.value))}
                                  className="w-full accent-emerald-600"
                                />
                              </div>
                            </div>
                            <textarea
                              rows={2}
                              value={confirmComment}
                              onChange={(e) => setConfirmComment(e.target.value)}
                              placeholder="Optional feedback about the repair experience..."
                              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(() =>
                                  api.confirmResolution(complaint.id, {
                                    confirmed: true,
                                    comments: confirmComment.trim() || "Confirmed resolved.",
                                    rating,
                                    timeliness_rating: timelinessRating,
                                    quality_rating: qualityRating,
                                    feedback_comments: confirmComment.trim() || undefined,
                                  })
                                )
                              }
                              className="w-full rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Submit Feedback &amp; Close Ticket
                            </button>
                          </div>
                        )}

                        {confirmMode === "reopen" && (
                          <div className="mt-2 rounded-xl border border-rose-200 bg-white p-3.5 space-y-2.5">
                            <label className="block text-xs font-semibold text-rose-800">
                              Reason for Reopening (mandatory)
                            </label>
                            <textarea
                              rows={2}
                              value={confirmComment}
                              onChange={(e) => setConfirmComment(e.target.value)}
                              placeholder="Explain what is still not fixed..."
                              className="w-full rounded-xl border border-rose-200 px-3 py-2 text-xs focus:border-rose-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={busy || confirmComment.trim().length < 5}
                              onClick={() =>
                                runAction(() =>
                                  api.confirmResolution(complaint.id, {
                                    confirmed: false,
                                    comments: confirmComment.trim(),
                                  })
                                )
                              }
                              className="w-full rounded-xl bg-rose-600 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              Reopen Complaint &amp; Notify Team
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* MANAGER ACTION: Verify, Reject, Request Info */}
                    {canVerify && (
                      <div className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-xs space-y-3">
                        <div className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                          Manager Verification Panel
                        </div>
                        <div className="grid grid-cols-1 @min-[36rem]:grid-cols-2 gap-3 text-xs">
                          <div>
                            <label className="block font-semibold text-slate-600 mb-1">
                              Confirm Priority
                            </label>
                            <select
                              value={mgrPriority}
                              onChange={(e) => setMgrPriority(e.target.value as Priority)}
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium"
                            >
                              <option value="low">Low</option>
                              <option value="medium">Medium</option>
                              <option value="high">High</option>
                              <option value="critical">Critical</option>
                            </select>
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-600 mb-1">
                              Target Support Department
                            </label>
                            <select
                              value={mgrDeptId}
                              onChange={(e) => setMgrDeptId(Number(e.target.value))}
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium"
                            >
                              {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.name} ({d.code})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <textarea
                          rows={2}
                          value={mgrNote}
                          onChange={(e) => setMgrNote(e.target.value)}
                          placeholder={
                            rejectMode
                              ? "Mandatory rejection reason..."
                              : infoMode
                              ? "What extra details do you need from the employee?"
                              : "Verification comments (optional for approval)..."
                          }
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
                        />

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(() =>
                                api.verifyComplaint(complaint.id, {
                                  action: "approve",
                                  priority: mgrPriority,
                                  target_department_id: mgrDeptId || undefined,
                                  comments: mgrNote.trim() || undefined,
                                })
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Verify &amp; Approve
                          </button>

                          {!infoMode ? (
                            <button
                              type="button"
                              onClick={() => {
                                setInfoMode(true);
                                setRejectMode(false);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              Request More Info
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy || mgrNote.trim().length < 4}
                              onClick={() =>
                                runAction(async () => {
                                  const res = await api.verifyComplaint(complaint.id, {
                                    action: "request_info",
                                    comments: mgrNote.trim(),
                                  });
                                  setInfoMode(false);
                                  setMgrNote("");
                                  return res;
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                            >
                              Send Info Request
                            </button>
                          )}

                          {!rejectMode ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRejectMode(true);
                                setInfoMode(false);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy || mgrNote.trim().length < 5}
                              onClick={() =>
                                runAction(async () => {
                                  const res = await api.verifyComplaint(complaint.id, {
                                    action: "reject",
                                    rejection_reason: mgrNote.trim(),
                                  });
                                  setRejectMode(false);
                                  setMgrNote("");
                                  return res;
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              Confirm Reject
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* MANAGER ACTION: Assign / Reassign Technician */}
                    {canAssign && (
                      <div className="rounded-2xl border border-violet-200 bg-white p-4 shadow-xs space-y-3">
                        <div className="text-xs font-bold uppercase tracking-wider text-violet-700">
                          {complaint.assigned_technician
                            ? "Reassign Technical Support"
                            : "Assign to Technical Support"}
                        </div>
                        <div className="grid grid-cols-1 @min-[36rem]:grid-cols-2 gap-3 text-xs">
                          <select
                            value={selectedTechPk}
                            onChange={(e) => setSelectedTechPk(Number(e.target.value))}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium"
                          >
                            {technicians.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.full_name} — {t.technician_profile?.team_name} (
                                {t.active_task_count ?? 0} active)
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={assignNotes}
                            onChange={(e) => setAssignNotes(e.target.value)}
                            placeholder="Dispatch instructions (optional)"
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={busy || !selectedTechPk}
                          onClick={() =>
                            runAction(async () => {
                              const res = await api.assignComplaint(complaint.id, {
                                technician_pk: selectedTechPk,
                                notes: assignNotes.trim() || undefined,
                              });
                              setAssignNotes("");
                              return res;
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          {complaint.assigned_technician ? "Reassign Technician" : "Assign Task"}
                        </button>
                      </div>
                    )}

                    {/* TECHNICIAN WORKBENCH */}
                    {canTechWork && (
                      <div className="rounded-2xl border border-teal-200 bg-white p-4 shadow-xs space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-teal-700">
                            Technical Support Workbench
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setUploadPhotoType("after");
                              setCameraOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-100"
                          >
                            <Camera className="h-3.5 w-3.5" />
                            Snap Completion Photo
                          </button>
                        </div>

                        <div className="grid grid-cols-1 @min-[36rem]:grid-cols-2 gap-3 text-xs">
                          <div>
                            <label className="block font-semibold text-slate-600 mb-1">
                              Parts / Materials Required
                            </label>
                            <input
                              type="text"
                              value={partsRequired}
                              onChange={(e) => setPartsRequired(e.target.value)}
                              placeholder="e.g. 20A GFCI Socket, P-trap gasket"
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-600 mb-1">
                              Work Progress Note
                            </label>
                            <input
                              type="text"
                              value={techNote}
                              onChange={(e) => setTechNote(e.target.value)}
                              placeholder="Observations or hold reason..."
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {complaint.status === "assigned" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(() =>
                                  api.updateTechnicianStatus(complaint.id, {
                                    status: "accepted",
                                    comments: techNote.trim() || "Task accepted by technician.",
                                  })
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Accept Assignment
                            </button>
                          )}

                          {["assigned", "accepted", "on_hold", "waiting_for_parts", "reopened"].includes(
                            complaint.status
                          ) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(() =>
                                  api.updateTechnicianStatus(complaint.id, {
                                    status: "in_progress",
                                    comments: techNote.trim() || "Repair work in progress.",
                                  })
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-700"
                            >
                              <Hammer className="h-3.5 w-3.5" />
                              {complaint.status === "in_progress" ? "Working" : "Start / Resume Work"}
                            </button>
                          )}

                          {["accepted", "in_progress", "waiting_for_parts"].includes(
                            complaint.status
                          ) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(() =>
                                  api.updateTechnicianStatus(complaint.id, {
                                    status: "on_hold",
                                    comments: techNote.trim() || "Placed on hold pending site access.",
                                  })
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-100"
                            >
                              <PauseCircle className="h-3.5 w-3.5" />
                              Put On Hold
                            </button>
                          )}

                          {["accepted", "in_progress", "on_hold"].includes(complaint.status) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(() =>
                                  api.updateTechnicianStatus(complaint.id, {
                                    status: "waiting_for_parts",
                                    parts_required: partsRequired.trim() || "Spare parts ordered",
                                    comments:
                                      techNote.trim() || "Waiting for spare parts from inventory.",
                                  })
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              <Package className="h-3.5 w-3.5" />
                              Waiting for Parts
                            </button>
                          )}
                        </div>

                        {["accepted", "in_progress", "on_hold", "waiting_for_parts"].includes(
                          complaint.status
                        ) && (
                          <div className="border-t border-slate-100 pt-3 space-y-2">
                            <label className="block text-xs font-semibold text-slate-700">
                              Resolution Summary (required to mark Resolved)
                            </label>
                            <textarea
                              rows={2}
                              value={resolutionNotes}
                              onChange={(e) => setResolutionNotes(e.target.value)}
                              placeholder="Describe root cause, actions taken, and verification checks..."
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-teal-500 focus:bg-white focus:outline-none"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                                <Upload className="h-3.5 w-3.5" />
                                Upload Completion Photo
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  className="hidden"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handlePhotoUpload(f, "after");
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                disabled={busy || resolutionNotes.trim().length < 5}
                                onClick={() =>
                                  runAction(() =>
                                    api.updateTechnicianStatus(complaint.id, {
                                      status: "resolved",
                                      resolution_notes: resolutionNotes.trim(),
                                      parts_required: partsRequired.trim() || undefined,
                                    })
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Mark Resolved for Confirmation
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Quick Comment Box */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                        <MessageSquare className="h-3.5 w-3.5" />
                        Discussion &amp; Remarks ({complaint.comments.length})
                      </div>
                      <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                        {complaint.comments.map((cm) => (
                          <div
                            key={cm.id}
                            className={`rounded-xl border px-3 py-2 text-xs ${
                              cm.is_internal
                                ? "border-amber-200 bg-amber-50/70"
                                : "border-slate-100 bg-slate-50"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-800">
                                {cm.author?.full_name}{" "}
                                <span className="font-mono text-[10px] text-slate-400">
                                  ({cm.author?.employee_id})
                                </span>
                                {cm.is_internal && (
                                  <span className="ml-1.5 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                    INTERNAL
                                  </span>
                                )}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                {formatRelativeTime(cm.created_at)}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-700">{cm.body}</p>
                          </div>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (commentBody.trim().length < 2) return;
                          runAction(async () => {
                            await api.addComment(complaint.id, {
                              body: commentBody.trim(),
                              is_internal: isInternalNote,
                            });
                            setCommentBody("");
                            return api.getComplaint(complaint.id);
                          });
                        }}
                        className="space-y-2"
                      >
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={commentBody}
                            onChange={(e) => setCommentBody(e.target.value)}
                            placeholder="Add a comment or update..."
                            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={busy || commentBody.trim().length < 2}
                            className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                          >
                            Post
                          </button>
                        </div>
                        {currentUser.role !== "employee" && (
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isInternalNote}
                              onChange={(e) => setIsInternalNote(e.target.checked)}
                              className="rounded border-slate-300"
                            />
                            Internal staff-only note (hidden from reporting employee)
                          </label>
                        )}
                      </form>
                    </div>
                  </div>
                )}

                {activeTab === "photos" && (
                  <div className="space-y-4">
                    {/* Before & After Comparison Card */}
                    {beforePhotos.length > 0 && afterPhotos.length > 0 && (
                      <div className="rounded-2xl border border-teal-200 bg-white p-4 shadow-xs">
                        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-teal-700">
                          Before vs. After Completion Comparison
                        </h3>
                        <div className="grid grid-cols-1 @min-[36rem]:grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <span className="inline-block rounded-md bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700">
                              Before (Reported)
                            </span>
                            <img
                              src={beforePhotos[0].url}
                              alt="Before"
                              className="aspect-video w-full rounded-xl border border-slate-200 object-cover bg-slate-100"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <span className="inline-block rounded-md bg-teal-100 px-2 py-0.5 text-[10px] font-bold uppercase text-teal-700">
                              After (Completed)
                            </span>
                            <img
                              src={afterPhotos[0].url}
                              alt="After"
                              className="aspect-video w-full rounded-xl border border-slate-200 object-cover bg-slate-100"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Upload Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-700">Photo Tag:</span>
                        <select
                          value={uploadPhotoType}
                          onChange={(e) => setUploadPhotoType(e.target.value as PhotoType)}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
                        >
                          <option value="before">Before (Condition)</option>
                          {currentUser.role !== "employee" && (
                            <option value="progress">In-Progress</option>
                          )}
                          {currentUser.role !== "employee" && (
                            <option value="after">After (Completion)</option>
                          )}
                          <option value="info">Additional Info</option>
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setCameraOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          Camera
                        </button>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white">
                          <Upload className="h-3.5 w-3.5" />
                          Upload
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handlePhotoUpload(f, uploadPhotoType);
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    {complaint.photos.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
                        No photographs attached to this complaint yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 @min-[36rem]:grid-cols-2 gap-3">
                        {complaint.photos.map((photo) => (
                          <div
                            key={photo.id}
                            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                          >
                            <a href={photo.url} target="_blank" rel="noreferrer">
                              <img
                                src={photo.url}
                                alt={photo.caption || photo.original_name}
                                className="aspect-video w-full object-cover bg-slate-100"
                              />
                            </a>
                            <div className="p-3 text-xs flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                  {photo.photo_type}
                                </span>
                                <div className="mt-1 truncate font-medium text-slate-800">
                                  {photo.caption || photo.original_name}
                                </div>
                              </div>
                              <span className="shrink-0 text-[11px] text-slate-400">
                                {formatDateTime(photo.created_at)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "history" && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Immutable Status Audit Trail
                    </h3>
                    <div className="relative pl-5 space-y-4 before:absolute before:left-2 before:top-1 before:bottom-1 before:w-0.5 before:bg-slate-200">
                      {complaint.status_history.map((item) => {
                        const meta = STATUS_META[item.new_status] || STATUS_META.submitted;
                        return (
                          <div key={item.id} className="relative text-xs">
                            <span
                              className={`absolute -left-[17px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-white ${meta.dotClass}`}
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="font-semibold text-slate-900">
                                {item.previous_status
                                  ? `${STATUS_META[item.previous_status as keyof typeof STATUS_META]?.label || item.previous_status} → `
                                  : ""}
                                <span className="text-blue-700">{meta.label}</span>
                              </div>
                              <span className="text-[11px] text-slate-400">
                                {formatDateTime(item.created_at)}
                              </span>
                            </div>
                            <div className="mt-0.5 text-slate-500">
                              By {item.changed_by?.full_name} ({item.changed_by?.employee_id})
                            </div>
                            {item.comments && (
                              <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-700 border border-slate-100">
                                {item.comments}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )
          )}
        </div>
      </div>

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => handlePhotoUpload(file, uploadPhotoType)}
      />
    </div>
  );
}
