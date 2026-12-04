import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAdmin } from '../../context/AdminContext';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { CustomerBooking, Salon } from '../../types/admin';
import {
  getSalonBySlug,
  luxuryBannerPresets,
  DetailedSalonData,
} from '../../mock/salonDirectoryData';
import { SalonQrModal } from '../common/SalonQrModal';
import { SalonSupportTab } from '../salon/SalonSupportTab';
import { SalonShell, SalonTab } from '../salon/SalonShell';
import { TodayTab } from '../salon/TodayTab';
import { ServicesTab } from '../salon/ServicesTab';
import { ShowcaseTab } from '../salon/ShowcaseTab';
import { ProfileTab } from '../salon/ProfileTab';
import {
  WalkInSheet,
  WalkInValues,
  getWalkInBookingErrorFeedback,
} from '../salon/WalkInSheet';
import { BookingDetailSheet, BookingChanges } from '../salon/BookingDetailSheet';
import { SalonReportsView } from '../salon/SalonReportsView';
import { SubscriptionSheet } from '../salon/SubscriptionSheet';
import { GatewayId, PlanId } from '../salon/plans';
import { useSalonOps, type ScheduleExceptionInput } from '../../hooks/useSalonOps';
import { api, ApiError } from '../../api/client';
import { getSalonPublicUrl } from '../../utils/salonUrl';
import { copyTextToClipboard } from '../../utils/clipboard';

/**
 * The salon manager's app: live salon identity and operations are read from
 * the authenticated tenant-scoped API. Demo mode keeps local sample data.
 */
function emptySalonDetails(salonId: string): DetailedSalonData {
  return {
    id: salonId,
    slug: '',
    name: 'در حال دریافت اطلاعات سالن',
    tagline: '',
    rating: 0,
    reviewsCount: 0,
    bannerImage: '',
    galleryImages: [],
    workingHours: '',
    address: '',
    city: '',
    phone: '',
    features: [],
    services: [],
    staff: [],
    reviews: [],
  };
}

