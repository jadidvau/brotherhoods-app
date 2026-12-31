import {
  doc,
  collection,
  runTransaction,
  serverTimestamp,
  setDoc,
  addDoc,
  writeBatch,
  increment,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { OFFICIAL_GROUP_ID } from '../config/appVersion';
import type {
  CancellationRequest,
  LoanInstallment,
  LoanPayoutMethod,
  LoanRequest,
  PaymentMethodId,
  PaymentSubmission,
  UserProfile,
  UserRole,
} from '../types';
import { formatMemberId, formatReceiptNumber } from '../utils/format';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { buildLoanInstallmentSchedule } from '../utils/loanUtils';
import { sendPushNotification } from './pushService';

export async function bootstrapSuperAdmin(params: {
  uid: string;
  email: string;
  fullName: string;
  mobile: string;
  bloodGroup: UserProfile['bloodGroup'];
  orgName: string;
  orgNameBn: string;
  estYear: string;
  monthlyFee: number;
}): Promise<void> {
  if (!db) throw new Error('Database unavailable');
  const firestore = db;

  try {
    const bootstrapRef = doc(firestore, 'app_config', 'bootstrap');
    const adminRef = doc(firestore, 'admins', params.uid);
    const userRef = doc(firestore, 'users', params.uid);
    const pubRef = doc(firestore, 'public_members', params.uid);
    const orgRef = doc(firestore, 'settings', 'organization');
    const countersRef = doc(firestore, 'settings', 'counters');
    const groupRef = doc(firestore, 'groups', OFFICIAL_GROUP_ID);
    const groupMemberRef = doc(firestore, 'groups', OFFICIAL_GROUP_ID, 'members', params.uid);

    const memberId = formatMemberId(1);
    const joiningDate = new Date().toISOString().split('T')[0];

    const batch = writeBatch(firestore);
    batch.set(bootstrapRef, {
      initialized: true,
      superAdminUid: params.uid,
      superAdminEmail: params.email,
      initializedAt: serverTimestamp(),
    });
    batch.set(adminRef, {
      uid: params.uid,
      email: params.email,
      role: 'super_admin',
      grantedAt: serverTimestamp(),
      grantedBy: params.uid,
    });
    batch.set(orgRef, {
      name: params.orgName.trim() || "Brotherhood'S",
      nameBn: params.orgNameBn.trim() || "Brotherhood'S",
      estYear: params.estYear.trim(),
      monthlyFee: Number(params.monthlyFee) || 0,
      currency: '৳',
      ledgerVisibleToMembers: true,
      updatedAt: serverTimestamp(),
      updatedBy: params.uid,
    }, { merge: true });
    batch.set(countersRef, {
      memberSeq: 1,
      receiptSeq: 0,
      updatedAt: serverTimestamp(),
    });
    batch.set(userRef, {
      uid: params.uid,
      fullName: params.fullName.trim(),
      mobile: params.mobile.trim(),
      email: params.email,
      bloodGroup: params.bloodGroup,
      status: 'active',
      role: 'super_admin',
      designation: 'Super Admin',
      designationBn: 'সুপার অ্যাডমিন',
      memberId,
      joiningDate,
      bloodDonation: { available: true, sharePhonePublic: false, lastDonatedDate: null },
      preferences: { lang: 'en', theme: 'light' },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }, { merge: true });
    batch.set(pubRef, {
      uid: params.uid,
      fullName: params.fullName.trim(),
      bloodGroup: params.bloodGroup,
      status: 'active',
      role: 'super_admin',
      designation: 'Super Admin',
      designationBn: 'সুপার অ্যাডমিন',
      memberId,
      joiningDate,
      bloodAvailable: true,
      updatedAt: serverTimestamp(),
    }, { merge: true });
    batch.set(groupRef, {
      id: OFFICIAL_GROUP_ID,
      name: `${params.orgName.trim() || "Brotherhood'S"} Official Group`,
      nameBn: `${params.orgNameBn.trim() || "Brotherhood'S"} অফিসিয়াল গ্রুপ`,
      description: 'Official verified members group chat',
      isOfficial: true,
      adminsOnly: false,
      memberCount: 1,
      lastMessageText: `${params.fullName.trim()} initialized the official group.`,
      lastMessageAt: serverTimestamp(),
      createdBy: params.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(groupMemberRef, {
      uid: params.uid,
      memberName: params.fullName.trim(),
      memberId,
      designation: 'Super Admin',
      photoUrl: null,
      role: 'admin',
      muted: false,
      joinedAt: serverTimestamp(),
      lastReadAt: serverTimestamp(),
    });
    await batch.commit();

    // Post initial system welcome message
    await addDoc(collection(firestore, 'groups', OFFICIAL_GROUP_ID, 'messages'), {
      groupId: OFFICIAL_GROUP_ID,
      senderId: 'system',
      senderName: 'System',
      type: 'system',
      text: `${params.fullName.trim()} established ${params.orgName.trim() || "Brotherhood'S"} Official Group.`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'app_config/bootstrap');
  }
}

export async function approveMemberAndJoinGroup(params: {
  targetUser: UserProfile;
  role: UserRole;
  designation: string;
  designationBn?: string;
  adminUid: string;
}): Promise<string> {
  if (!db) throw new Error('Database unavailable');
  const firestore = db;

  let assignedMemberId = params.targetUser.memberId || '';

  try {
    await runTransaction(firestore, async (tx) => {
      const countersRef = doc(firestore, 'settings', 'counters');
      const userRef = doc(firestore, 'users', params.targetUser.uid);
      const pubRef = doc(firestore, 'public_members', params.targetUser.uid);
      const groupRef = doc(firestore, 'groups', OFFICIAL_GROUP_ID);
      const groupMemberRef = doc(firestore, 'groups', OFFICIAL_GROUP_ID, 'members', params.targetUser.uid);

      const countersSnap = await tx.get(countersRef);
      const groupSnap = await tx.get(groupRef);
      const memberSnap = await tx.get(groupMemberRef);

      const currentSeq = countersSnap.exists() ? Number(countersSnap.data().memberSeq || 0) : 0;
      if (!assignedMemberId) {
        const nextSeq = currentSeq + 1;
        assignedMemberId = formatMemberId(nextSeq);
        tx.set(countersRef, { memberSeq: nextSeq, updatedAt: serverTimestamp() }, { merge: true });
      }

      const joiningDate = params.targetUser.joiningDate || new Date().toISOString().split('T')[0];

      tx.update(userRef, {
        status: 'active',
        role: params.role,
        designation: params.designation.trim() || 'General Member',
        designationBn: params.designationBn?.trim() || params.designation.trim() || 'সাধারণ সদস্য',
        memberId: assignedMemberId,
        joiningDate,
        updatedAt: serverTimestamp(),
      });

      tx.set(pubRef, {
        uid: params.targetUser.uid,
        fullName: params.targetUser.fullName,
        photoUrl: params.targetUser.photoUrl || null,
        bloodGroup: params.targetUser.bloodGroup,
        status: 'active',
        role: params.role,
        designation: params.designation.trim() || 'General Member',
        designationBn: params.designationBn?.trim() || params.designation.trim() || 'সাধারণ সদস্য',
        memberId: assignedMemberId,
        bloodAvailable: params.targetUser.bloodDonation?.available ?? false,
        lastDonatedDate: params.targetUser.bloodDonation?.lastDonatedDate ?? null,
        areaName: params.targetUser.location?.areaName ?? null,
        phone: params.targetUser.bloodDonation?.sharePhonePublic ? params.targetUser.mobile : null,
        joiningDate,
        updatedAt: serverTimestamp(),
      }, { merge: true });

      if (params.role === 'admin' || params.role === 'super_admin') {
        tx.set(doc(firestore, 'admins', params.targetUser.uid), {
          uid: params.targetUser.uid,
          email: params.targetUser.email || '',
          role: params.role,
          grantedAt: serverTimestamp(),
          grantedBy: params.adminUid,
        });
      }

      const wasMember = memberSnap.exists();
      if (!groupSnap.exists()) {
        tx.set(groupRef, {
          id: OFFICIAL_GROUP_ID,
          name: "Brotherhood'S Official Group",
          nameBn: "Brotherhood'S অফিসিয়াল গ্রুপ",
          description: 'Official verified members group chat',
          isOfficial: true,
          adminsOnly: false,
          memberCount: 1,
          lastMessageText: `${params.targetUser.fullName} joined Brotherhood'S as ${params.designation}.`,
          lastMessageAt: serverTimestamp(),
          createdBy: params.adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (!wasMember) {
        tx.update(groupRef, {
          memberCount: increment(1),
          lastMessageText: `${params.targetUser.fullName} joined Brotherhood'S as ${params.designation}.`,
          lastMessageAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(groupMemberRef, {
        uid: params.targetUser.uid,
        memberName: params.targetUser.fullName,
        memberId: assignedMemberId,
        designation: params.designation.trim() || 'General Member',
        photoUrl: params.targetUser.photoUrl || null,
        role: params.role === 'admin' || params.role === 'super_admin' ? 'admin' : 'member',
        muted: false,
        joinedAt: wasMember ? memberSnap.data()?.joinedAt ?? serverTimestamp() : serverTimestamp(),
        lastReadAt: serverTimestamp(),
      }, { merge: true });
    });

    // Post automated system announcement in Official Group
    await addDoc(collection(firestore, 'groups', OFFICIAL_GROUP_ID, 'messages'), {
      groupId: OFFICIAL_GROUP_ID,
      senderId: 'system',
      senderName: 'System',
      type: 'system',
      text: `🎉 ${params.targetUser.fullName} joined Brotherhood'S as ${params.designation.trim() || 'General Member'} (${assignedMemberId}).`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Notify approved member
    await addDoc(collection(firestore, 'notifications'), {
      targetUid: params.targetUser.uid,
      titleEn: 'Membership Approved!',
      titleBn: 'সদস্যপদ অনুমোদিত হয়েছে!',
      bodyEn: `Welcome! Your Member ID is ${assignedMemberId} (${params.designation}). You have been added to Brotherhood'S Official Group.`,
      bodyBn: `স্বাগতম! আপনার সদস্য আইডি ${assignedMemberId} (${params.designation})। আপনাকে অফিসিয়াল গ্রুপে যুক্ত করা হয়েছে।`,
      category: 'approval',
      linkTab: 'chat',
      read: false,
      createdAt: serverTimestamp(),
    });

    return assignedMemberId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${params.targetUser.uid}`);
  }
}

export async function approvePaymentWithReceipt(params: {
  payment: PaymentSubmission;
  adminUid: string;
}): Promise<string> {
  if (!db || !params.payment.id) throw new Error('Invalid payment record');
  const firestore = db;
  const paymentId = params.payment.id;
  let receiptNumber = '';

  try {
    await runTransaction(firestore, async (tx) => {
      const countersRef = doc(firestore, 'settings', 'counters');
      const paymentRef = doc(firestore, 'payments', paymentId);
      const countersSnap = await tx.get(countersRef);
      const currentReceiptSeq = countersSnap.exists() ? Number(countersSnap.data().receiptSeq || 0) : 0;
      const nextSeq = currentReceiptSeq + 1;
      receiptNumber = formatReceiptNumber(nextSeq, params.payment.year);

      const primaryMonth = params.payment.months[0] ?? 1;
      const primaryBillingMonth = `${params.payment.year}-${String(primaryMonth).padStart(2, '0')}`;

      tx.set(countersRef, { receiptSeq: nextSeq, updatedAt: serverTimestamp() }, { merge: true });
      tx.update(paymentRef, {
        memberUid: params.payment.uid,
        billingMonth: params.payment.billingMonth || primaryBillingMonth,
        status: 'approved',
        receiptNumber,
        reviewedBy: params.adminUid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const fallbackRate = params.payment.ratePerMonth ?? (params.payment.subtotal / Math.max(1, params.payment.months.length));
      for (const month of params.payment.months) {
        const key = `${params.payment.uid}_${params.payment.year}_${month}`;
        const billingMonth = `${params.payment.year}-${String(month).padStart(2, '0')}`;
        const customMonthAmt = params.payment.monthAmounts?.[String(month)];
        const amount = typeof customMonthAmt === 'number' && Number.isFinite(customMonthAmt) && customMonthAmt >= 0
          ? customMonthAmt
          : fallbackRate;
        tx.set(doc(firestore, 'installments', key), {
          id: key,
          uid: params.payment.uid,
          memberUid: params.payment.uid,
          memberId: params.payment.memberId ?? null,
          memberName: params.payment.memberName ?? '',
          year: params.payment.year,
          month,
          billingMonth,
          amount,
          status: 'paid',
          paymentId,
          receiptNumber,
          updatedAt: serverTimestamp(),
        }, { merge: true });
      }

      const receiptRef = doc(collection(firestore, 'receipts'));
      tx.set(receiptRef, {
        id: receiptRef.id,
        receiptNumber,
        paymentId,
        uid: params.payment.uid,
        memberUid: params.payment.uid,
        memberId: params.payment.memberId ?? null,
        memberName: params.payment.memberName ?? '',
        year: params.payment.year,
        months: params.payment.months,
        billingMonth: params.payment.billingMonth || primaryBillingMonth,
        amount: params.payment.subtotal,
        charge: params.payment.charge,
        totalPaid: params.payment.totalPayable,
        method: params.payment.method,
        trxId: params.payment.trxId ?? '',
        issuedAt: serverTimestamp(),
        issuedBy: params.adminUid,
      });

      const ledgerRef = doc(collection(firestore, 'ledger_entries'));
      tx.set(ledgerRef, {
        id: ledgerRef.id,
        type: 'income',
        title: `Member Deposit (${params.payment.months.length}m)`,
        titleBn: `সদস্য জমা (${params.payment.months.length} মাস)`,
        category: 'Deposit',
        amount: params.payment.subtotal,
        date: params.payment.date || new Date().toISOString().split('T')[0],
        billingMonth: params.payment.billingMonth || primaryBillingMonth,
        method: params.payment.method,
        responsiblePerson: '',
        notes: `Verified deposit · ${params.payment.method.toUpperCase()}`,
        linkedReceiptNumber: receiptNumber,
        isPrivateDeposit: true,
        createdBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await addDoc(collection(firestore, 'notifications'), {
      targetUid: params.payment.uid,
      titleEn: `Payment Verified (${receiptNumber})`,
      titleBn: `পেমেন্ট অনুমোদিত (${receiptNumber})`,
      bodyEn: `Your installment payment of ৳${params.payment.subtotal} for ${params.payment.months.length} month(s) has been verified. Your PDF receipt is ready.`,
      bodyBn: `আপনার ৳${params.payment.subtotal} (${params.payment.months.length} মাস) জমা যাচাই সম্পন্ন হয়েছে। আপনার PDF রসিদ প্রস্তুত।`,
      category: 'payment',
      linkTab: 'receipts',
      read: false,
      createdAt: serverTimestamp(),
    });

    sendPushNotification({
      title: 'Deposit Verified',
      body: `৳${params.payment.subtotal} via ${params.payment.method.toUpperCase()} verified (${receiptNumber}).`,
      targetUids: [params.payment.uid],
      urlTab: 'receipts',
    });

    return receiptNumber;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payments/${paymentId}`);
  }
}

export async function recordCashInstallment(params: {
  member: UserProfile;
  year: number;
  months: number[];
  ratePerMonth: number;
  monthAmounts?: Record<string, number>;
  adminUid: string;
  note?: string;
}): Promise<string> {
  if (!db) throw new Error('Database unavailable');
  const firestore = db;
  const resolvedAmounts: Record<string, number> = {};
  let subtotal = 0;
  for (const m of params.months) {
    const amt = params.monthAmounts?.[String(m)] ?? params.ratePerMonth;
    resolvedAmounts[String(m)] = amt;
    subtotal += amt;
  }
  const paymentRef = doc(collection(firestore, 'payments'));

  const primaryMonth = params.months[0] ?? 1;
  const payload: PaymentSubmission = {
    id: paymentRef.id,
    uid: params.member.uid,
    memberUid: params.member.uid,
    memberId: params.member.memberId ?? null,
    memberName: params.member.fullName,
    year: params.year,
    months: params.months,
    billingMonth: `${params.year}-${String(primaryMonth).padStart(2, '0')}`,
    monthAmounts: resolvedAmounts,
    ratePerMonth: params.ratePerMonth,
    subtotal,
    charge: 0,
    totalPayable: subtotal,
    method: 'cash' as PaymentMethodId,
    trxId: 'CASH-ADMIN',
    note: params.note || 'Recorded directly by Admin',
    status: 'pending',
  };

  await setDoc(paymentRef, {
    ...payload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return approvePaymentWithReceipt({ payment: payload, adminUid: params.adminUid });
}

/**
 * Atomic Manual Cash / Payment Deposit Entry for Admin, Super Admin, and Manager.
 * Writes an approved payment, unique paid installment record, receipt, and anonymized
 * public Fund Ledger income entry in one Firestore transaction, then notifies the member.
 */
export async function recordManualDeposit(params: {
  member: { uid: string; fullName: string; memberId?: string | null };
  amount: number;
  baseAmount?: number;
  lateFee?: number;
  overdueMonths?: number;
  lateFeeWaived?: boolean;
  lateFeeWaiveReason?: string | null;
  method: PaymentMethodId;
  billingMonth: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  note?: string;
  officerUid: string;
  officerName: string;
  officerRole: string;
}): Promise<string> {
  if (!db) throw new Error('Database unavailable');
  const firestore = db;

  const cleanAmount = Math.round(Number(params.amount) * 100) / 100;
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error('Invalid deposit amount');
  }

  const [yStr, mStr] = params.billingMonth.split('-');
  const year = Number.parseInt(yStr, 10) || new Date().getFullYear();
  const month = Math.max(1, Math.min(12, Number.parseInt(mStr, 10) || new Date().getMonth() + 1));
  const normalizedBillingMonth = `${year}-${String(month).padStart(2, '0')}`;
  const cleanDate = params.date || new Date().toISOString().split('T')[0];
  const cleanNote = (params.note || '').trim().slice(0, 500);
  const methodLabel = params.method.toUpperCase();

  let receiptNumber = '';
  try {
    await runTransaction(firestore, async (tx) => {
      const countersRef = doc(firestore, 'settings', 'counters');
      const countersSnap = await tx.get(countersRef);
      const currentSeq = countersSnap.exists() ? Number(countersSnap.data().receiptSeq || 0) : 0;
      const nextSeq = currentSeq + 1;
      receiptNumber = formatReceiptNumber(nextSeq, year);

      if (countersSnap.exists()) {
        tx.update(countersRef, { receiptSeq: nextSeq, updatedAt: serverTimestamp() });
      } else {
        tx.set(countersRef, { memberSeq: 1, receiptSeq: nextSeq, updatedAt: serverTimestamp() });
      }

      const paymentRef = doc(collection(firestore, 'payments'));
      tx.set(paymentRef, {
        id: paymentRef.id,
        uid: params.member.uid,
        memberUid: params.member.uid,
        memberId: params.member.memberId ?? null,
        memberName: params.member.fullName,
        year,
        months: [month],
        billingMonth: normalizedBillingMonth,
        monthAmounts: { [String(month)]: cleanAmount },
        ratePerMonth: cleanAmount,
        subtotal: cleanAmount,
        baseAmount: typeof params.baseAmount === 'number' ? params.baseAmount : cleanAmount,
        lateFee: typeof params.lateFee === 'number' ? params.lateFee : 0,
        overdueMonths: typeof params.overdueMonths === 'number' ? params.overdueMonths : 0,
        lateFeeWaived: Boolean(params.lateFeeWaived),
        lateFeeWaiveReason: params.lateFeeWaiveReason || null,
        charge: 0,
        totalPayable: cleanAmount,
        method: params.method,
        trxId: cleanNote ? `MANUAL-${methodLabel}` : `MANUAL-${methodLabel}`,
        note: cleanNote || `Recorded by ${params.officerName}`,
        date: cleanDate,
        status: 'approved',
        receiptNumber,
        reviewedBy: params.officerUid,
        reviewedAt: serverTimestamp(),
        recordedBy: params.officerUid,
        recordedByRole: params.officerRole,
        isManualEntry: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Unique doc ID so multiple manual entries in the same month auto-sum without overwriting
      const instRef = doc(firestore, 'installments', `man_${paymentRef.id}`);
      tx.set(instRef, {
        id: instRef.id,
        uid: params.member.uid,
        memberUid: params.member.uid,
        memberId: params.member.memberId ?? null,
        memberName: params.member.fullName,
        year,
        month,
        billingMonth: normalizedBillingMonth,
        amount: cleanAmount,
        baseAmount: typeof params.baseAmount === 'number' ? params.baseAmount : cleanAmount,
        lateFee: typeof params.lateFee === 'number' ? params.lateFee : 0,
        overdueMonths: typeof params.overdueMonths === 'number' ? params.overdueMonths : 0,
        lateFeeWaived: Boolean(params.lateFeeWaived),
        lateFeeWaiveReason: params.lateFeeWaiveReason || null,
        status: 'paid',
        paymentId: paymentRef.id,
        receiptNumber,
        method: params.method,
        date: cleanDate,
        note: cleanNote || null,
        recordedBy: params.officerUid,
        recordedByRole: params.officerRole,
        isManualEntry: true,
        updatedAt: serverTimestamp(),
      });

      const receiptRef = doc(collection(firestore, 'receipts'));
      tx.set(receiptRef, {
        id: receiptRef.id,
        receiptNumber,
        paymentId: paymentRef.id,
        uid: params.member.uid,
        memberUid: params.member.uid,
        memberId: params.member.memberId ?? null,
        memberName: params.member.fullName,
        year,
        months: [month],
        billingMonth: normalizedBillingMonth,
        amount: cleanAmount,
        charge: 0,
        totalPaid: cleanAmount,
        method: params.method,
        trxId: cleanNote || `${methodLabel} Manual Entry`,
        date: cleanDate,
        note: cleanNote || null,
        issuedAt: serverTimestamp(),
        issuedBy: params.officerUid,
      });

      // Anonymized deposit entry in public Fund Ledger (preserves strict individual deposit privacy)
      const ledgerRef = doc(collection(firestore, 'ledger_entries'));
      tx.set(ledgerRef, {
        id: ledgerRef.id,
        type: 'income',
        title: `Member Deposit (${normalizedBillingMonth})`,
        titleBn: `সদস্য জমা (${normalizedBillingMonth})`,
        category: 'Deposit',
        amount: cleanAmount,
        date: cleanDate,
        billingMonth: normalizedBillingMonth,
        method: params.method,
        responsiblePerson: '',
        notes: `${methodLabel} deposit entry`,
        linkedReceiptNumber: receiptNumber,
        isPrivateDeposit: true,
        createdBy: params.officerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await addDoc(collection(firestore, 'notifications'), {
      targetUid: params.member.uid,
      titleEn: `Deposit Recorded (${receiptNumber})`,
      titleBn: `জমা রেকর্ড হয়েছে (${receiptNumber})`,
      bodyEn: `৳${cleanAmount} via ${methodLabel} for ${normalizedBillingMonth} has been recorded by ${params.officerName}.${cleanNote ? ` Note: ${cleanNote}` : ''}`,
      bodyBn: `${params.officerName} আপনার ${normalizedBillingMonth} মাসের জন্য ৳${cleanAmount} (${methodLabel}) জমা রেকর্ড করেছেন।${cleanNote ? ` নোট: ${cleanNote}` : ''}`,
      category: 'payment',
      linkTab: 'receipts',
      read: false,
      createdAt: serverTimestamp(),
    });

    sendPushNotification({
      title: `Deposit Recorded: ৳${cleanAmount}`,
      body: `Confirmed via ${methodLabel} for ${normalizedBillingMonth} (${receiptNumber}).`,
      targetUids: [params.member.uid],
      urlTab: 'receipts',
    });

    return receiptNumber;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payments/manual/${params.member.uid}`);
  }
}

/**
 * Admin / Super Admin 1-tap toggle to assign or remove the Manager role.
 */
export async function updateMemberManagerRole(params: {
  targetUser: UserProfile;
  makeManager: boolean;
}): Promise<void> {
  if (!db) throw new Error('Database unavailable');
  const firestore = db;
  const nextRole: UserRole = params.makeManager ? 'manager' : 'member';
  const nextDesignation = params.makeManager ? 'Manager' : 'General Member';
  const nextDesignationBn = params.makeManager ? 'ম্যানেজার' : 'সাধারণ সদস্য';

  try {
    const batch = writeBatch(firestore);
    batch.update(doc(firestore, 'users', params.targetUser.uid), {
      role: nextRole,
      designation: nextDesignation,
      designationBn: nextDesignationBn,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(firestore, 'public_members', params.targetUser.uid), {
      role: nextRole,
      designation: nextDesignation,
      designationBn: nextDesignationBn,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(firestore, 'groups', OFFICIAL_GROUP_ID, 'members', params.targetUser.uid),
      {
        designation: nextDesignation,
      },
      { merge: true }
    );
    await batch.commit();

    await addDoc(collection(firestore, 'notifications'), {
      targetUid: params.targetUser.uid,
      titleEn: params.makeManager ? 'Promoted to Manager' : 'Role Updated',
      titleBn: params.makeManager ? 'আপনাকে ম্যানেজার করা হয়েছে' : 'আপনার পদবি হালনাগাদ হয়েছে',
      bodyEn: params.makeManager
        ? 'You now have access to Manager Tools for manual deposits, loan approvals, and repayments.'
        : 'Your role has been updated back to General Member.',
      bodyBn: params.makeManager
        ? 'আপনি এখন ম্যানেজার টুলস ব্যবহার করে জমা এন্ট্রি, ঋণ অনুমোদন ও কিস্তি রেকর্ড করতে পারবেন।'
        : 'আপনার পদবি সাধারণ সদস্যে পরিবর্তন করা হয়েছে।',
      category: 'role',
      linkTab: 'profile',
      read: false,
      createdAt: serverTimestamp(),
    });

    sendPushNotification({
      title: params.makeManager ? 'Role Updated: Manager' : 'Role Updated',
      body: params.makeManager
        ? 'Manager Tools are now unlocked on your Profile.'
        : 'Your account role has been updated to General Member.',
      targetUids: [params.targetUser.uid],
      urlTab: 'profile',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${params.targetUser.uid}`);
  }
}

/**
 * Confirms loan disbursement atomically:
 * - Updates loan status to 'disbursed'
 * - Writes a Loan Disbursement (Expense/Out) entry to ledger_entries
 * - Generates 1, 3, or 6 monthly loan_installments documents tied to the member
 * - Sends notification to the member
 */
export async function disburseLoanWithSchedule(params: {
  loan: LoanRequest;
  adminUid: string;
  actorName?: string;
  trxId?: string;
  note?: string;
  repayDays?: number;
}): Promise<void> {
  if (!db || !params.loan.id) throw new Error('Invalid loan record');
  const firestore = db;
  const loanId = params.loan.id;
  const cleanAmount = Math.round(Number(params.loan.amount));
  const schedule = buildLoanInstallmentSchedule(cleanAmount, params.loan.durationMonths);
  if (schedule.length === 0) throw new Error('Invalid loan amount');

  const cleanTrx = (params.trxId || '').trim() || 'DISBURSED';
  const cleanNote = (params.note || '').trim() || null;
  const repayDays = typeof params.repayDays === 'number' && params.repayDays > 0 ? params.repayDays : 45;
  const dueDate = new Date(Date.now() + repayDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  try {
    const batch = writeBatch(firestore);
    const loanRef = doc(firestore, 'loan_requests', loanId);

    batch.update(loanRef, {
      status: 'disbursed',
      interestRate: 0,
      approvedByUid: params.loan.approvedByUid || params.adminUid,
      approvedByName: params.loan.approvedByName || params.actorName || 'Admin',
      assignedManagerUid: params.loan.assignedManagerUid || params.adminUid,
      assignedManagerName: params.loan.assignedManagerName || params.actorName || 'Admin',
      disbursementTrxId: cleanTrx,
      disbursementNote: cleanNote,
      disbursedAt: serverTimestamp(),
      dueDate,
      overduePenalty: 0,
      penaltyWaived: false,
      paidAmount: 0,
      remainingBalance: cleanAmount,
      totalInstallments: schedule.length,
      paidInstallments: 0,
      updatedAt: serverTimestamp(),
    });

    const ledgerRef = doc(collection(firestore, 'ledger_entries'));
    batch.set(ledgerRef, {
      id: ledgerRef.id,
      type: 'expense',
      title: `Loan Out (0%): ${params.loan.memberName} (${schedule.length}m)`,
      titleBn: `ঋণ প্রদান (০% সুদ): ${params.loan.memberName} (${schedule.length} মাস)`,
      category: 'Loan Disbursement',
      amount: cleanAmount,
      date: new Date().toISOString().split('T')[0],
      responsiblePerson: params.actorName || params.loan.assignedManagerName || params.loan.memberName,
      notes: `${params.loan.payoutMethod.toUpperCase()} · Ref: ${cleanTrx}${cleanNote ? ` · ${cleanNote}` : ''}`,
      linkedReceiptNumber: `LN-${loanId.slice(0, 6).toUpperCase()}`,
      isPrivateDeposit: false,
      createdBy: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const item of schedule) {
      const instRef = doc(firestore, 'loan_installments', `${loanId}_${item.installmentNumber}`);
      batch.set(instRef, {
        id: instRef.id,
        loanId,
        memberUid: params.loan.memberUid,
        memberId: params.loan.memberId ?? null,
        memberName: params.loan.memberName,
        installmentNumber: item.installmentNumber,
        totalInstallments: schedule.length,
        dueMonth: item.dueMonth,
        amount: item.amount,
        status: 'unpaid',
        repaymentMethod: null,
        repaymentTrxId: null,
        repaymentSenderNumber: null,
        repaymentNote: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    await addDoc(collection(firestore, 'notifications'), {
      targetUid: params.loan.memberUid,
      titleEn: `Loan Approved & Disbursed (৳${cleanAmount})`,
      titleBn: `আপনার ঋণ অনুমোদিত ও বিতরণ হয়েছে (৳${cleanAmount})`,
      bodyEn: `Your 0% interest loan of ৳${cleanAmount} is active via ${params.loan.payoutMethod.toUpperCase()} (${cleanTrx}). ${schedule.length} monthly installment(s) created.`,
      bodyBn: `আপনার ০% সুদের ৳${cleanAmount} ঋণ অনুমোদিত ও বিতরণ হয়েছে (${params.loan.payoutMethod.toUpperCase()} · ${cleanTrx})। ${schedule.length}টি কিস্তি তৈরি হয়েছে।`,
      category: 'loan',
      linkTab: 'loans',
      read: false,
      createdAt: serverTimestamp(),
    });

    sendPushNotification({
      title: `Interest-Free Loan Approved: ৳${cleanAmount}`,
      body: `${params.loan.memberName} · ${schedule.length}m plan (0% Interest).`,
      targetAll: true,
      urlTab: 'loans',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `loan_requests/${loanId}`);
  }
}

/**
 * Approves a loan installment repayment atomically:
 * - Marks installment as 'paid'
 * - Recalculates loan paidAmount, remainingBalance, paidInstallments
 * - Marks loan 'completed' once all installments are paid
 * - Adds a Loan Repayment (Income/In) entry to ledger_entries
 */
export async function approveLoanRepayment(params: {
  installment: LoanInstallment;
  adminUid: string;
  actorName?: string;
  overrideMethod?: LoanPayoutMethod;
  overrideTrxId?: string;
  overrideNote?: string;
  overrideDate?: string;
}): Promise<{ loanCompleted: boolean; remainingBalance: number }> {
  if (!db || !params.installment.id) throw new Error('Invalid loan installment');
  const firestore = db;
  const instId = params.installment.id;
  const loanId = params.installment.loanId;

  let loanCompleted = false;
  let nextRemaining = 0;

  const repMethod = params.overrideMethod || params.installment.repaymentMethod || 'cash';
  const repTrxId = params.overrideTrxId?.trim() || params.installment.repaymentTrxId || (repMethod === 'cash' ? 'CASH' : 'MANUAL');
  const repNote = params.overrideNote?.trim() || params.installment.repaymentNote || null;
  const repDate = params.overrideDate || new Date().toISOString().split('T')[0];

  try {
    await runTransaction(firestore, async (tx) => {
      const instRef = doc(firestore, 'loan_installments', instId);
      const loanRef = doc(firestore, 'loan_requests', loanId);
      const instSnap = await tx.get(instRef);
      const loanSnap = await tx.get(loanRef);

      if (!instSnap.exists() || !loanSnap.exists()) {
        throw new Error('Loan or installment document not found');
      }
      if (instSnap.data().status === 'paid') {
        throw new Error('Installment is already marked paid');
      }

      const loanData = loanSnap.data() as LoanRequest;
      const instAmount = Number(params.installment.amount || 0);
      const nextPaidAmount = Math.round((Number(loanData.paidAmount || 0) + instAmount) * 100) / 100;
      const nextPaidCount = Number(loanData.paidInstallments || 0) + 1;
      const totalCount = Number(loanData.totalInstallments || params.installment.totalInstallments || 1);
      nextRemaining = Math.max(0, Math.round((Number(loanData.amount || 0) - nextPaidAmount) * 100) / 100);
      loanCompleted = nextPaidCount >= totalCount || nextRemaining <= 0.01;
      if (loanCompleted) nextRemaining = 0;

      tx.update(instRef, {
        status: 'paid',
        repaymentMethod: repMethod,
        repaymentTrxId: repTrxId,
        repaymentNote: repNote,
        repaymentDate: repDate,
        paidAt: serverTimestamp(),
        verifiedBy: params.adminUid,
        verifiedByName: params.actorName || null,
        updatedAt: serverTimestamp(),
      });

      tx.update(loanRef, {
        paidAmount: nextPaidAmount,
        remainingBalance: nextRemaining,
        paidInstallments: nextPaidCount,
        status: loanCompleted ? 'completed' : 'disbursed',
        updatedAt: serverTimestamp(),
      });

      const ledgerRef = doc(collection(firestore, 'ledger_entries'));
      tx.set(ledgerRef, {
        id: ledgerRef.id,
        type: 'income',
        title: `Loan Repayment: ${params.installment.memberName} (#${params.installment.installmentNumber}/${totalCount})`,
        titleBn: `ঋণ পরিশোধ: ${params.installment.memberName} (কিস্তি #${params.installment.installmentNumber}/${totalCount})`,
        category: 'Loan Repayment',
        amount: instAmount,
        date: repDate,
        method: repMethod,
        responsiblePerson: params.installment.memberName,
        notes: `Due ${params.installment.dueMonth} · ${repMethod.toUpperCase()} Ref: ${repTrxId}${repNote ? ` · ${repNote}` : ''}`,
        linkedReceiptNumber: `LR-${loanId.slice(0, 6).toUpperCase()}-${params.installment.installmentNumber}`,
        isPrivateDeposit: false,
        createdBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await addDoc(collection(firestore, 'notifications'), {
      targetUid: params.installment.memberUid,
      titleEn: loanCompleted ? 'Loan Cleared!' : `Loan Installment #${params.installment.installmentNumber} Paid`,
      titleBn: loanCompleted ? 'ঋণ সম্পূর্ণ পরিশোধ হয়েছে!' : `ঋণের কিস্তি #${params.installment.installmentNumber} পরিশোধিত`,
      bodyEn: loanCompleted
        ? `Congratulations! Your 0% interest loan is fully cleared (৳0 remaining).`
        : `Installment #${params.installment.installmentNumber} (৳${params.installment.amount}) recorded via ${repMethod.toUpperCase()}. Remaining: ৳${nextRemaining}.`,
      bodyBn: loanCompleted
        ? `অভিনন্দন! আপনার ০% সুদের ঋণ সম্পূর্ণ পরিশোধিত হয়েছে (বাকি ৳০)।`
        : `কিস্তি #${params.installment.installmentNumber} (৳${params.installment.amount}) ${repMethod.toUpperCase()} মাধ্যমে পরিশোধিত। অবশিষ্ট বাকি: ৳${nextRemaining}।`,
      category: 'loan',
      linkTab: 'loans',
      read: false,
      createdAt: serverTimestamp(),
    });

    sendPushNotification({
      title: loanCompleted ? 'Loan Cleared!' : `Loan Repayment Recorded`,
      body: loanCompleted
        ? `${params.installment.memberName} cleared their 0% interest loan.`
        : `${params.installment.memberName} paid installment #${params.installment.installmentNumber} (৳${params.installment.amount}). Remaining: ৳${nextRemaining}.`,
      targetUids: [params.installment.memberUid],
      urlTab: 'loans',
    });

    return { loanCompleted, remainingBalance: nextRemaining };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `loan_installments/${instId}`);
  }
}

/**
 * Admin / Super Admin action to waive an overdue loan penalty with a recorded reason.
 */
export async function waiveLoanPenalty(params: {
  loanId: string;
  adminUid: string;
  reason: string;
}): Promise<void> {
  if (!db) throw new Error('Database unavailable');
  const batch = writeBatch(db);
  batch.update(doc(db, 'loan_requests', params.loanId), {
    penaltyWaived: true,
    penaltyWaiveReason: params.reason.trim().slice(0, 300) || 'Waived by Admin',
    penaltyWaivedBy: params.adminUid,
    overduePenalty: 0,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

/**
 * Admin / Super Admin action to finalize membership cancellation strictly after the 30-day notice period.
 */
export async function finalizeMembershipCancellation(params: {
  request: CancellationRequest;
  adminUid: string;
  adminName: string;
}): Promise<void> {
  if (!db || !params.request.id) throw new Error('Invalid cancellation request');
  const effMs = new Date(params.request.effectiveDate).getTime();
  if (Number.isFinite(effMs) && Date.now() < effMs) {
    throw new Error('Cannot finalize cancellation before the advance notice period ends.');
  }
  const firestore = db;
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, 'cancellation_requests', params.request.id), {
    status: 'cancelled',
    finalizedBy: params.adminUid,
    finalizedByName: params.adminName,
    finalizedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(firestore, 'users', params.request.memberUid), {
    status: 'inactive',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(firestore, 'public_members', params.request.memberUid), {
    status: 'inactive',
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  await addDoc(collection(firestore, 'notifications'), {
    targetUid: params.request.memberUid,
    titleEn: 'Membership Cancelled',
    titleBn: 'সদস্যপদ বাতিল হয়েছে',
    bodyEn: `Your membership cancellation notice period ended on ${params.request.effectiveDate} and has been finalized.`,
    bodyBn: `আপনার সদস্যপদ বাতিলের নোটিশ মেয়াদ ${params.request.effectiveDate} তারিখে সম্পন্ন হওয়ায় সদস্যপদ বাতিল করা হয়েছে।`,
    category: 'cancellation',
    linkTab: 'profile',
    read: false,
    createdAt: serverTimestamp(),
  });
}
