import React, { useState } from 'react';
import { formatNumber, toPersianDigits } from '../../utils/formatters';
import type { SalonServiceItem, SalonStaffItem } from '../../mock/salonDirectoryData';
import { Avatar } from '../ui/Avatar';
import { EmptyState } from '../ui/EmptyState';
import { PageTitle } from './PageTitle';

type ServiceDraft = {
  id?: string;
  name: string;
  category: SalonServiceItem['category'];
  price: string;
  durationMinutes: string;
  description: string;
  isActive: boolean;
};

type StaffDraft = {
  id?: string;
  name: string;
  phone: string;
  role: string;
  specialty: string;
  isActive: boolean;
  assignedServiceIds: string[];
  serviceOverrides: Record<string, { customPrice: string; customDurationMinutes: string; isPrimary: boolean }>;
};

interface ServicesTabProps {
  services: SalonServiceItem[];
  staff: SalonStaffItem[];
  canManageServices?: boolean;
  canManageStaff?: boolean;
  loading?: boolean;
  onSaveService: (payload: Record<string, unknown>, serviceId?: string) => Promise<boolean>;
  onSaveStaff: (
    payload: Record<string, unknown>,
    staffId?: string
  ) => Promise<{ ok: boolean; staffId?: string }>;
  onSaveStaffServices: (
    staffId: string,
    assignments: Array<{
      serviceId: string;
      customPrice: number | null;
      customDurationMinutes: number | null;
      isPrimary: boolean;
    }>
  ) => Promise<boolean>;
}

const SERVICE_CATEGORIES: Array<{ value: SalonServiceItem['category']; label: string }> = [
  { value: 'hair', label: 'مو و شینیون' },
  { value: 'nail', label: 'ناخن' },
  { value: 'skin', label: 'پوست و فیشیال' },
  { value: 'makeup', label: 'میکاپ و چهره' },
  { value: 'lash', label: 'مژه و ابرو' },
  { value: 'men', label: 'پیرایش آقایان' },
  { value: 'spa', label: 'اسپا و مراقبت' },
];

const INPUT_CLASS =
  'w-full min-h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--text-muted)]';
const BUTTON_CLASS =
  'inline-flex min-h-10 items-center justify-center rounded-xl border border-[var(--border-default)] px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-50 transition-colors';

const fa = (value: number) => toPersianDigits(String(value));
const isActive = (item: { isActive?: boolean }) => item.isActive !== false;

function toLatinDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

function serviceDraftFrom(service?: SalonServiceItem): ServiceDraft {
  const durationText = service?.durationMinutes
    ? String(service.durationMinutes)
    : toLatinDigits(String(service?.duration || '60')).replace(/[^0-9]/g, '') || '60';
  return {
    id: service?.id,
    name: service?.name || '',
    category: service?.category || 'hair',
    price: service ? String(service.price) : '',
    durationMinutes: durationText,
    description: service?.description || '',
    isActive: isActive(service || {}),
  };
}

function staffDraftFrom(member?: SalonStaffItem): StaffDraft {
  return {
    id: member?.id,
    name: member?.name || '',
    phone: member?.phone || '',
    role: member?.role || '',
    specialty: member?.specialty || '',
    isActive: isActive(member || {}),
    assignedServiceIds: [...(member?.assignedServiceIds || [])],
    serviceOverrides: Object.fromEntries(
      (member?.assignedServices || []).map((assignment) => [
        assignment.serviceId,
        {
          customPrice: assignment.customPrice == null ? '' : String(assignment.customPrice),
          customDurationMinutes: assignment.customDurationMinutes == null
            ? ''
            : String(assignment.customDurationMinutes),
          isPrimary: Boolean(assignment.isPrimary),
        },
      ])
    ),
  };
}

