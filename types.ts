
export const UserRole = {
  BOSS: 'boss',
  SUPERVISOR: 'supervisor',
  INTERN: 'intern',
  TRAINEE: 'trainee'
} as const;
export type UserRole = typeof UserRole[keyof typeof UserRole];

export interface PlatformPermissions {
  clientTasks?: boolean;
  clientData?: boolean;
  cash?: boolean;
  mail?: boolean;
  payroll?: boolean;
  manageTimesheets?: boolean;
  canDeleteRecords?: boolean;
}

export interface User {
  id: string;
  name: string;
  role: UserRole;
  avatar: string;
  shiftColorHue?: number;
  isActive?: boolean;
  permissions?: PlatformPermissions;
  googleUid?: string;
  googleEmail?: string;
  googleDisplayName?: string;
}

/** The only staff data available before signing in. */
export interface LoginProfile {
  id: string;
  name: string;
  avatar: string;
  isLinked: boolean;
}

export interface GoogleUserProfile {
  userId: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  permissions: PlatformPermissions;
  googleEmail?: string;
  googleDisplayName?: string;
  updatedAt: string;
}

export interface GoogleBindingRequest {
  id: string;
  profileId: string;
  profileName: string;
  googleUid: string;
  googleEmail: string;
  googleDisplayName?: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
}

export interface CalendarConnectionStatus {
  connected: boolean;
  calendarName?: string;
  googleEmail?: string;
  connectedAt?: string;
}

export type TaskStatusType = 'todo' | 'in_progress' | 'done';

export interface HistoryEntry {
  timestamp: string;
  userName: string;
  action: string;
  details?: string;
}

export interface ClientTask {
  id: string;
  clientId: string;
  clientName: string;
  workItem: string;
  status: TaskStatusType;
  note: string;
  assigneeId?: string;
  assigneeName?: string;
  year: string;
  completionDate?: string;
  completedAt?: string;
  completedById?: string;
  completedByName?: string;
  completedByRole?: UserRole;
  entrySource?: 'assigned' | 'self_reported';
  isNA?: boolean;
  isMisc?: boolean;
  lastUpdatedBy: string;
  lastUpdatedAt: string;
  category: string;
  history?: HistoryEntry[];
}

export type EventType = 'shift' | 'reminder';

export interface CalendarEvent {
    id: string;
    date: string;
    type: EventType;
    title: string;
    description?: string;
    ownerId: string;
    ownerName: string;
    creatorId: string;
    createdAt: string;
    googleEventId?: string;
    googleCalendarId?: string;
    googleSyncStatus?: 'synced' | 'pending' | 'not_connected' | 'error';
    googleSyncError?: string;
}

// ✨ 單筆工作紀錄的結構 (對應 8 個期間)
export interface WorkRecord {
    period: string;      // 期間 (例如：'1-2月', '扣繳申報')
    incharge: string;    // Incharge 簽章 (姓名 + 日期)
    cpa: string;         // 會計師 簽章 (姓名 + 日期)
}

// ✨ 單筆收費與收款紀錄的結構 (對應 7 期)
export interface PaymentRecord {
    period: number;           // 期別 (1 ~ 7)
    receiptDate: string;      // 開立日期 (例如：115.03.20)
    receiptNo: string;        // 收據號碼
    receiptAmount: string;    // 收據金額 (例如：30,000 - 3,000)
    approvedBy: string;       // 核准 簽章
    paymentDate: string;      // 送款日
    collectionAmount: string; // 收款金額 (例如：27,000)
    signedBy: string;         // 簽收 簽章
}

// 📂 客戶總資料結構
export interface Client {
    id: number;              // ⚠️ 修正為 number，配合 Date.now() 的格式
    code: string;            // 客戶編號
    name: string;            // 顯示用的簡稱
    
    year?: string;           // 記帳年度 (如: 114)
    workNo?: string;         // 記帳工作 (如: 114B044)
    fullName?: string;       // 公司全名
    taxId?: string;          // 統一編號
    taxFileNo?: string;      // 稅籍編號
    owner?: string;          // 負責人
    contact?: string;        // 聯絡人
    phone?: string;          // 聯絡電話
    fax?: string;            // 傳真
    email?: string;          // E-mail
    regAddress?: string;     // 登記地址
    contactAddress?: string; // 聯絡地址
    cpa?: string;            // 負責會計師
    period?: string;         // 委任期限
    feeMonthly?: string;     // 委任公費
    feeWithholding?: string; // 各類扣繳
    feeTax?: string;         // 結算申報
    fee22_1?: string;        // 22-1申報
    
    chkAccount?: boolean; 
    chkInvoice?: boolean; 
    chkVat?: boolean; 
    chkWithholding?: boolean; 
    chkHealth?: boolean; 
    boxReview?: boolean; 
    boxAudit?: boolean; 
    boxCpa?: boolean; 
    
    // ✨ 這次擴充的兩大陣列欄位
    workRecords?: WorkRecord[];
    paymentRecords?: PaymentRecord[];
}

