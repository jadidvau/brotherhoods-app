import { auth } from '../config/firebase';
import type { Language } from '../types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const user = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Translates raw Firebase/Firestore/network errors into clear, friendly bilingual messages.
 */
export function formatFriendlyError(error: unknown, lang: Language = 'en', fallback?: string): string {
  const raw = (() => {
    if (!error) return '';
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    return String(error);
  })();

  let inner = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string') {
      inner = parsed.error;
    }
  } catch {
    // plain error message
  }

  const lower = inner.toLowerCase();
  const code = (error as { code?: string })?.code?.toLowerCase() ?? '';

  if (code.includes('permission-denied') || lower.includes('permission') || lower.includes('insufficient permissions')) {
    return lang === 'bn'
      ? 'এই কাজটি করার অনুমতি নেই। অনুগ্রহ করে অ্যাডমিন অ্যাক্সেস বা সিকিউরিটি রুলস যাচাই করুন।'
      : 'Permission denied. Please verify your access level or Firestore security rules.';
  }

  if (code.includes('unavailable') || lower.includes('offline') || lower.includes('network') || lower.includes('failed to fetch')) {
    return lang === 'bn'
      ? 'ইন্টারনেট সংযোগ দুর্বল বা সার্ভার সাময়িকভাবে বন্ধ আছে। সংযোগ ফিরে এলে আবার চেষ্টা করুন।'
      : 'Network connection looks unstable or server is temporarily unavailable. Please try again.';
  }

  if (code.includes('unauthenticated') || lower.includes('requires recent login')) {
    return lang === 'bn'
      ? 'নিরাপত্তার জন্য আবার লগইন করুন।'
      : 'Please sign in again to complete this action.';
  }

  if (lower.includes('quota')) {
    return lang === 'bn'
      ? 'আজকের ডেটাবেস কোটা শেষ হয়েছে। আগামীকাল আবার চেষ্টা করুন।'
      : 'Daily database quota exceeded. Quota resets at midnight Pacific.';
  }

  if (code.includes('storage/unauthorized') || lower.includes('storage')) {
    return lang === 'bn'
      ? 'ফাইল আপলোডের অনুমতি নেই। Firebase Storage রুলস পরীক্ষা করুন।'
      : 'File upload failed. Check Firebase Storage permissions and rules.';
  }

  if (inner && inner.length < 180 && !inner.startsWith('{')) {
    return inner;
  }

  return fallback || (lang === 'bn' ? 'একটি সমস্যা হয়েছে। আবার চেষ্টা করুন।' : 'Something went wrong. Please try again.');
}
