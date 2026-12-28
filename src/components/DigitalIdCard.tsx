import { useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Award, Download, ShieldCheck } from 'lucide-react';
import { DEFAULT_LOGO_URL } from '../config/appVersion';
import { useLanguage } from '../context/LanguageContext';
import { downloadMemberIdCardPdf } from '../services/pdfService';
import type { OrganizationSettings, UserProfile } from '../types';
import { formatDate } from '../utils/format';
import { Avatar } from './Avatar';

interface DigitalIdCardProps {
  user: UserProfile;
  org: OrganizationSettings | null;
}

export function DigitalIdCard({ user, org }: DigitalIdCardProps) {
  const { lang, t } = useLanguage();
  const qrWrapRef = useRef<HTMLDivElement>(null);

  const handleDownload = async () => {
    const canvas = qrWrapRef.current?.querySelector('canvas') ?? null;
    await downloadMemberIdCardPdf(user, org, canvas);
  };

  const qrPayload = JSON.stringify({
    org: org?.name || "Brotherhood'S",
    id: user.memberId || user.uid.slice(0, 8),
    name: user.fullName,
    blood: user.bloodGroup,
    status: user.status,
  });

  return (
    <div className="space-y-3">
      <div className="rounded-3xl bg-id-card-gradient gold-shimmer-border p-5 text-white relative overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-amber-400/25">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={org?.logoUrl || DEFAULT_LOGO_URL}
              alt={org?.name || "Brotherhood'S"}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl object-cover border border-amber-400/40 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-bold text-amber-300 truncate">
                {lang === 'bn' ? org?.nameBn || org?.name || "Brotherhood'S" : org?.name || "Brotherhood'S"}
              </div>
              <div className="text-[11px] text-emerald-100/80">
                {org?.estYear ? `${t('est')} ${org.estYear} · ` : ''}
                {t('digitalIdCard')}
              </div>
            </div>
          </div>
          <ShieldCheck className="w-5 h-5 text-amber-300 shrink-0" />
        </div>

        {/* Body */}
        <div className="mt-4 flex items-center gap-4">
          <Avatar
            src={user.photoUrl}
            name={user.fullName}
            size="xl"
            className="border-2 border-amber-400/60"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-base font-bold text-white truncate">{user.fullName}</h3>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Award className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {lang === 'bn'
                  ? user.designationBn || user.designation || user.role
                  : user.designation || user.role}
              </span>
            </div>
            <div className="text-xs text-emerald-100/90 font-mono-data pt-0.5">
              {user.memberId || t('pending')}
            </div>
            <div className="text-[11px] text-emerald-200/80">
              {t('bloodGroup')}: <strong className="text-white">{user.bloodGroup}</strong>
              {user.joiningDate && (
                <>
                  {' '}· {t('joiningDate')}: {formatDate(user.joiningDate, lang)}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Bottom strip with QR */}
        <div className="mt-4 pt-3.5 border-t border-white/10 flex items-center justify-between gap-3">
          <div className="text-[11px] text-emerald-100/75 space-y-0.5 min-w-0">
            <div className="truncate">{user.mobile}</div>
            {user.location?.areaName && <div className="truncate">{user.location.areaName}</div>}
          </div>
          <div
            ref={qrWrapRef}
            className="bg-white p-1.5 rounded-xl shrink-0 shadow-sm"
          >
            <QRCodeCanvas value={qrPayload} size={58} level="M" includeMargin={false} />
          </div>
        </div>
      </div>

      <button
        onClick={() => void handleDownload()}
        className="w-full min-h-[44px] rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
      >
        <Download className="w-4 h-4" />
        {t('downloadIdPdf')}
      </button>
    </div>
  );
}
