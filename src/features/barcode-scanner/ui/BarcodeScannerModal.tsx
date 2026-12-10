import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import {
  Camera,
  CheckCircle2,
  Flashlight,
  ImageUp,
  Keyboard,
  Loader2,
  ScanBarcode,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';

export interface BarcodeScanResult {
  readonly code: string;
  readonly format: 'EAN_13' | 'EAN_8' | 'UPC_A' | 'UPC_E' | 'CODE_128' | 'QR';
}

export function normalizeBarcodeFormat(rawFormat?: string): BarcodeScanResult['format'] {
  const upper = (rawFormat ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (upper.includes('EAN13')) return 'EAN_13';
  if (upper.includes('EAN8')) return 'EAN_8';
  if (upper.includes('UPCA')) return 'UPC_A';
  if (upper.includes('UPCE')) return 'UPC_E';
  if (upper.includes('CODE128')) return 'CODE_128';
  if (upper.includes('QR')) return 'QR';
  return 'EAN_13';
}

interface NativeDetectedBarcode {
  readonly rawValue?: string;
  readonly format?: string;
}

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<NativeDetectedBarcode[]>;
}

type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => NativeBarcodeDetector;

function getNativeBarcodeDetector(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor };
  return typeof win.BarcodeDetector === 'function' ? win.BarcodeDetector : null;
}

export interface BarcodeScannerModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onDetected: (result: BarcodeScanResult) => void;
  readonly title?: string;
}

