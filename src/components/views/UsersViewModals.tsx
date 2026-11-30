import React from 'react';
import { Edit2 } from 'lucide-react';
import type { User, UserRole } from '../../types/admin';
import { getRoleBadge, maskPhone } from '../../utils/formatters';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';

interface UsersViewModalsProps {
  activeUserMenu: User | null;
  editingUser: User | null;
  selectedRole: UserRole;
  onCloseUserMenu: () => void;
  onOpenRoleModal: (user: User) => void;
  onChangeUserStatus: (user: User, targetStatus: 'active' | 'banned') => void;
  onCloseRoleModal: () => void;
  onSelectedRoleChange: (role: UserRole) => void;
  onSaveRole: () => void;
}

export const UsersViewModals: React.FC<UsersViewModalsProps> = ({
  activeUserMenu,
  editingUser,
  selectedRole,
  onCloseUserMenu,
  onOpenRoleModal,
  onChangeUserStatus,
  onCloseRoleModal,
  onSelectedRoleChange,
  onSaveRole,
}) => (
  <>
      {/* Mobile Row Action Sheet Modal */}
      {activeUserMenu && (
        <Modal
          isOpen={!!activeUserMenu}
          onClose={() => onCloseUserMenu()}
          title={`مدیریت دسترسی «${activeUserMenu.name}»`}
          description={`${activeUserMenu.email} · ${maskPhone(activeUserMenu.phone)}`}
          size="sm"
        >
          <div className="space-y-2 py-1 text-xs">
            <Button
              variant="outline"
              size="md"
              fullWidth
              onClick={() => onOpenRoleModal(activeUserMenu)}
              leftIcon={<Edit2 className="w-4 h-4" />}
            >
              تغییر نقش کاربری ({getRoleBadge(activeUserMenu.role).label})
            </Button>

            <p className="text-[11px] text-[var(--text-muted)] px-2 py-1">
              الزام واقعی ۲FA در جریان ورود هنوز پیاده‌سازی نشده است.
            </p>

            {activeUserMenu.status === 'active' ? (
              <Button
                variant="danger"
                size="md"
                fullWidth
                onClick={() => onChangeUserStatus(activeUserMenu, 'banned')}
              >
                مسدودسازی حساب کاربر
              </Button>
            ) : (
              <Button
                variant="success"
                size="md"
                fullWidth
                onClick={() => onChangeUserStatus(activeUserMenu, 'active')}
              >
                رفع مسدودسازی و فعال‌سازی مجدد
              </Button>
            )}
          </div>
        </Modal>
      )}

      {/* Role Editing Modal */}
      {editingUser && (
        <Modal
          isOpen={!!editingUser}
          onClose={() => onCloseRoleModal()}
          title="تغییر نقش و سطح دسترسی کاربر"
          description={`تغییر سطح دسترسی کاربر «${editingUser.name}» در پلتفرم نوبت‌آرا`}
          size="sm"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button variant="secondary" size="sm" onClick={() => onCloseRoleModal()}>
                انصراف
              </Button>
              <Button variant="primary" size="sm" onClick={onSaveRole}>
                ذخیره تغییرات
              </Button>
            </div>
          }
        >
          <div className="space-y-3 py-1 text-xs">
            <Select
              label="سطح دسترسی جدید"
              value={selectedRole}
              onChange={(e) => onSelectedRoleChange(e.target.value as UserRole)}
              options={[
                { value: 'user', label: 'کاربر عادی' },
                { value: 'platform_support', label: 'پشتیبان پلتفرم' },
                { value: 'platform_auditor', label: 'بازرس پلتفرم' },
                { value: 'financial_manager', label: 'مدیر مالی' },
              ]}
            />
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              نقش‌های قابل انتخاب از نقش‌های واقعی API گرفته می‌شوند؛ انتساب Super Admin فقط از مسیر بوت‌استرپ امن مجاز است.
            </p>
          </div>
        </Modal>
      )}
  </>
);
