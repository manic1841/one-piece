import React from 'react';

import { StatusGlyph } from '@/ui/components/StatusGlyph';
import {
  DataTable,
  DataTableCell,
  DataTableColGroup,
  DataTableHeadCell,
  DataTableHeadRow,
  DataTableRow,
  DataTableScrollArea,
  MobileDataField,
  MobileDataList,
  MobileDataRow,
  TableBody,
  TableHeader,
} from '@/ui/components/data-table';
import { MONTHLY_CLOSE_LABELS } from '@/ui/constants/monthlyClose';
import { CloseStageChrome } from '@/ui/features/monthly_close/components/CloseStageChrome';
import { CloseStageLoadError } from '@/ui/features/monthly_close/components/CloseStageLoadError';
import {
  type ProjectSettlementRow,
  hasAnyStaleRow,
} from '@/ui/features/monthly_close/viewmodels/projectSettlement.vm';
import { type ProjectSettlementAmountKey } from '@/ui/features/monthly_close/viewmodels/projectSettlementDrift.vm';
import {
  formatDriftAmountText,
  isDrifted,
} from '@/ui/features/monthly_close/viewmodels/reportDrift.vm';
import { formatCurrency } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';

/** 專案（含結算狀態）／期初餘額／收入／支出／期末餘額。 */
const COLUMN_WIDTHS = [30, 18, 18, 18, 16] as const;

interface CloseProjectSettlementStageProps {
  stepText: string;
  progressText: string;
  confirmedAtText: string | null;
  confirming: boolean;
  isReviewing: boolean;
  isConfirmable: boolean;
  isReadOnly: boolean;
  settlements: ProjectSettlementRow[];
  /** Set when the stage's own load failed; the stage shows no rows then. */
  loadErrorMessage?: string | null;
  onConfirm: () => void;
  onBackToCurrent: () => void;
}

/** 專案名＋結算狀態：桌機第一格與行動版的名稱列共用。 */
const ProjectName: React.FC<{ row: ProjectSettlementRow }> = ({ row }) => (
  <span className="flex min-w-0 items-center gap-1.5">
    <StatusGlyph type={row.settled ? 'verified' : 'review'} label="" />
    <span className="truncate text-xs text-foreground">{row.projectName}</span>
    {!row.settled && (
      <span className="shrink-0 text-[11px] text-warning">{MONTHLY_CLOSE_LABELS.UNSETTLED}</span>
    )}
  </span>
);

/** 一個金額欄：有 baseline 時顯示 `舊值 -> 新值` 並警示，否則只有預覽值。 */
const AmountText: React.FC<{ row: ProjectSettlementRow; field: ProjectSettlementAmountKey }> = ({
  row,
  field,
}) => {
  const drift = row.drift?.[field];
  return (
    <span
      className={cn(
        'font-mono text-sm tabular-nums',
        isDrifted(drift) ? 'text-warning' : 'text-foreground',
      )}
    >
      {drift ? formatDriftAmountText(drift) : formatCurrency(row[field])}
    </span>
  );
};

/**
 * PROJECT_SETTLEMENT：無輸入的唯讀步驟，列出每個 active 專案的結算狀態與四個
 * 即時 preview 金額。資料列不可點擊（沒有 detail 頁），因此不套用 interactive
 * 的 hover 呈現。
 */
export const CloseProjectSettlementStage: React.FC<CloseProjectSettlementStageProps> = ({
  stepText,
  progressText,
  confirmedAtText,
  confirming,
  isReviewing,
  isConfirmable,
  isReadOnly,
  settlements,
  loadErrorMessage = null,
  onConfirm,
  onBackToCurrent,
}) => (
  <CloseStageChrome
    stepText={stepText}
    progressText={progressText}
    confirmedAtText={confirmedAtText}
    confirming={confirming}
    isReviewing={isReviewing}
    isConfirmable={isConfirmable}
    isReadOnly={isReadOnly}
    showActions
    onConfirm={onConfirm}
    onBackToCurrent={onBackToCurrent}
  >
    {settlements.length === 0 ? (
      <p className="text-xs text-muted-foreground">{MONTHLY_CLOSE_LABELS.NO_PROJECTS}</p>
    ) : (
      <>
        {hasAnyStaleRow(settlements) && (
          <p className="text-xs text-muted-foreground">
            {MONTHLY_CLOSE_LABELS.PROJECT_STALE_CAPTION}
          </p>
        )}
        <DataTableScrollArea>
          <DataTable>
            <DataTableColGroup widths={COLUMN_WIDTHS} />
            <TableHeader>
              <DataTableHeadRow>
                <DataTableHeadCell className="pl-3">
                  {MONTHLY_CLOSE_LABELS.PROJECT}
                </DataTableHeadCell>
                <DataTableHeadCell align="number">
                  {MONTHLY_CLOSE_LABELS.PROJECT_OPENING_BALANCE}
                </DataTableHeadCell>
                <DataTableHeadCell align="number">
                  {MONTHLY_CLOSE_LABELS.INCOME_SECTION}
                </DataTableHeadCell>
                <DataTableHeadCell align="number">
                  {MONTHLY_CLOSE_LABELS.EXPENSE_SECTION}
                </DataTableHeadCell>
                <DataTableHeadCell align="number">
                  {MONTHLY_CLOSE_LABELS.CLOSING_BALANCE}
                </DataTableHeadCell>
              </DataTableHeadRow>
            </TableHeader>
            <TableBody>
              {settlements.map((row) => (
                <DataTableRow key={row.projectId}>
                  <DataTableCell className="pl-3">
                    <ProjectName row={row} />
                  </DataTableCell>
                  <DataTableCell align="number">
                    <AmountText row={row} field="openingBalance" />
                  </DataTableCell>
                  <DataTableCell align="number">
                    <AmountText row={row} field="income" />
                  </DataTableCell>
                  <DataTableCell align="number">
                    <AmountText row={row} field="expense" />
                  </DataTableCell>
                  <DataTableCell align="number">
                    <AmountText row={row} field="closingBalance" />
                  </DataTableCell>
                </DataTableRow>
              ))}
            </TableBody>
          </DataTable>
        </DataTableScrollArea>

        <MobileDataList>
          {settlements.map((row) => (
            <MobileDataRow key={row.projectId}>
              <ProjectName row={row} />
              <MobileDataField label={MONTHLY_CLOSE_LABELS.PROJECT_OPENING_BALANCE}>
                <AmountText row={row} field="openingBalance" />
              </MobileDataField>
              <MobileDataField label={MONTHLY_CLOSE_LABELS.INCOME_SECTION}>
                <AmountText row={row} field="income" />
              </MobileDataField>
              <MobileDataField label={MONTHLY_CLOSE_LABELS.EXPENSE_SECTION}>
                <AmountText row={row} field="expense" />
              </MobileDataField>
              <MobileDataField label={MONTHLY_CLOSE_LABELS.CLOSING_BALANCE}>
                <AmountText row={row} field="closingBalance" />
              </MobileDataField>
            </MobileDataRow>
          ))}
        </MobileDataList>
      </>
    )}
    <CloseStageLoadError message={loadErrorMessage} />
  </CloseStageChrome>
);
