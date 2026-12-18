import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  Camera,
  CheckCircle2,
  LocateFixed,
  MapPin,
  QrCode,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../api";
import { useBackAction } from "../workspaceBack";
import type {
  Asset,
  Category,
  ComplaintDetail,
  Employee,
  Priority,
  TriageSuggestion,
} from "../types";
import { compressImageFile, isReportableAsset, PRIORITY_META } from "../utils";
import { CameraCaptureModal, QrScannerModal } from "./CameraCaptureModal";
import { CategoryIcon } from "./StatusPipeline";

interface ReportIssueViewProps {
  currentUser: Employee;
  categories: Category[];
  assets: Asset[];
  preselectedAsset?: Asset | null;
  onClearPreselectedAsset?: () => void;
  onSubmitted: (complaint: ComplaintDetail) => void;
  onBack: () => void;
  onOpenComplaint: (id: number) => void;
}

interface PendingPhoto {
  id: string;
  file: File;
  previewUrl: string;
}

export function ReportIssueView({
  currentUser,
  categories,
  assets,
  preselectedAsset,
  onClearPreselectedAsset,
  onSubmitted,
  onBack,
  onOpenComplaint,
}: ReportIssueViewProps) {
  const [categoryId, setCategoryId] = useState<number>(categories[0]?.id || 0);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [useRegisteredContact, setUseRegisteredContact] = useState(true);
  const registeredEmail = currentUser.email.trim();
  const registeredPhone = currentUser.phone?.trim() ?? "";
  const useStoredEmail = useRegisteredContact && /^[^\s@]+@[^\s@]+$/.test(registeredEmail);
  const useStoredPhone = useRegisteredContact && registeredPhone.length <= 40
    && /^[0-9+().#\- xX]*[0-9][0-9+().#\- xX]*$/.test(registeredPhone);
  const [priority, setPriority] = useState<Priority>("medium");
  const [building, setBuilding] = useState("HQ Tower A");
  const [floor, setFloor] = useState("Floor 2");
  const [room, setRoom] = useState("");
  const [workstation, setWorkstation] = useState("");
  const [locationNotes, setLocationNotes] = useState("");
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);
  const [linkedAsset, setLinkedAsset] = useState<Asset | null>(null);

  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [photoMessage, setPhotoMessage] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [triage, setTriage] = useState<TriageSuggestion | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdTicket, setCreatedTicket] = useState<ComplaintDetail | null>(null);
  const [failedPhotos, setFailedPhotos] = useState(0);
  const [confirmLeaving, setConfirmLeaving] = useState(false);
  const discardDialog = useRef<HTMLDialogElement>(null);
  const errorBanner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorBanner.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const pendingPhotos = useRef(photos);
  const draft = !createdTicket && Boolean(
    title || description || contactEmail || contactPhone || room || workstation || locationNotes ||
    linkedAsset || gps || photos.length || priority !== "medium" ||
    building !== "HQ Tower A" || floor !== "Floor 2" ||
    (categoryId && categoryId !== categories[0]?.id)
  );
  useBackAction(draft || submitting, () => {
    if (!submitting) setConfirmLeaving(true);
  }, 5);

  useEffect(() => {
    if (confirmLeaving && !discardDialog.current?.open) discardDialog.current?.showModal();
  }, [confirmLeaving]);
  useEffect(() => { pendingPhotos.current = photos; }, [photos]);
  useEffect(() => () => {
    pendingPhotos.current.forEach(({ previewUrl }) => URL.revokeObjectURL(previewUrl));
  }, []);

  useEffect(() => {
    if (!categoryId && categories.length > 0) {
      setCategoryId(categories[0].id);
    }
  }, [categories, categoryId]);

  useEffect(() => {
    if (preselectedAsset) {
      applyAsset(preselectedAsset);
      onClearPreselectedAsset?.();
    }
  }, [preselectedAsset]);

  // Debounced smart triage suggestion + safety notice check
  useEffect(() => {
    setTriage(null);
    if (title.trim().length < 3 && description.trim().length < 5) return;
    let active = true;
    const timer = setTimeout(() => {
      api
        .suggestTriage(title, description)
        .then((suggestion) => { if (active) setTriage(suggestion); })
        .catch(() => {});
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [title, description]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === categoryId) || null,
    [categories, categoryId]
  );
  const reportableAssets = useMemo(
    () => assets.filter((asset) => isReportableAsset(asset, categories)),
    [assets, categories]
  );

  const showSafetyEmergencyBanner = Boolean(
    triage?.safety_alert ||
      (selectedCategory?.requires_safety_notice &&
        (priority === "critical" || priority === "high"))
  );

  const applyAsset = (asset: Asset) => {
    const category = categories.find((item) => item.id === asset.category_id);
    if (!category && asset.category?.slug !== "it_computer") {
      setError("New complaints are limited to IT equipment. Select an IT asset or report without a QR code.");
      return;
    }
    setLinkedAsset(asset);
    if (category) {
      setCategoryId(category.id);
    } else {
      const name = asset.name.toLowerCase();
      const slug = /barcode|label printer|zebra/.test(name) ? "it_barcode_printer"
        : /printer|laserjet/.test(name) ? "it_laser_printer"
        : /\b(?:ip phone|desk phone|cisco phone|voip)\b/.test(name) ? "it_cisco_phone"
        : /\b(?:server|hypervisor)\b/.test(name) ? "it_server"
        : /network|access point|router|switch|wi-fi/.test(name) ? "it_network"
        : "it_laptop_desktop";
      const suggested = categories.find((item) => item.slug === slug);
      if (suggested) setCategoryId(suggested.id);
    }
    setBuilding(asset.building);
    setFloor(asset.floor);
    setRoom(asset.room);
    setWorkstation(asset.workstation || "");
  };

  const handleQrDetected = async (code: string) => {
    setError(null);
    try {
      const asset = await api.lookupAsset(code);
      applyAsset(asset);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Asset code not found.");
    }
  };

  const addPhotoFiles = (files: FileList | File[]) => {
    const selected = Array.from(files);
    const accepted = selected.filter((file) => ["image/png", "image/jpeg", "image/webp"].includes(file.type))
      .slice(0, 5 - photos.length);
    setPhotoMessage(accepted.length < selected.length
      ? "Some files were skipped. Attach up to five JPEG, PNG or WebP photos." : "");
    const incoming = accepted.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      return { id: previewUrl, file, previewUrl };
    });
    setPhotos([...photos, ...incoming]);
  };

  const removePhoto = (id: string) => {
    URL.revokeObjectURL(id);
    setPhotos(photos.filter((photo) => photo.id !== id));
    setPhotoMessage("");
  };

  const captureGps = () => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      () => setError("Unable to retrieve GPS location. Please enter room details manually.")
    );
  };

  const resetForm = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setPhotos([]);
    setPhotoMessage("");
    setCategoryId(categories[0]?.id ?? 0);
    setBuilding("HQ Tower A");
    setFloor("Floor 2");
    setGps(null);
    setTitle("");
    setDescription("");
    setContactEmail("");
    setContactPhone("");
    setUseRegisteredContact(true);
    setPriority("medium");
    setRoom("");
    setWorkstation("");
    setLocationNotes("");
    setLinkedAsset(null);
    setTriage(null);
    setCreatedTicket(null);
    setFailedPhotos(0);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const detail = await api.createComplaint({
        category_id: categoryId,
        title: title.trim(),
        description: description.trim(),
        contact_email: useStoredEmail ? registeredEmail : contactEmail.trim(),
        contact_phone: useStoredPhone ? registeredPhone : contactPhone.trim(),
        priority,
        location_building: building.trim(),
        location_floor: floor.trim(),
        location_room: room.trim(),
        location_workstation: workstation.trim() || undefined,
        location_notes: locationNotes.trim() || undefined,
        gps_lat: gps?.lat,
        gps_lng: gps?.lng,
        asset_id: linkedAsset?.id,
      });

      const uploaded = [...detail.photos];
      let failed = 0;
      for (const photo of photos) {
        try {
          const optimized = await compressImageFile(photo.file);
          uploaded.push(await api.uploadPhoto(detail.id, optimized, "before", "Initial reported condition"));
        } catch {
          failed += 1;
        }
      }

      const result = { ...detail, photos: uploaded, photo_count: uploaded.length };
      setFailedPhotos(failed);
      setCreatedTicket(result);
      onSubmitted(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit complaint.");
    } finally {
      setSubmitting(false);
    }
  };

  if (createdTicket) {
    return (
      <div className="mx-auto max-w-xl wrap-anywhere rounded-2xl border border-teal-200 bg-white p-6 shadow-sm text-center space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-teal-50 text-teal-600">
          <CheckCircle2 className="h-8 w-8" />
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
            Complaint Registered Successfully
          </p>
          <h2 className="mt-1 font-mono text-2xl font-bold text-slate-900">
            {createdTicket.complaint_code}
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Sent for manager approval. Once approved, it goes to <strong>{createdTicket.target_department?.name}</strong> technicians.
          </p>
        </div>

        {failedPhotos > 0 && (
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            {failedPhotos === 1 ? "One photo could not be uploaded." : `${failedPhotos} photos could not be uploaded.`}
            {" "}Open the complaint timeline and use the Photos tab to try again.
          </p>
        )}

        <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-left text-xs space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-500">Issue</span>
            <span className="font-semibold text-slate-900">{createdTicket.title}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Category</span>
            <span className="font-medium text-slate-800">{createdTicket.category?.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Location</span>
            <span className="font-medium text-slate-800">
              {createdTicket.location_building} · {createdTicket.location_floor} ·{" "}
              {createdTicket.location_room}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Photos Uploaded</span>
            <span className="font-medium text-slate-800">{createdTicket.photos.length}</span>
          </div>
        </div>

        <div className="flex flex-col @min-[36rem]:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => onOpenComplaint(createdTicket.id)}
            className="flex-1 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Track Complaint Timeline
          </button>
          <button
            type="button"
            onClick={resetForm}
            className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Report Another Issue
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {confirmLeaving && (
        <dialog
          ref={discardDialog}
          onClose={() => setConfirmLeaving(false)}
          aria-labelledby="discard-report-title"
          className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60"
        >
          <h2 id="discard-report-title" className="font-bold">Leave this complaint?</h2>
          <p className="mt-2 text-sm text-slate-600">Your unsent details and photos will be discarded.</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" autoFocus onClick={() => discardDialog.current?.close()}
              className="min-h-11 rounded-xl border border-slate-200 px-3 text-sm font-semibold">
              Keep editing
            </button>
            <button type="button" onClick={onBack}
              className="min-h-11 rounded-xl bg-rose-700 px-3 text-sm font-semibold text-white">
              Discard and go back
            </button>
          </div>
        </dialog>
      )}
      {/* Auto-populated Employee Master Strip (Proposal Section 5) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Reporting as
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-bold text-slate-900">{currentUser.full_name}</span>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
              {currentUser.employee_id}
            </span>
            <span className="text-xs text-slate-500">
              {currentUser.department?.name}{currentUser.designation && ` · ${currentUser.designation}`}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="min-w-0 break-all">
              Email <span className="font-medium text-slate-700">{currentUser.email}</span>
            </span>
            <span>
              Phone <span className="font-medium text-slate-700">{currentUser.phone?.trim() || "Not on file"}</span>
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setQrOpen(true)}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
        >
          <QrCode className="h-4 w-4" />
          Scan Asset QR Code
        </button>
      </div>

      {linkedAsset && (
        <div className="flex items-center justify-between gap-2 wrap-anywhere rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-teal-700 shrink-0" />
            <span>
              Asset linked: <strong>{linkedAsset.name}</strong> (
              <span className="font-mono">{linkedAsset.asset_code}</span>) — location &amp; category
              pre-filled.
            </span>
          </div>
          <button
            type="button"
            aria-label="Unlink asset"
            onClick={() => setLinkedAsset(null)}
            className="rounded-md p-1 text-teal-700 hover:bg-teal-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Critical Safety / Electrical Emergency Notice (Proposal Section 9) */}
      {showSafetyEmergencyBanner && (
        <div className="flex items-start gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-red-900 shadow-xs">
          <AlertOctagon className="h-5 w-5 shrink-0 text-red-600 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <div className="font-bold uppercase tracking-wide text-red-700">
              Emergency Safety &amp; Electrical Procedure Notice
            </div>
            <p className="mt-1">
              {triage?.safety_message ||
                "For critical safety or electrical hazards (fire, sparks, exposed wiring, electric shock, blocked exits), please follow the company Emergency Reporting Procedure and notify Security/EHS Desk (Ext. 911) immediately alongside logging this digital ticket."}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" ref={errorBanner} className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-3.5 @min-[36rem]:p-6 shadow-xs">
        {/* Category Selector */}
        <fieldset className="min-w-0">
          <legend className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            1. Complaint Category
          </legend>
          <div className="grid grid-cols-1 @min-[20rem]:grid-cols-2 @min-[36rem]:grid-cols-3 gap-2.5">
            {categories.map((cat) => {
              const active = cat.id === categoryId;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategoryId(cat.id)}
                  className={`flex min-h-14 items-center gap-2 rounded-xl border p-2 text-left transition-all @min-[36rem]:p-3 ${
                    active
                      ? "border-blue-600 bg-blue-50/70 text-blue-900 ring-2 ring-blue-100"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      active ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    <CategoryIcon icon={cat.icon} className="h-4 w-4" />
                  </div>
                  <span className="min-w-0 break-words text-sm font-semibold">
                    {cat.name.split("/").map((part, index) => (
                      <React.Fragment key={index}>{index > 0 && <>/<wbr /></>}{part}</React.Fragment>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          {selectedCategory?.description && (
            <p className="mt-2.5 text-sm text-slate-600" role="status">{selectedCategory.description}</p>
          )}
        </fieldset>

        {/* Title & Description */}
        <div className="space-y-3">
          <label htmlFor="issue-title" className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
            2. Issue Summary <span aria-hidden="true" className="text-rose-700">*</span>
          </label>
          <input
            type="text"
            required
            id="issue-title"
            minLength={4}
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Short summary (e.g., Laser printer jams)"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
          <textarea
            aria-label="Additional details (optional)"
            maxLength={4000}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Additional details (optional)"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
          />

          {triage && triage.suggested_category_id && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs text-indigo-900">
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                <span>
                  Smart Triage Suggestion: <strong>{triage.suggested_category_name}</strong> ·{" "}
                  <span className="uppercase font-semibold">{triage.suggested_priority}</span>{" "}
                  <span className="text-indigo-700/80">({triage.confidence_note})</span>
                </span>
              </div>
              {(triage.suggested_category_id !== categoryId ||
                triage.suggested_priority !== priority) && (
                <button
                  type="button"
                  onClick={() => {
                    if (triage.suggested_category_id) setCategoryId(triage.suggested_category_id);
                    setPriority(triage.suggested_priority);
                  }}
                  className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                >
                  Apply Suggestion
                </button>
              )}
            </div>
          )}
        </div>

        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Complaint Contact Details
          </legend>
          <label className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" checked={useRegisteredContact}
              onChange={(event) => setUseRegisteredContact(event.target.checked)} />
            Use my registered contact details
          </label>
          {useRegisteredContact && (!useStoredEmail || !useStoredPhone) && (
            <p className="mb-3 text-xs text-slate-600">Enter any contact details missing from your profile below.</p>
          )}
          <div className="grid gap-3 @min-[36rem]:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
              <span>Contact email <span aria-hidden="true" className="text-rose-700">*</span></span>
              <input
                type="email"
                required
                autoComplete="email"
                maxLength={180}
                readOnly={useStoredEmail}
                value={useStoredEmail ? registeredEmail : contactEmail}
                onChange={(event) => setContactEmail(event.target.value)}
                className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
              <span>Contact phone number <span aria-hidden="true" className="text-rose-700">*</span></span>
              <input
                type="tel"
                required
                autoComplete="tel"
                maxLength={40}
                readOnly={useStoredPhone}
                value={useStoredPhone ? registeredPhone : contactPhone}
                onChange={(event) => setContactPhone(event.target.value)}
                className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </label>
          </div>
        </fieldset>

        {/* Priority */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
            3. Priority Level
          </label>
          <div className="grid grid-cols-2 gap-2 @min-[25rem]:grid-cols-4">
            {(["low", "medium", "high", "critical"] as Priority[]).map((p) => {
              const active = priority === p;
              const meta = PRIORITY_META[p];
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPriority(p)}
                  className={`min-h-11 rounded-xl border py-2 text-sm font-semibold transition-all ${
                    active
                      ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                      : `${meta.badgeClass} hover:opacity-90`
                  }`}
                >
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Location Identification */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <MapPin className="h-3.5 w-3.5" />
              4. Exact Location
            </label>
            <button
              type="button"
              onClick={captureGps}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              {gps ? `GPS: ${gps.lat}, ${gps.lng}` : "Attach Optional GPS"}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 @min-[36rem]:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
              <span>Building / site <span aria-hidden="true" className="text-rose-700">*</span></span>
              <input
                type="text"
                required
                maxLength={100}
                value={building}
                onChange={(e) => setBuilding(e.target.value)}
                placeholder="e.g. HQ Tower A"
                className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
              <span>Floor <span aria-hidden="true" className="text-rose-700">*</span></span>
              <input
                type="text"
                required
                maxLength={60}
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                placeholder="e.g. Floor 3"
                className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
              <span>Room / area <span aria-hidden="true" className="text-rose-700">*</span></span>
              <input
                type="text"
                required
                maxLength={100}
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="e.g. Conference room B-302"
                className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">
              <span>Workstation / equipment ID (optional)</span>
              <input
                type="text"
                maxLength={100}
                value={workstation}
                onChange={(e) => setWorkstation(e.target.value)}
                placeholder="e.g. WS-310"
                className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>
        </div>

        {/* Photo Evidence */}
        <div className="space-y-3">
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
            5. Photo Evidence (Camera Capture or Upload · max 5)
          </label>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
            >
              <Camera className="h-4 w-4" />
              Open Live Camera
            </button>
            <label className="inline-flex cursor-pointer min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              <Upload className="h-4 w-4" />
              Upload from Gallery
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) addPhotoFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          {photoMessage && <p role="status" className="text-sm text-amber-800">{photoMessage}</p>}
          {photos.length > 0 && (
            <div className="grid grid-cols-3 @min-[36rem]:grid-cols-5 gap-2.5 pt-1">
              {photos.map((p) => (
                <div
                  key={p.id}
                  className="group relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                >
                  <img src={p.previewUrl} alt="Preview" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label={`Remove ${p.file.name}`}
                    onClick={() => removePhoto(p.id)}
                    className="absolute right-1.5 top-1.5 rounded-full bg-slate-900/75 p-2.5 text-white hover:bg-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting || !categoryId}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60 transition-colors"
        >
          <Send className="h-4 w-4" />
          {submitting ? "Submitting Complaint..." : "Submit Complaint"}
        </button>
      </form>

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => addPhotoFiles([file])}
      />

      <QrScannerModal
        open={qrOpen}
        assets={reportableAssets}
        allowManualEntry={currentUser.role === "technician" || currentUser.role === "admin"}
        onClose={() => setQrOpen(false)}
        onDetected={handleQrDetected}
      />
    </div>
  );
}
