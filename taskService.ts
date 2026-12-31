import { httpsCallable } from 'firebase/functions';
import { functions as payrollFunctions } from './firebase';
import { TabCategory } from './types';
import type {
  ClientTask, TaskStatusType, HistoryEntry, ClientProfile, User, CalendarEvent, Client,
  CheckInRecord, Message, MailRecord, CashRecord, Instruction, LoginProfile, GoogleUserProfile
} from './types';
import { DEFAULT_YEAR, USERS as DEFAULT_USERS } from './constants';
import { StockClientConfig, StockTarget, StockTransaction } from './types';
import { assignUniqueInternShiftColors } from './shiftColors';

import { db } from './firebase'; 
import { collection, getDocs, doc, setDoc, updateDoc, deleteDoc, deleteField, getDoc, onSnapshot, query, where, orderBy, limit, runTransaction, writeBatch } from "firebase/firestore";
import type { DocumentData, QueryConstraint, QueryDocumentSnapshot, Unsubscribe } from "firebase/firestore";

const LOGIN_PROFILES_STORAGE_KEY = 'shuoye_login_profiles_v1';
// Earlier versions kept the full staff list, including Gmail addresses, on every computer.
const LEGACY_USERS_STORAGE_KEY = 'shuoye_users_v1';

type RealtimeErrorHandler = (error: Error) => void;

const subscribeCollection = <T>(
    collectionName: string,
    mapDocument: (document: QueryDocumentSnapshot<DocumentData, DocumentData>) => T,
    onChanged: (items: T[]) => void,
    onError: RealtimeErrorHandler,
    constraints: QueryConstraint[] = []
): Unsubscribe => onSnapshot(
    query(collection(db, collectionName), ...constraints),
    snapshot => onChanged(snapshot.docs.map(mapDocument)),
    onError
);

const sortClients = (clients: Client[]): Client[] => clients.sort((a, b) => {
    const codeA = a.code || '';
    const codeB = b.code || '';
    return codeA.localeCompare(codeB, 'zh-Hant', { numeric: true });
});

const mergeUsersWithDefaults = (sourceUsers: User[]): User[] => {
    const defaultUsers = DEFAULT_USERS.map(defaultUser => {
        const sourceUser = sourceUsers.find(user => String(user.id) === String(defaultUser.id));
        return sourceUser
            ? { ...defaultUser, ...sourceUser, id: defaultUser.id, role: defaultUser.role }
            : defaultUser;
    });
    const additionalUsers = sourceUsers
        .filter(user => !DEFAULT_USERS.some(defaultUser => String(defaultUser.id) === String(user.id)))
        .sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));

    return assignUniqueInternShiftColors([...defaultUsers, ...additionalUsers]);
};

const toLoginProfile = (id: string, data: DocumentData): LoginProfile => ({
    id: String(id),
    name: String(data.name || ''),
    avatar: String(data.avatar || ''),
    isLinked: data.isLinked === true
});

const sortLoginProfiles = (profiles: LoginProfile[]): LoginProfile[] => {
    const defaultOrder = (id: string) => {
        const index = DEFAULT_USERS.findIndex(user => String(user.id) === id);
        return index === -1 ? DEFAULT_USERS.length : index;
    };
    return [...profiles].sort((a, b) =>
        defaultOrder(a.id) - defaultOrder(b.id) || a.id.localeCompare(b.id, undefined, { numeric: true }));
};

const getMatrixTaskId = (clientId: string | number, year: string, category: string, workItem: string): string =>
    ['matrix', clientId, year, category, workItem]
        .map(value => encodeURIComponent(String(value)))
        .join('__');

const normalizeTask = (id: string, task: DocumentData): ClientTask => {
    let category = String(task.category || '').trim();

    if (['入帳', '記帳', '帳務', '帳務處理', 'accounting'].includes(category) || category === TabCategory.ACCOUNTING) {
        category = TabCategory.ACCOUNTING;
    } else if (['營業稅', '營業稅申報', '營業稅整理', 'vat'].includes(category) || category === TabCategory.TAX) {
        category = TabCategory.TAX;
    } else if (['所得/扣繳', '各類扣繳', '扣繳', '扣繳申報', '所得扣繳', 'income_tax'].includes(category) || category === TabCategory.INCOME_TAX) {
        category = TabCategory.INCOME_TAX;
    } else if (['結算', '營所稅', '結算申報', '年度申報', 'corporate_tax'].includes(category) || category === TabCategory.ANNUAL) {
        category = TabCategory.ANNUAL;
    }

    let status = task.status || 'todo';
    if (status === 'completed') status = 'done';
    if (status === 'pending') status = 'todo';

    return {
        ...task,
        id: String(id),
        clientId: String(task.clientId || ''),
        year: String(task.year || DEFAULT_YEAR),
        status: status as TaskStatusType,
        workItem: String(task.workItem || ''),
        category,
        isNA: Boolean(task.isNA),
        isMisc: Boolean(task.isMisc),
        assigneeId: String(task.assigneeId || ''),
        assigneeName: String(task.assigneeName || ''),
        completionDate: String(task.completionDate || ''),
        history: task.history || []
    } as ClientTask;
};

