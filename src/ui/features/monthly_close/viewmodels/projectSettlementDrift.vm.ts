import { type DriftAmount, diffAmount } from '@/domains/drift/schemas';

/**
 * 已存專案快照與即時結算預覽的四欄比對。
 *
 * 四個金額都走 `diffAmount`：相同即 UNCHANGED，不同則帶回已存值。專案列在
 * 「尚未結算」時沒有 baseline，`drift` 為 `null`。
 */
export interface ProjectSettlementDrift {
  openingBalance: DriftAmount;
  income: DriftAmount;
  expense: DriftAmount;
  closingBalance: DriftAmount;
}

export interface ProjectSettlementFigures {
  openingBalance: number;
  income: number;
  expense: number;
  closingBalance: number;
}

export type ProjectSettlementAmountKey = keyof ProjectSettlementFigures;

/** 把 persisted 快照與即時預覽配對；任一欄不同即代表快照已過期。 */
export const diffProjectSettlement = (
  preview: ProjectSettlementFigures,
  persisted: ProjectSettlementFigures,
): ProjectSettlementDrift => ({
  openingBalance: diffAmount(preview.openingBalance, persisted.openingBalance),
  income: diffAmount(preview.income, persisted.income),
  expense: diffAmount(preview.expense, persisted.expense),
  closingBalance: diffAmount(preview.closingBalance, persisted.closingBalance),
});
