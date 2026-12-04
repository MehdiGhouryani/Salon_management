import { describe, expect, it } from 'vitest';
import type { SalonOperationsReport } from '../../src/hooks/useSalonOps';
import { buildSalonOperationsReportExportRows } from '../../src/utils/salonOperationsReportExport';

const report: SalonOperationsReport = {
  success: true,
  range: { from: '2026-11-01', to: '2026-11-30' },
  summary: {
    totalAppointments: 7,
    pendingCount: 1,
    confirmedCount: 2,
    completedCount: 2,
    cancelledCount: 1,
    noShowCount: 1,
    collectedRevenue: 2400000,
    pendingCollectionRevenue: 900000,
    cancelledBookingValue: 350000,
    noShowBookingValue: 450000,
  },
  staff: [
    {
      staffId: 'staff-1',
      staffName: 'متخصص آزمایشی',
      totalAppointments: 4,
      pendingCount: 0,
      confirmedCount: 1,
      completedCount: 2,
      cancelledCount: 1,
      noShowCount: 0,
      collectedRevenue: 2400000,
      pendingCollectionRevenue: 450000,
      cancelledBookingValue: 350000,
      noShowBookingValue: 0,
    },
  ],
};

describe('salon operations report CSV rows', () => {
  it('exports the salon summary and specialist details in a consistent column shape', () => {
    const rows = buildSalonOperationsReportExportRows(report);

    expect(rows).toHaveLength(2);
    expect(Object.keys(rows[0])).toEqual(Object.keys(rows[1]));
    expect(rows[0]).toMatchObject({
      'نوع ردیف': 'خلاصه سالن',
      'نام': 'کل سالن',
      'از تاریخ': '2026-11-01',
      'تا تاریخ': '2026-11-30',
      'کل نوبت': 7,
      'درآمد وصول‌شده (تومان)': 2400000,
      'در انتظار تسویه (تومان)': 900000,
    });
    expect(rows[1]).toMatchObject({
      'نوع ردیف': 'متخصص',
      'نام': 'متخصص آزمایشی',
      'کل نوبت': 4,
      'تکمیل‌شده': 2,
      'لغوشده': 1,
      'درآمد وصول‌شده (تومان)': 2400000,
    });
  });

  it('keeps the salon summary exportable when there are no specialists in the range', () => {
    const rows = buildSalonOperationsReportExportRows({ ...report, staff: [] });

    expect(rows).toHaveLength(1);
    expect(rows[0]['نوع ردیف']).toBe('خلاصه سالن');
    expect(rows[0]['کل نوبت']).toBe(7);
  });
});
