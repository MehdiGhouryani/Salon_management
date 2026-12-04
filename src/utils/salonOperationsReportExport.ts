import type { SalonOperationsReport, SalonOperationsReportMetrics } from '../hooks/useSalonOps';

/**
 * Creates a flat, Excel-friendly export: one aggregate row for the salon and
 * one row per specialist. Numeric values remain numeric for spreadsheet use.
 */
export function buildSalonOperationsReportExportRows(
  report: SalonOperationsReport
): Record<string, unknown>[] {
  const buildRow = (
    rowType: string,
    name: string,
    totalAppointments: number,
    metrics: SalonOperationsReportMetrics
  ): Record<string, unknown> => ({
    'نوع ردیف': rowType,
    'نام': name,
    'از تاریخ': report.range.from,
    'تا تاریخ': report.range.to,
    'کل نوبت': totalAppointments,
    'نیازمند تأیید': metrics.pendingCount,
    'تأییدشده': metrics.confirmedCount,
    'تکمیل‌شده': metrics.completedCount,
    'لغوشده': metrics.cancelledCount,
    'عدم مراجعه': metrics.noShowCount,
    'درآمد وصول‌شده (تومان)': metrics.collectedRevenue,
    'در انتظار تسویه (تومان)': metrics.pendingCollectionRevenue,
    'ارزش نوبت لغوشده (تومان)': metrics.cancelledBookingValue,
    'ارزش نوبت عدم مراجعه (تومان)': metrics.noShowBookingValue,
  });

  return [
    buildRow('خلاصه سالن', 'کل سالن', report.summary.totalAppointments, report.summary),
    ...report.staff.map((member) =>
      buildRow('متخصص', member.staffName, member.totalAppointments, member)
    ),
  ];
}
