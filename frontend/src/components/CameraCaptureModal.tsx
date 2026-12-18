import React, { useEffect, useRef, useState } from "react";
import { Camera, QrCode, RefreshCw, Upload, X } from "lucide-react";
import type { Asset } from "../types";
import { useBackAction } from "../workspaceBack";

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
}

export function CameraCaptureModal({ open, onClose, onCapture }: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  useBackAction(open, onClose, 30);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError(null);

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Live camera API unavailable in this browser. Use device photo upload below.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        if (active) setStreaming(true);
      } catch {
        if (!active) return;
        streamRef.current?.getTracks().forEach((track) => track.stop());
        setError("Camera permission denied or no webcam detected. Choose a file from your device instead.");
      }
    }

    startCamera();
    return () => {
      active = false;
      setStreaming(false);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open]);

  if (!open) return null;

  const snapPhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-${Date.now()}.jpg`, { type: "image/jpeg" });
        onCapture(file);
        onClose();
      },
      "image/jpeg",
      0.9
    );
  };

  return (
    <div className="workspace-scroll-dialog fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs">
      <div className="max-h-full w-full min-w-0 max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-semibold text-slate-900">Capture Live Photo</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera dialog"
            className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-900 flex items-center justify-center">
            <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
            {!streaming && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-xs text-slate-300">
                <Camera className="mb-2 h-8 w-8 text-slate-400" />
                {error || "Initializing camera preview..."}
              </div>
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />

          <div className="flex flex-wrap items-stretch gap-2">
            <button
              type="button"
              disabled={!streaming}
              onClick={snapPhoto}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
            >
              <Camera className="h-4 w-4" />
              Snap Photo
            </button>
            <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
              <Upload className="h-4 w-4" />
              Device Camera / File
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onCapture(file);
                    onClose();
                  }
                }}
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

interface QrScannerModalProps {
  open: boolean;
  assets: Asset[];
  allowManualEntry?: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
}

export function QrScannerModal({ open, assets, allowManualEntry = false, onClose, onDetected }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [camStatus, setCamStatus] = useState("Looking for QR code...");
  const [hasCamera, setHasCamera] = useState(false);
  const callbacks = useRef({ onClose, onDetected });
  useBackAction(open, onClose, 30);

  useEffect(() => {
    callbacks.current = { onClose, onDetected };
  }, [onClose, onDetected]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setManualCode("");
    setCamStatus("Starting scanner…");
    let rafId = 0;
    let lastScan = -Infinity;

    async function init() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamStatus("Camera unavailable. Close the scanner to continue without it.");
        return;
      }
      try {
        const { default: jsQR } = await import("jsqr");
        if (cancelled) return;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        if (cancelled) return;
        setHasCamera(true);
        setCamStatus("Point camera at equipment QR sticker...");

        const tick = (now: number) => {
          if (cancelled) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState >= v.HAVE_CURRENT_DATA && v.videoWidth && now - lastScan >= 120) {
            lastScan = now;
            const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
            const width = Math.round(v.videoWidth * scale);
            const height = Math.round(v.videoHeight * scale);
            if (c.width !== width || c.height !== height) {
              c.width = width;
              c.height = height;
            }
            const ctx = c.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, width, height);
              const imgData = ctx.getImageData(0, 0, width, height);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height);
              if (decoded?.data) {
                callbacks.current.onDetected(decoded.data);
                callbacks.current.onClose();
                return;
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        if (cancelled) return;
        streamRef.current?.getTracks().forEach((track) => track.stop());
        setCamStatus("Scanner unavailable. Close the scanner to continue without it.");
      }
    }

    init();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      setHasCamera(false);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="workspace-scroll-dialog fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs">
      <div className="max-h-full w-full min-w-0 max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-semibold text-slate-900">Scan Equipment QR Code</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera dialog"
            className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-900 flex items-center justify-center">
            <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
            <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-dashed border-blue-400/80" />
            {!hasCamera && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/85 px-6 text-center text-xs text-slate-300">
                <RefreshCw className="mb-2 h-6 w-6 text-blue-400" />
                {camStatus}
              </div>
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />

          {allowManualEntry && <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode.trim()) {
                onDetected(manualCode.trim());
                onClose();
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="e.g. AST-PRN-03"
              aria-label="Asset tag"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Lookup
            </button>
          </form>}

          {assets.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-slate-500">
                Quick-Select Registered Equipment QR
              </p>
              <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {assets.map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => {
                      onDetected(asset.qr_payload);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-left text-xs hover:border-blue-400 hover:bg-blue-50/50"
                  >
                    <div>
                      <div className="font-semibold text-slate-800">{asset.name}</div>
                      <div className="text-slate-500">
                        {asset.building} · {asset.floor} · {asset.room}
                      </div>
                    </div>
                    <span className="font-mono font-semibold text-blue-600">{asset.asset_code}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
