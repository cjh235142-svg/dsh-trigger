window.__ModuleLoader__.load({ id: 'dsh-trigger', factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.jsx
var index_exports = {};
__export(index_exports, {
  PANEL_KEY: () => PANEL_KEY,
  apply: () => apply,
  inject: () => inject,
  resolveActiveSessionId: () => resolveActiveSessionId
});
module.exports = __toCommonJS(index_exports);

// src/ui-api/remote-spec.js
var REMOTE_PACKAGE = "dsh-trigger";
var REMOTE_NAMESPACE = "trigger";
var INVOCATION_SPECS = Object.freeze([
  // —— 读（13）——
  Object.freeze({
    method: "dashboard",
    parameters: Object.freeze([["request", "DashboardRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "catalog",
    parameters: Object.freeze([["request", "CatalogRequest"]]),
    result: "Json"
  }),
  Object.freeze({ method: "catalogSessions", parameters: Object.freeze([]), result: "Json" }),
  Object.freeze({
    method: "task",
    parameters: Object.freeze([["request", "TaskRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "occurrences",
    parameters: Object.freeze([["request", "OccurrencesRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "history",
    parameters: Object.freeze([["request", "HistoryRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "variables",
    parameters: Object.freeze([["request", "VariablesRequest"]]),
    result: "Json"
  }),
  Object.freeze({ method: "pools", parameters: Object.freeze([]), result: "Json" }),
  Object.freeze({
    method: "poolView",
    parameters: Object.freeze([["request", "PoolViewRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "poolPreview",
    parameters: Object.freeze([["request", "PoolPreviewRequest"]]),
    result: "Json"
  }),
  Object.freeze({ method: "security", parameters: Object.freeze([]), result: "Json" }),
  Object.freeze({ method: "runtimeInfo", parameters: Object.freeze([]), result: "Json" }),
  Object.freeze({
    method: "changes",
    parameters: Object.freeze([["request", "ChangesRequest"]]),
    result: "Json"
  }),
  // —— 写（11）——
  Object.freeze({
    method: "createTask",
    parameters: Object.freeze([["request", "CreateTaskRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "updateTask",
    parameters: Object.freeze([["request", "UpdateTaskRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "deleteTask",
    parameters: Object.freeze([["request", "DeleteTaskRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "setTaskAvailable",
    parameters: Object.freeze([["request", "SetTaskAvailableRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "runTaskNow",
    parameters: Object.freeze([["request", "RunTaskNowRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "setVariable",
    parameters: Object.freeze([["request", "SetVariableRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "createPool",
    parameters: Object.freeze([["request", "PoolRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "deletePool",
    parameters: Object.freeze([["request", "PoolRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "poolEntrySet",
    parameters: Object.freeze([["request", "PoolEntrySetRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "poolEntryDelete",
    parameters: Object.freeze([["request", "PoolEntryDeleteRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "saveSecurity",
    parameters: Object.freeze([["request", "SaveSecurityRequest"]]),
    result: "Json"
  })
]);
function signatureOf(spec) {
  const args = spec.parameters.map(([name, type]) => `${name}: ${type}`).join(", ");
  return `${spec.method}(${args}): Promise<${spec.result}>`;
}
var SERVICE_MEMBERS = Object.freeze(
  INVOCATION_SPECS.map(
    (spec) => Object.freeze({ kind: "method", name: spec.method, signature: signatureOf(spec) })
  )
);
var srcJsonCodec = (typeSymbol) => ({ mode: "src-json", typeSymbol });
var strictCodec = (typeSymbol) => ({
  mode: "strict",
  typeSymbol,
  create: () => ({})
});
function buildInvocations(codec) {
  return INVOCATION_SPECS.map((spec) => ({
    id: `${REMOTE_PACKAGE}#${REMOTE_NAMESPACE}/${spec.method}`,
    service: REMOTE_NAMESPACE,
    namespace: REMOTE_NAMESPACE,
    method: spec.method,
    invocation: { kind: "direct" },
    parameters: spec.parameters.map(([name, typeSymbol]) => ({
      name,
      wire: name,
      source: "json",
      codec: codec(`${REMOTE_PACKAGE}#${typeSymbol}`)
    })),
    result: srcJsonCodec(`${REMOTE_PACKAGE}#${spec.result}`)
  }));
}

// src/client/i18n/en.js
var en = Object.freeze({
  "panel.title": "Triggers",
  "manager.title": "Trigger manager",
  "manager.subtitle": "Dashboard, tasks and execution records",
  "tabs.dashboard": "Dashboard",
  "tabs.tasks": "Tasks",
  "tabs.records": "Records",
  "tabs.variables": "Variables",
  "tabs.pools": "Pools",
  "tabs.security": "Security",
  "tabs.aria": "Management pages",
  "scope.label": "Scope",
  "scope.current": "Current session",
  "scope.global": "Global",
  "scope.noSession": "No session is open; showing global tasks",
  "scope.sessionChip": "Session {id}",
  "common.refresh": "Refresh",
  "common.retry": "Retry",
  "common.close": "Close",
  "common.cancel": "Cancel",
  "common.confirm": "Confirm",
  "common.today": "Today",
  "common.loading": "Loading\u2026",
  "common.none": "\u2014",
  "common.updatedAt": "Updated {time}",
  "common.more": "+{count}",
  "common.approximate": "approx.",
  "common.approximateHint": "Random or polled trigger; time is not exact",
  "common.unknownError": "Unknown error",
  "dashboard.title": "Dashboard",
  "dashboard.delayTitle": "Delayed tasks",
  "dashboard.delayEmpty": "No delayed task is waiting",
  "dashboard.nextTitle": "Next runs",
  "dashboard.nextEmpty": "Nothing scheduled",
  "dashboard.statsTitle": "Task statistics",
  "dashboard.emptyTitle": "No triggers yet",
  "dashboard.emptyTitleSession": "No triggers in this session yet",
  "dashboard.emptyTitleGlobal": "No global triggers yet",
  "dashboard.emptyDescription": "Create your first trigger on the Tasks page to see the calendar, delayed tasks and statistics here.",
  "dashboard.emptyDescriptionSession": "Create the first trigger in this session to see the calendar, delayed tasks and statistics here.",
  "dashboard.emptyDescriptionGlobal": "Create a global or session trigger to see the aggregated calendar, delayed tasks and statistics here.",
  "dashboard.emptyAction": "Create task",
  "dashboard.legend": "~ = approximate time",
  "dashboard.hint": "Dashboard refreshes every 2 seconds",
  "dashboard.pollDegraded": "Auto refresh is degraded; retrying",
  "calendar.month": "Month",
  "calendar.week": "Week",
  "calendar.prev": "Previous",
  "calendar.next": "Next",
  "calendar.dayTitle": "Schedule for {date}",
  "calendar.dayEmpty": "Nothing scheduled on this day",
  "calendar.weekday.sun": "Sun",
  "calendar.weekday.mon": "Mon",
  "calendar.weekday.tue": "Tue",
  "calendar.weekday.wed": "Wed",
  "calendar.weekday.thu": "Thu",
  "calendar.weekday.fri": "Fri",
  "calendar.weekday.sat": "Sat",
  "widget.name": "Task",
  "widget.type": "Type",
  "widget.session": "Session",
  "widget.time": "Time",
  "widget.next": "Next run",
  "stats.total": "Total",
  "stats.active": "Active",
  "stats.paused": "Paused",
  "stats.executedToday": "Runs today",
  "stats.executedTotal": "Runs total",
  "stats.sessions": "Sessions",
  "stats.byType": "By trigger type",
  "triggerType.at": "At",
  "triggerType.after": "After",
  "triggerType.periodic": "Periodic",
  "triggerType.random": "Random",
  "triggerType.cron": "Cron",
  "triggerType.event": "Event",
  "triggerType.variable": "Variable",
  "triggerType.shell": "Shell probe",
  "triggerType.web": "Web probe",
  "time.justNow": "just now",
  "time.tomorrow": "tomorrow",
  "time.yesterday": "yesterday",
  "time.inMinutes": "in {count}m",
  "time.minutesAgo": "{count}m ago",
  "time.inHours": "in {count}h",
  "time.hoursAgo": "{count}h ago",
  "time.inDays": "in {count}d",
  "time.daysAgo": "{count}d ago",
  "loading.dashboard": "Loading dashboard\u2026",
  "placeholder.batch": "Planned for {batch}",
  "placeholder.tasks": "Task list, filters, create/edit forms and the detail tab arrive in P4.",
  "placeholder.records": "Execution records, filters and details arrive in P5.",
  "placeholder.variables": "Variable inspection, editing and deletion arrive in P6.",
  "placeholder.pools": "Prompt/event pool management and weighted preview arrive in P6.",
  "placeholder.security": "Shell/Web allowlists and fake-ip CIDRs arrive in P6.",
  "dialog.close": "Close dialog",
  "a11y.tabs": "Management page tabs",
  "a11y.calendarCell": "{date}, {count} scheduled",
  "a11y.approximate": "Approximate time",
  "a11y.error": "Error notice",
  "error.title": "Something went wrong",
  "error.unknown": "Unknown error",
  "error.trigger/invalid-input": "Invalid input",
  "error.trigger/invalid-config": "Invalid task configuration",
  "error.trigger/not-found": "The item no longer exists",
  "error.trigger/conflict": "The item changed; refresh and retry",
  "error.trigger/forbidden": "Not permitted or unavailable",
  "error.trigger/confirm-required": "Confirmation required",
  "error.trigger/storage-error": "Save failed; retry",
  "error.trigger/internal-error": "Internal error; retry",
  "error.gateway/definition-unavailable": "The plugin reloaded; refresh the page",
  "error.gateway/input-invalid": "Malformed request",
  "error.remote-access/denied": "Access denied"
});

// src/client/i18n/zh.js
var zh = Object.freeze({
  "panel.title": "\u89E6\u53D1\u5668",
  "manager.title": "\u89E6\u53D1\u5668\u7BA1\u7406",
  "manager.subtitle": "\u6C47\u603B\u770B\u677F\u3001\u4EFB\u52A1\u4E0E\u6267\u884C\u8BB0\u5F55",
  "tabs.dashboard": "\u6C47\u603B",
  "tabs.tasks": "\u4EFB\u52A1",
  "tabs.records": "\u8BB0\u5F55",
  "tabs.variables": "\u53D8\u91CF",
  "tabs.pools": "\u6C60",
  "tabs.security": "\u5B89\u5168",
  "tabs.aria": "\u7BA1\u7406\u9875\u9762",
  "scope.label": "\u4F5C\u7528\u57DF",
  "scope.current": "\u5F53\u524D\u4F1A\u8BDD",
  "scope.global": "\u5168\u5C40",
  "scope.noSession": "\u5F53\u524D\u6CA1\u6709\u6253\u5F00\u4E2D\u7684\u4F1A\u8BDD\uFF0C\u663E\u793A\u5168\u5C40\u4EFB\u52A1",
  "scope.sessionChip": "\u4F1A\u8BDD {id}",
  "common.refresh": "\u5237\u65B0",
  "common.retry": "\u91CD\u8BD5",
  "common.close": "\u5173\u95ED",
  "common.cancel": "\u53D6\u6D88",
  "common.confirm": "\u786E\u8BA4",
  "common.today": "\u4ECA\u5929",
  "common.loading": "\u52A0\u8F7D\u4E2D\u2026",
  "common.none": "\u2014",
  "common.updatedAt": "\u66F4\u65B0\u4E8E {time}",
  "common.more": "+{count}",
  "common.approximate": "\u7EA6",
  "common.approximateHint": "\u968F\u673A\u6216\u8F6E\u8BE2\u89E6\u53D1\uFF0C\u65F6\u95F4\u4E0D\u7CBE\u786E",
  "common.unknownError": "\u672A\u77E5\u9519\u8BEF",
  "dashboard.title": "\u6C47\u603B",
  "dashboard.delayTitle": "Delay \u4EFB\u52A1",
  "dashboard.delayEmpty": "\u6CA1\u6709\u7B49\u5F85\u89E6\u53D1\u7684 Delay \u4EFB\u52A1",
  "dashboard.nextTitle": "\u4E0B\u4E00\u6B21\u6267\u884C",
  "dashboard.nextEmpty": "\u6682\u65E0\u6392\u671F",
  "dashboard.statsTitle": "\u4EFB\u52A1\u7EDF\u8BA1",
  "dashboard.emptyTitle": "\u8FD8\u6CA1\u6709\u89E6\u53D1\u5668",
  "dashboard.emptyTitleSession": "\u672C\u4F1A\u8BDD\u8FD8\u6CA1\u6709\u89E6\u53D1\u5668",
  "dashboard.emptyTitleGlobal": "\u5168\u5C40\u8FD8\u6CA1\u6709\u89E6\u53D1\u5668",
  "dashboard.emptyDescription": "\u5728\u4EFB\u52A1\u9875\u521B\u5EFA\u7B2C\u4E00\u4E2A\u89E6\u53D1\u5668\u540E\uFF0C\u8FD9\u91CC\u4F1A\u663E\u793A\u65E5\u5386\u3001Delay \u4EFB\u52A1\u4E0E\u6267\u884C\u7EDF\u8BA1\u3002",
  "dashboard.emptyDescriptionSession": "\u5728\u672C\u4F1A\u8BDD\u521B\u5EFA\u7B2C\u4E00\u4E2A\u89E6\u53D1\u5668\u540E\uFF0C\u8FD9\u91CC\u4F1A\u663E\u793A\u65E5\u5386\u3001Delay \u4EFB\u52A1\u4E0E\u6267\u884C\u7EDF\u8BA1\u3002",
  "dashboard.emptyDescriptionGlobal": "\u521B\u5EFA\u5168\u5C40\u4EFB\u52A1\u6216\u4F1A\u8BDD\u4EFB\u52A1\u540E\uFF0C\u8FD9\u91CC\u4F1A\u6C47\u603B\u663E\u793A\u65E5\u5386\u3001Delay \u4EFB\u52A1\u4E0E\u6267\u884C\u7EDF\u8BA1\u3002",
  "dashboard.emptyAction": "\u521B\u5EFA\u4EFB\u52A1",
  "dashboard.legend": "\u7EA6 = \u65F6\u95F4\u4E0D\u7CBE\u786E",
  "dashboard.hint": "\u770B\u677F\u6BCF 2 \u79D2\u81EA\u52A8\u5237\u65B0",
  "dashboard.pollDegraded": "\u81EA\u52A8\u5237\u65B0\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u6B63\u5728\u91CD\u8BD5",
  "calendar.month": "\u6708",
  "calendar.week": "\u5468",
  "calendar.prev": "\u4E0A\u4E00\u9875",
  "calendar.next": "\u4E0B\u4E00\u9875",
  "calendar.dayTitle": "{date} \u7684\u6392\u671F",
  "calendar.dayEmpty": "\u8FD9\u4E00\u5929\u6CA1\u6709\u6392\u671F",
  "calendar.weekday.sun": "\u65E5",
  "calendar.weekday.mon": "\u4E00",
  "calendar.weekday.tue": "\u4E8C",
  "calendar.weekday.wed": "\u4E09",
  "calendar.weekday.thu": "\u56DB",
  "calendar.weekday.fri": "\u4E94",
  "calendar.weekday.sat": "\u516D",
  "widget.name": "\u4EFB\u52A1",
  "widget.type": "\u7C7B\u578B",
  "widget.session": "\u4F1A\u8BDD",
  "widget.time": "\u65F6\u95F4",
  "widget.next": "\u4E0B\u6B21\u6267\u884C",
  "stats.total": "\u4EFB\u52A1\u603B\u6570",
  "stats.active": "\u6D3B\u52A8",
  "stats.paused": "\u6682\u505C",
  "stats.executedToday": "\u4ECA\u65E5\u6267\u884C",
  "stats.executedTotal": "\u7D2F\u8BA1\u6267\u884C",
  "stats.sessions": "\u4F1A\u8BDD\u6570",
  "stats.byType": "\u6309\u89E6\u53D1\u7C7B\u578B",
  "triggerType.at": "\u5B9A\u65F6",
  "triggerType.after": "\u5EF6\u65F6",
  "triggerType.periodic": "\u5468\u671F",
  "triggerType.random": "\u968F\u673A",
  "triggerType.cron": "Cron",
  "triggerType.event": "\u4E8B\u4EF6",
  "triggerType.variable": "\u53D8\u91CF",
  "triggerType.shell": "Shell \u63A2\u9488",
  "triggerType.web": "Web \u63A2\u9488",
  "time.justNow": "\u521A\u521A",
  "time.tomorrow": "\u660E\u5929",
  "time.yesterday": "\u6628\u5929",
  "time.inMinutes": "{count} \u5206\u949F\u540E",
  "time.minutesAgo": "{count} \u5206\u949F\u524D",
  "time.inHours": "{count} \u5C0F\u65F6\u540E",
  "time.hoursAgo": "{count} \u5C0F\u65F6\u524D",
  "time.inDays": "{count} \u5929\u540E",
  "time.daysAgo": "{count} \u5929\u524D",
  "loading.dashboard": "\u6B63\u5728\u52A0\u8F7D\u770B\u677F\u2026",
  "placeholder.batch": "{batch} \u5B9E\u73B0",
  "placeholder.tasks": "\u4EFB\u52A1\u5217\u8868\u3001\u7B5B\u9009\u3001\u521B\u5EFA/\u7F16\u8F91\u8868\u5355\u4E0E\u53F3\u4FA7\u8BE6\u60C5\u5C06\u5728 P4 \u5B9E\u73B0\u3002",
  "placeholder.records": "\u6267\u884C\u8BB0\u5F55\u5217\u8868\u3001\u7B5B\u9009\u4E0E\u8BE6\u60C5\u5C06\u5728 P5 \u5B9E\u73B0\u3002",
  "placeholder.variables": "\u53D8\u91CF\u67E5\u770B\u3001\u7F16\u8F91\u4E0E\u5220\u9664\u5C06\u5728 P6 \u5B9E\u73B0\u3002",
  "placeholder.pools": "\u63D0\u793A\u8BCD\u6C60/\u4E8B\u4EF6\u6C60\u7BA1\u7406\u4E0E\u52A0\u6743\u62BD\u53D6\u9884\u89C8\u5C06\u5728 P6 \u5B9E\u73B0\u3002",
  "placeholder.security": "Shell/Web \u767D\u540D\u5355\u4E0E fake-ip \u6BB5\u7EF4\u62A4\u5C06\u5728 P6 \u5B9E\u73B0\u3002",
  "dialog.close": "\u5173\u95ED\u5BF9\u8BDD\u6846",
  "a11y.tabs": "\u7BA1\u7406\u9875\u9762\u6807\u7B7E",
  "a11y.calendarCell": "{date}\uFF0C{count} \u6761\u6392\u671F",
  "a11y.approximate": "\u65F6\u95F4\u4E3A\u7EA6\u6570",
  "a11y.error": "\u9519\u8BEF\u63D0\u793A",
  "error.title": "\u51FA\u9519\u4E86",
  "error.unknown": "\u672A\u77E5\u9519\u8BEF",
  "error.trigger/invalid-input": "\u53C2\u6570\u4E0D\u5408\u6CD5",
  "error.trigger/invalid-config": "\u4EFB\u52A1\u914D\u7F6E\u4E0D\u5408\u6CD5",
  "error.trigger/not-found": "\u5BF9\u8C61\u5DF2\u4E0D\u5B58\u5728",
  "error.trigger/conflict": "\u6570\u636E\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5",
  "error.trigger/forbidden": "\u6CA1\u6709\u6743\u9650\u6216\u529F\u80FD\u4E0D\u53EF\u7528",
  "error.trigger/confirm-required": "\u9700\u8981\u786E\u8BA4",
  "error.trigger/storage-error": "\u4FDD\u5B58\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5",
  "error.trigger/internal-error": "\u5185\u90E8\u9519\u8BEF\uFF0C\u8BF7\u91CD\u8BD5",
  "error.gateway/definition-unavailable": "\u63D2\u4EF6\u5DF2\u91CD\u65B0\u52A0\u8F7D\uFF0C\u8BF7\u5237\u65B0",
  "error.gateway/input-invalid": "\u8BF7\u6C42\u683C\u5F0F\u9519\u8BEF",
  "error.remote-access/denied": "\u6CA1\u6709\u8BBF\u95EE\u6743\u9650"
});

// src/client/i18n/index.js
var NS = "dsh-trigger";
var MANAGER_NS = "dsh-trigger.manager";
var DICTIONARIES = Object.freeze({ zh, en });

// src/client/manager/scope.js
function resolveActiveSessionId(ctx) {
  try {
    const sessions = ctx?.get?.("sessions");
    const snapshot = sessions?.list?.getSnapshot?.();
    const rows = snapshot?.byId;
    if (rows === null || typeof rows !== "object") return null;
    const row = Object.values(rows).find(
      (candidate) => (candidate?.retainedBy?.mainView ?? 0) > 0
    );
    const id = row?.id;
    return typeof id === "string" && id !== "" ? id : null;
  } catch {
    return null;
  }
}
function readCurrentSessionId(getCurrentSessionId) {
  try {
    const value = getCurrentSessionId?.();
    return typeof value === "string" && value !== "" ? value : null;
  } catch {
    return null;
  }
}
function scopeForSessionId(sessionId) {
  return typeof sessionId === "string" && sessionId !== "" ? { kind: "session", sessionId } : { kind: "global", sessionId: null };
}

// src/client/shared/poll.js
var DEFAULT_TIMERS = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id)
};
function backoffDelay(failures, intervalMs, maxBackoffMs) {
  if (failures <= 1) return Math.min(intervalMs, maxBackoffMs);
  if (failures === 2) return Math.min(intervalMs * 2, maxBackoffMs);
  if (failures === 3) return Math.min(intervalMs * 4, maxBackoffMs);
  return maxBackoffMs;
}
function isHidden(visibility) {
  if (visibility === null || visibility === void 0) return false;
  if (typeof visibility.hidden === "boolean") return visibility.hidden;
  if (typeof visibility.visibilityState === "string") return visibility.visibilityState === "hidden";
  return false;
}
function createPoller(options) {
  const {
    poll,
    onChanged = async () => {
    },
    onError = () => {
    },
    intervalMs = 2e3,
    maxBackoffMs = 3e4,
    timers = DEFAULT_TIMERS,
    visibility = null
  } = options;
  let started = false;
  let disposed = false;
  let timer = null;
  let failures = 0;
  let inFlight = false;
  let pendingImmediate = false;
  let visibilityBound = false;
  function clearTimer() {
    if (timer !== null) {
      timers.clearTimeout(timer);
      timer = null;
    }
  }
  function schedule(delay) {
    if (!started || disposed) return;
    if (isHidden(visibility)) return;
    clearTimer();
    timer = timers.setTimeout(() => {
      timer = null;
      void run();
    }, Math.max(0, delay));
  }
  async function run() {
    if (!started || disposed) return;
    if (isHidden(visibility)) return;
    if (inFlight) {
      pendingImmediate = true;
      return;
    }
    inFlight = true;
    try {
      const result = await poll();
      if (disposed || !started) return;
      failures = 0;
      await onChanged(result);
      if (disposed || !started) return;
      if (pendingImmediate) {
        pendingImmediate = false;
        schedule(0);
      } else {
        schedule(intervalMs);
      }
    } catch (error) {
      if (disposed || !started) return;
      failures += 1;
      try {
        await onError(error, failures);
      } catch {
      }
      if (disposed || !started) return;
      if (pendingImmediate) {
        pendingImmediate = false;
        schedule(0);
      } else {
        schedule(backoffDelay(failures, intervalMs, maxBackoffMs));
      }
    } finally {
      inFlight = false;
    }
  }
  function onVisibilityChange() {
    if (!started || disposed) return;
    if (isHidden(visibility)) {
      clearTimer();
      pendingImmediate = false;
      return;
    }
    failures = 0;
    void run();
  }
  function bindVisibility() {
    if (visibilityBound || visibility === null || visibility === void 0) return;
    if (typeof visibility.addEventListener !== "function") return;
    visibility.addEventListener("visibilitychange", onVisibilityChange);
    visibilityBound = true;
  }
  function unbindVisibility() {
    if (!visibilityBound || visibility === null || visibility === void 0) return;
    if (typeof visibility.removeEventListener === "function") {
      visibility.removeEventListener("visibilitychange", onVisibilityChange);
    }
    visibilityBound = false;
  }
  function start() {
    if (started || disposed) return;
    started = true;
    bindVisibility();
    schedule(0);
  }
  function stop() {
    started = false;
    pendingImmediate = false;
    clearTimer();
    unbindVisibility();
  }
  return {
    /** Start polling immediately (and resubscribe to visibility). */
    start,
    /** Stop polling and detach listeners; safe to restart. */
    stop,
    /** Reset backoff and poll immediately (focus / connection reset / write). */
    pollNow() {
      failures = 0;
      clearTimer();
      if (!started || disposed) return;
      if (isHidden(visibility)) return;
      void run();
    },
    /** Stop for good. */
    dispose() {
      stop();
      disposed = true;
    },
    /** Consecutive failure count (0 when healthy). */
    failures: () => failures,
    /** Whether a poll is currently in flight. */
    isPolling: () => inFlight
  };
}
function attachRefreshSignals({ store, windowObject = null, context = null }) {
  const disposers = [];
  if (windowObject !== null && windowObject !== void 0 && typeof windowObject.addEventListener === "function") {
    const onFocus = () => {
      if (store.isActive()) store.refreshNow();
    };
    windowObject.addEventListener("focus", onFocus);
    disposers.push(() => windowObject.removeEventListener?.("focus", onFocus));
  }
  if (context !== null && context !== void 0 && typeof context.on === "function") {
    const onReset = () => {
      if (store.isActive()) store.refreshNow();
    };
    const dispose = context.on("connection/reset", onReset);
    if (typeof dispose === "function") disposers.push(dispose);
  }
  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try {
        dispose();
      } catch {
      }
    }
  };
}

// src/client/shared/remote.js
var REMOTE_METHODS = Object.freeze([
  "dashboard",
  "catalog",
  "catalogSessions",
  "task",
  "occurrences",
  "history",
  "variables",
  "pools",
  "poolView",
  "poolPreview",
  "security",
  "runtimeInfo",
  "changes",
  "createTask",
  "updateTask",
  "deleteTask",
  "setTaskAvailable",
  "runTaskNow",
  "setVariable",
  "createPool",
  "deletePool",
  "poolEntrySet",
  "poolEntryDelete",
  "saveSecurity"
]);
function normalizeRemoteError(error) {
  const code = error !== null && typeof error === "object" && typeof /** @type {{ code?: unknown }} */
  error.code === "string" && /** @type {{ code: string }} */
  error.code !== "" ? (
    /** @type {{ code: string }} */
    error.code
  ) : "unknown";
  const rawMessage = error !== null && typeof error === "object" ? (
    /** @type {{ message?: unknown }} */
    error.message
  ) : void 0;
  const message = typeof rawMessage === "string" ? rawMessage : "";
  const rawAction = error !== null && typeof error === "object" ? (
    /** @type {{ details?: { action?: unknown } }} */
    error.details?.action
  ) : void 0;
  if (typeof rawAction === "string" && rawAction !== "") {
    return { code, message, action: rawAction };
  }
  return { code, message };
}
function createTriggerRemote({ ctx, namespace = REMOTE_NAMESPACE }) {
  const service = ctx?.remote?.[namespace];
  if (service === void 0 || service === null || typeof service !== "object") {
    throw new Error(`remote.${namespace} is not mounted`);
  }
  const remote = {};
  for (const method of REMOTE_METHODS) {
    remote[method] = (request) => service[method](request);
  }
  return remote;
}

// src/client/shared/calendar.js
var DAY_MS = 24 * 60 * 60 * 1e3;
function pad2(value) {
  return String(value).padStart(2, "0");
}
function dayKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value);
  return null;
}
function startOfDay(value) {
  const date = toDate(value);
  if (date === null) return new Date(Number.NaN);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}
function addDays(value, days) {
  const date = toDate(value);
  if (date === null) return new Date(Number.NaN);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + days,
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds()
  );
}
function addMonths(value, months) {
  const date = toDate(value);
  if (date === null) return new Date(Number.NaN);
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}
function isSameDay(left, right) {
  const a = toDate(left);
  const b = toDate(right);
  if (a === null || b === null) return false;
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function monthGrid(year, month, weekStartsOn = 1) {
  const first = new Date(year, month, 1, 0, 0, 0, 0);
  const offset = (first.getDay() - weekStartsOn + 7) % 7;
  const start = new Date(year, month, 1 - offset, 0, 0, 0, 0);
  const cells = [];
  for (let index = 0; index < 42; index += 1) {
    cells.push(addDays(start, index));
  }
  return cells;
}
function weekGrid(value, weekStartsOn = 1) {
  const date = toDate(value);
  if (date === null) return [];
  const offset = (date.getDay() - weekStartsOn + 7) % 7;
  const start = addDays(startOfDay(date), -offset);
  const cells = [];
  for (let index = 0; index < 7; index += 1) {
    cells.push(addDays(start, index));
  }
  return cells;
}
function monthRange(year, month, weekStartsOn = 1) {
  const cells = monthGrid(year, month, weekStartsOn);
  return {
    from: cells[0].getTime(),
    to: addDays(cells[cells.length - 1], 1).getTime() - 1
  };
}
function weekRange(value, weekStartsOn = 1) {
  const cells = weekGrid(value, weekStartsOn);
  return {
    from: cells[0].getTime(),
    to: addDays(cells[cells.length - 1], 1).getTime() - 1
  };
}
function occurrencesToCells(occurrences, timeZoneOffset = null, options = {}) {
  const maxPerCell = Number.isSafeInteger(options.maxPerCell) && options.maxPerCell > 0 ? options.maxPerCell : 3;
  const fixedOffset = typeof timeZoneOffset === "number" && Number.isFinite(timeZoneOffset) ? timeZoneOffset : null;
  const buckets = /* @__PURE__ */ new Map();
  if (!Array.isArray(occurrences)) return buckets;
  for (const occurrence of occurrences) {
    if (occurrence === null || typeof occurrence !== "object") continue;
    const at = (
      /** @type {{ at?: unknown }} */
      occurrence.at
    );
    if (typeof at !== "number" || !Number.isFinite(at)) continue;
    let year;
    let month;
    let day;
    if (fixedOffset === null) {
      const local = new Date(at);
      year = local.getFullYear();
      month = local.getMonth();
      day = local.getDate();
    } else {
      const shifted = new Date(at + fixedOffset * 6e4);
      year = shifted.getUTCFullYear();
      month = shifted.getUTCMonth();
      day = shifted.getUTCDate();
    }
    const date = new Date(year, month, day, 0, 0, 0, 0);
    const key = dayKey(date);
    let bucket = buckets.get(key);
    if (bucket === void 0) {
      bucket = { dayKey: key, date, items: [], total: 0, overflow: 0 };
      buckets.set(key, bucket);
    }
    bucket.total += 1;
    if (bucket.items.length < maxPerCell) {
      bucket.items.push(occurrence);
    } else {
      bucket.overflow = bucket.total - bucket.items.length;
    }
  }
  for (const bucket of buckets.values()) {
    bucket.items.sort((a, b) => a.at - b.at);
  }
  return buckets;
}

// src/client/shared/store.js
var DEFAULT_DASHBOARD_LIMIT = 20;
var MAX_RANGE_SPAN_MS = 62 * 24 * 60 * 60 * 1e3;
function normalizeScope(scope) {
  if (scope === null || typeof scope !== "object") {
    throw new TypeError("scope must be an object with a kind");
  }
  if (scope.kind === "global") return { kind: "global", sessionId: null };
  if (scope.kind === "session") {
    if (typeof scope.sessionId !== "string" || scope.sessionId === "") {
      throw new TypeError("session scope requires a non-empty sessionId");
    }
    return { kind: "session", sessionId: scope.sessionId };
  }
  throw new TypeError('scope.kind must be "session" or "global"');
}
function normalizeRange(range) {
  const from = range?.from;
  const to = range?.to;
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) {
    throw new RangeError("from and to must be safe integers");
  }
  if (from > to) throw new RangeError("from must be <= to");
  if (to - from > MAX_RANGE_SPAN_MS) {
    throw new RangeError("range cannot exceed 62 days");
  }
  return { from, to };
}
function createTriggerStore(options) {
  const {
    remote,
    now = Date.now,
    intervalMs = 2e3,
    limit = DEFAULT_DASHBOARD_LIMIT,
    visibility = null,
    timers = null,
    initialScope = { kind: "global" },
    from,
    to
  } = options;
  if (remote === null || typeof remote !== "object" || typeof remote.dashboard !== "function") {
    throw new TypeError("createTriggerStore requires a remote with dashboard()");
  }
  const scope = normalizeScope(initialScope);
  const initialFrom = typeof from === "number" ? startOfDay(from).getTime() : startOfDay(now()).getTime();
  const initialTo = typeof to === "number" ? to : addDays(startOfDay(now()), 7).getTime();
  const range = normalizeRange({ from: initialFrom, to: initialTo });
  const normalizedLimit = Number.isSafeInteger(limit) && limit >= 0 ? Math.min(limit, 200) : DEFAULT_DASHBOARD_LIMIT;
  let snapshot = {
    status: "idle",
    scope: scope.kind,
    sessionId: scope.sessionId,
    from: range.from,
    to: range.to,
    limit: normalizedLimit,
    dashboard: null,
    revision: 0,
    revisions: { changes: 0 },
    error: null,
    pollError: null,
    consecutiveErrors: 0,
    lastUpdated: null,
    refreshing: false
  };
  const listeners = /* @__PURE__ */ new Set();
  let requestSeq = 0;
  let started = false;
  let disposed = false;
  function notify() {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
      }
    }
  }
  function publish(next) {
    if (disposed) return;
    snapshot = next;
    notify();
  }
  function readRequest() {
    const request = {
      scope: snapshot.scope,
      from: snapshot.from,
      to: snapshot.to,
      limit: snapshot.limit
    };
    if (snapshot.scope === "session") request.sessionId = snapshot.sessionId;
    return request;
  }
  async function refresh() {
    if (disposed) return;
    const seq = ++requestSeq;
    const request = readRequest();
    publish({
      ...snapshot,
      status: snapshot.dashboard === null ? "loading" : "ready",
      refreshing: true,
      error: null
    });
    let dashboard;
    try {
      dashboard = await remote.dashboard(request);
    } catch (error) {
      if (disposed || seq !== requestSeq) return;
      publish({
        ...snapshot,
        status: "error",
        refreshing: false,
        error: normalizeRemoteError(error),
        lastUpdated: now()
      });
      return;
    }
    if (disposed || seq !== requestSeq) return;
    publish({
      ...snapshot,
      status: "ready",
      refreshing: false,
      dashboard,
      error: null,
      lastUpdated: now()
    });
  }
  async function handleChanges(result) {
    if (disposed) return;
    const raw = result !== null && typeof result === "object" ? result : {};
    const revision = Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : snapshot.revision;
    const changed = typeof raw.changed === "boolean" ? raw.changed : revision !== snapshot.revision;
    const healthy = snapshot.consecutiveErrors === 0 && snapshot.pollError === null;
    if (revision !== snapshot.revision || !healthy) {
      publish({
        ...snapshot,
        revision,
        revisions: { ...snapshot.revisions, changes: revision },
        consecutiveErrors: 0,
        pollError: null
      });
    }
    if (changed) await refresh();
  }
  function handlePollError(error, failures) {
    if (disposed) return;
    publish({
      ...snapshot,
      consecutiveErrors: failures,
      pollError: normalizeRemoteError(error)
    });
  }
  const poller = createPoller({
    poll: () => remote.changes({ since: snapshot.revision }),
    onChanged: handleChanges,
    onError: handlePollError,
    intervalMs,
    timers: timers ?? void 0,
    visibility
  });
  function refreshNow() {
    if (disposed) return;
    void refresh();
    if (started) poller.pollNow();
  }
  function setScope(next) {
    const normalized = normalizeScope(next);
    if (normalized.kind === snapshot.scope && normalized.sessionId === snapshot.sessionId) return;
    publish({
      ...snapshot,
      scope: normalized.kind,
      sessionId: normalized.sessionId
    });
    if (started) refreshNow();
  }
  function setRange(next) {
    const normalized = normalizeRange(next);
    if (normalized.from === snapshot.from && normalized.to === snapshot.to) return;
    publish({ ...snapshot, from: normalized.from, to: normalized.to });
    if (started) refreshNow();
  }
  function start() {
    if (started || disposed) return;
    started = true;
    refreshNow();
    poller.start();
  }
  function stop() {
    started = false;
    poller.stop();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    started = false;
    poller.dispose();
    listeners.clear();
  }
  function subscribe(listener) {
    if (disposed) return () => {
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
  const hooks = {
    catalog: {
      getSnapshot: () => snapshot,
      subscribe
    }
  };
  return {
    hooks,
    getSnapshot: () => snapshot,
    subscribe,
    setScope,
    setRange,
    refreshNow,
    start,
    stop,
    dispose,
    isActive: () => started && !disposed,
    isDisposed: () => disposed
  };
}

// src/client/shared/ui.jsx
var import_react = require("react");

// src/client/shared/focus.js
var FOCUSABLE_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  "[tabindex]"
].join(",");
function isFocusable(element) {
  if (element === null || typeof element !== "object") return false;
  if (element.disabled === true) return false;
  if (element.hidden === true) return false;
  if (typeof element.tabIndex === "number" && element.tabIndex < 0) return false;
  if (element.getAttribute?.("hidden") !== null && element.getAttribute?.("hidden") !== void 0) return false;
  if (element.getAttribute?.("aria-hidden") === "true") return false;
  if (element.type === "hidden") return false;
  return true;
}
function focusableElements(container) {
  if (container === null || container === void 0) return [];
  if (typeof container.querySelectorAll !== "function") return [];
  const nodes = container.querySelectorAll(FOCUSABLE_SELECTOR);
  if (nodes === null || nodes === void 0 || typeof nodes[Symbol.iterator] !== "function") return [];
  return Array.from(nodes).filter(isFocusable);
}
function tabTargetIndex(currentIndex, count, shiftKey) {
  if (!Number.isInteger(count) || count <= 0) return -1;
  const backwards = shiftKey === true;
  if (!Number.isInteger(currentIndex) || currentIndex < 0 || currentIndex >= count) {
    return backwards ? count - 1 : 0;
  }
  return backwards ? (currentIndex - 1 + count) % count : (currentIndex + 1) % count;
}
function nextFocusTarget(container, activeElement, shiftKey) {
  const items = focusableElements(container);
  const index = items.indexOf(activeElement);
  const targetIndex = tabTargetIndex(index, items.length, shiftKey);
  return {
    items,
    index,
    targetIndex,
    target: targetIndex < 0 ? null : items[targetIndex]
  };
}

// src/client/shared/ui.jsx
var import_jsx_runtime = require("react/jsx-runtime");
function TriggerIcon({ size = 24, className = void 0 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "1.7",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      className,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "11", cy: "12", r: "7.5" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M11 7.5V12l3 2" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M18.5 3.5 21 6l-2.5 2.5" })
      ]
    }
  );
}
function TriggerPanelIcon({ size = 24, active = false, className = void 0 }) {
  const classes = ["dsh-trigger-panel-icon"];
  if (active === true) classes.push("is-active");
  if (typeof className === "string" && className !== "") classes.push(className);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TriggerIcon, { size, className: classes.join(" ") });
}
function RefreshIcon({ size = 15 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "2",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M20 11a8 8 0 1 0-2.3 5.7" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M20 4v7h-7" })
      ]
    }
  );
}
function ChevronLeftIcon({ size = 15 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m15 18-6-6 6-6" }) });
}
function ChevronRightIcon({ size = 15 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "m9 18 6-6-6-6" }) });
}
function CloseIcon({ size = 15 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M18 6 6 18M6 6l12 12" }) });
}
function CalendarIcon({ size = 34 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "3", y: "5", width: "18", height: "16", rx: "2.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8 3v4M16 3v4M3 10h18M8 14h2M14 14h2M8 17.5h2" })
  ] });
}
function Button({ type = "button", variant = "default", className = "", children, ...rest }) {
  const variantClass = variant === "default" ? "" : ` dsh-trigger-btn-${variant}`;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type, className: `dsh-trigger-btn${variantClass}${className === "" ? "" : ` ${className}`}`, ...rest, children });
}
function Card({ title, subtitle, actions = null, children, className = "", labelledBy = void 0 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: `dsh-trigger-card${className === "" ? "" : ` ${className}`}`, "aria-labelledby": labelledBy, children: [
    title === void 0 && subtitle === void 0 && actions === null ? null : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", { className: "dsh-trigger-card-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        title === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { className: "dsh-trigger-card-title", children: title }),
        subtitle === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-trigger-card-sub", children: subtitle })
      ] }),
      actions === null ? null : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-card-actions", children: actions })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-card-body", children })
  ] });
}
function Tabs({ tabs, value, onChange, ariaLabel }) {
  const refs = (0, import_react.useRef)([]);
  const enabled = tabs.map((tab, index) => ({ tab, index })).filter(({ tab }) => tab.disabled !== true);
  const currentIndex = tabs.findIndex((tab) => tab.key === value);
  function move(delta, absolute = void 0) {
    if (enabled.length === 0) return;
    let position = enabled.findIndex(({ index }) => index === currentIndex);
    if (position === -1) position = 0;
    const next = absolute === void 0 ? (position + delta + enabled.length) % enabled.length : Math.max(0, Math.min(enabled.length - 1, absolute));
    const target = enabled[next];
    onChange(target.tab.key);
    refs.current[target.index]?.focus();
  }
  function onKeyDown(event) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      move(0, 0);
    } else if (event.key === "End") {
      event.preventDefault();
      move(0, enabled.length - 1);
    }
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-tabs", role: "tablist", "aria-label": ariaLabel, onKeyDown, children: tabs.map((tab, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "button",
    {
      ref: (element) => {
        refs.current[index] = element;
      },
      type: "button",
      role: "tab",
      id: `dsh-trigger-tab-${tab.key}`,
      className: "dsh-trigger-tab",
      "aria-selected": tab.key === value,
      "aria-controls": `dsh-trigger-panel-${tab.key}`,
      tabIndex: tab.key === value ? 0 : -1,
      disabled: tab.disabled === true,
      onClick: () => onChange(tab.key),
      children: tab.label
    },
    tab.key
  )) });
}
function Empty({ title, description = void 0, icon = /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CalendarIcon, {}), action = null }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-trigger-empty", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-trigger-empty-art", "aria-hidden": "true", children: icon }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-trigger-empty-title", children: title }),
    description === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "dsh-trigger-empty-desc", children: description }),
    action
  ] });
}
function Loading({ label = void 0, lines = 3 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-trigger-loading", role: "status", "aria-live": "polite", children: [
    Array.from({ length: lines }, (_, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "div",
      {
        className: `dsh-trigger-skeleton${index === 0 ? "" : index % 2 === 0 ? " is-wide" : " is-narrow"}`
      },
      index
    )),
    label === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-trigger-loading-label", children: label })
  ] });
}
function ErrorBar({ error, onRetry = void 0, retryLabel = void 0, label = void 0 }) {
  if (error === null || error === void 0) return null;
  const codeLabel = typeof label === "string" && label !== "" ? label : error.code;
  const message = typeof error.message === "string" && error.message !== "" ? error.message : null;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-trigger-error", role: "alert", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dsh-trigger-error-text", children: [
      codeLabel,
      message === null ? null : ` \xB7 ${message}`
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-trigger-error-actions", children: onRetry === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button, { variant: "quiet", onClick: onRetry, children: retryLabel }) })
  ] });
}
function Dialog({ open, title, onClose, children = null, footer = null, closeLabel = "Close" }) {
  const titleId = (0, import_react.useId)();
  const dialogRef = (0, import_react.useRef)(null);
  const restoreFocusRef = (0, import_react.useRef)(null);
  const onCloseRef = (0, import_react.useRef)(onClose);
  onCloseRef.current = onClose;
  (0, import_react.useEffect)(() => {
    if (!open) return void 0;
    const dialog = dialogRef.current;
    if (dialog === null) return void 0;
    const documentObject = typeof document === "undefined" ? null : document;
    const active = documentObject?.activeElement ?? null;
    restoreFocusRef.current = active !== null && active !== documentObject?.body && typeof active.focus === "function" ? active : null;
    const initial = focusableElements(dialog)[0] ?? dialog;
    if (typeof initial.focus === "function") initial.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault?.();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const { items, target } = nextFocusTarget(
        dialog,
        documentObject?.activeElement ?? null,
        event.shiftKey === true
      );
      event.preventDefault?.();
      if (items.length === 0) {
        if (typeof dialog.focus === "function") dialog.focus();
      } else if (target !== null && typeof target.focus === "function") {
        target.focus();
      }
    };
    documentObject?.addEventListener?.("keydown", onKeyDown);
    return () => {
      documentObject?.removeEventListener?.("keydown", onKeyDown);
      const restore = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (restore !== null && typeof restore.focus === "function") restore.focus();
    };
  }, [open]);
  if (!open) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-dialog-backdrop", onClick: (event) => {
    if (event.target === event.currentTarget) onClose();
  }, children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      ref: dialogRef,
      className: "dsh-trigger-dialog",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": titleId,
      tabIndex: -1,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-trigger-dialog-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { className: "dsh-trigger-dialog-title", id: titleId, children: title }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button, { variant: "icon", "aria-label": closeLabel, onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CloseIcon, {}) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-dialog-body", children }),
        footer === null ? null : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-dialog-foot", children: footer })
      ]
    }
  ) });
}
function Chip({ children, tone = "default", title = void 0, className = "" }) {
  const toneClass = tone === "default" ? "" : ` is-${tone}`;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `dsh-trigger-chip${toneClass}${className === "" ? "" : ` ${className}`}`, title, children });
}

