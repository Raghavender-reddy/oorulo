import type { ReactNode } from 'react';

/**
 * Illustrative SVG artwork for the Mana Oori R_Home screen.
 * Shapes and coordinates are taken from the R_Home prototype.
 */

function BottleShape() {
  return (
    <>
      <path d="M27 6h10v10l7 9v29q0 4-4 4H24q-4 0-4-4V25l7-9z" fill="#F6C343" />
      <rect x="27" y="4" width="10" height="7" fill="#C53030" />
      <rect x="20" y="32" width="24" height="16" fill="#FFF3C4" />
      <circle cx="32" cy="40" r="5" fill="#DD6B20" />
    </>
  );
}

function MilkCartonShape() {
  return (
    <>
      <path
        d="M20 20l6-10h12l6 10v34a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4z"
        fill="#fff"
        stroke="#2B6CB0"
        strokeWidth="2"
      />
      <path d="M26 10h12v7H26z" fill="#2B6CB0" />
      <rect x="20" y="31" width="24" height="15" fill="#63B3ED" />
    </>
  );
}

function RiceBagShape() {
  return (
    <>
      <path d="M18 16h28l6 36q1 6-6 6H18q-7 0-6-6z" fill="#D9A25F" />
      <path d="M22 8h20l-3 8H25z" fill="#B7793A" />
      <ellipse cx="32" cy="38" rx="12" ry="10" fill="#FFF7E6" />
      <path d="M27 36l3 3M34 34l3 4M31 42l4 1" stroke="#B7793A" strokeWidth="2" />
    </>
  );
}

function LeafShape() {
  return (
    <>
      <path d="M32 56C8 46 8 20 32 8c24 12 24 38 0 48z" fill="#38A169" />
      <path d="M32 14v46M32 30l-10-8M32 40l11-9" stroke="#C6F6D5" strokeWidth="2.5" fill="none" />
    </>
  );
}

function TomatoShape() {
  return (
    <>
      <circle cx="32" cy="36" r="21" fill="#E53E3E" />
      <circle cx="24" cy="30" r="5" fill="#FC8181" />
      <path d="M32 17l-10-5 7 9-9 3 12 1 12-1-9-3 7-9z" fill="#2F855A" />
    </>
  );
}

function DosaShape() {
  return (
    <>
      <ellipse cx="32" cy="45" rx="28" ry="12" fill="#CBD5E0" />
      <path d="M8 40L50 14q9 2 8 14L20 48z" fill="#D69E2E" />
      <path d="M16 40l34-22" stroke="#F6E05E" strokeWidth="3" />
      <circle cx="46" cy="44" r="6" fill="#48BB78" />
    </>
  );
}

function BowlShape() {
  return (
    <>
      <path d="M6 32h52c0 16-11 26-26 26S6 48 6 32z" fill="#9C4221" />
      <path d="M10 32c2-14 12-20 22-20s20 6 22 20z" fill="#F6AD55" />
      <circle cx="24" cy="24" r="4" fill="#C53030" />
      <circle cx="40" cy="22" r="3" fill="#38A169" />
      <path d="M28 29l5-3M40 29l5-2" stroke="#FFF5D6" strokeWidth="2.5" />
    </>
  );
}

function CarrotShape() {
  return (
    <>
      <path d="M14 14c2 24 18 36 40 30 0 12-14 18-28 12S6 34 8 16z" fill="#F6D32D" />
      <path d="M8 16l4-7 4 5z" fill="#744210" />
    </>
  );
}

function DalPotShape() {
  return (
    <>
      <path
        d="M10 26c0-12 10-14 22-14s22 2 22 14c0 4-3 5-4 6v22H14V32c-1-1-4-2-4-6z"
        fill="#D9973F"
      />
      <path d="M19 30h26v19H19z" fill="#F7DDA8" />
    </>
  );
}

function MasalaBoxShape() {
  return (
    <>
      <path d="M16 10h32v46H16z" fill="#9B2C2C" />
      <circle cx="32" cy="38" r="12" fill="#ED8936" />
      <path d="M20 16h24v8H20z" fill="#FEEBC8" />
    </>
  );
}

function EggShape() {
  return (
    <>
      <ellipse cx="32" cy="35" rx="17" ry="22" fill="#F3D9B8" />
      <ellipse cx="26" cy="27" rx="4" ry="7" fill="#FFF3E0" />
    </>
  );
}

function CookieShape() {
  return (
    <>
      <circle cx="32" cy="32" r="24" fill="#D69E2E" />
      <circle cx="32" cy="32" r="17" fill="#ECC94B" />
      <path
        d="M26 26h1M38 26h1M26 38h1M38 38h1M32 32h1"
        stroke="#744210"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </>
  );
}

