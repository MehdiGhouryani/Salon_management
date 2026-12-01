import React from 'react';
import { AlertTriangle, Check, CheckCircle, Eye, EyeOff, X } from 'lucide-react';
import type { Salon, SalonStatus } from '../../types/admin';
import {
  formatCurrency,
  formatNumber,
  getStatusBadge,
  maskPhone,
  toPersianDigits,
} from '../../utils/formatters';

interface BusinessesViewDrawerProps {
  salon: Salon;
  isDemoMode: boolean;
  revealPhone: boolean;
  onClose: () => void;
  onTogglePhone: () => void;
  onChangeStatus: (salon: Salon, targetStatus: SalonStatus) => void;
  onChangePlan: (salon: Salon) => void;
  onNotesChange: (salon: Salon) => void;
}

export const BusinessesViewDrawer: React.FC<BusinessesViewDrawerProps> = ({
  salon,
  isDemoMode,
  revealPhone,
  onClose,
  onTogglePhone,
  onChangeStatus,
  onChangePlan,
  onNotesChange,
}) => (
  <>
      {/* Inspected Salon Side Drawer */}
      {salon && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 animate-in fade-in duration-200">
          <div className="fixed inset-0" onClick={() => onClose()}></div>

          <div className="relative w-full max-w-md h-full bg-white dark:bg-elevated border-r border-stone-200 dark:border-border-default shadow-2xl p-6 overflow-y-auto space-y-5 text-right z-10 text-zinc-900 dark:text-text-main">
            {/* Drawer Header */}
            <div className="flex items-start justify-between pb-4 border-b border-stone-200 dark:border-border-default">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold">{salon.name}</h3>
                  <span className={`px-2 py-0.5 text-[11px] rounded-md font-medium border ${getStatusBadge(salon.status).bg} ${getStatusBadge(salon.status).text} ${getStatusBadge(salon.status).border}`}>
                    {getStatusBadge(salon.status).label}
                  </span>
                </div>
                <p className="text-xs text-text-muted mt-1">{salon.category}</p>
              </div>

              <button
                onClick={() => onClose()}
                className="p-1.5 text-text-subtle hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-2">
              {salon.status === 'pending' && (
                <button
                  onClick={() => onChangeStatus(salon, 'active')}
                  className="flex-1 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-700 text-white rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>تایید سالن</span>
                </button>
              )}

              {salon.status === 'active' && (
                <button
                  onClick={() => onChangeStatus(salon, 'suspended')}
                  className="flex-1 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>تعلیق موقت</span>
                </button>
              )}

              {salon.status === 'suspended' && (
                <button
                  onClick={() => onChangeStatus(salon, 'active')}
                  className="flex-1 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-700 text-white rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>رفع تعلیق</span>
                </button>
              )}

              <button
                onClick={() => onChangePlan(salon)}
                disabled={!isDemoMode}
                className="px-3 py-2 text-xs font-medium bg-stone-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-xl transition-colors cursor-pointer"
              >
                تغییر پلن
              </button>
            </div>

            {/* Key Facts Grid */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-stone-50 dark:bg-surface rounded-xl border border-stone-200/80 dark:border-border-default">
                <span className="text-text-muted block mb-1">وصولی ماه جاری</span>
                <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatCurrency(salon.monthlyRevenue, 'toman')}
                </span>
              </div>

              <div className="p-3 bg-stone-50 dark:bg-surface rounded-xl border border-stone-200/80 dark:border-border-default">
                <span className="text-text-muted block mb-1">کل نوبت‌ها</span>
                <span className="text-sm font-bold text-zinc-800 dark:text-zinc-200 tabular-nums">
                  {formatNumber(salon.totalAppointments)}
                </span>
              </div>

              <div className="p-3 bg-stone-50 dark:bg-surface rounded-xl border border-stone-200/80 dark:border-border-default">
                <span className="text-text-muted block mb-1">تعداد پرسنل</span>
                <span className="text-sm font-bold text-zinc-800 dark:text-zinc-200 tabular-nums">
                  {toPersianDigits(salon.activeStaffCount)} نفر
                </span>
              </div>

              <div className="p-3 bg-stone-50 dark:bg-surface rounded-xl border border-stone-200/80 dark:border-border-default">
                <span className="text-text-muted block mb-1">پلن اشتراک</span>
                <span className="text-sm font-bold text-amber-800 dark:text-amber-300">
                  {salon.plan === 'gold_vip' ? 'ویژه VIP' : salon.plan === 'silver' ? 'نقره‌ای' : 'برنزی'}
                </span>
              </div>
            </div>

            {/* Manager Contact & Location */}
            <div className="p-4 bg-stone-50 dark:bg-surface rounded-xl border border-stone-200/80 dark:border-border-default space-y-2.5 text-xs">
              <h4 className="font-bold text-zinc-900 dark:text-text-main">مشخصات تماس و نشانی</h4>
              
              <div className="flex items-center justify-between text-zinc-600 dark:text-text-muted">
                <span>مدیر:</span>
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">{salon.ownerName}</span>
              </div>

              <div className="flex items-center justify-between text-zinc-600 dark:text-text-muted">
                <span>شماره تماس:</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-800 dark:text-zinc-200" dir="ltr">
                    {revealPhone ? salon.phone : maskPhone(salon.phone)}
                  </span>
                  <button
                    onClick={() => onTogglePhone()}
                    className="text-text-subtle hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    {revealPhone ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-zinc-600 dark:text-text-muted">
                <span>ایمیل:</span>
                <span className="font-mono text-zinc-700 dark:text-text-muted" dir="ltr">{salon.email}</span>
              </div>

              <div className="pt-2 border-t border-stone-200 dark:border-border-default text-zinc-600 dark:text-text-muted">
                <span className="block text-text-muted mb-0.5">نشانی دقیق:</span>
                <p className="leading-relaxed text-zinc-800 dark:text-zinc-200">
                  {salon.province}، {salon.address}
                </p>
              </div>
            </div>

            {/* Notes */}
            <div className="space-y-1.5 text-xs">
              <h4 className="font-bold text-zinc-900 dark:text-text-main">یادداشت نظارتی</h4>
              {!isDemoMode && <p className="text-[11px] text-[var(--text-muted)]">ذخیره یادداشت نظارتی در سرور هنوز پیاده‌سازی نشده است.</p>}
              <textarea
                disabled={!isDemoMode}
                value={salon.notes || ''}
                onChange={(e) => {
                  onNotesChange({ ...salon, notes: e.target.value });
                }}
                rows={3}
                placeholder="یادداشت در مورد سالن، مدارک و سوابق..."
                className="w-full p-2.5 bg-stone-50 dark:bg-surface border border-stone-200 dark:border-border-default rounded-xl text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:border-rose-500"
              />
            </div>
          </div>
        </div>
      )}
  </>
);
