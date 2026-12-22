export const STATUS_LIVE_REGION_ID = 'sr-status-region';

/**
 * Announces a polite status message through the shared visually hidden live region
 * without moving focus.
 */
export function announceStatus(message: string, options?: { force?: boolean }): void {
  if (typeof document === 'undefined') return;
  const region = document.getElementById(STATUS_LIVE_REGION_ID);
  if (!region) return;
  const trimmed = message.trim();
  if (!trimmed) return;
  if (region.textContent === trimmed) {
    if (!options?.force) return;
    region.textContent = '';
  }
  region.textContent = trimmed;
}
