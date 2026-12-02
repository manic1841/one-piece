import { withReadPermission } from '@/application/common/readGuard';
import { ListFinancialPeriodsUseCase } from '@/application/monthly_close/use_cases/financialPeriodAccessUseCases';
import { listPortfolioSnapshotsUseCase } from '@/application/portfolio/use_cases/listPortfolioSnapshotsUseCase';
import { listPortfoliosUseCase } from '@/application/portfolio/use_cases/listPortfoliosUseCase';
import { listReportsUseCase } from '@/application/report/use_cases/listReportsUseCase';
import { type AuthContext } from '@/application/types';
import { aggregateSnapshots, completeMonthsOf, monthOf } from '@/domains/portfolio/snapshotMonthly';
import { cashCoverageOf } from '@/domains/report/analysisCoverage';
import { allPointsOf } from '@/domains/report/analysisPoints';
import { debtRatioOf, returnRateOf, savingsRateOf } from '@/domains/report/analysisRatios';
import {
  ANALYSIS_RANGES,
  type AnalysisGranularity,
  type AnalysisRange,
  RANGE_MONTHS,
  byMonth,
  monthCode,
} from '@/domains/report/analysisScale';
import { type FinancialReport, ReportType } from '@/domains/report/schemas';

import { EMPTY_KPIS, type FinancialAnalysisKpis, isBalanceSheet, isIncome } from './reportAnchor';
import { resolveReportAnchorUseCase } from './resolveReportAnchorUseCase';
import { rollUpFinancialAnalysisUseCase } from './rollUpFinancialAnalysisUseCase';

export type { AnalysisGranularity, AnalysisRange } from '@/domains/report/analysisScale';

interface AnalysisPointBase {
  yearMonth: string;
  /** The period is closed. A missing period record counts as not closed. */
  closed: boolean;
}

export interface NetWorthAnalysisPoint extends AnalysisPointBase {
  netWorth: number;
  assets: number;
  liabilities: number;
}

export interface IncomeAnalysisPoint extends AnalysisPointBase {
  income: number;
  expense: number;
  /** Null when `income <= 0`; a negative rate is a legitimate result. */
  savingsRate: number | null;
}

export interface CashFlowAnalysisPoint extends AnalysisPointBase {
  netCashFlow: number;
}

export interface AssetCompositionPoint extends AnalysisPointBase {
  /** Fixed denominator; the group values are shares of this total. */
  assetsTotal: number;
  cash: number;
  investment: number;
  property: number;
}

export interface InvestmentPerformancePoint extends AnalysisPointBase {
  gain: number;
  openingValue: number;
  /** Null when opening value is not positive. */
  returnRate: number | null;
}

export interface DebtLeveragePoint extends AnalysisPointBase {
  liabilities: number;
  assetsTotal: number;
  /** Null when total assets are not positive. */
  debtRatio: number | null;
  /** Investment exposure ÷ (investment market value + cash); null when snapshots are incomplete. */
  leverage: number | null;
}

export interface CashCoveragePoint extends AnalysisPointBase {
  /** Cash and bank assets, including time deposits. */
  cash: number;
  /** Average expense of this month and the two before it. */
  expenseAverage: number | null;
  /** Null when the three-month window is incomplete or the average is not positive. */
  coverageMonths: number | null;
}

export type { FinancialAnalysisKpis } from './reportAnchor';

export interface FinancialAnalysis {
  anchor: { yearMonth: string; closed: boolean } | null;
  kpis: FinancialAnalysisKpis;
  /** Distinct not-closed months inside the range, oldest first. */
  unclosedMonths: string[];
  range: AnalysisRange;
  /** Ranges that select a different set of months, in `ANALYSIS_RANGES` order. */
  availableRanges: AnalysisRange[];
  netWorthPoints: NetWorthAnalysisPoint[];
  assetCompositionPoints: AssetCompositionPoint[];
  investmentPerformancePoints: InvestmentPerformancePoint[];
  incomePoints: IncomeAnalysisPoint[];
  cashFlowPoints: CashFlowAnalysisPoint[];
  debtLeveragePoints: DebtLeveragePoint[];
  cashCoveragePoints: CashCoveragePoint[];
}

export interface GetFinancialAnalysisRequest {
  householdId: string;
  auth: AuthContext;
  range: AnalysisRange;
}

