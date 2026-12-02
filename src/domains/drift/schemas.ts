/**
 * Generic preview-vs-persisted comparison vocabulary.
 *
 * A drift amount pairs the live **preview** value with the **persisted** value
 * frozen at confirmation time, so a surface can render both ends without
 * owning the comparison rules. Report drift and project-snapshot drift share
 * this shape; the per-domain comparison lives in the owning module.
 */

export const DRIFT_STATUS = {
  /** The row exists on both sides with the same amount. */
  UNCHANGED: 'UNCHANGED',
  /** Same row on both sides, different amount. */
  CHANGED: 'CHANGED',
  /** The preview has the row, the persisted record does not. */
  ADDED: 'ADDED',
  /** The persisted record has the row, the preview does not. */
  REMOVED: 'REMOVED',
  /** A parent row whose child row set changed (a child was added or removed). */
  RESTRUCTURED: 'RESTRUCTURED',
} as const;
export type DriftStatus = (typeof DRIFT_STATUS)[keyof typeof DRIFT_STATUS];

/** A single compared figure: the preview value plus what it drifted from. */
export interface DriftAmount {
  /** The value to render (the preview value). */
  amount: number;
  /**
   * The persisted value to show before the arrow, or `null` when the row is
   * new (rendered as `0 -> amount`) or when the amounts are equal.
   */
  previousAmount: number | null;
  status: DriftStatus;
}

export const unchangedAmount = (amount: number): DriftAmount => ({
  amount,
  previousAmount: null,
  status: DRIFT_STATUS.UNCHANGED,
});

/** Compare two figures. Equal amounts are unchanged, otherwise the preview wins. */
export const diffAmount = (preview: number, persisted: number): DriftAmount =>
  preview === persisted
    ? unchangedAmount(preview)
    : { amount: preview, previousAmount: persisted, status: DRIFT_STATUS.CHANGED };

/** Whether the figure drifted from the persisted record and needs the warning tone. */
export const isDrifted = (drift: DriftAmount | undefined): boolean =>
  drift !== undefined && drift.status !== DRIFT_STATUS.UNCHANGED;
