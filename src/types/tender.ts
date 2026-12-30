export interface BOQItem {
  id: string;
  itemNo: number | string;
  description: string;
  unit: string;
  quantity: number;
  estimatedUnitPrice: number;
  estimatedTotal: number;       // المبلغ التخميني
  bidderUnitPrice: number;
  bidderTotal: number;          // مبلغ المجهز
  diffAmount: number;           // فرق المبلغ = مبلغ المجهز - المبلغ التخميني
  deviationPercent: number;     // نسبة الانحراف = (فرق المبلغ / المبلغ التخميني) * 100
  isDeviated: boolean;          // هل انحرفت عن الحد المسموح
  deviatedAmount: number;       // الفقرة المنحرفة = IF(ABS(الانحراف) > الحد, ABS(فرق المبلغ), 0)
  priceRatio: number;           // النسبة السعرية الكلية (إجمالي المجهز / إجمالي التخميني)
  newPrice: number;             // السعر الجديد للمجهز = النسبة السعرية * المبلغ التخميني
  weightedUnitPrice: number;    // المفرد المجهز الموزون = السعر الجديد / الكمية
  notes?: string;
  enteredUnitPrice?: number;       // سعر المفرد المدون
  // سعر المفرد كما دوّنه المجهز رقماً، يُحفظ حين تعتمد اللجنة التفقيط سعراً للمفرد فيحل محل enteredUnitPrice
  // (كان يُمحى فلا يبقى له أثر في جدول واقع الحال)، ويعود إليه السعر إن أُلغي التصحيح بتصحيح قراءة
  originalUnitPrice?: number;
  // التفقيط كما كتبه المجهز، يُحفظ حين تعتمد اللجنة تفقيطاً بعد إضافة «آلاف» الناقصة فيحل المعتمد محل writtenText
  originalWrittenText?: string;
  enteredBidderTotal?: number;     // المبلغ المدون رقماً
  writtenText?: string;            // المبلغ المكتوب كتابةً
  hasMathError?: boolean;          // خطأ ضرب حسابي
  hasTextDiscrepancy?: boolean;    // تعارض تفقيط مع الرقم
  correctionRationale?: string;    // السند القانوني للتصحيح
  unpriced?: boolean;              // الفقرة غير مسعّرة في العطاء نفسه («-» في خانة السعر)، كما قرأها الاستخراج
  pageNo?: number;                 // رقم صفحة الفقرة في عطاء المجهز كما قدّمه (لكل مجهز ترقيمه)
  // طبقة العرض الموزون (ضوابط رقم (4) سادساً/5): لا تمس ما دوّنه المجهز ولا ما بعد التصحيح الحسابي
  offerUnitPrice?: number;
  offerTotal?: number;
  // ما حُرّك به المفرد الموزون المرجعي لتسوية التقريب (weightedRounding.ts)، مثل 0.01
  weightedAdjustment?: number;
  // تأشير اللجنة على سعر غير معقول (خطأ تسعير لا حسابي)، للإحاطة والتبليغ فقط ولا يدخل في أي حساب
  unreasonablePrice?: { note: string; markedAt: string };
  // تأشير اللجنة أن المجهز حضر ووقّع وختم إزاء تصحيحها الحسابي لهذه الفقرة (ضوابط رقم (4) خامساً/ب/3)، بتاريخ
  // التأشير. لا معنى له إلا على فقرة مصحَّحة (isSignedCorrection)، ويسقط مع إلغاء التصحيح
  bidderSignedAt?: string;
  // أثر القراءة الآلية للعطاء (لا يدخل في أي حساب، ويغذّي بطاقة موثوقية القراءة فقط، utils/readingReliability.ts):
  // محرك القراءة الذي أنتج أرقام الفقرة، ويُمسح إن حلّ محلها استيراد من Excel
  readBy?: 'ai' | 'ocr';
  // القراءتان (الأولى وقراءة عمود المبلغ) اختلفتا في الفقرة ولم تُطابقها اللجنة بالورقة بعد، يزول بمطابقتها أو بتصحيح قراءتها
  readCheck?: { fields: string[]; second: string };
  // عدّلت اللجنة قراءة هذه الفقرة بعد القراءة الآلية (handleCorrectReading): مقياس دقة القراءة في هذه المناقصة
  readCorrected?: boolean;
}