// Keep the request identity across uncertain network outcomes; never persist employee data locally.
let pendingEmployeeWrite: {signature:string;operationId:string} | undefined;
const savePayrollEmployee = async (employee: import('./types').Employee, expected: import('./types').Employee | null) => {
  const body = JSON.parse(JSON.stringify({action:'saveEmployee',clientId:employee.clientId,employee,expected}));
  const signature = JSON.stringify(body);
  if (!pendingEmployeeWrite || pendingEmployeeWrite.signature !== signature) pendingEmployeeWrite = {signature,operationId:crypto.randomUUID()};
  await httpsCallable(payrollFunctions, 'payrollCommand')({...body,operationId:pendingEmployeeWrite.operationId});
  pendingEmployeeWrite = undefined;
};

export const TaskService = {
  // ==========================================
  // 🚀 系統連線狀態 (Firebase 永遠在線，直接回傳 true)
  // ==========================================
  isUsingLocalStorage(): boolean {
    return false; // 告訴系統我們不再使用 LocalStorage
  },

  async connectDatabase(): Promise<boolean> {
    return true; // 假裝連接成功，不再跳出要求選擇檔案的視窗
  },

  async restoreConnection(triggerPrompt: boolean = false): Promise<'connected' | 'permission_needed' | 'failed'> {
    return 'connected'; // 永遠告訴 UI「已連線」，讓使用者可以直接登入
  },

  isConnected(): boolean { 
    return true; 
  },

  // ==========================================
  // 👤 使用者名單與頭貼管理 (混合雲端同步版)
  // ==========================================
  // 登入畫面用的公開名單：先讀本機快取，確保秒開不白屏
  getLoginProfiles(): LoginProfile[] {
      try {
          localStorage.removeItem(LEGACY_USERS_STORAGE_KEY);
          const cached = JSON.parse(localStorage.getItem(LOGIN_PROFILES_STORAGE_KEY) || 'null');
          if (Array.isArray(cached) && cached.length > 0) return cached.map(item => toLoginProfile(item.id, item));
      } catch (error) {
          console.error('Login profile cache is unavailable:', error);
      }
      return DEFAULT_USERS.map(user => toLoginProfile(user.id, user));
  },

  subscribeLoginProfiles(onChanged: (items: LoginProfile[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("loginProfiles", d => toLoginProfile(d.id, d.data()), items => {
          // An empty list means it is offline or not built yet; keep showing the previous names.
          if (items.length === 0) return;
          const profiles = sortLoginProfiles(items);
          onChanged(profiles);
          try {
              localStorage.setItem(LOGIN_PROFILES_STORAGE_KEY, JSON.stringify(profiles));
          } catch (error) {
              console.error('Login profile cache could not be saved:', error);
          }
      }, onError);
  },

  // confirmed is false when "missing" only means the server has not been reached yet.
  subscribeOwnGoogleProfile(
      googleUid: string,
      onChanged: (profile: GoogleUserProfile | null, confirmed: boolean) => void,
      onError: RealtimeErrorHandler
  ): Unsubscribe {
      return onSnapshot(doc(db, "googleUserProfiles", googleUid), snapshot => {
          onChanged(snapshot.exists() ? snapshot.data() as GoogleUserProfile : null, !snapshot.metadata.fromCache);
      }, onError);
  },

  async updateUserPermission(userId: string, permission: keyof import('./types').PlatformPermissions, enabled: boolean): Promise<void> {
      await updateDoc(doc(db, "users", String(userId)), { [`permissions.${permission}`]: enabled });
  },

  async updateUserAvatar(userId: string, avatar: string): Promise<void> {
      await updateDoc(doc(db, "users", String(userId)), { avatar });
  },

  async updateUserActive(userId: string, isActive: boolean): Promise<void> {
      await updateDoc(doc(db, "users", String(userId)), { isActive });
  },

  async saveUsers(users: User[]): Promise<void> {
      // Legacy list callers only create missing users; existing fields use dedicated update methods.
      for (const user of mergeUsersWithDefaults(users)) {
          const ref = doc(db, "users", String(user.id));
          await runTransaction(db, async transaction => {
              const snapshot = await transaction.get(ref);
              const { permissions, googleUid, googleEmail, googleDisplayName, ...profile } = user;
              if (!snapshot.exists()) transaction.set(ref, profile);
          });
      }
  },

  // ==========================================
  // ☁️ Firebase 雲端版：工作任務 API (Tasks)
  // ==========================================

  async fetchTasks(): Promise<ClientTask[]> {
      const snapshot = await getDocs(collection(db, "tasks"));
      return snapshot.docs.map(d => normalizeTask(d.id, d.data()));
  },

  subscribeTasks(
      onTasksChanged: (tasks: ClientTask[]) => void,
      onError: RealtimeErrorHandler
  ): Unsubscribe {
      return subscribeCollection("tasks", d => normalizeTask(d.id, d.data()), onTasksChanged, onError);
  },

  subscribeTasksForYear(year: string, onChanged: (items: ClientTask[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("tasks", d => normalizeTask(d.id, d.data()), onChanged, onError, [where("year", "==", year)]);
  },

  subscribeUsers(onChanged: (items: User[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection(
          "users",
          d => ({ ...d.data(), id: d.id } as User),
          cloudUsers => {
              const finalUsers = mergeUsersWithDefaults(cloudUsers);
              onChanged(finalUsers);

              const cloudUsersById = new Map(cloudUsers.map(user => [String(user.id), user]));
              const usersNeedingColorSync = finalUsers.filter(user => {
                  const cloudUser = cloudUsersById.get(String(user.id));
                  return !cloudUser
                      || cloudUser.role !== user.role
                      || cloudUser.shiftColorHue !== user.shiftColorHue;
              });
              if (usersNeedingColorSync.length > 0) {
                  void Promise.all(usersNeedingColorSync.map(user =>
                      runTransaction(db, async transaction => {
                          const ref = doc(db, "users", String(user.id));
                          const latest = await transaction.get(ref);
                          if (!latest.exists()) return;
                          const patch: Partial<User> = {};
                          if (latest.data().role !== user.role) patch.role = user.role;
                          if (user.shiftColorHue !== undefined && latest.data().shiftColorHue !== user.shiftColorHue) {
                              patch.shiftColorHue = user.shiftColorHue;
                          }
                          if (Object.keys(patch).length) transaction.update(ref, patch);
                      })
                  )).catch(onError);
              }
          },
          onError
      );
  },

  subscribeEvents(onChanged: (items: CalendarEvent[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("events", d => ({ id: d.id, ...d.data() } as CalendarEvent), onChanged, onError);
  },

  subscribeEventsForRange(startDate: string, endDate: string, onChanged: (items: CalendarEvent[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("events", d => ({ id: d.id, ...d.data() } as CalendarEvent), onChanged, onError, [
          where("date", ">=", startDate),
          where("date", "<=", endDate)
      ]);
  },

  subscribeClients(onChanged: (items: Client[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("clients", d => ({ ...d.data(), id: d.id } as Client), items => onChanged(sortClients(items)), onError);
  },

  subscribeClientProfile(clientId: string | number, onChanged: (profile: ClientProfile) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return onSnapshot(
          doc(db, "clientProfiles", String(clientId)),
          snapshot => onChanged(snapshot.exists()
              ? snapshot.data() as ClientProfile
              : { clientId, specialNotes: "", accountingNotes: "", tags: [] }),
          onError
      );
  },

  subscribeCheckIns(onChanged: (items: CheckInRecord[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("checkIns", d => ({ id: d.id, ...d.data() } as CheckInRecord), onChanged, onError);
  },

  subscribeCheckInsForMonth(month: string, onChanged: (items: CheckInRecord[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("checkIns", d => ({ id: d.id, ...d.data() } as CheckInRecord), onChanged, onError, [
          where("date", ">=", `${month}-01`),
          where("date", "<=", `${month}-31`)
      ]);
  },

  subscribeCheckInsForUser(userId: string, onChanged: (items: CheckInRecord[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("checkIns", d => ({ id: d.id, ...d.data() } as CheckInRecord), onChanged, onError, [
          where("userId", "==", String(userId))
      ]);
  },

  subscribeMessages(onChanged: (items: Message[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("messages", d => ({ id: d.id, ...d.data() } as Message), onChanged, onError);
  },

  subscribeLatestMessages(maxItems: number, onChanged: (items: Message[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("messages", d => ({ id: d.id, ...d.data() } as Message), onChanged, onError, [
          orderBy("createdAt", "desc"),
          limit(maxItems)
      ]);
  },

  subscribeMailRecords(onChanged: (items: MailRecord[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("mailRecords", d => ({ id: d.id, ...d.data() } as MailRecord), onChanged, onError);
  },

  subscribeCashRecords(onChanged: (items: CashRecord[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("cashRecords", d => ({ id: d.id, ...d.data() } as CashRecord), onChanged, onError);
  },

  subscribeInstructions(onChanged: (items: Instruction[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("instructions", d => ({ id: d.id, ...d.data() } as Instruction), onChanged, onError);
  },

  subscribeStockClients(onChanged: (items: StockClientConfig[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("stockClients", d => ({ id: d.id, ...d.data() } as StockClientConfig), onChanged, onError);
  },

  subscribeStockTargets(onChanged: (items: StockTarget[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("stockTargets", d => ({ id: d.id, ...d.data() } as StockTarget), onChanged, onError);
  },

  subscribeStockTransactions(onChanged: (items: StockTransaction[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("stockTransactions", d => ({ id: d.id, ...d.data() } as StockTransaction), onChanged, onError);
  },

  subscribePayrollClients(onChanged: (items: import('./types').PayrollClientConfig[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("payrollClients", d => ({ ...d.data(), clientId: d.id } as import('./types').PayrollClientConfig), onChanged, onError);
  },

  subscribePayrollRecords(onChanged: (items: import('./types').PayrollRecord[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("payrollRecords", d => ({ id: d.id, ...d.data() } as import('./types').PayrollRecord), onChanged, onError);
  },

  subscribeEmployees(onChanged: (items: import('./types').Employee[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("employees", d => ({ id: d.id, ...d.data() } as import('./types').Employee), onChanged, onError);
  },

  subscribeMonthlySalaries(onChanged: (items: import('./types').MonthlySalaryRecord[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("monthlySalaries", d => ({ id: d.id, ...d.data() } as import('./types').MonthlySalaryRecord), onChanged, onError);
  },

  subscribeMonthlySalariesForClient(clientId: string, onChanged: (items: import('./types').MonthlySalaryRecord[]) => void, onError: RealtimeErrorHandler): Unsubscribe {
      return subscribeCollection("monthlySalaries", d => ({ id: d.id, ...d.data() } as import('./types').MonthlySalaryRecord), onChanged, onError, [
          where("clientId", "==", clientId)
      ]);
  },
  
  async addTask(task: ClientTask): Promise<void> {
      const { id, ...data } = task; // 把本機的隨機 id 抽掉，準備存入 Firebase
      
      const historyEntry: HistoryEntry = {
          timestamp: new Date().toISOString(),
          userName: task.lastUpdatedBy,
          action: task.isMisc ? "初始派案 (臨時)" : "初始派案",
          details: task.isNA ? "標記為 N/A" : `指派給: ${task.assigneeName || '無'}`
      };

      // ✨ 直接寫入雲端 (使用自訂 ID 確保未來關聯性不變)
      await setDoc(doc(db, "tasks", String(id)), {
          ...data,
          history: [historyEntry]
      });
      
  },

  getMatrixTaskId,

  async saveMatrixTask(task: ClientTask, createOnly: boolean): Promise<void> {
      const taskRef = doc(db, "tasks", String(task.id));

      await runTransaction(db, async transaction => {
          const snapshot = await transaction.get(taskRef);
          if (createOnly && snapshot.exists()) {
              throw new Error('TASK_ALREADY_EXISTS');
          }

          const existing = snapshot.exists() ? snapshot.data() as ClientTask : undefined;
          const isReassignment = Boolean(
              existing?.assigneeId
              && String(existing.assigneeId) !== String(task.assigneeId)
          );
          const historyEntry: HistoryEntry = {
              timestamp: new Date().toISOString(),
              userName: task.lastUpdatedBy,
              action: task.isNA ? "標記為 N/A" : isReassignment ? "變更負責人" : "指派工作",
              ...(!task.isNA ? {
                  details: isReassignment
                      ? `${existing?.assigneeName || '無'} -> ${task.assigneeName || '無'}`
                      : `指派給: ${task.assigneeName || '無'}`
              } : {})
          };

          const { id, ...data } = task;
          transaction.set(taskRef, {
              ...data,
              entrySource: task.entrySource || 'assigned',
              history: [historyEntry, ...(existing?.history || task.history || [])].slice(0, 20)
          });
      });
  },

  async completeMatrixTaskForSelf(task: ClientTask, user: User): Promise<void> {
      const taskRef = doc(db, "tasks", String(task.id));

      await runTransaction(db, async transaction => {
          const snapshot = await transaction.get(taskRef);
          const existing = snapshot.exists() ? snapshot.data() as ClientTask : undefined;

          if (existing?.isNA || existing?.status === 'done') {
              throw new Error('TASK_ALREADY_COMPLETED');
          }
          if (existing?.assigneeId && String(existing.assigneeId) !== String(user.id)) {
              throw new Error('TASK_ASSIGNED_TO_OTHER');
          }

          const now = new Date().toISOString();
          const historyEntry: HistoryEntry = {
              timestamp: now,
              userName: user.name,
              action: "由本人自行登記完成",
              ...(task.completionDate ? { details: `完成日期: ${task.completionDate}` } : {})
          };
          const { id, ...data } = task;

          transaction.set(taskRef, {
              ...data,
              status: 'done',
              isNA: false,
              assigneeId: user.id,
              assigneeName: user.name,
              completedAt: now,
              completedById: user.id,
              completedByName: user.name,
              completedByRole: user.role,
              entrySource: 'self_reported',
              lastUpdatedBy: user.name,
              lastUpdatedAt: now,
              history: [historyEntry, ...(existing?.history || task.history || [])].slice(0, 20)
          }, { merge: snapshot.exists() });
      });
  },

  async completeMatrixTaskForSupervisor(task: ClientTask, supervisor: User): Promise<void> {
      const taskRef = doc(db, "tasks", String(task.id));

      await runTransaction(db, async transaction => {
          const snapshot = await transaction.get(taskRef);
          const existing = snapshot.exists() ? snapshot.data() as ClientTask : undefined;
          const now = new Date().toISOString();
          const historyEntry: HistoryEntry = {
              timestamp: now,
              userName: supervisor.name,
              action: "主管標記完成",
              details: `負責人: ${task.assigneeName || '無'}；完成日期: ${task.completionDate || '未設定'}`
          };
          const { id, ...data } = task;

          transaction.set(taskRef, {
              ...data,
              status: 'done',
              isNA: false,
              completedAt: now,
              completedById: supervisor.id,
              completedByName: supervisor.name,
              completedByRole: supervisor.role,
              entrySource: 'assigned',
              lastUpdatedBy: supervisor.name,
              lastUpdatedAt: now,
              history: [historyEntry, ...(existing?.history || task.history || [])].slice(0, 20)
          });
      });
  },

  async deleteTask(taskId: string): Promise<void> {
      // ✨ 雲端刪除指令：直接指定 ID 刪除，不影響其他任務！
      await deleteDoc(doc(db, "tasks", String(taskId)));
  },

  async updateTaskStatus(taskId: string, status: TaskStatusType, user: User, completionDate?: string): Promise<void> {
      const ref = doc(db, "tasks", String(taskId));
      const docSnap = await getDoc(ref);
      
      if (docSnap.exists()) {
          const taskData = docSnap.data() as ClientTask;
          const historyEntry: HistoryEntry = {
              timestamp: new Date().toISOString(),
              userName: user.name,
              action: `更改狀態至 ${status}`,
              ...(completionDate ? { details: `完成日期: ${completionDate}` } : {})
          };
          
          // ✨ 雲端局部更新：merge: true 代表只更新有變動的欄位，超級省流量！
          await setDoc(ref, {
              status: status,
              completionDate: completionDate !== undefined ? completionDate : taskData.completionDate,
              completedAt: status === 'done' ? new Date().toISOString() : deleteField(),
              completedById: status === 'done' ? taskData.completedById || user.id : deleteField(),
              completedByName: status === 'done' ? taskData.completedByName || user.name : deleteField(),
              completedByRole: status === 'done' ? taskData.completedByRole || user.role : deleteField(),
              lastUpdatedBy: user.name,
              lastUpdatedAt: new Date().toISOString(),
              history: [historyEntry, ...(taskData.history || [])].slice(0, 20)
          }, { merge: true });
      }
  },

  async updateTaskCompletionDetails(
      taskId: string,
      completionDate: string,
      completedAt: string,
      assigneeId: string,
      assigneeName: string,
      user: string
  ): Promise<void> {
      const ref = doc(db, "tasks", String(taskId));
      const docSnap = await getDoc(ref);

      if (!docSnap.exists()) {
          throw new Error('TASK_NOT_FOUND');
      }

      const taskData = docSnap.data() as ClientTask;
      if (taskData.status !== 'done' || taskData.isNA) {
          throw new Error('TASK_NOT_COMPLETED');
      }

      const changes: string[] = [];
      if (taskData.completionDate !== completionDate) {
          changes.push(`完成日期: ${taskData.completionDate || '未設定'} -> ${completionDate}`);
      }
      if (String(taskData.assigneeId || '') !== String(assigneeId)) {
          changes.push(`負責人: ${taskData.assigneeName || '無'} -> ${assigneeName || '無'}`);
      }
      if (changes.length === 0) return;

      const historyEntry: HistoryEntry = {
          timestamp: new Date().toISOString(),
          userName: user,
          action: changes.length > 1 ? "修改完成資訊" : changes[0].startsWith('完成日期') ? "修改完成日期" : "變更負責人",
          details: changes.join('；')
      };

      await setDoc(ref, {
          completionDate,
          completedAt,
          assigneeId,
          assigneeName,
          lastUpdatedBy: user,
          lastUpdatedAt: new Date().toISOString(),
          history: [historyEntry, ...(taskData.history || [])].slice(0, 20)
      }, { merge: true });
  },

  async updateTaskNote(taskId: string, note: string, user: string): Promise<void> {
      const ref = doc(db, "tasks", String(taskId));
      const docSnap = await getDoc(ref);
      
      if (docSnap.exists()) {
          const taskData = docSnap.data() as ClientTask;
          const historyEntry: HistoryEntry = {
              timestamp: new Date().toISOString(),
              userName: user,
              action: "更新備註",
              details: note.substring(0, 20) + (note.length > 20 ? "..." : "")
          };
          
          await setDoc(ref, {
              note: note,
              lastUpdatedBy: user,
              lastUpdatedAt: new Date().toISOString(),
              history: [historyEntry, ...(taskData.history || [])].slice(0, 20)
          }, { merge: true });
      }
  },
  // ==========================================

  // ==========================================
  // ☁️ Firebase 雲端版：行事曆/排班 API (Events)
  // ==========================================

  async fetchEvents(): Promise<CalendarEvent[]> {
      // 1. 去 Firebase 找 "events" 這個抽屜
      const snapshot = await getDocs(collection(db, "events"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as CalendarEvent));
  },

  async addEvent(event: CalendarEvent): Promise<void> {
      const { id, ...data } = event;
      
      // 2. 寫入單筆行事曆事件
      await setDoc(doc(db, "events", String(id)), data);
  },

  async updateEvent(updatedEvent: CalendarEvent): Promise<void> {
      const { id, ...data } = updatedEvent;
      
      // 3. 雲端局部更新事件 (例如把請假改成排班，或修改備註)
      await setDoc(doc(db, "events", String(id)), data, { merge: true });
  },

  async deleteEvent(eventId: string): Promise<void> {
      // 4. 精準刪除單一事件
      await deleteDoc(doc(db, "events", String(eventId)));
  },


  // ==========================================
  // ☁️ Firebase 雲端版：客戶資料 (Clients & Profiles)
  // ==========================================
  async fetchClients(): Promise<Client[]> {
      const snapshot = await getDocs(collection(db, "clients"));
      const clients = snapshot.docs.map(d => ({ ...d.data(), id: d.id } as Client));
      return sortClients(clients);
  },

  async saveClients(clients: Client[]): Promise<void> {
      // 批次寫入客戶資料
      for (const client of clients) {
          await setDoc(doc(db, "clients", String(client.id)), client);
      }
  },

  // ✨ 補上遺漏的刪除客戶雲端指令
  async deleteClient(clientId: string | number): Promise<Client[]> {
      // 1. 刪除客戶主檔
      await deleteDoc(doc(db, "clients", String(clientId)));
      
      // 2. (順手清理) 把該客戶的專屬備註設定檔也一併刪除，保持雲端資料庫乾淨
      await deleteDoc(doc(db, "clientProfiles", String(clientId)));
      
      return this.fetchClients();
  },

  async getClientProfile(clientId: string | number): Promise<ClientProfile> {
      // 去 Firebase 拿這家客戶的專屬備註抽屜
      const docSnap = await getDoc(doc(db, "clientProfiles", String(clientId)));
      if (docSnap.exists()) {
          return docSnap.data() as ClientProfile;
      }
      return { clientId, specialNotes: "", accountingNotes: "", tags: [] };
  },

  async saveClientProfile(profile: ClientProfile): Promise<void> {
      await setDoc(doc(db, "clientProfiles", String(profile.clientId)), profile, { merge: true });
  },

  // ==========================================
  // ☁️ Firebase 雲端版：打卡系統 (CheckIns)
  // ==========================================
  async fetchCheckIns(): Promise<CheckInRecord[]> {
      const snapshot = await getDocs(collection(db, "checkIns"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as CheckInRecord));
  },

  async addCheckIn(record: CheckInRecord): Promise<void> {
      await setDoc(doc(db, "checkIns", String(record.id)), record);
  },

  async hasCheckInForUserOnDate(userId: string, date: string): Promise<boolean> {
      const snapshot = await getDocs(query(
          collection(db, "checkIns"),
          where("userId", "==", userId),
          where("date", "==", date),
          limit(1)
      ));
      return !snapshot.empty;
  },

  async updateCheckIn(updatedRecord: CheckInRecord): Promise<void> {
      await setDoc(doc(db, "checkIns", String(updatedRecord.id)), updatedRecord, { merge: true });
  },

  async markCheckInPaid(record: CheckInRecord, user: User): Promise<void> {
      await setDoc(doc(db, "checkIns", String(record.id)), {
          paidAt: new Date().toISOString(),
          paidBy: user.name,
          paidById: user.id,
      }, { merge: true });
  },

  async deleteCheckIn(recordId: string): Promise<void> {
      await deleteDoc(doc(db, "checkIns", String(recordId)));
  },

  // ==========================================
  // ☁️ Firebase 雲端版：留言板 (Messages)
  // ==========================================
  async fetchMessages(): Promise<Message[]> {
      const snapshot = await getDocs(collection(db, "messages"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Message));
  },

  async addMessage(msg: Message): Promise<void> {
      await setDoc(doc(db, "messages", String(msg.id)), msg);
  },

  async deleteMessage(msgId: string): Promise<void> {
      await deleteDoc(doc(db, "messages", String(msgId)));
  },

  // ==========================================
  // ☁️ Firebase 雲端版：收發信件 (MailRecords)
  // ==========================================
  async fetchMailRecords(): Promise<MailRecord[]> {
      const snapshot = await getDocs(collection(db, "mailRecords"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as MailRecord));
  },

  async addMailRecord(record: MailRecord): Promise<void> {
      await setDoc(doc(db, "mailRecords", String(record.id)), record);
  },

  async addMailRecordsBatch(records: MailRecord[]): Promise<void> {
      for (const record of records) {
          await setDoc(doc(db, "mailRecords", String(record.id)), record);
      }
  },

  async updateMailRecord(updated: MailRecord): Promise<void> {
      await setDoc(doc(db, "mailRecords", String(updated.id)), updated, { merge: true });
  },

  async deleteMailRecord(id: string): Promise<void> {
      await deleteDoc(doc(db, "mailRecords", String(id)));
  },

  // ==========================================
  // ☁️ Firebase 雲端版：零用金 (CashRecords)
  // ==========================================
  async fetchCashRecords(): Promise<CashRecord[]> {
      const snapshot = await getDocs(collection(db, "cashRecords"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as CashRecord));
  },

  async addCashRecord(record: CashRecord): Promise<void> {
      const clean = Object.fromEntries(Object.entries(record).filter(([, v]) => v !== undefined));
      await setDoc(doc(db, "cashRecords", String(record.id)), clean);
  },

  async updateCashRecord(updated: CashRecord): Promise<void> {
      const clean = Object.fromEntries(Object.entries(updated).filter(([, v]) => v !== undefined));
      await setDoc(doc(db, "cashRecords", String(updated.id)), clean, { merge: true });
  },

  async unlinkCashRecordFromClient(id: string): Promise<void> {
      await setDoc(doc(db, "cashRecords", String(id)), {
          clientId: deleteField()
      }, { merge: true });
  },

  async unlinkCashRecordsFromClients(ids: string[]): Promise<void> {
      const uniqueIds = Array.from(new Set(ids.map(String)));
      for (let start = 0; start < uniqueIds.length; start += 450) {
          const batch = writeBatch(db);
          uniqueIds.slice(start, start + 450).forEach(id => {
              batch.update(doc(db, "cashRecords", id), { clientId: deleteField() });
          });
          await batch.commit();
      }
  },

  async deleteCashRecord(id: string): Promise<void> {
      await deleteDoc(doc(db, "cashRecords", String(id)));
  },

// ==========================================
  // ☁️ Firebase 雲端版：作業指導書 (Instructions)
  // ==========================================
  async fetchInstructions(): Promise<Instruction[]> {
      const snapshot = await getDocs(collection(db, "instructions"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Instruction));
  },

  async addInstruction(instruction: Instruction): Promise<void> {
      await setDoc(doc(db, "instructions", String(instruction.id)), instruction);
  },

  async updateInstruction(updated: Instruction): Promise<void> {
      await setDoc(doc(db, "instructions", String(updated.id)), updated, { merge: true });
  },

  async deleteInstruction(id: string): Promise<void> {
      await deleteDoc(doc(db, "instructions", String(id)));
  },

  // ==========================================
  // ☁️ Firebase 雲端版：股票進銷存系統 (Stock Inventory)
  // ==========================================
  async fetchStockClients(): Promise<StockClientConfig[]> {
      const snapshot = await getDocs(collection(db, "stockClients"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as StockClientConfig));
  },

  async addStockClient(config: StockClientConfig): Promise<void> {
      await setDoc(doc(db, "stockClients", String(config.id)), config);
  },

  async deleteStockClient(id: string): Promise<void> {
      await deleteDoc(doc(db, "stockClients", String(id)));
  },

  async fetchStockTargets(): Promise<StockTarget[]> {
      const snapshot = await getDocs(collection(db, "stockTargets"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as StockTarget));
  },

  async addStockTarget(target: StockTarget): Promise<void> {
      await setDoc(doc(db, "stockTargets", String(target.id)), target);
  },

  async deleteStockTarget(id: string): Promise<void> {
      await deleteDoc(doc(db, "stockTargets", String(id)));
  },
    
  async fetchStockTransactions(): Promise<StockTransaction[]> {
      const snapshot = await getDocs(collection(db, "stockTransactions"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as StockTransaction));
  },

  async addStockTransaction(tx: StockTransaction): Promise<void> {
      await setDoc(doc(db, "stockTransactions", String(tx.id)), tx);
  },

  async updateStockTransaction(updatedTx: StockTransaction): Promise<void> {
      await setDoc(doc(db, "stockTransactions", String(updatedTx.id)), updatedTx, { merge: true });
  },

  async deleteStockTransaction(id: string): Promise<void> {
      await deleteDoc(doc(db, "stockTransactions", String(id)));
  },

  // ==========================================
  // ☁️ Firebase 雲端版：薪資計算系統 (Payroll) & 員工名單
  // ==========================================
  async fetchPayrollClients(): Promise<import('./types').PayrollClientConfig[]> {
      const snapshot = await getDocs(collection(db, "payrollClients"));
      // 注意：PayrollClientConfig 是用 clientId 當主鍵
      return snapshot.docs.map(d => ({ ...d.data(), clientId: d.id } as import('./types').PayrollClientConfig));
  },
    
  async savePayrollClients(payrollClients: import('./types').PayrollClientConfig[]): Promise<void> {
      for (const client of payrollClients) {
          await setDoc(doc(db, "payrollClients", String(client.clientId)), client);
      }
  },
    
  async addPayrollClient(client: import('./types').PayrollClientConfig): Promise<void> {
      await setDoc(doc(db, "payrollClients", String(client.clientId)), client);
  },
    
  async deletePayrollClient(clientId: string): Promise<void> {
      await deleteDoc(doc(db, "payrollClients", String(clientId)));
  },

  async fetchPayrollRecords(): Promise<import('./types').PayrollRecord[]> {
      const snapshot = await getDocs(collection(db, "payrollRecords"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as import('./types').PayrollRecord));
  },
    
  async savePayrollRecords(payrollRecords: import('./types').PayrollRecord[]): Promise<void> {
      for (const record of payrollRecords) {
          await setDoc(doc(db, "payrollRecords", String(record.id)), record);
      }
  },

  // ✨ 員工名單 API (Employee)
  async fetchEmployees(): Promise<import('./types').Employee[]> {
      const snapshot = await getDocs(collection(db, "employees"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as import('./types').Employee));
  },

  async saveEmployees(employees: import('./types').Employee[]): Promise<void> {
      throw new Error('批次覆寫員工已停用，請逐位確認後儲存');
  },
  async addEmployee(employee: import('./types').Employee): Promise<void> {
      await savePayrollEmployee(employee, null);
  },
  async updateEmployee(employee: import('./types').Employee, expected?: import('./types').Employee): Promise<void> {
      if (!expected) throw new Error('請重新開啟員工資料後再儲存');
      await savePayrollEmployee(employee, expected);
  },
  async deleteEmployee(_id: string): Promise<void> {
      throw new Error('員工資料保留不刪除；請填寫離職日以結束任職');
  },

  // ✨ 每月薪資結算 API (Monthly Salary)
  async fetchMonthlySalaries(): Promise<import('./types').MonthlySalaryRecord[]> {
      const snapshot = await getDocs(collection(db, "monthlySalaries"));
      return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as import('./types').MonthlySalaryRecord));
  },

  async saveMonthlySalaries(monthlySalaries: import('./types').MonthlySalaryRecord[]): Promise<void> {
      for (const record of monthlySalaries) {
          await setDoc(doc(db, "monthlySalaries", String(record.id)), record);
      }
  }

}; // ✅ TaskService 結尾
