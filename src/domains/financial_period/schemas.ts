import { z } from 'zod';

import { BaseSchema } from '@/shared/schemas/base';
import { TimestampSchema } from '@/shared/schemas/date';

// [DOMAIN ENTITY]
// FinancialPeriod is the minimal persisted workflow-state record for one
// closing period (ADR-0050). Stages follow the M1 stage model (ADR-0052);
// the listed order is normally UI guidance only. The one exception is the
// DEBT_REPAYMENT → PROJECT_SETTLEMENT pair, which is a data dependency: the
// project snapshot sums the month's DEBT_PAYMENT transactions into
// directExpenses, so running the project step first would persist a snapshot
// blind to every repayment (#382).
// Path: households/{householdId}/financialPeriods/{docId}, docId = yearMonth.
// No record means the period has not started closing.

export const CLOSE_STAGE_IDS = [
  'ACCOUNT_BALANCE',
  'SECURITIES_TRADE',
  'PORTFOLIO_CASH_FLOW',
  'DEBT_REPAYMENT',
  'PROJECT_SETTLEMENT',
  'COMPLETENESS_CHECK',
  'FINANCIAL_REPORTS',
  'CLOSE_PERIOD',
] as const;
export type CloseStageId = (typeof CLOSE_STAGE_IDS)[number];

export const CLOSE_STAGE_IDS_SET: ReadonlySet<string> = new Set(CLOSE_STAGE_IDS);

export const FinancialPeriodStatus = z.enum(['IN_PROGRESS', 'NEEDS_REVIEW', 'CLOSED']);
export type FinancialPeriodStatus = z.infer<typeof FinancialPeriodStatus>;

export const CloseStageStateSchema = z.object({
  status: z.enum(['PENDING', 'COMPLETED']),
  confirmedAt: TimestampSchema.optional(),
  confirmedBy: z.string().optional(),
});
export type CloseStageState = z.infer<typeof CloseStageStateSchema>;

export const FinancialPeriodCreateSchema = z.object({
  yearMonth: z.string().regex(/^\d{4}-\d{2}$/),
  status: FinancialPeriodStatus,
  stages: z
    .record(z.string(), CloseStageStateSchema)
    .refine((stages) => Object.keys(stages).every((stageId) => CLOSE_STAGE_IDS_SET.has(stageId)), {
      message: 'stages contain unknown stage IDs',
    }),
  /**
   * Legacy pause origin (ADR-0080 §17-18). New pauses are always cascade
   * demotions with a null value; only pre-ADR-0080 records still carry
   * `COMPLETENESS_CHECK`, which confirms back to IN_PROGRESS. The optional
   * nullable shape stays so old documents keep parsing.
   */
  reviewSourceStageId: z.enum(CLOSE_STAGE_IDS).nullable().optional(),
});
export type FinancialPeriodCreate = z.infer<typeof FinancialPeriodCreateSchema>;

export const FinancialPeriodSchema = BaseSchema.extend(FinancialPeriodCreateSchema.shape);
export type FinancialPeriod = z.infer<typeof FinancialPeriodSchema>;

export const buildFinancialPeriodDocId = (yearMonth: string): string => yearMonth;

export const initialStageStates = (): Record<string, CloseStageState> =>
  Object.fromEntries(CLOSE_STAGE_IDS.map((stageId) => [stageId, { status: 'PENDING' as const }]));
