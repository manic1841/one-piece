import { isDrifted } from '@/domains/drift/schemas';

import { type ProjectSettlementDrift } from './projectSettlementDrift.vm';

/**
 * PROJECT_SETTLEMENT 步驟的列形狀。
 *
 * 四個金額保持原始 number：格式化屬於呈現層（`NumberCell format={formatCurrency}`），
 * 預先轉字串會失去右對齊等寬與空值語意。
 */
export interface ProjectSettlementRow {
  projectId: string;
  projectName: string;
  /** 該月快照是否已存在（已結算）。 */
  settled: boolean;
  /** 即時 preview 的四個數字，確認後 persisted 快照即與之一致。 */
  openingBalance: number;
  income: number;
  expense: number;
  closingBalance: number;
  /**
   * 已存快照與即時 preview 的比對；`null` 代表尚未結算、沒有 baseline。
   * 存在但無差異時四欄皆為 UNCHANGED。
   */
  drift: ProjectSettlementDrift | null;
}

/** 任一大欄位與已存快照不同：快照過期，重新確認即覆蓋。 */
export const isRowStale = (row: ProjectSettlementRow): boolean =>
  row.drift !== null && Object.values(row.drift).some(isDrifted);

/** 表格整體是否有任何過期列。 */
export const hasAnyStaleRow = (rows: readonly ProjectSettlementRow[]): boolean =>
  rows.some(isRowStale);
