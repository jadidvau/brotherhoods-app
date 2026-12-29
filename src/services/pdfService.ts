import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { OrganizationSettings, ReceiptRecord, UserProfile } from '../types';
import { formatDate, getMonthName } from '../utils/format';
import { saveAndSharePdf, type PdfSaveResult } from '../utils/pdfDownload';

const EMERALD_DARK: [number, number, number] = [4, 47, 36];
const EMERALD: [number, number, number] = [6, 78, 59];
const EMERALD_LIGHT: [number, number, number] = [236, 253, 245];
const GOLD: [number, number, number] = [212, 175, 55];
const SLATE_DARK: [number, number, number] = [15, 23, 42];
const SLATE_MUTED: [number, number, number] = [100, 116, 139];

function getCurrencyLabel(org: OrganizationSettings | null): string {
  return org?.currency && org.currency !== '৳' ? `${org.currency} ` : 'BDT ';
}

export async function downloadMemberIdCardPdf(
  user: UserProfile,
  org: OrganizationSettings | null,
  qrCanvasElement?: HTMLCanvasElement | null,
  lang: 'en' | 'bn' = 'en'
): Promise<PdfSaveResult> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [86, 54],
  });

  // Emerald backdrop
  doc.setFillColor(...EMERALD);
  doc.rect(0, 0, 86, 54, 'F');

  // Top dark header band
  doc.setFillColor(...EMERALD_DARK);
  doc.rect(0, 0, 86, 12.5, 'F');

  // Subtle gold corner accent stripe
  doc.setFillColor(...GOLD);
  doc.rect(0, 12.5, 86, 0.7, 'F');

  // Outer gold frame
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.6);
  doc.roundedRect(1.8, 1.8, 82.4, 50.4, 2.5, 2.5);

  // Org Header
  doc.setTextColor(...GOLD);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(org?.name || "Brotherhood'S", 5.5, 7.2);

  doc.setTextColor(...EMERALD_LIGHT);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5);
  const sub = org?.estYear
    ? `EST. ${org.estYear}  ·  OFFICIAL DIGITAL MEMBER ID`
    : 'OFFICIAL DIGITAL MEMBER ID';
  doc.text(sub, 5.5, 10.6);

  // Status badge on top right
  const statusText = (user.status || 'ACTIVE').toUpperCase();
  doc.setFillColor(16, 185, 129);
  doc.roundedRect(66.5, 4.2, 15, 5, 1.5, 1.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.6);
  doc.text(statusText.slice(0, 10), 74, 7.5, { align: 'center' });

  // Photo box placeholder / initials
  doc.setFillColor(10, 61, 46);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.45);
  doc.roundedRect(5.5, 16, 18.5, 22, 2, 2, 'FD');
  doc.setTextColor(...GOLD);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  const initials = (user.fullName || 'M')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  doc.text(initials || 'M', 14.75, 29.2, { align: 'center' });

  // Member details
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text((user.fullName || 'Member').slice(0, 28), 27.5, 20.5, { maxWidth: 36 });

  doc.setTextColor(245, 198, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.text((user.designation || user.role || 'Member').toUpperCase(), 27.5, 24.5, { maxWidth: 36 });

  doc.setTextColor(209, 250, 229);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.7);
  doc.text(`ID: ${user.memberId || 'PENDING'}`, 27.5, 29.2);
  doc.text(`Blood: ${user.bloodGroup || '—'}`, 27.5, 32.8);
  doc.text(`Joined: ${user.joiningDate ? formatDate(user.joiningDate, 'en') : '—'}`, 27.5, 36.4);
  if (user.mobile) {
    doc.text(`Phone: ${user.mobile}`, 27.5, 40);
  }
  const address =
    user.presentAddress?.trim() ||
    user.permanentAddress?.trim() ||
    user.location?.areaName?.trim() ||
    org?.address?.trim() ||
    '';
  if (address) {
    doc.text(`Address: ${address.slice(0, 42)}`, 27.5, 43.6, { maxWidth: 36 });
  }

  // QR Code
  if (qrCanvasElement) {
    try {
      const qrDataUrl = qrCanvasElement.toDataURL('image/png');
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(64.5, 21.5, 16.5, 16.5, 1.5, 1.5, 'F');
      doc.addImage(qrDataUrl, 'PNG', 65.5, 22.5, 14.5, 14.5);
      doc.setTextColor(...EMERALD_LIGHT);
      doc.setFontSize(4.2);
      doc.text('SCAN TO VERIFY', 72.75, 40.5, { align: 'center' });
    } catch {
      // ignore canvas export errors
    }
  }

  // Footer
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.2);
  doc.line(5.5, 46.2, 80.5, 46.2);
  doc.setTextColor(167, 243, 208);
  doc.setFontSize(4.7);
  doc.text(
    org?.phone ? `Support: ${org.phone}` : "Brotherhood'S Official Membership Card",
    5.5,
    49.3
  );
  doc.text(`Issued ${new Date().toLocaleDateString('en-GB')}`, 80.5, 49.3, { align: 'right' });

  return saveAndSharePdf(doc, `${user.memberId || 'member'}-id-card.pdf`, lang);
}