// الحقول التي يُعدّ تعديلها اليدوي في الجدول تصحيحاً لما قُرئ من العطاء (handleCorrectReading في App.tsx)
export type ReadingField = 'quantity' | 'unitPrice' | 'total' | 'writtenText';

export interface TenderTotals {
  totalEstimatedAmount: number;
  totalBidderAmount: number;
  overallDiffAmount: number;
  overallPriceRatio: number;          // النسبة السعرية الإجمالية = مجموع المجهز / مجموع التخميني
  totalDeviationPercent: number;      // الانحراف الكلي = (مجموع المجهز - مجموع التخميني) / مجموع التخميني * 100
  partialDeviationPercent: number;    // الانحراف الجزئي = مجموع الفقرات المنحرفة / مجموع المجهز * 100
  deviatedItemsSum: number;           // مجموع مبالغ الفقرات المنحرفة
  deviatedItemsCount: number;         // عدد الفقرات المنحرفة
  newPricesTotal: number;             // مجموع الأسعار الجديدة الموزونة
  weightedRoundingResidual?: number;  // ما تعذّرت تسويته من فرق تقريب الأسعار الموزونة (يظهر صراحة)
}

// مرحلة العرض الموزون لعطاء (ضوابط رقم (4) سادساً/5). paused: أُوقفت وبقيت تعديلاتها لتُستأنف
export interface WeightedOfferState {
  status: 'active' | 'adopted' | 'paused';
  origin: 'corrected' | 'formula';   // من أسعار العطاء بعد التصحيح، أو بالمعادلة (التخميني × النسبة)
  startedAt: string;
  adoptedAt?: string;
  bidTotal: number;                  // مبلغ العطاء بعد التصحيح عند البدء أو الاستئناف — مرجع المطابقة
}

export interface Bidder {
  id: string;
  name: string;
  commercialRecord?: string;
  submissionDate: string;
  items: BOQItem[];
  totals: TenderTotals;
  // المبلغ الإجمالي كما كتبه المجهز في عطائه، قبل التصحيح الحسابي (totals بعده — ضوابط رقم (4) خامساً/ب/6)
  statedTotal?: number;
  weightedOffer?: WeightedOfferState;
  status: 'pending' | 'qualified' | 'disqualified' | 'recommended' | 'awarded';
  notes?: string;
  // أسباب استبعاد العطاء كله (status 'disqualified')، بنود التعليمات التي استندت إليها اللجنة (utils/exclusionReasons.ts).
  // تبقى محفوظة إن تغيّرت الحالة، ولا تُعرض ولا تُطبع إلا والعطاء مستبعد
  exclusionReasons?: ExclusionReason[];
  // سند إلغاء استبعاد سُجّل خطأً (utils/readmission.ts): يُعرض والعطاء غير مستبعد، ولا يُطبع
  readmission?: Readmission;
  // نفاذية العطاء (المادة 13/أولاً): مدة بالأيام من تاريخ غلق المناقصة، وتمديد إن طُلب من المجهز. عرض فقط (utils/bidValidity.ts)
  validityDays?: number;
  validityExtendedTo?: string;        // YYYY-MM-DD
  // يُذكران في توصية المحضر (ضوابط رقم (4) أحد عشر/7)؛ لا يدخلان حساباً ولا ترتيباً
  nationality?: string;
  executionDays?: number;             // مدة التنفيذ أو التجهيز بالأيام
  authorizedManager?: string;         // المدير المفوض
  offerDetails?: string;              // تفاصيل أخرى تُذكر في التوصية (المنشأ، الضمان، مكان التسليم…)
  // طلبات توضيح ما أُبهم في العطاء (ضوابط رقم (4) ثامناً، utils/clarifications.ts): سجل وعرض على الشاشة فقط
  clarifications?: Clarification[];
  // أسعار العروض السابقة قبل كل عرض مخفّض بعد التفاوض (utils/reducedOffer.ts)، الأقدم أولاً
  previousOffers?: PreviousOffer[];
}

