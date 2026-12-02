import { describe, expect, it } from 'vitest';

import { CLOSE_STAGE_IDS } from '@/domains/financial_period/schemas';

import {
  type ConfirmableStageTarget,
  isStageConfirmable,
  resolveDisplayedStageId,
  resolveGoToResetRange,
  resolveNextStageId,
  resolvePositionText,
  resolveStepText,
} from './monthlyClose.vm';

describe('resolveDisplayedStageId', () => {
  it('defaults a closed period to the Close Period summary as the read-only record', () => {
    expect(
      resolveDisplayedStageId({
        isClosed: true,
        viewingStageId: null,
        currentStageId: 'ACCOUNT_BALANCE',
      }),
    ).toBe('CLOSE_PERIOD');
  });

  it('honors the viewed stage in a closed period so pipeline review works', () => {
    expect(
      resolveDisplayedStageId({
        isClosed: true,
        viewingStageId: 'FINANCIAL_REPORTS',
        currentStageId: null,
      }),
    ).toBe('FINANCIAL_REPORTS');
  });

  it('defaults to the walk position while paused instead of the review source', () => {
    expect(
      resolveDisplayedStageId({
        isClosed: false,
        viewingStageId: null,
        currentStageId: 'ACCOUNT_BALANCE',
      }),
    ).toBe('ACCOUNT_BALANCE');
  });

  it('honors the viewed stage while paused so GO TO stage jumps work', () => {
    expect(
      resolveDisplayedStageId({
        isClosed: false,
        viewingStageId: 'DEBT_REPAYMENT',
        currentStageId: 'ACCOUNT_BALANCE',
      }),
    ).toBe('DEBT_REPAYMENT');
  });

  it('honors the viewed stage while not paused', () => {
    expect(
      resolveDisplayedStageId({
        isClosed: false,
        viewingStageId: 'PORTFOLIO_CASH_FLOW',
        currentStageId: 'COMPLETENESS_CHECK',
      }),
    ).toBe('PORTFOLIO_CASH_FLOW');
  });

  it('falls back to the current stage when nothing is viewed', () => {
    expect(
      resolveDisplayedStageId({
        isClosed: false,
        viewingStageId: null,
        currentStageId: 'SECURITIES_TRADE',
      }),
    ).toBe('SECURITIES_TRADE');
  });
});

describe('resolveStepText', () => {
  it('formats the step number and label for a displayed stage', () => {
    const stages = CLOSE_STAGE_IDS.map((stageId) => ({ stageId, label: stageId }));

    expect(resolveStepText(stages, 'COMPLETENESS_CHECK')).toBe('06 COMPLETENESS_CHECK');
  });

  it('returns null for an unknown stage', () => {
    expect(resolveStepText([], 'ACCOUNT_BALANCE')).toBeNull();
  });
});

describe('resolvePositionText', () => {
  const stages = CLOSE_STAGE_IDS.map((stageId) => ({ stageId }));

  it('follows the viewed stage in a closed period so progress matches the step header', () => {
    expect(
      resolvePositionText(stages, null, true, CLOSE_STAGE_IDS.length, 'PORTFOLIO_CASH_FLOW'),
    ).toBe('03 / 08');
  });

  it('shows the final position for a closed period with no viewed stage', () => {
    expect(resolvePositionText(stages, null, true, CLOSE_STAGE_IDS.length, null)).toBe('08 / 08');
  });

  it('keeps the walk position while not paused', () => {
    expect(
      resolvePositionText(stages, 'ACCOUNT_BALANCE', false, CLOSE_STAGE_IDS.length, null),
    ).toBe('01 / 08');
  });
});

describe('resolveGoToResetRange', () => {
  it('derives the reset range from the target stage index', () => {
    const stages = CLOSE_STAGE_IDS.map((stageId) => ({ stageId }));

    expect(resolveGoToResetRange(stages, 'DEBT_REPAYMENT', 8)).toBe('04-08');
  });

  it('falls back to step 01 for an unknown stage', () => {
    expect(resolveGoToResetRange([], 'ACCOUNT_BALANCE', 8)).toBe('01-08');
  });
});

describe('resolveNextStageId', () => {
  it('advances from FINANCIAL_REPORTS to CLOSE_PERIOD without the page naming it', () => {
    expect(resolveNextStageId('FINANCIAL_REPORTS')).toBe('CLOSE_PERIOD');
  });

  it('returns null at the end of the walk', () => {
    expect(resolveNextStageId('CLOSE_PERIOD')).toBeNull();
  });

  it('returns null when there is no displayed stage', () => {
    expect(resolveNextStageId(null)).toBeNull();
  });
});

describe('isStageConfirmable', () => {
  const target = (overrides: Partial<ConfirmableStageTarget> = {}): ConfirmableStageTarget => ({
    isClosed: false,
    isPaused: false,
    currentStageId: 'ACCOUNT_BALANCE',
    stage: { stageId: 'ACCOUNT_BALANCE', isCompleted: false },
    ...overrides,
  });

  it('offers confirm on the pending walk position', () => {
    expect(isStageConfirmable(target())).toBe(true);
  });

  it('refuses every stage on a closed period', () => {
    expect(
      isStageConfirmable(
        target({ isClosed: true, stage: { stageId: 'ACCOUNT_BALANCE', isCompleted: true } }),
      ),
    ).toBe(false);
  });

  it('refuses when there is no displayed stage', () => {
    expect(isStageConfirmable(target({ stage: null }))).toBe(false);
  });

  it('while paused, refuses a stage that is not the walk position', () => {
    expect(
      isStageConfirmable(
        target({
          isPaused: true,
          currentStageId: 'ACCOUNT_BALANCE',
          stage: { stageId: 'DEBT_REPAYMENT', isCompleted: true },
        }),
      ),
    ).toBe(false);
  });

  it('while paused, still offers the walk position', () => {
    expect(isStageConfirmable(target({ isPaused: true }))).toBe(true);
  });

  it('refuses a completed stage whose confirm writes nothing (COMPLETENESS_CHECK)', () => {
    expect(
      isStageConfirmable(target({ stage: { stageId: 'COMPLETENESS_CHECK', isCompleted: true } })),
    ).toBe(false);
  });

  it('re-offers a completed stage whose confirm overwrites the same key', () => {
    expect(
      isStageConfirmable(target({ stage: { stageId: 'ACCOUNT_BALANCE', isCompleted: true } })),
    ).toBe(true);
  });

  it('allows out-of-order confirm outside a pause', () => {
    expect(
      isStageConfirmable(
        target({
          currentStageId: 'ACCOUNT_BALANCE',
          stage: { stageId: 'PROJECT_SETTLEMENT', isCompleted: false },
        }),
      ),
    ).toBe(true);
  });
});