export const ServicesTab: React.FC<ServicesTabProps> = ({
  services,
  staff,
  canManageServices = false,
  canManageStaff = false,
  loading = false,
  onSaveService,
  onSaveStaff,
  onSaveStaffServices,
}) => {
  const [section, setSection] = useState<'services' | 'staff'>('services');
  const [modal, setModal] = useState<'service' | 'staff' | null>(null);
  const [serviceDraft, setServiceDraft] = useState<ServiceDraft>(() => serviceDraftFrom());
  const [staffDraft, setStaffDraft] = useState<StaffDraft>(() => staffDraftFrom());
  const [saving, setSaving] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState('');

  const closeModal = () => {
    if (saving) return;
    setModal(null);
    setFormError('');
  };

  const openService = (service?: SalonServiceItem) => {
    setServiceDraft(serviceDraftFrom(service));
    setFormError('');
    setFeedback('');
    setModal('service');
  };

  const openStaff = (member?: SalonStaffItem) => {
    setStaffDraft(staffDraftFrom(member));
    setFormError('');
    setFeedback('');
    setModal('staff');
  };

  const handleSaveService = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const price = Number(toLatinDigits(serviceDraft.price));
    const durationMinutes = Number(toLatinDigits(serviceDraft.durationMinutes));
    if (!serviceDraft.name.trim()) {
      setFormError('نام خدمت را وارد کنید.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setFormError('قیمت خدمت باید صفر یا بیشتر باشد.');
      return;
    }
    if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
      setFormError('مدت زمان باید یک عدد صحیح بزرگ‌تر از صفر باشد.');
      return;
    }

    setSaving(true);
    setFormError('');
    const payload = {
      name: serviceDraft.name.trim(),
      category: serviceDraft.category,
      categoryLabel: SERVICE_CATEGORIES.find((item) => item.value === serviceDraft.category)?.label || 'سایر خدمات',
      price,
      durationMinutes,
      description: serviceDraft.description.trim(),
      isActive: serviceDraft.isActive,
    };
    try {
      const ok = await onSaveService(payload, serviceDraft.id);
      if (!ok) {
        setFormError('ذخیره خدمت انجام نشد. دسترسی و ارتباط با سرور را بررسی کنید.');
        return;
      }
      setFeedback(serviceDraft.id ? 'خدمت بروزرسانی شد.' : 'خدمت جدید ثبت شد.');
      setModal(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStaff = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!staffDraft.name.trim() || !staffDraft.role.trim()) {
      setFormError('نام پرسنل و عنوان شغلی الزامی هستند.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const saved = await onSaveStaff(
        {
          name: staffDraft.name.trim(),
          phone: staffDraft.phone.trim() || null,
          role: staffDraft.role.trim(),
          specialty: staffDraft.specialty.trim() || null,
          isActive: staffDraft.isActive,
        },
        staffDraft.id
      );
      if (!saved.ok || !saved.staffId) {
        setFormError('ذخیره مشخصات پرسنل انجام نشد. دسترسی و ارتباط با سرور را بررسی کنید.');
        return;
      }

      const assignments = [];
      for (const serviceId of staffDraft.assignedServiceIds) {
        const override = staffDraft.serviceOverrides[serviceId] || {
          customPrice: '',
          customDurationMinutes: '',
          isPrimary: false,
        };
        const priceText = toLatinDigits(override.customPrice.trim());
        const durationText = toLatinDigits(override.customDurationMinutes.trim());
        const customPrice = priceText === '' ? null : Number(priceText);
        const customDurationMinutes = durationText === '' ? null : Number(durationText);

        if (customPrice !== null && (!Number.isSafeInteger(customPrice) || customPrice < 0)) {
          setFormError('قیمت اختصاصی باید یک عدد صحیح صفر یا بیشتر باشد.');
          return;
        }
        if (customDurationMinutes !== null && (!Number.isSafeInteger(customDurationMinutes) || customDurationMinutes <= 0)) {
          setFormError('مدت اختصاصی باید یک عدد صحیح بزرگ‌تر از صفر باشد.');
          return;
        }

        assignments.push({
          serviceId,
          customPrice,
          customDurationMinutes,
          isPrimary: override.isPrimary,
        });
      }

      const assignmentsSaved = await onSaveStaffServices(saved.staffId, assignments);
      if (!assignmentsSaved) {
        setFormError('مشخصات پرسنل ذخیره شد، اما تخصیص خدمات کامل نشد. دوباره ذخیره را انجام دهید.');
        return;
      }

      setFeedback(staffDraft.id ? 'مشخصات پرسنل بروزرسانی شد.' : 'پرسنل جدید ثبت شد.');
      setModal(null);
    } finally {
      setSaving(false);
    }
  };

  const toggleService = async (service: SalonServiceItem) => {
    const nextActive = !isActive(service);
    setBusyKey('service:' + service.id);
    setFeedback('');
    const ok = await onSaveService({ isActive: nextActive }, service.id);
    setBusyKey('');
    setFeedback(
      ok
        ? (nextActive ? 'خدمت فعال شد.' : 'خدمت غیرفعال شد.')
        : 'تغییر وضعیت خدمت انجام نشد.'
    );
  };

  const toggleStaff = async (member: SalonStaffItem) => {
    const nextActive = !isActive(member);
    setBusyKey('staff:' + member.id);
    setFeedback('');
    const result = await onSaveStaff({ isActive: nextActive }, member.id);
    setBusyKey('');
    setFeedback(
      result.ok
        ? (nextActive ? 'پرسنل فعال شد.' : 'پرسنل غیرفعال شد.')
        : 'تغییر وضعیت پرسنل انجام نشد.'
    );
  };

  const activeServiceCount = services.filter(isActive).length;
  const activeStaffCount = staff.filter(isActive).length;

  return (
    <div>
      <PageTitle
        title="مدیریت خدمات و پرسنل"
        sub={fa(services.length) + ' خدمت · ' + fa(staff.length) + ' نفر پرسنل'}
      />

      <div className="mb-5 flex rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-1">
        <button
          type="button"
          onClick={() => setSection('services')}
          className={'flex-1 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ' + (section === 'services' ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]')}
          aria-pressed={section === 'services'}
        >
          خدمات ({fa(services.length)})
        </button>
        <button
          type="button"
          onClick={() => setSection('staff')}
          className={'flex-1 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ' + (section === 'staff' ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]')}
          aria-pressed={section === 'staff'}
        >
          پرسنل ({fa(staff.length)})
        </button>
      </div>

      {(feedback || formError) && (
        <div
          role="status"
          aria-live="polite"
          className="mb-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm text-[var(--text-secondary)]"
        >
          {formError || feedback}
        </div>
      )}

      {loading && services.length === 0 && staff.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
          در حال دریافت اطلاعات خدمات و پرسنل...
        </div>
      ) : section === 'services' ? (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">فهرست خدمات</h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {fa(activeServiceCount)} خدمت فعال از {fa(services.length)} خدمت
              </p>
            </div>
            {canManageServices && (
              <button type="button" className={BUTTON_CLASS} onClick={() => openService()}>
                افزودن خدمت
              </button>
            )}
          </div>

          {services.length === 0 ? (
            <EmptyState title="هنوز خدمتی تعریف نشده" />
          ) : (
            <ul className="space-y-3">
              {services.map((service) => (
                <li
                  key={service.id}
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{service.name}</h3>
                        <span className={'rounded-full px-2 py-0.5 text-[11px] ' + (isActive(service) ? 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]' : 'bg-[var(--bg-canvas)] text-[var(--text-muted)]')}>
                          {isActive(service) ? 'فعال' : 'غیرفعال'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {service.categoryLabel || 'سایر خدمات'} · {service.duration || ((service.durationMinutes || 60) + ' دقیقه')}
                      </p>
                    </div>
                    <div className="shrink-0 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatNumber(service.price)}
                      <span className="ms-1 text-[11px] font-normal text-[var(--text-muted)]">تومان</span>
                    </div>
                  </div>
                  {service.description && (
                    <p className="mt-2 text-xs leading-6 text-[var(--text-secondary)]">{service.description}</p>
                  )}
                  {canManageServices && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-3">
                      <button type="button" className={BUTTON_CLASS} onClick={() => openService(service)}>
                        ویرایش
                      </button>
                      <button
                        type="button"
                        className={BUTTON_CLASS}
                        disabled={busyKey === 'service:' + service.id}
                        onClick={() => void toggleService(service)}
                      >
                        {busyKey === 'service:' + service.id ? 'در حال ذخیره...' : (isActive(service) ? 'غیرفعال‌سازی' : 'فعال‌سازی')}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">فهرست پرسنل</h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {fa(activeStaffCount)} نفر فعال از {fa(staff.length)} نفر
              </p>
            </div>
            {canManageStaff && (
              <button type="button" className={BUTTON_CLASS} onClick={() => openStaff()}>
                افزودن پرسنل
              </button>
            )}
          </div>

          {staff.length === 0 ? (
            <EmptyState title="هنوز پرسنلی ثبت نشده" />
          ) : (
            <ul className="space-y-3">
              {staff.map((member) => {
                const assignedNames = services
                  .filter((service) => (member.assignedServiceIds || []).includes(service.id))
                  .map((service) => service.name);
                return (
                  <li
                    key={member.id}
                    className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                  >
                    <div className="flex items-start gap-3">
                      <Avatar src={member.avatar} name={member.name} size={44} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{member.name}</h3>
                          <span className={'rounded-full px-2 py-0.5 text-[11px] ' + (isActive(member) ? 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]' : 'bg-[var(--bg-canvas)] text-[var(--text-muted)]')}>
                            {isActive(member) ? 'فعال' : 'غیرفعال'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-secondary)]">
                          {member.role}{member.specialty ? ' · ' + member.specialty : ''}
                        </p>
                        {member.phone && (
                          <p dir="ltr" className="mt-1 text-start text-xs text-[var(--text-muted)]">{member.phone}</p>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 rounded-xl bg-[var(--bg-canvas)] px-3 py-2.5">
                      <div className="mb-1 text-[11px] font-semibold text-[var(--text-muted)]">خدمات تخصیص‌یافته</div>
                      <p className="text-xs leading-6 text-[var(--text-secondary)]">
                        {assignedNames.length ? assignedNames.join('، ') : 'هنوز خدمتی به این پرسنل تخصیص داده نشده'}
                      </p>
                    </div>
                    {canManageStaff && (
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-3">
                        <button type="button" className={BUTTON_CLASS} onClick={() => openStaff(member)}>
                          ویرایش و تخصیص خدمات
                        </button>
                        <button
                          type="button"
                          className={BUTTON_CLASS}
                          disabled={busyKey === 'staff:' + member.id}
                          onClick={() => void toggleStaff(member)}
                        >
                          {busyKey === 'staff:' + member.id ? 'در حال ذخیره...' : (isActive(member) ? 'غیرفعال‌سازی' : 'فعال‌سازی')}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {modal === 'service' && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <form
            dir="rtl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="service-editor-title"
            onSubmit={handleSaveService}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-2xl sm:rounded-3xl"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id="service-editor-title" className="text-base font-bold text-[var(--text-primary)]">
                {serviceDraft.id ? 'ویرایش خدمت' : 'افزودن خدمت جدید'}
              </h2>
              <button type="button" className={BUTTON_CLASS} onClick={closeModal} disabled={saving}>بستن</button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                نام خدمت
                <input className={INPUT_CLASS + ' mt-1'} value={serviceDraft.name} onChange={(event) => setServiceDraft((prev) => ({ ...prev, name: event.target.value }))} required />
              </label>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                دسته‌بندی
                <select className={INPUT_CLASS + ' mt-1'} value={serviceDraft.category} onChange={(event) => setServiceDraft((prev) => ({ ...prev, category: event.target.value as SalonServiceItem['category'] }))}>
                  {SERVICE_CATEGORIES.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  قیمت (تومان)
                  <input dir="ltr" inputMode="numeric" type="number" min="0" step="1" className={INPUT_CLASS + ' mt-1 text-left'} value={serviceDraft.price} onChange={(event) => setServiceDraft((prev) => ({ ...prev, price: event.target.value }))} required />
                </label>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  مدت (دقیقه)
                  <input dir="ltr" inputMode="numeric" type="number" min="1" step="1" className={INPUT_CLASS + ' mt-1 text-left'} value={serviceDraft.durationMinutes} onChange={(event) => setServiceDraft((prev) => ({ ...prev, durationMinutes: event.target.value }))} required />
                </label>
              </div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                توضیحات
                <textarea rows={3} className={INPUT_CLASS + ' mt-1 resize-y'} value={serviceDraft.description} onChange={(event) => setServiceDraft((prev) => ({ ...prev, description: event.target.value }))} />
              </label>
              <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                <input type="checkbox" checked={serviceDraft.isActive} onChange={(event) => setServiceDraft((prev) => ({ ...prev, isActive: event.target.checked }))} />
                خدمت فعال باشد
              </label>
            </div>

            {formError && <p role="alert" className="mt-3 text-xs text-[var(--text-secondary)]">{formError}</p>}
            <div className="mt-5 flex gap-2">
              <button type="submit" className={BUTTON_CLASS + ' flex-1'} disabled={saving}>
                {saving ? 'در حال ذخیره...' : 'ذخیره خدمت'}
              </button>
              <button type="button" className={BUTTON_CLASS} disabled={saving} onClick={closeModal}>انصراف</button>
            </div>
          </form>
        </div>
      )}

      {modal === 'staff' && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <form
            dir="rtl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-editor-title"
            onSubmit={handleSaveStaff}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-2xl sm:rounded-3xl"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id="staff-editor-title" className="text-base font-bold text-[var(--text-primary)]">
                {staffDraft.id ? 'ویرایش پرسنل' : 'افزودن پرسنل'}
              </h2>
              <button type="button" className={BUTTON_CLASS} onClick={closeModal} disabled={saving}>بستن</button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                نام و نام خانوادگی
                <input className={INPUT_CLASS + ' mt-1'} value={staffDraft.name} onChange={(event) => setStaffDraft((prev) => ({ ...prev, name: event.target.value }))} required />
              </label>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                شماره تماس (اختیاری)
                <input dir="ltr" inputMode="tel" className={INPUT_CLASS + ' mt-1 text-left'} value={staffDraft.phone} onChange={(event) => setStaffDraft((prev) => ({ ...prev, phone: event.target.value }))} />
              </label>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                عنوان شغلی
                <input className={INPUT_CLASS + ' mt-1'} value={staffDraft.role} onChange={(event) => setStaffDraft((prev) => ({ ...prev, role: event.target.value }))} placeholder="مثلاً متخصص شینیون" required />
              </label>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                تخصص
                <input className={INPUT_CLASS + ' mt-1'} value={staffDraft.specialty} onChange={(event) => setStaffDraft((prev) => ({ ...prev, specialty: event.target.value }))} />
              </label>
              <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                <input type="checkbox" checked={staffDraft.isActive} onChange={(event) => setStaffDraft((prev) => ({ ...prev, isActive: event.target.checked }))} />
                پرسنل فعال باشد
              </label>

              <fieldset className="rounded-2xl border border-[var(--border-default)] p-3">
                <legend className="px-1 text-xs font-semibold text-[var(--text-secondary)]">تخصیص خدمات به این پرسنل</legend>
                {services.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">ابتدا خدمات سالن را تعریف کنید.</p>
                ) : (
                  <div className="max-h-48 space-y-2 overflow-y-auto">
                    {services.map((service) => {
                      const checked = staffDraft.assignedServiceIds.includes(service.id);
                      const available = isActive(service);
                      return (
                        <div key={service.id} className="w-full rounded-xl border border-[var(--border-subtle)] p-2.5">
                          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!available && !checked}
                              onChange={(event) => setStaffDraft((prev) => ({
                                ...prev,
                                assignedServiceIds: event.target.checked
                                  ? Array.from(new Set([...prev.assignedServiceIds, service.id]))
                                  : prev.assignedServiceIds.filter((id) => id !== service.id),
                                serviceOverrides: event.target.checked
                                  ? {
                                      ...prev.serviceOverrides,
                                      [service.id]: prev.serviceOverrides[service.id] || {
                                        customPrice: '',
                                        customDurationMinutes: '',
                                        isPrimary: false,
                                      },
                                    }
                                  : prev.serviceOverrides,
                              }))}
                            />
                            <span className="flex-1 font-medium">{service.name}</span>
                            {!available && <span className="text-[10px] text-[var(--text-muted)]">غیرفعال</span>}
                          </label>
                          {checked && (
                            <>
                              <div className="mt-2 grid grid-cols-2 gap-2">
                                <label className="block text-[10px] text-[var(--text-muted)]">
                                  تعرفه اختصاصی (تومان)
                                  <input
                                    dir="ltr"
                                    inputMode="numeric"
                                    type="number"
                                    min="0"
                                    step="1"
                                    placeholder={String(service.price)}
                                    className={INPUT_CLASS + ' mt-1 text-left'}
                                    value={staffDraft.serviceOverrides[service.id]?.customPrice ?? ''}
                                    onChange={(event) => setStaffDraft((prev) => ({
                                      ...prev,
                                      serviceOverrides: {
                                        ...prev.serviceOverrides,
                                        [service.id]: {
                                          ...(prev.serviceOverrides[service.id] || { customPrice: '', customDurationMinutes: '', isPrimary: false }),
                                          customPrice: event.target.value,
                                        },
                                      },
                                    }))}
                                  />
                                </label>
                                <label className="block text-[10px] text-[var(--text-muted)]">
                                  مدت اختصاصی (دقیقه)
                                  <input
                                    dir="ltr"
                                    inputMode="numeric"
                                    type="number"
                                    min="1"
                                    step="1"
                                    placeholder={String(service.durationMinutes || 60)}
                                    className={INPUT_CLASS + ' mt-1 text-left'}
                                    value={staffDraft.serviceOverrides[service.id]?.customDurationMinutes ?? ''}
                                    onChange={(event) => setStaffDraft((prev) => ({
                                      ...prev,
                                      serviceOverrides: {
                                        ...prev.serviceOverrides,
                                        [service.id]: {
                                          ...(prev.serviceOverrides[service.id] || { customPrice: '', customDurationMinutes: '', isPrimary: false }),
                                          customDurationMinutes: event.target.value,
                                        },
                                      },
                                    }))}
                                  />
                                </label>
                              </div>
                              <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                                فیلد خالی یعنی استفاده از تعرفه و مدت پایه خدمت.
                              </p>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </fieldset>
            </div>

            {formError && <p role="alert" className="mt-3 text-xs text-[var(--text-secondary)]">{formError}</p>}
            <div className="mt-5 flex gap-2">
              <button type="submit" className={BUTTON_CLASS + ' flex-1'} disabled={saving}>
                {saving ? 'در حال ذخیره...' : 'ذخیره پرسنل و خدمات'}
              </button>
              <button type="button" className={BUTTON_CLASS} disabled={saving} onClick={closeModal}>انصراف</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
