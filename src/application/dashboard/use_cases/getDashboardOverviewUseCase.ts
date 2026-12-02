import { withReadPermission } from '@/application/common/readGuard';
import { ListFinancialPeriodsUseCase } from '@/application/monthly_close/use_cases/financialPeriodAccessUseCases';
import { listPortfolioSnapshotsUseCase } from '@/application/portfolio/use_cases/listPortfolioSnapshotsUseCase';
import { listPortfoliosUseCase } from '@/application/portfolio/use_cases/listPortfoliosUseCase';
import { listReportsUseCase } from '@/application/report/use_cases/listReportsUseCase';
import { type AuthContext } from '@/application/types';
import { type Transaction } from '@/domains/ledger/schemas';
import { type PortfolioSnapshot } from '@/domains/portfolio/types/portfolio';
import { byMonth } from '@/domains/report/analysisScale';
import { ReportType } from '@/domains/report/schemas';
import { type FinancialReport } from '@/domains/report/schemas';
import { transactionRepository } from '@/infra/repositories/transactionRepository';

export interface DashboardNetWorthPoint {
  year: number;
  month: number;
  netAssets: number | null;
}

export interface DashboardCompositionItem {
  key: string;
  label: string;
  amount: number;
}

export interface DashboardComposition {
  assets: DashboardCompositionItem[];
  liabilities: DashboardCompositionItem[];
}

export interface DashboardCashFlowPoint {
  year: number;
  month: number;
  netCashFlow: number | null;
  /** Operating + investing + financing inflows; null without a report. */
  cashIn: number | null;
  /** Operating + investing + financing outflows; null without a report. */
  cashOut: number | null;
}

export interface DashboardAnchor {
  yearMonth: string;
  netWorth: number;
  assets: number;
  liabilities: number;
  composition: DashboardComposition;
  ytdBaseline: {
    yearMonth: string;
    netWorth: number;
  } | null;
  netWorthSeries: DashboardNetWorthPoint[];
}

export interface DashboardPulse {
  netCashFlow: number | null;
  investmentReturn: number | null;
  investmentLeverage: number | null;
  monthlyDebtPayment: number | null;
  investmentGain: number | null;
}

export interface DashboardOverview {
  anchor: DashboardAnchor | null;
  pulse: DashboardPulse | null;
  cashFlowSeries: DashboardCashFlowPoint[];
}

export interface GetDashboardOverviewRequest {
  householdId: string;
  auth: AuthContext;
}

const SERIES_LENGTH = 12;

type BalanceSheetReport = Extract<FinancialReport, { type: typeof ReportType.BALANCE_SHEET }>;
type CashFlowReport = Extract<FinancialReport, { type: typeof ReportType.CASH_FLOW }>;

const isBalanceSheet = (report: FinancialReport): report is BalanceSheetReport =>
  report.type === ReportType.BALANCE_SHEET;

const isCashFlow = (report: FinancialReport): report is CashFlowReport =>
  report.type === ReportType.CASH_FLOW;

const shiftMonth = (
  year: number,
  month: number,
  offset: number,
): { year: number; month: number } => {
  const total = year * 12 + (month - 1) + offset;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
};

const toYearMonth = ({ year, month }: { year: number; month: number }): string =>
  `${year}-${String(month).padStart(2, '0')}`;

const buildMonthWindow = (yearMonth: string): { start: Date; end: Date } => {
  const [year, month] = yearMonth.split('-').map(Number);
  return {
    start: new Date(year, month - 1, 1),
    end: new Date(year, month, 1),
  };
};

const buildTwelveMonthSlots = (anchorYearMonth: string): { year: number; month: number }[] => {
  const [anchorYear, anchorMonth] = anchorYearMonth.split('-').map(Number);
  const slots: { year: number; month: number }[] = [];
  for (let offset = -(SERIES_LENGTH - 1); offset <= 0; offset++) {
    slots.push(shiftMonth(anchorYear, anchorMonth, offset));
  }
  return slots;
};

const sumDebtPayments = (transactions: Transaction[]): number =>
  transactions.reduce((sum, transaction) => sum + (transaction.amount ?? 0), 0);

const sumItems = (items: { amount: number }[]): number =>
  items.reduce((sum, item) => sum + item.amount, 0);

export class GetDashboardOverviewUseCase {
  private readonly listPeriods = new ListFinancialPeriodsUseCase();

  async execute(request: GetDashboardOverviewRequest): Promise<DashboardOverview> {
    const { householdId, auth } = request;

    // One period query covers every candidate month: the old per-month loop paid a
    // serial round trip for each report before it could find the first CLOSED one.
    const [reports, periods] = await withReadPermission(householdId, auth, () =>
      Promise.all([
        listReportsUseCase.execute({ householdId, auth, skipPermissionCheck: true }),
        this.listPeriods.execute({ householdId }),
      ]),
    );

    const closedMonths = new Set(
      periods.filter((period) => period.status === 'CLOSED').map((period) => period.yearMonth),
    );
    const balanceSheets = reports
      .filter(isBalanceSheet)
      .sort((a, b) => byMonth(b.yearMonth, a.yearMonth));
    const anchorReport = balanceSheets.find((report) => closedMonths.has(report.yearMonth));

    if (!anchorReport) return { anchor: null, pulse: null, cashFlowSeries: [] };

    const pulse = await this.buildPulse(householdId, auth, anchorReport, reports);
    return {
      anchor: this.buildAnchor(anchorReport, balanceSheets),
      pulse,
      cashFlowSeries: this.buildCashFlowSeries(anchorReport.yearMonth, reports),
    };
  }

