import React, { useState } from 'react';
import {
  Search,
  Bell,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  Command,
  Keyboard,
  Menu,
} from 'lucide-react';
import { useAdmin, AdminTab } from '../../context/AdminContext';
import { toPersianDigits } from '../../utils/formatters';
import { ThemeToggle } from './ThemeToggle';

const tabTitles: Record<AdminTab, { title: string; subtitle: string }> = {
  overview: { title: 'داشبورد نظارتی', subtitle: 'وضعیت کل شبکه سالن‌ها و شاخص‌های کلیدی' },
  businesses: { title: 'سالن‌ها و مراکز', subtitle: 'بررسی مدارک، تایید صلاحیت و اشتراک‌ها' },
  users: { title: 'کاربران و پرسنل', subtitle: 'مدیریت دسترسی‌ها و احراز هویت' },
  subscriptions: { title: 'اشتراک‌ها و تراکنش‌ها', subtitle: 'تعرفه‌ها، تمدیدها و گردش مالی پلتفرم' },
  messages: { title: 'مرکز پیامک و دیسپچ', subtitle: 'صف ارسال پیامک‌های نوبت‌دهی و اطلاع‌رسانی' },
  support: { title: 'مرکز پشتیبانی', subtitle: 'تیکت‌ها و درخواست‌های مدیران سالن' },
  operations: { title: 'سلامت سرور و سیستم', subtitle: 'پایش منابع سرور، کش و وضعیت وب‌سرویس‌ها' },
  security: { title: 'مرکز امنیت و لاگ‌ها', subtitle: 'لاگ‌های امنیتی، نشست‌های فعال و رویدادها' },
  settings: { title: 'تنظیمات هسته', subtitle: 'تنظیمات پلتفرم، کلیدهای ارتباطی و پیامک' },
  simulator: { title: 'شبیه‌ساز سالن', subtitle: 'پیش‌نمایش تعاملی اپلیکیشن مدیر سالن' },
};

