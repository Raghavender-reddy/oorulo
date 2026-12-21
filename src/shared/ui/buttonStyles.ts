/**
 * Shared button role tokens built strictly on the Mana Oori @theme palette so
 * form submits, publish/sync actions, neutral edits, enable/disable toggles,
 * and destructive actions look visually distinct across every workspace.
 */

export const BTN_SUBMIT =
  'border border-brand bg-brand text-white shadow-xs hover:bg-cta disabled:border-line disabled:bg-disabled disabled:text-muted disabled:opacity-70';

export const BTN_ACTION_GOLD =
  'border border-gold bg-gold text-ink font-extrabold shadow-2xs hover:opacity-90 disabled:opacity-50';

export const BTN_SECONDARY =
  'border border-brand/50 bg-white text-brand font-bold hover:bg-tint disabled:opacity-50';

export const BTN_CANCEL =
  'border border-line bg-white text-muted hover:bg-disabled/60 hover:text-ink';

export const BTN_WARN =
  'border border-warn-ink/35 bg-warn-bg text-warn-ink hover:opacity-90 disabled:opacity-50';

export const BTN_DANGER =
  'border border-error/50 bg-error-bg text-error font-bold hover:bg-error hover:text-white disabled:opacity-40';

export const BTN_SUCCESS =
  'border border-success bg-success text-white font-bold hover:opacity-90 disabled:opacity-50';

/**
 * Distinct pill classes for Enable/Disable toggles:
 * active/enabled items show an outlined brand-teal pill on white; disabled/paused
 * items show an amber warning pill so neither blends into row backgrounds.
 */
export function toggleStatusButtonClass(isEnabled: boolean): string {
  return isEnabled
    ? 'border-2 border-cta bg-white text-brand font-extrabold hover:bg-tint disabled:opacity-50'
    : 'border border-warn-ink/35 bg-warn-bg text-warn-ink font-extrabold hover:opacity-90 disabled:opacity-50';
}
