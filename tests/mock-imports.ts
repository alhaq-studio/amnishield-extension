const store: Record<string, any> = {};
const storageListeners = new Set<(changes: Record<string, { newValue?: unknown }>, areaName: string) => void>();

export type TestTab = { id?: number; url?: string; active?: boolean; windowId?: number };
export type TestRule = { id: number; priority: number; action: any; condition: any };

const tabsState: Map<number, TestTab> = new Map();
let dynamicRules: TestRule[] = [];
let bgInitCallback: (() => void) | null = null;

const alarmListeners: Array<(alarm: { name: string }) => void> = [];
const installedListeners: Array<(details: { reason: string }) => void> = [];
const tabActivatedListeners: Array<(activeInfo: { tabId: number }) => void> = [];
const tabUpdatedListeners: Array<(tabId: number, changeInfo: { url?: string; status?: string }, tab: TestTab) => void> = [];
const windowFocusListeners: Array<(windowId: number) => void> = [];
const beforeNavigateListeners: Array<(details: { frameId: number; tabId: number; url: string }) => Promise<void> | void> = [];
const messageListeners: Array<(message: any, sender: { tab?: TestTab }, sendResponse: (res?: any) => void) => boolean | void> = [];

export const testHooks = {
  getStore: () => store,
  setTabs: (tabs: TestTab[]) => {
    tabsState.clear();
    for (const t of tabs) {
      if (t.id != null) tabsState.set(t.id, t);
    }
  },
  getDynamicRules: () => dynamicRules,
  setDynamicRules: (rules: TestRule[]) => {
    dynamicRules = [...rules];
  },
  tabsUpdateBehavior: null as null | ((tabId: number, props: { url?: string }) => Promise<TestTab>),
  tabsGetBehavior: null as null | ((tabId: number) => Promise<TestTab>),
  tabsQueryBehavior: null as null | ((queryInfo: any) => Promise<TestTab[]>),
  tabsSendMessageBehavior: null as null | ((tabId: number, msg: any) => Promise<void>),
  tabsCreateBehavior: null as null | ((props: { url: string }) => Promise<TestTab>),
  storageGetBehavior: null as null | ((key?: string | string[] | Record<string, any>) => Promise<Record<string, any>>),
  updateDynamicRulesCalls: [] as Array<{ removeRuleIds?: number[]; addRules?: TestRule[] }>,
  sentTabMessages: [] as Array<{ tabId: number; msg: any }>,
  createdTabs: [] as Array<{ url: string }>,
  alarmsCreated: [] as Array<{ name: string; info: any }>,
  alarmsCleared: [] as string[],
  resetMocks: () => {
    for (const k of Object.keys(store)) delete store[k];
    tabsState.clear();
    dynamicRules = [];
    testHooks.tabsUpdateBehavior = null;
    testHooks.tabsGetBehavior = null;
    testHooks.tabsQueryBehavior = null;
    testHooks.tabsSendMessageBehavior = null;
    testHooks.tabsCreateBehavior = null;
    testHooks.storageGetBehavior = null;
    testHooks.updateDynamicRulesCalls = [];
    testHooks.sentTabMessages = [];
    testHooks.createdTabs = [];
    testHooks.alarmsCreated = [];
    testHooks.alarmsCleared = [];
  },
  bootBackground: () => {
    if (bgInitCallback) bgInitCallback();
  },
  emitInstalled: (reason: string) => {
    for (const fn of installedListeners) fn({ reason });
  },
  emitAlarm: (name: string) => {
    for (const fn of alarmListeners) fn({ name });
  },
  emitTabActivated: (tabId: number) => {
    for (const fn of tabActivatedListeners) fn({ tabId });
  },
  emitTabUpdated: (tabId: number, changeInfo: { url?: string; status?: string }, tab: TestTab) => {
    for (const fn of tabUpdatedListeners) fn(tabId, changeInfo, tab);
  },
  emitWindowFocusChanged: (windowId: number) => {
    for (const fn of windowFocusListeners) fn(windowId);
  },
  emitBeforeNavigate: async (details: { frameId: number; tabId: number; url: string }) => {
    for (const fn of beforeNavigateListeners) await fn(details);
  },
  emitRuntimeMessage: (message: any, sender: { tab?: TestTab } = {}, sendResponse: (res?: any) => void = () => {}) => {
    let isAsync = false;
    for (const fn of messageListeners) {
      if (fn(message, sender, sendResponse) === true) isAsync = true;
    }
    return isAsync;
  },
};