/** لقطة العرض قبل استلام العرض المخفّض: تُعاد منها أسعاره وحالته إن طُلبت العودة */
export interface PreviousOffer {
  total: number;                      // مبلغ العرض السابق بعد التصحيح
  statedTotal?: number;
  status: Bidder['status'];
  weightedOffer?: WeightedOfferState;
  awardJustification?: string;
  // اختيار مجهز آخر أُلغي عند الاستلام، ليعود مع «العودة إلى العرض السابق»
  clearedChoice?: { bidderId: string; status: 'recommended' | 'awarded'; awardJustification?: string };
  prices: ({ id: string } & Partial<BOQItem>)[];  // حقول السعر والتدقيق وحدها (مع pageNo)، بلا الحقول المشتركة
  letterNo?: string;                  // كتاب التفاوض أو كتاب المجهز بالعرض المخفّض
  letterDate?: string;                // YYYY-MM-DD
  recordedAt: string;
}

export interface Readmission {
  letterNo?: string;                  // كتاب الجهة الفنية
  letterDate?: string;                // YYYY-MM-DD
  note?: string;                      // سبب إلغاء الاستبعاد
  recordedAt: string;
}

/** نتيجة طلب التوضيح؛ غيابها = بانتظار التوضيح. لا تستبعد تلقائياً */
export type ClarificationOutcome = 'clear' | 'nonConforming' | 'noReply';

export interface Clarification {
  id: string;
  subject: string;                    // ما طُلب توضيحه
  letterNo?: string;                  // كتاب الطلب
  letterDate?: string;                // YYYY-MM-DD
  outcome?: ClarificationOutcome;
  replyDate?: string;                 // YYYY-MM-DD
  replyNote?: string;
  recordedAt: string;
}

export interface PreferenceItem {
  type: string;                       // تسمية النوع (من preferenceInitiativeTypes أو «مبادرة أخرى»)
  description: string;
  value?: number;                     // القيمة المالية، اختيارية
  completedOnRequest?: boolean;       // استُكملت بطلب اللجنة بعد فتح العطاءات (عند التساوي لأصغر فئة نقدية)
}

export interface PreferenceRecord {
  bidderId: string;
  hasInitiative: boolean;
  items: PreferenceItem[];
  requestedNoReply?: true;            // طُلبت منه المبادرات (عند التساوي) ولم يقدّم؛ مع «لا» وحدها
}

export type ExclusionGround =
  | 'technical' | 'qualification' | 'conditions' | 'incomplete' | 'bidBond' | 'bondInvalid' | 'legalDocs'
  | 'blacklist' | 'derivedDiscount' | 'erasures' | 'refusedCorrection' | 'duplicateManager' | 'duplicatePartner' | 'other';

export interface ExclusionReason {
  ground: ExclusionGround | string;   // نص غير معروف (من إصدار أحدث) يبقى ويُعرض «سبب غير محدد»
  item?: number;                      // المتطلب المطلوب استكماله (1..9)، لسبب 'incomplete' وحده
  detail?: string;
}

// مصدر الرأي الفني الذي استندت إليه اللجنة في استبعاد عطاء فنياً (المادة 13/ثانياً)، للمناقصة كلها
export interface TechnicalOpinion {
  source?: string;
  letterNo?: string;
  letterDate?: string;   // YYYY-MM-DD
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userName: string;
  action: string;
  details: string;
  itemNo?: number | string;
  itemId?: string;        // صف الفقرة، لدمج الكتابة المتتالية في خانة صف بعينه
  bidderId?: string;      // المجهز الذي يخصه تعديل سعر (منذ 1.12.0)، ليُنسب اعتماد اللجنة إلى عطائه في التصدير
  fieldName?: string;
  oldValue?: any;
  newValue?: any;
  /** في قيد «تراجع عن إجراء»: معرّفات القيود المتراجَع عنها */
  undoneLogIds?: string[];
}

