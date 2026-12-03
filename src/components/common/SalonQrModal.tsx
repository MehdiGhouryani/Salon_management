import React, { useState } from 'react';
import { QrCode, Copy, Check, Download, Share2 } from 'lucide-react';
import type { DetailedSalonData } from '../../mock/salonDirectoryData';
import { getSalonPublicUrl } from '../../utils/salonUrl';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

interface SalonQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  salon: DetailedSalonData;
}

// The QR itself is generated from the canonical public URL. The salon slug is public data;
// no private customer or staff details are sent to the QR image provider.
const QR_SERVICE_URL = 'https://api.qrserver.com/v1/create-qr-code/';

export const SalonQrModal: React.FC<SalonQrModalProps> = ({ isOpen, onClose, salon }) => {
  const [copied, setCopied] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  if (!isOpen) return null;

  const salonUrl = getSalonPublicUrl(salon.slug);
  const qrImageUrl = salonUrl
    ? `${QR_SERVICE_URL}?size=512x512&format=png&margin=4&data=${encodeURIComponent(salonUrl)}`
    : '';
  const qrDownloadUrl = salonUrl
    ? `${QR_SERVICE_URL}?size=1024x1024&format=png&margin=4&download=1&data=${encodeURIComponent(salonUrl)}`
    : '';

  const handleCopyLink = async () => {
    if (!salonUrl) return;
    try {
      await navigator.clipboard.writeText(salonUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleShare = async () => {
    if (!salonUrl) return;
    const shareData = {
      title: `رزرو آنلاین نوبت در ${salon.name}`,
      text: `برای مشاهده خدمات و رزرو نوبت در ${salon.name} از لینک زیر استفاده کنید:`,
      url: salonUrl,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // A cancelled native share is not an application error.
      }
    }
    try {
      await navigator.clipboard.writeText(`${shareData.text}\\n${salonUrl}`);
      setShareFeedback(true);
      window.setTimeout(() => setShareFeedback(false), 2500);
    } catch {
      setShareFeedback(false);
    }
  };

  const handleDownloadQr = () => {
    if (qrDownloadUrl) window.open(qrDownloadUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="کد QR اختصاصی سالن"
      description="کد قابل اسکن برای باز کردن صفحه عمومی سالن"
      icon={<QrCode className="w-4 h-4 text-[var(--brand-accent)]" />}
      size="sm"
    >
      <div className="space-y-4 text-center">
        <div>
          <span className="block text-xs font-bold text-[var(--text-primary)]">{salon.name}</span>
          <span className="mt-0.5 block text-[11px] text-[var(--text-secondary)]">اسکن کنید تا صفحه عمومی سالن باز شود</span>
        </div>

        {salonUrl ? (
          <div className="inline-flex min-h-56 min-w-56 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-white p-4">
            {qrFailed ? (
              <p role="alert" className="max-w-48 text-xs leading-6 text-[var(--status-error)]">
                ساخت تصویر QR از سرویس تولید بارکد در دسترس نیست. لینک سالن را کپی کنید و دوباره تلاش کنید.
              </p>
            ) : (
              <img
                src={qrImageUrl}
                alt={`کد QR صفحه عمومی ${salon.name}`}
                width={208}
                height={208}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setQrFailed(true)}
                className="h-52 w-52 object-contain"
              />
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-6 text-xs text-[var(--text-secondary)]">
            تا زمانی که شناسه عمومی سالن از سرور دریافت نشود، لینک و QR قابل ساخت نیست.
          </div>
        )}

        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subsurface)] p-2.5 text-xs">
          <span dir="ltr" className="min-w-0 truncate text-left font-mono font-semibold text-[var(--text-primary)]">
            {salonUrl || 'لینک هنوز آماده نیست'}
          </span>
          <Button variant="primary" size="xs" disabled={!salonUrl} onClick={handleCopyLink} leftIcon={copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}>
            {copied ? 'کپی شد' : 'کپی لینک'}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <Button variant="secondary" size="sm" disabled={!qrDownloadUrl || qrFailed} onClick={handleDownloadQr} leftIcon={<Download className="h-3.5 w-3.5 text-[var(--brand-accent)]" />}>
            دریافت QR برای چاپ
          </Button>
          <Button variant="secondary" size="sm" disabled={!salonUrl} onClick={handleShare} leftIcon={<Share2 className="h-3.5 w-3.5 text-[var(--brand-accent)]" />}>
            {shareFeedback ? 'لینک کپی شد' : 'اشتراک‌گذاری'}
          </Button>
        </div>
        <p className="text-[11px] leading-5 text-[var(--text-muted)]">
          QR از لینک عمومی سالن ساخته می‌شود. برای نمایش و دریافت تصویر QR، اتصال اینترنت لازم است.
        </p>
      </div>
    </Modal>
  );
};
