import { describe, expect, it } from 'vitest';

import { DRIFT_STATUS } from '@/domains/drift/schemas';

import { type ProjectSettlementRow, hasAnyStaleRow, isRowStale } from './projectSettlement.vm';
import { diffProjectSettlement } from './projectSettlementDrift.vm';

const figures = { openingBalance: 1000, income: 5000, expense: 3000, closingBalance: 2000 };

const row = (overrides: Partial<ProjectSettlementRow> = {}): ProjectSettlementRow => ({
  projectId: 'p-1',
  projectName: '裝修',
  settled: true,
  ...figures,
  drift: null,
  ...overrides,
});

describe('diffProjectSettlement', () => {
  it('marks every equal figure unchanged', () => {
    const drift = diffProjectSettlement(figures, figures);

    expect(Object.values(drift).map((amount) => amount.status)).toEqual([
      DRIFT_STATUS.UNCHANGED,
      DRIFT_STATUS.UNCHANGED,
      DRIFT_STATUS.UNCHANGED,
      DRIFT_STATUS.UNCHANGED,
    ]);
  });

  it('carries the persisted value for a changed figure', () => {
    const drift = diffProjectSettlement(figures, { ...figures, expense: 0 });

    expect(drift.expense).toEqual({
      amount: 3000,
      previousAmount: 0,
      status: DRIFT_STATUS.CHANGED,
    });
  });
});

describe('isRowStale / hasAnyStaleRow', () => {
  it('treats a row with no baseline as not stale', () => {
    expect(isRowStale(row({ settled: false, drift: null }))).toBe(false);
  });

  it('treats an all-unchanged drift as not stale', () => {
    expect(isRowStale(row({ drift: diffProjectSettlement(figures, figures) }))).toBe(false);
  });

  it('detects a single drifted figure across the list', () => {
    const stale = row({ drift: diffProjectSettlement(figures, { ...figures, expense: 0 }) });

    expect(isRowStale(stale)).toBe(true);
    expect(hasAnyStaleRow([row(), stale])).toBe(true);
  });
});
