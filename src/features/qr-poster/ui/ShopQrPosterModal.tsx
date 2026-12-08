import { Printer, QrCode, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

export interface ShopQrPosterModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly shopName: string;
  readonly townName: string;
  readonly townSlug: string;
  readonly shopSlug: string;
}

export function ShopQrPosterModal({
  isOpen,
  onClose,
  shopName,
  townName,
  townSlug,
  shopSlug,
}: ShopQrPosterModalProps) {
  if (!isOpen) {
    return null;
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://oorulo.app';
  const shopUrl = `${origin}/t/${townSlug}/shop/${shopSlug}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Printable shop QR poster"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 print:hidden">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900">Shop Counter QR Poster</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR poster"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border-4 border-emerald-600 bg-white p-6 text-center">
          <p className="text-xs font-extrabold tracking-widest text-emerald-700 uppercase">
            Order Online • Oorulo {townName}
          </p>
          <h3 className="mt-2 text-2xl font-extrabold text-slate-900">{shopName}</h3>
          <p className="mt-1 text-xs text-slate-600">
            Scan to browse live stock &amp; order with UPI or Cash
          </p>

          <div className="mt-5 inline-block rounded-2xl border border-slate-200 bg-white p-4">
            <QRCodeSVG value={shopUrl} size={184} fgColor="#0F172A" />
          </div>

          <p className="mt-4 break-all rounded-lg bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-500">
            {shopUrl}
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 print:hidden"
        >
          <Printer className="h-4 w-4" />
          Print Counter Poster
        </button>
      </div>
    </div>
  );
}