/**
 * نوع العقد وفق تعليمات تنفيذ العقود الحكومية رقم (1) لسنة 2025 (المادة 1).
 * الخدمات الاستشارية غير مدعومة عمداً: تُفتح عروضها الفنية ثم التجارية بعد اكتمال التقييم
 * الفني (ضوابط رقم 4 ثانياً/3) ولا تُطرح بمناقصة عامة (المادة 6)، فلا يناسبها منطق «الأوطأ ضمن الحدود».
 */
export type ContractType = 'works' | 'supply' | 'services';

export type BudgetType = 'investment' | 'operating';

/**
 * صياغة اللجنة لتوصية المحضر (منذ 1.21.0، انظر utils/recommendationText.ts). إعادة صياغة فقط: لا تضيف شروطاً
 * ولا تغيّر سند التوصية. تُحفظ معها صياغة النظام وما بُنيت عليه، ليُنبَّه إن تغيّر بعدها
 */
export interface RecommendationEdit {
  text: string;                       // ما يُطبع في (ثالثاً) بدل صياغة النظام
  systemText: string;                 // صياغة النظام لحظة التعديل
  basis: RecommendationBasis;
  editedAt: string;
}

export interface RecommendationBasis {
  kind: 'award' | 'tie' | 'referral' | 'retender' | 'no-estimate';
  // العطاء المعني بالتوصية، أو العطاءات المتقاربة في المفاضلة، بمبالغها بعد التصحيح
  bids: { id: string; name: string; amount: number }[];
}

/** أسلوب التعاقد (المادة 6)، للعرض فقط. */
export type InvitationType = 'general' | 'limited' | 'twoStage' | 'direct' | 'singleSource';

/** موقف الطلبية: الإجراء الحالي وفرعه الاختياري (انظر utils/orderStatus.ts). */
export type StatusStage = 'analysis' | 'awaitingBidders' | 'audit' | 'returnedFromAudit' | 'reviewCommittee' | 'returnedFromReview' | 'reviewApproved' | 'referralPending' | 'referred' | 'sentToContracts' | 'readvertise' | 'other';
// reduction..otherReturn: أسباب إعادة التوصية من لجنة المصادقة على الإحالة
export type StatusBranch = 'technical' | 'commercial' | 'documents' | 'negotiation' | 'reduction' | 'restudy' | 'completion' | 'otherReturn';
/** لجنة المصادقة على الإحالة المعنية: الفرعية أو المركزية (مراحل COMMITTEE_STAGES وحدها) */
export type ReviewCommitteeKind = 'sub' | 'central';

export interface StatusEntry {
  id: string;
  stage: StatusStage;
  branch?: StatusBranch;
  committee?: ReviewCommitteeKind;   // غائب = غير محددة (ومنه البيانات القديمة)
  customText?: string;   // تفصيل اختياري يُلحق بالإجراء؛ مطلوب عند 'other' (هو النص كله)، واسم الجهة عند 'referred'
  memoNo?: string;
  memoDate?: string;     // YYYY-MM-DD: تاريخ المذكرة أو الإجراء (اختياري)
  note?: string;
  recordedAt: string;
}

/** طلبية في كشف الموقف بلا تحليل (أُعيد إعلانها مثلاً): ليست مناقصة، ولا تظهر في قائمة المناقصات (utils/statusOrders.ts). */
export interface StatusOrder {
  id: string;
  referenceNumber: string;
  title: string;
  announcementNo?: number;
  receivedAt?: string;
  receivedBidsCount?: number;         // العطاءات المستلمة (0 = لم ترد عطاءات)؛ للعرض في الكشف فقط
  statusLog: StatusEntry[];
  hiddenAsPrevious?: true;            // رفع تذكير «السابق» من كشف الموقف؛ لا يُحذف السجل
  createdAt: string;
  updatedAt: string;
}