export async function downloadReceiptPdf(
  receipt: ReceiptRecord,
  org: OrganizationSettings | null,
  lang: 'en' | 'bn' = 'en'
): Promise<PdfSaveResult> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a5',
  });
  const currencyLabel = getCurrencyLabel(org);

  // Header band
  doc.setFillColor(...EMERALD);
  doc.rect(0, 0, 148, 34, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 34, 148, 1.2, 'F');

  doc.setTextColor(...GOLD);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(org?.name || "Brotherhood'S", 14, 15);

  doc.setTextColor(...EMERALD_LIGHT);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('OFFICIAL PAYMENT RECEIPT', 14, 22);
  if (org?.address) {
    doc.setFontSize(7.5);
    doc.text(org.address, 14, 27.5, { maxWidth: 120 });
  }

  // Receipt Meta
  doc.setTextColor(...SLATE_DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Receipt No: ${receipt.receiptNumber}`, 14, 46);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_MUTED);
  doc.text(
    `Date: ${formatDate(receipt.issuedAt, 'en') || new Date().toLocaleDateString('en-GB')}`,
    134,
    46,
    { align: 'right' }
  );

  // Member Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, 52, 120, 26, 2.5, 2.5, 'FD');

  doc.setTextColor(...SLATE_DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Member: ${receipt.memberName || 'Member'}`, 19, 60.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Member ID: ${receipt.memberId || '—'}`, 19, 66.5);
  doc.text(`Method: ${receipt.method.toUpperCase()}`, 19, 72.5);
  if (receipt.trxId) {
    doc.text(`TrxID: ${receipt.trxId}`, 74, 72.5);
  }

  const monthNames = receipt.months
    .map((m) => `${getMonthName(m, 'en', true)} ${receipt.year}`)
    .join(', ');

  autoTable(doc, {
    startY: 85,
    margin: { left: 14, right: 14 },
    head: [['Description', 'Amount']],
    body: [
      [`Installment (${receipt.months.length} month${receipt.months.length === 1 ? '' : 's'}): ${monthNames}`, `${currencyLabel}${receipt.amount.toFixed(2)}`],
      ['Service / Gateway Charge', `${currencyLabel}${receipt.charge.toFixed(2)}`],
    ],
    foot: [['TOTAL PAID', `${currencyLabel}${receipt.totalPaid.toFixed(2)}`]],
    theme: 'grid',
    headStyles: {
      fillColor: EMERALD,
      textColor: GOLD,
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    bodyStyles: {
      textColor: SLATE_DARK,
      fontSize: 8.5,
      cellPadding: 3,
    },
    footStyles: {
      fillColor: EMERALD_LIGHT,
      textColor: EMERALD,
      fontStyle: 'bold',
      fontSize: 9.5,
    },
    columnStyles: {
      1: { halign: 'right', cellWidth: 36 },
    },
  });

  const lastTableY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 138;

  // Verified stamp
  const stampY = Math.min(168, lastTableY + 12);
  doc.setDrawColor(4, 120, 87);
  doc.setFillColor(236, 253, 245);
  doc.setLineWidth(0.5);
  doc.roundedRect(90, stampY, 44, 13, 2, 2, 'FD');
  doc.setTextColor(4, 120, 87);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('VERIFIED & PAID', 112, stampY + 8, { align: 'center' });

  doc.setTextColor(...SLATE_MUTED);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text("Digitally generated official receipt · Brotherhood'S", 74, 196, { align: 'center' });

  return saveAndSharePdf(doc, `${receipt.receiptNumber}.pdf`, lang);
}

export async function downloadPersonalStatementPdf(params: {
  member: UserProfile;
  org: OrganizationSettings | null;
  billingMonth: string; // YYYY-MM
  monthlyDeposits: number;
  cumulativeDeposits: number;
  loanBalance: number;
  deposits: { dateLabel: string; amount: number; receiptNumber?: string; method?: string }[];
  loans: { loanId: string; amount: number; remaining: number; status: string }[];
  lang?: 'en' | 'bn';
}): Promise<PdfSaveResult> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const currencyLabel = getCurrencyLabel(params.org);

  // Branded Emerald & Gold Header
  doc.setFillColor(...EMERALD);
  doc.rect(0, 0, 210, 36, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 36, 210, 1.4, 'F');

  doc.setTextColor(...GOLD);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(params.org?.name || "Brotherhood'S", 16, 16);

  doc.setTextColor(...EMERALD_LIGHT);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`PERSONAL MONTHLY STATEMENT  ·  ${params.billingMonth}`, 16, 24);
  doc.setFontSize(8);
  doc.text(`Confidential · Generated: ${new Date().toLocaleDateString('en-GB')}`, 16, 30.5);

  // Member Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(16, 44, 178, 26, 3, 3, 'FD');

  doc.setTextColor(...SLATE_DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(params.member.fullName || 'Member', 22, 53.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text(`Member ID: ${params.member.memberId || 'PENDING'}`, 22, 60);
  doc.text(`Mobile: ${params.member.mobile || '—'}`, 108, 60);
  doc.text(`Blood Group: ${params.member.bloodGroup || '—'}`, 22, 66);
  doc.text(`Status: ${(params.member.status || 'active').toUpperCase()}`, 108, 66);

  // KPI Cards
  const kpis: Array<{ label: string; value: string; color: [number, number, number] }> = [
    {
      label: `PAID IN ${params.billingMonth}`,
      value: `${currencyLabel}${params.monthlyDeposits.toFixed(2)}`,
      color: EMERALD,
    },
    {
      label: 'GRAND TOTAL DEPOSITS',
      value: `${currencyLabel}${params.cumulativeDeposits.toFixed(2)}`,
      color: SLATE_DARK,
    },
    {
      label: 'ACTIVE LOAN BALANCE',
      value: `${currencyLabel}${params.loanBalance.toFixed(2)}`,
      color: params.loanBalance > 0 ? [190, 18, 60] : [4, 120, 87],
    },
  ];
  kpis.forEach((k, idx) => {
    const x = 16 + idx * 61;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...(idx === 0 ? GOLD : ([226, 232, 240] as [number, number, number])));
    doc.setLineWidth(idx === 0 ? 0.5 : 0.3);
    doc.roundedRect(x, 77, 56, 22, 2.5, 2.5, 'FD');
    doc.setTextColor(...SLATE_MUTED);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.text(k.label, x + 4, 84.5);
    doc.setTextColor(...k.color);
    doc.setFontSize(10.5);
    doc.text(k.value, x + 4, 93.5);
  });

  // Deposits AutoTable
  doc.setTextColor(...SLATE_DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(`Itemized Approved Payments (${params.billingMonth})`, 16, 111);

  autoTable(doc, {
    startY: 115,
    margin: { left: 16, right: 16 },
    head: [['#', 'Billing Month', 'Receipt No.', 'Status', 'Amount']],
    body:
      params.deposits.length > 0
        ? params.deposits.map((d, idx) => [
            String(idx + 1),
            d.dateLabel,
            d.receiptNumber || '—',
            (d.method || 'PAID').toUpperCase(),
            `${currencyLabel}${d.amount.toFixed(2)}`,
          ])
        : [['—', 'No approved deposits recorded for this month.', '—', '—', `${currencyLabel}0.00`]],
    foot: [['', 'TOTAL FOR MONTH', '', '', `${currencyLabel}${params.monthlyDeposits.toFixed(2)}`]],
    theme: 'striped',
    headStyles: {
      fillColor: EMERALD,
      textColor: GOLD,
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    bodyStyles: {
      fontSize: 8.5,
      textColor: SLATE_DARK,
    },
    footStyles: {
      fillColor: EMERALD_LIGHT,
      textColor: EMERALD,
      fontStyle: 'bold',
      fontSize: 9,
    },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      4: { halign: 'right', cellWidth: 36 },
    },
  });

  // Loans AutoTable (if any)
  if (params.loans.length > 0) {
    const nextY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 155) + 12;
    doc.setTextColor(...SLATE_DARK);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Active & Historical Loan Summary', 16, nextY);

    autoTable(doc, {
      startY: nextY + 4,
      margin: { left: 16, right: 16 },
      head: [['Loan Ref', 'Status', 'Total Amount', 'Remaining Balance']],
      body: params.loans.map((ln) => [
        `#${ln.loanId.slice(0, 8).toUpperCase()}`,
        ln.status.replace(/_/g, ' ').toUpperCase(),
        `${currencyLabel}${ln.amount.toFixed(2)}`,
        `${currencyLabel}${ln.remaining.toFixed(2)}`,
      ]),
      theme: 'grid',
      headStyles: {
        fillColor: EMERALD_DARK,
        textColor: GOLD,
        fontStyle: 'bold',
        fontSize: 8.5,
      },
      bodyStyles: {
        fontSize: 8.5,
        textColor: SLATE_DARK,
      },
      columnStyles: {
        2: { halign: 'right' },
        3: { halign: 'right' },
      },
    });
  }

  // Footer
  doc.setTextColor(...SLATE_MUTED);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text("Private Digital Statement generated by Brotherhood'S.", 105, 286, { align: 'center' });

  return saveAndSharePdf(
    doc,
    `${params.member.memberId || 'member'}-statement-${params.billingMonth}.pdf`,
    params.lang || 'en'
  );
}

