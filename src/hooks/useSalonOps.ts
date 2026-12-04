/**
 * NobatAra Salon Operational Data Hook (Phase 12).
 *
 * ONE server-backed data layer for the entire Salon panel: profile,
 * appointments, services, staff, working hours/exceptions, customers and
 * dashboard stats — all through the centralized API client with loading,
 * error and reload semantics. Every mutation refreshes the affected lists
 * from the server (no local-only success), and toasts fire only after the
 * server confirms.
 *
 * The salon scope comes from the authenticated identity: the UI passes the
 * slug/id it is VIEWING, but the server enforces membership on /api/salon/*
 * (403 FORBIDDEN_SALON_ACCESS for non-members) — client state is never trusted.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { CustomerBooking } from '../types/admin';
import type {
  BookingAvailability,
  BookingAvailabilityRequest,
  BookingAvailabilityResult,
} from '../types/booking';
import { normalizeBookingDate } from '../utils/booking';
import type { SalonServiceItem, SalonStaffItem, SalonStaffServiceAssignment } from '../mock/salonDirectoryData';

export interface SalonProfile {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  bannerImage: string | null;
  galleryImages: string[] | null;
  features: string[] | null;
  status: string;
  plan: string;
  planExpiry: string | null;
  verifiedBadge: boolean;
  onlineBookingEnabled: boolean;
  smsNotificationsEnabled: boolean;
  rating: number | null;
  reviewsCount: number | null;
}

export interface SalonAppointment extends CustomerBooking {
  endTime?: string | null;
  clientId?: string | null;
  paymentStatus?: string;
}

export interface SalonRescheduleResult {
  ok: boolean;
  appointment?: SalonAppointment;
}

export interface SalonWorkingHour {
  id: string;
  staff_id: string | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_closed: boolean;
}

export interface SalonException {
  id: string;
  staff_id: string | null;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  reason: string;
  exception_type: string;
  is_available: boolean;
}

export interface StaffWorkingHours {
  staffId: string;
  staffName: string;
  hours: SalonWorkingHour[];
}

export interface ScheduleExceptionInput {
  staffId?: string | null;
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  reason: string;
  exceptionType: 'holiday' | 'sick_leave' | 'personal' | 'special_hours' | 'emergency';
  isAvailable: false;
}

export interface SalonCustomer {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  notes: string | null;
  totalBookings: number;
  totalSpent: number;
  lastVisitAt: string | null;
}

export interface SalonOperationsReportMetrics {
  pendingCount: number;
  confirmedCount: number;
  completedCount: number;
  cancelledCount: number;
  noShowCount: number;
  collectedRevenue: number;
  pendingCollectionRevenue: number;
  cancelledBookingValue: number;
  noShowBookingValue: number;
}

export interface SalonOperationsReport {
  success: boolean;
  range: { from: string; to: string };
  summary: SalonOperationsReportMetrics & { totalAppointments: number };
  staff: Array<SalonOperationsReportMetrics & {
    staffId: string;
    staffName: string;
    totalAppointments: number;
  }>;
}

export interface DashboardStats {
  todayAppointments: SalonAppointment[];
  todayAppointmentsCount: number;
  activeBookingsCount: number;
  completedCount: number;
  confirmedCount: number;
  pendingCount: number;
  cancelledCount: number;
  noShowCount: number;
  collectedRevenue: number;
  pendingCollectionRevenue: number;
  totalEstimatedRevenue: number;
  capacityUsagePercent: number;
  maxCapacitySlots: number;
  isClosedToday: boolean;
  workingHours: string;
  urgentActions: SalonAppointment[];
  upcomingAppointments: SalonAppointment[];
}

interface ListEnvelope<T> {
  success?: boolean;
  total?: number;
  limit?: number;
  offset?: number;
}

interface ErrorEnvelope {
  error?: string | { code: string; message: string };
  message?: string;
}

function mapAppointmentRow(a: Record<string, any>, salonId: string): SalonAppointment {
  return {
    id: String(a.id || ''),
    trackingCode: String(a.tracking_code || a.trackingCode || ''),
    salonId: String(a.salon_id || a.salonId || salonId),
    salonName: '',
    serviceId: String(a.service_id || a.serviceId || ''),
    staffId: String(a.staff_id || a.staffId || ''),
    serviceName: String(a.serviceName || a.service_name || a.service_id || a.serviceId || ''),
    serviceCategory: '',
    staffName: String(a.staffName || a.staff_name || a.staff_id || a.staffId || ''),
    clientName: String(a.client_name || a.clientName || ''),
    clientPhone: String(a.client_phone || a.clientPhone || ''),
    date: normalizeBookingDate(a.booking_date_greg ?? a.booking_date ?? a.date ?? ''),
    time: String(a.booking_time || a.time || ''),
    price: Number(a.price ?? 0),
    paymentMethod: 'in_person',
    createdAt: String(a.created_at || a.createdAt || ''),
    status: a.status,
    cancellationReason: a.cancellation_reason ?? a.cancellationReason ?? undefined,
    endTime: a.end_time ?? a.endTime ?? null,
    paymentStatus: a.payment_status ?? a.paymentStatus,
    notes: a.notes ?? undefined,
  };
}

export function useSalonOps(salonId: string, enabled: boolean) {
  const [profile, setProfile] = useState<SalonProfile | null>(null);
  const [appointments, setAppointments] = useState<SalonAppointment[]>([]);
  const [appointmentsTotal, setAppointmentsTotal] = useState(0);
  const [calendarAppointments, setCalendarAppointments] = useState<SalonAppointment[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarError, setCalendarError] = useState('');
  const [services, setServices] = useState<SalonServiceItem[]>([]);
  const [staff, setStaff] = useState<SalonStaffItem[]>([]);
  const [workingHours, setWorkingHours] = useState<SalonWorkingHour[]>([]);
  const [staffHours, setStaffHours] = useState<StaffWorkingHours[]>([]);
  const [exceptions, setExceptions] = useState<SalonException[]>([]);
  const [customers, setCustomers] = useState<SalonCustomer[]>([]);
  const [customersTotal, setCustomersTotal] = useState(0);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  const calendarRange = useRef<{ from: string; to: string } | null>(null);
  const calendarRequestSequence = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const safeError = (err: unknown, fallback: string): string =>
    err instanceof ApiError ? err.message : fallback;

  /** Loads the salon profile + services + staff + schedule in parallel. */
  const loadCore = useCallback(async () => {
    if (!salonId || !enabled) return;
    setLoading(true);
    setError('');
    try {
      const [profileRes, servicesRes, staffRes, hoursRes] = await Promise.all([
        api.get<{ success: boolean; salon: Record<string, any> }>(`/api/salon/${salonId}/profile`),
        api.get<{ success: boolean; services: Record<string, any>[] }>(`/api/salon/${salonId}/services?includeInactive=true`),
        api.get<{ success: boolean; staff: Record<string, any>[] }>(`/api/salon/${salonId}/staff?includeInactive=true`),
        api.get<{ success: boolean; workingHours: SalonWorkingHour[]; staffHours: StaffWorkingHours[]; exceptions: SalonException[] }>(
          `/api/salon/${salonId}/working-hours`
        ),
      ]);

      if (!mounted.current) return;
      const p = profileRes.salon;
      setProfile({
        id: p.id,
        name: p.name,
        slug: p.slug,
        tagline: p.tagline,
        phone: p.phone,
        email: p.email,
        address: p.address,
        city: p.city,
        province: p.province,
        bannerImage: p.bannerImage,
        galleryImages: p.galleryImages,
        features: p.features,
        status: p.status,
        plan: p.plan,
        planExpiry: p.planExpiry ?? p.plan_expiry ?? null,
        verifiedBadge: p.verifiedBadge,
        onlineBookingEnabled: p.online_booking_enabled ?? p.onlineBookingEnabled ?? true,
        smsNotificationsEnabled: p.sms_notifications_enabled ?? p.smsNotificationsEnabled ?? true,
        rating: p.rating,
        reviewsCount: p.reviewsCount,
      });
      setServices(
        (servicesRes.services || []).map((sv) => ({
          id: sv.id,
          name: sv.name,
          category: (sv.category || 'hair') as SalonServiceItem['category'],
          categoryLabel: sv.categoryLabel || sv.category_label || sv.category || '',
          duration: `${sv.durationMinutes ?? sv.duration_minutes ?? 60} دقیقه`,
          durationMinutes: Number(sv.durationMinutes ?? sv.duration_minutes ?? 60),
          price: typeof sv.price === 'string' ? parseInt(sv.price, 10) : sv.price ?? 0,
          description: sv.description || '',
          isActive: Boolean(sv.is_active ?? sv.isActive ?? true),
        }))
      );
      setStaff(
        (staffRes.staff || []).map((st) => ({
          id: st.id,
          name: st.name,
          role: st.role || 'متخصص',
          specialty: st.specialty || '',
          phone: st.phone || '',
          rating: typeof st.rating === 'string' ? parseFloat(st.rating) : st.rating ?? 5,
          avatar: st.avatar_url || st.avatarUrl || '',
          isActive: Boolean(st.is_active ?? st.isActive ?? true),
          assignedServiceIds: Array.isArray(st.assignedServiceIds) ? st.assignedServiceIds : [],
          assignedServices: Array.isArray(st.assignedServices)
            ? st.assignedServices.map((assignment: SalonStaffServiceAssignment) => ({
                serviceId: assignment.serviceId,
                customPrice: assignment.customPrice == null ? null : Number(assignment.customPrice),
                customDurationMinutes: assignment.customDurationMinutes == null
                  ? null
                  : Number(assignment.customDurationMinutes),
                isPrimary: Boolean(assignment.isPrimary),
              }))
            : [],
        }))
      );
      setWorkingHours(hoursRes.workingHours || []);
      setStaffHours(hoursRes.staffHours || []);
      setExceptions(hoursRes.exceptions || []);
    } catch (err) {
      if (mounted.current) setError(safeError(err, 'خطا در بارگذاری اطلاعات سالن.'));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [salonId, enabled]);

  /** Appointments list (today + near future by default; range via args). */
  const loadAppointments = useCallback(
    async (opts: { from?: string; to?: string; status?: string; search?: string; limit?: number; offset?: number } = {}) => {
      if (!salonId || !enabled) return { items: [], total: 0 };
      const qs = new URLSearchParams();
      if (opts.from) qs.set('from', opts.from);
      if (opts.to) qs.set('to', opts.to);
      if (opts.status) qs.set('status', opts.status);
      if (opts.search?.trim()) qs.set('search', opts.search.trim());
      qs.set('limit', String(opts.limit ?? 100));
      qs.set('offset', String(opts.offset ?? 0));
      try {
        const data = await api.get<ListEnvelope<unknown> & { appointments: Record<string, any>[] }>(
          `/api/salon/${salonId}/appointments?${qs.toString()}`
        );
        const mapped: SalonAppointment[] = (data.appointments || []).map((appointment) =>
          mapAppointmentRow(appointment, salonId)
        );
        if (mounted.current) {
          setAppointments(mapped);
          setAppointmentsTotal(data.total ?? mapped.length);
        }
        return { items: mapped, total: data.total ?? mapped.length };
      } catch (err) {
        if (mounted.current) setError(safeError(err, 'خطا در بارگذاری نوبت‌ها.'));
        return { items: [], total: 0 };
      }
    },
    [salonId, enabled]
  );

  /** Loads every page for the requested week without replacing the dashboard's today/upcoming list. */
  const loadCalendarAppointments = useCallback(
    async (from: string, to: string): Promise<void> => {
      calendarRange.current = { from, to };
      const requestSequence = ++calendarRequestSequence.current;
      if (!salonId || !enabled) {
        setCalendarAppointments([]);
        setCalendarError('');
        setCalendarLoading(false);
        return;
      }

      setCalendarLoading(true);
      setCalendarError('');
      try {
        const items: SalonAppointment[] = [];
        const pageSize = 200;
        let offset = 0;
        let total = Number.POSITIVE_INFINITY;

        do {
          const qs = new URLSearchParams({
            from,
            to,
            limit: String(pageSize),
            offset: String(offset),
          });
          const data = await api.get<ListEnvelope<unknown> & { appointments: Record<string, any>[] }>(
            `/api/salon/${salonId}/appointments?${qs.toString()}`
          );
          const page = data.appointments || [];
          items.push(...page.map((appointment) => mapAppointmentRow(appointment, salonId)));
          total = Number(data.total ?? (offset + page.length));
          offset += page.length;

          if (requestSequence !== calendarRequestSequence.current || page.length === 0 || offset >= total) break;
        } while (offset < total);

        if (requestSequence === calendarRequestSequence.current && mounted.current) {
          setCalendarAppointments(items);
        }
      } catch (err) {
        if (requestSequence === calendarRequestSequence.current && mounted.current) {
          setCalendarAppointments([]);
          setCalendarError(safeError(err, 'خطا در دریافت نوبت‌های تقویم.'));
        }
      } finally {
        if (requestSequence === calendarRequestSequence.current && mounted.current) {
          setCalendarLoading(false);
        }
      }
    },
    [salonId, enabled]
  );

  const refreshCalendarAppointments = useCallback(async (): Promise<void> => {
    const range = calendarRange.current;
    if (range) await loadCalendarAppointments(range.from, range.to);
  }, [loadCalendarAppointments]);

  /** Dashboard overview — server-derived statistics only. */
  const loadStats = useCallback(async () => {
    if (!salonId || !enabled) return;
    try {
      const data = await api.get<Record<string, any>>(`/api/salon/${salonId}/dashboard/overview`);
      if (!mounted.current) return;
      const mapAppt = (a: Record<string, any>): SalonAppointment => ({
        id: a.id,
        trackingCode: a.trackingCode ?? a.tracking_code ?? '',
        salonId: a.salonId ?? a.salon_id ?? salonId,
        salonName: a.salonName ?? '',
        serviceId: a.serviceId ?? a.service_id ?? '',
        staffId: a.staffId ?? a.staff_id ?? '',
        serviceName: a.serviceName ?? a.service_name ?? a.serviceId ?? a.service_id ?? '',
        serviceCategory: a.serviceCategory ?? '',
        staffName: a.staffName ?? a.staff_name ?? a.staffId ?? a.staff_id ?? '',
        clientName: a.clientName ?? a.client_name ?? '',
        clientPhone: a.clientPhone ?? a.client_phone ?? '',
        date: normalizeBookingDate(a.date ?? a.booking_date ?? data.date ?? ''),
        time: a.time ?? a.bookingTime ?? a.booking_time ?? '',
        price: Number(a.price ?? 0),
        paymentMethod: a.paymentMethod ?? a.payment_method ?? 'in_person',
        createdAt: a.createdAt ?? a.created_at ?? '',
        status: a.status,
        cancellationReason: a.cancellationReason ?? a.cancellation_reason ?? undefined,
        endTime: a.endTime ?? a.end_time ?? null,
        notes: a.notes ?? null,
      });
      const metrics = data.metrics || {};
      const todayAppointments = (data.todayAppointments || []).map(mapAppt);
      const upcomingAppointments = (data.upcomingAppointments || []).map(mapAppt);
      const urgentActions = (data.urgentActions || []).map((action: Record<string, any>) => ({
        ...mapAppt(action),
        id: action.appointmentId ?? action.id ?? '',
      }));
      // Merge by id because a same-day future appointment appears in both
      // today's full set and the next-10 upcoming queue.
      const dashboardAppointments = Array.from(
        new Map([...todayAppointments, ...upcomingAppointments].map((appointment) => [appointment.id, appointment])).values()
      );
      setAppointments(dashboardAppointments);
      setAppointmentsTotal(metrics.todayAppointmentsCount ?? todayAppointments.length);
      setStats({
        todayAppointments,
        todayAppointmentsCount: metrics.todayAppointmentsCount ?? todayAppointments.length,
        activeBookingsCount: metrics.activeBookingsCount ?? 0,
        completedCount: metrics.completedCount ?? 0,
        confirmedCount: metrics.confirmedCount ?? 0,
        pendingCount: metrics.pendingCount ?? 0,
        cancelledCount: metrics.cancelledCount ?? 0,
        noShowCount: metrics.noShowCount ?? 0,
        collectedRevenue: Number(metrics.totalCollectedRevenue ?? 0),
        pendingCollectionRevenue: Number(metrics.pendingCollectionRevenue ?? 0),
        totalEstimatedRevenue: Number(metrics.totalEstimatedRevenue ?? 0),
        capacityUsagePercent: metrics.capacityUsagePercent ?? 0,
        maxCapacitySlots: metrics.maxCapacitySlots ?? 0,
        isClosedToday: Boolean(metrics.isClosedToday),
        workingHours: metrics.workingHours ?? '',
        urgentActions,
        upcomingAppointments,
      });
    } catch (err) {
      if (mounted.current) setError(safeError(err, 'خطا در بارگذاری آمار عملیاتی.'));
    }
  }, [salonId, enabled]);

  /** Customers (owner/manager see full PII; staff masked by the server). */
  const loadCustomers = useCallback(
    async (opts: { search?: string; limit?: number; offset?: number } = {}) => {
      if (!salonId || !enabled) return { items: [], total: 0 };
      const qs = new URLSearchParams();
      if (opts.search) qs.set('search', opts.search);
      qs.set('limit', String(opts.limit ?? 50));
      qs.set('offset', String(opts.offset ?? 0));
      try {
        const data = await api.get<ListEnvelope<unknown> & { customers: SalonCustomer[]; piiRestricted?: boolean }>(
          `/api/salon/${salonId}/customers?${qs.toString()}`
        );
        if (mounted.current) {
          setCustomers(data.customers || []);
          setCustomersTotal(data.total ?? (data.customers || []).length);
        }
        return { items: data.customers || [], total: data.total ?? 0 };
      } catch (err) {
        if (mounted.current) setError(safeError(err, 'خطا در بارگذاری مشتریان.'));
        return { items: [], total: 0 };
      }
    },
    [salonId, enabled]
  );

  /** Initial + salon-change load. */
  useEffect(() => {
    if (enabled && salonId) {
      loadCore();
      loadStats();
      loadCustomers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, salonId]);

  // ---------------- Mutations (server-confirmed only) ----------------

  const updateAppointmentStatus = useCallback(
    async (appointmentId: string, status: string, reason?: string): Promise<boolean> => {
      try {
        const normalizedReason = reason?.trim();
        if (status === 'cancelled' && !normalizedReason) {
          setError('برای لغو نوبت، دلیل واقعی لغو را وارد کنید.');
          return false;
        }
        await api.patch(`/api/salon/${salonId}/appointments/${appointmentId}/status`, {
          status,
          reason: normalizedReason || (status === 'no_show'
            ? 'مشتری در زمان نوبت مراجعه نکرد.'
            : status === 'completed' ? 'تسویه حضوری توسط پرسنل' : 'بروزرسانی توسط پرسنل سالن'),
        });
        await Promise.all([loadStats(), refreshCalendarAppointments()]);
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در تغییر وضعیت نوبت.'));
        return false;
      }
    },
    [salonId, loadStats, refreshCalendarAppointments]
  );

  const loadOperationsReport = useCallback(
    async (from: string, to: string): Promise<SalonOperationsReport> => {
      if (!salonId || !enabled) throw new Error('اطلاعات سالن برای دریافت گزارش در دسترس نیست.');
      const qs = new URLSearchParams({ from, to });
      return api.get<SalonOperationsReport>(
        `/api/salon/${encodeURIComponent(salonId)}/reports/operations?${qs.toString()}`
      );
    },
    [salonId, enabled]
  );

  const loadBookingAvailability = useCallback(
    async (request: BookingAvailabilityRequest): Promise<BookingAvailabilityResult> => {
      if (!salonId || !enabled) {
        return { ok: false, message: 'اطلاعات سالن برای بررسی ظرفیت در دسترس نیست.' };
      }

      const qs = new URLSearchParams({
        serviceId: request.serviceId,
        date: request.date,
        staffId: request.staffId,
        excludeAppointmentId: request.excludeAppointmentId,
      });
      try {
        const availability = await api.get<BookingAvailability>(
          `/api/salon/${encodeURIComponent(salonId)}/appointments/availability?${qs.toString()}`
        );
        return { ok: true, availability };
      } catch (err) {
        return {
          ok: false,
          message: safeError(err, 'بررسی ساعت‌های آزاد ناموفق بود.'),
        };
      }
    },
    [salonId, enabled]
  );

  const rescheduleAppointment = useCallback(
    async (
      appointmentId: string,
      newDate: string,
      newTime: string,
      newStaffId?: string,
      notes?: string
    ): Promise<SalonRescheduleResult> => {
      try {
        const response = await api.patch<{ appointment?: Record<string, any> }>(
          `/api/salon/${salonId}/appointments/${appointmentId}/reschedule`,
          {
            bookingDate: newDate,
            bookingTime: newTime,
            staffId: newStaffId,
            ...(notes !== undefined ? { notes } : {}),
          }
        );
        await Promise.all([loadStats(), refreshCalendarAppointments()]);
        return {
          ok: true,
          appointment: response.appointment
            ? mapAppointmentRow(response.appointment, salonId)
            : undefined,
        };
      } catch (err) {
        setError(safeError(err, 'خطا در جابجایی نوبت.'));
        return { ok: false };
      }
    },
    [salonId, loadStats, refreshCalendarAppointments]
  );

  const updateAppointmentNotes = useCallback(
    async (appointmentId: string, notes: string): Promise<boolean> => {
      try {
        await api.patch(`/api/salon/${salonId}/appointments/${appointmentId}/notes`, { notes });
        await Promise.all([loadStats(), refreshCalendarAppointments()]);
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در ذخیره یادداشت نوبت.'));
        return false;
      }
    },
    [salonId, loadStats, refreshCalendarAppointments]
  );

  const createManualBooking = useCallback(
    async (v: {
      clientName: string;
      clientPhone: string;
      serviceId: string;
      staffId: string;
      bookingDate: string;
      bookingTime: string;
      notes?: string;
    }): Promise<{ ok: boolean; trackingCode?: string; code?: string; message?: string }> => {
      try {
        const data = await api.post<{ trackingCode: string }>(`/api/salon/${salonId}/appointments`, v);
        await Promise.all([loadStats(), loadCustomers(), refreshCalendarAppointments()]);
        return { ok: true, trackingCode: data.trackingCode };
      } catch (err) {
        if (err instanceof ApiError) {
          return { ok: false, code: err.code, message: err.message };
        }
        return { ok: false, message: 'خطای ارتباط با سرور.' };
      }
    },
    [salonId, loadStats, loadCustomers, refreshCalendarAppointments]
  );

  const saveService = useCallback(
    async (payload: Record<string, unknown>, serviceId?: string): Promise<boolean> => {
      try {
        if (serviceId) {
          await api.patch(`/api/salon/${salonId}/services/${serviceId}`, payload);
        } else {
          await api.post(`/api/salon/${salonId}/services`, payload);
        }
        await loadCore();
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در ذخیره خدمت.'));
        return false;
      }
    },
    [salonId, loadCore]
  );

  const saveStaff = useCallback(
    async (
      payload: Record<string, unknown>,
      staffId?: string
    ): Promise<{ ok: boolean; staffId?: string }> => {
      try {
        const response = staffId
          ? await api.patch(`/api/salon/${salonId}/staff/${staffId}`, payload)
          : await api.post(`/api/salon/${salonId}/staff`, payload);
        const savedStaffId = (response as { staff?: { id?: string } } | undefined)?.staff?.id || staffId;
        await loadCore();
        return savedStaffId ? { ok: true, staffId: savedStaffId } : { ok: false };
      } catch (err) {
        setError(safeError(err, 'خطا در ذخیره پرسنل.'));
        return { ok: false };
      }
    },
    [salonId, loadCore]
  );

  const saveStaffServices = useCallback(
    async (
      staffId: string,
      assignments: Array<{
        serviceId: string;
        customPrice: number | null;
        customDurationMinutes: number | null;
        isPrimary: boolean;
      }>
    ): Promise<boolean> => {
      try {
        await api.put(`/api/salon/${salonId}/staff/${staffId}/services`, { assignments });
        await loadCore();
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در بروزرسانی خدمات متخصص.'));
        return false;
      }
    },
    [salonId, loadCore]
  );

  const assignService = useCallback(
    async (staffId: string, serviceId: string, customPrice?: number): Promise<boolean> => {
      try {
        await api.post(`/api/salon/${salonId}/staff/${staffId}/services`, {
          serviceId,
          customPrice,
          isActive: true,
        });
        await loadCore();
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در اتصال خدمت به پرسنل.'));
        return false;
      }
    },
    [salonId, loadCore]
  );

  const saveSalonHours = useCallback(
    async (hours: Array<{ dayOfWeek: number; startTime: string; endTime: string; isClosed: boolean }>): Promise<boolean> => {
      try {
        await api.put(`/api/salon/${salonId}/working-hours`, { hours });
        await loadCore();
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در ذخیره ساعات کاری.'));
        return false;
      }
    },
    [salonId, loadCore]
  );

  const saveStaffHours = useCallback(
    async (
      staffId: string,
      hours: Array<{ dayOfWeek: number; startTime: string; endTime: string; isClosed: boolean }>
    ): Promise<boolean> => {
      try {
        await api.put(`/api/salon/${salonId}/working-hours/staff/${staffId}`, { hours });
        await loadCore();
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در ذخیره ساعات کاری متخصص.'));
        return false;
      }
    },
    [salonId, loadCore]
  );

  const addException = useCallback(
    async (payload: ScheduleExceptionInput): Promise<boolean> => {
      try {
        await api.post(`/api/salon/${salonId}/exceptions`, payload);
        await loadCore();
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در ثبت تعطیلی.'));
        return false;
      }
    },
    [salonId, loadCore]
  );

  const deleteException = useCallback(
    async (exceptionId: string): Promise<boolean> => {
      try {
        await api.delete(`/api/salon/${salonId}/exceptions/${exceptionId}`);
        await loadCore();
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در حذف تعطیلی.'));
        return false;
      }
    },
    [salonId, loadCore]
  );

  const saveProfile = useCallback(
    async (payload: Record<string, unknown>): Promise<boolean> => {
      try {
        await api.patch(`/api/salon/${salonId}/profile`, payload);
        await loadCore();
        return true;
      } catch (err) {
        setError(safeError(err, 'خطا در ذخیره مشخصات سالن.'));
        return false;
      }
    },
    [salonId, loadCore]
  );

  const clearError = useCallback(() => setError(''), []);

  return {
    // data
    profile,
    appointments,
    appointmentsTotal,
    calendarAppointments,
    calendarLoading,
    calendarError,
    services,
    staff,
    workingHours,
    staffHours,
    exceptions,
    customers,
    customersTotal,
    stats,
    // state
    loading,
    error,
    clearError,
    // loaders
    reload: loadCore,
    loadAppointments,
    loadCalendarAppointments,
    loadStats,
    loadCustomers,
    // mutations
    updateAppointmentStatus,
    loadOperationsReport,
    loadBookingAvailability,
    rescheduleAppointment,
    updateAppointmentNotes,
    createManualBooking,
    saveService,
    saveStaff,
    saveStaffServices,
    assignService,
    saveSalonHours,
    saveStaffHours,
    addException,
    deleteException,
    saveProfile,
  };
}