function SnackBagShape() {
  return (
    <>
      <path d="M16 8h32l-3 6 4 40-4 4H19l-4-4 4-40z" fill="#805AD5" />
      <circle cx="32" cy="34" r="11" fill="#F6E05E" />
    </>
  );
}

function JuiceBoxShape() {
  return (
    <>
      <path d="M19 18h26v40H19z" fill="#F6AD55" />
      <path d="M19 18l6-9h14l6 9z" fill="#DD6B20" />
      <circle cx="32" cy="38" r="10" fill="#FFFAF0" />
      <circle cx="32" cy="38" r="6" fill="#ED8936" />
    </>
  );
}

function CupShape() {
  return (
    <>
      <path d="M14 24h32v14c0 11-7 18-16 18s-16-7-16-18z" fill="#C53030" />
      <path d="M46 28c14-2 12 18-2 16" stroke="#C53030" strokeWidth="5" fill="none" />
      <ellipse cx="30" cy="24" rx="16" ry="4" fill="#B7791F" />
      <path
        d="M24 16c-5-6 5-7 0-13M36 16c-5-6 5-7 0-13"
        stroke="#A0AEC0"
        strokeWidth="2"
        fill="none"
      />
    </>
  );
}

function SweetBoxShape() {
  return (
    <>
      <path d="M18 8h28v48H18z" fill="#6B3A1F" />
      <path d="M32 10v28M20 20h24M20 30h24" stroke="#A0673F" strokeWidth="2" />
      <path d="M16 38h32v20H16z" fill="#6B46C1" />
    </>
  );
}

function SweetDiamondShape() {
  return (
    <>
      <path d="M32 8l20 24-20 24-20-24z" fill="#E2E8F0" />
      <path d="M32 16l13 16-13 16-13-16z" fill="#F6E05E" />
    </>
  );
}

function IceCreamShape() {
  return (
    <>
      <path d="M20 34h24L32 60z" fill="#D69E2E" />
      <circle cx="24" cy="28" r="11" fill="#F687B3" />
      <circle cx="40" cy="28" r="11" fill="#90CDF4" />
      <circle cx="32" cy="17" r="11" fill="#FAF089" />
    </>
  );
}

export function GroceryTileArt() {
  return (
    <svg width="96" height="48" viewBox="0 0 96 48" aria-hidden="true">
      <ellipse cx="48" cy="40" rx="38.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="10" y="10" width="33" height="33" viewBox="0 0 64 64">
        <BottleShape />
      </svg>
      <svg x="54" y="10" width="33" height="33" viewBox="0 0 64 64">
        <MilkCartonShape />
      </svg>
      <svg x="28" y="3" width="40" height="40" viewBox="0 0 64 64">
        <RiceBagShape />
      </svg>
    </svg>
  );
}

export function FoodTileArt() {
  return (
    <svg width="96" height="48" viewBox="0 0 96 48" aria-hidden="true">
      <ellipse cx="48" cy="40" rx="38.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="21" y="10" width="33" height="33" viewBox="0 0 64 64">
        <DosaShape />
      </svg>
      <svg x="39" y="3" width="40" height="40" viewBox="0 0 64 64">
        <BowlShape />
      </svg>
    </svg>
  );
}

export function BestOfferArt() {
  return (
    <svg width="124" height="104" viewBox="0 0 124 104" aria-hidden="true">
      <ellipse cx="62" cy="96" rx="49.6" ry="6" fill="#14261D" opacity=".13" />
      <svg x="7" y="36" width="66" height="66" viewBox="0 0 64 64">
        <BottleShape />
      </svg>
      <svg x="44" y="22" width="80" height="80" viewBox="0 0 64 64">
        <RiceBagShape />
      </svg>
    </svg>
  );
}

export function FreshOfferArt() {
  return (
    <svg width="124" height="104" viewBox="0 0 124 104" aria-hidden="true">
      <ellipse cx="62" cy="96" rx="49.6" ry="6" fill="#14261D" opacity=".13" />
      <svg x="7" y="36" width="66" height="66" viewBox="0 0 64 64">
        <LeafShape />
      </svg>
      <svg x="44" y="22" width="80" height="80" viewBox="0 0 64 64">
        <TomatoShape />
      </svg>
    </svg>
  );
}

export function BiryaniOfferArt() {
  return (
    <svg width="124" height="104" viewBox="0 0 124 104" aria-hidden="true">
      <ellipse cx="62" cy="96" rx="49.6" ry="6" fill="#14261D" opacity=".13" />
      <svg x="14" y="8" width="96" height="96" viewBox="0 0 64 64">
        <BowlShape />
      </svg>
    </svg>
  );
}

