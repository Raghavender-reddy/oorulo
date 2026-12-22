import { ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

export function LegalPage() {
  return (
    <div className="space-y-4 pb-24 md:mx-auto md:max-w-3xl md:pb-8">
      <div className="space-y-5 rounded-3xl border border-line bg-white p-5 shadow-2xs md:p-8">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-brand" />
          <h1 className="text-lg font-extrabold text-ink">Mana Oori Terms, Privacy &amp; Trust</h1>
        </div>

        <section className="space-y-1.5 text-xs leading-relaxed text-muted">
          <h2 className="text-sm font-bold text-ink">1. Service &amp; Ordering</h2>
          <p>
            Mana Oori delivers groceries, fresh produce, and local restaurant food within your
            town&apos;s delivery area during daily operating hours. Product prices, taxes,
            offers, and stock are confirmed when you place your order.
          </p>
          <p>
            You can pay at your door with Cash or UPI when your order arrives.
          </p>
        </section>

        <section className="space-y-1.5 text-xs leading-relaxed text-muted">
          <h2 className="text-sm font-bold text-ink">2. Cancellations &amp; Refunds</h2>
          <p>
            You can cancel any order for free before the store confirms and starts packing it.
            If an item is missing or damaged on delivery, or if you paid online and an order is
            cancelled, our support team processes a full refund.
          </p>
        </section>

        <section className="space-y-1.5 text-xs leading-relaxed text-muted">
          <h2 className="text-sm font-bold text-ink">3. Food Safety &amp; Quality</h2>
          <p>
            Every partner kitchen and local hub follows FSSAI hygiene and food-safety standards,
            with batch and expiry checks on packaged groceries.
          </p>
        </section>

        <section className="space-y-1.5 text-xs leading-relaxed text-muted">
          <h2 className="text-sm font-bold text-ink">4. Privacy &amp; Location</h2>
          <p>
            Your name, phone number, delivery addresses, and pinned map location are kept private
            and used only to check delivery availability, pack your order, and guide your rider.
          </p>
        </section>

        <section className="space-y-1.5 text-xs leading-relaxed text-muted">
          <h2 className="text-sm font-bold text-ink">5. Local Support</h2>
          <p>
            Need help with an order? Visit{' '}
            <Link to="/support" className="font-bold text-brand underline">
              Customer Support
            </Link>{' '}
            during daily store hours for quick assistance.
          </p>
        </section>
      </div>
    </div>
  );
}