export async function downloadAdminMonthlyReportPdf(params: {
  org: OrganizationSettings | null;
  billingMonth: string; // YYYY-MM
  grandMonthlyTotal: number;
  grandCumulativeTotal: number;
  activeLoanTotal: number;
  rows: {
    memberName: string;
    memberId: string;
    monthPaid: number;
    cumulativePaid: number;
    loanBalance: number;
  }[];
  lang?: 'en' | 'bn';
}): Promise<PdfSaveResult> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const currencyLabel = getCurrencyLabel(params.org);

  // Header
  doc.setFillColor(...EMERALD);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 34, 210, 1.4, 'F');

  doc.setTextColor(...GOLD);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(params.org?.name || "Brotherhood'S", 16, 15);
  doc.setTextColor(...EMERALD_LIGHT);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`ALL-MEMBERS MONTHLY SUMMARY REPORT  ·  ${params.billingMonth}`, 16, 23);
  doc.setFontSize(8);
  doc.text(`Confidential Admin Report · Generated: ${new Date().toLocaleDateString('en-GB')}`, 16, 29.5);

  // Grand KPI Row
  const kpis = [
    { label: `ORG TOTAL (${params.billingMonth})`, value: `${currencyLabel}${params.grandMonthlyTotal.toFixed(2)}` },
    { label: 'ALL-TIME DEPOSITS', value: `${currencyLabel}${params.grandCumulativeTotal.toFixed(2)}` },
    { label: 'ACTIVE LOANS OUT', value: `${currencyLabel}${params.activeLoanTotal.toFixed(2)}` },
  ];
  kpis.forEach((k, idx) => {
    const x = 16 + idx * 61;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(...(idx === 0 ? GOLD : ([203, 213, 225] as [number, number, number])));
    doc.roundedRect(x, 42, 56, 20, 2.5, 2.5, 'FD');
    doc.setTextColor(...SLATE_MUTED);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.text(k.label, x + 4, 49);
    doc.setTextColor(...EMERALD);
    doc.setFontSize(10.5);
    doc.text(k.value, x + 4, 57);
  });

  autoTable(doc, {
    startY: 70,
    margin: { left: 16, right: 16 },
    head: [['#', 'Member Name', 'Member ID', 'Month Paid', 'Grand Total', 'Active Loan']],
    body:
      params.rows.length > 0
        ? params.rows.map((r, idx) => [
            String(idx + 1),
            r.memberName,
            r.memberId || '—',
            `${currencyLabel}${r.monthPaid.toFixed(0)}`,
            `${currencyLabel}${r.cumulativePaid.toFixed(0)}`,
            `${currencyLabel}${r.loanBalance.toFixed(0)}`,
          ])
        : [['—', 'No approved records for this month.', '—', '—', '—', '—']],
    foot: [
      [
        '',
        'ORGANIZATION GRAND TOTAL',
        '',
        `${currencyLabel}${params.grandMonthlyTotal.toFixed(0)}`,
        `${currencyLabel}${params.grandCumulativeTotal.toFixed(0)}`,
        `${currencyLabel}${params.activeLoanTotal.toFixed(0)}`,
      ],
    ],
    theme: 'striped',
    headStyles: {
      fillColor: EMERALD,
      textColor: GOLD,
      fontStyle: 'bold',
      fontSize: 8.2,
    },
    bodyStyles: {
      fontSize: 8.2,
      textColor: SLATE_DARK,
    },
    footStyles: {
      fillColor: EMERALD_LIGHT,
      textColor: EMERALD,
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
    },
  });

  doc.setTextColor(...SLATE_MUTED);
  doc.setFontSize(7.5);
  doc.text("Official Brotherhood'S Admin Monthly Statement — Confidential", 105, 286, { align: 'center' });

  return saveAndSharePdf(doc, `brotherhoods-admin-summary-${params.billingMonth}.pdf`, params.lang || 'en');
}