// src/client/styles.js
var STYLE_ELEMENT_ID = "dsh-trigger-styles";
var STYLE_TEXT = `
.dsh-trigger-page {
  display: flex;
  flex-direction: column;
  gap: 18px;
  box-sizing: border-box;
  height: 100%;
  padding: 24px clamp(16px, 3vw, 36px) 40px;
  overflow: auto;
  color: var(--dsw-alias-label-primary, #1f2329);
  background: var(--dsw-alias-bg-base, transparent);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.5;
}
.dsh-trigger-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.dsh-trigger-title-group { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-trigger-title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; }
.dsh-trigger-subtitle { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 12px; }
.dsh-trigger-panel-icon { color: inherit; }
.dsh-trigger-panel-icon.is-active { color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

.dsh-trigger-scope {
  display: inline-flex;
  padding: 2px;
  gap: 2px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.03));
}
.dsh-trigger-scope-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit;
  font-size: 13px;
  padding: 5px 12px;
  border-radius: 7px;
  cursor: pointer;
}
.dsh-trigger-scope-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-scope-btn[aria-pressed='true'] {
  background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-base, #fff));
  color: var(--dsw-alias-label-primary, #1f2329);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
}
.dsh-trigger-scope-btn:disabled { opacity: 0.45; cursor: not-allowed; }

.dsh-trigger-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 30px;
  padding: 4px 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, transparent);
  color: var(--dsw-alias-label-primary, #1f2329);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.dsh-trigger-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.dsh-trigger-btn:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 1px; }
.dsh-trigger-btn-primary {
  border-color: transparent;
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  color: var(--dsw-alias-label-primary-foreground, #fff);
}
.dsh-trigger-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, #3f59d6); }
.dsh-trigger-btn-icon { padding: 4px; width: 30px; }
.dsh-trigger-btn-quiet { border-color: transparent; background: transparent; }
.dsh-trigger-btn-danger { color: var(--dsw-alias-state-error-primary, #d93026); }

.dsh-trigger-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  overflow-x: auto;
}
.dsh-trigger-tab {
  appearance: none;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit;
  font-size: 13px;
  padding: 8px 12px;
  cursor: pointer;
  white-space: nowrap;
}
.dsh-trigger-tab:hover { color: var(--dsw-alias-label-primary, #1f2329); }
.dsh-trigger-tab[aria-selected='true'] {
  color: var(--dsw-alias-label-primary, #1f2329);
  border-bottom-color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font-weight: 600;
}
.dsh-trigger-tab:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: -2px; }

.dsh-trigger-tabpanel { display: flex; flex-direction: column; gap: 16px; }

.dsh-trigger-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1, rgba(255, 255, 255, 0.6));
  overflow: hidden;
}
.dsh-trigger-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 0;
}
.dsh-trigger-card-title { margin: 0; font-size: 13px; font-weight: 600; }
.dsh-trigger-card-sub { margin: 2px 0 0; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; }
.dsh-trigger-card-actions { display: flex; align-items: center; gap: 4px; }
.dsh-trigger-card-body { padding: 10px 14px 14px; min-width: 0; }

.dsh-trigger-dashboard {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr);
  gap: 16px;
  align-items: start;
}
.dsh-trigger-dashboard-main { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.dsh-trigger-dashboard-side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }

.dsh-trigger-cal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-cal-title { margin: 0; font-size: 14px; font-weight: 600; }
.dsh-trigger-cal-controls { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dsh-trigger-seg { display: inline-flex; border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12)); border-radius: 8px; overflow: hidden; }
.dsh-trigger-seg-btn {
  appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit; font-size: 12px; padding: 4px 10px; cursor: pointer;
}
.dsh-trigger-seg-btn[aria-pressed='true'] { background: var(--dsw-alias-bg-layer-3, #fff); color: var(--dsw-alias-label-primary, #1f2329); font-weight: 600; }

.dsh-trigger-cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
  margin-top: 10px;
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 11px;
  text-align: center;
}
.dsh-trigger-cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; margin-top: 4px; }
.dsh-trigger-cal-cell {
  appearance: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 76px;
  padding: 5px 6px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.015));
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
}
.dsh-trigger-cal-cell:hover { border-color: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.16)); }
.dsh-trigger-cal-cell:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 1px; }
.dsh-trigger-cal-cell.is-outside { opacity: 0.45; }
.dsh-trigger-cal-cell.is-today { border-color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-cal-day { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary, #5c626b); }
.dsh-trigger-cal-cell.is-today .dsh-trigger-cal-day { color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-cal-chip {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-3, rgba(0, 0, 0, 0.06));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 10px;
}
.dsh-trigger-cal-chip.is-approx { font-style: italic; }
.dsh-trigger-cal-more { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 10px; }

.dsh-trigger-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin-top: 8px; }
.dsh-trigger-week-day {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 120px;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  border-radius: 8px;
}
.dsh-trigger-week-day.is-today { border-color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-week-head { font-size: 11px; color: var(--dsw-alias-label-secondary, #5c626b); }

.dsh-trigger-list { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-list-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 4px;
  border-radius: 6px;
  min-width: 0;
}
.dsh-trigger-list-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04)); }
.dsh-trigger-row-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.dsh-trigger-row-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.dsh-trigger-row-meta { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-row-time { color: var(--dsw-alias-label-secondary, #5c626b); font-size: 11px; white-space: nowrap; }

.dsh-trigger-stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.dsh-trigger-stat {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02));
}
.dsh-trigger-stat-value { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.dsh-trigger-stat-label { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 10px; }
.dsh-trigger-stat-wide { grid-column: span 2; }
.dsh-trigger-type-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }

.dsh-trigger-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.05));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 10px;
  white-space: nowrap;
}
.dsh-trigger-chip.is-accent { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 14%, transparent); color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-chip.is-muted { color: var(--dsw-alias-label-tertiary, #8a9099); }
.dsh-trigger-chip.is-danger { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d93026) 14%, transparent); color: var(--dsw-alias-state-error-primary, #d93026); }

.dsh-trigger-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 28px 16px;
  text-align: center;
}
.dsh-trigger-empty-art { color: var(--dsw-alias-illustration-detail, var(--dsw-alias-label-tertiary, #8a9099)); opacity: 0.8; }
.dsh-trigger-empty-title { margin: 0; font-size: 14px; font-weight: 600; }
.dsh-trigger-empty-desc { margin: 0; max-width: 42ch; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 12px; }

.dsh-trigger-loading { display: flex; flex-direction: column; gap: 8px; padding: 10px 0; }
.dsh-trigger-skeleton {
  height: 12px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-skeleton, rgba(0, 0, 0, 0.08));
  animation: dsh-trigger-pulse 1.4s ease-in-out infinite;
}
.dsh-trigger-skeleton.is-wide { width: 78%; }
.dsh-trigger-skeleton.is-narrow { width: 46%; }
@keyframes dsh-trigger-pulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
.dsh-trigger-loading-label { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 12px; }

.dsh-trigger-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #d93026) 35%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d93026) 8%, transparent);
  color: var(--dsw-alias-state-error-primary, #d93026);
  font-size: 12px;
}
.dsh-trigger-error-text { min-width: 0; overflow-wrap: anywhere; }
.dsh-trigger-error-actions { display: flex; gap: 6px; flex: 0 0 auto; }

.dsh-trigger-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.38);
}
.dsh-trigger-dialog {
  width: min(520px, 100%);
  max-height: min(70vh, 640px);
  display: flex;
  flex-direction: column;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.1));
  border-radius: 12px;
  background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-base, #fff));
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.22);
  overflow: hidden;
}
.dsh-trigger-dialog:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }
.dsh-trigger-dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08)); }
.dsh-trigger-dialog-title { margin: 0; font-size: 14px; font-weight: 600; }
.dsh-trigger-dialog-body { padding: 12px 16px; overflow: auto; }
.dsh-trigger-dialog-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px; border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08)); }

.dsh-trigger-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 34px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.2));
  cursor: pointer;
  transition: background 120ms ease;
}
.dsh-trigger-switch[aria-checked='true'] { background: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-switch:disabled { opacity: 0.5; cursor: not-allowed; }
.dsh-trigger-switch-knob { width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25); transition: transform 120ms ease; }
.dsh-trigger-switch[aria-checked='true'] .dsh-trigger-switch-knob { transform: translateX(14px); }

.dsh-trigger-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.dsh-trigger-table th, .dsh-trigger-table td { padding: 6px 8px; text-align: left; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06)); }
.dsh-trigger-table th { color: var(--dsw-alias-label-tertiary, #8a9099); font-weight: 500; font-size: 11px; }
.dsh-trigger-table tbody tr:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.03)); }

.dsh-trigger-placeholder {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 24px;
  border: 1px dashed var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14));
  border-radius: 12px;
  color: var(--dsw-alias-label-secondary, #5c626b);
}
.dsh-trigger-placeholder-title { margin: 0; font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary, #1f2329); }
.dsh-trigger-placeholder-desc { margin: 0; font-size: 12px; max-width: 70ch; }

.dsh-trigger-legend { display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; }
.dsh-trigger-footnote { margin: 0; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; }

.dsh-trigger-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 720px) {
  .dsh-trigger-page { padding: 16px 12px 32px; }
  .dsh-trigger-dashboard { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-dashboard-main, .dsh-trigger-dashboard-side { gap: 12px; }
  .dsh-trigger-cal-cell { min-height: 58px; padding: 3px 4px; }
  .dsh-trigger-cal-chip { display: none; }
  .dsh-trigger-cal-more { font-size: 9px; }
  .dsh-trigger-week { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-week-day { min-height: 0; }
  .dsh-trigger-header { align-items: stretch; }
}
`;
function injectStyles(documentObject = globalThis.document) {
  if (documentObject === null || documentObject === void 0 || !documentObject.head) {
    return () => {
    };
  }
  const existing = documentObject.getElementById?.(STYLE_ELEMENT_ID);
  if (existing !== null && existing !== void 0) return () => {
  };
  const element = documentObject.createElement("style");
  element.id = STYLE_ELEMENT_ID;
  element.setAttribute("data-plugin", "dsh-trigger");
  element.textContent = STYLE_TEXT;
  documentObject.head.appendChild(element);
  return () => {
    element.remove();
  };
}

