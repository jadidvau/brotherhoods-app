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
import type { PaymentMethodId, PaymentSubmission, UserProfile, UserRole } from '../types';
import { formatMemberId, formatReceiptNumber } from '../utils/format';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';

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

      tx.set(countersRef, { receiptSeq: nextSeq, updatedAt: serverTimestamp() }, { merge: true });
      tx.update(paymentRef, {
        status: 'approved',
        receiptNumber,
        reviewedBy: params.adminUid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const fallbackRate = params.payment.ratePerMonth ?? (params.payment.subtotal / Math.max(1, params.payment.months.length));
      for (const month of params.payment.months) {
        const key = `${params.payment.uid}_${params.payment.year}_${month}`;
        const customMonthAmt = params.payment.monthAmounts?.[String(month)];
        const amount = typeof customMonthAmt === 'number' && Number.isFinite(customMonthAmt) && customMonthAmt >= 0
          ? customMonthAmt
          : fallbackRate;
        tx.set(doc(firestore, 'installments', key), {
          id: key,
          uid: params.payment.uid,
          memberId: params.payment.memberId ?? null,
          memberName: params.payment.memberName ?? '',
          year: params.payment.year,
          month,
          amount,
          status: 'paid',
          paymentId,
          receiptNumber,
          updatedAt: serverTimestamp(),
        });
      }

      const receiptRef = doc(collection(firestore, 'receipts'));
      tx.set(receiptRef, {
        id: receiptRef.id,
        receiptNumber,
        paymentId,
        uid: params.payment.uid,
        memberId: params.payment.memberId ?? null,
        memberName: params.payment.memberName ?? '',
        year: params.payment.year,
        months: params.payment.months,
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
        title: `Installment: ${params.payment.memberName || 'Member'} (${params.payment.months.length}m)`,
        titleBn: `মাসিক চাঁদা: ${params.payment.memberName || 'সদস্য'} (${params.payment.months.length} মাস)`,
        category: 'Installments',
        amount: params.payment.subtotal,
        date: new Date().toISOString().split('T')[0],
        responsiblePerson: params.payment.memberName ?? '',
        notes: `Verified ${params.payment.method.toUpperCase()} TrxID: ${params.payment.trxId || 'Cash'}`,
        linkedReceiptNumber: receiptNumber,
        createdBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await addDoc(collection(firestore, 'notifications'), {
      targetUid: params.payment.uid,
      titleEn: `Payment Verified (${receiptNumber})`,
      titleBn: `পেমেন্ট অনুমোদিত (${receiptNumber})`,
      bodyEn: `Your installment payment for ${params.payment.months.length} month(s) has been verified. Your PDF receipt is ready.`,
      bodyBn: `আপনার ${params.payment.months.length} মাসের চাঁদা যাচাই সম্পন্ন হয়েছে। আপনার PDF রসিদ প্রস্তুত।`,
      category: 'payment',
      linkTab: 'receipts',
      read: false,
      createdAt: serverTimestamp(),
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

  const payload: PaymentSubmission = {
    id: paymentRef.id,
    uid: params.member.uid,
    memberId: params.member.memberId ?? null,
    memberName: params.member.fullName,
    year: params.year,
    months: params.months,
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