export function BarcodeScannerModal({
  isOpen,
  onClose,
  onDetected,
  title = 'Scan Product Barcode',
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopZxingRef = useRef<(() => void) | null>(null);

  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [engineLabel, setEngineLabel] = useState('Camera');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [manualFormat, setManualFormat] = useState<BarcodeScanResult['format']>('EAN_13');

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let lastDetectAt = 0;
    setStatus('starting');
    setErrorMsg(null);
    setTorchOn(false);
    setTorchSupported(false);

    const stopAll = () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      stopZxingRef.current?.();
      stopZxingRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      trackRef.current = null;
    };

    const emitResult = (code: string, format?: string) => {
      if (cancelled) return;
      stopAll();
      onDetected({ code: code.trim(), format: normalizeBarcodeFormat(format) });
      onClose();
    };

    const startScanner = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMsg('Camera API unavailable. Scan from a photo or enter the barcode manually below.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const videoTrack = stream.getVideoTracks()[0] ?? null;
        trackRef.current = videoTrack;

        if (videoTrack) {
          const caps = (videoTrack.getCapabilities?.() ?? {}) as {
            torch?: boolean;
            focusMode?: string[];
          };
          setTorchSupported(Boolean(caps.torch));
          if (caps.focusMode?.includes('continuous')) {
            try {
              await videoTrack.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as unknown as MediaTrackConstraintSet],
              });
            } catch {
              // Ignore on devices rejecting continuous focus constraint
            }
          }
        }

        const videoEl = videoRef.current;
        if (!videoEl) {
          stopAll();
          return;
        }
        videoEl.srcObject = stream;
        await videoEl.play();

        const NativeDetector = getNativeBarcodeDetector();
        if (NativeDetector) {
          setEngineLabel('Hardware Scanner');
          setStatus('scanning');
          const detector = new NativeDetector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'],
          });

          const loop = async (now: number) => {
            if (cancelled || !videoEl) return;
            if (now - lastDetectAt >= 120 && videoEl.readyState >= 2) {
              lastDetectAt = now;
              try {
                const found = await detector.detect(videoEl);
                const first = found.find((b) => b.rawValue && b.rawValue.trim().length > 0);
                if (first?.rawValue) {
                  emitResult(first.rawValue, first.format);
                  return;
                }
              } catch {
                // Keep scanning next frame
              }
            }
            if (!cancelled) {
              rafId = requestAnimationFrame((ts) => {
                void loop(ts);
              });
            }
          };

          rafId = requestAnimationFrame((ts) => {
            void loop(ts);
          });
          return;
        }

        // Cross-browser ZXing fallback
        setEngineLabel('ZXing Scanner');
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.QR_CODE,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints);

        const controls = await reader.decodeFromVideoElement(videoEl, (result) => {
          if (result && !cancelled) {
            const code = result.getText().trim();
            if (code) {
              emitResult(code, String(result.getBarcodeFormat()));
            }
          }
        });

        if (cancelled) {
          controls.stop();
          return;
        }
        stopZxingRef.current = () => controls.stop();
        setStatus('scanning');
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(
            err instanceof Error
              ? `Camera unavailable (${err.message}). Use Photo Scan or Manual Entry below.`
              : 'Could not access rear camera. Use Photo Scan or Manual Entry below.',
          );
        }
      }
    };

    void startScanner();

    return () => {
      stopAll();
    };
  }, [isOpen, onClose, onDetected]);

  if (!isOpen) return null;

  const toggleTorch = async () => {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handlePhotoScan = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setErrorMsg(null);
    const objectUrl = URL.createObjectURL(file);

    try {
      const NativeDetector = getNativeBarcodeDetector();
      if (NativeDetector && typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(file);
        const detector = new NativeDetector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'],
        });
        const hits = await detector.detect(bitmap);
        bitmap.close?.();
        const first = hits.find((h) => h.rawValue && h.rawValue.trim().length > 0);
        if (first?.rawValue) {
          onDetected({
            code: first.rawValue.trim(),
            format: normalizeBarcodeFormat(first.format),
          });
          onClose();
          return;
        }
      }

      const hints = new Map();
      hints.set(DecodeHintType.TRY_HARDER, true);
      const reader = new BrowserMultiFormatReader(hints);
      const result = await reader.decodeFromImageUrl(objectUrl);
      const code = result.getText().trim();
      if (code) {
        onDetected({
          code,
          format: normalizeBarcodeFormat(String(result.getBarcodeFormat())),
        });
        onClose();
        return;
      }
      setErrorMsg('No readable barcode found in photo. Try clearer lighting or enter manually.');
    } catch {
      setErrorMsg('Could not decode barcode from image. Try clearer lighting or enter manually.');
    } finally {
      URL.revokeObjectURL(objectUrl);
      setPhotoBusy(false);
      e.target.value = '';
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    onDetected({ code: cleaned, format: manualFormat });
    setManualCode('');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4"
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">{title}</h2>
              <p className="text-[10px] font-medium text-slate-500">{engineLabel}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {torchSupported ? (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                aria-label="Toggle flashlight"
                className={`flex h-8 w-8 items-center justify-center rounded-full ${
                  torchOn ? 'bg-amber-400 text-slate-950' : 'bg-slate-100 text-slate-600'
                }`}
              >
                <Flashlight className="h-4 w-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scanner"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-3 p-4">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-slate-900">
            <video
              ref={videoRef}
              className="h-full w-full object-cover"
              playsInline
              muted
              autoPlay
            />
            {status === 'starting' ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/80 text-white">
                <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
                <p className="text-xs font-medium">Starting rear camera...</p>
              </div>
            ) : null}
            {status === 'scanning' ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-32 w-60 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                <span className="absolute bottom-3 flex items-center gap-1.5 rounded-full bg-slate-900/80 px-3 py-1 text-[11px] font-semibold text-emerald-300">
                  <Camera className="h-3.5 w-3.5" />
                  Hold steady over EAN / UPC / Code-128 / QR
                </span>
              </div>
            ) : null}
            {status === 'error' && errorMsg ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/90 p-5 text-center text-white">
                <Keyboard className="h-7 w-7 text-amber-400" />
                <p className="text-xs text-slate-200">{errorMsg}</p>
              </div>
            ) : null}
          </div>

          {errorMsg && status !== 'error' ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
              {errorMsg}
            </p>
          ) : null}

          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-emerald-300 bg-emerald-50/50 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50">
            <ImageUp className="h-4 w-4" />
            <span>{photoBusy ? 'Decoding barcode photo...' : 'Scan from Camera Photo / Image'}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handlePhotoScan(e)}
              className="hidden"
            />
          </label>

          <form onSubmit={handleManualSubmit} className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-bold text-slate-800">Manual Barcode Fallback</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Enter 8-13 digit barcode..."
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <select
                value={manualFormat}
                onChange={(e) => setManualFormat(e.target.value as BarcodeScanResult['format'])}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700"
              >
                <option value="EAN_13">EAN-13</option>
                <option value="EAN_8">EAN-8</option>
                <option value="UPC_A">UPC-A</option>
                <option value="UPC_E">UPC-E</option>
                <option value="CODE_128">Code 128</option>
                <option value="QR">QR</option>
              </select>
            </div>
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              Use Barcode
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
