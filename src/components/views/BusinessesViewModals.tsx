import React from 'react';
import { Plus, X } from 'lucide-react';
import type { Salon, PlanType } from '../../types/admin';

interface BusinessesViewModalsProps {
  isAddModalOpen: boolean;
  formData: Partial<Salon>;
  onFormDataChange: (patch: Partial<Salon>) => void;
  onCloseAdd: () => void;
  onCreateSalon: (event: React.FormEvent<HTMLFormElement>) => void;
  isPlanModalOpen: boolean;
  targetSalonForPlan: Salon | null;
  selectedPlanOption: PlanType;
  onClosePlan: () => void;
  onPlanSelect: (plan: PlanType) => void;
  onSavePlanChange: () => void;
}

export const BusinessesViewModals: React.FC<BusinessesViewModalsProps> = ({
  isAddModalOpen,
  formData,
  onFormDataChange,
  onCloseAdd,
  onCreateSalon,
  isPlanModalOpen,
  targetSalonForPlan,
  selectedPlanOption,
  onClosePlan,
  onPlanSelect,
  onSavePlanChange,
}) => (
  <>
      {/* Add New Salon Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150">
          <div className="fixed inset-0" onClick={() => onCloseAdd()}></div>

          <div className="relative w-full max-w-lg bg-white dark:bg-elevated border border-stone-200 dark:border-border-default rounded-2xl shadow-2xl p-6 z-10 text-right space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200 dark:border-border-default">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-text-main flex items-center gap-2">
                <Plus className="w-4 h-4 text-rose-700 dark:text-rose-400" />
                ثبت سالن جدید
              </h3>
              <button
                onClick={() => onCloseAdd()}
                className="p-1 text-text-subtle hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={onCreateSalon} className="space-y-4 text-xs">
              <div>
                <label className="block text-zinc-700 dark:text-text-muted font-semibold mb-1">نام سالن *</label>
                <input
                  type="text"
                  required
                  value={formData.name || ''}
                  onChange={(e) => onFormDataChange({ name: e.target.value })}
                  placeholder="مثال: سالن تخصصی مهسا"
                  className="w-full px-3 py-2 bg-stone-50 dark:bg-surface border border-stone-200 dark:border-border-default rounded-xl text-zinc-900 dark:text-text-main focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-700 dark:text-text-muted font-semibold mb-1">دسته‌بندی</label>
                  <select
                    value={formData.category || 'سالن عمومی بانوان'}
                    onChange={(e) => onFormDataChange({ category: e.target.value })}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-surface border border-stone-200 dark:border-border-default rounded-xl text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-rose-500 cursor-pointer"
                  >
                    <option value="سالن تخصصی عروس و زیبایی">سالن عروس و زیبایی</option>
                    <option value="کلینیک پوست و فیشیال">کلینیک پوست و فیشیال</option>
                    <option value="مرکز تخصصی ناخن و اسپا">مرکز ناخن و اسپا</option>
                    <option value="باربرشاپ آقایان">باربرشاپ آقایان</option>
                    <option value="سالن عمومی بانوان">سالن عمومی بانوان</option>
                  </select>
                </div>

                <div>
                  <label className="block text-zinc-700 dark:text-text-muted font-semibold mb-1">پلن اشتراک</label>
                  <select
                    value={formData.plan || 'bronze'}
                    onChange={(e) => onFormDataChange({ plan: e.target.value as PlanType })}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-surface border border-stone-200 dark:border-border-default rounded-xl text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-rose-500 cursor-pointer"
                  >
                    <option value="bronze">پایه (برنزی)</option>
                    <option value="silver">حرفه‌ای (نقره‌ای)</option>
                    <option value="gold_vip">ویژه (VIP)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-700 dark:text-text-muted font-semibold mb-1">نام مدیر *</label>
                  <input
                    type="text"
                    required
                    value={formData.ownerName || ''}
                    onChange={(e) => onFormDataChange({ ownerName: e.target.value })}
                    placeholder="مثال: سارا محمدی"
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-surface border border-stone-200 dark:border-border-default rounded-xl text-zinc-900 dark:text-text-main focus:outline-none focus:border-rose-500"
                  />
                </div>

                <div>
                  <label className="block text-zinc-700 dark:text-text-muted font-semibold mb-1">شماره تماس مدیر *</label>
                  <input
                    type="tel"
                    required
                    dir="ltr"
                    value={formData.phone || ''}
                    onChange={(e) => onFormDataChange({ phone: e.target.value })}
                    placeholder="09121234567"
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-surface border border-stone-200 dark:border-border-default rounded-xl text-zinc-900 dark:text-text-main focus:outline-none focus:border-rose-500 font-mono text-left"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-700 dark:text-text-muted font-semibold mb-1">استان</label>
                  <select
                    value={formData.province || 'تهران'}
                    onChange={(e) => onFormDataChange({ province: e.target.value, city: e.target.value })}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-surface border border-stone-200 dark:border-border-default rounded-xl text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-rose-500 cursor-pointer"
                  >
                    <option value="تهران">تهران</option>
                    <option value="اصفهان">اصفهان</option>
                    <option value="فارس">فارس</option>
                    <option value="خراسان رضوی">خراسان رضوی</option>
                    <option value="آذربایجان شرقی">آذربایجان شرقی</option>
                    <option value="البرز">البرز</option>
                  </select>
                </div>

                <div>
                  <label className="block text-zinc-700 dark:text-text-muted font-semibold mb-1">شهر / محله</label>
                  <input
                    type="text"
                    value={formData.city || ''}
                    onChange={(e) => onFormDataChange({ city: e.target.value })}
                    placeholder="مثال: تهران (سعادت‌آباد)"
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-surface border border-stone-200 dark:border-border-default rounded-xl text-zinc-900 dark:text-text-main focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-zinc-700 dark:text-text-muted font-semibold mb-1">نشانی سالن</label>
                <input
                  type="text"
                  value={formData.address || ''}
                  onChange={(e) => onFormDataChange({ address: e.target.value })}
                  placeholder="خیابان، پلاک، طبقه و واحد"
                  className="w-full px-3 py-2 bg-stone-50 dark:bg-surface border border-stone-200 dark:border-border-default rounded-xl text-zinc-900 dark:text-text-main focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-stone-200 dark:border-border-default">
                <button
                  type="button"
                  onClick={() => onCloseAdd()}
                  className="px-4 py-2 text-xs font-medium text-zinc-600 dark:text-text-muted hover:text-zinc-900 bg-stone-100 dark:bg-zinc-800 rounded-xl transition-colors cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-xl transition-colors cursor-pointer"
                >
                  ثبت سالن
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Plan Changer Modal */}
      {isPlanModalOpen && targetSalonForPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150">
          <div className="fixed inset-0" onClick={() => onClosePlan()}></div>

          <div className="relative w-full max-w-md bg-white dark:bg-elevated border border-stone-200 dark:border-border-default rounded-2xl shadow-2xl p-6 z-10 text-right space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200 dark:border-border-default">
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-text-main">تغییر پلن اشتراک</h3>
                <p className="text-xs text-text-muted mt-0.5">{targetSalonForPlan.name}</p>
              </div>
              <button
                onClick={() => onClosePlan()}
                className="p-1 text-text-subtle hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              {[
                { id: 'bronze' as PlanType, title: 'پایه (برنزی)', price: 'رایگان / آزمایشی', desc: 'تا ۵ پرسنل و پیامک محدود' },
                { id: 'silver' as PlanType, title: 'حرفه‌ای (نقره‌ای)', price: '۷۵۰,۰۰۰ تومان/ماه', desc: 'تا ۱۵ پرسنل و پیامک خدماتی' },
                { id: 'gold_vip' as PlanType, title: 'ویژه (VIP)', price: '۱,۴۵۰,۰۰۰ تومان/ماه', desc: 'نامحدود و پشتیبانی اختصاصی' },
              ].map((p) => (
                <div
                  key={p.id}
                  onClick={() => onPlanSelect(p.id)}
                  className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                    selectedPlanOption === p.id
                      ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-950/20'
                      : 'border-stone-200 dark:border-border-default hover:border-stone-300'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold text-zinc-900 dark:text-text-main">
                    <span>{p.title}</span>
                    <span className="text-rose-700 dark:text-rose-400 text-[11px]">{p.price}</span>
                  </div>
                  <p className="text-[11px] text-text-muted mt-1">{p.desc}</p>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-stone-200 dark:border-border-default">
              <button
                onClick={() => onClosePlan()}
                className="px-4 py-2 text-xs text-zinc-600 dark:text-text-muted hover:text-zinc-900 bg-stone-100 dark:bg-zinc-800 rounded-xl"
              >
                انصراف
              </button>
              <button
                onClick={onSavePlanChange}
                className="px-5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-xl"
              >
                ذخیره تغییرات
              </button>
            </div>
          </div>
        </div>
      )}


  </>
);
