import React, { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { MapPin, Plus, Printer, QrCode, Search, Wrench, X } from "lucide-react";
import { api } from "../api";
import { printDocument } from "../printDocument";
import { useBackAction } from "../workspaceBack";
import type { Asset, AssetRegistrationRequest, Category, Employee } from "../types";
import { formatRelativeTime, isReportableAsset } from "../utils";
import { QrScannerModal } from "./CameraCaptureModal";

interface AssetsQrViewProps {
  currentUser: Employee;
  assets: Asset[];
  categories: Category[];
  complaintCategories: Category[];
  refreshVersion: number;
  onAssetCreated: () => void;
  onReportForAsset: (asset: Asset) => void;
}

function QrCanvasImage({ payload }: { payload: string }) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    QRCode.toDataURL(payload, { width: 192, margin: 4 }).then(setDataUrl).catch(() => {});
  }, [payload]);

  if (!dataUrl) {
    return <div className="h-28 w-28 animate-pulse rounded-lg bg-slate-100" />;
  }
  return <img src={dataUrl} alt={payload} className="h-28 w-28 rounded-lg border border-slate-200" />;
}

export function AssetsQrView({
  currentUser,
  assets,
  categories,
  complaintCategories,
  refreshVersion,
  onAssetCreated,
  onReportForAsset,
}: AssetsQrViewProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [printAsset, setPrintAsset] = useState<Asset | null>(null);
  const [printError, setPrintError] = useState("");
  const [printing, setPrinting] = useState(false);
  const sticker = useRef<HTMLDivElement>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [catId, setCatId] = useState<number>(categories[0]?.id || 1);
  const [building, setBuilding] = useState("HQ Tower A");
  const [floor, setFloor] = useState("Floor 1");
  const [room, setRoom] = useState("");
  const [workstation, setWorkstation] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [requests, setRequests] = useState<AssetRegistrationRequest[]>([]);
  const [requestError, setRequestError] = useState("");
  const [requestRetry, setRequestRetry] = useState(0);
  const [notice, setNotice] = useState("");
  const [reviewingRequest, setReviewingRequest] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  useBackAction(Boolean(printAsset), () => setPrintAsset(null), 20);
  useBackAction(showCreate, () => { if (!saving) setShowCreate(false); }, 10);

  const isAdmin = currentUser.role === "admin";
  const canManageAssets = isAdmin || currentUser.role === "technician";
  const canSearch = canManageAssets;
  const searchTerm = search.trim().toLowerCase();
  const filteredAssets = assets.filter((asset) =>
    [asset.asset_code, asset.qr_payload, asset.name].some((value) =>
      value.toLowerCase().includes(searchTerm)
    )
  );
  const registeredCodes = new Set(assets.map((asset) => asset.asset_code.toUpperCase()));
  const pendingRequests = requests.filter((request) => !registeredCodes.has(request.details.asset_code));
  const handlePrint = async () => {
    if (!printAsset || !sticker.current || printing) return;
    setPrintError("");
    setPrinting(true);
    const label = sticker.current.cloneNode(true) as HTMLDivElement;
    try {
      const qr = await QRCode.toDataURL(printAsset.qr_payload, { width: 384, margin: 4 });
      const image = document.createElement("img");
      image.src = qr;
      image.alt = printAsset.asset_code;
      label.querySelector("[data-print-qr]")?.replaceChildren(image);
      await printDocument(`ECMMS Sticker ${printAsset.asset_code}`, label);
    } catch (error) {
      setPrintError(error instanceof Error ? error.message : "Couldn’t print the QR sticker.");
    } finally {
      setPrinting(false);
    }
  };
  const closeScanner = useCallback(() => setQrOpen(false), []);
  const fillCodeFromQr = useCallback((value: string) => {
    const identity = value.trim().replace(/^ECMM-ASSET:/i, "").trim().toUpperCase();
    if (identity.length < 2 || identity.length > 50) {
      setError("This QR code does not contain a valid asset identity. Enter the product code manually.");
      return;
    }
    setCode(identity);
    setError(null);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    let loading = false;
    async function refreshRequests() {
      if (loading) return;
      loading = true;
      try {
        const items = await api.assetRegistrationRequests();
        if (active) {
          setRequests(items);
          setRequestError("");
        }
      } catch (err) {
        if (active) setRequestError(err instanceof Error ? err.message : "Could not load QR requests.");
      } finally {
        loading = false;
      }
    }
    void refreshRequests();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refreshRequests();
    }, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isAdmin, requestRetry, refreshVersion]);

  const reviewRequest = ({ details }: AssetRegistrationRequest) => {
    setReviewingRequest(true);
    setCode(details.asset_code);
    setName(details.name);
    setCatId(details.category_id);
    setBuilding(details.building);
    setFloor(details.floor);
    setRoom(details.room);
    setWorkstation(details.workstation || "");
    setSerialNumber(details.serial_number || "");
    setError(null);
    setNotice("");
    setShowCreate(true);
    requestAnimationFrame(() => document.getElementById("asset-code")?.focus());
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice("");
    setSaving(true);
    try {
      const details = {
        asset_code: code.trim().toUpperCase(),
        name: name.trim(),
        category_id: catId,
        building: building.trim(),
        floor: floor.trim(),
        room: room.trim(),
        workstation: workstation.trim() || undefined,
        serial_number: serialNumber.trim() || undefined,
      };
      if (canManageAssets) {
        await api.adminCreateAsset(details);
        setRequests((remaining) => remaining.filter((request) => request.details.asset_code !== details.asset_code));
        if (canSearch) setSearch(details.asset_code);
        setNotice(`Registered ${details.asset_code} and generated its QR label.`);
        onAssetCreated();
      } else {
        await api.requestAssetRegistration(details);
        setNotice(`Request for ${details.asset_code} sent to the administrator.`);
      }
      setCode("");
      setName("");
      setRoom("");
      setWorkstation("");
      setSerialNumber("");
      setReviewingRequest(false);
      setShowCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your QR registration.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <QrCode className="h-5 w-5 text-blue-600" />
            QR-Tagged Equipment &amp; Location Registry
          </h2>
          <p className="text-xs text-slate-500">
            Scan a label to report an IT issue with the equipment and location already filled in.
          </p>
        </div>
          <button
            type="button"
            onClick={() => {
              if (!showCreate && reviewingRequest) {
                setReviewingRequest(false);
                setCode("");
                setName("");
                setRoom("");
                setWorkstation("");
                setSerialNumber("");
              }
              setShowCreate(!showCreate);
              setError(null);
              setNotice("");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            {canManageAssets ? "Add New Product" : "Request New QR Asset"}
          </button>
      </div>

      {notice && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>}

      {isAdmin && (pendingRequests.length > 0 || requestError) && (
        <section className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <h3 className="text-sm font-bold text-amber-950">Pending QR Registration Requests</h3>
          {requestError && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-rose-700">
              <span>Could not load QR registration requests. {requestError}</span>
              <button type="button" className="font-semibold underline" onClick={() => setRequestRetry((retry) => retry + 1)}>
                Retry QR requests
              </button>
            </div>
          )}
          {pendingRequests.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">{item.details.asset_code} · {item.details.name}</p>
                <p className="text-xs text-slate-600">
                  {item.details.building} · {item.details.floor} · {item.details.room}
                </p>
                <p className="text-xs text-slate-600">
                  {item.requester.full_name} · {formatRelativeTime(item.created_at)}
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => reviewRequest(item)}
                className="rounded-lg bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-200"
              >
                Review Request
              </button>
            </div>
          ))}
        </section>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border border-blue-200 bg-white p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">{canManageAssets ? "Add New Product" : "QR Registration Request"}</h3>
            <button type="button" aria-label="Close QR form" onClick={() => setShowCreate(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          {error && (
            <div role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
          )}
          {!reviewingRequest && (
            <button type="button" onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-800">
              <QrCode className="h-4 w-4" /> Scan QR to Fill Product Code
            </button>
          )}
          <div className="grid grid-cols-1 @min-[36rem]:grid-cols-3 gap-3 text-xs">
            <input
              required
              id="asset-code"
              aria-label="Asset code"
              minLength={2}
              maxLength={50}
              readOnly={reviewingRequest}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Asset Code (e.g. AST-UPS-05)"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono uppercase"
            />
            <input
              required
              aria-label="Equipment name"
              minLength={2}
              maxLength={160}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Equipment Name"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
            <select
              aria-label="Equipment category"
              value={catId}
              onChange={(e) => setCatId(Number(e.target.value))}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              required
              aria-label="Building"
              maxLength={100}
              value={building}
              onChange={(e) => setBuilding(e.target.value)}
              placeholder="Building"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
            <input
              required
              aria-label="Floor"
              maxLength={50}
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
              placeholder="Floor"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
            <input
              required
              aria-label="Room or area"
              maxLength={80}
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              placeholder="Room / Area"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
          >
            {saving ? "Saving..." : canManageAssets ? "Save Asset & Generate QR" : "Send Request to Admin"}
          </button>
        </form>
      )}

      {canSearch && <label className="relative block">
        <Search className="absolute left-3 top-3 h-4 w-4 text-slate-500" aria-hidden="true" />
        <input
          type="search"
          aria-label="Search by QR number or product name"
          placeholder="Search by QR number or product name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3 pl-9 text-sm"
        />
      </label>}
      {filteredAssets.length === 0 && (
        <p role="status" className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">
          {searchTerm ? "No assets match your search." : "No QR assets have been registered yet."}
        </p>
      )}
      <div className="grid grid-cols-1 @min-[44rem]:grid-cols-2 @min-[68rem]:grid-cols-3 gap-4">
        {filteredAssets.map((asset) => (
          <div
            key={asset.id}
            className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
          >
            <div className="w-28 shrink-0 flex flex-col items-center gap-1.5 wrap-anywhere text-center">
              <QrCanvasImage payload={asset.qr_payload} />
              <span className="font-mono text-[10px] font-bold text-slate-600">
                {asset.asset_code}
              </span>
            </div>
            <div className="flex flex-1 flex-col justify-between min-w-0 wrap-anywhere">
              <div>
                <span className="inline-block rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                  {asset.category?.name}
                </span>
                <h3 className="mt-1.5 text-sm font-bold text-slate-900 line-clamp-2">
                  {asset.name}
                </h3>
                <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {asset.building} · {asset.floor} · {asset.room}
                  </span>
                </p>
                {asset.serial_number && (
                  <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                    S/N: {asset.serial_number}
                  </p>
                )}
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {isReportableAsset(asset, complaintCategories) ? <button
                  type="button"
                  onClick={() => onReportForAsset(asset)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                >
                  <Wrench className="h-3 w-3" />
                  Report Issue
                </button> : <span className="self-center text-xs text-slate-500">IT reporting unavailable</span>}
                <button
                  type="button"
                  onClick={() => {
                    setPrintError("");
                    setPrintAsset(asset);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Printer className="h-3 w-3" />
                  Sticker
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Printable QR Sticker Modal */}
      <QrScannerModal open={qrOpen} assets={[]} onClose={closeScanner} onDetected={fillCodeFromQr} />
      {printAsset && (
        <div className="workspace-scroll-dialog fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs">
          <div role="dialog" aria-modal="true" aria-label="Asset QR Sticker" className="max-h-full w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-2xl space-y-4 sm:p-6">
            <div className="flex items-center justify-between no-print">
              <span className="text-xs font-bold uppercase text-slate-400">Asset QR Sticker</span>
              <button type="button" aria-label="Close QR sticker" className="grid size-11 place-items-center rounded-lg hover:bg-slate-100" onClick={() => setPrintAsset(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div ref={sticker} className="qr-label rounded-2xl border-2 border-dashed border-slate-300 p-5 flex flex-col items-center gap-2">
              <div className="text-[10px] font-bold uppercase tracking-widest text-blue-700">
                ECMMS · Scan to Report Issue
              </div>
              <div data-print-qr><QrCanvasImage key={printAsset.qr_payload} payload={printAsset.qr_payload} /></div>
              <div className="font-mono text-sm font-bold text-slate-900">
                {printAsset.asset_code}
              </div>
              <div className="text-xs font-semibold text-slate-800">{printAsset.name}</div>
              <div className="text-[11px] text-slate-500">
                {printAsset.building} · {printAsset.floor} · {printAsset.room}
              </div>
            </div>
            <button
              type="button"
              onClick={handlePrint}
              disabled={printing}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50 no-print"
            >
              <Printer className="h-4 w-4" />
              {printing ? "Preparing…" : "Print Sticker"}
            </button>
            {printError && <p role="alert" className="text-sm text-rose-700">{printError}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