/** Drawable points for one block: in range, oldest first, each marked closed or not. */
const collectPoints = <TReport extends FinancialReport, TPoint extends AnalysisPointBase>(
  reports: TReport[],
  closedMonths: Set<string>,
  inRange: (month: string) => boolean,
  map: (report: TReport, closed: boolean) => TPoint,
  include: (report: TReport) => boolean = () => true,
): TPoint[] =>
  reports
    .filter((report) => inRange(report.yearMonth) && include(report))
    .sort((a, b) => byMonth(a.yearMonth, b.yearMonth))
    .map((report) => map(report, closedMonths.has(report.yearMonth)));

type CashFlowReport = Extract<FinancialReport, { type: typeof ReportType.CASH_FLOW }>;

const isCashFlow = (report: FinancialReport): report is CashFlowReport =>
  report.type === ReportType.CASH_FLOW;

/** One range per distinct set of months, preferring the requested range for its set. */
const buildAvailableRanges = (
  drawableMonths: string[],
  anchorYearMonth: string,
  requestedRange: AnalysisRange,
): AnalysisRange[] => {
  const representative = new Map<string, AnalysisRange>();
  for (const range of ANALYSIS_RANGES) {
    const signature = cutRange(drawableMonths, anchorYearMonth, range).join(',');
    if (!representative.has(signature) || range === requestedRange) {
      representative.set(signature, range);
    }
  }
  return ANALYSIS_RANGES.filter((range) => [...representative.values()].includes(range));
};

const cutRange = (months: string[], anchorYearMonth: string, range: AnalysisRange): string[] => {
  const anchorCode = monthCode(anchorYearMonth);
  if (range === 'all') {
    return months.filter((month) => monthCode(month) <= anchorCode);
  }
  const startCode = anchorCode - (RANGE_MONTHS[range] - 1);
  return months.filter((month) => {
    const code = monthCode(month);
    return code >= startCode && code <= anchorCode;
  });
};

/**
 * 歷史財務分析：把已產生報表與 portfolio snapshot 組裝成各區塊的可畫期間與 KPI。每個區塊只取自己有
 * 對應報表型別的月份，不檢查財務期間狀態（與儀表板的已關帳錨定刻意不同）；
 * 範圍終點固定錨點（最新有資產負債表的期間）。
 */
export class GetFinancialAnalysisWorkflow {
  private readonly listPeriods = new ListFinancialPeriodsUseCase();