// src/client/manager/ManagerPage.jsx
var import_react4 = require("react");

// src/client/shared/format.js
var MINUTE_MS = 60 * 1e3;
var HOUR_MS = 60 * MINUTE_MS;
var DAY_MS2 = 24 * HOUR_MS;
var EN_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
];
var EN_MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
var DASH = "\u2014";
function validDate(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
function pad22(value) {
  return String(value).padStart(2, "0");
}
function formatDateTime(ms, locale = "zh") {
  const date = validDate(ms);
  if (date === null) return DASH;
  const time = `${pad22(date.getHours())}:${pad22(date.getMinutes())}`;
  if (locale === "en") {
    return `${EN_MONTHS_SHORT[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} ${time}`;
  }
  return `${date.getFullYear()}-${pad22(date.getMonth() + 1)}-${pad22(date.getDate())} ${time}`;
}
function formatMonthTitle(year, month, locale = "zh") {
  if (locale === "en") return `${EN_MONTHS_LONG[month] ?? ""} ${year}`;
  return `${year} \u5E74 ${month + 1} \u6708`;
}
function dayNumber(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}
function formatRelative(ms, now, t) {
  const target = validDate(ms);
  const reference = validDate(now);
  if (target === null || reference === null) return t("common.none");
  const delta = ms - now;
  const abs = Math.abs(delta);
  if (abs < MINUTE_MS) return t("time.justNow");
  const days = Math.round((dayNumber(target) - dayNumber(reference)) / DAY_MS2);
  if (days === 1) return t("time.tomorrow");
  if (days === -1) return t("time.yesterday");
  if (abs < HOUR_MS) {
    const count2 = Math.max(1, Math.round(abs / MINUTE_MS));
    return delta < 0 ? t("time.minutesAgo", { count: count2 }) : t("time.inMinutes", { count: count2 });
  }
  if (abs < DAY_MS2) {
    const count2 = Math.max(1, Math.round(abs / HOUR_MS));
    return delta < 0 ? t("time.hoursAgo", { count: count2 }) : t("time.inHours", { count: count2 });
  }
  const count = Math.max(2, Math.round(abs / DAY_MS2));
  return delta < 0 ? t("time.daysAgo", { count }) : t("time.inDays", { count });
}
function formatCount(value, locale = "zh") {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : 0;
  return new Intl.NumberFormat(locale === "en" ? "en-US" : "zh-CN").format(number);
}
function nextRunLabel(entry, now, t) {
  if (entry === null || entry === void 0) return DASH;
  const nextAt = (
    /** @type {{ nextAt?: unknown }} */
    entry.nextAt
  );
  if (typeof nextAt !== "number" || !Number.isFinite(nextAt)) return DASH;
  const label = formatRelative(nextAt, now, t);
  return (
    /** @type {{ nextApproximate?: boolean }} */
    entry.nextApproximate === true ? `~${label}` : label
  );
}
function errorLabel(t, code) {
  const key = `error.${code ?? "unknown"}`;
  const text = t(key);
  return text === key ? t("error.unknown") : text;
}
function taskLabel(task) {
  if (task === null || task === void 0) return "";
  if (typeof task.name === "string" && task.name !== "") return task.name;
  if (typeof task.taskId === "string") return task.taskId.slice(0, 8);
  return "";
}
function sessionLabel(sessionId) {
  return typeof sessionId === "string" ? sessionId.slice(0, 8) : "";
}

// src/client/shared/hooks.js
var import_react2 = require("react");
var NOOP_SUBSCRIBE = () => () => {
};
var ZH_SNAPSHOT = () => "zh";
function useCatalog(storeOrHooks) {
  const hooks = storeOrHooks?.hooks?.catalog ?? storeOrHooks;
  return (0, import_react2.useSyncExternalStore)(hooks.subscribe, hooks.getSnapshot, hooks.getSnapshot);
}
function useLocale(localeService) {
  const subscribe = (0, import_react2.useMemo)(
    () => localeService === null || localeService === void 0 ? NOOP_SUBSCRIBE : (listener) => localeService.subscribe(listener),
    [localeService]
  );
  const getSnapshot = (0, import_react2.useMemo)(
    () => localeService === null || localeService === void 0 ? ZH_SNAPSHOT : () => localeService.getSnapshot().active,
    [localeService]
  );
  const active = (0, import_react2.useSyncExternalStore)(subscribe, getSnapshot, ZH_SNAPSHOT);
  return active === "en" ? "en" : "zh";
}
function useNow(intervalMs = 3e4) {
  const [now, setNow] = (0, import_react2.useState)(() => Date.now());
  (0, import_react2.useEffect)(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

// src/client/dashboard/Dashboard.jsx
var import_react3 = require("react");

// src/client/dashboard/CalendarView.jsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
function CalendarView({
  view,
  cursor,
  buckets,
  now,
  t,
  locale,
  onViewChange,
  onCursorChange,
  onSelectDay
}) {
  const today = new Date(now);
  const month = view === "month";
  function shift(direction) {
    onCursorChange(month ? addMonths(cursor, direction) : addDays(cursor, direction * 7));
  }
  function select(date) {
    const key = dayKey(date);
    onSelectDay({ date, key, bucket: buckets.get(key) ?? null });
  }
  function renderChips(bucket) {
    if (bucket === null || bucket === void 0) return null;
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
      bucket.items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
        "span",
        {
          className: `dsh-trigger-cal-chip${item.approximate === true ? " is-approx" : ""}`,
          title: item.approximate === true ? t("common.approximateHint") : void 0,
          children: [
            item.approximate === true ? "~" : "",
            typeof item.name === "string" && item.name !== "" ? item.name : String(item.taskId).slice(0, 8)
          ]
        },
        `${item.taskId}:${item.at}`
      )),
      bucket.overflow > 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-trigger-cal-more", children: t("common.more", { count: bucket.overflow }) }) : null
    ] });
  }
  const label = month ? formatMonthTitle(cursor.getFullYear(), cursor.getMonth(), locale) : `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-trigger-calendar", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-trigger-cal-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h3", { className: "dsh-trigger-cal-title", children: label }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-trigger-cal-controls", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Button, { variant: "icon", "aria-label": t("calendar.prev"), onClick: () => shift(-1), children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ChevronLeftIcon, {}) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Button, { variant: "quiet", onClick: () => onCursorChange(new Date(now)), children: t("common.today") }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Button, { variant: "icon", "aria-label": t("calendar.next"), onClick: () => shift(1), children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ChevronRightIcon, {}) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-trigger-seg", role: "group", "aria-label": t("calendar.month"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "button",
            {
              type: "button",
              className: "dsh-trigger-seg-btn",
              "aria-pressed": month,
              onClick: () => onViewChange("month"),
              children: t("calendar.month")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "button",
            {
              type: "button",
              className: "dsh-trigger-seg-btn",
              "aria-pressed": !month,
              onClick: () => onViewChange("week"),
              children: t("calendar.week")
            }
          )
        ] })
      ] })
    ] }),
    month ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-trigger-cal-weekdays", "aria-hidden": "true", children: WEEKDAY_KEYS.map((key) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: t(`calendar.weekday.${key}`) }, key)) }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-trigger-cal-grid", children: monthGrid(cursor.getFullYear(), cursor.getMonth(), 1).map((date) => {
        const key = dayKey(date);
        const bucket = buckets.get(key) ?? null;
        const outside = date.getMonth() !== cursor.getMonth();
        return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
          "button",
          {
            type: "button",
            className: [
              "dsh-trigger-cal-cell",
              outside ? "is-outside" : "",
              isSameDay(date, today) ? "is-today" : ""
            ].filter(Boolean).join(" "),
            "aria-label": t("a11y.calendarCell", {
              date: `${date.getMonth() + 1}/${date.getDate()}`,
              count: bucket === null ? 0 : bucket.total
            }),
            onClick: () => select(date),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-trigger-cal-day", children: date.getDate() }),
              renderChips(bucket)
            ]
          },
          key
        );
      }) })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-trigger-week", children: weekGrid(cursor, 1).map((date) => {
      const key = dayKey(date);
      const bucket = buckets.get(key) ?? null;
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
        "div",
        {
          className: `dsh-trigger-week-day${isSameDay(date, today) ? " is-today" : ""}`,
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
              "button",
              {
                type: "button",
                className: "dsh-trigger-btn dsh-trigger-btn-quiet dsh-trigger-week-head",
                onClick: () => select(date),
                children: [
                  t(`calendar.weekday.${WEEKDAY_KEYS[(date.getDay() + 6) % 7]}`),
                  " ",
                  date.getMonth() + 1,
                  "/",
                  date.getDate()
                ]
              }
            ),
            renderChips(bucket)
          ]
        },
        key
      );
    }) })
  ] });
}

// src/client/dashboard/widgets.jsx
var import_jsx_runtime3 = require("react/jsx-runtime");
function DelayCard({ items, now, t, locale, onSelect = void 0 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Card, { title: t("dashboard.delayTitle"), children: items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Empty, { icon: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(TriggerIcon, { size: 28 }), title: t("dashboard.delayEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("ul", { className: "dsh-trigger-list", children: items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
    "div",
    {
      className: "dsh-trigger-list-row",
      role: onSelect === void 0 ? void 0 : "button",
      tabIndex: onSelect === void 0 ? void 0 : 0,
      onClick: onSelect === void 0 ? void 0 : () => onSelect(item),
      onKeyDown: onSelect === void 0 ? void 0 : (event) => {
        if (event.key === "Enter" || event.key === " ") onSelect(item);
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "dsh-trigger-row-main", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-trigger-row-name", children: taskLabel(item) }),
          item.sessionId === null || item.sessionId === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "dsh-trigger-row-meta", children: [
            t("widget.session"),
            " \xB7 ",
            sessionLabel(item.sessionId)
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-trigger-row-time", title: formatDateTime(item.fireAt, locale), children: nextRunLabel({ nextAt: item.fireAt, nextApproximate: false }, now, t) })
      ]
    }
  ) }, `${item.taskId}:${item.fireAt}`)) }) });
}
function NextRunsCard({ items, now, t, locale, onSelect = void 0 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Card, { title: t("dashboard.nextTitle"), children: items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Empty, { icon: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(CalendarIcon, { size: 28 }), title: t("dashboard.nextEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("ul", { className: "dsh-trigger-list", children: items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
    "div",
    {
      className: "dsh-trigger-list-row",
      role: onSelect === void 0 ? void 0 : "button",
      tabIndex: onSelect === void 0 ? void 0 : 0,
      onClick: onSelect === void 0 ? void 0 : () => onSelect(item),
      onKeyDown: onSelect === void 0 ? void 0 : (event) => {
        if (event.key === "Enter" || event.key === " ") onSelect(item);
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "dsh-trigger-row-main", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-trigger-row-name", children: taskLabel(item) }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-trigger-row-meta", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Chip, { tone: "muted", children: t(`triggerType.${item.triggerType}`) }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-trigger-row-time", title: formatDateTime(item.nextAt, locale), children: nextRunLabel(item, now, t) })
      ]
    }
  ) }, `${item.taskId}:${item.nextAt}`)) }) });
}
function StatsCard({ stats, t, locale }) {
  const entries = Object.entries(stats?.byTriggerType ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const cells = [
    ["stats.total", stats?.total],
    ["stats.active", stats?.active],
    ["stats.paused", stats?.paused],
    ["stats.sessions", stats?.sessions],
    ["stats.executedToday", stats?.executedToday],
    ["stats.executedTotal", stats?.executedTotal]
  ];
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(Card, { title: t("dashboard.statsTitle"), children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-trigger-stats", children: cells.map(([key, value]) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-trigger-stat", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-trigger-stat-value", children: formatCount(value, locale) }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-trigger-stat-label", children: t(key) })
    ] }, key)) }),
    entries.length === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_jsx_runtime3.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-trigger-card-sub", children: t("stats.byType") }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "dsh-trigger-type-chips", children: entries.map(([type, count]) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(Chip, { children: [
        t(`triggerType.${type}`),
        " \xB7 ",
        formatCount(count, locale)
      ] }, type)) })
    ] })
  ] });
}

// src/client/dashboard/Dashboard.jsx
var import_jsx_runtime4 = require("react/jsx-runtime");
function Dashboard({ store, snapshot, t, locale, onCreateTask = void 0 }) {
  const now = useNow(3e4);
  const [view, setView] = (0, import_react3.useState)("month");
  const [cursor, setCursor] = (0, import_react3.useState)(() => new Date(now));
  const [selectedDay, setSelectedDay] = (0, import_react3.useState)(null);
  const range = (0, import_react3.useMemo)(
    () => view === "month" ? monthRange(cursor.getFullYear(), cursor.getMonth(), 1) : weekRange(cursor, 1),
    [view, cursor]
  );
  (0, import_react3.useEffect)(() => {
    store.setRange(range);
  }, [store, range.from, range.to]);
  const dashboard = snapshot.dashboard;
  const occurrences = dashboard?.occurrences ?? [];
  const buckets = (0, import_react3.useMemo)(
    () => occurrencesToCells(occurrences, null, { maxPerCell: view === "month" ? 3 : 50 }),
    [occurrences, view]
  );
  if (dashboard === null || dashboard === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(import_jsx_runtime4.Fragment, { children: [
      snapshot.status === "error" && snapshot.error !== null ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
        ErrorBar,
        {
          error: snapshot.error,
          label: errorLabel(t, snapshot.error.code),
          onRetry: () => store.refreshNow(),
          retryLabel: t("common.retry")
        }
      ) : null,
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Loading, { label: t("loading.dashboard"), lines: 5 }) })
    ] });
  }
  const stats = dashboard.stats;
  const isEmpty = (stats?.total ?? 0) === 0;
  const dayTitle = selectedDay === null ? "" : formatDateTime(selectedDay.date.getTime(), locale);
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(import_jsx_runtime4.Fragment, { children: [
    snapshot.error === null ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
      ErrorBar,
      {
        error: snapshot.error,
        label: errorLabel(t, snapshot.error.code),
        onRetry: () => store.refreshNow(),
        retryLabel: t("common.retry")
      }
    ),
    isEmpty ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
      Empty,
      {
        icon: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(CalendarIcon, { size: 40 }),
        title: t(snapshot.scope === "session" ? "dashboard.emptyTitleSession" : "dashboard.emptyTitleGlobal"),
        description: t(snapshot.scope === "session" ? "dashboard.emptyDescriptionSession" : "dashboard.emptyDescriptionGlobal"),
        action: onCreateTask === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { variant: "primary", onClick: onCreateTask, children: t("dashboard.emptyAction") })
      }
    ) }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-trigger-dashboard", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-trigger-dashboard-main", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
          CalendarView,
          {
            view,
            cursor,
            buckets,
            now,
            t,
            locale,
            onViewChange: setView,
            onCursorChange: setCursor,
            onSelectDay: setSelectedDay
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-trigger-footnote", children: t("dashboard.hint") }),
        snapshot.consecutiveErrors > 3 ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-trigger-footnote", role: "status", children: t("dashboard.pollDegraded") }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-trigger-dashboard-side", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(DelayCard, { items: dashboard.delays ?? [], now, t, locale }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(NextRunsCard, { items: dashboard.nextRuns ?? [], now, t, locale }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(StatsCard, { stats, t, locale })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
      Dialog,
      {
        open: selectedDay !== null,
        title: t("calendar.dayTitle", { date: dayTitle }),
        onClose: () => setSelectedDay(null),
        closeLabel: t("dialog.close"),
        children: selectedDay === null || selectedDay.bucket === null ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Empty, { icon: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(CalendarIcon, { size: 28 }), title: t("calendar.dayEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("ul", { className: "dsh-trigger-list", children: selectedDay.bucket.items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("li", { className: "dsh-trigger-list-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "dsh-trigger-row-main", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "dsh-trigger-row-name", children: [
              item.approximate === true ? "~" : "",
              typeof item.name === "string" && item.name !== "" ? item.name : String(item.taskId).slice(0, 8)
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "dsh-trigger-row-meta", children: [
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Chip, { tone: "muted", children: t(`triggerType.${item.triggerType}`) }),
              item.approximate === true ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Chip, { title: t("common.approximateHint"), children: t("common.approximate") }) : null
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dsh-trigger-row-time", children: formatDateTime(item.at, locale) })
        ] }, `${item.taskId}:${item.at}`)) })
      }
    )
  ] });
}

// src/client/manager/tabs.js
var PLACEHOLDER_BATCH = Object.freeze({
  tasks: "P4",
  records: "P5",
  variables: "P6",
  pools: "P6",
  security: "P6"
});
var TABS = Object.freeze([
  Object.freeze({ key: "dashboard", labelKey: "tabs.dashboard" }),
  Object.freeze({ key: "tasks", labelKey: "tabs.tasks" }),
  Object.freeze({ key: "records", labelKey: "tabs.records" }),
  Object.freeze({ key: "variables", labelKey: "tabs.variables" }),
  Object.freeze({ key: "pools", labelKey: "tabs.pools" }),
  Object.freeze({ key: "security", labelKey: "tabs.security" })
]);
var DEFAULT_TAB = "dashboard";
function placeholderBatchFor(key) {
  return PLACEHOLDER_BATCH[key] ?? null;
}
function placeholderKeyFor(key) {
  return placeholderBatchFor(key) === null ? null : `placeholder.${key}`;
}

// src/client/manager/ManagerPage.jsx
var import_jsx_runtime5 = require("react/jsx-runtime");
function PlaceholderTab({ tabKey, t }) {
  const batch = placeholderBatchFor(tabKey);
  const descriptionKey = placeholderKeyFor(tabKey);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    Card,
    {
      title: t(`placeholder.batch`, { batch }),
      subtitle: t(tabKey === "dashboard" ? "tabs.dashboard" : `tabs.${tabKey}`),
      children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "dsh-trigger-placeholder", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "dsh-trigger-placeholder-desc", children: descriptionKey === null ? "" : t(descriptionKey) }) })
    }
  );
}
function ManagerPage({ store, t, getCurrentSessionId = void 0, localeService = void 0 }) {
  const snapshot = useCatalog(store);
  const [tab, setTab] = (0, import_react4.useState)(DEFAULT_TAB);
  const [sessionId, setSessionId] = (0, import_react4.useState)(() => readCurrentSessionId(getCurrentSessionId));
  (0, import_react4.useEffect)(() => {
    const sync = () => setSessionId(readCurrentSessionId(getCurrentSessionId));
    sync();
    const windowObject = typeof window === "undefined" ? null : window;
    const documentObject = typeof document === "undefined" ? null : document;
    const onFocus = () => sync();
    const onVisibilityChange = () => {
      if (documentObject === null || documentObject.visibilityState !== "hidden") sync();
    };
    windowObject?.addEventListener?.("focus", onFocus);
    documentObject?.addEventListener?.("visibilitychange", onVisibilityChange);
    return () => {
      windowObject?.removeEventListener?.("focus", onFocus);
      documentObject?.removeEventListener?.("visibilitychange", onVisibilityChange);
    };
  }, [getCurrentSessionId]);
  (0, import_react4.useEffect)(() => {
    store.setScope(scopeForSessionId(sessionId));
    store.start();
    return () => store.stop();
  }, [store, sessionId]);
  const locale = useLocale(localeService);
  const tabs = TABS.map((definition) => ({
    key: definition.key,
    label: t(definition.labelKey)
  }));
  const scope = snapshot.scope;
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-trigger-page", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("header", { className: "dsh-trigger-header", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-trigger-title-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("h1", { className: "dsh-trigger-title", children: t("manager.title") }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dsh-trigger-subtitle", children: t("manager.subtitle") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-trigger-actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "dsh-trigger-scope", role: "group", "aria-label": t("scope.label"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "button",
            {
              type: "button",
              className: "dsh-trigger-scope-btn",
              "aria-pressed": scope === "session",
              disabled: sessionId === null,
              title: sessionId === null ? t("scope.noSession") : void 0,
              onClick: () => {
                if (sessionId !== null) store.setScope({ kind: "session", sessionId });
              },
              children: t("scope.current")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "button",
            {
              type: "button",
              className: "dsh-trigger-scope-btn",
              "aria-pressed": scope === "global",
              onClick: () => store.setScope({ kind: "global" }),
              children: t("scope.global")
            }
          )
        ] }),
        sessionId === null ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Chip, { tone: "muted", title: t("scope.noSession"), children: t("scope.global") }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Chip, { tone: "muted", children: t("scope.sessionChip", { id: sessionId.slice(0, 8) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "dsh-trigger-legend", title: t("common.approximateHint"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Chip, { tone: "accent", children: t("common.approximate") }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: t("dashboard.legend") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          Button,
          {
            variant: "icon",
            "aria-label": t("common.refresh"),
            title: t("common.refresh"),
            onClick: () => store.refreshNow(),
            children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(RefreshIcon, {})
          }
        ),
        snapshot.lastUpdated === null ? null : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "dsh-trigger-footnote", children: t("common.updatedAt", { time: formatDateTime(snapshot.lastUpdated, locale) }) })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Tabs, { tabs, value: tab, onChange: setTab, ariaLabel: t("tabs.aria") }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      "div",
      {
        className: "dsh-trigger-tabpanel",
        role: "tabpanel",
        id: `dsh-trigger-panel-${tab}`,
        "aria-labelledby": `dsh-trigger-tab-${tab}`,
        children: tab === "dashboard" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          Dashboard,
          {
            store,
            snapshot,
            t,
            locale
          }
        ) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(PlaceholderTab, { tabKey: tab, t })
      }
    )
  ] });
}

// src/client/index.jsx
var PANEL_KEY = "triggers";
var inject = ["remote", "slots", "locale"];
function safeT(translate) {
  return (key, params) => {
    try {
      const text = translate(key, params);
      return typeof text === "string" && text !== "" ? text : key;
    } catch {
      return key;
    }
  };
}
function keep(disposers, dispose) {
  if (typeof dispose === "function") disposers.push(dispose);
}
async function releaseAll(disposers) {
  for (const dispose of disposers.splice(0).reverse()) {
    try {
      await dispose();
    } catch {
    }
  }
}
async function apply(ctx) {
  const disposers = [];
  let disposeRemote = null;
  let fiber = null;
  try {
    disposeRemote = await ctx.remote.$mount({
      package: REMOTE_PACKAGE,
      descriptors: buildInvocations(strictCodec)
    });
    fiber = ctx.inject(["remote.trigger", "slots", "locale"], (child) => {
      const t = safeT(child.locale.bind(MANAGER_NS));
      const tPanel = safeT(child.locale.bind(NS));
      keep(disposers, child.locale.register(NS, DICTIONARIES));
      keep(disposers, child.locale.register(MANAGER_NS, DICTIONARIES));
      keep(disposers, injectStyles());
      const remote = createTriggerRemote({ ctx: child });
      const store = createTriggerStore({
        remote,
        visibility: typeof document === "undefined" ? null : document
      });
      keep(disposers, () => store.dispose());
      keep(
        disposers,
        attachRefreshSignals({
          store,
          windowObject: typeof window === "undefined" ? null : window,
          context: child
        })
      );
      keep(
        disposers,
        child.slots.inject("sidebar.panellist", () => child.slots.register({
          name: "sidebar.panellist",
          id: PANEL_KEY,
          order: 20,
          locale: NS,
          label: () => tPanel("panel.title")
        }, TriggerPanelIcon))
      );
      keep(
        disposers,
        child.slots.inject("main", () => child.slots.register({
          name: "main",
          key: PANEL_KEY,
          locale: MANAGER_NS,
          inject: () => ({
            store,
            t,
            localeService: child.locale,
            getCurrentSessionId: () => resolveActiveSessionId(child)
          })
        }, ManagerPage))
      );
    });
    await fiber;
  } catch (error) {
    await releaseAll(disposers);
    try {
      await fiber?.dispose?.();
      await disposeRemote?.();
    } catch {
    }
    throw error;
  }
  let cleaned = false;
  return async () => {
    if (cleaned) return;
    cleaned = true;
    await releaseAll(disposers);
    try {
      await fiber?.dispose?.();
    } catch {
    }
    try {
      await disposeRemote?.();
    } catch {
    }
  };
}
exports.apply = apply;
exports.inject = inject;
return module.exports; } });
