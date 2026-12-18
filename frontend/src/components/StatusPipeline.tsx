import React from "react";
import {
  AlertTriangle,
  AppWindow,
  Barcode,
  Check,
  CheckCircle2,
  Clock,
  HelpCircle,
  Monitor,
  Network,
  PanelsTopLeft,
  Phone,
  Printer,
  Server,
  ShieldAlert,
  Sparkles,
  Wrench,
  XCircle,
  Zap,
} from "lucide-react";
import type { ComplaintStatus, Priority } from "../types";
import { PRIORITY_META, STATUS_META } from "../utils";

export function StatusBadge({ status }: { status: ComplaintStatus }) {
  const meta = STATUS_META[status] || STATUS_META.submitted;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const meta = PRIORITY_META[priority] || PRIORITY_META.medium;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${meta.badgeClass}`}
    >
      {priority === "critical" && <AlertTriangle className="h-3 w-3" />}
      {meta.label}
    </span>
  );
}

export function CategoryIcon({
  icon,
  className = "h-4 w-4",
}: {
  icon?: string | null;
  className?: string;
}) {
  switch (icon) {
    case "monitor":
      return <Monitor className={className} />;
    case "printer":
      return <Printer className={className} />;
    case "network":
      return <Network className={className} />;
    case "barcode":
      return <Barcode className={className} />;
    case "panels":
      return <PanelsTopLeft className={className} />;
    case "server":
      return <Server className={className} />;
    case "app-window":
      return <AppWindow className={className} />;
    case "phone":
      return <Phone className={className} />;
    case "zap":
      return <Zap className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    case "shield-alert":
      return <ShieldAlert className={className} />;
    case "help-circle":
      return <HelpCircle className={className} />;
    default:
      return <Wrench className={className} />;
  }
}

const PIPELINE_STEPS: { key: string; label: string }[] = [
  { key: "submitted", label: "Submitted" },
  { key: "approved", label: "Approved" },
  { key: "accepted", label: "Accepted" },
  { key: "in_progress", label: "In Progress" },
  { key: "resolved", label: "Resolved" },
];

function getPipelineStageIndex(status: ComplaintStatus): number {
  switch (status) {
    case "submitted":
    case "under_verification":
    case "more_info_required":
      return 0;
    case "approved":
    case "assigned":
      return 1;
    case "reopened":
    case "accepted":
      return 2;
    case "in_progress":
    case "on_hold":
    case "waiting_for_parts":
      return 3;
    case "resolved":
    case "employee_confirmation":
    case "closed":
      return 4;
    case "rejected":
      return 1;
    default:
      return 0;
  }
}

export function StatusPipeline({ status }: { status: ComplaintStatus }) {
  if (status === "not_resolved") {
    return <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900">Returned to the reporter with technician remarks.</p>;
  }
  if (status === "rejected") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
        <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
        <span className="font-medium">Complaint rejected. See the timeline for the reason.</span>
      </div>
    );
  }

  const activeIndex = getPipelineStageIndex(status);

  return (
    <div className="w-full">
      <div className="grid grid-cols-2 gap-2 @min-[32rem]:flex @min-[32rem]:items-center @min-[32rem]:gap-1">
        {PIPELINE_STEPS.map((step, idx) => {
          const complete = status === "resolved" || status === "closed";
          const isCompleted = idx < activeIndex || complete;
          const isCurrent = idx === activeIndex && !complete;
          return (
            <React.Fragment key={step.key}>
              <div className="flex min-w-0 items-center gap-2 @min-[32rem]:flex-col @min-[32rem]:gap-1.5 @min-[32rem]:text-center">
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold transition-colors ${
                    isCompleted
                      ? "border-teal-600 bg-teal-600 text-white"
                      : isCurrent
                      ? "border-blue-600 bg-blue-50 text-blue-700 ring-4 ring-blue-100"
                      : "border-slate-200 bg-white text-slate-400"
                  }`}
                >
                  {isCompleted ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : isCurrent ? (
                    <Clock className="h-3.5 w-3.5" />
                  ) : (
                    idx + 1
                  )}
                </div>
                <span
                  className={`text-[11px] font-medium ${
                    isCompleted
                      ? "text-teal-700"
                      : isCurrent
                      ? "font-semibold text-blue-700"
                      : "text-slate-400"
                  }`}
                >
                  {step.label}
                </span>
              </div>
              {idx < PIPELINE_STEPS.length - 1 && (
                <div
                  className={`mb-5 hidden h-0.5 flex-1 rounded @min-[32rem]:block ${
                    idx < activeIndex ? "bg-teal-500" : "bg-slate-200"
                  }`}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
      {(status === "more_info_required" ||
        status === "on_hold" ||
        status === "waiting_for_parts" ||
        status === "reopened") && (
        <div className="mt-2 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 border border-amber-200">
          <CheckCircle2 className="h-3.5 w-3.5 text-amber-600 shrink-0" />
          <span>
            Current sub-state: <strong>{STATUS_META[status].label}</strong>
          </span>
        </div>
      )}
    </div>
  );
}
