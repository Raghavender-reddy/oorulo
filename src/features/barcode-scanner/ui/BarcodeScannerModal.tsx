import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Camera, CheckCircle2, Keyboard, Loader2, ScanBarcode, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';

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
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [manualFormat, setManualFormat] = useState<BarcodeScanResult['format']>('EAN_13');

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;
    setStatus('starting');
    setErrorMsg(null);

    const startScanner = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMsg('Camera API unavailable in this browser. Use manual barcode entry below.');
        return;
      }

      try {
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.QR_CODE,
        ]);
        const reader = new BrowserMultiFormatReader(hints);

        if (!videoRef.current || cancelled) return;

        const controls = await reader.decodeFromConstraints(
          {
            video: {
              facingMode: { ideal: 'environment' },
            },
          },
          videoRef.current,
          (result) => {
            if (result && !cancelled) {
              const code = result.getText().trim();
              if (code) {
                cancelled = true;
                controlsRef.current?.stop();
                onDetected({
                  code,
                  format: normalizeBarcodeFormat(String(result.getBarcodeFormat())),
                });
                onClose();
              }
            }
          },
        );

        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setStatus('scanning');
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(
            err instanceof Error
              ? `Camera permission or hardware error: ${err.message}`
              : 'Could not access rear camera. Enter barcode manually below.',
          );
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [isOpen, onClose, onDetected]);

  if (!isOpen) return null;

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
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4"
    >
      <div className="w-full max-w-md overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-slate-900">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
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
                <div className="h-32 w-56 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                <span className="absolute bottom-3 flex items-center gap-1.5 rounded-full bg-slate-900/80 px-3 py-1 text-[11px] font-semibold text-emerald-300">
                  <Camera className="h-3.5 w-3.5" />
                  Align EAN / UPC / Code-128 / QR inside box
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

          <form onSubmit={handleManualSubmit} className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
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