  async execute({
    householdId,
    auth,
    range,
  }: GetFinancialAnalysisRequest): Promise<FinancialAnalysis> {
    const [reports, periods] = await withReadPermission(householdId, auth, () =>
      Promise.all([
        listReportsUseCase.execute({ householdId, auth, skipPermissionCheck: true }),
        this.listPeriods.execute({ householdId }),
      ]),
    );
    const closedMonths = new Set(
      periods.filter((period) => period.status === 'CLOSED').map((period) => period.yearMonth),
    );

    const byType = {
      balanceSheet: reports.filter(isBalanceSheet),
      income: reports.filter(isIncome),
      cashFlow: reports.filter(isCashFlow),
    };

    const resolved = resolveReportAnchorUseCase.execute({ reports, closedMonths });

    if (resolved === null) {
      return {
        anchor: null,
        kpis: EMPTY_KPIS,
        unclosedMonths: [],
        range,
        availableRanges: [],
        netWorthPoints: [],
        assetCompositionPoints: [],
        investmentPerformancePoints: [],
        incomePoints: [],
        cashFlowPoints: [],
        debtLeveragePoints: [],
        cashCoveragePoints: [],
      };
    }

    const portfolios = await listPortfoliosUseCase.execute({
      householdId,
      auth,
      skipPermissionCheck: true,
    });
    const snapshotsPerPortfolio = await Promise.all(
      portfolios.map((portfolio) =>
        listPortfolioSnapshotsUseCase.execute({
          householdId,
          portfolioId: portfolio.id,
          auth,
          skipPermissionCheck: true,
        }),
      ),
    );
    const snapshotsByMonth = aggregateSnapshots(snapshotsPerPortfolio.flat());
    // Household performance and leverage are only complete when every portfolio with
    // history also has that month's snapshot.
    const completeMonths = completeMonthsOf(
      snapshotsPerPortfolio.map((snapshots) => snapshots.map(monthOf)),
    );

    const { anchorReport, kpis } = resolved;
    const anchor = anchorReport.yearMonth;
    const anchorClosed = kpis.anchorClosed ?? false;
    const drawableMonths = [...new Set(reports.map((report) => report.yearMonth))].sort(byMonth);

    const inRange = (month: string): boolean => cutRange([month], anchor, range).length > 0;

    const netWorthPoints = collectPoints(
      byType.balanceSheet,
      closedMonths,
      inRange,
      (report, closed) => ({
        yearMonth: report.yearMonth,
        closed,
        netWorth: report.data.assets.total - report.data.liabilities.total,
        assets: report.data.assets.total,
        liabilities: report.data.liabilities.total,
      }),
    );
    const assetCompositionPoints = collectPoints(
      byType.balanceSheet,
      closedMonths,
      inRange,
      (report, closed) => ({
        yearMonth: report.yearMonth,
        closed,
        assetsTotal: report.data.assets.total,
        cash: report.data.assets.groups.cash?.total ?? 0,
        investment: report.data.assets.groups.investment?.total ?? 0,
        property: report.data.assets.groups.property?.total ?? 0,
      }),
      (report) => report.data.assets.total > 0,
    );
    const investmentPerformancePoints = collectPoints(
      byType.balanceSheet,
      closedMonths,
      inRange,
      (report, closed) => {
        const month = snapshotsByMonth.get(monthCode(report.yearMonth));
        const openingValue = month?.openingValue ?? 0;
        const gain = month?.gain ?? 0;
        return {
          yearMonth: report.yearMonth,
          closed,
          gain,
          openingValue,
          returnRate: returnRateOf(gain, openingValue),
        };
      },
      (report) => completeMonths.has(monthCode(report.yearMonth)),
    );
    const debtLeveragePoints = collectPoints(
      byType.balanceSheet,
      closedMonths,
      inRange,
      (report, closed) => {
        const month = snapshotsByMonth.get(monthCode(report.yearMonth));
        const assetsTotal = report.data.assets.total;
        const liabilities = report.data.liabilities.total;
        // Cash and bank assets are unleveraged and sit only in the denominator.
        const cash = report.data.assets.groups.cash?.total ?? 0;
        const denominator = (month?.marketValue ?? 0) + cash;
        return {
          yearMonth: report.yearMonth,
          closed,
          liabilities,
          assetsTotal,
          debtRatio: debtRatioOf(liabilities, assetsTotal),
          leverage:
            month !== undefined &&
            completeMonths.has(monthCode(report.yearMonth)) &&
            denominator > 0
              ? month.exposure / denominator
              : null,
        };
      },
      (report) => report.data.assets.total > 0,
    );
    const incomePoints = collectPoints(byType.income, closedMonths, inRange, (report, closed) => ({
      yearMonth: report.yearMonth,
      closed,
      income: report.data.incomeTotal,
      expense: report.data.expenseTotal,
      savingsRate: savingsRateOf(report.data.incomeTotal, report.data.expenseTotal),
    }));
    const cashFlowPoints = collectPoints(
      byType.cashFlow,
      closedMonths,
      inRange,
      (report, closed) => ({
        yearMonth: report.yearMonth,
        closed,
        netCashFlow: report.data.netCashChange,
      }),
    );
    // The trailing window may reach outside the range: the range only cuts the axis.
    const expenseByMonth = new Map(
      byType.income.map((report) => [monthCode(report.yearMonth), report.data.expenseTotal]),
    );
    const cashCoveragePoints = collectPoints(
      byType.balanceSheet,
      closedMonths,
      inRange,
      (report, closed) => {
        const cash = report.data.assets.groups.cash?.total ?? 0;
        return {
          yearMonth: report.yearMonth,
          closed,
          cash,
          ...cashCoverageOf(cash, report.yearMonth, expenseByMonth),
        };
      },
    );

    const unclosedMonths = [
      ...new Set(
        allPointsOf({
          netWorth: netWorthPoints,
          assetComposition: assetCompositionPoints,
          investmentPerformance: investmentPerformancePoints,
          income: incomePoints,
          cashFlow: cashFlowPoints,
          debtLeverage: debtLeveragePoints,
          cashCoverage: cashCoveragePoints,
        }).map((point) => point.yearMonth),
      ),
    ]
      .filter((month) => !closedMonths.has(month))
      .sort(byMonth);

    return {
      anchor: { yearMonth: anchor, closed: anchorClosed },
      kpis,
      unclosedMonths,
      range,
      availableRanges: buildAvailableRanges(drawableMonths, anchor, range),
      netWorthPoints,
      assetCompositionPoints,
      investmentPerformancePoints,
      incomePoints,
      cashFlowPoints,
      debtLeveragePoints,
      cashCoveragePoints,
    };
  }

  /**
   * Rescale the resolved analysis without another read. See `rollUpFinancialAnalysisUseCase`.
   */
  rollUp(analysis: FinancialAnalysis, granularity: AnalysisGranularity): FinancialAnalysis {
    return rollUpFinancialAnalysisUseCase.execute(analysis, granularity);
  }
}

export const getFinancialAnalysisWorkflow = new GetFinancialAnalysisWorkflow();
