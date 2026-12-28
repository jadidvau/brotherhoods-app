import { jsPDF } from 'jspdf';
import type { OrganizationSettings, ReceiptRecord, UserProfile } from '../types';
import { formatDate, getMonthName } from '../utils/format';

export async function downloadMemberIdCardPdf(
  user: UserProfile,
  org: OrganizationSettings | null,
  qrCanvasElement?: HTMLCanvasElement | null
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [86, 54],
  });

  // Emerald-Navy gradient-inspired solid backdrop
  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, 86, 54, 'F');

  // Top dark accent band
  doc.setFillColor(4, 47, 36);
  doc.rect(0, 0, 86, 13, 'F');

  // Gold border frame
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.7);
  doc.roundedRect(2.2, 2.2, 81.6, 49.6, 2.5, 2.5);

  // Org Header
  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(org?.name || "Brotherhood'S", 6, 8);

  doc.setTextColor(236, 253, 245);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.5);
  const sub = org?.estYear ? `EST. ${org.estYear}  ·  DIGITAL MEMBER ID` : 'OFFICIAL DIGITAL MEMBER ID';
  doc.text(sub, 6, 11.2);

  // Photo box placeholder / initials
  doc.setFillColor(10, 61, 46);
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.4);
  doc.roundedRect(6, 17, 19, 22, 2, 2, 'FD');
  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const initials = (user.fullName || 'M')
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  doc.text(initials, 15.5, 30, { align: 'center' });

  // Member details
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(user.fullName || 'Member', 29, 21.5, { maxWidth: 36 });

  doc.setTextColor(245, 198, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text((user.designation || user.role || 'Member').toUpperCase(), 29, 26);

  doc.setTextColor(209, 250, 229);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.text(`ID: ${user.memberId || 'PENDING'}`, 29, 31.5);
  doc.text(`Blood Group: ${user.bloodGroup}`, 29, 35.5);
  doc.text(`Joined: ${user.joiningDate ? formatDate(user.joiningDate, 'en') : '—'}`, 29, 39.5);
  if (user.mobile) {
    doc.text(`Phone: ${user.mobile}`, 29, 43.5);
  }

  // QR Code if available
  if (qrCanvasElement) {
    try {
      const qrDataUrl = qrCanvasElement.toDataURL('image/png');
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(64, 24, 16, 16, 1.5, 1.5, 'F');
      doc.addImage(qrDataUrl, 'PNG', 65, 25, 14, 14);
    } catch {
      // ignore canvas export errors
    }
  }

  // Footer
  doc.setTextColor(167, 243, 208);
  doc.setFontSize(5);
  doc.text(org?.phone ? `Contact: ${org.phone}` : "Brotherhood'S Official Membership Card", 6, 49);

  savePdfFile(doc, `${user.memberId || 'member'}-id-card.pdf`);
}

function savePdfFile(doc: jsPDF, filename: string): void {
  try {
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  } catch {
    doc.save(filename);
  }
}

export function downloadReceiptPdf(
  receipt: ReceiptRecord,
  org: OrganizationSettings | null
): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a5',
  });

  // Header band
  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, 148, 34, 'F');
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.8);
  doc.line(0, 34, 148, 34);

  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(org?.name || "Brotherhood'S", 14, 15);

  doc.setTextColor(236, 253, 245);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('OFFICIAL PAYMENT RECEIPT', 14, 22);
  if (org?.address) {
    doc.text(org.address, 14, 27.5, { maxWidth: 120 });
  }

  // Receipt Meta
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Receipt No: ${receipt.receiptNumber}`, 14, 46);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Date: ${formatDate(receipt.issuedAt, 'en') || new Date().toLocaleDateString()}`, 14, 52);

  // Member Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, 59, 120, 28, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`Member: ${receipt.memberName || 'Member'}`, 20, 68);
  doc.setFont('helvetica', 'normal');
  doc.text(`Member ID: ${receipt.memberId || '—'}`, 20, 74.5);
  doc.text(`Payment Method: ${receipt.method.toUpperCase()}`, 20, 81);
  if (receipt.trxId) {
    doc.text(`TrxID: ${receipt.trxId}`, 82, 81);
  }

  // Months Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Installment Breakdown', 14, 98);
  doc.setDrawColor(203, 213, 225);
  doc.line(14, 100.5, 134, 100.5);

  const monthNames = receipt.months.map((m) => `${getMonthName(m, 'en', true)} ${receipt.year}`).join(', ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Months Covered (${receipt.months.length}):`, 14, 108);
  doc.text(monthNames, 14, 114, { maxWidth: 120 });

  const currencyLabel = org?.currency && org.currency !== '৳' ? org.currency : 'BDT ';
  doc.text('Subtotal:', 14, 130);
  doc.text(`${currencyLabel}${receipt.amount.toFixed(2)}`, 134, 130, { align: 'right' });

  doc.text('Service Charge:', 14, 137);
  doc.text(`${currencyLabel}${receipt.charge.toFixed(2)}`, 134, 137, { align: 'right' });

  doc.setDrawColor(6, 78, 59);
  doc.setLineWidth(0.5);
  doc.line(14, 142, 134, 142);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(6, 78, 59);
  doc.text('Total Paid:', 14, 150);
  doc.text(`${currencyLabel}${receipt.totalPaid.toFixed(2)}`, 134, 150, { align: 'right' });

  // Verified stamp
  doc.setDrawColor(4, 120, 87);
  doc.roundedRect(92, 162, 42, 14, 2, 2);
  doc.setTextColor(4, 120, 87);
  doc.setFontSize(9);
  doc.text('VERIFIED & PAID', 113, 170.5, { align: 'center' });

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text("This is a digitally generated receipt from Brotherhood'S.", 74, 194, { align: 'center' });

  savePdfFile(doc, `${receipt.receiptNumber}.pdf`);
}