export interface ClientProfile {
    clientId: string | number;
    specialNotes: string;
    accountingNotes: string;
    tags?: string[];
}

export interface Instruction {
    id: string;
    title: string;
    category: string;
    imageUrl: string;
    description: string;
}

export const TabCategory = {
  WORK_LIST: "工作清單",
  CALENDAR: "行事曆",
  ACCOUNTING: "帳務處理",
  TAX: "營業稅申報",
  INCOME_TAX: "所得扣繳",
  ANNUAL: "年度申報",
  SUBMISSION: "送件",
  CASH: "零用金/代墊款",
  STOCK: "股票進銷存",
  PAYROLL: "薪資計算"
} as const;
export type TabCategory = typeof TabCategory[keyof typeof TabCategory];

export interface CheckInRecord {
    id: string;
    userId: string;
    userName: string;
    date: string;       // 格式: YYYY-MM-DD
    startTime: string;  // 格式: HH:mm
    endTime?: string;   // 格式: HH:mm (上班時是空的)
    breakHours: number; // 午休扣除時數
    totalHours: number; // 最終計算工時
    paidAt?: string;    // 薪資結算時間；一旦寫入即視為不可再修改
    paidBy?: string;    // 結算人員姓名
    paidById?: string;  // 結算人員 ID
    manualEntryAt?: string;      // 主管或老闆補登時間
    manualEntryById?: string;    // 補登人員 ID
    manualEntryByName?: string;  // 補登人員姓名
    manualEntryReason?: string;  // 補登原因
    manualEntryNote?: string;    // 補登補充說明
}

export type MessageCategory = 'announcement' | 'bug' | 'chat';

export interface Message {
    id: string;
    content: string;
    category: MessageCategory;
    authorId: string;
    authorName: string;
    createdAt: string; // ISO 時間格式
}

// ✨ 新增：收發信件相關定義
export type MailCategory = 'aristo_out' | 'lawyer_out' | 'inbound'; // 碩業寄件 | 張律師寄件 | 收文

export interface MailRecord {
    id: string;
    date: string;          // 日期
    fileName: string;      // 文件名稱
    clientName: string;    // 客戶名稱 (寄件=請款對象, 收件=收件客戶)
    counterpart: string;   // 對方名稱 (寄件=收件者, 收件=寄件者)
    address?: string;      // 地址 (僅寄件需要)
    method: string;        // 送件方式 (普掛/快遞...)
    amount?: string;       // 金額 (僅寄件需要)
    trackingNumber?: string; // 單號
    category: MailCategory; // 分類
}

// ✨ 新增：零用金/代墊款相關定義
export type CashAccountType = 'shuoye' | 'yongye' | 'puhe' | 'client_advance';

export interface CashRecord {
    id: string;
    date: string;               // 日期 (YYYY-MM-DD)
    type: 'income' | 'expense'; // 收入 或 支出
    amount: number;             // 金額
    category: string;           // 代墊費用/會計科目 (如: 規費, 郵資, 零用金)
    description: string;        // 說明
    note?: string;              // 備註 (客戶代墊時自動生成 1,2,3... / 內部則為手動)
    
    // 連動相關欄位
    account: CashAccountType;   // 帳本歸屬；client_advance 僅列入客戶請款，不影響事務所金流
    clientId?: string;          // 若有值，代表是「客戶代墊款」 (連動關鍵)
    clientName?: string;        // 客戶名稱
    
    // 特殊欄位
    requestId?: string;         // 請款單編號 (客戶代墊用，做藍色分組)
    isReimbursed?: boolean;     // 是否已請款 (碩業用)
    voucherId?: string;         // 傳票號碼 (內部用)
}

// ==========================================
// ✨ 股票進銷存系統相關定義 (Stock Inventory)
// ==========================================

// 1. 紀錄有開通股票進銷存的客戶
export interface StockClientConfig {
    id: string;       // 通常可以直接用 clientId 作為文件 ID
    clientId: string; 
    createdAt: string;
}

// 2. 紀錄單一客戶追蹤的股票標的
export interface StockTarget {
    id: string;       // 系統生成的唯一碼
    clientId: string; // 屬於哪位客戶
    code: string;     // 股票代號 (如: 2330)
    name: string;     // 股票名稱 (如: 台積電)
    createdAt: string;
}

// 3. 股票交易明細與餘額 (涵蓋買入、賣出、FIFO)
export type StockTransactionType = 'buy' | 'sell';

export interface StockTransaction {
    id: string;
    stockTargetId: string; // 綁定在哪一檔股票下
    clientId: string;      // 綁定在哪位客戶下
    type: StockTransactionType;
    
    // 共通欄位
    date: string;          // 交易日期
    voucherNo: string;     // 傳票號碼
    units: number;         // 單位數 (股數)
    unitPrice: number;     // 單位成本/賣價
    fee: number;           // 手續費
    paymentDate: string;   // 扣款日/入款日
    