export interface TenderProject {
  id: string;
  title: string;
  contractType?: ContractType;        // غير محدد في المناقصات المنشأة قبل الإصدار 1.4.0
  budgetType?: BudgetType;            // غير محدد في المناقصات المنشأة قبل الإصدار 1.18.0
  referenceNumber: string;
  entityName: string;                 // الجهة المعلنة (الوزارة / المحافظة / الشركة)
  // بيانات اختيارية للعرض فقط (منذ 1.19.0، انظر utils/tenderDetails.ts)
  announcementNo?: number;            // مرة الإعلان: 1 = الأول، 2 = الثاني …
  invitationType?: InvitationType;
  receivedBidsCount?: number;         // العطاءات المستلمة، وقد تزيد على المحلَّلة تجارياً
  beneficiaryEntity?: string;
  receivedAt?: string;                // تاريخ استلام الطلبية YYYY-MM-DD
  closingDate?: string;               // تاريخ غلق المناقصة YYYY-MM-DD، تبدأ منه نفاذية العطاءات (utils/bidValidity.ts)
  hiddenAsPrevious?: true;            // رفع تذكير «السابق» من كشف الموقف؛ لا يُحذف السجل
  candidatesCheckDate?: string;       // تاريخ (YYYY-MM-DD) إيعاز اللجنة لتشكيلات العقود بالتحقق من المرشحين الثلاثة الأوائل (ضوابط (4) أحد عشر/4 و5)؛ تسجيل وتذكير فقط
  dissentNote?: string;               // أوجه الخلاف في الرأي بين أعضاء اللجنة (ضوابط (4) أحد عشر/6)؛ تُطبع في المحضر إن كُتبت، ولا تدخل حساباً
  // مسوغات اختيار اللجنة عطاءً غير الأوطأ (المادة (10)/أولاً/هـ)؛ تُطبع في التوصية ما دام صاحبها هو المختار
  awardJustification?: { bidderId: string; text: string };
  analyseSingleBid?: boolean;       // طلب اللجنة تحليل عطاء واحد في الإعلان الأول بكشف سعره (الأصل: لا يُكشف ولا يُحلَّل)؛ true أو غائب
  splitAllowed?: boolean;         // شروط المناقصة تجيز الإرساء على أكثر من متقدم أو تجزئة الكميات (15/رابعاً، الملحق 1/د)؛ عرض فقط، true أو غائب
  statusLog?: StatusEntry[];          // موقف الطلبية؛ الحالي هو آخر عنصر
  committeeChairman: string;          // رئيس لجنة التحليل
  committeeMembers: string[];         // أعضاء اللجنة
  currency: string;                   // العملة (د.ع / $ / ر.س ...)
  deviationThreshold: number;         // حد الفقرة المنحرفة (افتراضياً 20%)
  exclusionThreshold?: number;        // حد استبعاد العطاء بانحرافه الكلي؛ غائب = deviationThreshold (exclusionThresholdOf)
  thresholdBasis?: string;            // سند الحد المعتمد إن اختلف أحد الحدّين عن نص التعليمات (20%)
  recommendationEdit?: RecommendationEdit;
  technicalOpinion?: TechnicalOpinion;
  // أساس المفاضلة بين العطاءات المتساوية أو المتقاربة (ضوابط رقم (5)): سجل وطباعة فقط، لا يدخل حساباً ولا ترتيباً
  preferenceInitiatives?: PreferenceRecord[];
  activeBidderId: string;
  bidders: Bidder[];
  auditLogs: AuditLogEntry[];
  createdAt: string;
  updatedAt: string;
}
