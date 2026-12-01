import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { Salon } from '../types/admin';

export type DashboardTrendRange = '7d' | '30d' | '12m';
export interface DashboardTrendPoint {
  date: string;
  totalAppointments: number;
  appointments: number;
  cancelled: number;
  noShow: number;
  bookingValue: number;
  collectedRevenue: number;
}
export interface DashboardSalon extends Salon {
  slug: string;
}
export interface AdminDashboardResponse {
  success: boolean;
  platform: {
    totalSalons: number;
    activeSalons: number;
    pendingSalons: number;
    suspendedSalons: number;
    trialSalons: number;
    totalUsers: number;
    activeStaffCount: number;
  };
  appointments: {
    totalAppointments: number;
    byStatus: { pending: number; confirmed: number; completed: number; cancelled: number; noShow: number };
    bookingValueThisMonth: number;
    collectedRevenueThisMonth: number;
  };
  supportTickets: {
    total: number;
    open: number;
    inProgress: number;
    resolved: number;
    closed: number;
  };
  smsDelivery: {
    total: number;
    accepted: number;
    failed: number;
    pending: number;
    periodDays: 30;
  };
  trend: {
    range: DashboardTrendRange;
    granularity: 'day' | 'month';
    startDate: string;
    endDate: string;
    items: DashboardTrendPoint[];
  };
  pendingQueue: { total: number; items: DashboardSalon[] };
}

export function useAdminDashboard(range: DashboardTrendRange, enabled: boolean) {
  const [data, setData] = useState<AdminDashboardResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    if (!enabled) return;
    const version = ++requestVersion.current;
    setLoading(true);
    setError('');
    try {
      const result = await api.get<AdminDashboardResponse>(`/api/admin/dashboard?range=${range}`);
      if (requestVersion.current === version) setData(result);
    } catch (err) {
      if (requestVersion.current === version) {
        setError(err instanceof ApiError ? err.message : 'دریافت داشبورد ناموفق بود.');
      }
    } finally {
      if (requestVersion.current === version) setLoading(false);
    }
  }, [enabled, range]);

  useEffect(() => {
    if (enabled) void load();
    else {
      requestVersion.current += 1;
      setData(null);
      setError('');
      setLoading(false);
    }
    return () => { requestVersion.current += 1; };
  }, [enabled, load]);

  return { data, loading, error, load };
}
