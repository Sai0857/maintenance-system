import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { MapPin, Plus, Printer, QrCode, Wrench, X } from "lucide-react";
import { api } from "../api";
import type { Asset, Category, Employee } from "../types";

interface AssetsQrViewProps {
  currentUser: Employee;
  assets: Asset[];
  categories: Category[];
  onAssetCreated: () => void;
  onReportForAsset: (asset: Asset) => void;
}

function QrCanvasImage({ payload }: { payload: string }) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    QRCode.toDataURL(payload, { width: 160, margin: 1 }).then(setDataUrl).catch(() => {});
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
  onAssetCreated,
  onReportForAsset,
}: AssetsQrViewProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [printAsset, setPrintAsset] = useState<Asset | null>(null);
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

  const canManageAssets = currentUser.role === "admin" || currentUser.role === "manager";

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await api.adminCreateAsset({
        asset_code: code.trim().toUpperCase(),
        name: name.trim(),
        category_id: catId,
        building: building.trim(),
        floor: floor.trim(),
        room: room.trim(),
        workstation: workstation.trim() || undefined,
        serial_number: serialNumber.trim() || undefined,
      });
      setCode("");
      setName("");
      setRoom("");
      setWorkstation("");
      setSerialNumber("");
      setShowCreate(false);
      onAssetCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to register asset.");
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
            Print QR labels to attach on HVAC, printers, switchboards &amp; safety exits for instant
            one-scan reporting.
          </p>
        </div>
        {canManageAssets && (
          <button
            type="button"
            onClick={() => setShowCreate(!showCreate)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Register Equipment Asset
          </button>
        )}
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border border-blue-200 bg-white p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">New Equipment Asset</h3>
            <button type="button" onClick={() => setShowCreate(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          {error && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
          )}
          <div className="grid grid-cols-1 @min-[36rem]:grid-cols-3 gap-3 text-xs">
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Asset Code (e.g. AST-UPS-05)"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono uppercase"
            />
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Equipment Name"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
            <select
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
              value={building}
              onChange={(e) => setBuilding(e.target.value)}
              placeholder="Building"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
            <input
              required
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
              placeholder="Floor"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
            <input
              required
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
            {saving ? "Saving..." : "Save Asset & Generate QR"}
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 @min-[44rem]:grid-cols-2 @min-[68rem]:grid-cols-3 gap-4">
        {assets.map((asset) => (
          <div
            key={asset.id}
            className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
          >
            <div className="shrink-0 flex flex-col items-center gap-1.5">
              <QrCanvasImage payload={asset.qr_payload} />
              <span className="font-mono text-[10px] font-bold text-slate-600">
                {asset.asset_code}
              </span>
            </div>
            <div className="flex flex-1 flex-col justify-between min-w-0">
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
                <button
                  type="button"
                  onClick={() => onReportForAsset(asset)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                >
                  <Wrench className="h-3 w-3" />
                  Report Issue
                </button>
                <button
                  type="button"
                  onClick={() => setPrintAsset(asset)}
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
      {printAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xl space-y-4">
            <div className="flex items-center justify-between no-print">
              <span className="text-xs font-bold uppercase text-slate-400">Asset QR Sticker</span>
              <button type="button" aria-label="Close QR sticker" className="grid size-11 place-items-center rounded-lg hover:bg-slate-100" onClick={() => setPrintAsset(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="rounded-2xl border-2 border-dashed border-slate-300 p-5 flex flex-col items-center gap-2">
              <div className="text-[10px] font-bold uppercase tracking-widest text-blue-700">
                ECMMS · Scan to Report Issue
              </div>
              <QrCanvasImage payload={printAsset.qr_payload} />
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
              onClick={() => window.print()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white hover:bg-blue-700 no-print"
            >
              <Printer className="h-4 w-4" />
              Print Sticker
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