export function VegFruitsArt() {
  return (
    <svg width="76" height="68" viewBox="0 0 76 68" aria-hidden="true">
      <ellipse cx="38" cy="60" rx="30.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="3" y="33" width="30" height="30" viewBox="0 0 64 64">
        <CarrotShape />
      </svg>
      <svg x="43" y="33" width="30" height="30" viewBox="0 0 64 64">
        <TomatoShape />
      </svg>
      <svg x="20" y="27" width="36" height="36" viewBox="0 0 64 64">
        <LeafShape />
      </svg>
    </svg>
  );
}

export function RiceDalArt() {
  return (
    <svg width="76" height="68" viewBox="0 0 76 68" aria-hidden="true">
      <ellipse cx="38" cy="60" rx="30.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="4" y="23" width="40" height="40" viewBox="0 0 64 64">
        <DalPotShape />
      </svg>
      <svg x="27" y="15" width="49" height="49" viewBox="0 0 64 64">
        <RiceBagShape />
      </svg>
    </svg>
  );
}

export function OilMasalaArt() {
  return (
    <svg width="76" height="68" viewBox="0 0 76 68" aria-hidden="true">
      <ellipse cx="38" cy="60" rx="30.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="4" y="23" width="40" height="40" viewBox="0 0 64 64">
        <BottleShape />
      </svg>
      <svg x="27" y="15" width="49" height="49" viewBox="0 0 64 64">
        <MasalaBoxShape />
      </svg>
    </svg>
  );
}

export function DairyEggsArt() {
  return (
    <svg width="76" height="68" viewBox="0 0 76 68" aria-hidden="true">
      <ellipse cx="38" cy="60" rx="30.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="4" y="23" width="40" height="40" viewBox="0 0 64 64">
        <MilkCartonShape />
      </svg>
      <svg x="27" y="15" width="49" height="49" viewBox="0 0 64 64">
        <EggShape />
      </svg>
    </svg>
  );
}

export function SnacksArt() {
  return (
    <svg width="76" height="68" viewBox="0 0 76 68" aria-hidden="true">
      <ellipse cx="38" cy="60" rx="30.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="4" y="23" width="40" height="40" viewBox="0 0 64 64">
        <CookieShape />
      </svg>
      <svg x="27" y="15" width="49" height="49" viewBox="0 0 64 64">
        <SnackBagShape />
      </svg>
    </svg>
  );
}

export function DrinksArt() {
  return (
    <svg width="76" height="68" viewBox="0 0 76 68" aria-hidden="true">
      <ellipse cx="38" cy="60" rx="30.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="4" y="23" width="40" height="40" viewBox="0 0 64 64">
        <JuiceBoxShape />
      </svg>
      <svg x="27" y="15" width="49" height="49" viewBox="0 0 64 64">
        <CupShape />
      </svg>
    </svg>
  );
}

export function SweetsArt() {
  return (
    <svg width="76" height="68" viewBox="0 0 76 68" aria-hidden="true">
      <ellipse cx="38" cy="60" rx="30.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="4" y="23" width="40" height="40" viewBox="0 0 64 64">
        <SweetBoxShape />
      </svg>
      <svg x="27" y="15" width="49" height="49" viewBox="0 0 64 64">
        <SweetDiamondShape />
      </svg>
    </svg>
  );
}

export function IceCreamArt() {
  return (
    <svg width="76" height="68" viewBox="0 0 76 68" aria-hidden="true">
      <ellipse cx="38" cy="60" rx="30.4" ry="6" fill="#14261D" opacity=".13" />
      <svg x="8" y="5" width="60" height="60" viewBox="0 0 64 64">
        <IceCreamShape />
      </svg>
    </svg>
  );
}

function ProductArt({ children }: { readonly children: ReactNode }) {
  return (
    <svg width="100" height="92" viewBox="0 0 100 92" aria-hidden="true">
      <ellipse cx="50" cy="84" rx="40" ry="6" fill="#14261D" opacity=".13" />
      <svg x="8" y="7" width="84" height="84" viewBox="0 0 64 64">
        {children}
      </svg>
    </svg>
  );
}

export function RiceProductArt() {
  return (
    <ProductArt>
      <RiceBagShape />
    </ProductArt>
  );
}

export function OilProductArt() {
  return (
    <ProductArt>
      <BottleShape />
    </ProductArt>
  );
}

export function TomatoProductArt() {
  return (
    <ProductArt>
      <TomatoShape />
    </ProductArt>
  );
}

export function MilkProductArt() {
  return (
    <ProductArt>
      <MilkCartonShape />
    </ProductArt>
  );
}

export function GenericProductArt() {
  return (
    <ProductArt>
      <RiceBagShape />
    </ProductArt>
  );
}
