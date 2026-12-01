import React, { type ReactNode } from 'react';
import { AlertTriangle, Check, CheckCircle, Edit2, Eye } from 'lucide-react';
import type { Salon, SalonStatus } from '../../types/admin';
import {
  formatCurrency,
  getStatusBadge,
  maskPhone,
  toPersianDigits,
} from '../../utils/formatters';
import { Pagination } from '../common/Pagination';

interface BusinessesViewResultsProps {
  viewMode: 'grid' | 'table';
  salons: Salon[];
  totalItems: number;
  totalPages: number;
  page: number;
  pageSize: number;
  isDemoMode: boolean;
  emptyState: ReactNode;
  onPageChange: (page: number) => void;
  onSelectSalon: (salon: Salon) => void;
  onChangeStatus: (salon: Salon, targetStatus: SalonStatus) => void;
  onChangePlan: (salon: Salon) => void;
}

export const BusinessesViewResults: React.FC<BusinessesViewResultsProps> = ({
  viewMode,
  salons,
  totalItems,
  totalPages,
  page,
  pageSize,
  isDemoMode,
  emptyState,
  onPageChange,
  onSelectSalon,
  onChangeStatus,
  onChangePlan,
}) => (
  <>
      {/* VIEW 1: UNCLUTTERED MODERN CARD GRID (PRIMARY) */}
      {viewMode === 'grid' && (
        <div className="space-y-4">
          {totalItems > 0 ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {salons.map((salon) => {
                  const badge = getStatusBadge(salon.status);

                  return (
                    <div
                      key={salon.id}
                      className="p-5 rounded-2xl bg-white dark:bg-surface border border-slate-200/90 dark:border-border-default hover:border-slate-300 dark:hover:border-slate-500 transition-colors flex flex-col justify-between group"
                    >
                      <div>
                        {/* Card Header: Icon, Name, Category & Status Badge */}
                        <div className="flex items-start justify-between gap-3 mb-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-elevated border border-slate-200 dark:border-border-default flex items-center justify-center font-bold text-brand-accent dark:text-brand-accent shrink-0">
                              {salon.name.slice(0, 1)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <h3 className="font-bold text-slate-900 dark:text-text-main text-sm truncate">
                                  {salon.name}
                                </h3>
                                {salon.verifiedBadge && (
                                  <span className="text-[#0369A1] dark:text-[#38BDF8] text-xs font-bold" title="دارای تاییدیه رسمی">✓</span>
                                )}
                              </div>
                              <p className="text-[11px] text-text-muted dark:text-text-muted truncate mt-0.5">
                                {salon.category}
                              </p>
                            </div>
                          </div>

                          <span className={`px-2 py-0.5 text-[11px] rounded-md font-medium border shrink-0 ${badge.bg} ${badge.text} ${badge.border}`}>
                            {badge.label}
                          </span>
                        </div>

                        {/* Owner, City & Contact */}
                        <div className="space-y-1.5 py-2.5 border-y border-slate-100 dark:border-border-default text-xs">
                          <div className="flex items-center justify-between text-slate-600 dark:text-text-muted">
                            <span>مدیر سالن:</span>
                            <span className="font-semibold text-slate-800 dark:text-text-main">{salon.ownerName}</span>
                          </div>

                          <div className="flex items-center justify-between text-slate-600 dark:text-text-muted">
                            <span>موقعیت:</span>
                            <span className="text-slate-700 dark:text-text-main">{salon.city} ({salon.province})</span>
                          </div>

                          <div className="flex items-center justify-between text-slate-600 dark:text-text-muted">
                            <span>شماره تماس:</span>
                            <span className="font-mono text-slate-700 dark:text-text-main" dir="ltr">
                              {maskPhone(salon.phone)}
                            </span>
                          </div>
                        </div>

                        {/* Clean Metrics Row */}
                        <div className="grid grid-cols-3 gap-2 my-3 text-center">
                          <div className="p-2 rounded-xl bg-slate-50 dark:bg-subsurface border border-slate-100 dark:border-border-default/60">
                            <span className="text-[11px] text-text-muted dark:text-text-muted block mb-0.5">وصولی ماه</span>
                            <span className="text-xs font-bold text-emerald-600 dark:text-status-success tabular-nums">
                              {formatCurrency(salon.monthlyRevenue, 'toman')}
                            </span>
                          </div>

                          <div className="p-2 rounded-xl bg-slate-50 dark:bg-subsurface border border-slate-100 dark:border-border-default/60">
                            <span className="text-[11px] text-text-muted dark:text-text-muted block mb-0.5">نوبت‌ها</span>
                            <span className="text-xs font-bold text-slate-800 dark:text-text-main tabular-nums">
                              {toPersianDigits(salon.totalAppointments)}
                            </span>
                          </div>

                          <div className="p-2 rounded-xl bg-slate-50 dark:bg-subsurface border border-slate-100 dark:border-border-default/60">
                            <span className="text-[11px] text-text-muted dark:text-text-muted block mb-0.5">پرسنل</span>
                            <span className="text-xs font-bold text-slate-800 dark:text-text-main tabular-nums">
                              {toPersianDigits(salon.activeStaffCount)} نفر
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Footer: Plan Badge & Action Buttons */}
                      <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-border-default">
                        <button
                          onClick={() => onChangePlan(salon)}
                          disabled={!isDemoMode}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center gap-1.5 bg-slate-100 dark:bg-elevated border-slate-200 dark:border-border-default text-slate-700 dark:text-text-main"
                        >
                          <span>{salon.plan === 'gold_vip' ? 'بسته VIP' : salon.plan === 'silver' ? 'نقره‌ای' : 'برنزی'}</span>
                          <Edit2 className="w-2.5 h-2.5 opacity-60" />
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => onSelectSalon(salon)}
                            className="p-1.5 text-text-muted hover:text-slate-800 dark:text-text-muted dark:hover:text-text-main hover:bg-slate-100 dark:hover:bg-elevated rounded-lg transition-colors cursor-pointer"
                            title="مشاهده جزئیات کامل"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {salon.status === 'pending' && (
                            <button
                              onClick={() => onChangeStatus(salon, 'active')}
                              className="px-2.5 py-1 text-xs font-semibold bg-[#047857] hover:bg-[#065F46] dark:bg-status-success dark:hover:bg-[#10B981] text-white dark:text-canvas rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                              title="تایید سالن"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>تایید</span>
                            </button>
                          )}

                          {salon.status === 'active' && (
                            <button
                              onClick={() => onChangeStatus(salon, 'suspended')}
                              className="p-1.5 text-amber-600 dark:text-status-warning hover:bg-amber-50 dark:hover:bg-amber-950/30 rounded-lg transition-colors cursor-pointer"
                              title="تعلیق فعالیت"
                            >
                              <AlertTriangle className="w-4 h-4" />
                            </button>
                          )}

                          {salon.status === 'suspended' && (
                            <button
                              onClick={() => onChangeStatus(salon, 'active')}
                              className="p-1.5 text-emerald-600 dark:text-status-success hover:bg-emerald-50 dark:hover:bg-emerald-950/30 rounded-lg transition-colors cursor-pointer"
                              title="فعال‌سازی مجدد"
                            >
                              <CheckCircle className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <Pagination
                currentPage={page}
                totalPages={totalPages}
                totalItems={totalItems}
                pageSize={pageSize}
                onPageChange={onPageChange}
                onLoadMore={page < totalPages ? () => onPageChange(page + 1) : undefined}
                hasMore={page < totalPages}
                itemLabel="سالن"
              />
            </>
          ) : (
            emptyState
          )}
        </div>
      )}

      {/* VIEW 2: COMPACT CLEAN TABLE (ALTERNATIVE) */}
      {viewMode === 'table' && (
        <div className="rounded-2xl bg-white dark:bg-surface border border-slate-200 dark:border-border-default overflow-hidden">
          {totalItems > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="border-b border-border-default text-xs font-medium text-text-muted">
                    <tr>
                      <th className="py-3 px-4">نام سالن و دسته‌بندی</th>
                      <th className="py-3 px-4">مدیر و تماس</th>
                      <th className="py-3 px-4 hidden md:table-cell">شهر</th>
                      <th className="py-3 px-4 hidden sm:table-cell">پلن</th>
                      <th className="py-3 px-4 hidden lg:table-cell">وصولی ماه</th>
                      <th className="py-3 px-4 hidden xl:table-cell">پرسنل</th>
                      <th className="py-3 px-4">وضعیت</th>
                      <th className="py-3 px-4 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-border-default text-slate-700 dark:text-text-main">
                    {salons.map((salon) => {
                      const badge = getStatusBadge(salon.status);

                      return (
                        <tr key={salon.id} className="hover:bg-slate-50/60 dark:hover:bg-elevated/50 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-elevated flex items-center justify-center font-bold text-text-main shrink-0 border border-border-default">
                                {salon.name.slice(0, 1)}
                              </div>
                              <div>
                                <span className="font-bold text-slate-900 dark:text-text-main block">{salon.name}</span>
                                <span className="text-[11px] text-text-muted dark:text-text-muted">{salon.category}</span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="block font-medium">{salon.ownerName}</span>
                            <span className="font-mono text-[11px] text-text-muted dark:text-text-muted" dir="ltr">{maskPhone(salon.phone)}</span>
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-text-muted hidden md:table-cell">{salon.city}</td>
                          <td className="py-3 px-4 hidden sm:table-cell">
                            <span className="text-[11px] font-semibold text-slate-700 dark:text-text-main">
                              {salon.plan === 'gold_vip' ? 'VIP' : salon.plan === 'silver' ? 'نقره‌ای' : 'برنزی'}
                            </span>
                          </td>
                          <td className="py-3 px-4 tabular-nums text-text-main hidden lg:table-cell">
                            {formatCurrency(salon.monthlyRevenue, 'toman')}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-text-muted hidden xl:table-cell">
                            {toPersianDigits(salon.activeStaffCount)} نفر
                          </td>
                          <td className="py-3 px-4">
                            <span className={`inline-block px-2 py-0.5 text-[11px] rounded-md font-medium border ${badge.bg} ${badge.text} ${badge.border}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                onClick={() => onSelectSalon(salon)}
                                className="p-1.5 text-text-subtle hover:text-slate-800 dark:hover:text-text-main rounded-lg"
                                title="جزئیات"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {salon.status === 'pending' && (
                                <button
                                  onClick={() => onChangeStatus(salon, 'active')}
                                  className="p-1.5 text-emerald-600 dark:text-status-success rounded-lg hover:bg-emerald-50 dark:hover:bg-status-success/15"
                                  title="تایید"
                                >
                                  <Check className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <Pagination
                currentPage={page}
                totalPages={totalPages}
                totalItems={totalItems}
                pageSize={pageSize}
                onPageChange={onPageChange}
                onLoadMore={page < totalPages ? () => onPageChange(page + 1) : undefined}
                hasMore={page < totalPages}
                itemLabel="سالن"
              />
            </>
          ) : (
            emptyState
          )}
        </div>
      )}
  </>
);
