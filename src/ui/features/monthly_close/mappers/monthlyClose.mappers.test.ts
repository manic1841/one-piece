import { describe, expect, it } from 'vitest';

import { type FinancialPeriod, initialStageStates } from '@/domains/financial_period/schemas';

import { mapPeriodToPageVM } from './monthlyClose.mappers';

const authPeriod = (overrides: Partial<FinancialPeriod> = {}): FinancialPeriod => ({
  yearMonth: '2026-09',
  status: 'IN_PROGRESS',
  stages: initialStageStates(),
  reviewSourceStageId: null,
  id: '2026-09',
  createdBy: 'user@test.com',
  createdAt: new Date('2026-09-01T00:00:00Z'),
  updatedBy: 'user@test.com',
  updatedAt: new Date('2026-09-01T00:00:00Z'),
  ...overrides,
});

describe('mapPeriodToPageVM', () => {
  it('maps stage list with glyphs order and completed progress', () => {
    const period = authPeriod();
    period.stages.ACCOUNT_BALANCE = {
      status: 'COMPLETED',
      confirmedBy: 'user@test.com',
      confirmedAt: new Date('2026-09-16T08:00:00Z'),
    };
    period.stages.DEBT_REPAYMENT = { status: 'COMPLETED' };

    const vm = mapPeriodToPageVM(period);

    expect(vm.stages).toHaveLength(8);
    expect(vm.stages[0].stageId).toBe('ACCOUNT_BALANCE');
    expect(vm.stages[1].stageId).toBe('SECURITIES_TRADE');
    expect(vm.stages[0].isCompleted).toBe(true);
    expect(vm.stages[0].confirmedAtText).toContain('2026-09-16');
    expect(vm.completedCount).toBe(2);
    expect(vm.isActive).toBe(true);
    expect(vm.isClosed).toBe(false);
  });

  it('flags the review source stage when paused', () => {
    const period = authPeriod({
      status: 'NEEDS_REVIEW',
      reviewSourceStageId: 'COMPLETENESS_CHECK',
    });

    const vm = mapPeriodToPageVM(period);

    expect(vm.isPaused).toBe(true);
    expect(vm.reviewSourceStageId).toBe('COMPLETENESS_CHECK');
    expect(vm.reviewSourceLabel).toBeTruthy();
    const source = vm.stages.find((stage) => stage.stageId === 'COMPLETENESS_CHECK');
    expect(source?.isReviewSource).toBe(true);
  });

  it('marks a closed period as finalized', () => {
    const vm = mapPeriodToPageVM(authPeriod({ status: 'CLOSED' }));

    expect(vm.isClosed).toBe(true);
    expect(vm.isActive).toBe(false);
  });

  it('flags a project stage confirmed before a later debt repayment as stale', () => {
    const period = authPeriod();
    period.stages.DEBT_REPAYMENT = {
      status: 'COMPLETED',
      confirmedBy: 'user@test.com',
      confirmedAt: new Date('2026-09-16T09:00:00Z'),
    };
    // Confirmed before the repayment it depends on, despite sitting further
    // down the walk — the dependency, not the order, makes it stale (#382).
    period.stages.PROJECT_SETTLEMENT = {
      status: 'COMPLETED',
      confirmedBy: 'user@test.com',
      confirmedAt: new Date('2026-09-16T08:00:00Z'),
    };

    const vm = mapPeriodToPageVM(period);

    expect(vm.stages.find((stage) => stage.stageId === 'PROJECT_SETTLEMENT')?.isStale).toBe(true);
    expect(vm.stages.find((stage) => stage.stageId === 'DEBT_REPAYMENT')?.isStale).toBe(false);
  });
});