export const SalonAppView: React.FC = () => {
  const {
    isDemoMode,
    salons,
    currentSalonSlug,
    setCurrentSalonSlug,
    customerBookings,
    updateSalonPlan,
    setPersona,
    addToast,
    addCustomerBooking,
    updateCustomerBooking,
    completeCustomerBookingInSalon,
    cancelCustomerBooking,
  } = useAdmin();
  const { theme, toggleTheme } = useTheme();
  const { serverAuth } = useAuth();
  const isDark = theme === 'dark';

  // The panel operates on the salon the authenticated user is a member of.
  const membershipSalonId = serverAuth.salonMemberships?.[0]?.salonId || '';
  const supportEnabled = !isDemoMode && (serverAuth.salonMemberships || []).some((membership) =>
    membership.salonId === membershipSalonId && (membership.role === 'owner' || membership.role === 'manager')
  );
  const viewingSalon = salons.find((s) => s.slug === currentSalonSlug);
  const demoSalon = salons.find((s) => s.id === viewingSalon?.id) || salons[0];
  // In production the authenticated membership is the sole source of tenant
  // scope. Never fall back to a sample salon selected in client-side state.
  const salonId = isDemoMode ? demoSalon?.id || '' : membershipSalonId;
  const activeMembership = serverAuth.salonMemberships.find((membership) => membership.salonId === salonId);
  const isPlatformAdmin = serverAuth.user?.platformRole === 'super_admin';
  const hasSalonManagerRole = activeMembership?.role === 'owner' || activeMembership?.role === 'manager';
  const canManageServices = !isDemoMode && (
    isPlatformAdmin || hasSalonManagerRole || Boolean(activeMembership?.permissions?.includes('manage_services'))
  );
  const canManageStaff = !isDemoMode && (
    isPlatformAdmin || hasSalonManagerRole || Boolean(activeMembership?.permissions?.includes('manage_staff'))
  );
  const ops = useSalonOps(salonId, Boolean(salonId));
  const serverProfile = ops.profile;
  const currentSalon = useMemo<Salon>(() => {
    if (isDemoMode && demoSalon) return demoSalon;
    return {
      id: serverProfile?.id || salonId,
      slug: serverProfile?.slug || '',
      name: serverProfile?.name || 'در حال دریافت اطلاعات سالن',
      category: '',
      ownerName: serverAuth.user?.fullName || '',
      phone: serverProfile?.phone || '',
      email: serverProfile?.email || '',
      province: serverProfile?.province || '',
      city: serverProfile?.city || '',
      address: serverProfile?.address || '',
      status: (serverProfile?.status || 'pending') as Salon['status'],
      plan: (serverProfile?.plan || 'bronze') as Salon['plan'],
      planExpiry: serverProfile?.planExpiry || '',
      monthlyRevenue: 0,
      totalAppointments: 0,
      activeStaffCount: ops.staff.length,
      verifiedBadge: Boolean(serverProfile?.verifiedBadge),
      registeredAt: '',
      servicesCount: ops.services.length,
    };
  }, [isDemoMode, demoSalon, serverProfile, salonId, serverAuth.user?.fullName, ops.staff.length, ops.services.length]);

  const [salonDetailed, setSalonDetailed] = useState<DetailedSalonData>(() =>
    isDemoMode ? getSalonBySlug(currentSalon.slug || '', salons) : emptySalonDetails(salonId)
  );
  useEffect(() => {
    if (serverProfile) {
      // Demo keeps its sample presentation; production never borrows another
      // salon's mock name, address, banner, or catalogue.
      const base = isDemoMode
        ? getSalonBySlug(serverProfile.slug || currentSalon.slug || '', salons)
        : emptySalonDetails(serverProfile.id);
      setSalonDetailed({
        ...base,
        id: serverProfile.id,
        name: serverProfile.name,
        slug: serverProfile.slug,
        tagline: serverProfile.tagline || base.tagline,
        phone: serverProfile.phone || base.phone,
        city: serverProfile.city || base.city,
        address: serverProfile.address || base.address,
        bannerImage: serverProfile.bannerImage || base.bannerImage,
        features: serverProfile.features || base.features,
        rating: serverProfile.rating ?? base.rating,
        reviewsCount: serverProfile.reviewsCount ?? base.reviewsCount,
        services: ops.services,
        staff: ops.staff.map((st) => ({ ...st, avatar: (st as any).avatar || '' })),
      });
    } else if (isDemoMode) {
      setSalonDetailed(getSalonBySlug(currentSalon.slug || '', salons));
    } else {
      setSalonDetailed(emptySalonDetails(salonId));
    }
  }, [isDemoMode, serverProfile, ops.services, ops.staff, currentSalon, salons, salonId]);

  const activeSalonServices = useMemo(
    () => salonDetailed.services.filter((service) => service.isActive !== false),
    [salonDetailed.services]
  );
  const activeSalonStaff = useMemo(
    () => salonDetailed.staff.filter((member) => member.isActive !== false),
    [salonDetailed.staff]
  );

  const [activeTab, setActiveTab] = useState<SalonTab>('appointments');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInDefaults, setWalkInDefaults] = useState<{
    bookingDate?: string;
    bookingTime?: string;
    staffId?: string;
  }>({});
  const [selectedBooking, setSelectedBooking] = useState<CustomerBooking | null>(null);
  const [showReports, setShowReports] = useState(false);

  const [selectedPlan, setSelectedPlan] = useState<PlanId>('gold_vip');
  const [selectedGateway, setSelectedGateway] = useState<GatewayId>('zarinpal');
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentEnabled, setPaymentEnabled] = useState(false);
  const [billingLoading, setBillingLoading] = useState(false);

  const [demoOnlineBookingEnabled, setDemoOnlineBookingEnabled] = useState(true);
  const [demoSmsNotificationsEnabled, setDemoSmsNotificationsEnabled] = useState(true);
  const [salonSettingsSaving, setSalonSettingsSaving] = useState(false);
  const onlineBookingEnabled = isDemoMode ? demoOnlineBookingEnabled : (serverProfile?.onlineBookingEnabled ?? true);
  const smsNotificationEnabled = isDemoMode ? demoSmsNotificationsEnabled : (serverProfile?.smsNotificationsEnabled ?? true);

  const openWalkIn = (defaults: { bookingDate?: string; bookingTime?: string; staffId?: string } = {}) => {
    setWalkInDefaults(defaults);
    setWalkInOpen(true);
  };

  const salonBookings = useMemo(
    () =>
      customerBookings.filter(
        (b) => b.salonId === currentSalon.id || b.salonName.includes(currentSalon.name)
      ),
    [customerBookings, currentSalon]
  );

  // The sheet shows the live booking, so a status change is reflected without reopening it.
  const liveSelected = selectedBooking
    ? (customerBookings.find((b) => b.id === selectedBooking.id) ?? selectedBooking)
    : null;

  const handleCopySalonUrl = async () => {
    if (!currentSalon.slug) {
      addToast({ type: 'warning', title: 'لینک سالن هنوز آماده نیست', message: 'ابتدا اطلاعات سالن از سرور دریافت شود.' });
      return;
    }
    const url = getSalonPublicUrl(currentSalon.slug);
    if (!url) {
      addToast({ type: 'warning', title: 'لینک سالن معتبر نیست', message: 'نشانی عمومی سالن در دسترس نیست.' });
      return;
    }

    const copied = await copyTextToClipboard(url);
    if (!copied) {
      setCopiedLink(false);
      addToast({
        type: 'warning',
        title: 'کپی خودکار انجام نشد',
        message: 'مرورگر اجازه دسترسی به کلیپ‌بورد را نداد؛ نشانی را از بخش QR باز و دستی کپی کنید.',
      });
      return;
    }

    setCopiedLink(true);
    addToast({ type: 'success', title: 'لینک صفحه سالن کپی شد', message: url });
    window.setTimeout(() => setCopiedLink(false), 2500);
  };

  const applyShowcase = async (payload: Record<string, unknown>, successTitle: string, successMessage?: string) => {
    if (isDemoMode) {
      setSalonDetailed((prev) => ({ ...prev, ...(payload as Partial<DetailedSalonData>) }));
      addToast({ type: 'info', title: `[شبیه‌سازی دمو] ${successTitle}` });
      return;
    }
    const ok = await ops.saveProfile(payload);
    if (ok) {
      addToast({ type: 'success', title: successTitle, message: successMessage });
    } else {
      addToast({ type: 'error', title: 'ذخیره ناموفق بود', message: ops.error });
    }
  };

  const handleSelectBanner = (url: string) => {
    applyShowcase({ bannerImage: url }, 'تصویر هدر سایت سالن تغییر یافت', 'تغییرات بلافاصله در وب‌سایت مشتریان اعمال گردید.');
  };

  const handleSaveCustomBanner = (url: string) => {
    if (!url.trim()) return;
    applyShowcase({ bannerImage: url.trim() }, 'تصویر اختصاصی بنر سالن ذخیره شد');
  };

  const handleSaveShowcase = (v: { tagline: string; address: string }) => {
    applyShowcase(
      { tagline: v.tagline, address: v.address },
      'مشخصات ویترین سالن ذخیره شد',
      'اطلاعات در وب‌سایت به‌روزرسانی شدند.'
    );
  };

  // Walk-in (manual) booking — the SAME engine as the public path, on both modes.
  // Demo mode keeps a local preview record in addition.
  const handleCreateWalkIn = async (v: WalkInValues): Promise<boolean> => {
    const result = await ops.createManualBooking({
      clientName: v.clientName,
      clientPhone: v.clientPhone,
      serviceId: v.serviceId || salonDetailed.services[0]?.id || '',
      staffId: v.staffId || salonDetailed.staff[0]?.id || '',
      bookingDate: v.bookingDate,
      bookingTime: v.time,
      notes: 'ثبت حضوری توسط پرسنل سالن',
    });
    if (!result.ok) {
      const feedback = getWalkInBookingErrorFeedback(result.code, result.message);
      addToast({
        type: 'error',
        title: feedback.title,
        message: feedback.message,
      });
      return false;
    }
    if (isDemoMode) {
      addCustomerBooking({
        id: `manual-${Date.now()}`,
        trackingCode: result.trackingCode || `ARA-${Math.floor(1000 + Math.random() * 9000)}`,
        salonId: currentSalon.id,
        salonName: currentSalon.name,
        clientName: v.clientName,
        clientPhone: v.clientPhone,
        serviceId: v.serviceId,
        staffId: v.staffId,
        serviceName: v.serviceName || 'خدمت حضوری سالن',
        serviceCategory: 'نوبت حضوری سالن',
        staffName: v.staffName || salonDetailed.staff[0]?.name || 'پرسنل سالن',
        date: v.bookingDate,
        time: v.time,
        price: v.price,
        paymentMethod: 'in_person',
        createdAt: 'هم‌اکنون',
        status: 'confirmed',
        isDemo: true,
        notes: 'ثبت دستی در حافظه آزمایشی',
      });
      addToast({ type: 'info', title: '[شبیه‌سازی دمو] نوبت جدید در حافظه مرورگر ثبت شد', message: `${v.clientName} · ساعت ${v.time}` });
      return true;
    }
    addToast({
      type: 'success',
      title: 'نوبت با موفقیت ثبت شد',
      message: `${v.clientName} · کد پیگیری ${result.trackingCode}`,
    });
    return true;
  };

  // Date, time and specialist edits use the shared atomic reschedule engine.
  // Note-only edits use their own endpoint and do not trigger schedule validation.
  const handleSaveBooking = async (b: CustomerBooking, changes: BookingChanges): Promise<boolean> => {
    if (!isDemoMode) {
      const currentStaffId = b.staffId || ops.staff.find((st) => st.name === b.staffName)?.id || '';
      const nextStaffId = changes.staffId || currentStaffId;
      const staffChanged = nextStaffId !== currentStaffId;
      const dateChanged = changes.date !== b.date;
      const scheduleChanged = dateChanged || changes.time !== b.time || staffChanged;
      const notesChanged = changes.notes !== (b.notes || '');

      if (scheduleChanged) {
        const result = await ops.rescheduleAppointment(
          b.id,
          changes.date,
          changes.time,
          nextStaffId || undefined,
          notesChanged ? changes.notes : undefined
        );
        if (!result.ok) {
          addToast({ type: 'error', title: 'جابجایی نوبت ناموفق بود', message: ops.error });
          return false;
        }

        // Use the committed server snapshot: switching specialist can change the
        // assigned-service price and duration, so the detail sheet must not keep
        // showing the pre-move amount.
        const updated = result.appointment;
        const savedStaffId = updated?.staffId || nextStaffId;
        const savedStaffName = ops.staff.find((st) => st.id === savedStaffId)?.name
          || changes.staffName
          || b.staffName;
        setSelectedBooking({
          ...b,
          staffId: savedStaffId || undefined,
          staffName: savedStaffName,
          date: updated?.date || changes.date,
          time: updated?.time || changes.time,
          price: updated?.price ?? b.price,
          notes: updated?.notes !== undefined
            ? updated.notes || ''
            : notesChanged ? changes.notes : b.notes,
        });
      } else {
        if (notesChanged) {
          const ok = await ops.updateAppointmentNotes(b.id, changes.notes);
          if (!ok) {
            addToast({ type: 'error', title: 'ذخیره یادداشت ناموفق بود', message: ops.error });
            return false;
          }
        }
        setSelectedBooking({ ...b, ...changes, staffId: currentStaffId || undefined });
      }

      addToast({
        type: 'success',
        title: scheduleChanged ? 'تغییرات نوبت ذخیره شد' : 'یادداشت نوبت ذخیره شد',
        message: scheduleChanged ? `زمان نوبت: ${changes.time}` : undefined,
      });
      return true;
    }
    updateCustomerBooking(b.id, changes);
    setSelectedBooking({ ...b, ...changes });
    addToast({ type: 'info', title: '[شبیه‌سازی دمو] تغییرات نوبت در حافظه کلاینت ثبت شد' });
    return true;
  };

  const handleApprove = async (b: CustomerBooking) => {
    if (isDemoMode) {
      updateCustomerBooking(b.id, { status: 'confirmed' });
      setSelectedBooking(null);
      addToast({ type: 'info', title: '[شبیه‌سازی دمو] نوبت تأیید شد', message: b.clientName });
      return;
    }

    const ok = await ops.updateAppointmentStatus(b.id, 'confirmed', 'تأیید نوبت توسط مدیر سالن');
    if (ok) {
      addToast({ type: 'success', title: 'نوبت تأیید شد', message: b.clientName });
      setSelectedBooking(null);
    } else {
      addToast({ type: 'error', title: 'تأیید نوبت ناموفق بود', message: ops.error });
    }
  };

  const handleSettle = async (b: CustomerBooking) => {
    if (isDemoMode) {
      updateCustomerBooking(b.id, { status: 'completed' });
      setSelectedBooking(null);
      addToast({ type: 'info', title: '[شبیه‌سازی دمو] نوبت تکمیل و تسویه شد', message: b.clientName });
      return;
    }

    const ok = await ops.updateAppointmentStatus(b.id, 'completed', 'تسویه حضوری توسط پرسنل');
    if (ok) {
      addToast({ type: 'success', title: 'نوبت تکمیل و تسویه شد', message: b.clientName });
      setSelectedBooking(null);
    } else {
      addToast({ type: 'error', title: 'تکمیل نوبت ناموفق بود', message: ops.error });
    }
  };

  const handleCancel = async (b: CustomerBooking, reason: string) => {
    if (!reason.trim()) return;
    if (isDemoMode) {
      updateCustomerBooking(b.id, { status: 'cancelled', cancellationReason: reason.trim() });
      setSelectedBooking(null);
      addToast({ type: 'info', title: '[شبیه‌سازی دمو] نوبت لغو شد', message: b.clientName });
      return;
    }

    const ok = await ops.updateAppointmentStatus(b.id, 'cancelled', reason.trim());
    if (ok) {
      addToast({ type: 'success', title: 'نوبت لغو شد', message: b.clientName });
      setSelectedBooking(null);
    } else {
      addToast({ type: 'error', title: 'لغو نوبت ناموفق بود', message: ops.error });
    }
  };

  const handleMarkNoShow = async (b: CustomerBooking) => {
    if (isDemoMode) {
      updateCustomerBooking(b.id, { status: 'no_show' });
      setSelectedBooking(null);
      addToast({ type: 'info', title: '[شبیه‌سازی دمو] عدم مراجعه ثبت شد', message: b.clientName });
      return;
    }

    const ok = await ops.updateAppointmentStatus(b.id, 'no_show', 'مشتری در زمان نوبت مراجعه نکرد.');
    if (ok) {
      addToast({ type: 'success', title: 'عدم مراجعه ثبت شد', message: b.clientName });
      setSelectedBooking(null);
    } else {
      addToast({ type: 'error', title: 'ثبت عدم مراجعه ناموفق بود', message: ops.error });
    }
  };

  const handleSms = (b: CustomerBooking) => {
    if (!isDemoMode) {
      addToast({
        type: 'error',
        title: 'سرویس پیامک در سرور متصل نیست',
        message: 'ارسال پیامک واقعی نیازمند اتصال وب‌سرویس پیامک در فاز ۱۰ است.',
      });
      return;
    }
    addToast({
      type: 'info',
      title: '[شبیه‌سازی دمو] ثبت درخواست پیامک در حافظه آزمایشی',
      message: `توجه: هیچ پیامکی به شبکه مخابرات ارسال نشد. در حالت دمو، ثبت پیامک به ${b.clientPhone} (${b.clientName}) صرفاً شبیه‌سازی گردید.`,
    });
  };

  const handleSalonPreferenceChange = async (
    field: 'onlineBookingEnabled' | 'smsNotificationsEnabled',
    next: boolean
  ) => {
    const label = field === 'onlineBookingEnabled' ? 'پذیرش نوبت آنلاین' : 'پیامک اطلاع‌رسانی نوبت';
    if (isDemoMode) {
      if (field === 'onlineBookingEnabled') setDemoOnlineBookingEnabled(next);
      else setDemoSmsNotificationsEnabled(next);
      addToast({ type: 'info', title: `[شبیه‌سازی دمو] ${label} ${next ? 'فعال' : 'غیرفعال'} شد` });
      return;
    }

    if (salonSettingsSaving) return;
    setSalonSettingsSaving(true);
    const saved = await ops.saveProfile({ [field]: next });
    setSalonSettingsSaving(false);
    if (saved) {
      addToast({ type: 'success', title: 'تنظیم سالن ذخیره شد', message: `${label} ${next ? 'فعال' : 'غیرفعال'} شد.` });
    } else {
      addToast({ type: 'error', title: 'ذخیره تنظیم سالن ناموفق بود', message: ops.error || 'دوباره تلاش کنید.' });
    }
  };

  const handleSaveWorkingHours = async (hours: Array<{ dayOfWeek: number; startTime: string; endTime: string; isClosed: boolean }>) => {
    const saved = await ops.saveSalonHours(hours);
    if (saved) {
      addToast({ type: 'success', title: 'ساعات کاری سالن ذخیره شد' });
    } else {
      addToast({ type: 'error', title: 'ذخیره ساعات کاری ناموفق بود', message: ops.error });
    }
    return saved;
  };

  const handleSaveStaffHours = async (
    staffId: string,
    hours: Array<{ dayOfWeek: number; startTime: string; endTime: string; isClosed: boolean }>
  ) => {
    const saved = await ops.saveStaffHours(staffId, hours);
    addToast(saved
      ? { type: 'success', title: 'برنامه کاری متخصص ذخیره شد' }
      : { type: 'error', title: 'ذخیره برنامه متخصص ناموفق بود', message: ops.error });
    return saved;
  };

  const handleAddScheduleException = async (payload: ScheduleExceptionInput) => {
    const saved = await ops.addException(payload);
    addToast(saved
      ? { type: 'success', title: 'استثنای تقویم ثبت شد' }
      : { type: 'error', title: 'ثبت استثنای تقویم ناموفق بود', message: ops.error });
    return saved;
  };

  const handleDeleteScheduleException = async (exceptionId: string) => {
    const saved = await ops.deleteException(exceptionId);
    addToast(saved
      ? { type: 'success', title: 'استثنای تقویم حذف شد' }
      : { type: 'error', title: 'حذف استثنای تقویم ناموفق بود', message: ops.error });
    return saved;
  };

  const loadBillingAvailability = useCallback(async () => {
    if (isDemoMode || !salonId) return;
    setBillingLoading(true);
    try {
      const result = await api.get<{ paymentEnabled: boolean }>(
        `/api/salon/${encodeURIComponent(salonId)}/subscription`
      );
      setPaymentEnabled(Boolean(result.paymentEnabled));
    } catch (error) {
      setPaymentEnabled(false);
      const message = error instanceof ApiError ? error.message : 'وضعیت درگاه پرداخت دریافت نشد.';
      addToast({ type: 'error', title: 'دریافت وضعیت پرداخت ناموفق بود', message });
    } finally {
      setBillingLoading(false);
    }
  }, [isDemoMode, salonId, addToast]);

  const openSubscriptionSheet = () => {
    setSubModalOpen(true);
    if (!isDemoMode) void loadBillingAvailability();
  };

  const handlePaySubscription = async () => {
    if (isDemoMode) {
      setIsProcessingPayment(true);
      setTimeout(() => {
        setIsProcessingPayment(false);
        updateSalonPlan(currentSalon.id, selectedPlan);
        setSubModalOpen(false);
        addToast({
          type: 'info',
          title: '[شبیه‌سازی دمو] اشتراک سالن در حافظه آزمایشی ارتقا یافت',
          message: 'توجه: این پرداخت نمایشی است و هیچ تراکنش مالی واقعی انجام نشد.',
        });
      }, 1200);
      return;
    }

    if (!paymentEnabled || selectedGateway !== 'zarinpal') {
      addToast({
        type: 'warning',
        title: 'پرداخت در دسترس نیست',
        message: 'درگاه زرین‌پال در محیط سرور فعال یا پیکربندی نشده است.',
      });
      return;
    }

    setIsProcessingPayment(true);
    try {
      const result = await api.post<{
        status: 'pending' | 'already_paid';
        paymentUrl?: string;
        attemptId: string;
      }>(
        `/api/salon/${encodeURIComponent(salonId)}/subscription/checkout`,
        { planCode: selectedPlan },
        { headers: { 'Idempotency-Key': window.crypto.randomUUID() } }
      );

      if (result.status === 'already_paid') {
        setSubModalOpen(false);
        addToast({ type: 'success', title: 'این پرداخت قبلاً تأیید شده است' });
        await ops.reload();
        return;
      }

      if (!result.paymentUrl) {
        throw new Error('آدرس پرداخت از سرور دریافت نشد.');
      }

      window.location.assign(result.paymentUrl);
    } catch (error) {
      const message = error instanceof ApiError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'شروع پرداخت ناموفق بود.';
      addToast({ type: 'error', title: 'شروع پرداخت ناموفق بود', message });
      setIsProcessingPayment(false);
    }
  };

  useEffect(() => {
    const currentUrl = new URL(window.location.href);
    const paymentStatus = currentUrl.searchParams.get('subscription_payment');
    if (!paymentStatus) return;

    if (paymentStatus === 'success') {
      addToast({
        type: 'success',
        title: 'پرداخت تأیید شد',
        message: 'اشتراک سالن در سرور ثبت و فعال شد.',
      });
      void ops.reload();
    } else if (paymentStatus === 'pending') {
      addToast({
        type: 'warning',
        title: 'تأیید پرداخت در انتظار بررسی است',
        message: 'وضعیت پرداخت هنوز قطعی نیست. از پرداخت مجدد خودداری کنید و سوابق را بررسی کنید.',
      });
    } else if (paymentStatus === 'cancelled') {
      addToast({ type: 'info', title: 'پرداخت لغو شد', message: 'اشتراک فعلی شما تغییری نکرد.' });
    } else {
      addToast({ type: 'error', title: 'پرداخت تأیید نشد', message: 'اشتراک فعال نشد و مبلغی به‌عنوان پرداخت موفق ثبت نشده است.' });
    }

    currentUrl.searchParams.delete('subscription_payment');
    currentUrl.searchParams.delete('payment_attempt');
    window.history.replaceState({}, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
  }, [addToast, ops.reload]);

  return (
    <SalonShell
      salonName={currentSalon.name}
      salonCity={currentSalon.city}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      onOpenQr={() => setQrModalOpen(true)}
      isDark={isDark}
      onToggleTheme={toggleTheme}
      supportEnabled={supportEnabled}
    >
      {activeTab === 'appointments' && (
        !isDemoMode && showReports ? (
          <SalonReportsView
            onBack={() => setShowReports(false)}
            onLoadReport={ops.loadOperationsReport}
          />
        ) : (
        <TodayTab
          bookings={isDemoMode ? salonBookings : ops.appointments}
          stats={
            isDemoMode
              ? undefined
              : {
                  completed: ops.stats?.completedCount ?? 0,
                  confirmed: ops.stats?.confirmedCount ?? 0,
                  pending: ops.stats?.pendingCount ?? 0,
                  cancelled: ops.stats?.cancelledCount ?? 0,
                  todayAppointmentsCount: ops.stats?.todayAppointmentsCount ?? 0,
                  collectedRevenue: ops.stats?.collectedRevenue ?? 0,
                  pendingCollectionRevenue: ops.stats?.pendingCollectionRevenue ?? 0,
                  upcomingCount: ops.stats?.upcomingAppointments?.length ?? 0,
                }
          }
          loading={!isDemoMode && ops.loading}
          error={!isDemoMode ? ops.error : ''}
          onRetry={!isDemoMode ? () => {
            ops.clearError();
            ops.loadStats();
          } : undefined}
          onOpenBooking={setSelectedBooking}
          onSettle={handleSettle}
          onNewBooking={() => openWalkIn()}
          onOpenReports={!isDemoMode ? () => setShowReports(true) : undefined}
          onCreateBooking={!isDemoMode
            ? (date, time, staffId) => openWalkIn({ bookingDate: date, bookingTime: time, staffId })
            : undefined}
          onSimulateOnline={isDemoMode ? () => setPersona('salon_website') : undefined}
          calendarAppointments={isDemoMode ? salonBookings : ops.calendarAppointments}
          calendarLoading={!isDemoMode && ops.calendarLoading}
          calendarError={!isDemoMode ? ops.calendarError : ''}
          workingHours={isDemoMode ? [] : ops.workingHours}
          staffHours={isDemoMode ? [] : ops.staffHours}
          exceptions={isDemoMode ? [] : ops.exceptions}
          staff={isDemoMode ? [] : ops.staff}
          onLoadCalendarRange={!isDemoMode ? ops.loadCalendarAppointments : undefined}
        />
        )
      )}
      {activeTab === 'services' && (
        <ServicesTab
          services={salonDetailed.services}
          staff={salonDetailed.staff}
          canManageServices={canManageServices}
          canManageStaff={canManageStaff}
          loading={!isDemoMode && ops.loading}
          onSaveService={ops.saveService}
          onSaveStaff={ops.saveStaff}
          onSaveStaffServices={ops.saveStaffServices}
        />
      )}
      {activeTab === 'showcase' && (
        <ShowcaseTab
          salon={salonDetailed}
          presets={luxuryBannerPresets}
          copied={copiedLink}
          onCopyLink={handleCopySalonUrl}
          onOpenQr={() => setQrModalOpen(true)}
          onSelectBanner={handleSelectBanner}
          onSaveCustomBanner={handleSaveCustomBanner}
          onSaveDetails={handleSaveShowcase}
        />
      )}
      {activeTab === 'support' && supportEnabled && <SalonSupportTab salonId={salonId} />}
      {activeTab === 'profile' && (
        <ProfileTab
          salon={currentSalon}
          isDemoMode={isDemoMode}
          onlineBooking={onlineBookingEnabled}
          onToggleOnlineBooking={(next) => handleSalonPreferenceChange('onlineBookingEnabled', next)}
          smsEnabled={smsNotificationEnabled}
          onToggleSms={(next) => handleSalonPreferenceChange('smsNotificationsEnabled', next)}
          settingsSaving={salonSettingsSaving}
          isDark={isDark}
          onSetDark={(dark) => {
            if (dark !== isDark) toggleTheme();
          }}
          onOpenSubscription={openSubscriptionSheet}
          salonOptions={salons.map((s) => ({ slug: s.slug || '', name: s.name }))}
          currentSlug={currentSalon.slug || ''}
          onChangeSalon={setCurrentSalonSlug}
          onOpenSuperAdmin={() => setPersona('super_admin')}
          workingHours={ops.workingHours}
          staffHours={ops.staffHours}
          exceptions={ops.exceptions}
          staff={ops.staff}
          onSaveWorkingHours={handleSaveWorkingHours}
          onSaveStaffHours={handleSaveStaffHours}
          onAddException={handleAddScheduleException}
          onDeleteException={handleDeleteScheduleException}
        />
      )}

      <WalkInSheet
        isOpen={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        services={activeSalonServices}
        staff={activeSalonStaff}
        initialBookingDate={walkInDefaults.bookingDate}
        initialBookingTime={walkInDefaults.bookingTime}
        initialStaffId={walkInDefaults.staffId}
        onSubmit={handleCreateWalkIn}
      />
      <BookingDetailSheet
        booking={liveSelected}
        staff={activeSalonStaff}
        onClose={() => setSelectedBooking(null)}
        onApprove={handleApprove}
        onSettle={handleSettle}
        onCancel={handleCancel}
        onMarkNoShow={handleMarkNoShow}
        onSave={handleSaveBooking}
        onLoadAvailability={!isDemoMode ? ops.loadBookingAvailability : undefined}
        onSms={handleSms}
        smsEnabled={isDemoMode}
      />
      <SubscriptionSheet
        isOpen={subModalOpen}
        onClose={() => setSubModalOpen(false)}
        isDemoMode={isDemoMode}
        plan={selectedPlan}
        onPlanChange={setSelectedPlan}
        gateway={selectedGateway}
        onGatewayChange={setSelectedGateway}
        isProcessing={isProcessingPayment || billingLoading}
        paymentEnabled={paymentEnabled}
        onPay={handlePaySubscription}
      />
      <SalonQrModal
        isOpen={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        salon={salonDetailed}
      />
    </SalonShell>
  );
};