export const Header: React.FC = React.memo(() => {
  const {
    isDemoMode,
    activeTab,
    setActiveTab,
    salons,
    messages,
    tickets,
    setCommandPaletteOpen,
    setShortcutsModalOpen,
    setMobileSidebarOpen,
  } = useAdmin();

  const [notificationsOpen, setNotificationsOpen] = useState(false);

  // Context arrays are seeded with Demo fixtures in every environment.
  // Never present those fixtures as live operational notifications.
  const pendingSalons = isDemoMode ? salons.filter((s) => s.status === 'pending') : [];
  const failedMessages = isDemoMode ? messages.filter((m) => m.status === 'failed' || m.status === 'retrying') : [];
  const openTickets = isDemoMode ? tickets.filter((t) => t.status === 'open' || t.status === 'in_progress') : [];
  const totalAlerts = pendingSalons.length + failedMessages.length + openTickets.length;

  const currentInfo = tabTitles[activeTab] || tabTitles.overview;

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-5 py-2.5 sm:py-3 bg-[var(--bg-surface)] backdrop-blur-md border-b border-[var(--border-subtle)] text-[var(--text-primary)] transition-colors shadow-xs">
      {/* Zone 1: Contextual Breadcrumb & Title */}
      <div className="flex flex-1 items-center gap-2 sm:gap-3 min-w-0">
        <button
          onClick={() => setMobileSidebarOpen(true)}
          className="md:hidden flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subsurface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer shrink-0"
          aria-label="باز کردن منوی مدیریت"
          title="منوی ناوبری پنل"
        >
          <Menu className="w-4 h-4" />
        </button>
        <div className="flex min-w-0 flex-1 flex-col text-right">
          <div className="flex w-full min-w-0 items-center gap-1.5 sm:gap-2 text-xs">
            <span className="hidden sm:inline font-bold text-[var(--text-secondary)] shrink-0">پنل کل</span>
            <span aria-hidden="true" className="hidden sm:inline text-[var(--text-muted)] shrink-0">/</span>
            <h1 className="min-w-0 flex-1 text-base text-[var(--brand-accent)] font-bold truncate m-0">{currentInfo.title}</h1>
          </div>
          <span className="hidden md:inline text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
            {currentInfo.subtitle}
          </span>
        </div>
      </div>

      {/* Zone 2: Search. A full bar from sm up; a 44px icon button on phones, so it never covers the menu button. */}
      <div className="flex items-center justify-center shrink-0 sm:flex-1 sm:min-w-0 sm:max-w-md">
        <button
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="جستجو در بخش‌ها"
          className="flex items-center justify-center gap-2 min-h-11 w-11 sm:w-full sm:min-w-0 sm:h-auto sm:min-h-0 sm:justify-between sm:px-3 sm:py-1.5 text-xs text-[var(--text-secondary)] bg-[var(--bg-subsurface)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl transition-colors cursor-pointer shadow-xs group"
          title="جستجو در بخش‌ها (Ctrl+K)"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Search className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--brand-accent)] transition-colors" />
            <span className="hidden sm:inline truncate">جستجوی سالن، کاربر...</span>
          </span>
          <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md text-[var(--text-muted)] font-mono shadow-inner">
            <Command className="w-2.5 h-2.5" /> K
          </kbd>
        </button>
      </div>

      {/* Zone 3: Actions, Theme Switcher & Profile */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        {/* Prominent Theme Toggle in Admin Header */}
        <div className="hidden sm:block"><ThemeToggle variant="segmented" /></div>
        

        {/* Keyboard Shortcuts Trigger Button */}
        <button
          onClick={() => setShortcutsModalOpen(true)}
          className="p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-subsurface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl transition-colors cursor-pointer hidden lg:flex items-center justify-center"
          title="کلیدهای میانبر (?)"
        >
          <Keyboard className="w-4 h-4" />
        </button>

        {/* Notifications & Action Items */}
        <div className="relative">
          <button
            onClick={() => setNotificationsOpen(!notificationsOpen)}
            className="relative p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-subsurface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl transition-colors cursor-pointer"
            aria-label="اعلان‌ها"
          >
            <Bell className="w-4 h-4" />
            {totalAlerts > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--brand-primary)] text-[11px] font-bold text-white shadow-xs tabular-nums">
                {toPersianDigits(totalAlerts)}
              </span>
            )}
          </button>

          {/* Notifications Dropdown Panel */}
          {notificationsOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setNotificationsOpen(false)}
              ></div>
              <div className="absolute left-0 mt-2 w-80 max-w-[92vw] z-50 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl p-4 divide-y divide-[var(--border-subtle)] animate-in fade-in zoom-in-95 duration-150 text-right">
                <div className="flex items-center justify-between pb-3">
                  <h4 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    رویدادهای نیازمند بررسی
                  </h4>
                  <span className="text-[11px] text-[var(--brand-accent)] font-semibold tabular-nums">
                    {isDemoMode ? `${toPersianDigits(totalAlerts)} هشدار نمونه` : 'اعلان زنده متصل نیست'}
                  </span>
                </div>

                <div className="py-2.5 space-y-2 max-h-72 overflow-y-auto text-xs">
                {!isDemoMode ? (
                  <div role="status" aria-live="polite" className="flex flex-col items-center gap-2 py-5 text-center text-[var(--text-muted)]">
                    <AlertTriangle className="w-6 h-6" />
                    <p className="text-xs font-semibold text-[var(--text-primary)]">اعلان‌های زنده هنوز به این پنل متصل نشده‌اند.</p>
                    <p className="text-[11px] leading-relaxed">برای بررسی وضعیت عملیاتی، بخش‌های سالن‌ها، پیامک، پشتیبانی و سلامت سیستم را جداگانه باز کنید.</p>
                  </div>
                ) : (
                  <>

                  {pendingSalons.length > 0 && (
                    <button type="button"
                      onClick={() => {
                        setActiveTab('businesses');
                        setNotificationsOpen(false);
                      }}
                      className="w-full flex items-start gap-2.5 text-right p-2.5 rounded-xl bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] hover:opacity-90 cursor-pointer transition-colors"
                    >
                      <AlertTriangle className="w-4 h-4 text-[var(--status-warning)] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-[var(--status-warning)]">
                          {toPersianDigits(pendingSalons.length)} سالن در انتظار بررسی
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                          مدارک ارسال شده نیازمند بازبینی است.
                        </p>
                      </div>
                    </button>
                  )}

                  {failedMessages.length > 0 && (
                    <button type="button"
                      onClick={() => {
                        setActiveTab('messages');
                        setNotificationsOpen(false);
                      }}
                      className="w-full flex items-start gap-2.5 text-right p-2.5 rounded-xl bg-[var(--status-error-bg)] border border-[var(--status-error-border)] hover:opacity-90 cursor-pointer transition-colors"
                    >
                      <RotateCcw className="w-4 h-4 text-[var(--status-error)] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-[var(--status-error)]">
                          {toPersianDigits(failedMessages.length)} پیامک ناموفق
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                          آماده تلاش مجدد ارسال در صف مخابراتی.
                        </p>
                      </div>
                    </button>
                  )}

                  {openTickets.length > 0 && (
                    <button type="button"
                      onClick={() => {
                        setActiveTab('support');
                        setNotificationsOpen(false);
                      }}
                      className="w-full flex items-start gap-2.5 text-right p-2.5 rounded-xl bg-[var(--status-info-bg)] border border-[var(--status-info-border)] hover:opacity-90 cursor-pointer transition-colors"
                    >
                      <Sparkles className="w-4 h-4 text-[var(--status-info)] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-[var(--status-info)]">
                          {toPersianDigits(openTickets.length)} تیکت بدون پاسخ
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                          درخواست‌های پشتیبانی سالن‌داران.
                        </p>
                      </div>
                    </button>
                  )}

                  {totalAlerts === 0 && (
                    <div className="text-center py-5 text-[var(--text-muted)] flex flex-col items-center gap-1.5">
                      <CheckCircle2 className="w-6 h-6 text-[var(--status-success)]" />
                      <p className="text-xs">سیستم در وضعیت مطلوب، بدون هشدار فعال</p>
                    </div>
                  )}
                </>
                )}
                </div>

                <div className="pt-2 text-center">
                  <button
                    onClick={() => {
                      setActiveTab('operations');
                      setNotificationsOpen(false);
                    }}
                    className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors w-full py-1 cursor-pointer"
                  >
                    مشاهده کنسول سلامت و لاگ‌های سرور
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

      </div>
    </header>
  );
});
