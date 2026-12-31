export type Language = 'en' | 'bn';
export type ThemeMode = 'light' | 'dark';

export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'O+' | 'O-' | 'AB+' | 'AB-';
export type MemberStatus = 'pending' | 'active' | 'inactive' | 'rejected';
export type UserRole = 'applicant' | 'member' | 'committee' | 'manager' | 'admin' | 'super_admin';
export type PaymentMethodId = 'bkash' | 'nagad' | 'rocket' | 'bank' | 'cash';

export interface UserLocation {
  lat: number;
  lng: number;
  areaName: string;
  updatedAt?: string;
}

export interface MemberConsent {
  accepted: boolean;
  version: string;
  acceptedAt?: unknown;
  language: Language;
  fullName: string;
  phone: string;
}

export interface UserProfile {
  uid: string;
  fullName: string;
  fatherName?: string;
  mobile: string;
  email?: string;
  bloodGroup: BloodGroup;
  presentAddress?: string;
  permanentAddress?: string;
  bio?: string;
  photoUrl?: string | null;
  status: MemberStatus;
  role: UserRole;
  designation?: string | null;
  designationBn?: string | null;
  memberId?: string | null;
  joiningDate?: string | null;
  joinedAt?: unknown;
  linkedOwnerPhone?: string | null;
  accountGroupTag?: string | null;
  rulesAcceptedVersion?: string | null;
  rulesAcceptedAt?: unknown;
  location?: UserLocation | null;
  bloodDonation?: {
    available: boolean;
    lastDonatedDate?: string | null;
    sharePhonePublic?: boolean;
  };
  preferences?: {
    lang: Language;
    theme: ThemeMode;
  };
  consent?: MemberConsent;
  fcmToken?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicMember {
  uid: string;
  fullName: string;
  photoUrl?: string | null;
  bloodGroup: BloodGroup;
  status: MemberStatus;
  role: UserRole;
  designation?: string | null;
  designationBn?: string | null;
  memberId?: string | null;
  bloodAvailable?: boolean;
  lastDonatedDate?: string | null;
  areaName?: string | null;
  phone?: string | null;
  bio?: string | null;
  joiningDate?: string | null;
  updatedAt?: unknown;
}

export interface OrganizationSettings {
  name: string;
  nameBn?: string;
  motto?: string;
  mottoBn?: string;
  estYear?: string;
  monthlyFee: number;
  currency?: string;
  logoUrl?: string;
  address?: string;
  addressBn?: string;
  phone?: string;
  supportWhatsapp?: string;
  email?: string;
  facebookUrl?: string;
  missionEn?: string;
  missionBn?: string;
  visionEn?: string;
  visionBn?: string;
  privacyEn?: string;
  privacyBn?: string;
  ledgerVisibleToMembers?: boolean;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface MobilePaymentMethodConfig {
  enabled: boolean;
  accountNumber: string;
  accountType: 'Personal' | 'Agent' | 'Merchant';
  chargePercent: number;
  instructionsEn: string;
  instructionsBn: string;
}

export interface BankPaymentMethodConfig {
  enabled: boolean;
  bankName: string;
  branch: string;
  accountName: string;
  accountNumber: string;
  routingNumber: string;
  chargeFlat: number;
  instructionsEn: string;
  instructionsBn: string;
}

export interface CashPaymentMethodConfig {
  enabled: boolean;
  instructionsEn: string;
  instructionsBn: string;
}

export interface PaymentMethodsSettings {
  bkash: MobilePaymentMethodConfig;
  nagad: MobilePaymentMethodConfig;
  rocket: MobilePaymentMethodConfig;
  bank: BankPaymentMethodConfig;
  cash: CashPaymentMethodConfig;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface InstallmentMonthRule {
  active: boolean;
  amount: number;
  dueDate?: string | null;
  note?: string | null;
}

export interface InstallmentSchedule {
  id?: string;
  year: number;
  allowAdvancePayment?: boolean;
  months: Record<string, InstallmentMonthRule>;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface MemberInstallmentOverride {
  id?: string;
  uid: string;
  year: number;
  months: Record<string, number | null>;
  note?: string | null;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface InstallmentRecord {
  id?: string;
  uid: string;
  memberUid?: string;
  memberId?: string | null;
  memberName?: string;
  year: number;
  month: number;
  billingMonth?: string;
  amount: number;
  baseAmount?: number;
  lateFee?: number;
  overdueMonths?: number;
  lateFeeWaived?: boolean;
  lateFeeWaiveReason?: string | null;
  status: 'paid' | 'pending';
  paymentId?: string;
  receiptNumber?: string;
  method?: PaymentMethodId;
  date?: string;
  note?: string | null;
  recordedBy?: string | null;
  recordedByRole?: string | null;
  isManualEntry?: boolean;
  updatedAt?: unknown;
}

export interface PaymentSubmission {
  id?: string;
  uid: string;
  memberUid?: string;
  memberId?: string | null;
  memberName?: string;
  year: number;
  months: number[];
  billingMonth?: string;
  monthAmounts?: Record<string, number>;
  ratePerMonth?: number;
  subtotal: number;
  baseAmount?: number;
  lateFee?: number;
  overdueMonths?: number;
  lateFeeWaived?: boolean;
  lateFeeWaiveReason?: string | null;
  charge: number;
  totalPayable: number;
  method: PaymentMethodId;
  senderNumber?: string;
  trxId?: string;
  screenshotUrl?: string | null;
  note?: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string | null;
  receiptNumber?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: unknown;
  date?: string;
  recordedBy?: string | null;
  recordedByRole?: string | null;
  isManualEntry?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReceiptRecord {
  id?: string;
  receiptNumber: string;
  paymentId?: string;
  uid: string;
  memberUid?: string;
  memberId?: string | null;
  memberName?: string;
  year: number;
  months: number[];
  billingMonth?: string;
  amount: number;
  charge: number;
  totalPaid: number;
  method: PaymentMethodId;
  trxId?: string;
  date?: string;
  note?: string | null;
  issuedAt?: unknown;
  issuedBy?: string;
}

export interface LedgerEntry {
  id?: string;
  type: 'income' | 'expense';
  title: string;
  titleBn?: string;
  category: string;
  amount: number;
  date: string;
  responsiblePerson?: string;
  notes?: string;
  voucherUrl?: string | null;
  linkedReceiptNumber?: string | null;
  billingMonth?: string | null;
  method?: PaymentMethodId | null;
  isPrivateDeposit?: boolean;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NoticeItem {
  id?: string;
  title: string;
  titleEn?: string;
  titleBn?: string;
  body: string;
  bodyBn?: string;
  detailsEn?: string;
  detailsBn?: string;
  category: 'urgent' | 'meeting' | 'event' | 'general';
  attachmentUrl?: string | null;
  showInTicker?: boolean;
  tickerText?: string | null;
  tickerExpiresAt?: string | null;
  createdBy?: string;
  createdByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EventItem {
  id?: string;
  title: string;
  titleBn?: string;
  description?: string;
  descriptionBn?: string;
  date: string;
  time?: string;
  location?: string;
  locationBn?: string;
  status: 'upcoming' | 'past';
  rsvpCount?: number;
  linkedPollId?: string | null;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MeetingItem {
  id?: string;
  title: string;
  titleBn?: string;
  date: string;
  location?: string;
  agenda?: string;
  resolutions?: string;
  attendeeCount?: number;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BloodRequestItem {
  id?: string;
  patientName: string;
  bloodGroup: BloodGroup;
  unitsNeeded?: number;
  hospital?: string;
  area?: string;
  contactPhone: string;
  urgency: 'critical' | 'urgent' | 'normal';
  notes?: string;
  status: 'open' | 'fulfilled' | 'closed';
  createdBy?: string;
  createdByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GalleryItem {
  id?: string;
  title: string;
  titleBn?: string;
  category: string;
  imageUrl: string;
  uploadedBy?: string;
  uploadedByName?: string;
  createdAt?: unknown;
}

export interface DirectoryContact {
  id?: string;
  name: string;
  nameBn?: string;
  role?: string;
  phone: string;
  category: string;
  updatedBy?: string;
  createdAt?: unknown;
}

export interface PollOption {
  id: string;
  textEn: string;
  textBn?: string;
  votes: number;
}

export interface PollItem {
  id?: string;
  questionEn: string;
  questionBn?: string;
  descriptionEn?: string;
  descriptionBn?: string;
  options: PollOption[];
  allowMultiple?: boolean;
  anonymous?: boolean;
  status: 'active' | 'closed';
  deadlineAt?: string | null;
  totalVotes?: number;
  createdBy?: string;
  createdByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatGroup {
  id: string;
  name: string;
  nameBn?: string;
  description?: string;
  isOfficial: boolean;
  adminsOnly?: boolean;
  pinnedMessageId?: string | null;
  pinnedText?: string | null;
  memberCount?: number;
  lastMessageText?: string;
  lastMessageAt?: unknown;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatGroupMember {
  uid: string;
  memberName: string;
  memberId?: string | null;
  designation?: string | null;
  photoUrl?: string | null;
  role: 'member' | 'admin';
  muted?: boolean;
  joinedAt?: unknown;
  lastReadAt?: unknown;
}

export interface ChatMessage {
  id?: string;
  groupId: string;
  senderId: string;
  senderName?: string;
  senderDesignation?: string | null;
  senderPhotoUrl?: string | null;
  type: 'text' | 'image' | 'voice' | 'system' | 'file' | 'location' | 'poll' | 'event';
  text?: string;
  mediaUrl?: string | null;
  mediaDurationSec?: number | null;
  fileName?: string | null;
  mimeType?: string | null;
  refId?: string | null;
  metaTitle?: string | null;
  metaSubtitle?: string | null;
  location?: { lat: number; lng: number; label?: string } | null;
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
    type: string;
  } | null;
  reactions?: Record<string, string[]>;
  mentions?: string[];
  edited?: boolean;
  deleted?: boolean;
  deliveredTo?: string[];
  seenBy?: string[];
  seenAt?: Record<string, number>;
  seenByCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id?: string;
  targetUid: string;
  titleEn: string;
  titleBn?: string;
  bodyEn?: string;
  bodyBn?: string;
  category?: string;
  linkTab?: string;
  read: boolean;
  createdAt?: unknown;
}

export interface RemoteRelease {
  tagName: string;
  versionName: string;
  versionCode: number;
  releaseChannel?: string;
  apkDownloadUrl?: string;
  releaseNotesEn?: string;
  releaseNotesBn?: string;
  forceUpdate?: boolean;
  releasedAt?: unknown;
  source?: 'github' | 'jsdelivr' | 'raw' | 'release';
  isDebugBuild?: boolean;
  htmlUrl?: string;
}

export type LoanStatus =
  | 'pending'
  | 'approved_awaiting_disbursement'
  | 'disbursed'
  | 'completed'
  | 'rejected';

export type LoanPayoutMethod = 'bkash' | 'nagad' | 'rocket' | 'cash' | 'bank';

export interface LoanRequest {
  id?: string;
  memberUid: string;
  memberId?: string | null;
  memberName: string;
  amount: number;
  interestRate?: number; // Always 0 (interest-free)
  reason: string;
  payoutMethod: LoanPayoutMethod;
  accountNumber: string;
  durationMonths: 1 | 3 | 6;
  status: LoanStatus;
  assignedManagerUid?: string | null;
  assignedManagerName?: string | null;
  approvedByUid?: string | null;
  approvedByName?: string | null;
  disbursementTrxId?: string | null;
  disbursementNote?: string | null;
  disbursedAt?: unknown;
  dueDate?: string | null;
  overduePenalty?: number;
  penaltyWaived?: boolean;
  penaltyWaiveReason?: string | null;
  penaltyWaivedBy?: string | null;
  rejectionReason?: string | null;
  paidAmount: number;
  remainingBalance: number;
  totalInstallments: number;
  paidInstallments: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LoanInstallment {
  id?: string;
  loanId: string;
  memberUid: string;
  memberId?: string | null;
  memberName: string;
  installmentNumber: number;
  totalInstallments: number;
  dueMonth: string; // YYYY-MM
  amount: number;
  status: 'unpaid' | 'pending_verification' | 'paid';
  repaymentMethod?: LoanPayoutMethod | null;
  repaymentTrxId?: string | null;
  repaymentSenderNumber?: string | null;
  repaymentNote?: string | null;
  repaymentDate?: string | null;
  repaymentSubmittedAt?: unknown;
  paidAt?: unknown;
  verifiedBy?: string | null;
  verifiedByName?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PolicySettings {
  monthlyInstallment: number;
  lateFeePercent: number;
  loanMinMonths: number;
  loanPersonalLimitPercent: number;
  loanOrgPoolLimitPercent: number;
  loanRepayDays: number;
  loanOverduePenaltyPercent: number;
  cancellationNoticeDays: number;
  updatedAt?: unknown;
  updatedBy?: string;
}

export type CancellationStatus = 'notice_pending' | 'withdrawn' | 'cancelled';

export interface CancellationRequest {
  id?: string;
  memberUid: string;
  memberId?: string | null;
  memberName: string;
  reason: string;
  requestedAt?: unknown;
  effectiveDate: string; // YYYY-MM-DD (requestedAt + cancellationNoticeDays)
  status: CancellationStatus;
  finalizedBy?: string | null;
  finalizedByName?: string | null;
  finalizedAt?: unknown;
  withdrawnAt?: unknown;
  updatedAt?: unknown;
}

export type AppRoute =
  | 'splash'
  | 'home'
  | 'installments'
  | 'chat'
  | 'notices'
  | 'profile'
  | 'login'
  | 'register'
  | 'events'
  | 'blood'
  | 'members'
  | 'gallery'
  | 'about'
  | 'rules'
  | 'developer'
  | 'ledger'
  | 'loans'
  | 'polls'
  | 'notifications'
  | 'meetings'
  | 'receipts'
  | 'directory'
  | 'admin'
  | 'bootstrap';