export const browser = {
  storage: {
    local: {
      async get(key?: string | string[] | Record<string, any>) {
        if (testHooks.storageGetBehavior) return testHooks.storageGetBehavior(key);
        if (!key) return { ...store };
        if (typeof key === "string") return { [key]: store[key] };
        if (Array.isArray(key)) {
          const res: Record<string, any> = {};
          for (const k of key) res[k] = store[k];
          return res;
        }
        return { ...store };
      },
      async set(obj: Record<string, any>) {
        const changes: Record<string, { newValue?: unknown }> = {};
        for (const k of Object.keys(obj)) {
          store[k] = obj[k];
          changes[k] = { newValue: obj[k] };
        }
        for (const listener of storageListeners) {
          listener(changes, "local");
        }
      },
      async remove(keys: string | string[]) {
        const arr = Array.isArray(keys) ? keys : [keys];
        for (const k of arr) delete store[k];
      },
      async clear() {
        for (const k of Object.keys(store)) delete store[k];
      },
    },
    onChanged: {
      addListener(fn: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void) {
        storageListeners.add(fn);
      },
      removeListener(fn: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void) {
        storageListeners.delete(fn);
      },
    },
  },
  tabs: {
    async get(tabId: number) {
      if (testHooks.tabsGetBehavior) return testHooks.tabsGetBehavior(tabId);
      const tab = tabsState.get(tabId);
      if (!tab) throw new Error(`No tab with id: ${tabId}`);
      return tab;
    },
    async query(queryInfo: any) {
      if (testHooks.tabsQueryBehavior) return testHooks.tabsQueryBehavior(queryInfo);
      const all = Array.from(tabsState.values());
      return all.filter((t) => {
        if (queryInfo?.active !== undefined && Boolean(t.active) !== Boolean(queryInfo.active)) return false;
        if (queryInfo?.windowId !== undefined && t.windowId !== queryInfo.windowId) return false;
        return true;
      });
    },
    async update(tabId: number, props: { url?: string }) {
      if (testHooks.tabsUpdateBehavior) return testHooks.tabsUpdateBehavior(tabId, props);
      const tab = tabsState.get(tabId);
      if (!tab) throw new Error(`No tab with id: ${tabId}`);
      tab.url = props.url ?? tab.url;
      return tab;
    },
    async sendMessage(tabId: number, msg: any) {
      if (testHooks.tabsSendMessageBehavior) return testHooks.tabsSendMessageBehavior(tabId, msg);
      if (!tabsState.has(tabId)) throw new Error(`Could not establish connection. Receiving end does not exist.`);
      testHooks.sentTabMessages.push({ tabId, msg });
    },
    async create(props: { url: string }) {
      if (testHooks.tabsCreateBehavior) return testHooks.tabsCreateBehavior(props);
      testHooks.createdTabs.push(props);
      return { id: 999, url: props.url };
    },
    onActivated: {
      addListener(fn: (activeInfo: { tabId: number }) => void) {
        tabActivatedListeners.push(fn);
      },
    },
    onUpdated: {
      addListener(fn: (tabId: number, changeInfo: { url?: string; status?: string }, tab: TestTab) => void) {
        tabUpdatedListeners.push(fn);
      },
    },
  },
  windows: {
    WINDOW_ID_NONE: -1,
    onFocusChanged: {
      addListener(fn: (windowId: number) => void) {
        windowFocusListeners.push(fn);
      },
    },
  },
  webNavigation: {
    onBeforeNavigate: {
      addListener(fn: (details: { frameId: number; tabId: number; url: string }) => Promise<void> | void) {
        beforeNavigateListeners.push(fn);
      },
    },
  },
  alarms: {
    create(name: string, info: any) {
      testHooks.alarmsCreated.push({ name, info });
    },
    async clear(name: string) {
      testHooks.alarmsCleared.push(name);
      return true;
    },
    onAlarm: {
      addListener(fn: (alarm: { name: string }) => void) {
        alarmListeners.push(fn);
      },
    },
  },
  runtime: {
    getURL(p: string) {
      return `chrome-extension://test-ext-id${p.startsWith("/") ? p : `/${p}`}`;
    },
    getManifest() {
      return { version: "0.3.0" };
    },
    onInstalled: {
      addListener(fn: (details: { reason: string }) => void) {
        installedListeners.push(fn);
      },
    },
    onMessage: {
      addListener(fn: (message: any, sender: { tab?: TestTab }, sendResponse: (res?: any) => void) => boolean | void) {
        messageListeners.push(fn);
      },
    },
    async sendMessage(_msg: any) {
      return undefined;
    },
  },
  declarativeNetRequest: {
    async getDynamicRules() {
      return [...dynamicRules];
    },
    async updateDynamicRules(opts: { removeRuleIds?: number[]; addRules?: TestRule[] }) {
      testHooks.updateDynamicRulesCalls.push(opts);
      const removeSet = new Set(opts.removeRuleIds ?? []);
      dynamicRules = dynamicRules.filter((r) => !removeSet.has(r.id));
      if (opts.addRules) dynamicRules.push(...opts.addRules);
    },
  },
};

export const defineBackground = (cb: () => void) => {
  bgInitCallback = cb;
  return cb;
};
export const defineContentScript = (opts: any) => opts;