  private async buildPulse(
    householdId: string,
    auth: AuthContext,
    anchorReport: BalanceSheetReport,
    reports: FinancialReport[],
  ): Promise<DashboardPulse> {
    const anchorYearMonth = anchorReport.yearMonth;
    const [year, month] = anchorYearMonth.split('-').map(Number);
    const cashFlow = reports
      .filter(isCashFlow)
      .find((report) => report.yearMonth === anchorYearMonth);
    const { start, end } = buildMonthWindow(anchorYearMonth);

    // Portfolios and debt payments do not depend on each other; neither do the
    // per-portfolio snapshot queries.
    const [portfolios, debtPayments] = await Promise.all([
      listPortfoliosUseCase.execute({ householdId, auth, skipPermissionCheck: true }),
      transactionRepository.listDebtPaymentsByDateRange(householdId, start, end),
    ]);
    const snapshots: PortfolioSnapshot[] = (
      await Promise.all(
        portfolios.map((portfolio) =>
          listPortfolioSnapshotsUseCase.execute({
            householdId,
            portfolioId: portfolio.id,
            year,
            month,
            auth,
            skipPermissionCheck: true,
          }),
        ),
      )
    ).flat();

    const totalGain = snapshots.reduce(
      (sum, snapshot) => sum + (snapshot.performance?.gain ?? 0),
      0,
    );
    const totalOpeningValue = snapshots.reduce(
      (sum, snapshot) => sum + (snapshot.performance?.openingValue ?? 0),
      0,
    );

    let exposure = 0;
    let netValue = 0;
    for (const snapshot of snapshots) {
      for (const account of snapshot.accounts ?? []) {
        for (const holding of account.holdings ?? []) {
          const marketValue = holding.marketValue ?? 0;
          exposure += marketValue * (holding.leverage ?? 1);
          netValue += marketValue;
        }
      }
    }

    // Cash and bank assets are unleveraged: they sit only in the denominator so the
    // household leverage reflects the buffer against investment exposure.
    const cash = anchorReport.data.assets.groups.cash?.total ?? 0;

    return {
      netCashFlow: cashFlow ? cashFlow.data.netCashChange : null,
      investmentReturn:
        snapshots.length > 0 && totalOpeningValue > 0
          ? (totalGain / totalOpeningValue) * 100
          : null,
      investmentLeverage:
        snapshots.length > 0 && netValue + cash > 0 ? exposure / (netValue + cash) : null,
      monthlyDebtPayment: debtPayments.length > 0 ? sumDebtPayments(debtPayments) : null,
      investmentGain: snapshots.length > 0 ? totalGain : null,
    };
  }

  private buildAnchor(
    anchorReport: BalanceSheetReport,
    balanceSheets: BalanceSheetReport[],
  ): DashboardAnchor {
    const netAssetsByMonth = new Map(
      balanceSheets.map((report) => [
        report.yearMonth,
        report.data.assets.total - report.data.liabilities.total,
      ]),
    );

    const [anchorYear, anchorMonth] = anchorReport.yearMonth.split('-').map(Number);
    const netWorthSeries: DashboardNetWorthPoint[] = buildTwelveMonthSlots(
      anchorReport.yearMonth,
    ).map(({ year, month }) => ({
      year,
      month,
      netAssets: netAssetsByMonth.get(toYearMonth({ year, month })) ?? null,
    }));

    return {
      yearMonth: anchorReport.yearMonth,
      netWorth: netAssetsByMonth.get(anchorReport.yearMonth) ?? 0,
      assets: anchorReport.data.assets.total,
      liabilities: anchorReport.data.liabilities.total,
      composition: {
        assets: Object.entries(anchorReport.data.assets.groups).map(([key, group]) => ({
          key,
          label: group.label,
          amount: group.total,
        })),
        liabilities: Object.entries(anchorReport.data.liabilities.groups).map(([key, group]) => ({
          key,
          label: group.label,
          amount: group.total,
        })),
      },
      ytdBaseline: resolveYtdBaseline(anchorYear, anchorMonth, balanceSheets),
      netWorthSeries,
    };
  }

  private buildCashFlowSeries(
    anchorYearMonth: string,
    reports: FinancialReport[],
  ): DashboardCashFlowPoint[] {
    const cashFlowByMonth = new Map(
      reports.filter(isCashFlow).map((report) => [report.yearMonth, report.data]),
    );

    return buildTwelveMonthSlots(anchorYearMonth).map(({ year, month }) => {
      const data = cashFlowByMonth.get(toYearMonth({ year, month }));
      if (!data) {
        return { year, month, netCashFlow: null, cashIn: null, cashOut: null };
      }
      const groups = [data.operating, data.investing, data.financing];
      return {
        year,
        month,
        netCashFlow: data.netCashChange,
        cashIn: sumItems(groups.flatMap((group) => group.inflowItems)),
        cashOut: sumItems(groups.flatMap((group) => group.outflowItems)),
      };
    });
  }
}

const resolveYtdBaseline = (
  anchorYear: number,
  anchorMonth: number,
  balanceSheets: BalanceSheetReport[],
): DashboardAnchor['ytdBaseline'] => {
  const sameYearEarlier = balanceSheets.filter((report) => {
    const [year, month] = report.yearMonth.split('-').map(Number);
    return year === anchorYear && month < anchorMonth;
  });
  if (sameYearEarlier.length === 0) {
    return null;
  }

  const january = sameYearEarlier.find((report) => report.yearMonth.endsWith('-01'));
  const baselineReport =
    january ??
    sameYearEarlier.reduce((earliest, report) =>
      byMonth(report.yearMonth, earliest.yearMonth) < 0 ? report : earliest,
    );

  return {
    yearMonth: baselineReport.yearMonth,
    netWorth: baselineReport.data.assets.total - baselineReport.data.liabilities.total,
  };
};

export const getDashboardOverviewUseCase = new GetDashboardOverviewUseCase();