    // 【買入】專屬欄位
    buyAmount?: number;      // 金額 (單位數 * 單價)
    buyActualCost?: number;  // 實際成本 (金額 + 手續費)
    
    // 【賣出】專屬欄位
    sellAmount?: number;     // 賣價 (單位數 * 單價)
    sellTax?: number;        // 證交稅
    sellNetAmount?: number;  // 實際賣出淨額 (賣價 - 手續費 - 證交稅)
    matchedCost?: number;    // 金額帳列成本 (由系統 FIFO 抓取買入成本)
    realizedPnl?: number;    // 處分損益 (實際賣出淨額 - 金額帳列成本)
    
    // 備註與系統紀錄
    note?: string;
    createdAt: string;
}

// ==========================================
// ✨ 薪資計算系統相關定義 (Payroll System)
// ==========================================

export type EmploymentType = 'full_time' | 'part_time';

// ✨ 新增：員工詳細資料結構
export interface Employee {
    /** Confirmed employment periods; subsequent monthly saves are effective immediately. */
    payrollAdmissions?: string[];
    /** New or rehired periods requiring first enrollment, including backdated entries. */
    payrollEnrollmentRequired?: string[];
    id: string;
    clientId: string;        // 屬於哪位客戶
    temporaryPayrollHidden?: boolean;
    empNo: string;           // 序號(流水編號)
    employmentType: EmploymentType; // 職稱(正職或兼職)
    name: string;            // 姓名
    email: string;
    startDate: string;       // 到職日
    endDate: string;         // 離職日 (若無則為空字串)
    
    // 隱藏的詳細資訊
    idNumber: string;        // 身分證字號
    bankBranch: string;      // 銀行分行名稱
    bankAccount: string;     // 銀行戶頭代號
    address: string;         // 戶籍地址
    
    // 預設薪資設定
    defaultBaseSalary: number;    // 預設本薪
    defaultFoodAllowance: number; // 預設伙食費 (僅正職擁有)
    
    createdAt: string;
    insuranceBracket?: number; // 勞健保級距
    hasLaborIns?: boolean;     // 是否投保勞保
    hasHealthIns?: boolean;    // 是否投保健保
    employmentHistory?: EmploymentRecord[];   // ✨ 任職歷程陣列
    compensationHistory?: CompensationRecord[]; // ✨ 待遇歷程陣列
}

export interface EmploymentRecord {
  id: string;
  type: 'full_time' | 'part_time'; // 聘僱身分
  startDate: string;               // 入職日 (YYYY-MM-DD)
  endDate: string | null;          // 離職日，null 代表仍在職
}

export interface CompensationRecord {
  foodAllowance?: number; // 約定伙食費；舊資料缺少時須人工確認

  id: string;
  effectiveDate: string;      // 生效日期 (YYYY-MM-DD)
  baseSalary: number;         // 本薪 (或時薪)
  insuranceBracket: number;   // 勞健保投保級距
  hasLaborIns: boolean;       // 是否投保勞保
  hasHealthIns: boolean;      // 是否投保健保
}

// 1. 紀錄有開通薪資計算的客戶
export interface PayrollClientConfig {
    id: string;
    clientId: string; 
    createdAt: string;
}

// 2. 薪資發放明細紀錄
export interface PayrollRecord {
    id: string;
    clientId: string;       // 屬於哪位客戶
    yearMonth: string;      // 發放年月 (例如: "2026-03")
    employeeName: string;   // 員工姓名
    
    // 加項
    baseSalary: number;     // 本薪
    foodAllowance: number;  // 伙食津貼
    overtimePay: number;    // 加班費
    bonus: number;          // 獎金/其他加項
    
    // 減項
    leaveDays: number;      // 請假天數
    leaveDeduction: number; // 請假扣薪
    laborIns: number;       // 勞保代扣
    healthIns: number;      // 健保代扣
    
    // 雇主負擔 (可能用來產出雇主報表，不扣員工薪水)
    employerPension: number;// 勞退 6%
    
    // 結算
    netPay: number;         // 實發薪資
    
    note?: string;          // 備註
    createdAt: string;
}

// ✨ 新增：每月薪資結算紀錄
export interface MonthlySalaryRecord {
    id: string;
    clientId: string;
    employeeId: string;
    month: string; // 例如: '2026-03'
    temporaryPayrollHidden?: boolean;
    legacySeptemberRevision?: number;
    legacySeptemberMailId?: string;
    
    // 出勤變數
    workHours: number; lateHours: number; sickLeave: number; personalLeave: number;
    annualLeave: number; holidayOt: number; normalOt: number;
    // 應加
    baseSalary: number; fullAttendance: number; positionAllowance: number; performanceBonus: number; taxableOt: number;
    // 應扣
    leaveDeduction: number; dailyShortage: number; lateDeduction: number; pensionSelf: number;
    // 免稅
    foodAllowance: number; taxFreeOt: number;
    // 代扣
    laborIns: number; healthIns: number; incomeTax: number; advancePay: number;
    
    updatedAt: string;
    isEmailSent?: boolean;
}
