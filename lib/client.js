window.__ModuleLoader__.load({ id: 'dsh-trigger-task', factory: (require) => {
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
  SESSION_PANEL_ID: () => SESSION_PANEL_ID,
  SESSION_PANEL_KIND: () => SESSION_PANEL_KIND,
  apply: () => apply,
  inject: () => inject,
  resolveActiveSessionId: () => resolveActiveSessionId,
  resolveSessionLabel: () => resolveSessionLabel
});
module.exports = __toCommonJS(index_exports);

// src/ui-api/remote-spec.js
var REMOTE_PACKAGE = "dsh-trigger-task";
var REMOTE_NAMESPACE = "trigger";
var INVOCATION_SPECS = Object.freeze([
  // —— 读（14）——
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
  Object.freeze({
    method: "kv",
    parameters: Object.freeze([["request", "KvRequest"]]),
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
  // —— 写（13）——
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
    method: "kvSet",
    parameters: Object.freeze([["request", "KvSetRequest"]]),
    result: "Json"
  }),
  Object.freeze({
    method: "kvDelete",
    parameters: Object.freeze([["request", "KvDeleteRequest"]]),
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
  "tabs.tasks": "Trigger list",
  "tabs.sessions": "Sessions",
  "tabs.records": "Records",
  "tabs.variables": "Variables",
  "tabs.kv": "Key-value",
  "tabs.pools": "Pools",
  "tabs.security": "Security",
  "sessions.hint": "Sessions with at least one enabled trigger. Click a row to open that session's trigger page.",
  "sessions.empty": "No active session triggers yet",
  "sessions.emptyDesc": "Create a trigger inside a session and it will be summarized here by session.",
  "sessions.col.session": "Session",
  "sessions.col.active": "Enabled",
  "sessions.col.total": "Tasks",
  "sessions.col.nextAt": "Next run",
  "sessions.unknown": "Untitled session",
  "tabs.aria": "Management pages",
  "tabs.calendar": "Calendar",
  "scope.globalFixed": "Global triggers",
  "calendar.selectedDayTitle": "Triggers on {date}",
  "calendar.dayEmpty": "No triggers on this day.",
  "calendar.delaySection": "Waiting tasks",
  "calendar.probesSection": "Probe triggers",
  "calendar.recentSection": "Upcoming time triggers",
  "calendar.probeCount": "{count} probes",
  "config.sectionTrigger": "Trigger",
  "config.sectionFilter": "Filter",
  "config.sectionDelay": "Delay",
  "config.sectionActions": "Actions",
  "config.createTitle": "New trigger",
  "config.sessionLine": "Session: {label}",
  "config.viewTitle": "Trigger settings",
  "config.name": "Trigger name",
  "config.namePlaceholder": "Empty uses the first 8 characters of the task id",
  "config.enabled": "Enabled",
  "config.triggerType": "Trigger type",
  "config.filter": "Filter",
  "config.openFilterEditor": "Configure filter",
  "config.delay": "Optional delay",
  "config.delayValue": "Delay",
  "config.delayUnit": "Unit",
  "config.unit.ms": "ms",
  "config.unit.s": "s",
  "config.unit.minute": "min",
  "config.unit.hour": "h",
  "config.unit.day": "d",
  "config.actions": "Actions",
  "config.openActionEditor": "Configure actions",
  "config.records": "Execution records",
  "config.edit": "Edit",
  "config.save": "Save",
  "config.exit": "Exit",
  "config.delete": "Delete",
  "config.deleteConfirmTitle": "Delete trigger",
  "config.deleteConfirmDescription": "This cannot be undone. Delete \u201C{name}\u201D?",
  "config.unsavedTitle": "Discard unsaved changes?",
  "config.unsavedDescription": "The changes will be lost if you close now.",
  "config.unsavedConfirm": "Discard",
  "config.unsavedCancel": "Keep editing",
  "config.events": "Events",
  "config.eventsPlaceholder": "Event name (bare or full)",
  "config.addEvent": "Add event",
  "config.variableName": "Variable name",
  "config.contextLine": "Trigger: {name}  Session: {scope}",
  "config.untitledTask": "Untitled trigger",
  "config.filterSummaryEmpty": "Not configured (always passes)",
  "config.filterExpression": "Filter expression",
  "config.filterPlaceholder": "e.g. time.hour >= 9 && probe.ok == true",
  "config.filterVisualHint": "Visual configuration overwrites the input above with the generated expression; you can also edit it directly.",
  "config.actionsSummaryEmpty": "No actions configured",
  "config.actionsSummary": "{count} action(s): {kinds}",
  "config.actionsExpression": "Action expression",
  "config.actionsPlaceholder": 'Action statements, e.g. sendEvent("x"); flag = 1',
  "config.actionsVisualHint": "Visual configuration overwrites the input above with the generated statements; you can also edit them directly.",
  "actionEditor.title": "Action settings",
  "actionEditor.empty": "No actions yet; pick a kind below and add one.",
  "actionEditor.pick": "Choose an action",
  "actionEditor.add": "Add",
  "actionEditor.update": "Save action",
  "actionEditor.cancelEdit": "Cancel edit",
  "actionEditor.rowHint": "Click to edit this action",
  "actionEditor.expressionNote": "Expression actions run verbatim as advanced usage; syntax is checked before saving.",
  "actionEditor.globalSendPrompt": "Global tasks cannot send prompts (no session to deliver to).",
  "actionEditor.eventRequired": "Event name is required",
  "actionEditor.promptRequired": "Prompt text is required",
  "actionEditor.poolRequired": "Event pool name is required",
  "actionEditor.countInvalid": "Count must be a positive integer",
  "actionEditor.varRequired": "Variable name is required",
  "actionEditor.expressionRequired": "Assignment expression is required",
  "actionEditor.varInvalid": "Variable name or assignment expression is invalid",
  "actionEditor.kvKeyInvalid": "KV keys allow letters, digits, underscores and dots, and cannot end with a dot (\u2264128 bytes)",
  "actionEditor.kvExpressionRequired": "KV value expression is required",
  "actionEditor.kvExpressionInvalid": "KV value expression is invalid (a single expression is required)",
  "actionEditor.kvKeyHint": "A bare key targets this task's scope; pick an existing key or type a new one",
  "actionEditor.kvKeyPlaceholder": "e.g. weather.last",
  "actionEditor.kvExpressionHint": 'Saves as storeKey("key", expression); use readKey(...) to read',
  "actionEditor.sourceInvalid": "Expression source is invalid (a call or assignment is required)",
  "actionEditor.kindInvalid": "Unknown action kind",
  "filterEditor.title": "Filter settings",
  "filterEditor.mode": "Combine with",
  "filterEditor.and": "AND (all must pass)",
  "filterEditor.or": "OR (any may pass)",
  "filterEditor.andShort": "and",
  "filterEditor.orShort": "or",
  "filterEditor.empty": "No conditions yet; saving means \u201Calways pass\u201D.",
  "filterEditor.left": "Left value (variable/literal)",
  "filterEditor.op": "Operator",
  "filterEditor.right": "Right value (variable/literal)",
  "filterEditor.addTitle": "Add condition",
  "filterEditor.add": "Add",
  "filterEditor.update": "Save condition",
  "filterEditor.cancelEdit": "Cancel edit",
  "filterEditor.invalid": "Both sides are required",
  "filterEditor.rowHint": "Click to edit this condition",
  "filterEditor.remove": "Remove condition",
  "filterEditor.hint": "Only simple comparisons are supported, all joined with AND or all with OR (no parentheses).",
  "filterEditor.rawTitle": "Raw expression (not visualisable)",
  "filterEditor.rawHint": "The current filter is not a simple AND/OR list, so the raw expression is kept; adding visual conditions replaces it on save.",
  "config.basicSection": "Basics",
  "config.timeSection": "Trigger settings",
  "sessionPanel.title": "Triggers",
  "sessionPanel.untitled": "Untitled session",
  "sessionPanel.openGlobal": "Global triggers",
  "sessionPanel.page.calendar": "Calendar",
  "sessionPanel.page.list": "Trigger list",
  "sessionPanel.page.variables": "Variables",
  "sessionPanel.page.kv": "Key-value",
  "sessionPanel.page.records": "Records",
  "sessionPanel.globalVar": "Global",
  "composer.calendarTitle": "Session trigger calendar",
  "scope.label": "Scope",
  "scope.currentShort": "This session",
  "scope.globalShort": "Global tasks",
  "scope.showingGlobal": "Scope: global tasks",
  "scope.showingSession": "Session: {label}",
  "scope.unknownSession": "unknown session",
  "scope.openGlobal": "View global tasks",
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
  "common.yes": "Yes",
  "common.no": "No",
  "common.updatedAt": "Updated {time}",
  "common.more": "+{count}",
  "common.approximate": "approx.",
  "common.approximateHint": "Random or polled trigger; time is not exact",
  "common.unknownError": "Unknown error",
  "dashboard.title": "Dashboard",
  "dashboard.delayTitle": "Waiting tasks",
  "dashboard.delayEmpty": "No task is waiting",
  "dashboard.nextTitle": "Next runs",
  "dashboard.nextEmpty": "Nothing scheduled",
  "dashboard.statsTitle": "Task statistics",
  "dashboard.emptyTitle": "No triggers yet",
  "dashboard.emptyTitleSession": "No triggers in this session yet",
  "dashboard.emptyTitleGlobal": "No global triggers yet",
  "dashboard.emptyDescription": "Create your first trigger on the Tasks page to see the calendar, waiting tasks and statistics here.",
  "dashboard.emptyDescriptionSession": "Create the first trigger in this session to see the calendar, waiting tasks and statistics here.",
  "dashboard.emptyDescriptionGlobal": "Create a global or session trigger to see the aggregated calendar, waiting tasks and statistics here.",
  "dashboard.emptyAction": "Create task",
  "dashboard.legend": "~ = approximate time",
  "dashboard.hint": "Refreshes when you enter the page or modify tasks; use Refresh for external changes",
  "dashboard.pollDegraded": "Auto refresh is degraded; retrying",
  "calendar.month": "Month",
  "calendar.week": "Week",
  "calendar.prev": "Previous",
  "calendar.next": "Next",
  "calendar.dayTitle": "Schedule for {date}",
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
  "triggerType.after": "Wait",
  "triggerType.periodic": "Periodic",
  "triggerType.cron": "Cron",
  "triggerType.event": "Event",
  "triggerType.variable": "Variable",
  "triggerType.keyword": "Keyword",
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
  "tasks.title": "Tasks",
  "tasks.new": "New task",
  "tasks.search": "Search",
  "tasks.searchPlaceholder": "Search name or task ID",
  "tasks.typeFilter": "Trigger type",
  "tasks.statusFilter": "Status",
  "tasks.sort": "Sort",
  "tasks.sort.nextAt": "Next run",
  "tasks.sort.name": "Name",
  "tasks.sort.type": "Type",
  "tasks.status.all": "All",
  "tasks.status.available": "Enabled",
  "tasks.status.paused": "Paused",
  "tasks.count": "{count} tasks",
  "tasks.loading": "Loading tasks\u2026",
  "tasks.emptyTitle": "No tasks yet",
  "tasks.emptyDescription": "Create your first task to manage availability, run it now or delete it here.",
  "tasks.emptyAction": "Create the first task",
  "tasks.emptyFilteredTitle": "No matching tasks",
  "tasks.emptyFilteredDescription": "Adjust the filters or the search text and try again.",
  "tasks.emptyFilteredAction": "Clear filters",
  "tasks.col.status": "Status",
  "tasks.col.name": "Name",
  "tasks.col.type": "Type",
  "tasks.nextRunExpired": "Expired",
  "tasks.nextRunExpiredHint": "The one-shot time has passed and the Host will not back-fill it; edit to a future time or delete the task.",
  "tasks.col.next": "Next run",
  "tasks.col.version": "Version",
  "tasks.col.lastRun": "Last run",
  "tasks.col.actions": "Actions",
  "tasks.action.open": "Open details",
  "tasks.action.edit": "Edit",
  "tasks.action.enable": "Enable",
  "tasks.action.pause": "Pause",
  "tasks.action.run": "Run now",
  "tasks.action.delete": "Delete",
  "tasks.globalBadge": "Global",
  "tasks.sessionBadge": "Session {id}",
  "tasks.state": "Today {today} \xB7 total {total}",
  "tasks.approxHint": "Random or polled trigger; the time is not exact",
  "tasks.created": "Task created",
  "tasks.openFailed": "Cannot open details: no session is open",
  "tasks.deleted": "Task deleted",
  "tasks.updated": "Task updated",
  "tasks.toggled": "Task status updated",
  "tasks.runQueued": "Queued for execution",
  "tasks.unavailableTitle": "Task features unavailable",
  "tasks.unavailableDescription": "The Host did not expose the task Remote (preview mode), so tasks cannot be read or modified.",
  "result.all": "All results",
  "result.executed": "Executed",
  "result.skipped": "Skipped",
  "result.delayed": "Delayed",
  "result.error": "Failed",
  "result.unknown": "Unknown result",
  "history.loading": "Loading execution records\u2026",
  "history.loadMore": "Load more",
  "history.loadingMore": "Loading\u2026",
  "history.loaded": "{count} records loaded",
  "history.hasMore": "More records available",
  "history.newRecords": "New records arrived; refreshed to the first page",
  "history.taskMissing": "The task no longer exists",
  "history.taskDeleted": "The task no longer exists; the record is kept",
  "history.invalidRange": "The start date cannot be after the end date",
  "history.invalidDate": "Invalid date format",
  "history.scopeMissing": "Session scope is missing a session ID",
  "history.emptyTitle": "No execution records yet",
  "history.emptyDescription": "Records appear here after a task triggers.",
  "history.emptyFilteredTitle": "No matching records",
  "history.emptyFilteredDescription": "Adjust the filters and try again.",
  "records.filter.task": "Task",
  "records.filter.allTasks": "All tasks",
  "records.filter.unknownTask": "Task {id} (deleted)",
  "records.filter.result": "Result",
  "records.filter.source": "Source",
  "records.filter.allSources": "All sources",
  "records.filter.realOnly": "Real records only",
  "records.filter.simulatedOnly": "Simulated records only",
  "records.filter.time": "Time range",
  "records.filter.today": "Today",
  "records.filter.last7Days": "Last 7 days",
  "records.filter.allTime": "All time",
  "records.filter.custom": "Custom",
  "records.filter.fromDate": "From date",
  "records.filter.toDate": "To date",
  "records.filter.clear": "Clear filters",
  "records.col.time": "Time",
  "records.col.task": "Task",
  "records.col.result": "Result",
  "records.col.summary": "Summary",
  "records.detailTitle": "Execution record details",
  "records.detail.round": "Round",
  "records.detail.reason": "Reason",
  "records.detail.delayMs": "Delay",
  "records.detail.recordSource": "Record source",
  "records.detail.simulationId": "Simulation batch",
  "records.detail.simulationAt": "Simulated at",
  "records.source.real": "Real run",
  "records.source.simulated": "Simulated run",
  "records.badge.simulated": "Sim",
  "records.detail.trigger": "Trigger",
  "records.detail.triggerType": "Trigger type",
  "records.detail.source": "Source",
  "records.detail.taskName": "Task name",
  "records.detail.kind": "Kind",
  "records.detail.taskId": "Task ID",
  "records.detail.eventName": "Event name",
  "records.detail.triggerUtcTime": "Trigger time",
  "records.detail.isDelayWake": "Delay wake",
  "records.detail.events": "Events",
  "records.detail.changes": "Variable changes",
  "records.detail.prompts": "Prompts",
  "records.detail.promptPreviews": "Delivered content",
  "records.detail.error": "Error",
  "records.detail.errorCode": "Error code",
  "records.detail.errorMessage": "Error message",
  "records.detail.json": "Raw JSON",
  "records.copyJson": "Copy JSON",
  "records.copied": "Copied",
  "records.copyFailed": "Copy failed",
  "records.openTask": "Open task",
  "records.unavailableTitle": "Record features unavailable",
  "records.unavailableDescription": "The Host did not expose the records Remote (preview mode), so execution records cannot be read.",
  "records.summary.events": "Events {count}: {names}",
  "records.summary.changes": "Variables {count}: {names}",
  "records.summary.prompts": "Prompts {count}",
  "records.summary.promptsPreview": "Delivered {count} prompt(s): {preview}",
  "records.summary.executed": "Executed",
  "records.summary.skipped": "Skipped",
  "records.summary.skippedReason": "Skipped ({reason})",
  "records.summary.delayed": "Delayed {duration}",
  "records.summary.delayedMissing": "Delayed",
  "records.summary.error": "{code}: {message}",
  "records.summary.errorCode": "{code}",
  "records.summary.errorUnknown": "Execution failed",
  "records.summary.unknown": "Result {result}",
  "records.reason.filter": "Filter rejected the run",
  "records.reason.limit-daily": "Daily limit reached",
  "records.reason.limit-total": "Total limit reached",
  "records.reason.unavailable": "Task unavailable",
  "variables.search": "Search",
  "variables.searchPlaceholder": "Search variable names",
  "variables.clearSearch": "Clear search",
  "variables.count": "{count} variables",
  "variables.new": "New variable",
  "variables.name": "Variable name",
  "variables.namePlaceholder": "e.g. counter",
  "variables.type": "Value type",
  "variables.value": "Value",
  "variables.col.name": "Variable",
  "variables.col.value": "Value",
  "variables.col.actions": "Actions",
  "variables.scope.session": "This session",
  "variables.scope.global": "Global",
  "variables.type.string": "Text",
  "variables.type.number": "Number",
  "variables.type.boolean": "Boolean",
  "variables.type.null": "Empty",
  "variables.nullValue": "empty",
  "variables.valueTrue": "true",
  "variables.valueFalse": "false",
  "variables.invalidType": "Unknown value type",
  "variables.invalidNumber": "Value must be a finite number",
  "variables.invalidBoolean": "Value must be true or false",
  "variables.invalidName": "Variable name is required",
  "variables.readOnlyHint": "Reserved/system variables are read-only; the Host will reject this write",
  "variables.saved": "Variable saved",
  "variables.deleted": "Variable deleted",
  "variables.action.edit": "Edit",
  "variables.action.delete": "Delete",
  "variables.action.save": "Save",
  "variables.action.cancel": "Cancel",
  "variables.loading": "Loading variables\u2026",
  "variables.emptyTitle": "No variables yet",
  "variables.emptyDescription": "Variables appear here after a task run or a manual write.",
  "variables.emptyFilteredTitle": "No matching variables",
  "variables.emptyFilteredDescription": "Try a different search keyword.",
  "variables.unavailableTitle": "Variables unavailable",
  "variables.unavailableDescription": "This host does not expose the variables Remote (preview mode).",
  "kv.search": "Search",
  "kv.searchPlaceholder": "Search keys",
  "kv.clearSearch": "Clear search",
  "kv.count": "{count} keys",
  "kv.new": "New key-value",
  "kv.editTitle": "Edit key-value",
  "kv.key": "Key",
  "kv.keyPlaceholder": "e.g. weather.last",
  "kv.type": "Value type",
  "kv.value": "Value",
  "kv.valuePlaceholder": "String value (\u22648 KB)",
  "kv.pickBoolean": "Pick true / false",
  "kv.col.key": "Key",
  "kv.col.type": "Type",
  "kv.col.value": "Value",
  "kv.col.updated": "Updated",
  "kv.col.actions": "Actions",
  "kv.action.edit": "Edit",
  "kv.action.delete": "Delete",
  "kv.action.save": "Save",
  "kv.scope.session": "This session",
  "kv.scope.global": "Global",
  "kv.type.string": "String",
  "kv.type.number": "Number",
  "kv.type.boolean": "Boolean",
  "kv.valueTrue": "true",
  "kv.valueFalse": "false",
  "kv.updatedNever": "\u2014",
  "kv.invalidKey": "Keys allow letters, digits, underscores and dots, and cannot end with a dot",
  "kv.invalidKeyTooLong": "The key must not exceed 128 UTF-8 bytes",
  "kv.invalidType": "Unknown value type",
  "kv.invalidNumber": "The value must be a finite number",
  "kv.invalidBoolean": "The value must be true or false",
  "kv.valueTooLong": "String values must not exceed 8 KB (UTF-8)",
  "kv.readonlyHint": "Global key-values are read-only here",
  "kv.saved": "Key-value saved",
  "kv.deleted": "Key-value deleted",
  "kv.loading": "Loading key-values\u2026",
  "kv.emptyTitle": "No key-values yet",
  "kv.emptyDescription": "Keys written by task actions (storeKey) appear here.",
  "kv.emptyFilteredTitle": "No matching keys",
  "kv.emptyFilteredDescription": "Adjust the search query and try again.",
  "kv.unavailableTitle": "Key-value not available",
  "kv.unavailableDescription": "This host does not expose the key-value Remote (preview mode).",
  "pools.loading": "Loading pools\u2026",
  "pools.kind.prompt": "Prompt pool",
  "pools.kind.event": "Event pool",
  "pools.listTitle": "Pools",
  "pools.newPool": "New pool",
  "pools.newPoolTitle": "New {target}",
  "pools.name": "Pool name",
  "pools.namePlaceholder": "e.g. snippets",
  "pools.invalidName": "Pool name is required",
  "pools.action.create": "Create",
  "pools.action.delete": "Delete",
  "pools.action.edit": "Edit",
  "pools.action.save": "Save",
  "pools.action.cancel": "Cancel",
  "pools.count": "{pools} pools \xB7 {entries} entries",
  "pools.entryCount": "{count} entries",
  "pools.weightSumLabel": "weight sum {sum}",
  "pools.revisionLabel": "revision {revision}",
  "pools.entriesTitle": "Entries",
  "pools.entriesEmpty": "This pool has no entries yet",
  "pools.entryNew": "New entry",
  "pools.entryNewTitle": "New entry",
  "pools.entryEditTitle": "Edit entry",
  "pools.entryValue": "Content",
  "pools.entryValuePlaceholder": "Text content",
  "pools.entryWeight": "Weight",
  "pools.entryWeightHint": "0 means the entry is never drawn; use a finite number \u2265 0.",
  "pools.invalidWeight": "Weight must be a finite number \u2265 0",
  "pools.valueRequired": "Entry content is required",
  "pools.col.id": "ID",
  "pools.col.value": "Content",
  "pools.col.weight": "Weight",
  "pools.col.actions": "Actions",
  "pools.preview": "Preview draw",
  "pools.previewTitle": "Draw result",
  "pools.previewCount": "Draw {count}",
  "pools.previewLoading": "Drawing\u2026",
  "pools.previewEmpty": "The pool is empty or every weight is 0 \u2014 nothing to draw.",
  "pools.previewHint": "Weighted draw without replacement, same as runtime.",
  "pools.created": "Pool created",
  "pools.deleted": "Pool deleted",
  "pools.entrySaved": "Entry saved",
  "pools.entryDeleted": "Entry deleted",
  "pools.notFound": "This pool no longer exists",
  "pools.noSelectionTitle": "Select a pool",
  "pools.noSelectionDescription": "Pick a pool on the left to see its entries, or create one.",
  "pools.emptyTitle": "No pools yet",
  "pools.emptyDescription": "Create your first pool to maintain entries and weights here.",
  "pools.emptyAction": "Create the first pool",
  "pools.unavailableTitle": "Pools unavailable",
  "pools.unavailableDescription": "This host does not expose the pools Remote (preview mode).",
  "security.shellTitle": "Shell command allowlist",
  "security.shellHint": "Token-prefix match (e.g. ls allows /bin/ls); one entry per line.",
  "security.webTitle": "Web URL allowlist",
  "security.webHint": "Matches scheme/host/port/path boundaries; one entry per line.",
  "security.fakeIpTitle": "IP allowlist",
  "security.fakeIpHint": "CIDR ranges that skip the SSRF check (fake-IP proxy ranges); one entry per line.",
  "security.sandbox.bwrap": "Shell probes available (bwrap sandbox)",
  "security.sandbox.unavailable": "Shell probes disabled (bwrap unavailable)",
  "security.loading": "Loading security policy\u2026",
  "security.save": "Save security policy",
  "security.saving": "Saving\u2026",
  "security.reload": "Reload",
  "security.saved": "Security policy saved",
  "security.noChanges": "No changes",
  "security.dangerHint": "Changing these lists changes what shell/web probes may execute or reach.",
  "security.unsaved": "Unsaved changes",
  "security.lines": "{count} entries",
  "security.diff": "added {added}, removed {removed}",
  "security.unavailableTitle": "Security unavailable",
  "security.unavailableDescription": "This host does not expose the security Remote (preview mode).",
  "form.createTitle": "New task",
  "form.editTitle": "Edit task",
  "form.requiredSection": "Trigger",
  "form.more": "More options",
  "form.less": "Fewer options",
  "form.name": "Name (optional)",
  "form.namePlaceholder": "e.g. Morning report",
  "form.nameHint": "When empty, the first 8 characters of the task ID are shown.",
  "form.available": "Task enabled",
  "form.deliveryHint": "Mark deliveries as trigger messages",
  "form.deliveryHintHint": "On by default: the delivered text is wrapped in a marker so the agent knows it came from a trigger. Turn off to deliver the raw text.",
  "form.atOnceHint": "One-shot task: it is deleted automatically after it fires (executed or not); see Execution records.",
  "form.probeOnceHint": "When checked, the task stops and is deleted after the first hit.",
  "form.keywordHint": "Matches visible user/agent text only, not reasoning; when cooldown is empty, each task fires at most once per user turn.",
  "form.filter": "Filter expression (optional)",
  "form.filterHint": "Evaluated after the trigger; empty always passes.",
  "form.actions": "Actions",
  "form.actionsEmpty": "No actions yet; add at least one to create the task.",
  "form.actionsHint": "Read actions appear as expression source; edit the source to keep it unchanged.",
  "form.addAction": "Add action",
  "form.actionKind": "Action type",
  "form.removeAction": "Remove action",
  "form.moveUp": "Move up",
  "form.moveDown": "Move down",
  "form.delayMs": "Delay after trigger",
  "form.maxPerDay": "Daily limit",
  "form.maxTotal": "Total limit",
  "form.submitCreate": "Create task",
  "form.submitSave": "Save changes",
  "form.submitting": "Saving\u2026",
  "form.invalidTitle": "Fix the following problems",
  "form.discardTitle": "Discard unsaved changes?",
  "form.discardDescription": "Closing now will not save these changes.",
  "form.discardConfirm": "Discard changes",
  "form.discardCancel": "Keep editing",
  "form.submitError": "Save failed",
  "form.createError": "Create failed",
  "form.optionalHint": "optional",
  "form.requiredHint": "required",
  "form.burstHint": "Repeats at the interval for the duration of the window.",
  "form.msSuffix": "ms",
  "detail.title": "Task details",
  "detail.loading": "Loading task details\u2026",
  "detail.emptyTitle": "No task to show",
  "detail.emptyDescription": "Open a task from the task list or the dashboard.",
  "detail.deleted": "Task deleted",
  "detail.deletedTitle": "Task deleted",
  "detail.deletedByOneShot": "The task no longer exists: a one-shot task is deleted automatically after it fires (even if filtered out); see Execution records.",
  "detail.notFound": "The task no longer exists",
  "detail.available": "Enabled",
  "detail.paused": "Paused",
  "detail.name": "Name",
  "detail.status": "Status",
  "detail.type": "Type",
  "detail.next": "Next run",
  "detail.version": "Version",
  "detail.session": "Session",
  "detail.global": "Global",
  "detail.trigger": "Trigger",
  "detail.filter": "Filter expression",
  "detail.actions": "Actions",
  "detail.actionEmpty": "No actions",
  "detail.delay": "Delay after trigger",
  "detail.limits": "Execution limits",
  "detail.maxPerDay": "Daily limit",
  "detail.maxTotal": "Total limit",
  "detail.state": "Execution statistics",
  "detail.today": "Today",
  "detail.total": "Total",
  "detail.lastRun": "Last run",
  "detail.edit": "Edit",
  "detail.delete": "Delete",
  "detail.run": "Run now",
  "detail.refresh": "Refresh details",
  "detail.updated": "Task updated",
  "field.triggerType": "Trigger type",
  "field.atMode": "Time mode",
  "field.atAbsolute": "Absolute time",
  "field.atRelative": "Relative time",
  "field.at": "Run at",
  "field.relativeMs": "Time from now",
  "field.rangeHint": "Out-of-range values are clamped by the Host.",
  "field.afterDelayMs": "Wait duration",
  "field.intervalMs": "Interval",
  "field.intervalFallback": "Fallback only for random triggers (used when sampling fails)",
  "field.jitterMs": "Jitter (optional)",
  "field.randomKind": "Random distribution",
  "field.randomKindHint": "Optional for periodic tasks; required for random tasks.",
  "field.randomHintPeriodic": "Optional. With a distribution, every interval is re-sampled from it; the interval is only a fallback when sampling fails. Jitter is applied on top.",
  "field.randomHintRandom": "A random trigger is a periodic trigger whose every interval is sampled from the distribution; the interval is fallback only, and a distribution is required.",
  "field.randomMinMs": "Shortest interval",
  "field.randomMaxMs": "Longest interval",
  "field.randomMeanMs": "Mean",
  "field.randomStddevMs": "Standard deviation",
  "field.expression": "Cron expression (minute hour day month weekday)",
  "field.events": "Trigger events (one per line)",
  "field.variableName": "Variable name",
  "field.keywords": "Keywords (one per line)",
  "field.keywordsHint": "Literal substring match; up to 32 keywords, each at most 128 characters.",
  "field.keywordsPlaceholder": "e.g. deploy complete",
  "field.keywordSource": "Match source",
  "field.caseSensitive": "Case sensitive",
  "field.cooldownTurns": "Cooldown turns (optional)",
  "field.cooldownTurnsHint": "Empty = until the next real user message; 0 = no cooldown; N = skip the rest of this turn and the next N turns.",
  "keywordSource.both": "User and agent",
  "keywordSource.user": "User only",
  "keywordSource.assistant": "Agent only",
  "field.url": "URL",
  "field.command": "Command",
  "field.cwd": "Working directory (optional)",
  "field.timeoutMs": "Timeout (optional)",
  "field.maxBytes": "Max bytes (optional)",
  "field.condition": "Condition expression (optional)",
  "field.once": "Run once",
  "field.burst": "Burst mode",
  "field.burstIntervalMs": "Burst interval",
  "field.burstWindowMs": "Burst window",
  "field.actionKind": "Action type",
  "field.actionPrompt": "Prompt",
  "field.actionEvent": "Event name",
  "field.actionPool": "Event pool name",
  "field.actionCount": "Draw count (optional)",
  "field.actionVarName": "Variable name",
  "field.actionKvKey": "KV key",
  "field.actionExpression": "Expression",
  "field.actionSource": "Expression source",
  "field.name": "Name",
  "field.available": "Enabled",
  "field.filter": "Filter expression",
  "field.delayMs": "Delay after trigger",
  "field.maxPerDay": "Daily limit",
  "field.maxTotal": "Total limit",
  "field.actions": "Actions",
  "actionKind.sendPrompt": "Send prompt",
  "actionKind.sendEvent": "Send event",
  "actionKind.sentEventPool": "Send from event pool",
  "actionKind.setVar": "Set variable",
  "actionKind.storeKey": "Write KV",
  "actionKind.expression": "Expression source",
  "validation.triggerType": "Unknown trigger type",
  "validation.required": "Required",
  "validation.at": "Choose a valid time",
  "validation.nameRequired": "The Host cannot clear an existing name; enter a name or keep the old one",
  "validation.relativeRange": "Relative time must be a positive integer number of milliseconds (at least 1)",
  "validation.number": "Must be a number",
  "validation.integer": "Must be an integer",
  "validation.range": "Out of the allowed range",
  "validation.cron": "A cron expression needs exactly 5 fields",
  "validation.events": "At least one valid event name is required",
  "validation.varName": "Invalid variable name",
  "validation.keywords": "At least one keyword is required",
  "validation.keywordsCount": "At most 32 keywords",
  "validation.keywordLength": "Each keyword must be at most 128 characters",
  "validation.keywordSource": "Invalid match source",
  "validation.keywordGlobal": "Keyword triggers are available for session tasks only",
  "validation.cooldownTurns": "Cooldown turns must be an integer from 0 to 1000",
  "validation.url": "A valid http(s) URL is required",
  "validation.command": "The command must not be empty",
  "validation.randomKind": "Choose a random distribution",
  "validation.randomRange": "Invalid random parameters",
  "validation.jitter": "Jitter cannot exceed the interval",
  "validation.burst": "Invalid burst interval/window",
  "validation.globalSendPrompt": "A global task cannot send prompts (there is no session to deliver to)",
  "validation.actions": "An action is invalid",
  "validation.actionsRequired": "Add at least one action",
  "validation.actionsStatementsOnly": 'Actions are expression statements only (e.g. sendEvent("x"); flag = 1); JSON is not supported',
  "validation.actionsTrivial": 'An expression action must do something (a call or an assignment), e.g. sendPrompt("\u2026") or x = 1',
  "validation.actionsExpr": "The expression action has invalid syntax",
  "validation.filter": "The filter expression must be text",
  "confirm.title": "Confirmation required",
  "confirm.taskDelete": 'Delete task "{name}" ({target})? This cannot be undone.',
  "confirm.taskUpdate": 'Save changes to task "{name}" ({target})?',
  "confirm.taskToggle": 'Toggle availability of task "{name}" ({target})?',
  "confirm.variableWrite": 'Save variable "{name}" ({target})?',
  "confirm.variableDelete": 'Delete variable "{name}" ({target})?',
  "confirm.kvWrite": 'Save key-value "{key}" ({target})?',
  "confirm.kvDelete": 'Delete key-value "{key}" ({target})?',
  "confirm.poolWrite": 'Modify pool "{name}" ({target})?',
  "confirm.poolCreate": 'Create {target} "{name}"?',
  "confirm.poolDelete": 'Delete {target} "{name}" and all of its entries?',
  "confirm.poolEntrySet": 'Save entry "{entry}" in {target} "{pool}"?',
  "confirm.poolEntryDelete": 'Delete entry "{entry}" from {target} "{pool}"?',
  "confirm.securityWrite": "Save the security policy ({target}): shell {shell}, web {web}, IP allowlist {cidr} entries; added {added}, removed {removed}?",
  "confirm.generic": "Perform this action ({target})?",
  "confirm.targetGlobal": "Global",
  "confirm.targetSession": "Session {id}",
  "confirm.targetSessionLabel": "session \u201C{label}\u201D",
  "confirm.confirm": "Confirm",
  "confirm.cancel": "Cancel",
  "summary.at": "At {at}",
  "summary.after": "Continues in {duration}",
  "summary.periodic": "Every {interval}",
  "summary.periodicJitter": "Every {interval} (jitter \xB1{jitter})",
  "summary.random": "Every {interval}, random ({kind})",
  "summary.randomInterval": "Random every {interval}",
  "summary.cron": "Cron {expression}",
  "summary.event": "Events: {events}",
  "summary.variable": "Variable: {name}",
  "summary.keyword": "Keyword: {keywords}",
  "summary.keywordNoCooldown": "Keyword: {keywords} (no cooldown)",
  "summary.keywordCooldown": "Keyword: {keywords} (cooldown {turns} turns)",
  "summary.shell": "Shell: {command}",
  "summary.web": "Web: {url}",
  "summary.unknown": "Unknown trigger ({type})",
  "summary.randomKind.uniform": "uniform",
  "summary.randomKind.normal": "normal",
  "summary.randomKind.exponential": "exponential",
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
  "error.remote-access/denied": "Access denied",
  "decorations.chipIdle": "Triggers",
  "decorations.chipIdleTitle": "Open this session's trigger manager",
  "decorations.chip": "{count} tasks \xB7 next {next}",
  "decorations.chipNoNext": "{count} tasks",
  "decorations.chipTitle": "{total} tasks in total, {active} active",
  "decorations.markTitle": "{count} active tasks",
  "decorations.hoverTitle": "Tasks in this session",
  "decorations.hoverLoading": "Loading tasks\u2026",
  "decorations.hoverEmpty": "No tasks to show",
  "decorations.hoverError": "Failed to load tasks",
  "decorations.hoverRetry": "Retry",
  "decorations.hoverMore": "{count} more tasks",
  "decorations.hoverNext": "next {time}",
  "chat.trigger.chip": "\u23F1 Trigger \xB7 {name} \xB7 {time}",
  "chat.trigger.chipNoTime": "\u23F1 Trigger \xB7 {name}",
  "chat.trigger.title": "Task {name} ({taskId})\nType: {type}\nFired at: {time}{delay}",
  "chat.trigger.unknownTask": "Trigger delivery",
  "chat.trigger.delayWake": " (delay wake)",
  "settings.title": "Triggers",
  "settings.subtitle": "dsh-trigger runtime diagnostics (read-only)",
  "settings.version": "Version",
  "settings.storageRoot": "Storage root",
  "settings.timeZone": "Time zone",
  "settings.maxRounds": "Max rounds",
  "settings.inboxQueueSize": "Inbox queue limit",
  "settings.sandbox": "Sandbox",
  "settings.sandbox.bwrap": "bwrap",
  "settings.sandbox.unavailable": "Unavailable",
  "settings.sandboxWarning": "Sandbox unavailable: shell probes are disabled; web probes are unaffected.",
  "settings.refresh": "Refresh",
  "settings.loading": "Loading runtime information\u2026",
  "settings.error": "Failed to load runtime information",
  "settings.retry": "Retry",
  "settings.docs": "Documentation",
  "settings.readOnly": "This page is read-only; change configuration in cordis.patch.yml."
});

// src/client/i18n/zh.js
var zh = Object.freeze({
  "panel.title": "\u89E6\u53D1\u5668",
  "manager.title": "\u89E6\u53D1\u5668\u7BA1\u7406",
  "manager.subtitle": "\u6C47\u603B\u770B\u677F\u3001\u4EFB\u52A1\u4E0E\u6267\u884C\u8BB0\u5F55",
  "tabs.dashboard": "\u6C47\u603B",
  "tabs.calendar": "\u65E5\u5386\u6C47\u603B",
  "tabs.tasks": "\u89E6\u53D1\u5668\u5217\u8868",
  "tabs.sessions": "\u4F1A\u8BDD",
  "tabs.records": "\u8BB0\u5F55",
  "tabs.variables": "\u53D8\u91CF",
  "tabs.kv": "\u952E\u503C",
  "tabs.pools": "\u6C60",
  "tabs.security": "\u5B89\u5168",
  "tabs.aria": "\u7BA1\u7406\u9875\u9762",
  "sessions.hint": "\u6309\u4F1A\u8BDD\u6C47\u603B\u5F53\u524D\u542F\u7528\u7684\u89E6\u53D1\u5668\uFF1B\u70B9\u51FB\u4E00\u884C\u6253\u5F00\u5BF9\u5E94\u4F1A\u8BDD\u7684\u89E6\u53D1\u5668\u9875\u9762\u3002",
  "sessions.empty": "\u8FD8\u6CA1\u6709\u542F\u7528\u4E2D\u7684\u4F1A\u8BDD\u89E6\u53D1\u5668",
  "sessions.emptyDesc": "\u5728\u4F1A\u8BDD\u91CC\u521B\u5EFA\u89E6\u53D1\u5668\u540E\uFF0C\u8FD9\u91CC\u4F1A\u6309\u4F1A\u8BDD\u6C47\u603B\u663E\u793A\u3002",
  "sessions.col.session": "\u4F1A\u8BDD",
  "sessions.col.active": "\u542F\u7528\u4E2D",
  "sessions.col.total": "\u4EFB\u52A1\u6570",
  "sessions.col.nextAt": "\u4E0B\u6B21\u89E6\u53D1",
  "sessions.unknown": "\u672A\u547D\u540D\u4F1A\u8BDD",
  "calendar.selectedDayTitle": "{date} \u7684\u89E6\u53D1\u5668",
  "calendar.dayEmpty": "\u8FD9\u4E00\u5929\u6CA1\u6709\u89E6\u53D1\u5668\u3002",
  "calendar.delaySection": "\u7B49\u5F85\u4E2D\u7684\u4EFB\u52A1",
  "calendar.probesSection": "\u63A2\u9488\u89E6\u53D1\u5668",
  "calendar.recentSection": "\u63A5\u4E0B\u6765\u7684\u65F6\u95F4\u89E6\u53D1\u5668",
  "calendar.probeCount": "\u5171 {count} \u4E2A\u63A2\u9488",
  "sessionPanel.title": "\u89E6\u53D1\u5668",
  "sessionPanel.untitled": "\u672A\u547D\u540D\u4F1A\u8BDD",
  "sessionPanel.openGlobal": "\u5168\u5C40\u89E6\u53D1\u5668",
  "sessionPanel.page.calendar": "\u65E5\u5386\u6C47\u603B",
  "sessionPanel.page.list": "\u89E6\u53D1\u5668\u5217\u8868",
  "sessionPanel.page.variables": "\u53D8\u91CF",
  "sessionPanel.page.kv": "\u952E\u503C",
  "sessionPanel.page.records": "\u6267\u884C\u8BB0\u5F55",
  "sessionPanel.globalVar": "\u5168\u5C40",
  "config.sectionTrigger": "\u89E6\u53D1",
  "config.sectionFilter": "\u8FC7\u6EE4",
  "config.sectionDelay": "\u5EF6\u65F6",
  "config.sectionActions": "\u6267\u884C",
  "config.createTitle": "\u65B0\u5EFA\u89E6\u53D1\u5668",
  "config.sessionLine": "\u4F1A\u8BDD: {label}",
  "config.viewTitle": "\u89E6\u53D1\u5668\u914D\u7F6E",
  "config.name": "\u89E6\u53D1\u5668\u540D\u79F0",
  "config.namePlaceholder": "\u7559\u7A7A\u65F6\u663E\u793A\u4EFB\u52A1 ID \u524D 8 \u4F4D",
  "config.enabled": "\u542F\u7528",
  "config.triggerType": "\u89E6\u53D1\u5668\u7C7B\u578B",
  "config.filter": "\u8FC7\u6EE4\u914D\u7F6E",
  "config.openFilterEditor": "\u914D\u7F6E\u8FC7\u6EE4\u5668",
  "config.delay": "\u53EF\u9009\u5EF6\u65F6",
  "config.delayValue": "\u5EF6\u65F6\u6570\u503C",
  "config.delayUnit": "\u5355\u4F4D",
  "config.unit.ms": "\u6BEB\u79D2",
  "config.unit.s": "\u79D2",
  "config.unit.minute": "\u5206\u949F",
  "config.unit.hour": "\u5C0F\u65F6",
  "config.unit.day": "\u5929",
  "config.actions": "\u52A8\u4F5C\u914D\u7F6E",
  "config.openActionEditor": "\u914D\u7F6E\u52A8\u4F5C",
  "config.records": "\u89E6\u53D1\u8BB0\u5F55",
  "config.edit": "\u7F16\u8F91",
  "config.save": "\u4FDD\u5B58",
  "config.exit": "\u9000\u51FA",
  "config.delete": "\u5220\u9664",
  "config.deleteConfirmTitle": "\u5220\u9664\u89E6\u53D1\u5668",
  "config.deleteConfirmDescription": "\u5220\u9664\u540E\u4E0D\u53EF\u6062\u590D\uFF0C\u786E\u5B9A\u5220\u9664\u300C{name}\u300D\u5417\uFF1F",
  "config.unsavedTitle": "\u653E\u5F03\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\uFF1F",
  "config.unsavedDescription": "\u5173\u95ED\u540E\u672C\u6B21\u4FEE\u6539\u4E0D\u4F1A\u4FDD\u5B58\u3002",
  "config.unsavedConfirm": "\u653E\u5F03\u4FEE\u6539",
  "config.unsavedCancel": "\u7EE7\u7EED\u7F16\u8F91",
  "config.events": "\u76D1\u542C\u4E8B\u4EF6",
  "config.eventsPlaceholder": "\u4E8B\u4EF6\u540D\uFF08\u88F8\u540D\u6216\u5B8C\u6574\u540D\uFF09",
  "config.addEvent": "\u6DFB\u52A0\u4E8B\u4EF6",
  "config.variableName": "\u53D8\u91CF\u540D",
  "config.contextLine": "\u89E6\u53D1\u5668: {name} \u4F1A\u8BDD: {scope}",
  "config.untitledTask": "\u672A\u547D\u540D\u89E6\u53D1\u5668",
  "config.filterSummaryEmpty": "\u672A\u914D\u7F6E\uFF08\u59CB\u7EC8\u901A\u8FC7\uFF09",
  "config.filterExpression": "\u8FC7\u6EE4\u8868\u8FBE\u5F0F",
  "config.filterPlaceholder": "\u4F8B\uFF1Atime.hour >= 9 && probe.ok == true",
  "config.filterVisualHint": "\u53EF\u89C6\u5316\u914D\u7F6E\u4F1A\u628A\u751F\u6210\u7684\u8868\u8FBE\u5F0F\u8986\u76D6\u5230\u4E0A\u9762\u7684\u8F93\u5165\u6846\uFF1B\u4E5F\u53EF\u4EE5\u76F4\u63A5\u7F16\u8F91\u3002",
  "config.actionsSummaryEmpty": "\u672A\u914D\u7F6E\u52A8\u4F5C",
  "config.actionsSummary": "{count} \u4E2A\u52A8\u4F5C\uFF1A{kinds}",
  "config.actionsExpression": "\u52A8\u4F5C\u8868\u8FBE\u5F0F",
  "config.actionsPlaceholder": '\u52A8\u4F5C\u8868\u8FBE\u5F0F\u8BED\u53E5\uFF0C\u4F8B\uFF1AsendEvent("x"); flag = 1',
  "config.actionsVisualHint": "\u53EF\u89C6\u5316\u914D\u7F6E\u4F1A\u628A\u751F\u6210\u7684\u8BED\u53E5\u8986\u76D6\u5230\u4E0A\u9762\u7684\u8F93\u5165\u6846\uFF1B\u4E5F\u53EF\u4EE5\u76F4\u63A5\u7F16\u8F91\u3002",
  "actionEditor.title": "\u52A8\u4F5C\u914D\u7F6E",
  "actionEditor.empty": "\u8FD8\u6CA1\u6709\u52A8\u4F5C\uFF0C\u9009\u62E9\u4E0B\u65B9\u52A8\u4F5C\u7C7B\u578B\u5E76\u6DFB\u52A0\u3002",
  "actionEditor.pick": "\u9009\u62E9\u4E00\u4E2A\u52A8\u4F5C",
  "actionEditor.add": "\u6DFB\u52A0",
  "actionEditor.update": "\u4FDD\u5B58\u8BE5\u52A8\u4F5C",
  "actionEditor.cancelEdit": "\u53D6\u6D88\u4FEE\u6539",
  "actionEditor.rowHint": "\u70B9\u51FB\u53EF\u4FEE\u6539\u8FD9\u4E2A\u52A8\u4F5C",
  "actionEditor.expressionNote": "\u8868\u8FBE\u5F0F\u52A8\u4F5C\u6309\u9AD8\u7EA7\u7528\u6CD5\u539F\u6837\u6267\u884C\uFF0C\u4FDD\u5B58\u524D\u4F1A\u505A\u8BED\u6CD5\u6821\u9A8C\u3002",
  "actionEditor.globalSendPrompt": "\u5168\u5C40\u4EFB\u52A1\u4E0D\u80FD\u53D1\u9001\u63D0\u793A\u8BCD\uFF08\u6CA1\u6709\u53EF\u4EA4\u4ED8\u7684\u4F1A\u8BDD\uFF09\u3002",
  "actionEditor.eventRequired": "\u4E8B\u4EF6\u540D\u4E0D\u80FD\u4E3A\u7A7A",
  "actionEditor.promptRequired": "\u63D0\u793A\u8BCD\u4E0D\u80FD\u4E3A\u7A7A",
  "actionEditor.poolRequired": "\u4E8B\u4EF6\u6C60\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A",
  "actionEditor.countInvalid": "\u62BD\u53D6\u6570\u91CF\u5FC5\u987B\u662F\u6B63\u6574\u6570",
  "actionEditor.varRequired": "\u53D8\u91CF\u540D\u4E0D\u80FD\u4E3A\u7A7A",
  "actionEditor.expressionRequired": "\u53D8\u91CF\u8D4B\u503C\u8868\u8FBE\u5F0F\u4E0D\u80FD\u4E3A\u7A7A",
  "actionEditor.varInvalid": "\u53D8\u91CF\u540D\u6216\u8D4B\u503C\u8868\u8FBE\u5F0F\u4E0D\u5408\u6CD5",
  "actionEditor.kvKeyInvalid": "KV key \u53EA\u80FD\u5305\u542B\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u4E0B\u5212\u7EBF\u3001\u70B9\uFF0C\u4E14\u4E0D\u80FD\u4EE5\u70B9\u7ED3\u5C3E\uFF08\u2264128 \u5B57\u8282\uFF09",
  "actionEditor.kvExpressionRequired": "KV \u503C\u8868\u8FBE\u5F0F\u4E0D\u80FD\u4E3A\u7A7A",
  "actionEditor.kvExpressionInvalid": "KV \u503C\u8868\u8FBE\u5F0F\u4E0D\u5408\u6CD5\uFF08\u5FC5\u987B\u662F\u5355\u4E2A\u8868\u8FBE\u5F0F\uFF09",
  "actionEditor.kvKeyHint": "\u88F8 key = \u5F53\u524D\u4EFB\u52A1\u4F5C\u7528\u57DF\uFF1B\u5DF2\u6709 key \u53EF\u4ECE\u8F93\u5165\u5EFA\u8BAE\u91CC\u9009\uFF0C\u4E5F\u53EF\u76F4\u63A5\u8F93\u5165\u65B0 key",
  "actionEditor.kvKeyPlaceholder": "\u4F8B\u5982\uFF1Aweather.last",
  "actionEditor.kvExpressionHint": '\u4FDD\u5B58\u540E\u7B49\u4EF7 storeKey("key", \u8868\u8FBE\u5F0F)\uFF1B\u8BFB\u53D6\u7528 readKey(...)',
  "actionEditor.sourceInvalid": "\u8868\u8FBE\u5F0F\u6E90\u7801\u4E0D\u5408\u6CD5\uFF08\u81F3\u5C11\u8981\u6709\u51FD\u6570\u8C03\u7528\u6216\u8D4B\u503C\uFF09",
  "actionEditor.kindInvalid": "\u672A\u77E5\u52A8\u4F5C\u7C7B\u578B",
  "filterEditor.title": "\u8FC7\u6EE4\u914D\u7F6E",
  "filterEditor.mode": "\u7EC4\u5408\u65B9\u5F0F",
  "filterEditor.and": "\u4E0E\uFF08\u5168\u90E8\u6EE1\u8DB3\uFF09",
  "filterEditor.or": "\u6216\uFF08\u4EFB\u4E00\u6EE1\u8DB3\uFF09",
  "filterEditor.andShort": "\u4E14",
  "filterEditor.orShort": "\u6216",
  "filterEditor.empty": "\u8FD8\u6CA1\u6709\u6761\u4EF6\uFF1B\u4FDD\u5B58\u540E\u8868\u793A\u59CB\u7EC8\u901A\u8FC7\u3002",
  "filterEditor.left": "\u5DE6\u503C\uFF08\u53D8\u91CF/\u5B57\u9762\u91CF\uFF09",
  "filterEditor.op": "\u6BD4\u8F83",
  "filterEditor.right": "\u53F3\u503C\uFF08\u53D8\u91CF/\u5B57\u9762\u91CF\uFF09",
  "filterEditor.addTitle": "\u6DFB\u52A0\u6761\u4EF6",
  "filterEditor.add": "\u6DFB\u52A0",
  "filterEditor.update": "\u4FDD\u5B58\u8BE5\u6761\u4EF6",
  "filterEditor.cancelEdit": "\u53D6\u6D88\u4FEE\u6539",
  "filterEditor.invalid": "\u5DE6\u53F3\u503C\u4E0D\u80FD\u4E3A\u7A7A",
  "filterEditor.rowHint": "\u70B9\u51FB\u53EF\u4FEE\u6539\u8FD9\u4E2A\u6761\u4EF6",
  "filterEditor.remove": "\u5220\u9664\u6761\u4EF6",
  "filterEditor.hint": "\u53EA\u652F\u6301\u7B80\u5355\u6BD4\u8F83\uFF0C\u6240\u6709\u6761\u4EF6\u7EDF\u4E00\u7528\u300C\u4E0E\u300D\u6216\u7EDF\u4E00\u7528\u300C\u6216\u300D\u8FDE\u63A5\uFF08\u65E0\u62EC\u53F7\uFF09\u3002",
  "filterEditor.rawTitle": "\u539F\u59CB\u8868\u8FBE\u5F0F\uFF08\u5F53\u524D\u65E0\u6CD5\u53EF\u89C6\u5316\uFF09",
  "filterEditor.rawHint": "\u5F53\u524D\u8FC7\u6EE4\u5668\u4E0D\u662F\u300C\u8FDE\u7EED\u4E0E/\u6216\u300D\u7684\u7B80\u5355\u6BD4\u8F83\uFF0C\u4FDD\u7559\u539F\u8868\u8FBE\u5F0F\uFF1B\u6DFB\u52A0\u53EF\u89C6\u5316\u6761\u4EF6\u540E\u4FDD\u5B58\u4F1A\u6574\u4F53\u66FF\u6362\u3002",
  "config.basicSection": "\u57FA\u7840\u4FE1\u606F",
  "config.timeSection": "\u89E6\u53D1\u8BBE\u7F6E",
  "composer.calendarTitle": "\u4F1A\u8BDD\u89E6\u53D1\u5668\u65E5\u5386",
  "scope.label": "\u4F5C\u7528\u57DF",
  "scope.globalFixed": "\u5168\u5C40\u89E6\u53D1\u5668",
  "scope.currentShort": "\u672C\u4F1A\u8BDD",
  "scope.globalShort": "\u5168\u5C40\u4EFB\u52A1",
  "scope.showingGlobal": "\u5F53\u524D\u8303\u56F4\uFF1A\u5168\u5C40\u4EFB\u52A1",
  "scope.showingSession": "\u5F53\u524D\u4F1A\u8BDD\uFF1A{label}",
  "scope.unknownSession": "\u672A\u77E5\u4F1A\u8BDD",
  "scope.openGlobal": "\u67E5\u770B\u5168\u5C40\u4EFB\u52A1",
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
  "common.yes": "\u662F",
  "common.no": "\u5426",
  "common.updatedAt": "\u66F4\u65B0\u4E8E {time}",
  "common.more": "+{count}",
  "common.approximate": "\u7EA6",
  "common.approximateHint": "\u968F\u673A\u6216\u8F6E\u8BE2\u89E6\u53D1\uFF0C\u65F6\u95F4\u4E0D\u7CBE\u786E",
  "common.unknownError": "\u672A\u77E5\u9519\u8BEF",
  "dashboard.title": "\u6C47\u603B",
  "dashboard.delayTitle": "\u7B49\u5F85\u4E2D\u7684\u4EFB\u52A1",
  "dashboard.delayEmpty": "\u6CA1\u6709\u7B49\u5F85\u4E2D\u7684\u4EFB\u52A1",
  "dashboard.nextTitle": "\u4E0B\u4E00\u6B21\u6267\u884C",
  "dashboard.nextEmpty": "\u6682\u65E0\u6392\u671F",
  "dashboard.statsTitle": "\u4EFB\u52A1\u7EDF\u8BA1",
  "dashboard.emptyTitle": "\u8FD8\u6CA1\u6709\u89E6\u53D1\u5668",
  "dashboard.emptyTitleSession": "\u672C\u4F1A\u8BDD\u8FD8\u6CA1\u6709\u89E6\u53D1\u5668",
  "dashboard.emptyTitleGlobal": "\u5168\u5C40\u8FD8\u6CA1\u6709\u89E6\u53D1\u5668",
  "dashboard.emptyDescription": "\u5728\u4EFB\u52A1\u9875\u521B\u5EFA\u7B2C\u4E00\u4E2A\u89E6\u53D1\u5668\u540E\uFF0C\u8FD9\u91CC\u4F1A\u663E\u793A\u65E5\u5386\u3001\u7B49\u5F85\u4E2D\u7684\u4EFB\u52A1\u4E0E\u6267\u884C\u7EDF\u8BA1\u3002",
  "dashboard.emptyDescriptionSession": "\u5728\u672C\u4F1A\u8BDD\u521B\u5EFA\u7B2C\u4E00\u4E2A\u89E6\u53D1\u5668\u540E\uFF0C\u8FD9\u91CC\u4F1A\u663E\u793A\u65E5\u5386\u3001\u7B49\u5F85\u4E2D\u7684\u4EFB\u52A1\u4E0E\u6267\u884C\u7EDF\u8BA1\u3002",
  "dashboard.emptyDescriptionGlobal": "\u521B\u5EFA\u5168\u5C40\u4EFB\u52A1\u6216\u4F1A\u8BDD\u4EFB\u52A1\u540E\uFF0C\u8FD9\u91CC\u4F1A\u6C47\u603B\u663E\u793A\u65E5\u5386\u3001\u7B49\u5F85\u4E2D\u7684\u4EFB\u52A1\u4E0E\u6267\u884C\u7EDF\u8BA1\u3002",
  "dashboard.emptyAction": "\u521B\u5EFA\u4EFB\u52A1",
  "dashboard.legend": "\u7EA6 = \u65F6\u95F4\u4E0D\u7CBE\u786E",
  "dashboard.hint": "\u8FDB\u5165\u9875\u9762\u6216\u4FEE\u6539\u4EFB\u52A1\u540E\u81EA\u52A8\u5237\u65B0\uFF1B\u5916\u90E8\u53D8\u66F4\u8BF7\u70B9\u201C\u5237\u65B0\u201D",
  "dashboard.pollDegraded": "\u81EA\u52A8\u5237\u65B0\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u6B63\u5728\u91CD\u8BD5",
  "calendar.month": "\u6708",
  "calendar.week": "\u5468",
  "calendar.prev": "\u4E0A\u4E00\u9875",
  "calendar.next": "\u4E0B\u4E00\u9875",
  "calendar.dayTitle": "{date} \u7684\u6392\u671F",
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
  "triggerType.after": "\u7A0D\u540E\u7EE7\u7EED",
  "triggerType.periodic": "\u5468\u671F",
  "triggerType.cron": "Cron",
  "triggerType.event": "\u4E8B\u4EF6",
  "triggerType.variable": "\u53D8\u91CF",
  "triggerType.keyword": "\u5173\u952E\u8BCD",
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
  "tasks.title": "\u4EFB\u52A1",
  "tasks.new": "\u65B0\u5EFA\u4EFB\u52A1",
  "tasks.search": "\u641C\u7D22",
  "tasks.searchPlaceholder": "\u641C\u7D22\u540D\u79F0\u6216\u4EFB\u52A1 ID",
  "tasks.typeFilter": "\u89E6\u53D1\u7C7B\u578B",
  "tasks.statusFilter": "\u72B6\u6001",
  "tasks.sort": "\u6392\u5E8F",
  "tasks.sort.nextAt": "\u4E0B\u6B21\u6267\u884C",
  "tasks.sort.name": "\u540D\u79F0",
  "tasks.sort.type": "\u7C7B\u578B",
  "tasks.status.all": "\u5168\u90E8",
  "tasks.status.available": "\u542F\u7528",
  "tasks.status.paused": "\u6682\u505C",
  "tasks.count": "\u5171 {count} \u4E2A\u4EFB\u52A1",
  "tasks.loading": "\u6B63\u5728\u52A0\u8F7D\u4EFB\u52A1\u2026",
  "tasks.emptyTitle": "\u8FD8\u6CA1\u6709\u4EFB\u52A1",
  "tasks.emptyDescription": "\u521B\u5EFA\u7B2C\u4E00\u4E2A\u4EFB\u52A1\u540E\uFF0C\u53EF\u5728\u8FD9\u91CC\u7BA1\u7406\u542F\u7528\u72B6\u6001\u3001\u7ACB\u5373\u8FD0\u884C\u4E0E\u5220\u9664\u3002",
  "tasks.emptyAction": "\u521B\u5EFA\u7B2C\u4E00\u4E2A\u4EFB\u52A1",
  "tasks.emptyFilteredTitle": "\u6CA1\u6709\u5339\u914D\u7684\u4EFB\u52A1",
  "tasks.emptyFilteredDescription": "\u8C03\u6574\u7B5B\u9009\u6761\u4EF6\u6216\u641C\u7D22\u5173\u952E\u8BCD\u540E\u518D\u8BD5\u3002",
  "tasks.emptyFilteredAction": "\u6E05\u9664\u7B5B\u9009",
  "tasks.col.status": "\u72B6\u6001",
  "tasks.col.name": "\u540D\u79F0",
  "tasks.col.type": "\u7C7B\u578B",
  "tasks.nextRunExpired": "\u5DF2\u8FC7\u671F",
  "tasks.nextRunExpiredHint": "\u4E00\u6B21\u6027\u5B9A\u65F6\u4EFB\u52A1\u7684\u65F6\u95F4\u5DF2\u8FC7\uFF0CHost \u4E0D\u4F1A\u8865\u53D1\uFF1B\u8BF7\u7F16\u8F91\u4E3A\u672A\u6765\u65F6\u95F4\u6216\u5220\u9664\u3002",
  "tasks.col.next": "\u4E0B\u6B21\u6267\u884C",
  "tasks.col.version": "\u7248\u672C",
  "tasks.col.lastRun": "\u4E0A\u6B21\u6267\u884C",
  "tasks.col.actions": "\u64CD\u4F5C",
  "tasks.action.open": "\u6253\u5F00\u8BE6\u60C5",
  "tasks.action.edit": "\u7F16\u8F91",
  "tasks.action.enable": "\u542F\u7528",
  "tasks.action.pause": "\u6682\u505C",
  "tasks.action.run": "\u7ACB\u5373\u8FD0\u884C",
  "tasks.action.delete": "\u5220\u9664",
  "tasks.globalBadge": "\u5168\u5C40",
  "tasks.sessionBadge": "\u4F1A\u8BDD {id}",
  "tasks.state": "\u4ECA\u65E5 {today} \xB7 \u7D2F\u8BA1 {total}",
  "tasks.approxHint": "\u968F\u673A\u6216\u8F6E\u8BE2\u89E6\u53D1\uFF0C\u65F6\u95F4\u4E0D\u7CBE\u786E",
  "tasks.created": "\u4EFB\u52A1\u5DF2\u521B\u5EFA",
  "tasks.openFailed": "\u65E0\u6CD5\u6253\u5F00\u8BE6\u60C5\uFF1A\u5F53\u524D\u6CA1\u6709\u6253\u5F00\u7684\u4F1A\u8BDD",
  "tasks.deleted": "\u4EFB\u52A1\u5DF2\u5220\u9664",
  "tasks.updated": "\u4EFB\u52A1\u5DF2\u66F4\u65B0",
  "tasks.toggled": "\u4EFB\u52A1\u72B6\u6001\u5DF2\u66F4\u65B0",
  "tasks.runQueued": "\u5DF2\u52A0\u5165\u6267\u884C\u961F\u5217",
  "tasks.unavailableTitle": "\u4EFB\u52A1\u529F\u80FD\u4E0D\u53EF\u7528",
  "tasks.unavailableDescription": "\u5F53\u524D\u5BBF\u4E3B\u6CA1\u6709\u63D0\u4F9B\u4EFB\u52A1 Remote\uFF08\u9884\u89C8\u6A21\u5F0F\uFF09\uFF0C\u65E0\u6CD5\u8BFB\u53D6\u6216\u4FEE\u6539\u4EFB\u52A1\u3002",
  "result.all": "\u5168\u90E8\u7ED3\u679C",
  "result.executed": "\u5DF2\u6267\u884C",
  "result.skipped": "\u5DF2\u8DF3\u8FC7",
  "result.delayed": "\u5DF2\u5EF6\u8FDF",
  "result.error": "\u51FA\u9519",
  "result.unknown": "\u672A\u77E5\u7ED3\u679C",
  "history.loading": "\u6B63\u5728\u52A0\u8F7D\u6267\u884C\u8BB0\u5F55\u2026",
  "history.loadMore": "\u52A0\u8F7D\u66F4\u591A",
  "history.loadingMore": "\u6B63\u5728\u52A0\u8F7D\u2026",
  "history.loaded": "\u5DF2\u52A0\u8F7D {count} \u6761\u8BB0\u5F55",
  "history.hasMore": "\u8FD8\u6709\u66F4\u591A\u8BB0\u5F55",
  "history.newRecords": "\u6709\u65B0\u8BB0\u5F55\uFF0C\u5DF2\u5237\u65B0\u5230\u7B2C\u4E00\u9875",
  "history.taskMissing": "\u4EFB\u52A1\u5DF2\u4E0D\u5B58\u5728",
  "history.taskDeleted": "\u4EFB\u52A1\u5DF2\u4E0D\u5B58\u5728\uFF0C\u4EE5\u4E0B\u8BB0\u5F55\u4ECD\u4FDD\u7559",
  "history.invalidRange": "\u5F00\u59CB\u65E5\u671F\u4E0D\u80FD\u665A\u4E8E\u7ED3\u675F\u65E5\u671F",
  "history.invalidDate": "\u65E5\u671F\u683C\u5F0F\u65E0\u6548",
  "history.scopeMissing": "\u4F1A\u8BDD\u4F5C\u7528\u57DF\u7F3A\u5C11\u4F1A\u8BDD ID",
  "history.emptyTitle": "\u8FD8\u6CA1\u6709\u6267\u884C\u8BB0\u5F55",
  "history.emptyDescription": "\u4EFB\u52A1\u89E6\u53D1\u540E\uFF0C\u6267\u884C\u8BB0\u5F55\u4F1A\u663E\u793A\u5728\u8FD9\u91CC\u3002",
  "history.emptyFilteredTitle": "\u6CA1\u6709\u5339\u914D\u7684\u8BB0\u5F55",
  "history.emptyFilteredDescription": "\u8C03\u6574\u7B5B\u9009\u6761\u4EF6\u540E\u518D\u8BD5\u3002",
  "records.filter.task": "\u4EFB\u52A1",
  "records.filter.allTasks": "\u5168\u90E8\u4EFB\u52A1",
  "records.filter.unknownTask": "\u4EFB\u52A1 {id}\uFF08\u5DF2\u5220\u9664\uFF09",
  "records.filter.result": "\u7ED3\u679C",
  "records.filter.source": "\u6765\u6E90",
  "records.filter.allSources": "\u5168\u90E8\u6765\u6E90",
  "records.filter.realOnly": "\u4EC5\u771F\u5B9E\u8BB0\u5F55",
  "records.filter.simulatedOnly": "\u4EC5\u6A21\u62DF\u8BB0\u5F55",
  "records.filter.time": "\u65F6\u95F4\u8303\u56F4",
  "records.filter.today": "\u4ECA\u5929",
  "records.filter.last7Days": "\u8FD1 7 \u5929",
  "records.filter.allTime": "\u5168\u90E8\u65F6\u95F4",
  "records.filter.custom": "\u81EA\u5B9A\u4E49",
  "records.filter.fromDate": "\u5F00\u59CB\u65E5\u671F",
  "records.filter.toDate": "\u7ED3\u675F\u65E5\u671F",
  "records.filter.clear": "\u6E05\u9664\u7B5B\u9009",
  "records.col.time": "\u65F6\u95F4",
  "records.col.task": "\u4EFB\u52A1",
  "records.col.result": "\u7ED3\u679C",
  "records.col.summary": "\u6458\u8981",
  "records.detailTitle": "\u6267\u884C\u8BB0\u5F55\u8BE6\u60C5",
  "records.detail.round": "\u8F6E\u6B21",
  "records.detail.reason": "\u539F\u56E0",
  "records.detail.delayMs": "\u5EF6\u8FDF",
  "records.detail.recordSource": "\u8BB0\u5F55\u6765\u6E90",
  "records.detail.simulationId": "\u6A21\u62DF\u6279\u6B21",
  "records.detail.simulationAt": "\u6A21\u62DF\u65F6\u95F4",
  "records.source.real": "\u771F\u5B9E\u8FD0\u884C",
  "records.source.simulated": "\u6A21\u62DF\u8FD0\u884C",
  "records.badge.simulated": "\u6A21\u62DF",
  "records.detail.trigger": "\u89E6\u53D1\u5668",
  "records.detail.triggerType": "\u89E6\u53D1\u5668\u7C7B\u578B",
  "records.detail.source": "\u6765\u6E90",
  "records.detail.taskName": "\u4EFB\u52A1\u540D",
  "records.detail.kind": "\u7C7B\u578B",
  "records.detail.taskId": "\u4EFB\u52A1 ID",
  "records.detail.eventName": "\u4E8B\u4EF6\u540D",
  "records.detail.triggerUtcTime": "\u89E6\u53D1\u65F6\u95F4",
  "records.detail.isDelayWake": "\u5EF6\u8FDF\u5524\u9192",
  "records.detail.events": "\u4E8B\u4EF6",
  "records.detail.changes": "\u53D8\u91CF\u53D8\u66F4",
  "records.detail.prompts": "\u63D0\u793A\u8BCD",
  "records.detail.promptPreviews": "\u6295\u9012\u5185\u5BB9",
  "records.detail.error": "\u9519\u8BEF",
  "records.detail.errorCode": "\u9519\u8BEF\u7801",
  "records.detail.errorMessage": "\u9519\u8BEF\u4FE1\u606F",
  "records.detail.json": "\u539F\u59CB JSON",
  "records.copyJson": "\u590D\u5236 JSON",
  "records.copied": "\u5DF2\u590D\u5236",
  "records.copyFailed": "\u590D\u5236\u5931\u8D25",
  "records.openTask": "\u6253\u5F00\u4EFB\u52A1",
  "records.unavailableTitle": "\u8BB0\u5F55\u529F\u80FD\u4E0D\u53EF\u7528",
  "records.unavailableDescription": "\u5F53\u524D\u5BBF\u4E3B\u6CA1\u6709\u63D0\u4F9B\u8BB0\u5F55 Remote\uFF08\u9884\u89C8\u6A21\u5F0F\uFF09\uFF0C\u65E0\u6CD5\u8BFB\u53D6\u6267\u884C\u8BB0\u5F55\u3002",
  "records.summary.events": "\u4E8B\u4EF6 {count}\uFF1A{names}",
  "records.summary.changes": "\u53D8\u91CF {count}\uFF1A{names}",
  "records.summary.prompts": "\u63D0\u793A\u8BCD {count}",
  "records.summary.promptsPreview": "\u6295\u9012 {count} \u6761\u63D0\u793A\u8BCD\uFF1A{preview}",
  "records.summary.executed": "\u5DF2\u6267\u884C",
  "records.summary.skipped": "\u5DF2\u8DF3\u8FC7",
  "records.summary.skippedReason": "\u8DF3\u8FC7\uFF08{reason}\uFF09",
  "records.summary.delayed": "\u5EF6\u8FDF {duration}",
  "records.summary.delayedMissing": "\u5DF2\u5EF6\u8FDF",
  "records.summary.error": "{code}\uFF1A{message}",
  "records.summary.errorCode": "{code}",
  "records.summary.errorUnknown": "\u6267\u884C\u51FA\u9519",
  "records.summary.unknown": "\u7ED3\u679C {result}",
  "records.reason.filter": "\u8FC7\u6EE4\u672A\u901A\u8FC7",
  "records.reason.limit-daily": "\u8FBE\u5230\u6BCF\u65E5\u4E0A\u9650",
  "records.reason.limit-total": "\u8FBE\u5230\u603B\u4E0A\u9650",
  "records.reason.unavailable": "\u4EFB\u52A1\u4E0D\u53EF\u7528",
  "variables.search": "\u641C\u7D22",
  "variables.searchPlaceholder": "\u641C\u7D22\u53D8\u91CF\u540D",
  "variables.clearSearch": "\u6E05\u9664\u641C\u7D22",
  "variables.count": "\u5171 {count} \u4E2A\u53D8\u91CF",
  "variables.new": "\u65B0\u5EFA\u53D8\u91CF",
  "variables.name": "\u53D8\u91CF\u540D",
  "variables.namePlaceholder": "\u4F8B\u5982\uFF1Acounter",
  "variables.type": "\u503C\u7C7B\u578B",
  "variables.value": "\u503C",
  "variables.col.name": "\u53D8\u91CF",
  "variables.col.value": "\u503C",
  "variables.col.actions": "\u64CD\u4F5C",
  "variables.scope.session": "\u5F53\u524D\u4F1A\u8BDD",
  "variables.scope.global": "\u5168\u5C40",
  "variables.type.string": "\u6587\u672C",
  "variables.type.number": "\u6570\u5B57",
  "variables.type.boolean": "\u5E03\u5C14",
  "variables.type.null": "\u7A7A\u503C",
  "variables.nullValue": "\u7A7A\u503C",
  "variables.valueTrue": "true",
  "variables.valueFalse": "false",
  "variables.invalidType": "\u672A\u77E5\u7684\u503C\u7C7B\u578B",
  "variables.invalidNumber": "\u503C\u5FC5\u987B\u662F\u6709\u9650\u6570\u5B57",
  "variables.invalidBoolean": "\u503C\u5FC5\u987B\u662F true \u6216 false",
  "variables.invalidName": "\u53D8\u91CF\u540D\u4E0D\u80FD\u4E3A\u7A7A",
  "variables.readOnlyHint": "\u4FDD\u7559\u540D/\u7CFB\u7EDF\u53D8\u91CF\u53EA\u8BFB\uFF0C\u63D0\u4EA4\u4F1A\u88AB Host \u62D2\u7EDD",
  "variables.saved": "\u53D8\u91CF\u5DF2\u4FDD\u5B58",
  "variables.deleted": "\u53D8\u91CF\u5DF2\u5220\u9664",
  "variables.action.edit": "\u7F16\u8F91",
  "variables.action.delete": "\u5220\u9664",
  "variables.action.save": "\u4FDD\u5B58",
  "variables.action.cancel": "\u53D6\u6D88",
  "variables.loading": "\u6B63\u5728\u52A0\u8F7D\u53D8\u91CF\u2026",
  "variables.emptyTitle": "\u8FD8\u6CA1\u6709\u53D8\u91CF",
  "variables.emptyDescription": "\u4EFB\u52A1\u8FD0\u884C\u6216\u624B\u52A8\u5199\u5165\u540E\uFF0C\u53D8\u91CF\u4F1A\u663E\u793A\u5728\u8FD9\u91CC\u3002",
  "variables.emptyFilteredTitle": "\u6CA1\u6709\u5339\u914D\u7684\u53D8\u91CF",
  "variables.emptyFilteredDescription": "\u8C03\u6574\u641C\u7D22\u5173\u952E\u8BCD\u540E\u518D\u8BD5\u3002",
  "variables.unavailableTitle": "\u53D8\u91CF\u529F\u80FD\u4E0D\u53EF\u7528",
  "variables.unavailableDescription": "\u5F53\u524D\u5BBF\u4E3B\u6CA1\u6709\u63D0\u4F9B\u53D8\u91CF Remote\uFF08\u9884\u89C8\u6A21\u5F0F\uFF09\uFF0C\u65E0\u6CD5\u8BFB\u53D6\u6216\u4FEE\u6539\u53D8\u91CF\u3002",
  "kv.search": "\u641C\u7D22",
  "kv.searchPlaceholder": "\u6309 key \u641C\u7D22",
  "kv.clearSearch": "\u6E05\u9664\u641C\u7D22",
  "kv.count": "\u5171 {count} \u4E2A\u952E",
  "kv.new": "\u65B0\u5EFA\u952E\u503C",
  "kv.editTitle": "\u7F16\u8F91\u952E\u503C",
  "kv.key": "key",
  "kv.keyPlaceholder": "\u4F8B\u5982\uFF1Aweather.last",
  "kv.type": "\u503C\u7C7B\u578B",
  "kv.value": "\u503C",
  "kv.valuePlaceholder": "\u5B57\u7B26\u4E32\u503C\uFF08\u22648 KB\uFF09",
  "kv.pickBoolean": "\u9009\u62E9 true / false",
  "kv.col.key": "key",
  "kv.col.type": "\u7C7B\u578B",
  "kv.col.value": "\u503C",
  "kv.col.updated": "\u66F4\u65B0\u65F6\u95F4",
  "kv.col.actions": "\u64CD\u4F5C",
  "kv.action.edit": "\u7F16\u8F91",
  "kv.action.delete": "\u5220\u9664",
  "kv.action.save": "\u4FDD\u5B58",
  "kv.scope.session": "\u5F53\u524D\u4F1A\u8BDD",
  "kv.scope.global": "\u5168\u5C40",
  "kv.type.string": "\u6587\u672C",
  "kv.type.number": "\u6570\u5B57",
  "kv.type.boolean": "\u5E03\u5C14",
  "kv.valueTrue": "true",
  "kv.valueFalse": "false",
  "kv.updatedNever": "\u2014",
  "kv.invalidKey": "key \u53EA\u80FD\u5305\u542B\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u4E0B\u5212\u7EBF\u3001\u70B9\uFF0C\u4E14\u4E0D\u80FD\u4EE5\u70B9\u7ED3\u5C3E",
  "kv.invalidKeyTooLong": "key \u4E0D\u80FD\u8D85\u8FC7 128 \u5B57\u8282\uFF08UTF-8\uFF09",
  "kv.invalidType": "\u672A\u77E5\u7684\u503C\u7C7B\u578B",
  "kv.invalidNumber": "\u503C\u5FC5\u987B\u662F\u6709\u9650\u6570\u5B57",
  "kv.invalidBoolean": "\u503C\u5FC5\u987B\u662F true \u6216 false",
  "kv.valueTooLong": "\u5B57\u7B26\u4E32\u503C\u4E0D\u80FD\u8D85\u8FC7 8 KB\uFF08UTF-8\uFF09",
  "kv.readonlyHint": "\u5168\u5C40\u952E\u503C\u53EA\u8BFB",
  "kv.saved": "\u952E\u503C\u5DF2\u4FDD\u5B58",
  "kv.deleted": "\u952E\u503C\u5DF2\u5220\u9664",
  "kv.loading": "\u6B63\u5728\u52A0\u8F7D\u952E\u503C\u2026",
  "kv.emptyTitle": "\u8FD8\u6CA1\u6709\u952E\u503C",
  "kv.emptyDescription": "\u4EFB\u52A1\u52A8\u4F5C\u5199\u5165 storeKey \u540E\uFF0C\u952E\u503C\u4F1A\u663E\u793A\u5728\u8FD9\u91CC\u3002",
  "kv.emptyFilteredTitle": "\u6CA1\u6709\u5339\u914D\u7684\u952E\u503C",
  "kv.emptyFilteredDescription": "\u8C03\u6574\u641C\u7D22\u5173\u952E\u8BCD\u540E\u518D\u8BD5\u3002",
  "kv.unavailableTitle": "\u952E\u503C\u529F\u80FD\u4E0D\u53EF\u7528",
  "kv.unavailableDescription": "\u5F53\u524D\u5BBF\u4E3B\u6CA1\u6709\u63D0\u4F9B\u952E\u503C Remote\uFF08\u9884\u89C8\u6A21\u5F0F\uFF09\uFF0C\u65E0\u6CD5\u8BFB\u53D6\u6216\u4FEE\u6539\u952E\u503C\u3002",
  "pools.loading": "\u6B63\u5728\u52A0\u8F7D\u6C60\u2026",
  "pools.kind.prompt": "\u63D0\u793A\u8BCD\u6C60",
  "pools.kind.event": "\u4E8B\u4EF6\u6C60",
  "pools.listTitle": "\u6C60\u5217\u8868",
  "pools.newPool": "\u65B0\u5EFA\u6C60",
  "pools.newPoolTitle": "\u65B0\u5EFA{target}",
  "pools.name": "\u6C60\u540D\u79F0",
  "pools.namePlaceholder": "\u4F8B\u5982\uFF1Asnippets",
  "pools.invalidName": "\u6C60\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A",
  "pools.action.create": "\u521B\u5EFA",
  "pools.action.delete": "\u5220\u9664",
  "pools.action.edit": "\u7F16\u8F91",
  "pools.action.save": "\u4FDD\u5B58",
  "pools.action.cancel": "\u53D6\u6D88",
  "pools.count": "{pools} \u4E2A\u6C60 \xB7 {entries} \u6761\u6761\u76EE",
  "pools.entryCount": "{count} \u6761",
  "pools.weightSumLabel": "\u6743\u91CD\u548C {sum}",
  "pools.revisionLabel": "revision {revision}",
  "pools.entriesTitle": "\u6761\u76EE",
  "pools.entriesEmpty": "\u6C60\u91CC\u8FD8\u6CA1\u6709\u6761\u76EE",
  "pools.entryNew": "\u65B0\u5EFA\u6761\u76EE",
  "pools.entryNewTitle": "\u65B0\u5EFA\u6761\u76EE",
  "pools.entryEditTitle": "\u7F16\u8F91\u6761\u76EE",
  "pools.entryValue": "\u6761\u76EE\u5185\u5BB9",
  "pools.entryValuePlaceholder": "\u6587\u672C\u5185\u5BB9",
  "pools.entryWeight": "\u6743\u91CD",
  "pools.entryWeightHint": "0 \u8868\u793A\u4E0D\u53C2\u4E0E\u62BD\u53D6\uFF1B\u9700\u4E3A\u975E\u8D1F\u6709\u9650\u6570\u3002",
  "pools.invalidWeight": "\u6743\u91CD\u5FC5\u987B\u662F\u975E\u8D1F\u6709\u9650\u6570",
  "pools.valueRequired": "\u6761\u76EE\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A",
  "pools.col.id": "ID",
  "pools.col.value": "\u5185\u5BB9",
  "pools.col.weight": "\u6743\u91CD",
  "pools.col.actions": "\u64CD\u4F5C",
  "pools.preview": "\u9884\u89C8\u62BD\u53D6",
  "pools.previewTitle": "\u62BD\u53D6\u7ED3\u679C",
  "pools.previewCount": "\u62BD {count} \u6761",
  "pools.previewLoading": "\u6B63\u5728\u62BD\u53D6\u2026",
  "pools.previewEmpty": "\u6C60\u4E3A\u7A7A\u6216\u6743\u91CD\u5168\u4E3A 0\uFF0C\u6CA1\u6709\u53EF\u62BD\u53D6\u7684\u6761\u76EE\u3002",
  "pools.previewHint": "\u6309\u6743\u91CD\u4E0D\u653E\u56DE\u62BD\u53D6\uFF08\u4E0E\u8FD0\u884C\u65F6\u4E00\u81F4\uFF09\u3002",
  "pools.created": "\u6C60\u5DF2\u521B\u5EFA",
  "pools.deleted": "\u6C60\u5DF2\u5220\u9664",
  "pools.entrySaved": "\u6761\u76EE\u5DF2\u4FDD\u5B58",
  "pools.entryDeleted": "\u6761\u76EE\u5DF2\u5220\u9664",
  "pools.notFound": "\u6C60\u5DF2\u4E0D\u5B58\u5728",
  "pools.noSelectionTitle": "\u9009\u62E9\u4E00\u4E2A\u6C60",
  "pools.noSelectionDescription": "\u4ECE\u5DE6\u4FA7\u9009\u62E9\u6C60\u67E5\u770B\u6761\u76EE\uFF0C\u6216\u65B0\u5EFA\u4E00\u4E2A\u6C60\u3002",
  "pools.emptyTitle": "\u8FD8\u6CA1\u6709\u6C60",
  "pools.emptyDescription": "\u521B\u5EFA\u7B2C\u4E00\u4E2A\u6C60\u540E\uFF0C\u53EF\u5728\u8FD9\u91CC\u7EF4\u62A4\u6761\u76EE\u4E0E\u6743\u91CD\u3002",
  "pools.emptyAction": "\u521B\u5EFA\u7B2C\u4E00\u4E2A\u6C60",
  "pools.unavailableTitle": "\u6C60\u529F\u80FD\u4E0D\u53EF\u7528",
  "pools.unavailableDescription": "\u5F53\u524D\u5BBF\u4E3B\u6CA1\u6709\u63D0\u4F9B\u6C60 Remote\uFF08\u9884\u89C8\u6A21\u5F0F\uFF09\uFF0C\u65E0\u6CD5\u8BFB\u53D6\u6216\u4FEE\u6539\u6C60\u3002",
  "security.shellTitle": "Shell \u547D\u4EE4\u767D\u540D\u5355",
  "security.shellHint": "\u6309 token \u524D\u7F00\u5339\u914D\u53EF\u6267\u884C\u547D\u4EE4\uFF08\u4F8B\u5982 ls \u5141\u8BB8 /bin/ls\uFF09\uFF1B\u6BCF\u884C\u4E00\u6761\u3002",
  "security.webTitle": "Web URL \u767D\u540D\u5355",
  "security.webHint": "\u6309 scheme/host/port/path \u8FB9\u754C\u5339\u914D\u53EF\u8BBF\u95EE URL\uFF1B\u6BCF\u884C\u4E00\u6761\u3002",
  "security.fakeIpTitle": "IP \u767D\u540D\u5355",
  "security.fakeIpHint": "CIDR \u5F62\u5F0F\uFF1B\u547D\u4E2D\u8FD9\u4E9B\u6BB5\u7684\u5730\u5740\u8DF3\u8FC7 SSRF \u68C0\u67E5\uFF08Fake-IP \u4EE3\u7406\u6BB5\uFF09\uFF1B\u6BCF\u884C\u4E00\u6761\u3002",
  "security.sandbox.bwrap": "Shell \u63A2\u9488\u53EF\u7528\uFF08bwrap \u6C99\u7BB1\uFF09",
  "security.sandbox.unavailable": "Shell \u63A2\u9488\u5DF2\u7981\u7528\uFF08bwrap \u4E0D\u53EF\u7528\uFF09",
  "security.loading": "\u6B63\u5728\u52A0\u8F7D\u5B89\u5168\u7B56\u7565\u2026",
  "security.save": "\u4FDD\u5B58\u5B89\u5168\u7B56\u7565",
  "security.saving": "\u4FDD\u5B58\u4E2D\u2026",
  "security.reload": "\u91CD\u65B0\u52A0\u8F7D",
  "security.saved": "\u5B89\u5168\u7B56\u7565\u5DF2\u4FDD\u5B58",
  "security.noChanges": "\u6CA1\u6709\u4FEE\u6539",
  "security.dangerHint": "\u4FEE\u6539\u767D\u540D\u5355\u4F1A\u5F71\u54CD shell/web \u63A2\u9488\u7684\u53EF\u6267\u884C\u8303\u56F4\u3002",
  "security.unsaved": "\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539",
  "security.lines": "{count} \u6761",
  "security.diff": "\u65B0\u589E {added}\uFF0C\u5220\u9664 {removed}",
  "security.unavailableTitle": "\u5B89\u5168\u529F\u80FD\u4E0D\u53EF\u7528",
  "security.unavailableDescription": "\u5F53\u524D\u5BBF\u4E3B\u6CA1\u6709\u63D0\u4F9B\u5B89\u5168 Remote\uFF08\u9884\u89C8\u6A21\u5F0F\uFF09\uFF0C\u65E0\u6CD5\u8BFB\u53D6\u6216\u4FEE\u6539\u767D\u540D\u5355\u3002",
  "form.createTitle": "\u65B0\u5EFA\u4EFB\u52A1",
  "form.editTitle": "\u7F16\u8F91\u4EFB\u52A1",
  "form.requiredSection": "\u89E6\u53D1\u6761\u4EF6",
  "form.more": "\u66F4\u591A\u9009\u9879",
  "form.less": "\u6536\u8D77\u66F4\u591A\u9009\u9879",
  "form.name": "\u540D\u79F0\uFF08\u53EF\u9009\uFF09",
  "form.namePlaceholder": "\u4F8B\u5982\uFF1A\u6BCF\u65E5\u6668\u62A5",
  "form.nameHint": "\u7559\u7A7A\u65F6\u663E\u793A\u4EFB\u52A1 ID \u524D 8 \u4F4D\u3002",
  "form.available": "\u542F\u7528\u4EFB\u52A1",
  "form.deliveryHint": "\u6295\u9012\u65F6\u6CE8\u660E\u89E6\u53D1\u5668\u6765\u6E90",
  "form.deliveryHintHint": "\u9ED8\u8BA4\u5F00\u542F\uFF1A\u6295\u9012\u6B63\u6587\u5916\u5305\u4E00\u5C42\u6807\u8BB0\uFF0C\u63D0\u793A agent \u8FD9\u662F\u89E6\u53D1\u5668\u6D88\u606F\uFF1B\u5173\u95ED\u540E\u76F4\u63A5\u6295\u9012\u539F\u6587\u3002",
  "form.atOnceHint": "\u4E00\u6B21\u6027\u4EFB\u52A1\uFF1A\u89E6\u53D1\uFF08\u65E0\u8BBA\u662F\u5426\u6267\u884C\uFF09\u540E\u4F1A\u81EA\u52A8\u5220\u9664\uFF0C\u53EF\u5728\u300C\u6267\u884C\u8BB0\u5F55\u300D\u91CC\u67E5\u770B\u3002",
  "form.probeOnceHint": "\u52FE\u9009\u540E\uFF1A\u9996\u6B21\u547D\u4E2D\u5373\u505C\u6B62\u5E76\u5220\u9664\u4EFB\u52A1\u3002",
  "form.keywordHint": "\u53EA\u5339\u914D\u7528\u6237/agent \u7684\u6B63\u6587\uFF0C\u4E0D\u5339\u914D\u601D\u8003\uFF08reasoning\uFF09\uFF1B\u51B7\u5374\u7559\u7A7A\u65F6\u540C\u4E00\u4EFB\u52A1\u5728\u4E00\u6B21\u7528\u6237\u8F93\u5165\u540E\u6700\u591A\u89E6\u53D1\u4E00\u6B21\u3002",
  "form.filter": "\u8FC7\u6EE4\u8868\u8FBE\u5F0F\uFF08\u53EF\u9009\uFF09",
  "form.filterHint": "\u89E6\u53D1\u540E\u5148\u6C42\u503C\uFF1B\u4E3A\u7A7A\u8868\u793A\u59CB\u7EC8\u901A\u8FC7\u3002",
  "form.actions": "\u52A8\u4F5C",
  "form.actionsEmpty": "\u8FD8\u6CA1\u6709\u52A8\u4F5C\uFF1B\u81F3\u5C11\u6DFB\u52A0\u4E00\u4E2A\u52A8\u4F5C\u624D\u80FD\u521B\u5EFA\u4EFB\u52A1\u3002",
  "form.actionsHint": "\u8BFB\u53D6\u7684\u52A8\u4F5C\u4EE5\u8868\u8FBE\u5F0F\u6E90\u7801\u663E\u793A\uFF1B\u76F4\u63A5\u7F16\u8F91\u6E90\u7801\u53EF\u4FDD\u6301\u539F\u6837\u3002",
  "form.addAction": "\u6DFB\u52A0\u52A8\u4F5C",
  "form.actionKind": "\u52A8\u4F5C\u7C7B\u578B",
  "form.removeAction": "\u5220\u9664\u52A8\u4F5C",
  "form.moveUp": "\u4E0A\u79FB",
  "form.moveDown": "\u4E0B\u79FB",
  "form.delayMs": "\u89E6\u53D1\u540E\u5EF6\u8FDF",
  "form.maxPerDay": "\u6BCF\u65E5\u6267\u884C\u4E0A\u9650",
  "form.maxTotal": "\u603B\u6267\u884C\u4E0A\u9650",
  "form.submitCreate": "\u521B\u5EFA\u4EFB\u52A1",
  "form.submitSave": "\u4FDD\u5B58\u4FEE\u6539",
  "form.submitting": "\u4FDD\u5B58\u4E2D\u2026",
  "form.invalidTitle": "\u8BF7\u4FEE\u6B63\u4EE5\u4E0B\u95EE\u9898",
  "form.discardTitle": "\u653E\u5F03\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\uFF1F",
  "form.discardDescription": "\u5173\u95ED\u540E\uFF0C\u672C\u6B21\u4FEE\u6539\u4E0D\u4F1A\u4FDD\u5B58\u3002",
  "form.discardConfirm": "\u653E\u5F03\u4FEE\u6539",
  "form.discardCancel": "\u7EE7\u7EED\u7F16\u8F91",
  "form.submitError": "\u4FDD\u5B58\u5931\u8D25",
  "form.createError": "\u521B\u5EFA\u5931\u8D25",
  "form.optionalHint": "\u53EF\u9009",
  "form.requiredHint": "\u5FC5\u586B",
  "form.burstHint": "\u5728\u7A97\u53E3\u671F\u5185\u6309\u95F4\u9694\u91CD\u590D\u6267\u884C\u3002",
  "form.msSuffix": "\u6BEB\u79D2",
  "detail.title": "\u4EFB\u52A1\u8BE6\u60C5",
  "detail.loading": "\u6B63\u5728\u52A0\u8F7D\u4EFB\u52A1\u8BE6\u60C5\u2026",
  "detail.emptyTitle": "\u6CA1\u6709\u53EF\u663E\u793A\u7684\u4EFB\u52A1",
  "detail.emptyDescription": "\u4ECE\u4EFB\u52A1\u5217\u8868\u6216\u770B\u677F\u6253\u5F00\u4E00\u4E2A\u4EFB\u52A1\u3002",
  "detail.deleted": "\u4EFB\u52A1\u5DF2\u5220\u9664",
  "detail.deletedTitle": "\u4EFB\u52A1\u5DF2\u5220\u9664",
  "detail.deletedByOneShot": "\u4EFB\u52A1\u5DF2\u4E0D\u5B58\u5728\uFF1A\u4E00\u6B21\u6027\u4EFB\u52A1\u5728\u89E6\u53D1\uFF08\u5373\u4F7F\u88AB\u8FC7\u6EE4\u8DF3\u8FC7\uFF09\u540E\u4F1A\u81EA\u52A8\u5220\u9664\uFF0C\u6267\u884C\u8BB0\u5F55\u53EF\u5728\u300C\u8BB0\u5F55\u300D\u9875\u67E5\u770B\u3002",
  "detail.notFound": "\u4EFB\u52A1\u5DF2\u4E0D\u5B58\u5728",
  "detail.available": "\u542F\u7528",
  "detail.paused": "\u6682\u505C",
  "detail.name": "\u540D\u79F0",
  "detail.status": "\u72B6\u6001",
  "detail.type": "\u7C7B\u578B",
  "detail.next": "\u4E0B\u6B21\u6267\u884C",
  "detail.version": "\u7248\u672C",
  "detail.session": "\u4F1A\u8BDD",
  "detail.global": "\u5168\u5C40",
  "detail.trigger": "\u89E6\u53D1\u5668",
  "detail.filter": "\u8FC7\u6EE4\u8868\u8FBE\u5F0F",
  "detail.actions": "\u52A8\u4F5C",
  "detail.actionEmpty": "\u6CA1\u6709\u52A8\u4F5C",
  "detail.delay": "\u89E6\u53D1\u540E\u5EF6\u8FDF",
  "detail.limits": "\u6267\u884C\u4E0A\u9650",
  "detail.maxPerDay": "\u6BCF\u65E5\u4E0A\u9650",
  "detail.maxTotal": "\u603B\u4E0A\u9650",
  "detail.state": "\u6267\u884C\u7EDF\u8BA1",
  "detail.today": "\u4ECA\u65E5",
  "detail.total": "\u7D2F\u8BA1",
  "detail.lastRun": "\u4E0A\u6B21\u6267\u884C",
  "detail.edit": "\u7F16\u8F91",
  "detail.delete": "\u5220\u9664",
  "detail.run": "\u7ACB\u5373\u8FD0\u884C",
  "detail.refresh": "\u5237\u65B0\u8BE6\u60C5",
  "detail.updated": "\u4EFB\u52A1\u5DF2\u66F4\u65B0",
  "field.triggerType": "\u89E6\u53D1\u7C7B\u578B",
  "field.atMode": "\u65F6\u95F4\u7C7B\u578B",
  "field.atAbsolute": "\u7EDD\u5BF9\u65F6\u95F4",
  "field.atRelative": "\u76F8\u5BF9\u65F6\u95F4",
  "field.at": "\u6267\u884C\u65F6\u95F4",
  "field.relativeMs": "\u76F8\u5BF9\u5F53\u524D\u65F6\u95F4",
  "field.rangeHint": "\u8D85\u51FA\u8303\u56F4\u7684\u6570\u503C\u7531 Host \u5939\u53D6\u5230\u5141\u8BB8\u533A\u95F4\u3002",
  "field.afterDelayMs": "\u7B49\u5F85\u65F6\u957F",
  "field.intervalMs": "\u95F4\u9694",
  "field.intervalFallback": "\u968F\u673A\u89E6\u53D1\u65F6\u4EC5\u4F5C\u515C\u5E95\uFF08\u91C7\u6837\u5931\u8D25\u624D\u4F7F\u7528\uFF09",
  "field.jitterMs": "\u6296\u52A8\uFF08\u53EF\u9009\uFF09",
  "field.randomKind": "\u968F\u673A\u5206\u5E03",
  "field.randomKindHint": "\u5468\u671F\u89E6\u53D1\u53EF\u7559\u7A7A\uFF1B\u968F\u673A\u89E6\u53D1\u5FC5\u987B\u9009\u62E9\u5206\u5E03\u3002",
  "field.randomHintPeriodic": "\u53EF\u9009\u3002\u9009\u62E9\u5206\u5E03\u540E\uFF0C\u6BCF\u6B21\u95F4\u9694\u6309\u5206\u5E03\u91CD\u65B0\u91C7\u6837\uFF0C\u300C\u95F4\u9694\u300D\u53EA\u4F5C\u91C7\u6837\u5931\u8D25\u515C\u5E95\uFF1B\u6296\u52A8\u53E0\u52A0\u5728\u91C7\u6837\u7ED3\u679C\u4E0A\u3002",
  "field.randomHintRandom": "\u968F\u673A\u89E6\u53D1=\u6BCF\u6B21\u6309\u5206\u5E03\u91CD\u65B0\u91C7\u6837\u7684\u5468\u671F\u89E6\u53D1\uFF1B\u300C\u95F4\u9694\u300D\u4EC5\u4F5C\u515C\u5E95\uFF0C\u5FC5\u987B\u9009\u62E9\u5206\u5E03\u3002",
  "field.randomMinMs": "\u6700\u77ED\u95F4\u9694",
  "field.randomMaxMs": "\u6700\u957F\u95F4\u9694",
  "field.randomMeanMs": "\u5747\u503C",
  "field.randomStddevMs": "\u6807\u51C6\u5DEE",
  "field.expression": "Cron \u8868\u8FBE\u5F0F\uFF08\u5206 \u65F6 \u65E5 \u6708 \u5468\uFF09",
  "field.events": "\u89E6\u53D1\u4E8B\u4EF6\uFF08\u6BCF\u884C\u4E00\u4E2A\uFF09",
  "field.variableName": "\u53D8\u91CF\u540D",
  "field.keywords": "\u5173\u952E\u8BCD\uFF08\u6BCF\u884C\u4E00\u4E2A\uFF09",
  "field.keywordsHint": "\u5B57\u9762\u5305\u542B\u5339\u914D\uFF1B\u6700\u591A 32 \u4E2A\uFF0C\u6BCF\u4E2A\u4E0D\u8D85\u8FC7 128 \u5B57\u7B26\u3002",
  "field.keywordsPlaceholder": "\u4F8B\u5982\uFF1A\u90E8\u7F72\u5B8C\u6210",
  "field.keywordSource": "\u5339\u914D\u6765\u6E90",
  "field.caseSensitive": "\u533A\u5206\u5927\u5C0F\u5199",
  "field.cooldownTurns": "\u51B7\u5374\u8F6E\u6570\uFF08\u53EF\u9009\uFF09",
  "field.cooldownTurnsHint": "\u7559\u7A7A = \u76F4\u5230\u4E0B\u4E00\u6761\u771F\u5B9E\u7528\u6237\u6D88\u606F\uFF1B0 = \u4E0D\u51B7\u5374\uFF1BN = \u89E6\u53D1\u540E\u8DF3\u8FC7\u5F53\u524D turn \u5269\u4F59\u4E0E\u540E\u7EED N \u4E2A turn\u3002",
  "keywordSource.both": "\u7528\u6237\u548C agent",
  "keywordSource.user": "\u4EC5\u7528\u6237",
  "keywordSource.assistant": "\u4EC5 agent",
  "field.url": "URL \u5730\u5740",
  "field.command": "\u547D\u4EE4",
  "field.cwd": "\u5DE5\u4F5C\u76EE\u5F55\uFF08\u53EF\u9009\uFF09",
  "field.timeoutMs": "\u8D85\u65F6\uFF08\u53EF\u9009\uFF09",
  "field.maxBytes": "\u6700\u5927\u5B57\u8282\u6570\uFF08\u53EF\u9009\uFF09",
  "field.condition": "\u6761\u4EF6\u8868\u8FBE\u5F0F\uFF08\u53EF\u9009\uFF09",
  "field.once": "\u53EA\u6267\u884C\u4E00\u6B21",
  "field.burst": "\u7A81\u53D1\u6A21\u5F0F",
  "field.burstIntervalMs": "\u7A81\u53D1\u95F4\u9694",
  "field.burstWindowMs": "\u7A81\u53D1\u7A97\u53E3",
  "field.actionKind": "\u52A8\u4F5C\u7C7B\u578B",
  "field.actionPrompt": "\u63D0\u793A\u8BCD",
  "field.actionEvent": "\u4E8B\u4EF6\u540D",
  "field.actionPool": "\u4E8B\u4EF6\u6C60\u540D\u79F0",
  "field.actionCount": "\u62BD\u53D6\u6570\u91CF\uFF08\u53EF\u9009\uFF09",
  "field.actionVarName": "\u53D8\u91CF\u540D",
  "field.actionKvKey": "KV key",
  "field.actionExpression": "\u8868\u8FBE\u5F0F",
  "field.actionSource": "\u8868\u8FBE\u5F0F\u6E90\u7801",
  "field.name": "\u540D\u79F0",
  "field.available": "\u542F\u7528",
  "field.filter": "\u8FC7\u6EE4\u8868\u8FBE\u5F0F",
  "field.delayMs": "\u89E6\u53D1\u540E\u5EF6\u8FDF",
  "field.maxPerDay": "\u6BCF\u65E5\u6267\u884C\u4E0A\u9650",
  "field.maxTotal": "\u603B\u6267\u884C\u4E0A\u9650",
  "field.actions": "\u52A8\u4F5C",
  "actionKind.sendPrompt": "\u53D1\u9001\u63D0\u793A\u8BCD",
  "actionKind.sendEvent": "\u53D1\u9001\u4E8B\u4EF6",
  "actionKind.sentEventPool": "\u4ECE\u4E8B\u4EF6\u6C60\u53D1\u9001",
  "actionKind.setVar": "\u8BBE\u7F6E\u53D8\u91CF",
  "actionKind.storeKey": "\u5199 KV",
  "actionKind.expression": "\u8868\u8FBE\u5F0F\u6E90\u7801",
  "validation.triggerType": "\u672A\u77E5\u7684\u89E6\u53D1\u7C7B\u578B",
  "validation.required": "\u5FC5\u586B",
  "validation.at": "\u8BF7\u9009\u62E9\u6709\u6548\u7684\u65F6\u95F4",
  "validation.nameRequired": "Host \u4E0D\u652F\u6301\u6E05\u7A7A\u5DF2\u6709\u540D\u79F0\uFF1B\u8BF7\u586B\u5199\u540D\u79F0\u6216\u4FDD\u7559\u539F\u503C",
  "validation.relativeRange": "\u76F8\u5BF9\u65F6\u95F4\u5FC5\u987B\u662F\u6B63\u6574\u6570\u6BEB\u79D2\uFF08\u81F3\u5C11 1 \u6BEB\u79D2\uFF09",
  "validation.number": "\u5FC5\u987B\u662F\u6570\u5B57",
  "validation.integer": "\u5FC5\u987B\u662F\u6574\u6570",
  "validation.range": "\u6570\u503C\u8D85\u51FA\u5141\u8BB8\u8303\u56F4",
  "validation.cron": "Cron \u8868\u8FBE\u5F0F\u5FC5\u987B\u662F 5 \u6BB5",
  "validation.events": "\u81F3\u5C11\u9700\u8981\u4E00\u4E2A\u5408\u6CD5\u4E8B\u4EF6\u540D",
  "validation.varName": "\u53D8\u91CF\u540D\u4E0D\u5408\u6CD5",
  "validation.keywords": "\u81F3\u5C11\u9700\u8981\u4E00\u4E2A\u5173\u952E\u8BCD",
  "validation.keywordsCount": "\u5173\u952E\u8BCD\u6700\u591A 32 \u4E2A",
  "validation.keywordLength": "\u5355\u4E2A\u5173\u952E\u8BCD\u4E0D\u80FD\u8D85\u8FC7 128 \u5B57\u7B26",
  "validation.keywordSource": "\u5339\u914D\u6765\u6E90\u4E0D\u5408\u6CD5",
  "validation.keywordGlobal": "\u5173\u952E\u8BCD\u89E6\u53D1\u53EA\u652F\u6301\u4F1A\u8BDD\u4EFB\u52A1\uFF08\u5168\u5C40\u4EFB\u52A1\u6CA1\u6709\u4F1A\u8BDD\u6B63\u6587\uFF09",
  "validation.cooldownTurns": "\u51B7\u5374\u8F6E\u6570\u5FC5\u987B\u662F 0\u20131000 \u7684\u6574\u6570",
  "validation.url": "\u9700\u8981\u5408\u6CD5\u7684 http(s) URL",
  "validation.command": "\u547D\u4EE4\u4E0D\u80FD\u4E3A\u7A7A",
  "validation.randomKind": "\u8BF7\u9009\u62E9\u968F\u673A\u5206\u5E03",
  "validation.randomRange": "\u968F\u673A\u53C2\u6570\u4E0D\u5408\u6CD5",
  "validation.jitter": "\u6296\u52A8\u4E0D\u80FD\u5927\u4E8E\u95F4\u9694",
  "validation.burst": "\u7A81\u53D1\u95F4\u9694/\u7A97\u53E3\u4E0D\u5408\u6CD5",
  "validation.globalSendPrompt": "\u5168\u5C40\u4EFB\u52A1\u4E0D\u652F\u6301\u53D1\u9001\u63D0\u793A\u8BCD\uFF08\u6CA1\u6709\u53EF\u4EA4\u4ED8\u7684\u4F1A\u8BDD\uFF09",
  "validation.actions": "\u5B58\u5728\u65E0\u6548\u52A8\u4F5C",
  "validation.actionsRequired": "\u81F3\u5C11\u9700\u8981\u6DFB\u52A0\u4E00\u4E2A\u52A8\u4F5C",
  "validation.actionsStatementsOnly": '\u52A8\u4F5C\u53EA\u652F\u6301\u8868\u8FBE\u5F0F\u8BED\u53E5\uFF08\u5982 sendEvent("x"); flag = 1\uFF09\uFF0C\u4E0D\u652F\u6301 JSON',
  "validation.actionsTrivial": '\u8868\u8FBE\u5F0F\u52A8\u4F5C\u8981\u6709\u5B9E\u9645\u6548\u679C\uFF08\u51FD\u6570\u8C03\u7528\u6216\u8D4B\u503C\uFF09\uFF0C\u4F8B\u5982 sendPrompt("\u2026") \u6216 x = 1',
  "validation.actionsExpr": "\u8868\u8FBE\u5F0F\u52A8\u4F5C\u8BED\u6CD5\u4E0D\u5408\u6CD5",
  "validation.filter": "\u8FC7\u6EE4\u8868\u8FBE\u5F0F\u5FC5\u987B\u662F\u6587\u672C",
  "confirm.title": "\u9700\u8981\u786E\u8BA4",
  "confirm.taskDelete": "\u5220\u9664\u4EFB\u52A1\u300C{name}\u300D\uFF08{target}\uFF09\uFF1F\u6B64\u64CD\u4F5C\u4E0D\u53EF\u64A4\u9500\u3002",
  "confirm.taskUpdate": "\u4FDD\u5B58\u5BF9\u4EFB\u52A1\u300C{name}\u300D\uFF08{target}\uFF09\u7684\u4FEE\u6539\uFF1F",
  "confirm.taskToggle": "\u5207\u6362\u4EFB\u52A1\u300C{name}\u300D\uFF08{target}\uFF09\u7684\u542F\u7528\u72B6\u6001\uFF1F",
  "confirm.variableWrite": "\u4FDD\u5B58\u53D8\u91CF\u300C{name}\u300D\uFF08{target}\uFF09\uFF1F",
  "confirm.variableDelete": "\u5220\u9664\u53D8\u91CF\u300C{name}\u300D\uFF08{target}\uFF09\uFF1F",
  "confirm.kvWrite": "\u4FDD\u5B58\u952E\u503C\u300C{key}\u300D\uFF08{target}\uFF09\uFF1F",
  "confirm.kvDelete": "\u5220\u9664\u952E\u503C\u300C{key}\u300D\uFF08{target}\uFF09\uFF1F",
  "confirm.poolWrite": "\u4FEE\u6539\u6C60\u300C{name}\u300D\uFF08{target}\uFF09\uFF1F",
  "confirm.poolCreate": "\u521B\u5EFA{target}\u300C{name}\u300D\uFF1F",
  "confirm.poolDelete": "\u5220\u9664{target}\u300C{name}\u300D\u53CA\u5168\u90E8\u6761\u76EE\uFF1F",
  "confirm.poolEntrySet": "\u4FDD\u5B58{target}\u300C{pool}\u300D\u7684\u6761\u76EE\u300C{entry}\u300D\uFF1F",
  "confirm.poolEntryDelete": "\u5220\u9664{target}\u300C{pool}\u300D\u7684\u6761\u76EE\u300C{entry}\u300D\uFF1F",
  "confirm.securityWrite": "\u4FDD\u5B58\u5B89\u5168\u7B56\u7565\uFF08{target}\uFF09\uFF1Ashell {shell} \u6761 / web {web} \u6761 / IP \u767D\u540D\u5355 {cidr} \u6761\uFF0C\u65B0\u589E {added}\u3001\u5220\u9664 {removed}\uFF1F",
  "confirm.generic": "\u6267\u884C\u6B64\u64CD\u4F5C\uFF08{target}\uFF09\uFF1F",
  "confirm.targetGlobal": "\u5168\u5C40",
  "confirm.targetSession": "\u4F1A\u8BDD {id}",
  "confirm.targetSessionLabel": "\u4F1A\u8BDD\u300C{label}\u300D",
  "confirm.confirm": "\u786E\u8BA4",
  "confirm.cancel": "\u53D6\u6D88",
  "summary.at": "\u5B9A\u65F6\uFF1A{at}",
  "summary.after": "{duration} \u540E\u7EE7\u7EED",
  "summary.periodic": "\u6BCF {interval} \u89E6\u53D1",
  "summary.periodicJitter": "\u6BCF {interval} \u89E6\u53D1\uFF08\u6296\u52A8 \xB1{jitter}\uFF09",
  "summary.random": "\u6BCF {interval}\uFF0C\u6309{kind}\u968F\u673A",
  "summary.randomInterval": "\u6BCF {interval} \u968F\u673A\u89E6\u53D1",
  "summary.cron": "Cron {expression}",
  "summary.event": "\u4E8B\u4EF6\uFF1A{events}",
  "summary.variable": "\u53D8\u91CF\uFF1A{name}",
  "summary.keyword": "\u5173\u952E\u8BCD\uFF1A{keywords}",
  "summary.keywordNoCooldown": "\u5173\u952E\u8BCD\uFF1A{keywords}\uFF08\u4E0D\u51B7\u5374\uFF09",
  "summary.keywordCooldown": "\u5173\u952E\u8BCD\uFF1A{keywords}\uFF08\u51B7\u5374 {turns} \u8F6E\uFF09",
  "summary.shell": "Shell\uFF1A{command}",
  "summary.web": "Web\uFF1A{url}",
  "summary.unknown": "\u672A\u77E5\u89E6\u53D1\u5668\uFF08{type}\uFF09",
  "summary.randomKind.uniform": "\u5747\u5300",
  "summary.randomKind.normal": "\u6B63\u6001",
  "summary.randomKind.exponential": "\u6307\u6570",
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
  "error.remote-access/denied": "\u6CA1\u6709\u8BBF\u95EE\u6743\u9650",
  "decorations.chipIdle": "\u89E6\u53D1\u5668",
  "decorations.chipIdleTitle": "\u6253\u5F00\u672C\u4F1A\u8BDD\u7684\u89E6\u53D1\u5668\u7BA1\u7406",
  "decorations.chip": "{count} \u4E2A\u4EFB\u52A1 \xB7 \u4E0B\u6B21 {next}",
  "decorations.chipNoNext": "{count} \u4E2A\u4EFB\u52A1",
  "decorations.chipTitle": "\u5171 {total} \u4E2A\u4EFB\u52A1\uFF0C{active} \u4E2A\u6D3B\u52A8",
  "decorations.markTitle": "{count} \u4E2A\u6D3B\u52A8\u4EFB\u52A1",
  "decorations.hoverTitle": "\u672C\u4F1A\u8BDD\u4EFB\u52A1",
  "decorations.hoverLoading": "\u6B63\u5728\u52A0\u8F7D\u4EFB\u52A1\u2026",
  "decorations.hoverEmpty": "\u6CA1\u6709\u53EF\u663E\u793A\u7684\u4EFB\u52A1",
  "decorations.hoverError": "\u4EFB\u52A1\u52A0\u8F7D\u5931\u8D25",
  "decorations.hoverRetry": "\u91CD\u8BD5",
  "decorations.hoverMore": "\u8FD8\u6709 {count} \u4E2A\u4EFB\u52A1",
  "decorations.hoverNext": "\u4E0B\u6B21 {time}",
  "chat.trigger.chip": "\u23F1 \u89E6\u53D1\u5668 \xB7 {name} \xB7 {time}",
  "chat.trigger.chipNoTime": "\u23F1 \u89E6\u53D1\u5668 \xB7 {name}",
  "chat.trigger.title": "\u4EFB\u52A1 {name}\uFF08{taskId}\uFF09\n\u7C7B\u578B\uFF1A{type}\n\u89E6\u53D1\u65F6\u95F4\uFF1A{time}{delay}",
  "chat.trigger.unknownTask": "\u89E6\u53D1\u5668\u6295\u9012",
  "chat.trigger.delayWake": "\uFF08\u5EF6\u65F6\u5524\u9192\uFF09",
  "settings.title": "\u89E6\u53D1\u5668",
  "settings.subtitle": "dsh-trigger \u8FD0\u884C\u4FE1\u606F\uFF08\u53EA\u8BFB\uFF09",
  "settings.version": "\u7248\u672C",
  "settings.storageRoot": "\u5B58\u50A8\u6839\u76EE\u5F55",
  "settings.timeZone": "\u65F6\u533A",
  "settings.maxRounds": "\u6700\u5927\u8F6E\u6B21",
  "settings.inboxQueueSize": "\u6536\u4EF6\u7BB1\u961F\u5217\u4E0A\u9650",
  "settings.sandbox": "\u6C99\u7BB1",
  "settings.sandbox.bwrap": "bwrap",
  "settings.sandbox.unavailable": "\u4E0D\u53EF\u7528",
  "settings.sandboxWarning": "\u6C99\u7BB1\u4E0D\u53EF\u7528\uFF1Ashell \u63A2\u9488\u5DF2\u7981\u7528\uFF0Cweb \u63A2\u9488\u4E0D\u53D7\u5F71\u54CD\u3002",
  "settings.refresh": "\u5237\u65B0",
  "settings.loading": "\u6B63\u5728\u8BFB\u53D6\u8FD0\u884C\u4FE1\u606F\u2026",
  "settings.error": "\u8FD0\u884C\u4FE1\u606F\u8BFB\u53D6\u5931\u8D25",
  "settings.retry": "\u91CD\u8BD5",
  "settings.docs": "\u6587\u6863",
  "settings.readOnly": "\u6B64\u9875\u53EA\u8BFB\uFF1B\u914D\u7F6E\u8BF7\u4FEE\u6539 cordis.patch.yml\u3002"
});

// src/client/i18n/index.js
var NS = "dsh-trigger-task";
var MANAGER_NS = "dsh-trigger-task.manager";
var DICTIONARIES = Object.freeze({ zh, en });

// src/client/manager/scope.js
function activeSessionIdFromSnapshot(snapshot) {
  try {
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
function resolveActiveSessionId(ctx) {
  try {
    const sessions = ctx?.sessions ?? ctx?.get?.("sessions");
    return activeSessionIdFromSnapshot(sessions?.list?.getSnapshot?.());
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

// src/client/shared/format.js
var MINUTE_MS = 60 * 1e3;
var HOUR_MS = 60 * MINUTE_MS;
var DAY_MS = 24 * HOUR_MS;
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
function pad2(value) {
  return String(value).padStart(2, "0");
}
function formatDateTime(ms, locale = "zh") {
  const date = validDate(ms);
  if (date === null) return DASH;
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  if (locale === "en") {
    return `${EN_MONTHS_SHORT[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} ${time}`;
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${time}`;
}
function formatTime(ms) {
  const date = validDate(ms);
  if (date === null) return DASH;
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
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
  const days = Math.round((dayNumber(target) - dayNumber(reference)) / DAY_MS);
  if (days === 1) return t("time.tomorrow");
  if (days === -1) return t("time.yesterday");
  if (abs < HOUR_MS) {
    const count2 = Math.max(1, Math.round(abs / MINUTE_MS));
    return delta < 0 ? t("time.minutesAgo", { count: count2 }) : t("time.inMinutes", { count: count2 });
  }
  if (abs < DAY_MS) {
    const count2 = Math.max(1, Math.round(abs / HOUR_MS));
    return delta < 0 ? t("time.hoursAgo", { count: count2 }) : t("time.inHours", { count: count2 });
  }
  const count = Math.max(2, Math.round(abs / DAY_MS));
  return delta < 0 ? t("time.daysAgo", { count }) : t("time.inDays", { count });
}
function formatDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "0s";
  const units = [
    ["d", DAY_MS],
    ["h", HOUR_MS],
    ["m", MINUTE_MS],
    ["s", 1e3]
  ];
  let remaining = Math.floor(ms / 1e3) * 1e3;
  const parts = [];
  for (const [label, size] of units) {
    if (parts.length === 2) break;
    const value = Math.floor(remaining / size);
    if (value > 0) {
      parts.push(`${value}${label}`);
      remaining -= value * size;
    }
  }
  return parts.length === 0 ? "0s" : parts.join(" ");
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
function nextRunView(entry, now, t) {
  const label = nextRunLabel(entry, now, t);
  if (label !== DASH) return { label, expired: false };
  if (entry !== null && entry !== void 0 && entry.triggerType === "at" && entry.available !== false) {
    return {
      label: t("tasks.nextRunExpired"),
      expired: true,
      title: t("tasks.nextRunExpiredHint")
    };
  }
  return { label, expired: false };
}
function errorLabel(t, code) {
  const key = `error.${code ?? "unknown"}`;
  const text4 = t(key);
  return text4 === key ? t("error.unknown") : text4;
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

// src/client/decorations/model.js
var TRIGGER_DELIVERY_KIND = "trigger-delivery";
var TRIGGER_SOURCE_KIND = "dsh-trigger-source";
var HOVER_TASK_LIMIT = 3;
var DECORATION_I18N_KEYS = Object.freeze([
  "decorations.chip",
  "decorations.chipIdle",
  "decorations.chipIdleTitle",
  "decorations.chipNoNext",
  "decorations.chipTitle",
  "decorations.markTitle",
  "decorations.hoverTitle",
  "decorations.hoverLoading",
  "decorations.hoverEmpty",
  "decorations.hoverError",
  "decorations.hoverRetry",
  "decorations.hoverMore",
  "decorations.hoverNext"
]);
var CHAT_TRIGGER_I18N_KEYS = Object.freeze([
  "chat.trigger.chip",
  "chat.trigger.chipNoTime",
  "chat.trigger.title",
  "chat.trigger.unknownTask",
  "chat.trigger.delayWake"
]);
var DASH2 = "\u2014";
function safeTime(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function safeCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}
function normalizeSessionRow(item) {
  if (item === null || typeof item !== "object") return null;
  const sessionId = (
    /** @type {{ sessionId?: unknown }} */
    item.sessionId
  );
  if (typeof sessionId !== "string" || sessionId === "") return null;
  return {
    sessionId,
    total: safeCount(
      /** @type {{ total?: unknown }} */
      item.total
    ),
    active: safeCount(
      /** @type {{ active?: unknown }} */
      item.active
    ),
    nextAt: safeTime(
      /** @type {{ nextAt?: unknown }} */
      item.nextAt
    )
  };
}
function normalizeTotals(value) {
  if (value === null || typeof value !== "object") {
    return { total: 0, active: 0, nextAt: null };
  }
  return {
    total: safeCount(
      /** @type {{ total?: unknown }} */
      value.total
    ),
    active: safeCount(
      /** @type {{ active?: unknown }} */
      value.active
    ),
    nextAt: safeTime(
      /** @type {{ nextAt?: unknown }} */
      value.nextAt
    )
  };
}
function normalizeSessionCatalog(result) {
  const bySessionId = {};
  if (result !== null && typeof result === "object") {
    const items = (
      /** @type {{ items?: unknown }} */
      result.items
    );
    if (Array.isArray(items)) {
      for (const raw of items) {
        const row = normalizeSessionRow(raw);
        if (row === null) continue;
        bySessionId[row.sessionId] = row;
      }
    }
  }
  return {
    bySessionId,
    global: normalizeTotals(
      result !== null && typeof result === "object" ? (
        /** @type {{ global?: unknown }} */
        result.global
      ) : null
    )
  };
}
function sessionEntry(sessions, sessionId) {
  if (sessions === null || sessions === void 0) return null;
  if (typeof sessionId !== "string" || sessionId === "") return null;
  const rows = sessions.bySessionId;
  if (rows === null || typeof rows !== "object") return null;
  if (!Object.prototype.hasOwnProperty.call(rows, sessionId)) return null;
  const row = rows[sessionId];
  return row === null || typeof row !== "object" ? null : row;
}
function sessionSummary(entry) {
  const total = safeCount(entry?.total);
  const active = safeCount(entry?.active);
  return {
    total,
    active,
    nextAt: safeTime(entry?.nextAt),
    hasTasks: total > 0,
    hasActive: active > 0
  };
}
function sessionChipText(entry, now, t) {
  if (entry === null || typeof entry !== "object") return null;
  const summary = sessionSummary(entry);
  if (!summary.hasTasks) {
    return {
      count: 0,
      idle: true,
      label: t("decorations.chipIdle"),
      title: t("decorations.chipIdleTitle"),
      summary
    };
  }
  const count = summary.hasActive ? summary.active : summary.total;
  const label = summary.nextAt === null ? t("decorations.chipNoNext", { count }) : t("decorations.chip", { count, next: formatRelative(summary.nextAt, now, t) });
  return {
    count,
    idle: false,
    label,
    title: t("decorations.chipTitle", { total: summary.total, active: summary.active }),
    summary
  };
}
function sessionChipView(sessions, sessionId, now, t) {
  if (typeof sessionId !== "string" || sessionId === "") return null;
  const entry = sessionEntry(sessions, sessionId);
  if (entry !== null) return sessionChipText(entry, now, t);
  return sessionChipText({ total: 0, active: 0, nextAt: null }, now, t);
}
function hoverItems(tasks, limit = HOVER_TASK_LIMIT) {
  if (!Array.isArray(tasks)) return [];
  const seen = /* @__PURE__ */ new Set();
  const rows = [];
  for (let index = 0; index < tasks.length; index += 1) {
    const task = tasks[index];
    if (task === null || typeof task !== "object") continue;
    const taskId = (
      /** @type {{ taskId?: unknown }} */
      task.taskId
    );
    if (typeof taskId !== "string" || taskId === "" || seen.has(taskId)) continue;
    seen.add(taskId);
    rows.push({
      taskId,
      sessionId: typeof task.sessionId === "string" && task.sessionId !== "" ? task.sessionId : null,
      name: typeof task.name === "string" && task.name !== "" ? task.name : null,
      label: taskLabel(task),
      triggerType: typeof task.triggerType === "string" ? task.triggerType : "",
      nextAt: safeTime(task.nextAt),
      nextApproximate: task.nextApproximate === true,
      index
    });
  }
  rows.sort((left, right) => {
    if (left.nextAt === null && right.nextAt !== null) return 1;
    if (left.nextAt !== null && right.nextAt === null) return -1;
    if (left.nextAt !== null && right.nextAt !== null && left.nextAt !== right.nextAt) {
      return left.nextAt - right.nextAt;
    }
    return left.index - right.index;
  });
  const bounded = Number.isSafeInteger(limit) && limit > 0 ? limit : HOVER_TASK_LIMIT;
  return rows.slice(0, bounded).map(({ index: _index, ...row }) => row);
}
function taskTarget(task, sessionId) {
  const taskSessionId = typeof task?.sessionId === "string" && task.sessionId !== "" ? task.sessionId : null;
  if (taskSessionId !== null) {
    return { scope: "session", sessionId: taskSessionId, taskId: task.taskId };
  }
  if (typeof sessionId === "string" && sessionId !== "") {
    return { scope: "session", sessionId, taskId: task.taskId };
  }
  return { scope: "global", sessionId: null, taskId: task.taskId };
}
function isTriggerSource(source) {
  return source !== null && typeof source === "object" && /** @type {{ kind?: unknown }} */
  source.kind === "trigger";
}
function firedAtOf(source) {
  return source !== null && typeof source === "object" ? safeTime(
    /** @type {{ firedAt?: unknown }} */
    source.firedAt
  ) : null;
}
function triggerTypeLabel(t, type) {
  if (typeof type !== "string" || type === "") return DASH2;
  const key = `triggerType.${type}`;
  const label = t(key);
  return typeof label === "string" && label !== key ? label : type;
}
function triggerSourceLabel(source, now, t, locale = "zh") {
  if (typeof now === "function") {
    locale = typeof t === "string" ? t : locale;
    t = now;
    now = Date.now();
  }
  if (!isTriggerSource(source)) return null;
  const raw = (
    /** @type {{ taskId?: unknown, taskName?: unknown, triggerType?: unknown, isDelayWake?: unknown }} */
    source
  );
  const taskId = typeof raw.taskId === "string" ? raw.taskId : "";
  const name = typeof raw.taskName === "string" && raw.taskName.trim() !== "" ? raw.taskName.trim() : taskId !== "" ? taskId.slice(0, 8) : t("chat.trigger.unknownTask");
  const triggerType = typeof raw.triggerType === "string" ? raw.triggerType : "";
  const firedAt = firedAtOf(source);
  const timeLabel = firedAt === null ? "" : formatRelative(firedAt, now, t);
  const isDelayWake = raw.isDelayWake === true;
  const delayWake = isDelayWake ? t("chat.trigger.delayWake") : "";
  const typeLabel = triggerTypeLabel(t, triggerType);
  const absolute = firedAt === null ? t("common.none") : `${timeLabel} (${formatDateTime(firedAt, locale)})`;
  const label = timeLabel === "" ? t("chat.trigger.chipNoTime", { name }) : t("chat.trigger.chip", { name, time: timeLabel });
  const title = t("chat.trigger.title", {
    name,
    taskId: taskId === "" ? DASH2 : taskId,
    type: typeLabel,
    time: absolute,
    delay: delayWake
  });
  return {
    taskId,
    name,
    triggerType,
    triggerTypeLabel: typeLabel,
    firedAt,
    timeLabel,
    isDelayWake,
    delayWake,
    label,
    title
  };
}
function mergeTurnSources(messages) {
  if (!Array.isArray(messages)) return [];
  const byTurn = /* @__PURE__ */ new Map();
  for (const message of messages) {
    if (message === null || typeof message !== "object") continue;
    const turn = message.turn;
    if (!Number.isSafeInteger(turn)) continue;
    const source = message.source;
    if (!isTriggerSource(source)) continue;
    const firedAt = firedAtOf(source) ?? safeTime(message.time);
    const existing = byTurn.get(turn);
    if (existing === void 0) {
      byTurn.set(turn, { turn, source, firedAt, count: 1 });
      continue;
    }
    existing.count += 1;
    if (firedAt !== null && (existing.firedAt === null || firedAt < existing.firedAt)) {
      existing.firedAt = firedAt;
      existing.source = source;
    }
  }
  return [...byTurn.values()];
}
function locationTurn(location) {
  if (location === null || typeof location !== "object") return null;
  if (location.kind !== "turn" && location.kind !== "step") return null;
  const turn = location.turn;
  if (Number.isSafeInteger(turn)) return turn;
  return Number.isSafeInteger(turn?.turn) ? turn.turn : null;
}
function sameTriggerSource(left, right) {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  const a = (
    /** @type {Record<string, unknown>} */
    left
  );
  const b = (
    /** @type {Record<string, unknown>} */
    right
  );
  return a.kind === b.kind && a.taskId === b.taskId && a.taskName === b.taskName && a.triggerType === b.triggerType && a.firedAt === b.firedAt && a.isDelayWake === b.isDelayWake;
}
function sameDeliveryState(left, right) {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  return left.turn === right.turn && left.count === right.count && left.firedAt === right.firedAt && left.messageId === right.messageId && left.time === right.time && sameTriggerSource(left.source, right.source);
}
function triggerMessageEntry(event, location) {
  if (event?.type !== "user/message") return null;
  const source = event?.data?.source;
  if (!isTriggerSource(source)) return null;
  const turn = locationTurn(location);
  if (turn === null) return null;
  return {
    turn,
    source,
    time: safeTime(event.time),
    messageId: typeof event.data.id === "string" || typeof event.data.id === "number" ? String(event.data.id) : null,
    firedAt: firedAtOf(source) ?? safeTime(event.time)
  };
}
function createTriggerSourceDefinition() {
  return {
    kind: TRIGGER_SOURCE_KIND,
    match: (event) => event?.type === "user/message" && isTriggerSource(event?.data?.source) ? { id: TRIGGER_SOURCE_KIND, role: "start" } : null,
    start: (_context, match) => {
      const entry = triggerMessageEntry(match.event, match.location);
      return entry === null ? { turn: null, entries: [] } : { turn: entry.turn, entries: [entry] };
    },
    update: (context, match) => {
      const entry = triggerMessageEntry(match.event, match.location);
      const state = context?.state;
      if (entry === null) return state;
      const entries = Array.isArray(state?.entries) ? state.entries : [];
      if (state?.turn !== entry.turn) {
        return { turn: entry.turn, entries: [entry] };
      }
      if (entry.messageId !== null && entries.some((existing) => existing?.turn === entry.turn && existing?.messageId === entry.messageId)) {
        return state;
      }
      return { turn: entry.turn, entries: [...entries, entry] };
    },
    publication: () => "none"
  };
}
function createTriggerDeliveryDefinition() {
  return {
    kind: TRIGGER_DELIVERY_KIND,
    match: (event) => {
      if (event?.type !== "turn/end") return null;
      const turn = event?.data?.turn;
      return Number.isSafeInteger(turn) ? { id: String(turn), role: "start" } : null;
    },
    start: (_context, match, reader) => {
      const turn = match.event.data.turn;
      const capture = typeof reader?.previous === "function" ? reader.previous(TRIGGER_SOURCE_KIND) : void 0;
      const captured = Array.isArray(capture?.state?.entries) ? capture.state.entries : [];
      const entries = capture?.state?.turn === turn ? captured : captured.filter((entry) => entry.turn === turn);
      const merged = mergeTurnSources(entries);
      const first = merged[0];
      if (first === void 0) {
        return { turn, source: null, firedAt: null, count: 0, messageId: null, time: null };
      }
      return {
        turn,
        source: first.source,
        firedAt: first.firedAt,
        count: first.count,
        messageId: null,
        time: null
      };
    },
    update: (context) => context.state,
    publication: () => "none",
    buildLocationData: (context, scope, previous) => {
      const state = context.state;
      if (scope !== "turn" || state === void 0 || !isTriggerSource(state.source)) return null;
      if (previous?.kind === "turn" && previous.turn === state.turn && previous.key === TRIGGER_DELIVERY_KIND && sameDeliveryState(previous.value, state)) {
        return previous;
      }
      return {
        kind: "turn",
        turn: state.turn,
        key: TRIGGER_DELIVERY_KIND,
        value: state
      };
    }
  };
}

// src/client/decorations/register.js
function warnSlotUnavailable(name, error) {
  try {
    console.warn(`[dsh-trigger] slot "${name}" unavailable`, error);
  } catch {
  }
}
function warnServiceUnavailable(name, detail = void 0) {
  try {
    console.warn(
      `[dsh-trigger] optional service "${name}" unavailable; its decorations are skipped`,
      detail
    );
  } catch {
  }
}
function bindSlot(slots, name, definition, component, collect = () => {
}, onError = warnSlotUnavailable) {
  try {
    if (slots === null || slots === void 0 || typeof slots.inject !== "function") {
      throw new Error("slots.inject is unavailable");
    }
    const dispose = slots.inject(name, () => slots.register(definition, component));
    try {
      collect(dispose);
    } catch {
    }
    return true;
  } catch (error) {
    onError(name, error);
    return false;
  }
}

// src/client/decorations/SessionHoverCard.jsx
var import_react2 = require("react");

// src/client/shared/hooks.js
var import_react = require("react");

// src/client/shared/sequence.js
function createRequestSequence() {
  let latest = 0;
  return {
    /** Stamp a newly started run; older tokens stop being current. */
    next() {
      latest += 1;
      return latest;
    },
    /** The token of the most recently started run (0 = none yet). */
    current() {
      return latest;
    },
    /** Whether `token` still belongs to the latest run. */
    isCurrent(token) {
      return token === latest;
    },
    /** Invalidate every in-flight run (component teardown). */
    cancel() {
      latest += 1;
    }
  };
}

// src/client/shared/hooks.js
var NOOP_SUBSCRIBE = () => () => {
};
var ZH_SNAPSHOT = () => "zh";
function useCatalog(storeOrHooks) {
  const hooks = storeOrHooks?.hooks?.catalog ?? storeOrHooks;
  return (0, import_react.useSyncExternalStore)(hooks.subscribe, hooks.getSnapshot, hooks.getSnapshot);
}
function useLocale(localeService) {
  const subscribe = (0, import_react.useMemo)(
    () => localeService === null || localeService === void 0 ? NOOP_SUBSCRIBE : (listener) => localeService.subscribe(listener),
    [localeService]
  );
  const getSnapshot = (0, import_react.useMemo)(
    () => localeService === null || localeService === void 0 ? ZH_SNAPSHOT : () => localeService.getSnapshot().active,
    [localeService]
  );
  const active = (0, import_react.useSyncExternalStore)(subscribe, getSnapshot, ZH_SNAPSHOT);
  return active === "en" ? "en" : "zh";
}
function useSessionTasks(cache, sessionId) {
  const subscribe = (0, import_react.useMemo)(
    () => cache === null || cache === void 0 ? NOOP_SUBSCRIBE : (listener) => cache.subscribe(listener),
    [cache]
  );
  const getSnapshot = (0, import_react.useMemo)(
    () => cache === null || cache === void 0 || typeof sessionId !== "string" || sessionId === "" ? () => null : () => cache.get(sessionId),
    [cache, sessionId]
  );
  return (0, import_react.useSyncExternalStore)(subscribe, getSnapshot, getSnapshot);
}
function useSessionsList(sessionsService) {
  const list = sessionsService?.list;
  const subscribe = (0, import_react.useMemo)(
    () => list === null || list === void 0 || typeof list.subscribe !== "function" ? NOOP_SUBSCRIBE : (listener) => list.subscribe(listener),
    [list]
  );
  const getSnapshot = (0, import_react.useMemo)(
    () => list === null || list === void 0 || typeof list.getSnapshot !== "function" ? () => null : () => list.getSnapshot(),
    [list]
  );
  return (0, import_react.useSyncExternalStore)(subscribe, getSnapshot, getSnapshot);
}
function useNow(intervalMs = 3e4) {
  const [now, setNow] = (0, import_react.useState)(() => Date.now());
  (0, import_react.useEffect)(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
function useAsync(load, deps, options = {}) {
  const [state, setState] = (0, import_react.useState)({ status: "idle", data: options.initial ?? null, error: null });
  const mounted = (0, import_react.useRef)(true);
  const sequence = (0, import_react.useRef)(null);
  if (sequence.current === null) sequence.current = createRequestSequence();
  (0, import_react.useEffect)(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sequence.current?.cancel();
    };
  }, []);
  const run = (0, import_react.useCallback)(async () => {
    const token = sequence.current.next();
    setState((previous) => ({ ...previous, status: "loading", error: null }));
    try {
      const data = await load();
      if (!mounted.current || !sequence.current.isCurrent(token)) return void 0;
      setState({ status: "ready", data, error: null });
      return data;
    } catch (error) {
      if (mounted.current && sequence.current.isCurrent(token)) {
        setState((previous) => ({ ...previous, status: "error", error }));
      }
      return void 0;
    }
  }, deps);
  (0, import_react.useEffect)(() => {
    void run();
  }, [run]);
  return { ...state, reload: run };
}
function useConfirm() {
  const [pending, setPending] = (0, import_react.useState)(null);
  const resolver = (0, import_react.useRef)(null);
  const confirm = (0, import_react.useCallback)((action = void 0, params = {}) => new Promise((resolve2) => {
    if (resolver.current !== null) resolver.current(false);
    resolver.current = resolve2;
    setPending({ action, params: params ?? {} });
  }), []);
  const resolve = (0, import_react.useCallback)((approved) => {
    const finish = resolver.current;
    resolver.current = null;
    setPending(null);
    if (finish !== null) finish(approved === true);
  }, []);
  return { pending, confirm, resolve };
}

// src/client/decorations/SessionHoverCard.jsx
var import_jsx_runtime = require("react/jsx-runtime");
var HOVER_LIMIT = 3;
function SessionHoverCard({
  sessionId,
  store,
  cache,
  t,
  openTaskDetail = void 0
}) {
  const snapshot = useCatalog(store);
  const summary = sessionSummary(sessionEntry(snapshot?.sessions, sessionId));
  const state = useSessionTasks(cache, sessionId);
  const now = useNow(3e4);
  (0, import_react2.useEffect)(() => {
    if (!summary.hasActive || cache === null || cache === void 0) return;
    cache.ensure(sessionId);
  }, [cache, sessionId, summary.hasActive]);
  if (!summary.hasActive) return null;
  const items = Array.isArray(state?.items) ? state.items : [];
  const shown = hoverItems(items, HOVER_LIMIT);
  const loading = (state === null || state.status === "idle" || state.status === "loading") && items.length === 0;
  const failed = state?.status === "error" && items.length === 0;
  const omitted = Math.max(0, items.length - shown.length);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-trigger-session-hover", "data-trigger-session-hover": "", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-session-hover-title", children: t("decorations.hoverTitle") }),
    loading ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-session-hover-note", role: "status", children: t("decorations.hoverLoading") }) : failed ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-trigger-session-hover-error", role: "alert", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("decorations.hoverError") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          type: "button",
          className: "dsh-trigger-session-hover-retry",
          onClick: () => {
            void cache.load(sessionId);
          },
          children: t("decorations.hoverRetry")
        }
      )
    ] }) : shown.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-session-hover-note", children: t("decorations.hoverEmpty") }) : shown.map((item) => {
      const nextView = nextRunView(item, now, t);
      const next = nextView.label === "\u2014" ? null : nextView.label;
      const meta = [triggerTypeLabel(t, item.triggerType), next].filter((part) => typeof part === "string" && part !== "").join(" \xB7 ");
      return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
        "button",
        {
          type: "button",
          className: "dsh-trigger-session-hover-row",
          title: nextView.expired ? nextView.title : next === null ? item.label : t("decorations.hoverNext", { time: next }),
          onClick: () => {
            if (typeof openTaskDetail === "function") {
              openTaskDetail(taskTarget(item, sessionId));
            }
          },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-trigger-session-hover-name", children: item.label }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-trigger-session-hover-meta", children: meta })
          ]
        },
        item.taskId
      );
    }),
    omitted > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-trigger-session-hover-more", children: t("decorations.hoverMore", { count: omitted }) }) : null
  ] });
}

// src/client/decorations/SessionRowMark.jsx
var import_jsx_runtime2 = require("react/jsx-runtime");
function SessionRowMark({ sessionId, store, t, open = void 0 }) {
  const snapshot = useCatalog(store);
  const summary = sessionSummary(sessionEntry(snapshot?.sessions, sessionId));
  if (!summary.hasActive) return null;
  const title = t("decorations.markTitle", { count: summary.active });
  const handleClick = (event) => {
    event.stopPropagation();
    if (typeof open === "function" && typeof sessionId === "string" && sessionId !== "") open(sessionId);
  };
  if (typeof open === "function") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "dsh-trigger-session-mark dsh-trigger-session-mark-button",
        "data-trigger-session-mark": "",
        "aria-label": title,
        title,
        onClick: handleClick
      }
    );
  }
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "span",
    {
      className: "dsh-trigger-session-mark",
      "data-trigger-session-mark": "",
      role: "img",
      "aria-label": title,
      title,
      onClick: (event) => event.stopPropagation()
    }
  );
}

// src/client/decorations/SessionTriggerChip.jsx
var import_jsx_runtime3 = require("react/jsx-runtime");
function SessionTriggerChip({
  sessionId,
  sessions = null,
  getSessionId = void 0,
  store,
  t,
  open = void 0
}) {
  const snapshot = useCatalog(store);
  const sessionsList = useSessionsList(sessions);
  const now = useNow(3e4);
  const resolved = typeof sessionId === "string" && sessionId !== "" ? sessionId : activeSessionIdFromSnapshot(sessionsList) ?? readCurrentSessionId(getSessionId);
  if (typeof resolved !== "string" || resolved === "") return null;
  const view = sessionChipView(snapshot?.sessions, resolved, now, t);
  if (view === null) return null;
  const title = `${view.title} \xB7 ${resolved}`;
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
    "button",
    {
      type: "button",
      className: `dsh-trigger-session-chip${view.idle ? " is-idle" : ""}`,
      "data-trigger-session-chip": "",
      title,
      "aria-label": `${view.label} ${resolved}`,
      onClick: () => {
        if (typeof open === "function") open(resolved);
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-trigger-session-chip-glyph", "aria-hidden": "true", children: "\u23F1" }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-trigger-session-chip-text", children: view.label })
      ]
    }
  );
}

// src/client/shared/remote.js
var CONFIRM_REQUIRED = "trigger/confirm-required";
var UI_CANCELLED = "ui/cancelled";
var REMOTE_METHODS = Object.freeze([
  "dashboard",
  "catalog",
  "catalogSessions",
  "task",
  "occurrences",
  "history",
  "variables",
  "kv",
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
  "kvSet",
  "kvDelete",
  "createPool",
  "deletePool",
  "poolEntrySet",
  "poolEntryDelete",
  "saveSecurity"
]);
var UiCancelled = class extends Error {
  /**
   * @param {string | undefined} action - the Host action that needed confirmation.
   */
  constructor(action) {
    super(`cancelled:${action ?? ""}`);
    this.name = "UiCancelled";
    this.code = UI_CANCELLED;
    this.cancelled = true;
    if (action !== void 0) this.action = action;
  }
};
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
async function withConfirm(remoteCall, confirmFn) {
  try {
    return await remoteCall();
  } catch (error) {
    const normalized = normalizeRemoteError(error);
    if (normalized.code !== CONFIRM_REQUIRED) throw error;
    const approved = await confirmFn(normalized.action, normalized);
    if (!approved) throw new UiCancelled(normalized.action);
    return remoteCall({ confirmed: true });
  }
}
function createTriggerRemote({ ctx, namespace = REMOTE_NAMESPACE }) {
  const service = ctx?.remote?.[namespace];
  if (service === void 0 || service === null || typeof service !== "object") {
    throw new Error(`remote.${namespace} is not mounted`);
  }
  const zeroArg = new Set(
    INVOCATION_SPECS.filter((spec) => spec.parameters.length === 0).map((spec) => spec.method)
  );
  async function invoke(method, args) {
    const result = await service[method](...args);
    if (result !== null && typeof result === "object" && typeof result.ok === "boolean" && (Object.prototype.hasOwnProperty.call(result, "value") || Object.prototype.hasOwnProperty.call(result, "error"))) {
      if (result.ok === true) return result.value;
      throw result.error;
    }
    return result;
  }
  const remote = {};
  for (const method of REMOTE_METHODS) {
    remote[method] = zeroArg.has(method) ? () => invoke(method, []) : (request) => invoke(method, [request]);
  }
  return remote;
}

// src/client/decorations/session-cache.js
var DEFAULT_SESSION_TASKS_TTL_MS = 60 * 1e3;
var IDLE_ENTRY = Object.freeze({
  status: "idle",
  items: Object.freeze([]),
  error: null,
  loadedAt: null
});
function sessionTasksRequest(sessionId) {
  return { sessionId, includeGlobal: false };
}
function itemsOf(result) {
  if (result === null || typeof result !== "object") return [];
  const items = (
    /** @type {{ items?: unknown }} */
    result.items
  );
  return Array.isArray(items) ? items.filter((item) => item !== null && typeof item === "object") : [];
}
function createSessionTaskCache(options) {
  const {
    remote,
    now = Date.now,
    ttlMs = DEFAULT_SESSION_TASKS_TTL_MS
  } = options;
  const entries = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  let disposed = false;
  function notify() {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
      }
    }
  }
  function publish(sessionId, entry) {
    if (disposed) return;
    entries.set(sessionId, entry);
    notify();
  }
  function get(sessionId) {
    if (typeof sessionId !== "string" || sessionId === "") return IDLE_ENTRY;
    return entries.get(sessionId) ?? IDLE_ENTRY;
  }
  function isFresh(entry) {
    if (entry === void 0) return false;
    if (entry.loadedAt === null) return false;
    return now() - entry.loadedAt < ttlMs;
  }
  async function load(sessionId) {
    if (disposed) return;
    if (typeof sessionId !== "string" || sessionId === "") return;
    const current = entries.get(sessionId);
    if (current?.status === "loading") return;
    publish(sessionId, {
      status: "loading",
      items: current?.items ?? [],
      error: null,
      loadedAt: current?.loadedAt ?? null
    });
    if (remote === null || typeof remote !== "object" || typeof remote.catalog !== "function") {
      publish(sessionId, {
        status: "error",
        items: current?.items ?? [],
        error: { code: "unavailable", message: "catalog unavailable" },
        loadedAt: now()
      });
      return;
    }
    try {
      const result = await remote.catalog(sessionTasksRequest(sessionId));
      if (disposed) return;
      publish(sessionId, {
        status: "ready",
        items: itemsOf(result),
        error: null,
        loadedAt: now()
      });
    } catch (error) {
      if (disposed) return;
      publish(sessionId, {
        status: "error",
        items: current?.items ?? [],
        error: normalizeRemoteError(error),
        loadedAt: now()
      });
    }
  }
  function ensure(sessionId) {
    if (disposed) return;
    if (typeof sessionId !== "string" || sessionId === "") return;
    const entry = entries.get(sessionId);
    if (entry?.status === "loading") return;
    if ((entry?.status === "ready" || entry?.status === "error") && isFresh(entry)) return;
    void load(sessionId);
  }
  function subscribe(listener) {
    if (disposed) return () => {
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    entries.clear();
    listeners.clear();
  }
  return {
    get,
    ensure,
    load,
    subscribe,
    dispose,
    isDisposed: () => disposed
  };
}

// src/client/shared/ui.jsx
var import_react3 = require("react");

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

// src/client/shared/table-row.js
var ROW_ACTIVATION_KEYS = Object.freeze(["Enter", " ", "Spacebar"]);
function tableRowProps(row, onRowClick) {
  if (typeof onRowClick !== "function") return {};
  return {
    role: "row",
    tabIndex: 0,
    style: { cursor: "pointer" },
    onClick: () => onRowClick(row),
    onKeyDown: (event) => {
      const key = event?.key;
      if (!ROW_ACTIVATION_KEYS.includes(key)) return;
      const target = event?.target;
      const currentTarget = event?.currentTarget;
      if (target !== void 0 && currentTarget !== void 0 && target !== currentTarget) return;
      event.preventDefault?.();
      onRowClick(row);
    }
  };
}

// src/client/shared/ui.jsx
var import_jsx_runtime4 = require("react/jsx-runtime");
function TriggerIcon({ size = 24, className = void 0 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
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
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("circle", { cx: "11", cy: "12", r: "7.5" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M11 7.5V12l3 2" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M18.5 3.5 21 6l-2.5 2.5" })
      ]
    }
  );
}
function TriggerPanelIcon({ size = 24, active = false, className = void 0 }) {
  const classes = ["dsh-trigger-panel-icon"];
  if (active === true) classes.push("is-active");
  if (typeof className === "string" && className !== "") classes.push(className);
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(TriggerIcon, { size, className: classes.join(" ") });
}
function RefreshIcon({ size = 15 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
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
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M20 11a8 8 0 1 0-2.3 5.7" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M20 4v7h-7" })
      ]
    }
  );
}
function ChevronLeftIcon({ size = 15 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "m15 18-6-6 6-6" }) });
}
function ChevronRightIcon({ size = 15 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "m9 18 6-6-6-6" }) });
}
function CloseIcon({ size = 15 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M18 6 6 18M6 6l12 12" }) });
}
function CalendarIcon({ size = 34 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("rect", { x: "3", y: "5", width: "18", height: "16", rx: "2.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M8 3v4M16 3v4M3 10h18M8 14h2M14 14h2M8 17.5h2" })
  ] });
}
function Button({ type = "button", variant = "default", className = "", children, ...rest }) {
  const variantClass = variant === "default" ? "" : ` dsh-trigger-btn-${variant}`;
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type, className: `dsh-trigger-btn${variantClass}${className === "" ? "" : ` ${className}`}`, ...rest, children });
}
function Card({ title, subtitle, actions = null, children, className = "", labelledBy = void 0 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("section", { className: `dsh-trigger-card${className === "" ? "" : ` ${className}`}`, "aria-labelledby": labelledBy, children: [
    title === void 0 && subtitle === void 0 && actions === null ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("header", { className: "dsh-trigger-card-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { children: [
        title === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("h3", { className: "dsh-trigger-card-title", children: title }),
        subtitle === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-trigger-card-sub", children: subtitle })
      ] }),
      actions === null ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-trigger-card-actions", children: actions })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-trigger-card-body", children })
  ] });
}
function Tabs({ tabs, value, onChange, ariaLabel }) {
  const refs = (0, import_react3.useRef)([]);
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
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-trigger-tabs", role: "tablist", "aria-label": ariaLabel, onKeyDown, children: tabs.map((tab, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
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
function Table({ columns, rows, rowKey, onRowClick = void 0, empty = null }) {
  if (!Array.isArray(rows) || rows.length === 0) return empty;
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("table", { className: "dsh-trigger-table", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("tr", { children: columns.map((column) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("th", { scope: "col", style: column.width === void 0 ? void 0 : { width: column.width }, children: column.title }, column.key)) }) }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("tbody", { children: rows.map((row, index) => (
      // Clickable rows are keyboard-reachable (Tab to focus, Enter/Space to
      // open); `tableRowProps` is a pure helper so this stays testable.
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("tr", { ...tableRowProps(row, onRowClick), children: columns.map((column) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("td", { children: column.render === void 0 ? row[column.key] : column.render(row) }, column.key)) }, rowKey(row, index))
    )) })
  ] });
}
function Empty({ title, description = void 0, icon = /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(CalendarIcon, {}), action = null }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-trigger-empty", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dsh-trigger-empty-art", "aria-hidden": "true", children: icon }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-trigger-empty-title", children: title }),
    description === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-trigger-empty-desc", children: description }),
    action
  ] });
}
function Loading({ label = void 0, lines: lines2 = 3 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-trigger-loading", role: "status", "aria-live": "polite", children: [
    Array.from({ length: lines2 }, (_, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
      "div",
      {
        className: `dsh-trigger-skeleton${index === 0 ? "" : index % 2 === 0 ? " is-wide" : " is-narrow"}`
      },
      index
    )),
    label === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dsh-trigger-loading-label", children: label })
  ] });
}
function ErrorBar({ error, onRetry = void 0, retryLabel = void 0, label = void 0 }) {
  if (error === null || error === void 0) return null;
  const codeLabel = typeof label === "string" && label !== "" ? label : error.code;
  const message = typeof error.message === "string" && error.message !== "" ? error.message : null;
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-trigger-error", role: "alert", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "dsh-trigger-error-text", children: [
      codeLabel,
      message === null ? null : ` \xB7 ${message}`
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dsh-trigger-error-actions", children: onRetry === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { variant: "quiet", onClick: onRetry, children: retryLabel }) })
  ] });
}
function Dialog({ open, title, subtitle = null, onClose, children = null, footer = null, closeLabel = "Close", className = "", initialFocusSelector = void 0, headExtra = null }) {
  const titleId = (0, import_react3.useId)();
  const dialogRef = (0, import_react3.useRef)(null);
  const restoreFocusRef = (0, import_react3.useRef)(null);
  const backdropPressRef = (0, import_react3.useRef)(false);
  const onCloseRef = (0, import_react3.useRef)(onClose);
  onCloseRef.current = onClose;
  (0, import_react3.useEffect)(() => {
    if (!open) return void 0;
    const dialog = dialogRef.current;
    if (dialog === null) return void 0;
    const documentObject = typeof document === "undefined" ? null : document;
    const active = documentObject?.activeElement ?? null;
    restoreFocusRef.current = active !== null && active !== documentObject?.body && typeof active.focus === "function" ? active : null;
    const preferred = typeof initialFocusSelector === "string" && initialFocusSelector !== "" ? dialog.querySelector?.(initialFocusSelector) : null;
    const initial = preferred ?? focusableElements(dialog)[0] ?? dialog;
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
  }, [open, initialFocusSelector]);
  if (!open) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
    "div",
    {
      className: "dsh-trigger-dialog-backdrop",
      onMouseDown: (event) => {
        backdropPressRef.current = event.target === event.currentTarget;
      },
      onClick: (event) => {
        const pressed = backdropPressRef.current;
        backdropPressRef.current = false;
        if (pressed && event.target === event.currentTarget) onClose();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
        "div",
        {
          ref: dialogRef,
          className: `dsh-trigger-dialog${className === "" ? "" : ` ${className}`}`,
          role: "dialog",
          "aria-modal": "true",
          "aria-labelledby": titleId,
          tabIndex: -1,
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-trigger-dialog-head", children: [
              /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "dsh-trigger-dialog-head-main", children: [
                /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("h3", { className: "dsh-trigger-dialog-title", id: titleId, children: title }),
                subtitle === null ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-trigger-dialog-subtitle", children: subtitle })
              ] }),
              headExtra === null ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-trigger-dialog-head-extra", children: headExtra }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { variant: "icon", "aria-label": closeLabel, onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(CloseIcon, {}) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-trigger-dialog-body", children }),
            footer === null ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-trigger-dialog-foot", children: footer })
          ]
        }
      )
    }
  );
}
function Field({ label = void 0, htmlFor = void 0, hint = void 0, error = void 0, required = false, className = "", children }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: `dsh-trigger-field${className === "" ? "" : ` ${className}`}`, children: [
    label === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("label", { className: "dsh-trigger-field-label", htmlFor, children: [
      label,
      required === true ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "dsh-trigger-field-required", "aria-hidden": "true", children: "*" }) : null
    ] }),
    children,
    hint === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-trigger-field-hint", children: hint }),
    error === void 0 || error === "" ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "dsh-trigger-field-error", role: "alert", children: error })
  ] });
}
function Input({ className = "", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("input", { className: `dsh-trigger-input${className === "" ? "" : ` ${className}`}`, ...rest });
}
function Textarea({ className = "", rows = 3, ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("textarea", { className: `dsh-trigger-textarea${className === "" ? "" : ` ${className}`}`, rows, ...rest });
}
function CodeInput({ className = "", rows = 3, ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
    Textarea,
    {
      className: `dsh-trigger-code-input${className === "" ? "" : ` ${className}`}`,
      rows,
      spellCheck: false,
      ...rest
    }
  );
}
function Select({ options = void 0, className = "", children = null, ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("select", { className: `dsh-trigger-select${className === "" ? "" : ` ${className}`}`, ...rest, children: [
    Array.isArray(options) ? options.map((option) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("option", { value: option.value, disabled: option.disabled === true, children: option.label }, option.value)) : null,
    children
  ] });
}
function Checkbox({ checked, onChange, label, disabled = false, className = "" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("label", { className: `dsh-trigger-checkbox${className === "" ? "" : ` ${className}`}`, children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
      "input",
      {
        type: "checkbox",
        checked: checked === true,
        disabled,
        onChange: (event) => onChange(event.target.checked)
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: label })
  ] });
}
function NumberInput({ className = "", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Input, { type: "number", inputMode: "numeric", className: `dsh-trigger-number${className === "" ? "" : ` ${className}`}`, ...rest });
}
function DateTimeInput({ className = "", step = 1, ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Input, { type: "datetime-local", step, className: `dsh-trigger-datetime${className === "" ? "" : ` ${className}`}`, ...rest });
}
function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel, closeLabel, onConfirm, onCancel, tone = "default" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
    Dialog,
    {
      open,
      title,
      onClose: onCancel,
      closeLabel,
      footer: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(import_jsx_runtime4.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { onClick: onCancel, children: cancelLabel }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { variant: tone === "danger" ? "danger" : "primary", onClick: onConfirm, children: confirmLabel })
      ] }),
      children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "dsh-trigger-confirm-body", children: message })
    }
  );
}
function Chip({ children, tone = "default", title = void 0, className = "" }) {
  const toneClass = tone === "default" ? "" : ` is-${tone}`;
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: `dsh-trigger-chip${toneClass}${className === "" ? "" : ` ${className}`}`, title, children });
}

// src/client/decorations/TriggerDeliveryChip.jsx
var import_jsx_runtime5 = require("react/jsx-runtime");
function TriggerDeliveryChip({ turn, t, localeService = null, open = void 0 }) {
  const locale = useLocale(localeService);
  const now = useNow(3e4);
  const state = turn?.data?.get?.("trigger-delivery");
  if (state === null || typeof state !== "object") return null;
  const source = state.source;
  if (source === null || typeof source !== "object") return null;
  const firedAt = typeof source.firedAt === "number" ? source.firedAt : state.firedAt;
  const view = triggerSourceLabel(
    typeof firedAt === "number" ? { ...source, firedAt } : source,
    now,
    t,
    locale
  );
  if (view === null) return null;
  const taskId = typeof source.taskId === "string" && source.taskId !== "" ? source.taskId : null;
  const label = /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Chip, { tone: "accent", title: view.title, children: view.label });
  if (typeof open !== "function" || taskId === null) {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "dsh-trigger-turn-tail", "data-trigger-turn-tail": "", children: label });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "dsh-trigger-turn-tail", "data-trigger-turn-tail": "", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    "button",
    {
      type: "button",
      className: "dsh-trigger-turn-tail-button",
      title: view.title,
      onClick: () => open(taskId),
      children: label
    }
  ) });
}

// src/client/settings/SettingsSection.jsx
var import_react4 = require("react");

// src/client/settings/model.js
var DASH3 = "\u2014";
var SETTINGS_DOC_PATH = "docs/frontend/P7-\u5165\u53E3\u88C5\u9970\u4E0E\u8BBE\u7F6E\u9875\u8BE6\u7EC6\u8BBE\u8BA1.md";
var RUNTIME_FIELDS = Object.freeze([
  { key: "version", labelKey: "settings.version" },
  { key: "storageRoot", labelKey: "settings.storageRoot" },
  { key: "timeZone", labelKey: "settings.timeZone" },
  { key: "maxRounds", labelKey: "settings.maxRounds" },
  { key: "inboxQueueSize", labelKey: "settings.inboxQueueSize" },
  { key: "sandbox", labelKey: "settings.sandbox" }
]);
var SETTINGS_I18N_KEYS = Object.freeze([
  "settings.title",
  "settings.subtitle",
  "settings.version",
  "settings.storageRoot",
  "settings.timeZone",
  "settings.maxRounds",
  "settings.inboxQueueSize",
  "settings.sandbox",
  "settings.sandbox.bwrap",
  "settings.sandbox.unavailable",
  "settings.sandboxWarning",
  "settings.refresh",
  "settings.loading",
  "settings.error",
  "settings.retry",
  "settings.docs",
  "settings.readOnly"
]);
function sandboxMeta(info) {
  const status = typeof info === "string" ? info : info?.sandbox;
  return status === "bwrap" ? { code: "bwrap", key: "settings.sandbox.bwrap", tone: "success", warning: false } : { code: "unavailable", key: "settings.sandbox.unavailable", tone: "warning", warning: true };
}
function textValue(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : DASH3;
}
function runtimeValue(key, value, t, locale = "zh") {
  switch (key) {
    case "version":
    case "storageRoot":
    case "timeZone":
      return textValue(value);
    case "maxRounds":
    case "inboxQueueSize":
      return typeof value === "number" && Number.isFinite(value) ? formatCount(value, locale) : DASH3;
    case "sandbox":
      return typeof value === "string" ? t(sandboxMeta({ sandbox: value }).key) : DASH3;
    default:
      return DASH3;
  }
}
function runtimeRows(runtimeInfo, t, locale = "zh") {
  const info = runtimeInfo !== null && typeof runtimeInfo === "object" ? (
    /** @type {Record<string, unknown>} */
    runtimeInfo
  ) : {};
  return RUNTIME_FIELDS.map((field) => {
    const sandbox = field.key === "sandbox" && typeof info.sandbox === "string" ? sandboxMeta(info) : null;
    return {
      key: field.key,
      label: t(field.labelKey),
      value: runtimeValue(field.key, info[field.key], t, locale),
      tone: sandbox === null ? "default" : sandbox.tone
    };
  });
}

// src/client/settings/SettingsSection.jsx
var import_jsx_runtime6 = require("react/jsx-runtime");
function TriggerSettingsSection({ remote = void 0, t, localeService = null }) {
  const locale = useLocale(localeService);
  const [reloadToken, setReloadToken] = (0, import_react4.useState)(0);
  const remoteReady = remote !== null && remote !== void 0 && typeof remote.runtimeInfo === "function";
  const state = useAsync(
    async () => {
      if (!remoteReady) return null;
      return remote.runtimeInfo({});
    },
    [remote, remoteReady, reloadToken],
    { initial: null }
  );
  const info = state.data;
  const loading = (state.status === "idle" || state.status === "loading") && info === null;
  const error = state.status === "error" ? normalizeRemoteError(state.error) : null;
  const rows = info === null ? [] : runtimeRows(info, t, locale);
  const sandbox = info === null ? null : sandboxMeta(info);
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("section", { className: "dsh-trigger-settings", "data-trigger-settings": "", children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("header", { className: "dsh-trigger-settings-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "dsh-trigger-settings-title-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("h2", { className: "dsh-trigger-settings-title", children: t("settings.title") }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "dsh-trigger-settings-subtitle", children: t("settings.subtitle") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
        Button,
        {
          variant: "quiet",
          "aria-label": t("settings.refresh"),
          title: t("settings.refresh"),
          onClick: () => setReloadToken((value) => value + 1),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(RefreshIcon, {}),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: t("settings.refresh") })
          ]
        }
      )
    ] }),
    !remoteReady ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "dsh-trigger-settings-note", children: t("settings.error") }) : loading ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Loading, { label: t("settings.loading"), lines: 4 }) : error !== null ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      ErrorBar,
      {
        error: { code: t("settings.error"), message: error.message },
        onRetry: () => setReloadToken((value) => value + 1),
        retryLabel: t("settings.retry"),
        label: t("settings.error")
      }
    ) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("dl", { className: "dsh-trigger-settings-list", children: rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "dsh-trigger-settings-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("dt", { className: "dsh-trigger-settings-label", children: row.label }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("dd", { className: `dsh-trigger-settings-value${row.tone === "warning" ? " is-warning" : ""}`, children: row.value })
    ] }, row.key)) }),
    sandbox !== null && sandbox.warning ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "dsh-trigger-settings-warning", role: "status", children: t("settings.sandboxWarning") }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "dsh-trigger-settings-note", children: t("settings.readOnly") }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("p", { className: "dsh-trigger-settings-docs", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: t("settings.docs") }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("code", { children: SETTINGS_DOC_PATH })
    ] })
  ] });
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

// src/client/shared/calendar.js
var DAY_MS2 = 24 * 60 * 60 * 1e3;
function pad22(value) {
  return String(value).padStart(2, "0");
}
function dayKey(date) {
  return `${date.getFullYear()}-${pad22(date.getMonth() + 1)}-${pad22(date.getDate())}`;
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
    polling = true,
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
    refreshEpoch: 0,
    error: null,
    pollError: null,
    consecutiveErrors: 0,
    lastUpdated: null,
    refreshing: false,
    // P7: one `catalogSessions()` read per refresh, shared by the session chip,
    // the sidebar row mark and the hover card (design §1.1).
    sessions: {
      bySessionId: {},
      global: { total: 0, active: 0, nextAt: null },
      status: "idle",
      error: null
    }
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
    const sessionsAvailable = typeof remote.catalogSessions === "function";
    publish({
      ...snapshot,
      status: snapshot.dashboard === null ? "loading" : "ready",
      refreshing: true,
      error: null,
      sessions: sessionsAvailable ? {
        ...snapshot.sessions,
        // Keep showing the previous counts while refreshing; only the very
        // first read (or a previous failure) shows the loading status.
        status: snapshot.sessions.status === "ready" ? "ready" : "loading",
        error: null
      } : snapshot.sessions
    });
    const dashboardTask = Promise.resolve().then(() => remote.dashboard(request)).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error })
    );
    const sessionsTask = sessionsAvailable ? Promise.resolve().then(() => remote.catalogSessions({})).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error })
    ) : null;
    const dashboardOutcome = await dashboardTask;
    if (disposed || seq !== requestSeq) return;
    if (!dashboardOutcome.ok) {
      publish({
        ...snapshot,
        status: "error",
        refreshing: false,
        error: normalizeRemoteError(dashboardOutcome.error),
        lastUpdated: now()
      });
    } else {
      publish({
        ...snapshot,
        status: "ready",
        refreshing: false,
        dashboard: dashboardOutcome.value,
        error: null,
        lastUpdated: now()
      });
    }
    if (sessionsTask === null) return;
    void sessionsTask.then((sessionsOutcome) => {
      if (disposed || seq !== requestSeq) return;
      const sessions = sessionsOutcome.ok ? {
        ...snapshot.sessions,
        ...normalizeSessionCatalog(sessionsOutcome.value),
        status: "ready",
        error: null
      } : {
        ...snapshot.sessions,
        status: "error",
        error: normalizeRemoteError(sessionsOutcome.error)
      };
      publish({ ...snapshot, sessions });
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
  const poller = polling ? createPoller({
    poll: () => remote.changes({ since: snapshot.revision }),
    onChanged: handleChanges,
    onError: handlePollError,
    intervalMs,
    timers: timers ?? void 0,
    visibility
  }) : null;
  function refreshNow() {
    if (disposed) return;
    publish({ ...snapshot, refreshEpoch: snapshot.refreshEpoch + 1 });
    void refresh();
    if (started) poller?.pollNow();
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
    poller?.start();
  }
  function stop() {
    started = false;
    poller?.stop();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    started = false;
    poller?.dispose();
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
  /* P10b #14/#15: one derived width scale.
     cell = 88px square \u2192 grid = 7*88 + 6*4 = 640
     calendar main = grid + card padding/border = 668
     content max = main + gap 16 + selected-day pane 316 = 1000 */
  --dsh-trigger-cal-cell: 88px;
  --dsh-trigger-cal-gap: 4px;
  --dsh-trigger-cal-grid: calc(7 * var(--dsh-trigger-cal-cell) + 6 * var(--dsh-trigger-cal-gap));
  --dsh-trigger-cal-main: calc(var(--dsh-trigger-cal-grid) + 28px);
  --dsh-trigger-content-max: calc(var(--dsh-trigger-cal-main) + 16px + 316px);
}
/* Every tab shares this width; wide windows center it instead of stretching
   the calendar cells into wide rectangles (#14/#15). */
.dsh-trigger-page-inner {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  max-width: var(--dsh-trigger-content-max);
  margin-inline: auto;
  min-width: 0;
  /* \u9AD8\u5EA6\u4E0D\u8DB3\u65F6\u6574\u9875\u6EDA\u52A8\uFF0C\u800C\u4E0D\u662F\u628A\u65E5\u5386/\u5361\u7247\u538B\u6241\uFF08#5\uFF09\u3002 */
  flex: 0 0 auto;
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

.dsh-trigger-scope-summary {
  margin-top: 2px;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.dsh-trigger-scope-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 0 0 10px;
  padding: 6px 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
}
.dsh-trigger-refresh-label { margin-left: 4px; }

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
  flex: 0 0 auto;
  min-height: 39px;
  align-items: center;
  gap: 4px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  overflow-x: auto;
  overflow-y: hidden;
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
/* #14: inside the manager page, cap the month grid at the max width where a
   date cell is a square and center it; the cell keeps width == height. */
.dsh-trigger-page .dsh-trigger-cal-grid,
.dsh-trigger-page .dsh-trigger-cal-weekdays {
  max-width: var(--dsh-trigger-cal-grid);
  margin-inline: auto;
}
.dsh-trigger-page .dsh-trigger-cal-cell {
  aspect-ratio: 1 / 1;
  min-height: 0;
  height: auto;
}
.dsh-trigger-cal-cell {
  appearance: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 76px;
  padding: 4px 5px;
  /* Constant 2px border on every cell: the selected state only changes the
     border color, so its content never shifts. */
  border: 2px solid transparent;
  border-radius: 8px;
  /* Slightly lighter than the calendar card so standalone day tiles read as
     separate squares even though weekday labels are centered. */
  background: var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05));
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
}
.dsh-trigger-cal-cell:hover { border-color: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.16)); }
.dsh-trigger-cal-cell:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 1px; }
.dsh-trigger-cal-cell.is-outside { opacity: 0.45; background: transparent; }
.dsh-trigger-cal-cell.is-today {
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  border-color: transparent;
  color: #fff;
}
.dsh-trigger-cal-cell.is-selected {
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dsh-trigger-cal-day { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary, #5c626b); }
.dsh-trigger-cal-cell.is-today .dsh-trigger-cal-day { color: #fff; }
.dsh-trigger-cal-cell.is-today .dsh-trigger-cal-chip { background: rgba(255, 255, 255, 0.22); color: #fff; }
.dsh-trigger-cal-cell.is-today .dsh-trigger-cal-more { color: rgba(255, 255, 255, 0.88); }
.dsh-trigger-cal-chip {
  display: flex;
  align-items: baseline;
  gap: 4px;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-3, rgba(0, 0, 0, 0.06));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 10px;
  line-height: 1.35;
}
.dsh-trigger-cal-chip.is-approx { font-style: italic; }
.dsh-trigger-cal-chip-time { flex: 0 0 auto; font-variant-numeric: tabular-nums; opacity: 0.75; }
.dsh-trigger-cal-chip-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-cal-more { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 10px; }

.dsh-trigger-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin-top: 8px; }
.dsh-trigger-week-day {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 120px;
  padding: 5px;
  border: 2px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
  border-radius: 8px;
}
.dsh-trigger-week-day.is-today { background: var(--dsw-alias-state-business-primary, #4d6bfe); border-color: transparent; color: #fff; }
.dsh-trigger-week-day.is-selected { border-color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-trigger-week-day.is-today .dsh-trigger-week-head { color: #fff; }
.dsh-trigger-week-day.is-today .dsh-trigger-cal-chip { background: rgba(255, 255, 255, 0.22); color: #fff; }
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
.dsh-trigger-row-time.is-expired { color: var(--dsw-alias-state-warn-primary, #d97706); }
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
.dsh-trigger-dialog-head { display: flex; align-items: flex-start; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08)); }
.dsh-trigger-dialog-head-main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.dsh-trigger-dialog-title { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 600; }
.dsh-trigger-dialog-subtitle { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; font-weight: 400; color: var(--dsw-alias-label-tertiary, #8a9099); }
.dsh-trigger-dialog-head-extra { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex: 0 0 auto; min-width: 0; }
.dsh-trigger-dialog-head > .dsh-trigger-btn-icon { margin-left: auto; }
.dsh-trigger-config-head-extra { display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
.dsh-trigger-duration { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dsh-trigger-duration-value { flex: 1 1 auto; min-width: 0; }
.dsh-trigger-duration-unit { flex: 0 0 92px; width: 92px; }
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
.dsh-trigger-table tbody tr[tabindex] { cursor: pointer; }
.dsh-trigger-table tbody tr[tabindex]:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: -2px; }
.dsh-trigger-sessions-tab { display: flex; flex-direction: column; gap: 8px; }
.dsh-trigger-session-cell { display: inline-flex; align-items: baseline; gap: 6px; }
.dsh-trigger-session-name { font-weight: 500; }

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


/* ------------------------------------------------------------- P4 forms */

.dsh-trigger-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.dsh-trigger-toolbar-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-filter-labeled { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-trigger-filter-label { font-size: 11px; color: var(--dsw-alias-label-tertiary, #8a9099); white-space: nowrap; }
.dsh-trigger-type-filter { display: flex; align-items: center; gap: 3px; flex-wrap: wrap; }
.dsh-trigger-filter-btn {
  appearance: none;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit;
  font-size: 11px;
  padding: 2px 8px;
  cursor: pointer;
  white-space: nowrap;
}
.dsh-trigger-filter-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-filter-btn[aria-pressed='true'] {
  border-color: transparent;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 16%, transparent);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font-weight: 600;
}
.dsh-trigger-search { min-width: 180px; flex: 1 1 180px; max-width: 320px; }
.dsh-trigger-table-wrap { width: 100%; overflow-x: auto; }
.dsh-trigger-task-name { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-trigger-task-name-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-link {
  appearance: none;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font: inherit;
  font-size: inherit;
  text-align: left;
  cursor: pointer;
  max-width: 22ch;
}
.dsh-trigger-link:hover { text-decoration: underline; }
.dsh-trigger-link:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; border-radius: 3px; }
.dsh-trigger-task-actions { display: inline-flex; align-items: center; gap: 2px; }
.dsh-trigger-status-cell { display: inline-flex; align-items: center; gap: 5px; }
.dsh-trigger-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsw-alias-label-tertiary, #8a9099);
  flex: 0 0 auto;
}
.dsh-trigger-dot.is-on { background: var(--dsw-alias-state-business-primary, #4d6bfe); }

.dsh-trigger-notice {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 30%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 8%, transparent);
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 12px;
}

.dsh-trigger-input,
.dsh-trigger-textarea,
.dsh-trigger-select {
  box-sizing: border-box;
  width: 100%;
  min-height: 30px;
  padding: 5px 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14));
  border-radius: 8px;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1f2329);
  font: inherit;
  font-size: 13px;
}
.dsh-trigger-textarea { resize: vertical; min-height: 64px; line-height: 1.45; }
.dsh-trigger-select { padding-right: 24px; }
.dsh-trigger-input:focus-visible,
.dsh-trigger-textarea:focus-visible,
.dsh-trigger-select:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: 1px;
}
.dsh-trigger-input:disabled,
.dsh-trigger-textarea:disabled,
.dsh-trigger-select:disabled { opacity: 0.55; }
.dsh-trigger-code-input,
.dsh-trigger-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
.dsh-trigger-number { text-align: right; font-variant-numeric: tabular-nums; }

.dsh-trigger-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-trigger-field-label {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
  font-weight: 500;
}
.dsh-trigger-field-required { color: var(--dsw-alias-state-error-primary, #d93026); }
.dsh-trigger-field-hint { margin: 0; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; }
.dsh-trigger-field-error { margin: 0; color: var(--dsw-alias-state-error-primary, #d93026); font-size: 11px; }
.dsh-trigger-fieldset {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  margin: 0;
  padding: 10px 12px 12px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  border-radius: 10px;
}
.dsh-trigger-fieldset-legend {
  padding: 0 4px;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
  font-weight: 600;
}
.dsh-trigger-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 13px;
  cursor: pointer;
}
.dsh-trigger-checkbox input { accent-color: var(--dsw-alias-state-business-primary, #4d6bfe); }

.dsh-trigger-form { display: flex; flex-direction: column; gap: 12px; }
.dsh-trigger-form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.dsh-trigger-form-more { display: flex; justify-content: flex-start; }
.dsh-trigger-form-optional {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border: 1px dashed var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14));
  border-radius: 10px;
}
.dsh-trigger-form-invalid { margin: 0; color: var(--dsw-alias-state-error-primary, #d93026); font-size: 12px; }
.dsh-trigger-dialog-form { width: min(840px, 100%); max-height: min(88vh, 900px); }
.dsh-trigger-trigger-fields { display: flex; flex-direction: column; gap: 10px; }

.dsh-trigger-actions-editor { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dsh-trigger-actions-editor-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsh-trigger-action-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-action-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.015));
}
.dsh-trigger-action-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-action-head .dsh-trigger-select { flex: 1 1 180px; }
.dsh-trigger-action-index { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; font-variant-numeric: tabular-nums; }
.dsh-trigger-action-buttons { display: inline-flex; align-items: center; gap: 2px; margin-left: auto; }

.dsh-trigger-list-editor { display: flex; flex-direction: column; gap: 6px; }
.dsh-trigger-list-editor-items { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-list-editor-item { display: flex; align-items: center; gap: 6px; }

.dsh-trigger-taginput { display: flex; flex-direction: column; gap: 6px; }
.dsh-trigger-taginput-tags { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 4px 1px 8px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.05));
  font-size: 11px;
}
.dsh-trigger-tag-remove {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font: inherit;
  line-height: 1;
  cursor: pointer;
  padding: 2px 4px;
}
.dsh-trigger-taginput-row { display: flex; align-items: center; gap: 6px; }
.dsh-trigger-inline-edit {
  appearance: none;
  border: 1px dashed transparent;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  padding: 1px 4px;
  cursor: text;
}
.dsh-trigger-inline-edit:hover { border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14)); }

.dsh-trigger-confirm-body { color: var(--dsw-alias-label-primary, #1f2329); font-size: 13px; line-height: 1.5; }

/* ------------------------------------------------------------ P4 detail */

.dsh-trigger-detail { display: flex; flex-direction: column; gap: 12px; padding: 12px; min-width: 0; }
.dsh-trigger-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-detail-title { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-trigger-detail-title h3 { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.dsh-trigger-detail-badges { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dsh-trigger-detail-actions { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; }
.dsh-trigger-detail-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding-top: 8px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.dsh-trigger-detail-section h4 {
  margin: 0;
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.dsh-trigger-detail-summary { margin: 0; font-size: 12px; overflow-wrap: anywhere; }
.dsh-trigger-detail-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.dsh-trigger-stat-value-small { font-size: 11px; font-weight: 500; overflow-wrap: anywhere; }
.dsh-trigger-code {
  margin: 0;
  padding: 8px;
  max-height: 180px;
  overflow: auto;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.05));
  color: var(--dsw-alias-label-primary, #1f2329);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.dsh-trigger-kv { display: flex; flex-direction: column; gap: 4px; margin: 0; }
.dsh-trigger-kv-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 12px; }
.dsh-trigger-kv-row dt { color: var(--dsw-alias-label-tertiary, #8a9099); }
.dsh-trigger-kv-row dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }

/* ---------------------------------------------------------- P5 records */

.dsh-trigger-chip.is-success {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 14%, transparent);
  color: var(--dsw-alias-state-success-primary, #1a9c5b);
}
.dsh-trigger-records { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dsh-trigger-records .dsh-trigger-select { width: auto; max-width: 220px; }
.dsh-trigger-records-dates { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-records-dates .dsh-trigger-input { width: auto; }
.dsh-trigger-records-time {
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-variant-numeric: tabular-nums;
}
.dsh-trigger-records-summary {
  display: block;
  max-width: 44ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-trigger-records-result { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.dsh-trigger-records-loadmore { display: flex; justify-content: center; padding: 4px 0; }
.dsh-trigger-dialog-records { width: min(680px, 100%); max-height: min(86vh, 880px); }
.dsh-trigger-records-detail { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dsh-trigger-records-detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dsh-trigger-records-detail-title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-trigger-records-detail-title h4 { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.dsh-trigger-records-detail .dsh-trigger-kv-row { align-items: flex-start; }
.dsh-trigger-records-detail .dsh-trigger-kv-row dt { flex: 0 0 auto; }
.dsh-trigger-records-detail .dsh-trigger-kv-row dd {
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}
.dsh-trigger-records-list { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.dsh-trigger-records-json-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dsh-trigger-records-json { max-height: 260px; }

/* ------------------------------------------------------ P6 variables/pools/security */

.dsh-trigger-variables { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dsh-trigger-var-name { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-trigger-var-name-text { font-size: 12px; overflow-wrap: anywhere; }
.dsh-trigger-var-name-input { width: 240px; min-width: 240px; max-width: 100%; }
.dsh-trigger-var-value { display: block; max-width: 48ch; overflow-wrap: anywhere; }
.dsh-trigger-var-editor { display: flex; flex-direction: column; gap: 4px; width: 240px; min-width: 0; max-width: 340px; }
.dsh-trigger-var-editor-row { display: flex; align-items: center; gap: 4px; width: 100%; min-width: 0; }
.dsh-trigger-var-editor-row .dsh-trigger-select { flex: 0 0 82px; width: 82px; min-width: 0; }
.dsh-trigger-var-editor-row .dsh-trigger-var-value-control { flex: 1 1 auto; width: auto; min-width: 0; }
.dsh-trigger-var-actions { display: flex; align-items: center; gap: 4px; }

.dsh-trigger-pools { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dsh-trigger-kind-switch {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 2px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 9px;
  align-self: flex-start;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.03));
}
.dsh-trigger-kind-btn {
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
.dsh-trigger-kind-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-kind-btn[aria-pressed='true'] {
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1f2329);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
}
.dsh-trigger-kind-switch .dsh-trigger-footnote { padding: 0 8px 0 2px; }
.dsh-trigger-pools-layout {
  display: grid;
  grid-template-columns: minmax(200px, 260px) minmax(0, 1fr);
  gap: 12px;
  align-items: stretch;
  min-width: 0;
  min-height: 360px;
}
.dsh-trigger-pools-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02));
}
.dsh-trigger-pools-list-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.dsh-trigger-pool-items { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.dsh-trigger-pool-item-row { display: flex; align-items: center; gap: 4px; min-width: 0; }
.dsh-trigger-pool-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-trigger-pool-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-pool-item.is-active {
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
  background: var(--dsw-alias-bg-base, #fff);
}
.dsh-trigger-pool-item-name { font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
.dsh-trigger-pool-item-meta {
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dsh-trigger-pools-detail {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 10px;
}
.dsh-trigger-pools-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-pools-title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-trigger-pools-title h3 { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.dsh-trigger-pools-head-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dsh-trigger-pool-entry-value { display: block; max-width: 52ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-pool-entry-actions { display: flex; align-items: center; gap: 4px; }
.dsh-trigger-preview {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.05));
}
.dsh-trigger-preview-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-preview-head h4 { margin: 0; font-size: 12px; font-weight: 600; }
.dsh-trigger-preview-head .dsh-trigger-btn { margin-left: auto; }
.dsh-trigger-preview-list { display: flex; flex-direction: column; gap: 3px; margin: 0; padding-left: 18px; }
.dsh-trigger-preview-item { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 12px; }
.dsh-trigger-preview-value { min-width: 0; overflow-wrap: anywhere; }
.dsh-trigger-dialog-pool-entry { width: min(560px, 100%); }
.dsh-trigger-dialog-action-editor { width: min(640px, 100%); max-height: min(82vh, 760px); }
.dsh-trigger-dialog-filter-editor { width: min(680px, 100%); max-height: min(82vh, 760px); }

/* P10c visual action / filter editors */
.dsh-trigger-config-summary {
  margin: 0;
  padding: 6px 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.dsh-trigger-config-summary.is-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; max-height: 96px; overflow: auto; }
.dsh-trigger-editor { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.dsh-trigger-editor-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 46px;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02));
  min-width: 0;
}
.dsh-trigger-editor-row { display: flex; align-items: center; gap: 4px; min-width: 0; border-radius: 6px; }
.dsh-trigger-editor-row.is-editing { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 12%, transparent); }
.dsh-trigger-editor-row-main {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  align-items: baseline;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 5px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-trigger-editor-row-main:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); }
.dsh-trigger-editor-kind { color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-trigger-editor-value { min-width: 0; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-filter-row-main { grid-template-columns: minmax(0, 1fr) 56px minmax(0, 1fr); }
.dsh-trigger-filter-op { color: var(--dsw-alias-label-secondary, #5c626b); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; text-align: center; }
.dsh-trigger-editor-add {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
}
.dsh-trigger-editor-add-actions { display: flex; justify-content: flex-end; gap: 8px; }
.dsh-trigger-filter-inputs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-filter-inputs .dsh-trigger-input { flex: 1 1 120px; min-width: 90px; }
.dsh-trigger-filter-inputs .dsh-trigger-select { flex: 0 0 76px; width: 76px; }

.dsh-trigger-security { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.dsh-trigger-sandbox {
  display: block;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  font-size: 12px;
}
.dsh-trigger-sandbox.is-success {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 12%, transparent);
  color: var(--dsw-alias-state-success-primary, #1a9c5b);
}
.dsh-trigger-sandbox.is-warning {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 12%, transparent);
  color: var(--dsw-alias-state-warning-primary, #b45309);
}
.dsh-trigger-security-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
  align-items: start;
}
.dsh-trigger-security-section { min-width: 0; }
.dsh-trigger-security-section .dsh-trigger-textarea { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.dsh-trigger-security-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-security-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.dsh-trigger-security-danger { flex: 1 1 240px; color: var(--dsw-alias-state-warning-primary, #b45309); }

.dsh-trigger-session-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 240px;
  min-width: 0;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 13px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.03));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.dsh-trigger-session-chip:hover {
  color: var(--dsw-alias-label-primary, #1f2329);
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06));
}
.dsh-trigger-session-chip:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: 2px;
}
.dsh-trigger-session-chip-glyph { flex: none; font-size: 12px; }
.dsh-trigger-session-chip-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-session-chip.is-idle { color: var(--dsw-alias-label-tertiary, #8a9099); }

.dsh-trigger-session-mark-button {
  padding: 0;
  border: 0;
  cursor: pointer;
}
.dsh-trigger-session-mark-button:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: 2px;
}
.dsh-trigger-session-mark {
  display: inline-flex;
  width: 7px;
  height: 7px;
  margin: 0 auto;
  border-radius: 50%;
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 18%, transparent);
}

.dsh-trigger-session-hover {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 12px;
}
.dsh-trigger-session-hover-title {
  padding: 2px 0 3px;
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 11px;
  font-weight: 500;
}
.dsh-trigger-session-hover-row {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  padding: 3px 4px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-trigger-session-hover-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06)); }
.dsh-trigger-session-hover-row:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: -2px;
}
.dsh-trigger-session-hover-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-trigger-session-hover-meta,
.dsh-trigger-session-hover-note,
.dsh-trigger-session-hover-more {
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 11px;
  line-height: 16px;
}
.dsh-trigger-session-hover-note { padding: 2px 4px; }
.dsh-trigger-session-hover-more { padding: 2px 4px 0; }
.dsh-trigger-session-hover-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px;
  color: var(--dsw-alias-state-error-primary, #d93026);
  font-size: 11px;
}
.dsh-trigger-session-hover-retry {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
  padding: 0;
}

.dsh-trigger-turn-tail { display: flex; margin: 4px 0; }

.dsh-trigger-settings {
  display: flex;
  flex-direction: column;
  gap: 14px;
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: 14px;
  line-height: 1.5;
}
.dsh-trigger-settings-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.dsh-trigger-settings-title-group { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-trigger-settings-title { margin: 0; font-size: 18px; font-weight: 600; }
.dsh-trigger-settings-subtitle { margin: 0; color: var(--dsw-alias-label-tertiary, #8a9099); font-size: 12px; }
.dsh-trigger-settings-list {
  margin: 0;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  border-radius: 12px;
  overflow: hidden;
}
.dsh-trigger-settings-row {
  display: grid;
  grid-template-columns: minmax(120px, 34%) minmax(0, 1fr);
  gap: 12px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.dsh-trigger-settings-row:last-child { border-bottom: 0; }
.dsh-trigger-settings-label { color: var(--dsw-alias-label-tertiary, #8a9099); }
.dsh-trigger-settings-value {
  margin: 0;
  overflow-wrap: anywhere;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
}
.dsh-trigger-settings-value.is-warning { color: var(--dsw-alias-state-warning-primary, #b45309); }
.dsh-trigger-settings-warning {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #f59e0b) 12%, transparent);
  color: var(--dsw-alias-state-warning-primary, #b45309);
  font-size: 12px;
}
.dsh-trigger-settings-note,
.dsh-trigger-settings-docs {
  margin: 0;
  color: var(--dsw-alias-label-tertiary, #8a9099);
  font-size: 12px;
}
.dsh-trigger-settings-docs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-settings-docs code {
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.04));
  color: var(--dsw-alias-label-secondary, #5c626b);
  font-size: 11px;
  overflow-wrap: anywhere;
}

/* Below the width where 88px squares fit (viewport \u2248 1320px with the shell
   sidebar), keep the old natural-height cells so chips never clip. */
@media (max-width: 1320px) {
  .dsh-trigger-page .dsh-trigger-cal-cell { aspect-ratio: auto; min-height: 76px; }
}
@media (max-width: 720px) {
  .dsh-trigger-dialog-action-editor,
  .dsh-trigger-dialog-filter-editor { width: min(100%, 100vw); }
  .dsh-trigger-page { padding: 16px 12px 32px; }
  .dsh-trigger-dashboard { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-dashboard-main, .dsh-trigger-dashboard-side { gap: 12px; }
  .dsh-trigger-cal-cell { min-height: 58px; padding: 3px 4px; }
  .dsh-trigger-cal-chip { display: none; }
  .dsh-trigger-cal-more { font-size: 9px; }
  .dsh-trigger-week { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-week-day { min-height: 0; }
  .dsh-trigger-header { align-items: stretch; }
  .dsh-trigger-dialog-form { width: min(100%, 100vw); max-height: 92vh; }
  .dsh-trigger-form-row { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-toolbar { align-items: stretch; }
  .dsh-trigger-toolbar-group { justify-content: flex-start; }
  .dsh-trigger-search { max-width: none; }
  .dsh-trigger-detail-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-trigger-pools-layout { grid-template-columns: minmax(0, 1fr); }
  .dsh-trigger-var-editor { width: 100%; max-width: none; }
  .dsh-trigger-var-name-input { width: 100%; min-width: 0; }
  .dsh-trigger-security-grid { grid-template-columns: minmax(0, 1fr); }
}

/* ------------------------------------------------------------------ P9 */
.dsh-trigger-calendar-page { display: flex; flex-direction: column; gap: 12px; min-height: 0; flex: 0 0 auto; }
.dsh-trigger-calendar-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.dsh-trigger-calendar-heading { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dsh-trigger-calendar-title { font-size: 16px; font-weight: 600; margin: 0; }
.dsh-trigger-calendar-counters { display: flex; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-calendar-header-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dsh-trigger-calendar-body { display: flex; gap: 16px; align-items: stretch; min-height: 0; }
.dsh-trigger-calendar-page.is-single .dsh-trigger-calendar-body { flex-direction: column; align-items: stretch; }
.dsh-trigger-calendar-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.dsh-trigger-calendar-summaries {
  display: grid;
  gap: 12px;
  align-items: stretch;
}
/* All three in one row, or all stacked \u2014 never 2+1 (design P9 \xA712). */
.dsh-trigger-calendar-summaries.is-three-cols { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.dsh-trigger-calendar-summaries.is-one-col { grid-template-columns: minmax(0, 1fr); }
.dsh-trigger-calendar-summaries > .dsh-trigger-card { display: flex; flex-direction: column; min-width: 0; }
.dsh-trigger-calendar-summaries .dsh-trigger-card-body {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
}
.dsh-trigger-calendar-summaries .dsh-trigger-list { flex: 0 1 auto; }
.dsh-trigger-calendar-selected {
  box-sizing: border-box;
  flex: 0 0 316px;
  max-width: 316px;
  min-width: 0;
  border-left: 1px solid var(--dsw-alias-border-l2, #ffffff1f);
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dsh-trigger-calendar-selected > .dsh-trigger-card {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}
.dsh-trigger-calendar-selected .dsh-trigger-card-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}
.dsh-trigger-calendar-page.is-single .dsh-trigger-calendar-selected { flex-basis: auto; max-width: none; border-left: 0; border-top: 1px solid var(--dsw-alias-border-l2, #ffffff1f); padding-left: 0; padding-top: 12px; align-self: auto; }
.dsh-trigger-calendar-page.is-single .dsh-trigger-calendar-selected > .dsh-trigger-card { flex: 0 0 auto; }
.dsh-trigger-calendar-page.is-single .dsh-trigger-calendar-selected .dsh-trigger-card-body { overflow: visible; }

.dsh-trigger-session-panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
  padding: 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.dsh-trigger-session-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.dsh-trigger-session-head-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-trigger-session-title { font-size: 14px; font-weight: 600; margin: 0; }
.dsh-trigger-session-id { font-size: 11px; color: var(--dsw-alias-label-tertiary, #8a9099); overflow-wrap: anywhere; }
.dsh-trigger-session-stats { display: flex; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-session-head-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-session-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dsh-trigger-session-toolbar-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-trigger-session-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  /* \u9AD8\u5EA6\u4E0D\u8DB3\u65F6\u8BA9\u9762\u677F\u6574\u4F53\u6EDA\u52A8\uFF0C\u907F\u514D\u65E5\u5386\u88AB\u538B\u7F29/\u88C1\u5207\uFF08#5\uFF09\u3002 */
  flex: 0 0 auto;
}

.dsh-trigger-config-dialog { display: flex; flex-direction: column; gap: 12px; width: min(720px, 92vw); max-height: 88vh; overflow: auto; }
.dsh-trigger-config-infobar { display: flex; align-items: center; gap: 8px; justify-content: space-between; flex-wrap: wrap; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-interactive-bg-hover, #ffffff0a); font-size: 12px; }
.dsh-trigger-config-infobar-actions { display: flex; gap: 6px; }
.dsh-trigger-config-fields { display: flex; flex-direction: column; gap: 12px; min-width: 0; margin: 0; padding: 0; border: 0; }
.dsh-trigger-config-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.08));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, rgba(255, 255, 255, 0.02));
}
.dsh-trigger-config-section-title {
  margin: 0;
  color: var(--dsw-alias-label-secondary, #b8bcc4);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.dsh-trigger-config-section fieldset { border: 0; margin: 0; padding: 0; }
.dsh-trigger-config-fields fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.dsh-trigger-config-readonly { opacity: .86; }
.dsh-trigger-config-name, .dsh-trigger-config-filter, .dsh-trigger-config-actions { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dsh-trigger-config-type { display: flex; gap: 8px; flex-wrap: wrap; }
.dsh-trigger-config-delay { display: flex; gap: 8px; align-items: flex-end; }
.dsh-trigger-config-delay-unit { width: 96px; }
.dsh-trigger-config-foot-spacer { flex: 1 1 auto; }
.dsh-trigger-btn-danger { color: var(--dsw-alias-state-error-primary, #e5484d); }
.dsh-trigger-event-rows { display: flex; flex-direction: column; gap: 6px; }
.dsh-trigger-event-row { display: flex; gap: 6px; align-items: center; }
.dsh-trigger-event-row > .dsh-trigger-input { flex: 1 1 auto; min-width: 0; }
.dsh-trigger-var-global-marked { opacity: .72; }

.dsh-trigger-composer-calendar { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 999px; border: 0; background: 0 0; color: var(--dsw-alias-label-tertiary, #8a9099); cursor: pointer; padding: 0; }
.dsh-trigger-composer-calendar:hover { background: var(--dsw-alias-interactive-bg-hover, #ffffff0a); color: var(--dsw-alias-label-secondary, #b8bcc4); }
.dsh-trigger-composer-calendar:focus-visible { outline: 1.5px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d8dff)); outline-offset: 2px; }
.dsh-trigger-turn-tail-button { border: 0; background: 0 0; padding: 0; cursor: pointer; display: inline-flex; }
.dsh-trigger-turn-tail-button:focus-visible { outline: 1.5px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d8dff)); outline-offset: 2px; border-radius: 6px; }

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
  element.setAttribute("data-plugin", "dsh-trigger-task");
  element.textContent = STYLE_TEXT;
  documentObject.head.appendChild(element);
  return () => {
    element.remove();
  };
}

// src/client/manager/ManagerPage.jsx
var import_react17 = require("react");

// src/client/calendar/CalendarPage.jsx
var import_react5 = require("react");

// src/client/dashboard/CalendarView.jsx
var import_jsx_runtime7 = require("react/jsx-runtime");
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
  onSelectDay,
  selectedKey = void 0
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
    return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
      bucket.items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
        "span",
        {
          className: `dsh-trigger-cal-chip${item.approximate === true ? " is-approx" : ""}`,
          title: item.approximate === true ? t("common.approximateHint") : void 0,
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "dsh-trigger-cal-chip-time", children: formatTime(item.at) }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "dsh-trigger-cal-chip-name", children: [
              item.approximate === true ? "~" : "",
              typeof item.name === "string" && item.name !== "" ? item.name : String(item.taskId).slice(0, 8)
            ] })
          ]
        },
        `${item.taskId}:${item.at}`
      )),
      bucket.overflow > 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "dsh-trigger-cal-more", children: t("common.more", { count: bucket.overflow }) }) : null
    ] });
  }
  const label = month ? formatMonthTitle(cursor.getFullYear(), cursor.getMonth(), locale) : `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "dsh-trigger-calendar", children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "dsh-trigger-cal-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "dsh-trigger-cal-title", children: label }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "dsh-trigger-cal-controls", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Button, { variant: "icon", "aria-label": t("calendar.prev"), onClick: () => shift(-1), children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(ChevronLeftIcon, {}) }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Button, { variant: "quiet", onClick: () => onCursorChange(new Date(now)), children: t("common.today") }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Button, { variant: "icon", "aria-label": t("calendar.next"), onClick: () => shift(1), children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(ChevronRightIcon, {}) }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "dsh-trigger-seg", role: "group", "aria-label": t("calendar.month"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
            "button",
            {
              type: "button",
              className: "dsh-trigger-seg-btn",
              "aria-pressed": month,
              onClick: () => onViewChange("month"),
              children: t("calendar.month")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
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
    month ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "dsh-trigger-cal-weekdays", "aria-hidden": "true", children: WEEKDAY_KEYS.map((key) => /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: t(`calendar.weekday.${key}`) }, key)) }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "dsh-trigger-cal-grid", children: monthGrid(cursor.getFullYear(), cursor.getMonth(), 1).map((date) => {
        const key = dayKey(date);
        const bucket = buckets.get(key) ?? null;
        const outside = date.getMonth() !== cursor.getMonth();
        return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
          "button",
          {
            type: "button",
            className: [
              "dsh-trigger-cal-cell",
              outside ? "is-outside" : "",
              isSameDay(date, today) ? "is-today" : "",
              // Selected-day highlight used by the P9 inline day list
              // (design §4.1); the callback signature is unchanged.
              selectedKey !== void 0 && selectedKey === key ? "is-selected" : ""
            ].filter(Boolean).join(" "),
            "aria-current": selectedKey !== void 0 && selectedKey === key ? "date" : void 0,
            "aria-label": t("a11y.calendarCell", {
              date: `${date.getMonth() + 1}/${date.getDate()}`,
              count: bucket === null ? 0 : bucket.total
            }),
            onClick: () => select(date),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "dsh-trigger-cal-day", children: date.getDate() }),
              renderChips(bucket)
            ]
          },
          key
        );
      }) })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "dsh-trigger-week", children: weekGrid(cursor, 1).map((date) => {
      const key = dayKey(date);
      const bucket = buckets.get(key) ?? null;
      return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
        "div",
        {
          className: [
            "dsh-trigger-week-day",
            isSameDay(date, today) ? "is-today" : "",
            selectedKey !== void 0 && selectedKey === key ? "is-selected" : ""
          ].filter(Boolean).join(" "),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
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
var import_jsx_runtime8 = require("react/jsx-runtime");
function DelayCard({
  items,
  now,
  t,
  locale,
  onSelect = void 0,
  titleKey = "dashboard.delayTitle",
  emptyKey = "dashboard.delayEmpty",
  footer = null
}) {
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(Card, { title: t(titleKey), children: [
    items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Empty, { icon: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(TriggerIcon, { size: 28 }), title: t(emptyKey) }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("ul", { className: "dsh-trigger-list", children: items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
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
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { className: "dsh-trigger-row-main", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-trigger-row-name", children: taskLabel(item) }),
            item.sessionId === null || item.sessionId === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { className: "dsh-trigger-row-meta", children: [
              t("widget.session"),
              " \xB7 ",
              sessionLabel(item.sessionId)
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-trigger-row-time", title: formatDateTime(item.fireAt, locale), children: nextRunLabel({ nextAt: item.fireAt, nextApproximate: false }, now, t) })
        ]
      }
    ) }, `${item.taskId}:${item.fireAt}`)) }),
    footer === null ? null : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("p", { className: "dsh-trigger-card-sub", children: footer })
  ] });
}
function NextRunsCard({
  items,
  now,
  t,
  locale,
  onSelect = void 0,
  titleKey = "dashboard.nextTitle",
  emptyKey = "dashboard.nextEmpty",
  footer = null
}) {
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(Card, { title: t(titleKey), children: [
    items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Empty, { icon: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(CalendarIcon, { size: 28 }), title: t(emptyKey) }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("ul", { className: "dsh-trigger-list", children: items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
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
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { className: "dsh-trigger-row-main", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-trigger-row-name", children: taskLabel(item) }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-trigger-row-meta", children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Chip, { tone: "muted", children: t(`triggerType.${item.triggerType}`) }) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-trigger-row-time", title: formatDateTime(item.nextAt, locale), children: nextRunLabel(item, now, t) })
        ]
      }
    ) }, `${item.taskId}:${item.nextAt}`)) }),
    footer === null ? null : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("p", { className: "dsh-trigger-card-sub", children: footer })
  ] });
}

// src/client/calendar/calendar-page-model.js
var LAYOUT_BREAKPOINT = 720;
var SUMMARY_LIMIT = 3;
var TIME_TRIGGER_TYPES = Object.freeze(["at", "after", "periodic", "cron"]);
var PROBE_TRIGGER_TYPES = Object.freeze(["shell", "web"]);
var CALENDAR_CELL_TYPES = Object.freeze(["at", "periodic", "cron"]);
function filterCalendarOccurrences(occurrences) {
  if (!Array.isArray(occurrences)) return [];
  return occurrences.filter((entry) => entry !== null && typeof entry === "object" && CALENDAR_CELL_TYPES.includes(entry.triggerType));
}
function buildCalendarRequest(input = {}) {
  const sessionId = input.sessionId;
  if (input.scopeKind === "session" && typeof sessionId === "string" && sessionId !== "") {
    return { scope: "session", sessionId, includeGlobal: false };
  }
  return { scope: "global" };
}
function calendarRequestKey(request) {
  if (request === null || typeof request !== "object") return "global";
  if (request.scope === "session") return `session:${String(request.sessionId ?? "")}`;
  return "global";
}
function calendarLayoutFor(width) {
  if (!Number.isFinite(width) || width <= 0) return "two-column";
  return width < LAYOUT_BREAKPOINT ? "single" : "two-column";
}
function dayRangeFor(view, cursor) {
  const date = cursor instanceof Date ? cursor : new Date(cursor ?? Date.now());
  const safeDate = Number.isNaN(date.getTime()) ? /* @__PURE__ */ new Date() : date;
  return view === "week" ? weekRange(safeDate, 1) : monthRange(safeDate.getFullYear(), safeDate.getMonth(), 1);
}
function initialSelectedDay(now = Date.now()) {
  const date = new Date(now);
  const safeDate = Number.isNaN(date.getTime()) ? /* @__PURE__ */ new Date() : date;
  return { date: safeDate, key: dayKey(safeDate) };
}
function selectedBucket(buckets, key) {
  if (buckets === null || buckets === void 0 || typeof buckets.get !== "function") return null;
  return buckets.get(key) ?? null;
}
function selectedDayItems(bucket) {
  if (bucket === null || bucket === void 0) return [];
  return Array.isArray(bucket.items) ? bucket.items : [];
}
function compareNextAt(left, right) {
  const a = typeof left === "number" && Number.isFinite(left) ? left : null;
  const b = typeof right === "number" && Number.isFinite(right) ? right : null;
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}
function compareFireAt(left, right) {
  return compareNextAt(left, right);
}
function summarizeList(items, limit = SUMMARY_LIMIT) {
  const rows = Array.isArray(items) ? items : [];
  const bound = Number.isSafeInteger(limit) && limit >= 0 ? limit : SUMMARY_LIMIT;
  return { items: rows.slice(0, bound), total: rows.length };
}
function summarizeDelays(delays, limit = SUMMARY_LIMIT) {
  const rows = Array.isArray(delays) ? [...delays] : [];
  rows.sort((left, right) => compareFireAt(left?.fireAt, right?.fireAt));
  return summarizeList(rows, limit);
}
function summarizeProbes(tasks, limit = SUMMARY_LIMIT) {
  const rows = (Array.isArray(tasks) ? tasks : []).filter((task) => PROBE_TRIGGER_TYPES.includes(task?.triggerType) && Number.isFinite(task?.nextAt));
  rows.sort((left, right) => compareNextAt(left?.nextAt, right?.nextAt));
  return summarizeList(rows, limit);
}
function summarizeTimeTriggers(tasks, limit = SUMMARY_LIMIT) {
  const rows = (Array.isArray(tasks) ? tasks : []).filter((task) => TIME_TRIGGER_TYPES.includes(task?.triggerType) && Number.isFinite(task?.nextAt));
  rows.sort((left, right) => compareNextAt(left?.nextAt, right?.nextAt));
  return summarizeList(rows, limit);
}
function headerCounters(stats, tasks) {
  const rows = Array.isArray(tasks) ? tasks : [];
  const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const fallbackActive = rows.filter((task) => task?.available !== false).length;
  const fallbackPaused = rows.length - fallbackActive;
  const total = count(stats?.total) ?? rows.length;
  const active = count(stats?.active) ?? fallbackActive;
  const paused = count(stats?.paused) ?? fallbackPaused;
  return { total, active, paused };
}
function buildCalendarSummaries(input = {}) {
  const tasks = Array.isArray(input.tasks) ? input.tasks : [];
  return {
    delays: summarizeDelays(input.delays),
    probes: summarizeProbes(tasks),
    timeTriggers: summarizeTimeTriggers(tasks),
    counters: headerCounters(input.stats, tasks)
  };
}

// src/client/calendar/CalendarPage.jsx
var import_jsx_runtime9 = require("react/jsx-runtime");
function CalendarPage({
  store,
  remote = void 0,
  snapshot,
  t,
  locale,
  scopeKind,
  sessionId = null,
  onOpenConfig = void 0,
  onCreateTask = void 0,
  onOpenRecords = void 0,
  embedded = false
}) {
  const scope = scopeKind === "session" ? "session" : "global";
  const scopeSessionId = scope === "session" && typeof sessionId === "string" && sessionId !== "" ? sessionId : null;
  const request = (0, import_react5.useMemo)(
    () => buildCalendarRequest({ scopeKind: scope, sessionId: scopeSessionId }),
    [scope, scopeSessionId]
  );
  const requestKey = calendarRequestKey(request);
  const now = useNow(3e4);
  const [view, setView] = (0, import_react5.useState)("month");
  const [cursor, setCursor] = (0, import_react5.useState)(() => new Date(now));
  const [selected, setSelected] = (0, import_react5.useState)(() => initialSelectedDay(now));
  const [reload, setReload] = (0, import_react5.useState)(0);
  const [containerWidth, setContainerWidth] = (0, import_react5.useState)(0);
  const rootRef = (0, import_react5.useRef)(null);
  const revision = typeof snapshot?.revision === "number" ? snapshot.revision : 0;
  const refreshEpoch = typeof snapshot?.refreshEpoch === "number" ? snapshot.refreshEpoch : 0;
  const range = (0, import_react5.useMemo)(() => dayRangeFor(view, cursor), [view, cursor]);
  (0, import_react5.useEffect)(() => {
    store?.setRange?.(range);
  }, [store, range.from, range.to]);
  (0, import_react5.useEffect)(() => {
    const element = rootRef.current;
    if (element === null || element === void 0 || typeof ResizeObserver === "undefined") return void 0;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? 0;
      setContainerWidth(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const catalogState = useAsync(
    async () => {
      if (typeof remote?.catalog !== "function") return null;
      return remote.catalog(request);
    },
    [remote, request, requestKey, revision, refreshEpoch, reload],
    { initial: null }
  );
  const dashboard = snapshot?.dashboard;
  const occurrences = Array.isArray(dashboard?.occurrences) ? dashboard.occurrences : [];
  const delays = Array.isArray(dashboard?.delays) ? dashboard.delays : [];
  const tasks = Array.isArray(catalogState.data?.items) ? catalogState.data.items : [];
  const cellOccurrences = (0, import_react5.useMemo)(() => filterCalendarOccurrences(occurrences), [occurrences]);
  const buckets = (0, import_react5.useMemo)(
    () => occurrencesToCells(cellOccurrences, null, { maxPerCell: view === "month" ? 3 : 50 }),
    [cellOccurrences, view]
  );
  const summaries = (0, import_react5.useMemo)(
    () => buildCalendarSummaries({ delays, tasks, stats: dashboard?.stats }),
    [delays, tasks, dashboard]
  );
  const selectedItems = selectedDayItems(selectedBucket(buckets, selected.key));
  const layout = calendarLayoutFor(containerWidth);
  const summaryColumns = containerWidth >= 480 ? "is-three-cols" : "is-one-col";
  const loading = dashboard === null || dashboard === void 0;
  const openTask = (row) => {
    const taskId = typeof row?.taskId === "string" ? row.taskId : "";
    if (taskId === "") return;
    onOpenConfig?.({ taskId, scope, sessionId: scopeSessionId });
  };
  const refresh = () => {
    store?.refreshNow?.();
    setReload((value) => value + 1);
  };
  const selectDay = (day) => {
    setSelected({ date: day.date, key: typeof day.key === "string" && day.key !== "" ? day.key : dayKey(day.date) });
  };
  const counters = summaries.counters;
  const updatedAt = snapshot?.lastUpdated;
  const catalogError = catalogState.status === "error" ? catalogState.error : null;
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
    "div",
    {
      ref: rootRef,
      className: `dsh-trigger-calendar-page is-${layout}`,
      "data-trigger-calendar-page": scope,
      "data-trigger-calendar-layout": layout,
      children: [
        embedded ? null : /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("header", { className: "dsh-trigger-calendar-header", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dsh-trigger-calendar-heading", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("h2", { className: "dsh-trigger-calendar-title", children: t("tabs.calendar") }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dsh-trigger-calendar-counters", children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Chip, { children: `${t("stats.total")} ${counters.total}` }),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Chip, { children: `${t("stats.active")} ${counters.active}` }),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Chip, { children: `${t("stats.paused")} ${counters.paused}` }),
              updatedAt === null || updatedAt === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "dsh-trigger-footnote", children: t("common.updatedAt", { time: formatDateTime(updatedAt, locale) }) })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dsh-trigger-calendar-header-actions", children: [
            onOpenRecords === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "quiet", onClick: () => onOpenRecords?.(null), children: t("sessionPanel.page.records") }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
              Button,
              {
                variant: "default",
                "aria-label": t("common.refresh"),
                title: t("common.refresh"),
                onClick: refresh,
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(RefreshIcon, {}),
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "dsh-trigger-refresh-label", children: t("common.refresh") })
                ]
              }
            ),
            onCreateTask === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "primary", onClick: onCreateTask, children: t("tasks.new") })
          ] })
        ] }),
        snapshot?.status === "error" && snapshot?.error !== null && snapshot?.error !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
          ErrorBar,
          {
            error: snapshot.error,
            label: errorLabel(t, snapshot.error.code),
            onRetry: refresh,
            retryLabel: t("common.retry")
          }
        ) : null,
        catalogError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
          ErrorBar,
          {
            error: catalogError,
            label: errorLabel(t, catalogError.code),
            onRetry: refresh,
            retryLabel: t("common.retry")
          }
        ),
        loading ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Loading, { label: t("loading.dashboard"), lines: 5 }) }) : /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dsh-trigger-calendar-body", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dsh-trigger-calendar-main", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
              CalendarView,
              {
                view,
                cursor,
                buckets,
                now,
                t,
                locale,
                selectedKey: selected.key,
                onViewChange: setView,
                onCursorChange: setCursor,
                onSelectDay: selectDay
              }
            ) }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: `dsh-trigger-calendar-summaries ${summaryColumns}`, children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                DelayCard,
                {
                  items: summaries.delays.items,
                  now,
                  t,
                  locale,
                  titleKey: "calendar.delaySection",
                  onSelect: openTask,
                  footer: summaries.delays.total === 0 ? null : t("tasks.count", { count: summaries.delays.total })
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                NextRunsCard,
                {
                  items: summaries.probes.items,
                  now,
                  t,
                  locale,
                  titleKey: "calendar.probesSection",
                  onSelect: openTask,
                  footer: summaries.probes.total === 0 ? null : t("calendar.probeCount", { count: summaries.probes.total })
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                NextRunsCard,
                {
                  items: summaries.timeTriggers.items,
                  now,
                  t,
                  locale,
                  titleKey: "calendar.recentSection",
                  onSelect: openTask
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("aside", { className: "dsh-trigger-calendar-selected", "data-trigger-selected-day": selected.key, children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Card, { title: t("calendar.selectedDayTitle", { date: selected.key }), children: selectedItems.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Empty, { icon: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(CalendarIcon, { size: 28 }), title: t("calendar.dayEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("ul", { className: "dsh-trigger-list", children: selectedItems.map((item) => /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
            "div",
            {
              className: "dsh-trigger-list-row",
              role: "button",
              tabIndex: 0,
              onClick: () => openTask(item),
              onKeyDown: (event) => {
                if (event.key === "Enter" || event.key === " ") openTask(item);
              },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "dsh-trigger-row-main", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "dsh-trigger-row-name", children: [
                    item.approximate === true ? "~" : "",
                    typeof item.name === "string" && item.name !== "" ? item.name : String(item.taskId ?? "").slice(0, 8)
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "dsh-trigger-row-meta", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Chip, { tone: "muted", children: t(`triggerType.${item.triggerType}`) }),
                    item.approximate === true ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Chip, { title: t("common.approximateHint"), children: t("common.approximate") }) : null
                  ] })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "dsh-trigger-row-time", children: formatDateTime(item.at, locale) })
              ]
            }
          ) }, `${item.taskId}:${item.at}`)) }) }) })
        ] })
      ]
    }
  );
}

// src/client/pools/PoolsTab.jsx
var import_react6 = require("react");

// src/client/shared/write.js
function isWriteCancelled(error) {
  if (error === null || typeof error !== "object") return false;
  return (
    /** @type {{ cancelled?: unknown }} */
    error.cancelled === true || /** @type {{ code?: unknown }} */
    error.code === UI_CANCELLED
  );
}
async function runConfirmedWrite(options) {
  const { remote, method, request, confirm, confirmParams = {} } = options;
  if (remote === null || typeof remote !== "object" || typeof remote[method] !== "function") {
    return {
      ok: false,
      cancelled: false,
      error: { code: "trigger/forbidden", message: `remote.${method} is not available` }
    };
  }
  try {
    const value = await withConfirm(
      (extra) => remote[method](extra === void 0 ? request : { ...request, ...extra }),
      (action) => confirm(action, confirmParams)
    );
    return { ok: true, value };
  } catch (error) {
    if (isWriteCancelled(error)) return { ok: false, cancelled: true };
    return { ok: false, cancelled: false, error: normalizeRemoteError(error) };
  }
}
async function runClientConfirmedWrite(options) {
  const { confirm, confirmParams = {}, ...writeOptions } = options;
  if (typeof confirm !== "function") {
    return { ok: false, cancelled: true };
  }
  if (await confirm(void 0, confirmParams) !== true) {
    return { ok: false, cancelled: true };
  }
  return runConfirmedWrite({ ...writeOptions, confirm, confirmParams });
}

// src/client/tasks/actions.js
function isUiCancelled(error) {
  if (error === null || typeof error !== "object") return false;
  return (
    /** @type {{ cancelled?: unknown, code?: unknown }} */
    error.cancelled === true || /** @type {{ code?: unknown }} */
    error.code === UI_CANCELLED
  );
}
function hasRemoteMethod(remote, method) {
  return remote !== null && typeof remote === "object" && typeof /** @type {Record<string, unknown>} */
  remote[method] === "function";
}
async function runTaskWrite(options) {
  const { remote, store = null, confirm, method, request, confirmParams = {} } = options;
  try {
    const value = await withConfirm(
      (extra) => remote[method](extra === void 0 ? request : { ...request, ...extra }),
      (action) => confirm(action, confirmParams)
    );
    store?.refreshNow?.();
    return { ok: true, value };
  } catch (error) {
    if (isUiCancelled(error)) return { ok: false, cancelled: true };
    const normalized = normalizeRemoteError(error);
    if (normalized.code === "trigger/conflict" || normalized.code === "trigger/not-found") {
      store?.refreshNow?.();
    }
    return { ok: false, cancelled: false, error: normalized };
  }
}
async function runTaskCreate(options) {
  const { remote, store = null, request } = options;
  try {
    const value = await remote.createTask(request);
    store?.refreshNow?.();
    return { ok: true, value };
  } catch (error) {
    return { ok: false, cancelled: false, error: normalizeRemoteError(error) };
  }
}

// src/client/tasks/model.js
var MIN_TRIGGER_MS = 1e3;
var MIN_TASK_DELAY_MS = 1e3;
var MIN_RELATIVE_MS = 1;
var MAX_INTERVAL_MS = 24 * 60 * 60 * 1e3;
var MAX_AFTER_MS = 365 * 24 * 60 * 60 * 1e3;
var KEYWORD_MAX_COUNT = 32;
var KEYWORD_MAX_LENGTH = 128;
var KEYWORD_MAX_COOLDOWN_TURNS = 1e3;
var TRIGGER_TYPES = Object.freeze([
  "at",
  "after",
  "periodic",
  "cron",
  "event",
  "variable",
  "keyword",
  "shell",
  "web"
]);
var ACTION_KINDS = Object.freeze([
  "sendPrompt",
  "sendEvent",
  "sentEventPool",
  "setVar",
  "storeKey",
  "expression"
]);
var SORT_KEYS = Object.freeze(["nextAt", "name", "type"]);
var STATUS_VALUES = Object.freeze(["all", "available", "paused"]);
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function text(value) {
  return typeof value === "string" ? value.trim() : "";
}
function rawText(value) {
  return typeof value === "string" ? value : "";
}
function inputText(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}
function optionalInteger(value) {
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : void 0;
  if (typeof value !== "string") return void 0;
  const source = value.trim();
  if (source === "" || !/^[+-]?\d+$/.test(source)) return void 0;
  const number = Number(source);
  return Number.isSafeInteger(number) ? number : void 0;
}
function parseInteger(value, bounds = {}) {
  if (value === void 0 || value === null) return { status: "empty" };
  const source = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (source === "") return { status: "empty" };
  if (!/^[+-]?(?:\d+|\d*\.\d+)$/.test(source)) return { status: "number" };
  const number = Number(source);
  if (!Number.isFinite(number)) return { status: "number" };
  if (!Number.isInteger(number)) return { status: "integer" };
  if (bounds.min !== void 0 && number < bounds.min) return { status: "range" };
  if (bounds.max !== void 0 && number > bounds.max) return { status: "range" };
  return { status: "ok", value: number };
}
function lines(value) {
  if (typeof value !== "string") return [];
  return value.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
}
function normalizeLocalAt(value) {
  const source = text(value);
  if (source === "") return "";
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(source);
  if (match === null) return source;
  return `${match[1]}T${match[2]}:${match[3]}:${match[4] ?? "00"}`;
}
function localAtFromMs(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  const date = new Date(ms);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
function isValidVarName(value) {
  if (typeof value !== "string" || value === "") return false;
  if (!/^[A-Za-z_][0-9A-Za-z._]*$/.test(value)) return false;
  return !value.endsWith(".") && !value.includes("..");
}
function isValidKvKey(value) {
  if (typeof value !== "string" || value === "" || value.length > 128) return false;
  if (value.includes("/")) return false;
  return isValidVarName(value);
}
function isValidAssignTarget(value) {
  if (!value.includes("/")) return isValidVarName(value);
  if (value.includes(":")) return false;
  const slash = value.indexOf("/");
  const scope = value.slice(0, slash);
  const name = value.slice(slash + 1);
  return /^[A-Za-z0-9_][0-9A-Za-z_.-]*$/.test(scope) && isValidVarName(name);
}
function isValidEventName(value) {
  if (typeof value !== "string" || value === "" || /\s/.test(value)) return false;
  if (!value.includes("/")) {
    if (value.startsWith("var:")) return isValidVarName(value.slice(4));
    return isValidVarName(value);
  }
  const slash = value.indexOf("/");
  const scope = value.slice(0, slash);
  const remainder = value.slice(slash + 1);
  if (remainder.includes("/")) return false;
  if (!/^[A-Za-z0-9_][0-9A-Za-z_.-]*$/.test(scope)) return false;
  if (remainder.startsWith("var:")) return scope !== "sys" && isValidVarName(remainder.slice(4));
  return isValidVarName(remainder);
}
function isValidLocalAt(value) {
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) && seconds > 0;
  }
  let source = value.trim();
  const offset = /(Z|z|[+-]\d{2}(?::?\d{2})?)$/.exec(source);
  if (offset !== null && /[T ]|\d{2}:\d{2}/.test(source.slice(0, -offset[0].length).trim())) {
    source = source.slice(0, -offset[0].length).trim();
  }
  const sep = source.search(/[Tt ]/);
  let datePart = source;
  let timePart = "";
  if (sep !== -1) {
    datePart = source.slice(0, sep).trim();
    timePart = source.slice(sep + 1).trim();
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) && /^\d{2}/.test(datePart)) {
    timePart = datePart;
    datePart = "";
  }
  if (datePart === "" && timePart === "") return false;
  if (datePart !== "") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
    if (match === null) return false;
    const [, year, month, day] = match.map(Number);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const probe = new Date(year, month - 1, day, 12, 0, 0, 0);
    if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) return false;
  }
  if (timePart !== "") {
    const match = /^(\d{2})(?::(\d{2}))?(?::(\d{2}))?$/.exec(timePart);
    if (match === null) return false;
    const [, hour, minute, second] = match.map(Number);
    const mm = match[2] === void 0 ? 0 : minute;
    const ss = match[3] === void 0 ? 0 : second;
    if (hour > 23 || mm > 59 || ss > 59) return false;
    return true;
  }
  return true;
}
function isValidHttpUrl(value) {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.hostname !== "";
  } catch {
    return false;
  }
}
function serializeActions(actions) {
  if (!Array.isArray(actions)) return [];
  const result = [];
  for (const action of actions) {
    if (!isPlainObject(action)) continue;
    switch (action.kind) {
      case "sendPrompt": {
        if (text(action.prompt ?? action.template) === "") break;
        result.push({ kind: "sendPrompt", prompt: action.prompt ?? action.template });
        break;
      }
      case "sendEvent": {
        const event = text(action.event);
        if (event === "") break;
        result.push({ kind: "sendEvent", event });
        break;
      }
      case "sentEventPool": {
        const pool = text(action.pool);
        if (pool === "") break;
        const count = optionalInteger(action.count);
        if (count !== void 0 && count > 0) {
          result.push({ kind: "sentEventPool", pool, count });
        } else {
          result.push({ kind: "sentEventPool", pool });
        }
        break;
      }
      case "setVar": {
        const name = text(action.name);
        if (!isValidAssignTarget(name)) break;
        if (typeof action.expression !== "string" || text(action.expression) === "") break;
        result.push({ kind: "setVar", name, expression: action.expression });
        break;
      }
      case "storeKey": {
        const key = text(action.key);
        if (!isValidKvKey(key)) break;
        if (typeof action.expression !== "string" || text(action.expression) === "") break;
        result.push({
          kind: "expression",
          source: `storeKey(${JSON.stringify(key)}, ${action.expression})`
        });
        break;
      }
      case "expression": {
        if (typeof action.source !== "string" || text(action.source) === "") break;
        result.push({ kind: "expression", source: action.source });
        break;
      }
      default:
        break;
    }
  }
  return result;
}
function emptyTrigger() {
  return {
    at: "",
    relativeMs: "",
    delayMs: "",
    intervalMs: "",
    jitterMs: "",
    expression: "",
    eventsText: "",
    name: "",
    keywordsText: "",
    keywordSource: "both",
    caseSensitive: false,
    cooldownTurns: "",
    command: "",
    cwd: "",
    url: "",
    timeoutMs: "",
    maxBytes: "",
    condition: "",
    once: false,
    burstEnabled: false,
    burstIntervalMs: "",
    burstWindowMs: "",
    randomKind: "",
    randomMinMs: "",
    randomMaxMs: "",
    randomMeanMs: "",
    randomStddevMs: ""
  };
}
function emptyForm(options = {}) {
  const sessionId = typeof options.sessionId === "string" && options.sessionId !== "" ? options.sessionId : null;
  const scope = options.scope === "session" && sessionId !== null ? "session" : "global";
  return {
    scope,
    sessionId: scope === "session" ? sessionId : null,
    triggerType: "after",
    atMode: "absolute",
    trigger: { ...emptyTrigger(), delayMs: "60000" },
    name: "",
    available: true,
    deliveryHint: true,
    eventsText: "",
    filter: "",
    actions: [],
    delayMs: "",
    maxPerDay: "",
    maxTotal: "",
    moreOpen: false
  };
}
function formFromDetail(detail) {
  const source = isPlainObject(detail) ? detail : {};
  const sessionId = typeof source.sessionId === "string" && source.sessionId !== "" ? source.sessionId : null;
  const scope = sessionId === null ? "global" : "session";
  const triggerType = TRIGGER_TYPES.includes(source.triggerType) ? source.triggerType : "after";
  const config = isPlainObject(source.triggerConfig) ? source.triggerConfig : {};
  const trigger = emptyTrigger();
  switch (triggerType) {
    case "at":
      trigger.at = typeof config.at === "string" && config.at !== "" ? config.at : localAtFromMs(source.nextAt);
      break;
    case "after":
      trigger.delayMs = inputText(config.delayMs ?? source.delayConfig?.delayMs);
      break;
    case "periodic": {
      trigger.intervalMs = inputText(config.intervalMs);
      if (config.jitterMs !== void 0 && config.jitterMs !== null) {
        trigger.jitterMs = inputText(config.jitterMs);
      }
      const random = isPlainObject(config.random) ? config.random : null;
      if (random !== null && typeof random.kind === "string") {
        trigger.randomKind = random.kind;
        trigger.randomMinMs = inputText(random.minMs);
        trigger.randomMaxMs = inputText(random.maxMs);
        trigger.randomMeanMs = inputText(random.meanMs);
        trigger.randomStddevMs = inputText(random.stddevMs);
      }
      break;
    }
    case "cron":
      trigger.expression = typeof config.expression === "string" ? config.expression : "";
      break;
    case "event": {
      const events = Array.isArray(config.events) ? config.events : Array.isArray(source.triggerEvents) ? source.triggerEvents : [];
      trigger.eventsText = events.filter((event) => typeof event === "string").join("\n");
      break;
    }
    case "variable":
      trigger.name = typeof config.name === "string" ? config.name : "";
      break;
    case "keyword": {
      const keywords = Array.isArray(config.keywords) ? config.keywords : [];
      trigger.keywordsText = keywords.filter((keyword) => typeof keyword === "string").join("\n");
      trigger.keywordSource = config.source === "user" || config.source === "assistant" || config.source === "both" ? config.source : "both";
      trigger.caseSensitive = config.caseSensitive === true;
      trigger.cooldownTurns = inputText(config.cooldownTurns);
      break;
    }
    case "shell":
    case "web": {
      trigger.command = typeof config.command === "string" ? config.command : "";
      trigger.cwd = typeof config.cwd === "string" ? config.cwd : "";
      trigger.url = typeof config.url === "string" ? config.url : "";
      trigger.intervalMs = inputText(config.intervalMs);
      trigger.timeoutMs = inputText(config.timeoutMs);
      trigger.maxBytes = inputText(config.maxBytes);
      trigger.condition = typeof config.condition === "string" ? config.condition : "";
      trigger.once = config.once === true;
      const burst = isPlainObject(config.burst) ? config.burst : null;
      trigger.burstEnabled = burst !== null;
      if (burst !== null) {
        trigger.burstIntervalMs = inputText(burst.intervalMs);
        trigger.burstWindowMs = inputText(burst.windowMs);
      }
      break;
    }
    default:
      break;
  }
  const actionConfig = source.actionConfig;
  const eventText = Array.isArray(source.triggerEvents) ? source.triggerEvents.filter((event) => typeof event === "string").join("\n") : "";
  return {
    scope,
    sessionId,
    taskId: typeof source.taskId === "string" ? source.taskId : void 0,
    triggerType,
    atMode: "absolute",
    trigger,
    name: typeof source.name === "string" ? source.name : "",
    available: source.available !== false,
    deliveryHint: source.deliveryHint !== false,
    eventsText: eventText,
    filter: typeof source.filterConfig === "string" ? source.filterConfig : "",
    actions: typeof actionConfig === "string" && actionConfig.trim() !== "" ? [{ kind: "expression", source: actionConfig }] : [],
    delayMs: inputText(source.delayConfig?.delayMs),
    maxPerDay: inputText(source.limitConfig?.maxPerDay),
    maxTotal: inputText(source.limitConfig?.maxTotal),
    moreOpen: false
  };
}
function buildRandomSpec(trigger) {
  switch (trigger.randomKind) {
    case "uniform": {
      const minMs = optionalInteger(trigger.randomMinMs);
      const maxMs = optionalInteger(trigger.randomMaxMs);
      if (minMs === void 0 || maxMs === void 0) return void 0;
      return { kind: "uniform", minMs, maxMs };
    }
    case "normal": {
      const meanMs = optionalInteger(trigger.randomMeanMs);
      const stddevMs = optionalInteger(trigger.randomStddevMs);
      if (meanMs === void 0 || stddevMs === void 0) return void 0;
      return { kind: "normal", meanMs, stddevMs };
    }
    case "exponential": {
      const meanMs = optionalInteger(trigger.randomMeanMs);
      if (meanMs === void 0) return void 0;
      return { kind: "exponential", meanMs };
    }
    default:
      return void 0;
  }
}
function buildBurst(trigger) {
  if (trigger.burstEnabled !== true) return void 0;
  const intervalMs = optionalInteger(trigger.burstIntervalMs);
  const windowMs = optionalInteger(trigger.burstWindowMs);
  if (intervalMs === void 0 && windowMs === void 0) return void 0;
  const burst = {};
  if (intervalMs !== void 0) burst.intervalMs = intervalMs;
  if (windowMs !== void 0) burst.windowMs = windowMs;
  return burst;
}
function buildTrigger(form) {
  const type = form.triggerType;
  const trigger = isPlainObject(form.trigger) ? form.trigger : {};
  switch (type) {
    case "at": {
      if (form.atMode === "relative") {
        const relativeMs = optionalInteger(trigger.relativeMs);
        return relativeMs === void 0 ? { type: "at" } : { type: "at", relativeMs };
      }
      const at = normalizeLocalAt(trigger.at);
      return at === "" ? { type: "at" } : { type: "at", at };
    }
    case "after": {
      const delayMs = optionalInteger(trigger.delayMs);
      return delayMs === void 0 ? { type: "after" } : { type: "after", delayMs };
    }
    case "periodic": {
      const spec = { type };
      const intervalMs = optionalInteger(trigger.intervalMs);
      if (intervalMs !== void 0) spec.intervalMs = intervalMs;
      const jitterMs = optionalInteger(trigger.jitterMs);
      if (jitterMs !== void 0) spec.jitterMs = jitterMs;
      const random = buildRandomSpec(trigger);
      if (random !== void 0) spec.random = random;
      return spec;
    }
    case "cron":
      return { type: "cron", expression: text(trigger.expression) };
    case "event":
      return { type: "event", events: lines(trigger.eventsText) };
    case "variable":
      return { type: "variable", name: text(trigger.name) };
    case "keyword":
      return {
        type: "keyword",
        keywords: lines(trigger.keywordsText),
        source: trigger.keywordSource === "user" || trigger.keywordSource === "assistant" ? trigger.keywordSource : "both",
        caseSensitive: trigger.caseSensitive === true,
        ...optionalInteger(trigger.cooldownTurns) === void 0 ? {} : { cooldownTurns: optionalInteger(trigger.cooldownTurns) }
      };
    case "shell":
    case "web": {
      const spec = { type };
      if (type === "shell") {
        const command = rawText(trigger.command);
        spec.command = command.trim() === "" ? "" : command;
        const cwd = text(trigger.cwd);
        if (cwd !== "") spec.cwd = cwd;
      } else {
        spec.url = text(trigger.url);
      }
      const intervalMs = optionalInteger(trigger.intervalMs);
      if (intervalMs !== void 0) spec.intervalMs = intervalMs;
      const timeoutMs = optionalInteger(trigger.timeoutMs);
      if (timeoutMs !== void 0) spec.timeoutMs = timeoutMs;
      if (type === "web") {
        const maxBytes = optionalInteger(trigger.maxBytes);
        if (maxBytes !== void 0) spec.maxBytes = maxBytes;
      }
      const condition = text(trigger.condition);
      if (condition !== "") spec.condition = condition;
      if (trigger.once === true) spec.once = true;
      const burst = buildBurst(trigger);
      if (burst !== void 0) spec.burst = burst;
      return spec;
    }
    default:
      return { type };
  }
}
function buildSpec(form) {
  const source = isPlainObject(form) ? form : {};
  const spec = { trigger: buildTrigger(source) };
  spec.available = source.available !== false;
  spec.deliveryHint = source.deliveryHint !== false;
  const name = rawText(source.name);
  if (name.trim() !== "") spec.name = name;
  const events = lines(source.eventsText);
  if (events.length > 0) spec.events = events;
  spec.filter = text(source.filter) === "" ? null : text(source.filter);
  spec.actions = serializeActions(source.actions);
  const delayMs = optionalInteger(source.delayMs);
  if (delayMs !== void 0) spec.delayMs = delayMs;
  const maxPerDay = optionalInteger(source.maxPerDay);
  if (maxPerDay !== void 0) spec.maxPerDay = maxPerDay;
  const maxTotal = optionalInteger(source.maxTotal);
  if (maxTotal !== void 0) spec.maxTotal = maxTotal;
  return spec;
}
function buildPatch(form, _original = void 0) {
  const source = isPlainObject(form) ? form : {};
  const spec = buildSpec(source);
  const patch = {
    available: spec.available,
    trigger: spec.trigger,
    events: lines(source.eventsText),
    filter: text(source.filter) === "" ? null : text(source.filter),
    actions: spec.actions,
    delayMs: optionalInteger(source.delayMs) ?? null,
    maxPerDay: optionalInteger(source.maxPerDay) ?? null,
    maxTotal: optionalInteger(source.maxTotal) ?? null,
    deliveryHint: source.deliveryHint !== false
  };
  if (typeof spec.name === "string") patch.name = spec.name;
  return patch;
}
var DIRTY_FORM_FIELDS = Object.freeze([
  "scope",
  "sessionId",
  "triggerType",
  "atMode",
  "name",
  "available",
  "deliveryHint",
  "eventsText",
  "filter",
  "delayMs",
  "maxPerDay",
  "maxTotal"
]);
var DIRTY_TRIGGER_FIELDS = Object.freeze([
  "at",
  "relativeMs",
  "delayMs",
  "intervalMs",
  "jitterMs",
  "expression",
  "eventsText",
  "name",
  "keywordsText",
  "keywordSource",
  "caseSensitive",
  "cooldownTurns",
  "command",
  "cwd",
  "url",
  "timeoutMs",
  "maxBytes",
  "condition",
  "burstEnabled",
  "burstIntervalMs",
  "burstWindowMs",
  "randomKind",
  "randomMinMs",
  "randomMaxMs",
  "randomMeanMs",
  "randomStddevMs",
  "once"
]);
function comparableScalar(value) {
  if (value === void 0 || value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return JSON.stringify(value);
}
function comparableForm(form) {
  const source = isPlainObject(form) ? form : {};
  const trigger = isPlainObject(source.trigger) ? source.trigger : {};
  const comparableTrigger = {};
  for (const key of DIRTY_TRIGGER_FIELDS) {
    comparableTrigger[key] = key === "burstEnabled" || key === "once" ? trigger[key] === true : comparableScalar(trigger[key]);
  }
  const comparable = {
    trigger: comparableTrigger,
    actions: Array.isArray(source.actions) ? source.actions.map((action) => {
      if (!isPlainObject(action)) return action;
      const copy = {};
      for (const key of Object.keys(action)) copy[key] = comparableScalar(action[key]);
      return copy;
    }) : []
  };
  for (const key of DIRTY_FORM_FIELDS) {
    comparable[key] = key === "available" ? source.available !== false : comparableScalar(source[key]);
  }
  return comparable;
}
function isFormDirty(form, initial) {
  return JSON.stringify(comparableForm(form)) !== JSON.stringify(comparableForm(initial));
}
function openFailureKey(opened) {
  return opened === false ? "tasks.openFailed" : null;
}
function fail(errors, field, key) {
  if (!Object.prototype.hasOwnProperty.call(errors, field)) errors[field] = key;
}
function validateOptionalInteger(errors, value, field, bounds = {}) {
  const parsed = parseInteger(value, bounds);
  if (parsed.status === "empty") return;
  if (parsed.status === "number") fail(errors, field, "validation.number");
  else if (parsed.status === "integer") fail(errors, field, "validation.integer");
  else if (parsed.status === "range") fail(errors, field, "validation.range");
}
function validateRequiredInteger(errors, value, field, bounds = {}) {
  const parsed = parseInteger(value, bounds);
  if (parsed.status === "empty") fail(errors, field, "validation.required");
  else if (parsed.status === "number") fail(errors, field, "validation.number");
  else if (parsed.status === "integer") fail(errors, field, "validation.integer");
  else if (parsed.status === "range") fail(errors, field, "validation.range");
}
function validateForm(form) {
  const source = isPlainObject(form) ? form : {};
  const trigger = isPlainObject(source.trigger) ? source.trigger : {};
  const errors = {};
  if (!TRIGGER_TYPES.includes(source.triggerType)) fail(errors, "triggerType", "validation.triggerType");
  if (source.scope === "global" && source.triggerType === "keyword") {
    fail(errors, "triggerType", "validation.keywordGlobal");
  }
  if (source.filter !== void 0 && source.filter !== null && typeof source.filter !== "string") {
    fail(errors, "filter", "validation.filter");
  }
  validateOptionalInteger(errors, source.delayMs, "delayMs", { min: MIN_TASK_DELAY_MS, max: MAX_INTERVAL_MS });
  validateOptionalInteger(errors, source.maxPerDay, "maxPerDay", { min: 1 });
  validateOptionalInteger(errors, source.maxTotal, "maxTotal", { min: 1 });
  if (source.triggerType !== "event" && source.triggerType !== "variable") {
    for (const event of lines(source.eventsText)) {
      if (!isValidEventName(event)) fail(errors, "events", "validation.events");
    }
  }
  if (!Array.isArray(source.actions)) {
    fail(errors, "actions", "validation.actions");
  } else {
    for (const action of source.actions) {
      if (!validateAction(action)) {
        fail(errors, "actions", "validation.actions");
        break;
      }
      if (source.scope === "global" && action.kind === "sendPrompt") {
        fail(errors, "actions", "validation.globalSendPrompt");
        break;
      }
    }
    if (serializeActions(source.actions).length === 0) {
      fail(errors, "actions", "validation.actionsRequired");
    }
  }
  switch (source.triggerType) {
    case "at": {
      if (source.atMode === "relative") {
        const parsed = parseInteger(trigger.relativeMs, { min: MIN_RELATIVE_MS });
        if (parsed.status === "empty") fail(errors, "trigger.relativeMs", "validation.required");
        else if (parsed.status === "number") fail(errors, "trigger.relativeMs", "validation.number");
        else if (parsed.status === "integer") fail(errors, "trigger.relativeMs", "validation.integer");
        else if (parsed.status === "range") fail(errors, "trigger.relativeMs", "validation.relativeRange");
      } else {
        const at = normalizeLocalAt(trigger.at);
        if (at === "") fail(errors, "trigger.at", "validation.required");
        else if (!isValidLocalAt(at)) fail(errors, "trigger.at", "validation.at");
      }
      break;
    }
    case "after":
      validateRequiredInteger(errors, trigger.delayMs, "trigger.delayMs", { min: MIN_TRIGGER_MS, max: MAX_AFTER_MS });
      break;
    case "periodic":
    case "random": {
      validateRequiredInteger(errors, trigger.intervalMs, "trigger.intervalMs", {
        min: MIN_TRIGGER_MS,
        max: MAX_INTERVAL_MS
      });
      const interval = parseInteger(trigger.intervalMs);
      const jitter = parseInteger(trigger.jitterMs, { min: 0 });
      if (jitter.status === "number" || jitter.status === "integer" || jitter.status === "range") {
        fail(errors, "trigger.jitterMs", "validation.jitter");
      } else if (jitter.status === "ok" && interval.status === "ok" && jitter.value > interval.value) {
        fail(errors, "trigger.jitterMs", "validation.jitter");
      }
      if (source.triggerType === "random" || typeof trigger.randomKind === "string" && trigger.randomKind !== "") {
        validateRandom(trigger, errors);
      }
      break;
    }
    case "cron": {
      const expression = text(trigger.expression);
      if (expression === "") fail(errors, "trigger.expression", "validation.required");
      else if (expression.split(/\s+/).length !== 5) fail(errors, "trigger.expression", "validation.cron");
      break;
    }
    case "event": {
      const events = lines(trigger.eventsText);
      if (events.length === 0) fail(errors, "trigger.events", "validation.events");
      else if (events.some((event) => !isValidEventName(event))) {
        fail(errors, "trigger.events", "validation.events");
      }
      break;
    }
    case "variable":
      if (!isValidVarName(text(trigger.name))) fail(errors, "trigger.name", "validation.varName");
      break;
    case "keyword": {
      const keywords = lines(trigger.keywordsText);
      if (keywords.length === 0) {
        fail(errors, "trigger.keywords", "validation.keywords");
      } else if (keywords.length > KEYWORD_MAX_COUNT) {
        fail(errors, "trigger.keywords", "validation.keywordsCount");
      } else if (keywords.some((keyword) => keyword.length > KEYWORD_MAX_LENGTH)) {
        fail(errors, "trigger.keywords", "validation.keywordLength");
      }
      if (trigger.keywordSource !== void 0 && trigger.keywordSource !== "both" && trigger.keywordSource !== "user" && trigger.keywordSource !== "assistant") {
        fail(errors, "trigger.keywordSource", "validation.keywordSource");
      }
      validateOptionalInteger(errors, trigger.cooldownTurns, "trigger.cooldownTurns", {
        min: 0,
        max: KEYWORD_MAX_COOLDOWN_TURNS
      });
      break;
    }
    case "shell":
      if (text(trigger.command) === "") fail(errors, "trigger.command", "validation.command");
      validateProbe(trigger, errors, "shell");
      break;
    case "web":
      if (text(trigger.url) === "") fail(errors, "trigger.url", "validation.required");
      else if (!isValidHttpUrl(text(trigger.url))) fail(errors, "trigger.url", "validation.url");
      validateProbe(trigger, errors, "web");
      break;
    default:
      break;
  }
  return { ok: Object.keys(errors).length === 0, errors };
}
function validateRandom(trigger, errors) {
  const kind = trigger.randomKind;
  if (kind !== "uniform" && kind !== "normal" && kind !== "exponential") {
    fail(errors, "trigger.randomKind", "validation.randomKind");
    return;
  }
  if (kind === "uniform") {
    const min = parseInteger(trigger.randomMinMs, { min: 1 });
    const max = parseInteger(trigger.randomMaxMs, { min: 1 });
    if (min.status === "empty") fail(errors, "trigger.randomMinMs", "validation.required");
    else if (min.status !== "ok") fail(errors, "trigger.randomMinMs", "validation.randomRange");
    if (max.status === "empty") fail(errors, "trigger.randomMaxMs", "validation.required");
    else if (max.status !== "ok") fail(errors, "trigger.randomMaxMs", "validation.randomRange");
    if (min.status === "ok" && max.status === "ok" && min.value > max.value) {
      fail(errors, "trigger.randomMinMs", "validation.randomRange");
    }
  } else if (kind === "normal") {
    const mean = parseInteger(trigger.randomMeanMs, { min: 1 });
    const stddev = parseInteger(trigger.randomStddevMs, { min: 0 });
    if (mean.status === "empty") fail(errors, "trigger.randomMeanMs", "validation.required");
    else if (mean.status !== "ok") fail(errors, "trigger.randomMeanMs", "validation.randomRange");
    if (stddev.status === "empty") fail(errors, "trigger.randomStddevMs", "validation.required");
    else if (stddev.status !== "ok") fail(errors, "trigger.randomStddevMs", "validation.randomRange");
  } else {
    const mean = parseInteger(trigger.randomMeanMs, { min: 1 });
    if (mean.status === "empty") fail(errors, "trigger.randomMeanMs", "validation.required");
    else if (mean.status !== "ok") fail(errors, "trigger.randomMeanMs", "validation.randomRange");
  }
}
function validateProbe(trigger, errors, type) {
  validateRequiredInteger(errors, trigger.intervalMs, "trigger.intervalMs", {
    min: MIN_TRIGGER_MS,
    max: MAX_INTERVAL_MS
  });
  validateOptionalInteger(errors, trigger.timeoutMs, "trigger.timeoutMs", { min: 1 });
  if (type === "web") {
    validateOptionalInteger(errors, trigger.maxBytes, "trigger.maxBytes", { min: 1 });
  }
  if (trigger.burstEnabled === true) {
    const interval = parseInteger(trigger.burstIntervalMs, { min: 1 });
    const window2 = parseInteger(trigger.burstWindowMs, { min: 1 });
    if (interval.status !== "empty" && interval.status !== "ok") {
      fail(errors, "trigger.burstIntervalMs", "validation.burst");
    }
    if (window2.status !== "empty" && window2.status !== "ok") {
      fail(errors, "trigger.burstWindowMs", "validation.burst");
    }
  }
}
function validateAction(action) {
  if (!isPlainObject(action)) return false;
  switch (action.kind) {
    case "sendPrompt":
      return typeof (action.prompt ?? action.template) === "string" && (action.prompt ?? action.template).trim() !== "";
    case "sendEvent":
      return typeof action.event === "string" && action.event.trim() !== "";
    case "sentEventPool": {
      if (typeof action.pool !== "string" || action.pool.trim() === "") return false;
      if (action.count === void 0 || action.count === null || action.count === "") return true;
      const parsed = parseInteger(action.count, { min: 1 });
      return parsed.status === "ok";
    }
    case "setVar":
      return isValidAssignTarget(text(action.name)) && typeof action.expression === "string" && action.expression.trim() !== "";
    case "storeKey":
      return isValidKvKey(text(action.key)) && typeof action.expression === "string" && action.expression.trim() !== "";
    case "expression":
      return typeof action.source === "string" && action.source.trim() !== "";
    default:
      return false;
  }
}
function filterSortTasks(tasks, filters = {}) {
  const list = Array.isArray(tasks) ? tasks : [];
  const types = Array.isArray(filters.types) ? filters.types : [];
  const status = STATUS_VALUES.includes(filters.status) ? filters.status : "all";
  const query = typeof filters.query === "string" ? filters.query.trim().toLowerCase() : "";
  const sort = SORT_KEYS.includes(filters.sort) ? filters.sort : "nextAt";
  const filtered = list.filter((task) => {
    if (!isPlainObject(task)) return false;
    if (types.length > 0 && !types.includes(task.triggerType)) return false;
    if (status === "available" && task.available !== true) return false;
    if (status === "paused" && task.available === true) return false;
    if (query !== "") {
      const haystack = `${typeof task.name === "string" ? task.name : ""} ${typeof task.taskId === "string" ? task.taskId : ""}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
  const decorated = filtered.map((task, index) => ({ task, index }));
  decorated.sort((left, right) => {
    const compared = compareTasks(left.task, right.task, sort);
    return compared !== 0 ? compared : left.index - right.index;
  });
  return decorated.map((entry) => entry.task);
}
function compareTasks(a, b, sort) {
  if (sort === "name") {
    const left2 = taskLabel(a).toLowerCase();
    const right2 = taskLabel(b).toLowerCase();
    if (left2 !== right2) return left2 < right2 ? -1 : 1;
    return 0;
  }
  if (sort === "type") {
    const left2 = typeof a.triggerType === "string" ? a.triggerType : "";
    const right2 = typeof b.triggerType === "string" ? b.triggerType : "";
    if (left2 !== right2) return left2 < right2 ? -1 : 1;
    return 0;
  }
  const left = typeof a.nextAt === "number" && Number.isFinite(a.nextAt) ? a.nextAt : null;
  const right = typeof b.nextAt === "number" && Number.isFinite(b.nextAt) ? b.nextAt : null;
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left - right;
}
var CONFIRM_KEYS = Object.freeze({
  "task.delete": "confirm.taskDelete",
  "task.update": "confirm.taskUpdate",
  "task.toggle": "confirm.taskToggle",
  "variable.write": "confirm.variableWrite",
  "pool.write": "confirm.poolWrite",
  "security.write": "confirm.securityWrite"
});
function confirmKeyForAction(action) {
  if (typeof action !== "string") return "confirm.generic";
  return CONFIRM_KEYS[action] ?? "confirm.generic";
}
function shortSessionId(sessionId) {
  const bare = sessionId.startsWith("session-") ? sessionId.slice("session-".length) : sessionId;
  return (bare !== "" ? bare : sessionId).slice(0, 8);
}
function confirmTarget(scope, sessionId, t, sessionLabel3 = null) {
  const translate = typeof t === "function" ? t : (key) => key;
  if (scope !== "session" || typeof sessionId !== "string" || sessionId === "") {
    return translate("confirm.targetGlobal");
  }
  const label = typeof sessionLabel3 === "string" ? sessionLabel3.trim() : "";
  if (label !== "") return translate("confirm.targetSessionLabel", { label });
  return translate("confirm.targetSession", { id: shortSessionId(sessionId) });
}
function fieldForServerMessage(message) {
  if (typeof message !== "string" || message.trim() === "") return null;
  const source = message;
  const rules = [
    [/random\.minMs/, "trigger.randomMinMs"],
    [/random\.maxMs/, "trigger.randomMaxMs"],
    [/random\.meanMs/, "trigger.randomMeanMs"],
    [/random\.stddevMs/, "trigger.randomStddevMs"],
    [/random\.kind|random 必须|random[^.]*未知/, "trigger.randomKind"],
    [/trigger\.relativeMs/, "trigger.relativeMs"],
    [/trigger\.at/, "trigger.at"],
    [/trigger\.cron|expression 必须是 5 段|cron\.expression/, "trigger.expression"],
    [/burst\.intervalMs/, "trigger.burstIntervalMs"],
    [/burst\.windowMs/, "trigger.burstWindowMs"],
    [/jitterMs/, "trigger.jitterMs"],
    [/trigger\.delayMs|after\.delayMs/, "trigger.delayMs"],
    [/timeoutMs/, "trigger.timeoutMs"],
    [/maxBytes/, "trigger.maxBytes"],
    [/intervalMs/, "trigger.intervalMs"],
    [/trigger\.command|shell\.command/, "trigger.command"],
    [/trigger\.url|web\.url/, "trigger.url"],
    [/spec\.name/, "name"],
    [/trigger\.name|variable\.name/, "trigger.name"],
    [/trigger\.events|event\.events/, "trigger.events"],
    [/spec\.events|triggerEvents/, "events"],
    [/spec\.filter|filterConfig/, "filter"],
    [/actions\[|spec\.actions/, "actions"],
    [/maxPerDay/, "maxPerDay"],
    [/maxTotal/, "maxTotal"],
    [/delayMs/, "delayMs"],
    [/trigger\.type|triggerType/, "triggerType"]
  ];
  for (const [pattern, field] of rules) {
    if (pattern.test(source)) return field;
  }
  return null;
}

// src/client/pools/model.js
var POOL_KINDS = Object.freeze(["prompt", "event"]);
var POOL_KIND_KEYS = Object.freeze({
  prompt: "pools.kind.prompt",
  event: "pools.kind.event"
});
var POOL_LIST_KEYS = Object.freeze({ prompt: "prompts", event: "events" });
var PREVIEW_COUNTS = Object.freeze([1, 3, 5]);
var PREVIEW_MAX = 20;
var ENTRY_ID_LENGTH = 8;
var POOL_I18N_KEYS = Object.freeze([.../* @__PURE__ */ new Set([
  "pools.kind.prompt",
  "pools.kind.event",
  "pools.invalidWeight",
  "pools.valueRequired",
  "confirm.poolWrite",
  "confirm.poolCreate",
  "confirm.poolDelete",
  "confirm.poolEntrySet",
  "confirm.poolEntryDelete"
])]);
function nonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}
function poolSummaries(pools, kind) {
  const listKey = POOL_LIST_KEYS[kind];
  const source = pools !== null && typeof pools === "object" ? pools[listKey] : null;
  if (!Array.isArray(source) || listKey === void 0) return [];
  const items = [];
  for (const raw of source) {
    if (raw === null || typeof raw !== "object") continue;
    if (typeof raw.name !== "string" || raw.name === "") continue;
    items.push({
      name: raw.name,
      entries: nonNegativeNumber(raw.entries),
      weightSum: nonNegativeNumber(raw.weightSum),
      revision: nonNegativeNumber(raw.revision)
    });
  }
  items.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
  return items;
}
function summarizePools(pools, kind) {
  const items = poolSummaries(pools, kind);
  let entries = 0;
  let weightSum = 0;
  for (const item of items) {
    entries += item.entries;
    weightSum += item.weightSum;
  }
  return { items, count: items.length, entries, weightSum };
}
function clampPreviewCount(count) {
  if (typeof count !== "number" || !Number.isFinite(count)) return 1;
  const value = Math.trunc(count);
  if (value < 1) return 1;
  return Math.min(PREVIEW_MAX, value);
}
function parseWeight(input) {
  const invalid = { ok: false, error: "pools.invalidWeight" };
  if (typeof input === "number") {
    return Number.isFinite(input) && input >= 0 ? { ok: true, value: input } : invalid;
  }
  if (typeof input !== "string") return invalid;
  const text4 = input.trim();
  if (text4 === "") return invalid;
  const value = Number(text4);
  return Number.isFinite(value) && value >= 0 ? { ok: true, value } : invalid;
}
function entryDraft(entry = void 0) {
  const source = entry !== null && typeof entry === "object" ? entry : {};
  const id = typeof source.id === "string" && source.id !== "" ? source.id : null;
  const value = typeof source.value === "string" ? source.value : "";
  const weight = typeof source.weight === "number" && Number.isFinite(source.weight) && source.weight >= 0 ? String(source.weight) : "1";
  return { id, value, weight };
}
function entryError(draft) {
  const source = draft !== null && typeof draft === "object" ? draft : {};
  const weight = parseWeight(source.weight);
  if (!weight.ok) return weight.error;
  const value = typeof source.value === "string" ? source.value : "";
  return value.trim() === "" ? "pools.valueRequired" : null;
}
function entrySetRequest(kind, name, draft) {
  if (entryError(draft) !== null) return null;
  const weight = parseWeight(draft.weight);
  const request = {
    kind,
    name,
    value: draft.value,
    weight: weight.value
  };
  if (typeof draft.id === "string" && draft.id !== "") request.id = draft.id;
  return request;
}
function entryLabel(value, max = 40) {
  const text4 = typeof value === "string" ? value : String(value ?? "");
  const limit = typeof max === "number" && Number.isFinite(max) && max >= 2 ? Math.trunc(max) : 2;
  if (text4.length <= limit) return text4;
  let head = text4.slice(0, limit - 1);
  const lastCode = head.charCodeAt(head.length - 1);
  if (lastCode >= 55296 && lastCode <= 56319) head = head.slice(0, -1);
  return `${head}\u2026`;
}
function shortEntryId(id) {
  return typeof id === "string" ? id.slice(0, ENTRY_ID_LENGTH) : "";
}
function poolViewRequest(kind, name) {
  return { kind, name };
}
function poolPreviewRequest(kind, name, count) {
  return { kind, name, count: clampPreviewCount(count) };
}
var POOL_CONFIRM_KEYS = Object.freeze({
  create: "confirm.poolCreate",
  delete: "confirm.poolDelete",
  entrySet: "confirm.poolEntrySet",
  entryDelete: "confirm.poolEntryDelete"
});
function poolConfirmKey(op) {
  return POOL_CONFIRM_KEYS[op] ?? "confirm.poolWrite";
}
function activePoolView(viewState, kind, name) {
  if (viewState === null || typeof viewState !== "object") return null;
  if (name === null || viewState.name !== name || viewState.kind !== kind) return null;
  return viewState.pool ?? null;
}
function poolDialogIds(uid) {
  const prefix = typeof uid === "string" && uid !== "" ? uid : "pool";
  return {
    poolName: `${prefix}-pool-name`,
    entryValue: `${prefix}-entry-value`,
    entryWeight: `${prefix}-entry-weight`
  };
}
function createPoolListState() {
  return { token: 0, status: "idle", data: null, error: null };
}
function reducePoolList(state, action) {
  if (action === null || typeof action !== "object") return state;
  if (action.type === "load") {
    return { ...state, token: action.token, status: "loading", error: null };
  }
  if (action.token !== state.token) return state;
  if (action.type === "success") {
    return { token: state.token, status: "ready", data: action.data ?? null, error: null };
  }
  if (action.type === "error") {
    return { ...state, status: "error", error: action.error ?? null };
  }
  return state;
}
function createPoolViewState() {
  return { token: 0, status: "idle", kind: null, name: null, pool: null, error: null };
}
function reducePoolView(state, action) {
  if (action === null || typeof action !== "object") return state;
  if (action.type === "open") {
    return {
      token: action.token,
      status: "loading",
      kind: action.kind,
      name: action.name,
      pool: null,
      error: null
    };
  }
  if (action.token !== state.token) return state;
  if (action.type === "success") {
    return { ...state, status: "ready", pool: action.pool ?? null, error: null };
  }
  if (action.type === "error") {
    return { ...state, status: "error", error: action.error ?? null };
  }
  return state;
}

// src/client/pools/PoolsTab.jsx
var import_jsx_runtime10 = require("react/jsx-runtime");
function PoolsTab({ remote = void 0, t }) {
  const remoteReady = hasRemoteMethod(remote, "pools");
  const confirmation = useConfirm();
  const uid = (0, import_react6.useId)();
  const ids = poolDialogIds(uid);
  const [kind, setKind] = (0, import_react6.useState)("prompt");
  const [selection, setSelection] = (0, import_react6.useState)(null);
  const [listState, setListState] = (0, import_react6.useState)(createPoolListState);
  const [viewState, setViewState] = (0, import_react6.useState)(createPoolViewState);
  const [reload, setReload] = (0, import_react6.useState)(0);
  const [notice, setNotice] = (0, import_react6.useState)(null);
  const [writeError, setWriteError] = (0, import_react6.useState)(null);
  const [busy, setBusy] = (0, import_react6.useState)(false);
  const [preview, setPreview] = (0, import_react6.useState)(null);
  const [entryModal, setEntryModal] = (0, import_react6.useState)(null);
  const [poolModal, setPoolModal] = (0, import_react6.useState)(null);
  const [poolModalError, setPoolModalError] = (0, import_react6.useState)(null);
  const [entryModalError, setEntryModalError] = (0, import_react6.useState)(null);
  const listTokenRef = (0, import_react6.useRef)(0);
  const viewTokenRef = (0, import_react6.useRef)(0);
  const previewTokenRef = (0, import_react6.useRef)(0);
  const notFoundRef = (0, import_react6.useRef)(null);
  const listSummary = summarizePools(listState.data, kind);
  const listItems = listSummary.items;
  const selectedName = selection !== null && selection.kind === kind ? selection.name : null;
  const activeName = selectedName !== null && listItems.some((pool2) => pool2.name === selectedName) ? selectedName : listItems[0]?.name ?? null;
  const activeSummary = listItems.find((pool2) => pool2.name === activeName) ?? null;
  const kindLabel = t(POOL_KIND_KEYS[kind]);
  (0, import_react6.useEffect)(() => {
    if (!remoteReady) return void 0;
    const token = listTokenRef.current + 1;
    listTokenRef.current = token;
    setListState((previous) => reducePoolList(previous, { type: "load", token }));
    let cancelled = false;
    remote.pools().then(
      (result) => {
        if (cancelled) return;
        setListState((previous) => reducePoolList(previous, { type: "success", token, data: result }));
      },
      (error) => {
        if (cancelled) return;
        setListState((previous) => reducePoolList(previous, { type: "error", token, error }));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [remote, remoteReady, reload]);
  (0, import_react6.useEffect)(() => {
    previewTokenRef.current += 1;
    setPreview(null);
    if (!remoteReady || activeName === null) return void 0;
    const token = viewTokenRef.current + 1;
    viewTokenRef.current = token;
    setViewState((previous) => reducePoolView(previous, { type: "open", token, kind, name: activeName }));
    let cancelled = false;
    remote.poolView(poolViewRequest(kind, activeName)).then(
      (result) => {
        if (cancelled) return;
        setViewState((previous) => reducePoolView(previous, { type: "success", token, pool: result }));
      },
      (error) => {
        if (cancelled) return;
        setViewState((previous) => reducePoolView(previous, { type: "error", token, error }));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [remote, remoteReady, kind, activeName, reload]);
  (0, import_react6.useEffect)(() => {
    const missing = viewState.status === "error" && viewState.kind === kind && viewState.name === activeName && normalizeRemoteError(viewState.error).code === "trigger/not-found";
    if (!missing || activeName === null) {
      notFoundRef.current = null;
      return;
    }
    if (notFoundRef.current === activeName) return;
    notFoundRef.current = activeName;
    setReload((value) => value + 1);
  }, [viewState, kind, activeName]);
  (0, import_react6.useEffect)(() => {
    if (notice === null) return void 0;
    const timer = setTimeout(() => setNotice(null), 4e3);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!remoteReady) {
    return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
      Empty,
      {
        title: t("pools.unavailableTitle"),
        description: t("pools.unavailableDescription")
      }
    );
  }
  const pool = activePoolView(viewState, kind, activeName);
  const entries = Array.isArray(pool?.entries) ? pool.entries : [];
  const entriesReady = pool !== null;
  const viewError = viewState.status === "error" && viewState.kind === kind && viewState.name === activeName ? normalizeRemoteError(viewState.error) : null;
  const listError = listState.status === "error" ? normalizeRemoteError(listState.error) : null;
  const listLoading = listState.status === "loading" || listState.status === "idle";
  const viewLoading = activeName !== null && (viewState.kind !== kind || viewState.name !== activeName || viewState.status === "loading");
  const kindButtons = POOL_KINDS.map((candidate) => ({
    key: candidate,
    label: t(POOL_KIND_KEYS[candidate])
  }));
  const hasModifiedWeights = entries.some((entry) => entry.weight === 0);
  function handleFailure(outcome, options = {}) {
    if (outcome.cancelled === true) return false;
    const setError = typeof options.setError === "function" ? options.setError : setWriteError;
    setError(outcome.error);
    if (outcome.error.code === "trigger/not-found" || outcome.error.code === "trigger/conflict") {
      setReload((value) => value + 1);
    }
    return false;
  }
  function switchKind(next) {
    if (next === kind) return;
    setKind(next);
    setSelection(null);
    setNotice(null);
    setWriteError(null);
  }
  function openPool(name) {
    setSelection({ kind, name });
    setNotice(null);
    setWriteError(null);
  }
  function beginCreatePool() {
    setPoolModal({ name: "" });
    setPoolModalError(null);
    setWriteError(null);
    setNotice(null);
  }
  function closePoolModal() {
    setPoolModal(null);
    setPoolModalError(null);
  }
  async function createPool() {
    if (poolModal === null || busy) return;
    const name = poolModal.name.trim();
    if (name === "") {
      setPoolModalError({ code: "trigger/invalid-input", message: t("pools.invalidName") });
      return;
    }
    setPoolModalError(null);
    setBusy(true);
    const outcome = await runConfirmedWrite({
      remote,
      method: "createPool",
      request: { kind, name },
      confirm: confirmation.confirm,
      confirmParams: { name, target: kindLabel, messageKey: poolConfirmKey("create") }
    });
    setBusy(false);
    if (outcome.ok === true) {
      setPoolModal(null);
      setSelection({ kind, name });
      setNotice(t("pools.created"));
      setReload((value) => value + 1);
      return;
    }
    handleFailure(outcome, { setError: setPoolModalError });
  }
  async function deletePool(target) {
    if (busy) return;
    setBusy(true);
    setWriteError(null);
    const outcome = await runConfirmedWrite({
      remote,
      method: "deletePool",
      request: { kind, name: target.name },
      confirm: confirmation.confirm,
      confirmParams: {
        name: target.name,
        target: kindLabel,
        messageKey: poolConfirmKey("delete")
      }
    });
    setBusy(false);
    if (outcome.ok === true) {
      if (selectedName === target.name) setSelection(null);
      setPreview(null);
      setNotice(t("pools.deleted"));
      setReload((value) => value + 1);
      return;
    }
    handleFailure(outcome);
  }
  function beginCreateEntry() {
    setEntryModal({ mode: "create", submitted: false, draft: entryDraft() });
    setEntryModalError(null);
    setWriteError(null);
  }
  function beginEditEntry(entry) {
    setEntryModal({ mode: "edit", submitted: false, draft: entryDraft(entry) });
    setEntryModalError(null);
    setWriteError(null);
  }
  function closeEntryModal() {
    setEntryModal(null);
    setEntryModalError(null);
  }
  function patchEntryDraft(patch) {
    setEntryModal((previous) => previous === null ? previous : { ...previous, draft: { ...previous.draft, ...patch } });
  }
  async function saveEntry() {
    if (entryModal === null || activeName === null || busy) return;
    const validation = entryError(entryModal.draft);
    if (validation !== null) {
      setEntryModal((previous) => previous === null ? previous : { ...previous, submitted: true });
      return;
    }
    const request = entrySetRequest(kind, activeName, entryModal.draft);
    if (request === null) return;
    setBusy(true);
    setWriteError(null);
    setEntryModalError(null);
    const outcome = await runConfirmedWrite({
      remote,
      method: "poolEntrySet",
      request,
      confirm: confirmation.confirm,
      confirmParams: {
        pool: activeName,
        entry: entryLabel(entryModal.draft.value),
        target: kindLabel,
        messageKey: poolConfirmKey("entrySet")
      }
    });
    setBusy(false);
    if (outcome.ok === true) {
      closeEntryModal();
      setNotice(t("pools.entrySaved"));
      setReload((value) => value + 1);
      return;
    }
    handleFailure(outcome, { setError: setEntryModalError });
  }
  async function deleteEntry(entry) {
    if (activeName === null || busy) return;
    setBusy(true);
    setWriteError(null);
    const outcome = await runConfirmedWrite({
      remote,
      method: "poolEntryDelete",
      request: { kind, name: activeName, id: entry.id },
      confirm: confirmation.confirm,
      confirmParams: {
        pool: activeName,
        entry: entryLabel(entry.value),
        target: kindLabel,
        messageKey: poolConfirmKey("entryDelete")
      }
    });
    setBusy(false);
    if (outcome.ok === true) {
      setNotice(t("pools.entryDeleted"));
      setReload((value) => value + 1);
      return;
    }
    handleFailure(outcome);
  }
  async function runPreview(count) {
    if (activeName === null) return;
    const token = previewTokenRef.current + 1;
    previewTokenRef.current = token;
    const request = poolPreviewRequest(kind, activeName, count);
    setPreview({ count: request.count, status: "loading", entries: [], error: null });
    try {
      const result = await remote.poolPreview(request);
      if (previewTokenRef.current !== token) return;
      setPreview({
        count: request.count,
        status: "ready",
        entries: Array.isArray(result?.entries) ? result.entries : [],
        error: null
      });
    } catch (error) {
      if (previewTokenRef.current !== token) return;
      setPreview({ count: request.count, status: "error", entries: [], error: normalizeRemoteError(error) });
    }
  }
  const entryColumns = [
    {
      key: "id",
      title: t("pools.col.id"),
      width: "96px",
      render: (entry) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("code", { className: "dsh-trigger-row-meta", children: shortEntryId(entry.id) })
    },
    {
      key: "value",
      title: t("pools.col.value"),
      render: (entry) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "dsh-trigger-pool-entry-value", title: entry.value, children: entryLabel(entry.value, 120) })
    },
    {
      key: "weight",
      title: t("pools.col.weight"),
      width: "90px",
      render: (entry) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: entry.weight === 0 ? "dsh-trigger-row-meta" : void 0, children: entry.weight })
    },
    {
      key: "actions",
      title: t("pools.col.actions"),
      width: "160px",
      render: (entry) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { className: "dsh-trigger-pool-entry-actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "quiet", disabled: busy, onClick: () => beginEditEntry(entry), children: t("pools.action.edit") }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
          Button,
          {
            variant: "quiet",
            className: "dsh-trigger-btn-danger",
            disabled: busy,
            onClick: () => {
              void deleteEntry(entry);
            },
            children: t("pools.action.delete")
          }
        )
      ] })
    }
  ];
  const entryValidation = entryModal === null || entryModal.submitted !== true ? null : entryError(entryModal.draft);
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "dsh-trigger-pools", children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "dsh-trigger-kind-switch", role: "group", "aria-label": t("pools.listTitle"), children: [
      kindButtons.map((candidate) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        "button",
        {
          type: "button",
          className: "dsh-trigger-kind-btn",
          "aria-pressed": candidate.key === kind,
          onClick: () => switchKind(candidate.key),
          children: candidate.label
        },
        candidate.key
      )),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "dsh-trigger-footnote", children: t("pools.count", { pools: listSummary.count, entries: listSummary.entries }) })
    ] }),
    writeError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
      ErrorBar,
      {
        error: writeError,
        label: errorLabel(t, writeError.code),
        onRetry: () => setReload((value) => value + 1),
        retryLabel: t("common.retry")
      }
    ),
    notice === null ? null : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("p", { className: "dsh-trigger-notice", role: "status", children: notice }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "dsh-trigger-pools-layout", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("aside", { className: "dsh-trigger-pools-list", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("header", { className: "dsh-trigger-pools-list-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("h3", { className: "dsh-trigger-card-title", children: t("pools.listTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "quiet", onClick: beginCreatePool, children: t("pools.newPool") })
        ] }),
        listError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
          ErrorBar,
          {
            error: listError,
            label: errorLabel(t, listError.code),
            onRetry: () => setReload((value) => value + 1),
            retryLabel: t("common.retry")
          }
        ),
        listLoading && listItems.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Loading, { label: t("pools.loading"), lines: 3 }) : listItems.length === 0 && listError === null ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
          Empty,
          {
            title: t("pools.emptyTitle"),
            description: t("pools.emptyDescription"),
            action: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "primary", onClick: beginCreatePool, children: t("pools.emptyAction") })
          }
        ) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("ul", { className: "dsh-trigger-pool-items", children: listItems.map((item) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("li", { className: "dsh-trigger-pool-item-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
            "button",
            {
              type: "button",
              className: `dsh-trigger-pool-item${item.name === activeName ? " is-active" : ""}`,
              "aria-pressed": item.name === activeName,
              onClick: () => openPool(item.name),
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "dsh-trigger-pool-item-name", children: item.name }),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { className: "dsh-trigger-pool-item-meta", children: [
                  t("pools.entryCount", { count: item.entries }),
                  " \xB7 ",
                  t("pools.weightSumLabel", { sum: item.weightSum }),
                  " \xB7 ",
                  t("pools.revisionLabel", { revision: item.revision })
                ] })
              ]
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
            Button,
            {
              variant: "quiet",
              className: "dsh-trigger-btn-danger",
              disabled: busy,
              "aria-label": `${t("pools.action.delete")}: ${item.name}`,
              onClick: () => {
                void deletePool(item);
              },
              children: t("pools.action.delete")
            }
          )
        ] }, item.name)) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("section", { className: "dsh-trigger-pools-detail", children: activeName === null ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        Empty,
        {
          title: t("pools.noSelectionTitle"),
          description: t("pools.noSelectionDescription"),
          action: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { onClick: beginCreatePool, children: t("pools.newPool") })
        }
      ) : /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(import_jsx_runtime10.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("header", { className: "dsh-trigger-pools-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "dsh-trigger-pools-title", children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("h3", { children: activeName }),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("p", { className: "dsh-trigger-footnote", children: [
              kindLabel,
              " \xB7 ",
              t("pools.revisionLabel", { revision: activeSummary?.revision ?? 0 }),
              " \xB7 ",
              t("pools.weightSumLabel", { sum: activeSummary?.weightSum ?? 0 })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "dsh-trigger-pools-head-actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "primary", disabled: busy, onClick: beginCreateEntry, children: t("pools.entryNew") }),
            PREVIEW_COUNTS.map((count) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
              Button,
              {
                variant: "quiet",
                disabled: busy,
                onClick: () => {
                  void runPreview(count);
                },
                children: t("pools.previewCount", { count })
              },
              count
            ))
          ] })
        ] }),
        viewError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
          ErrorBar,
          {
            error: viewError,
            label: errorLabel(t, viewError.code),
            onRetry: () => setReload((value) => value + 1),
            retryLabel: t("common.retry")
          }
        ),
        viewError?.code === "trigger/not-found" ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("p", { className: "dsh-trigger-notice", role: "status", children: t("pools.notFound") }) : null,
        viewLoading && !entriesReady ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Loading, { label: t("pools.loading"), lines: 4 }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "dsh-trigger-table-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
          Table,
          {
            columns: entryColumns,
            rows: entries,
            rowKey: (entry, index) => `${entry.id ?? index}`,
            empty: viewError === null ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Empty, { title: t("pools.entriesEmpty"), description: t("pools.entryWeightHint") }) : null
          }
        ) }),
        hasModifiedWeights && entries.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("p", { className: "dsh-trigger-footnote", children: t("pools.entryWeightHint") }) : null,
        preview === null ? null : /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("section", { className: "dsh-trigger-preview", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("header", { className: "dsh-trigger-preview-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("h4", { children: t("pools.previewTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "dsh-trigger-footnote", children: t("pools.previewCount", { count: preview.count }) }),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "quiet", onClick: () => setPreview(null), children: t("common.close") })
          ] }),
          preview.status === "loading" ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Loading, { label: t("pools.previewLoading"), lines: 2 }) : preview.status === "error" ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
            ErrorBar,
            {
              error: preview.error,
              label: errorLabel(t, preview.error?.code),
              onRetry: () => {
                void runPreview(preview.count);
              },
              retryLabel: t("common.retry")
            }
          ) : preview.entries.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("p", { className: "dsh-trigger-footnote", children: t("pools.previewEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("ol", { className: "dsh-trigger-preview-list", children: preview.entries.map((entry, index) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("li", { className: "dsh-trigger-preview-item", children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "dsh-trigger-preview-value", children: entryLabel(entry.value, 160) }),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "dsh-trigger-row-meta", children: `w=${entry.weight}` })
          ] }, `${entry.id}:${index}`)) }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("p", { className: "dsh-trigger-footnote", children: t("pools.previewHint") })
        ] })
      ] }) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
      Dialog,
      {
        open: poolModal !== null,
        title: t("pools.newPoolTitle", { target: kindLabel }),
        onClose: closePoolModal,
        closeLabel: t("common.close"),
        footer: /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(import_jsx_runtime10.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { onClick: closePoolModal, children: t("pools.action.cancel") }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "primary", disabled: busy, onClick: () => {
            void createPool();
          }, children: t("pools.action.create") })
        ] }),
        children: [
          poolModalError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(ErrorBar, { error: poolModalError, label: errorLabel(t, poolModalError.code) }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Field, { label: t("pools.name"), htmlFor: ids.poolName, children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
            Input,
            {
              id: ids.poolName,
              autoFocus: true,
              value: poolModal?.name ?? "",
              placeholder: t("pools.namePlaceholder"),
              onChange: (event) => setPoolModal({ name: event.target.value }),
              onKeyDown: (event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void createPool();
                }
              }
            }
          ) })
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
      Dialog,
      {
        open: entryModal !== null,
        title: entryModal?.mode === "edit" ? t("pools.entryEditTitle") : t("pools.entryNewTitle"),
        onClose: closeEntryModal,
        closeLabel: t("common.close"),
        className: "dsh-trigger-dialog-pool-entry",
        initialFocusSelector: "textarea",
        footer: /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(import_jsx_runtime10.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { onClick: closeEntryModal, children: t("pools.action.cancel") }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "primary", disabled: busy, onClick: () => {
            void saveEntry();
          }, children: t("pools.action.save") })
        ] }),
        children: [
          entryModalError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(ErrorBar, { error: entryModalError, label: errorLabel(t, entryModalError.code) }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
            Field,
            {
              label: t("pools.entryValue"),
              htmlFor: ids.entryValue,
              error: entryValidation === "pools.valueRequired" ? t("pools.valueRequired") : void 0,
              children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                Textarea,
                {
                  id: ids.entryValue,
                  rows: 4,
                  value: entryModal?.draft.value ?? "",
                  placeholder: t("pools.entryValuePlaceholder"),
                  onChange: (event) => patchEntryDraft({ value: event.target.value })
                }
              )
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
            Field,
            {
              label: t("pools.entryWeight"),
              htmlFor: ids.entryWeight,
              hint: t("pools.entryWeightHint"),
              error: entryValidation === "pools.invalidWeight" ? t("pools.invalidWeight") : void 0,
              children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                NumberInput,
                {
                  id: ids.entryWeight,
                  step: "any",
                  min: "0",
                  value: entryModal?.draft.weight ?? "1",
                  onChange: (event) => patchEntryDraft({ weight: event.target.value })
                }
              )
            }
          )
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
      ConfirmDialog,
      {
        open: confirmation.pending !== null,
        title: t("confirm.title"),
        message: t(
          confirmation.pending?.params?.messageKey ?? confirmKeyForAction(confirmation.pending?.action),
          confirmation.pending?.params ?? {}
        ),
        confirmLabel: t("confirm.confirm"),
        cancelLabel: t("confirm.cancel"),
        closeLabel: t("common.close"),
        onConfirm: () => confirmation.resolve(true),
        onCancel: () => confirmation.resolve(false),
        tone: "danger"
      }
    )
  ] });
}

// src/client/records/RecordsTab.jsx
var import_react7 = require("react");

// src/client/records/model.js
var HISTORY_PAGE_SIZE = 50;
var RUN_RESULTS = Object.freeze(["executed", "skipped", "delayed", "error"]);
var TIME_RANGES = Object.freeze(["today", "last7Days", "all", "custom"]);
var TIME_RANGE_KEYS = Object.freeze({
  today: "records.filter.today",
  last7Days: "records.filter.last7Days",
  all: "records.filter.allTime",
  custom: "records.filter.custom"
});
var RECORD_SOURCES = Object.freeze(["all", "real", "simulated"]);
var RECORD_SOURCE_KEYS = Object.freeze({
  all: "records.filter.allSources",
  real: "records.filter.realOnly",
  simulated: "records.filter.simulatedOnly"
});
var SKIP_REASONS = Object.freeze(["filter", "limit-daily", "limit-total", "unavailable"]);
var DEFAULT_RECORD_FILTERS = Object.freeze({
  taskId: "",
  result: "all",
  source: "all",
  range: "all",
  fromDate: "",
  toDate: ""
});
var SUMMARY_TEXT_LIMIT = 80;
var DASH4 = "\u2014";
var ELLIPSIS = "\u2026";
function isPlainObject2(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "";
}
function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function truncateText(value, max = SUMMARY_TEXT_LIMIT) {
  if (typeof value !== "string") return "";
  const limit = typeof max === "number" && max >= 2 ? Math.trunc(max) : 2;
  if (value.length <= limit) return value;
  let head = value.slice(0, limit - 1);
  const lastCode = head.charCodeAt(head.length - 1);
  if (lastCode >= 55296 && lastCode <= 56319) head = head.slice(0, -1);
  return `${head}${ELLIPSIS}`;
}
function readScope(scope) {
  const source = isPlainObject2(scope) ? scope : {};
  const kind = source.kind ?? source.scope;
  if (kind === "session") {
    return isNonEmptyString(source.sessionId) ? { kind: "session", sessionId: source.sessionId } : { kind: "invalid" };
  }
  return { kind: "global", sessionId: null };
}
function parseDateBoundary(value, endOfDay) {
  if (!isNonEmptyString(value)) return { empty: true };
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (match === null) return { error: "history.invalidDate" };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = endOfDay ? new Date(year, month - 1, day, 23, 59, 59, 999) : new Date(year, month - 1, day, 0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return { error: "history.invalidDate" };
  }
  return { value: date.getTime() };
}
function readNow(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : Date.now();
}
function buildHistoryQuery(filters, scope, offset = 0, now = Date.now()) {
  const normalizedScope = readScope(scope);
  if (normalizedScope.kind === "invalid") {
    return { ok: false, error: "history.scopeMissing" };
  }
  const source = isPlainObject2(filters) ? filters : {};
  const range = typeof source.range === "string" ? source.range : "all";
  const reference = readNow(now);
  const request = { scope: normalizedScope.kind };
  if (normalizedScope.kind === "session") request.sessionId = normalizedScope.sessionId;
  if (isNonEmptyString(source.taskId)) request.taskId = source.taskId.trim();
  if (typeof source.result === "string" && RUN_RESULTS.includes(source.result)) {
    request.result = source.result;
  }
  if (source.source === "simulated") request.simulated = true;
  else if (source.source === "real") request.simulated = false;
  if (range === "today" || range === "last7Days") {
    const today = new Date(reference);
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const days = range === "today" ? 0 : 6;
    const from = new Date(start.getFullYear(), start.getMonth(), start.getDate() - days);
    request.from = from.getTime();
    request.to = reference;
  } else if (range === "custom") {
    const from = parseDateBoundary(source.fromDate, false);
    if ("error" in from) return { ok: false, error: from.error };
    const to = parseDateBoundary(source.toDate, true);
    if ("error" in to) return { ok: false, error: to.error };
    if ("value" in from && "value" in to && from.value > to.value) {
      return { ok: false, error: "history.invalidRange" };
    }
    if ("value" in from) request.from = from.value;
    if ("value" in to) request.to = to.value;
  }
  request.limit = HISTORY_PAGE_SIZE;
  request.offset = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
  return { ok: true, request };
}
function recordIsSimulated(record) {
  const source = isPlainObject2(record) ? record : {};
  if (source.simulated === true) return true;
  const detail = isPlainObject2(source.detail) ? source.detail : {};
  return detail.simulated === true;
}
function listParams(values) {
  const names = values.map((value) => String(value));
  return { count: names.length, names: truncateText(names.join(", ")) };
}
function recordSummary(record) {
  const source = isPlainObject2(record) ? record : {};
  const detail = isPlainObject2(source.detail) ? source.detail : {};
  const result = typeof source.result === "string" ? source.result : "";
  if (result === "executed") {
    const events = Array.isArray(detail.events) ? detail.events.filter((value) => isNonEmptyString(value)) : [];
    if (events.length > 0) {
      return { key: "records.summary.events", params: listParams(events) };
    }
    const changes = Array.isArray(detail.changes) ? detail.changes.filter((value) => isNonEmptyString(value)) : [];
    if (changes.length > 0) {
      return { key: "records.summary.changes", params: listParams(changes) };
    }
    const prompts = finiteNumber(detail.prompts);
    if (prompts !== null) {
      const previews = Array.isArray(detail.promptPreviews) ? detail.promptPreviews.filter((value) => isNonEmptyString(value)) : [];
      if (previews.length > 0) {
        return {
          key: "records.summary.promptsPreview",
          params: { count: prompts, preview: truncateText(previews[0]) }
        };
      }
      return { key: "records.summary.prompts", params: { count: prompts } };
    }
    return { key: "records.summary.executed", params: {} };
  }
  if (result === "skipped") {
    const reason = isNonEmptyString(detail.reason) ? detail.reason.trim() : "";
    if (reason === "") return { key: "records.summary.skipped", params: {} };
    if (SKIP_REASONS.includes(reason)) {
      return { key: `records.reason.${reason}`, params: {} };
    }
    return {
      key: "records.summary.skippedReason",
      params: { reason: truncateText(reason) }
    };
  }
  if (result === "delayed") {
    const delayMs = finiteNumber(detail.delayMs);
    if (delayMs === null) return { key: "records.summary.delayedMissing", params: {} };
    return {
      key: "records.summary.delayed",
      params: { duration: formatDuration(delayMs) }
    };
  }
  if (result === "error") {
    const error = isPlainObject2(detail.error) ? detail.error : {};
    const code = isNonEmptyString(error.code) ? error.code.trim() : "";
    const message = isNonEmptyString(error.message) ? error.message.trim() : "";
    if (code !== "" && message !== "") {
      return {
        key: "records.summary.error",
        params: { code, message: truncateText(message) }
      };
    }
    if (code !== "") return { key: "records.summary.errorCode", params: { code } };
    return { key: "records.summary.errorUnknown", params: {} };
  }
  return {
    key: "records.summary.unknown",
    params: { result: result === "" ? DASH4 : result }
  };
}
function resultMeta(result) {
  if (result === "executed") return { labelKey: "result.executed", tone: "success" };
  if (result === "skipped") return { labelKey: "result.skipped", tone: "muted" };
  if (result === "delayed") return { labelKey: "result.delayed", tone: "accent" };
  if (result === "error") return { labelKey: "result.error", tone: "danger" };
  return { labelKey: "result.unknown", tone: "muted" };
}
function basicRows(record) {
  const source = isPlainObject2(record) ? record : {};
  const detail = isPlainObject2(source.detail) ? source.detail : {};
  const rows = [];
  rows.push({
    key: "recordSource",
    labelKey: "records.detail.recordSource",
    value: recordIsSimulated(source) ? "simulated" : "real",
    kind: "source"
  });
  if (isNonEmptyString(detail.taskName)) {
    rows.push({
      key: "taskName",
      labelKey: "records.detail.taskName",
      value: detail.taskName.trim(),
      kind: "text"
    });
  }
  const round = finiteNumber(detail.round);
  if (round !== null) {
    rows.push({ key: "round", labelKey: "records.detail.round", value: round, kind: "count" });
  }
  if (isNonEmptyString(detail.reason)) {
    rows.push({
      key: "reason",
      labelKey: "records.detail.reason",
      value: detail.reason.trim(),
      kind: "reason"
    });
  }
  const delayMs = finiteNumber(detail.delayMs);
  if (delayMs !== null) {
    rows.push({
      key: "delayMs",
      labelKey: "records.detail.delayMs",
      value: delayMs,
      kind: "duration"
    });
  }
  const simulationId = isNonEmptyString(detail.simulationId) ? detail.simulationId.trim() : "";
  if (simulationId !== "") {
    rows.push({
      key: "simulationId",
      labelKey: "records.detail.simulationId",
      value: simulationId,
      kind: "text"
    });
  }
  const simulationAt = finiteNumber(detail.simulationAt);
  if (simulationAt !== null) {
    rows.push({
      key: "simulationAt",
      labelKey: "records.detail.simulationAt",
      value: simulationAt,
      kind: "time"
    });
  }
  return rows;
}
function detailRows(record) {
  const source = isPlainObject2(record) ? record : {};
  const detail = isPlainObject2(source.detail) ? source.detail : {};
  const groups = [];
  const trigger = isPlainObject2(detail.trigger) ? detail.trigger : null;
  if (trigger !== null) {
    const rows = [];
    if (isNonEmptyString(detail.triggerType)) {
      rows.push({
        key: "triggerType",
        labelKey: "records.detail.triggerType",
        value: detail.triggerType.trim(),
        kind: "text"
      });
    }
    if (isNonEmptyString(trigger.kind)) {
      rows.push({ key: "kind", labelKey: "records.detail.source", value: trigger.kind, kind: "text" });
    }
    if (isNonEmptyString(trigger.taskId)) {
      rows.push({ key: "taskId", labelKey: "records.detail.taskId", value: trigger.taskId, kind: "text" });
    }
    if (isNonEmptyString(trigger.eventName)) {
      rows.push({
        key: "eventName",
        labelKey: "records.detail.eventName",
        value: trigger.eventName,
        kind: "text"
      });
    }
    const triggerTime = finiteNumber(trigger.triggerUtcTime);
    if (triggerTime !== null) {
      rows.push({
        key: "triggerUtcTime",
        labelKey: "records.detail.triggerUtcTime",
        value: triggerTime,
        kind: "time"
      });
    }
    if (typeof trigger.isDelayWake === "boolean") {
      rows.push({
        key: "isDelayWake",
        labelKey: "records.detail.isDelayWake",
        value: trigger.isDelayWake,
        kind: "boolean"
      });
    }
    if (rows.length > 0) {
      groups.push({ key: "trigger", labelKey: "records.detail.trigger", rows });
    }
  }
  function pushList(key, labelKey) {
    const raw = detail[key];
    if (!Array.isArray(raw)) return;
    const values = raw.filter((value) => isNonEmptyString(value));
    if (values.length === 0) return;
    groups.push({
      key,
      labelKey,
      rows: [{ key, labelKey, value: values, kind: "list" }]
    });
  }
  pushList("events", "records.detail.events");
  pushList("changes", "records.detail.changes");
  const prompts = finiteNumber(detail.prompts);
  if (prompts !== null) {
    const rows = [{ key: "prompts", labelKey: "records.detail.prompts", value: prompts, kind: "count" }];
    const previews = Array.isArray(detail.promptPreviews) ? detail.promptPreviews.filter((value) => isNonEmptyString(value)) : [];
    if (previews.length > 0) {
      rows.push({
        key: "promptPreviews",
        labelKey: "records.detail.promptPreviews",
        value: previews,
        kind: "list"
      });
    }
    groups.push({ key: "prompts", labelKey: "records.detail.prompts", rows });
  }
  const error = isPlainObject2(detail.error) ? detail.error : null;
  if (error !== null) {
    const rows = [];
    if (isNonEmptyString(error.code)) {
      rows.push({
        key: "code",
        labelKey: "records.detail.errorCode",
        value: error.code,
        kind: "text"
      });
    }
    if (isNonEmptyString(error.message)) {
      rows.push({
        key: "message",
        labelKey: "records.detail.errorMessage",
        value: error.message,
        kind: "text"
      });
    }
    if (rows.length > 0) {
      groups.push({ key: "error", labelKey: "records.detail.error", rows });
    }
  }
  return groups;
}
function recordTaskTarget(record, task, scope) {
  const taskId = isPlainObject2(record) && isNonEmptyString(record.taskId) ? record.taskId : isPlainObject2(task) && isNonEmptyString(task.taskId) ? task.taskId : "";
  if (isPlainObject2(task)) {
    if (isNonEmptyString(task.sessionId)) {
      return { scope: "session", sessionId: task.sessionId, taskId };
    }
    return { scope: "global", sessionId: null, taskId };
  }
  const normalized = readScope(scope);
  if (normalized.kind === "session") {
    return { scope: "session", sessionId: normalized.sessionId, taskId };
  }
  return { scope: "global", sessionId: null, taskId };
}
function sortValue(value) {
  if (Array.isArray(value)) return value.map((item) => sortValue(item));
  if (isPlainObject2(value)) {
    const sorted = {};
    for (const key of Object.keys(value).sort()) sorted[key] = sortValue(value[key]);
    return sorted;
  }
  return value;
}
function formatDetailJson(detail) {
  if (!isPlainObject2(detail)) return "{}";
  try {
    return JSON.stringify(sortValue(detail), null, 2);
  } catch {
    return "{}";
  }
}
function createHistoryGeneration(filters, scope, now = Date.now()) {
  const captured = readNow(now);
  const built = buildHistoryQuery(filters, scope, 0, captured);
  if (!built.ok) {
    return Object.freeze({ ok: false, error: built.error, now: captured, request: null });
  }
  return Object.freeze({
    ok: true,
    error: null,
    now: captured,
    request: Object.freeze({ ...built.request })
  });
}
function nextPage(generation, offset = 0) {
  if (!isPlainObject2(generation) || generation.ok !== true || !isPlainObject2(generation.request)) {
    return {
      ok: false,
      error: isNonEmptyString(generation?.error) ? generation.error : "history.scopeMissing"
    };
  }
  const safeOffset = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
  return { ok: true, request: { ...generation.request, offset: safeOffset } };
}
function canApplyHistoryPage(source, active, offset, loaded) {
  if (!isPlainObject2(source) || !isPlainObject2(active) || source !== active) return false;
  if (!Number.isSafeInteger(offset) || offset < 0) return false;
  if (!Number.isSafeInteger(loaded) || loaded < 0) return false;
  return offset === loaded;
}
function createHistoryState() {
  return { records: [], offset: 0, hasMore: false };
}
function reduceHistory(state, action) {
  const original = isPlainObject2(state) ? state : null;
  const previous = isPlainObject2(state) ? {
    records: Array.isArray(state.records) ? state.records : [],
    offset: Number.isSafeInteger(state.offset) && state.offset >= 0 ? state.offset : 0,
    hasMore: state.hasMore === true
  } : createHistoryState();
  const type = action?.type;
  if (type === "reset") return createHistoryState();
  if (type === "replace") {
    const records = Array.isArray(action.page?.records) ? action.page.records : [];
    return {
      records,
      offset: records.length,
      hasMore: action.page?.hasMore === true
    };
  }
  if (type === "append") {
    if (previous.hasMore !== true) return original ?? previous;
    const incoming = Array.isArray(action.page?.records) ? action.page.records : [];
    const records = incoming.length === 0 ? previous.records : [...previous.records, ...incoming];
    return {
      records,
      offset: previous.offset + incoming.length,
      hasMore: action.page?.hasMore === true
    };
  }
  return original ?? previous;
}
function hasActiveFilters(filters) {
  const source = isPlainObject2(filters) ? filters : {};
  if (isNonEmptyString(source.taskId)) return true;
  if (typeof source.result === "string" && source.result !== "" && source.result !== "all") return true;
  if (typeof source.source === "string" && source.source !== "" && source.source !== "all") return true;
  if (typeof source.range === "string" && source.range !== "all" && source.range !== "") return true;
  return false;
}
var RECORD_I18N_KEYS = Object.freeze([.../* @__PURE__ */ new Set([
  // Toolbar, table, detail dialog and placeholder copy rendered by RecordsTab.
  "records.filter.task",
  "records.filter.allTasks",
  "records.filter.result",
  "records.filter.source",
  "records.filter.time",
  "records.filter.fromDate",
  "records.filter.toDate",
  "records.filter.clear",
  "records.col.time",
  "records.col.task",
  "records.col.result",
  "records.col.summary",
  "records.detailTitle",
  "records.copyJson",
  "records.copied",
  "records.copyFailed",
  "records.openTask",
  "records.unavailableTitle",
  "records.unavailableDescription",
  // Record-source filter labels (`RECORD_SOURCE_KEYS`) and row badge.
  ...Object.values(RECORD_SOURCE_KEYS),
  "records.badge.simulated",
  "records.detail.recordSource",
  "records.source.real",
  "records.source.simulated",
  "records.detail.simulationId",
  "records.detail.simulationAt",
  // Time-range labels (`TIME_RANGE_KEYS`).
  ...Object.values(TIME_RANGE_KEYS),
  // Result chip labels (`resultMeta`) plus the "all" option.
  "result.all",
  ...RUN_RESULTS.map((result) => `result.${result}`),
  "result.unknown",
  // One-line row summaries (`recordSummary`).
  "records.summary.events",
  "records.summary.changes",
  "records.summary.prompts",
  "records.summary.promptsPreview",
  "records.summary.executed",
  "records.summary.skipped",
  "records.summary.skippedReason",
  "records.summary.delayed",
  "records.summary.delayedMissing",
  "records.summary.error",
  "records.summary.errorCode",
  "records.summary.errorUnknown",
  "records.summary.unknown",
  // Skip reasons (`recordSummary` + `basicRows` reason rows).
  ...SKIP_REASONS.map((reason) => `records.reason.${reason}`),
  // Grouped detail rows (`basicRows`/`detailRows`).
  "records.detail.round",
  "records.detail.reason",
  "records.detail.delayMs",
  "records.detail.trigger",
  "records.detail.triggerType",
  "records.detail.source",
  "records.detail.taskName",
  "records.detail.kind",
  "records.detail.taskId",
  "records.detail.eventName",
  "records.detail.triggerUtcTime",
  "records.detail.isDelayWake",
  "records.detail.events",
  "records.detail.changes",
  "records.detail.prompts",
  "records.detail.promptPreviews",
  "records.detail.error",
  "records.detail.errorCode",
  "records.detail.errorMessage",
  "records.detail.json",
  // Loading/empty/error/refresh copy and query-validation keys.
  "history.loading",
  "history.loadMore",
  "history.loadingMore",
  "history.loaded",
  "history.hasMore",
  "history.newRecords",
  "history.taskMissing",
  "history.taskDeleted",
  "history.invalidRange",
  "history.invalidDate",
  "history.scopeMissing",
  "history.emptyTitle",
  "history.emptyDescription",
  "history.emptyFilteredTitle",
  "history.emptyFilteredDescription",
  // Boolean values in detail rows.
  "common.yes",
  "common.no"
])]);

// src/client/records/RecordsTab.jsx
var import_jsx_runtime11 = require("react/jsx-runtime");
function detailValue(row, t, locale) {
  if (row.kind === "time") return formatDateTime(row.value, locale);
  if (row.kind === "duration") return formatDuration(row.value);
  if (row.kind === "boolean") return t(row.value === true ? "common.yes" : "common.no");
  if (row.kind === "source") return t(`records.source.${row.value}`);
  if (row.kind === "reason") {
    const key = `records.reason.${row.value}`;
    const text4 = t(key);
    return text4 === key ? row.value : text4;
  }
  if (row.kind === "list") {
    return /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-records-list", children: row.value.map((value, index) => /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Chip, { tone: "muted", children: value }, `${value}:${index}`)) });
  }
  return String(row.value);
}
function RecordsTab({
  remote = void 0,
  snapshot = void 0,
  t,
  locale,
  sessionId = null,
  openTaskDetail = void 0,
  initialTaskId = null
}) {
  const now = useNow(3e4);
  const remoteReady = hasRemoteMethod(remote, "history");
  const scope = snapshot?.scope === "session" ? "session" : "global";
  const scopeSessionId = scope === "session" ? snapshot?.sessionId ?? sessionId ?? null : null;
  const scopeInfo = scope === "session" && typeof scopeSessionId === "string" && scopeSessionId !== "" ? { kind: "session", sessionId: scopeSessionId } : { kind: "global", sessionId: null };
  const scopeKey = `${scopeInfo.kind}:${scopeInfo.sessionId ?? ""}`;
  const revision = typeof snapshot?.revision === "number" ? snapshot.revision : 0;
  const [filterState, setFilterState] = (0, import_react7.useState)(() => ({
    scopeKey,
    values: {
      ...DEFAULT_RECORD_FILTERS,
      ...typeof initialTaskId === "string" && initialTaskId !== "" ? { taskId: initialTaskId } : {}
    }
  }));
  const filters = filterState.scopeKey === scopeKey ? filterState.values : { ...filterState.values, taskId: "" };
  const appliedInitialTaskRef = (0, import_react7.useRef)(null);
  (0, import_react7.useEffect)(() => {
    if (typeof initialTaskId !== "string" || initialTaskId === "") return;
    if (appliedInitialTaskRef.current === initialTaskId) return;
    appliedInitialTaskRef.current = initialTaskId;
    setFilterState((previous) => ({
      scopeKey,
      values: {
        ...previous.scopeKey === scopeKey ? previous.values : DEFAULT_RECORD_FILTERS,
        taskId: initialTaskId
      }
    }));
  }, [initialTaskId, scopeKey]);
  const [page, setPage] = (0, import_react7.useState)(createHistoryState);
  const [firstPage, setFirstPage] = (0, import_react7.useState)({ token: null, status: "idle", error: null });
  const [retryToken, setRetryToken] = (0, import_react7.useState)(0);
  const [loadMoreError, setLoadMoreError] = (0, import_react7.useState)(null);
  const [loadingMore, setLoadingMore] = (0, import_react7.useState)(false);
  const [notice, setNotice] = (0, import_react7.useState)(null);
  const [selected, setSelected] = (0, import_react7.useState)(null);
  const busyMore = (0, import_react7.useRef)(null);
  const pageRef = (0, import_react7.useRef)(page);
  pageRef.current = page;
  const revisionRef = (0, import_react7.useRef)(null);
  const previousScopeRef = (0, import_react7.useRef)(scopeKey);
  const catalogRequest = (0, import_react7.useMemo)(
    () => scopeInfo.kind === "session" ? { scope: "session", sessionId: scopeInfo.sessionId, includeGlobal: false } : { scope: "global" },
    [scopeInfo.kind, scopeInfo.sessionId]
  );
  const catalogState = useAsync(
    async () => {
      if (!hasRemoteMethod(remote, "catalog")) return null;
      return { key: scopeKey, value: await remote.catalog(catalogRequest) };
    },
    [remote, catalogRequest, scopeKey, revision],
    { initial: null }
  );
  const todayKey = new Date(now).toDateString();
  const filterKey = `${scopeKey}|${filters.taskId}|${filters.result}|${filters.range}|${filters.fromDate}|${filters.toDate}`;
  const generation = (0, import_react7.useMemo)(
    () => createHistoryGeneration(filters, scopeInfo, Date.now()),
    // `filterKey` covers every filter field and the scope; the day key rolls a
    // relative window over at local midnight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterKey, revision, retryToken, todayKey]
  );
  const generationRef = (0, import_react7.useRef)(generation);
  generationRef.current = generation;
  (0, import_react7.useEffect)(() => {
    if (previousScopeRef.current === scopeKey) return;
    previousScopeRef.current = scopeKey;
    setFilterState((previous) => ({
      scopeKey,
      values: { ...previous.values, taskId: "" }
    }));
  }, [scopeKey]);
  (0, import_react7.useEffect)(() => {
    if (!remoteReady) return void 0;
    busyMore.current = null;
    setPage(createHistoryState());
    setLoadMoreError(null);
    setLoadingMore(false);
    if (!generation.ok) {
      setFirstPage({ token: generation, status: "invalid", error: null });
      return void 0;
    }
    setFirstPage({ token: generation, status: "loading", error: null });
    let cancelled = false;
    remote.history(generation.request).then(
      (result) => {
        if (cancelled || !canApplyHistoryPage(generation, generationRef.current, 0, 0)) return;
        setPage((previous) => reduceHistory(previous, { type: "replace", page: result }));
        setFirstPage({ token: generation, status: "ready", error: null });
      },
      (error) => {
        if (cancelled || !canApplyHistoryPage(generation, generationRef.current, 0, 0)) return;
        setFirstPage({ token: generation, status: "error", error });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [generation, remote, remoteReady]);
  (0, import_react7.useEffect)(() => {
    if (revisionRef.current === null) {
      revisionRef.current = revision;
      return;
    }
    if (revisionRef.current === revision) return;
    revisionRef.current = revision;
    if (pageRef.current.records.length > 0) setNotice(t("history.newRecords"));
  }, [revision, t]);
  (0, import_react7.useEffect)(() => {
    if (notice === null) return void 0;
    const timer = setTimeout(() => setNotice(null), 4e3);
    return () => clearTimeout(timer);
  }, [notice]);
  const catalog = catalogState.data !== null && catalogState.data?.key === scopeKey ? catalogState.data.value : null;
  const catalogItems = (0, import_react7.useMemo)(() => {
    const items = Array.isArray(catalog?.items) ? catalog.items : [];
    if (scopeInfo.kind !== "session") return items;
    return items.filter((item) => item?.sessionId === scopeInfo.sessionId);
  }, [catalog, scopeInfo.kind, scopeInfo.sessionId]);
  const taskById = (0, import_react7.useMemo)(
    () => new Map(catalogItems.map((item) => [item.taskId, item])),
    [catalogItems]
  );
  if (!remoteReady) {
    return /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
      Empty,
      {
        title: t("records.unavailableTitle"),
        description: t("records.unavailableDescription")
      }
    );
  }
  const firstPageCurrent = firstPage.token === generation;
  const validPage = generation.ok && firstPageCurrent && firstPage.status === "ready";
  const records = validPage ? page.records : [];
  const hasMore = validPage && page.hasMore === true;
  const firstPageError = generation.ok && firstPageCurrent && firstPage.status === "error";
  const loading = generation.ok && (!firstPageCurrent || firstPage.status === "loading");
  const queryError = firstPageError ? normalizeRemoteError(firstPage.error) : null;
  const catalogError = catalogState.status === "error" ? normalizeRemoteError(catalogState.error) : null;
  const activeFilters = hasActiveFilters(filters);
  function openRecord(record) {
    setNotice(null);
    setSelected(record);
  }
  function openRecordTask(record, task) {
    if (typeof openTaskDetail !== "function") return false;
    if (catalog !== null && task === null) {
      setNotice(t("history.taskMissing"));
      return false;
    }
    const target = recordTaskTarget(record, task, scopeInfo);
    const failure = openFailureKey(openTaskDetail(target));
    if (failure !== null) {
      setNotice(t(failure));
      return false;
    }
    return true;
  }
  function openSelectedTask() {
    if (selected === null) return;
    const task = taskById.get(selected.taskId) ?? null;
    if (openRecordTask(selected, task)) setSelected(null);
  }
  async function loadMore() {
    if (!generation.ok || !validPage || busyMore.current === generation || page.hasMore !== true) {
      return;
    }
    const source = generation;
    const offset = page.offset;
    const query = nextPage(source, offset);
    if (!query.ok) {
      setLoadMoreError({ code: query.error, message: "" });
      return;
    }
    busyMore.current = source;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const result = await remote.history(query.request);
      setPage((previous) => canApplyHistoryPage(source, generationRef.current, offset, previous.offset) ? reduceHistory(previous, { type: "append", page: result }) : previous);
    } catch (error) {
      if (source === generationRef.current) setLoadMoreError(normalizeRemoteError(error));
    } finally {
      if (busyMore.current === source) {
        busyMore.current = null;
        setLoadingMore(false);
      }
    }
  }
  async function copyDetail() {
    const text4 = formatDetailJson(selected?.detail);
    try {
      const clipboard = typeof navigator === "undefined" ? null : navigator.clipboard;
      if (clipboard === null || typeof clipboard.writeText !== "function") {
        throw new Error("clipboard unavailable");
      }
      await clipboard.writeText(text4);
      setNotice(t("records.copied"));
    } catch {
      setNotice(t("records.copyFailed"));
    }
  }
  function patchFilters(patch) {
    setFilterState((previous) => {
      const base = previous.scopeKey === scopeKey ? previous.values : { ...previous.values, taskId: "" };
      return { scopeKey, values: { ...base, ...patch } };
    });
  }
  function clearFilters() {
    setFilterState({ scopeKey, values: { ...DEFAULT_RECORD_FILTERS } });
  }
  function retryFirstPage() {
    setRetryToken((value) => value + 1);
  }
  const sortedTasks = [...catalogItems].sort(
    (left, right) => taskLabel(left).localeCompare(taskLabel(right), locale)
  );
  const taskOptions = [{ value: "", label: t("records.filter.allTasks") }];
  if (filters.taskId !== "" && !sortedTasks.some((task) => task.taskId === filters.taskId)) {
    taskOptions.push({
      value: filters.taskId,
      label: t("records.filter.unknownTask", { id: filters.taskId.slice(0, 8) })
    });
  }
  for (const task of sortedTasks) {
    taskOptions.push({ value: task.taskId, label: taskLabel(task) });
  }
  const resultOptions = [
    { value: "all", label: t("result.all") },
    ...RUN_RESULTS.map((value) => ({ value, label: t(resultMeta(value).labelKey) }))
  ];
  const sourceOptions = RECORD_SOURCES.map((value) => ({
    value,
    label: t(RECORD_SOURCE_KEYS[value])
  }));
  const timeOptions = TIME_RANGES.map((value) => ({
    value,
    label: t(TIME_RANGE_KEYS[value])
  }));
  const columns = [
    {
      key: "time",
      title: t("records.col.time"),
      width: "150px",
      render: (record) => /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "dsh-trigger-records-time", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { children: formatDateTime(record.time, locale) }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-footnote", children: formatRelative(record.time, now, t) })
      ] })
    },
    {
      key: "task",
      title: t("records.col.task"),
      render: (record) => {
        const task = taskById.get(record.taskId) ?? null;
        const detail = record.detail !== null && typeof record.detail === "object" ? record.detail : {};
        const snapshotName = typeof detail.taskName === "string" && detail.taskName.trim() !== "" ? detail.taskName.trim() : null;
        const label = task !== null ? taskLabel(task) : snapshotName ?? taskLabel({ taskId: record.taskId });
        return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "dsh-trigger-task-name", children: [
          typeof openTaskDetail !== "function" ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-task-name-text", children: label }) : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            "button",
            {
              type: "button",
              className: "dsh-trigger-link dsh-trigger-task-name-text",
              title: record.taskId,
              onClick: (event) => {
                event.stopPropagation();
                openRecordTask(record, task);
              },
              children: label
            }
          ),
          task !== null || snapshotName !== null ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-row-meta", children: record.taskId.slice(0, 8) }) : null
        ] });
      }
    },
    {
      key: "result",
      title: t("records.col.result"),
      width: "132px",
      render: (record) => {
        const meta = resultMeta(record.result);
        return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "dsh-trigger-records-result", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Chip, { tone: meta.tone, children: t(meta.labelKey) }),
          recordIsSimulated(record) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Chip, { tone: "accent", children: t("records.badge.simulated") }) : null
        ] });
      }
    },
    {
      key: "summary",
      title: t("records.col.summary"),
      render: (record) => {
        const summary = recordSummary(record);
        return /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-records-summary", title: t(summary.key, summary.params), children: t(summary.key, summary.params) });
      }
    }
  ];
  const selectedMeta = resultMeta(selected?.result);
  const selectedTask = selected === null ? null : taskById.get(selected.taskId) ?? null;
  const selectedDeleted = selected !== null && catalog !== null && selectedTask === null;
  const selectedBasics = selected === null ? [] : basicRows(selected);
  const selectedGroups = selected === null ? [] : detailRows(selected);
  const selectedTime = selected === null ? t("common.none") : formatDateTime(selected.time, locale);
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-trigger-records", children: [
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-trigger-toolbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-trigger-toolbar-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "dsh-trigger-filter-labeled", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-filter-label", children: t("records.filter.task") }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            Select,
            {
              "aria-label": t("records.filter.task"),
              value: filters.taskId,
              options: taskOptions,
              onChange: (event) => patchFilters({ taskId: event.target.value })
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "dsh-trigger-filter-labeled", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-filter-label", children: t("records.filter.result") }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            Select,
            {
              "aria-label": t("records.filter.result"),
              value: filters.result,
              options: resultOptions,
              onChange: (event) => patchFilters({ result: event.target.value })
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "dsh-trigger-filter-labeled", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-filter-label", children: t("records.filter.source") }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            Select,
            {
              "aria-label": t("records.filter.source"),
              value: filters.source,
              options: sourceOptions,
              onChange: (event) => patchFilters({ source: event.target.value })
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "dsh-trigger-filter-labeled", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-filter-label", children: t("records.filter.time") }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            Select,
            {
              "aria-label": t("records.filter.time"),
              value: filters.range,
              options: timeOptions,
              onChange: (event) => patchFilters({ range: event.target.value })
            }
          )
        ] }),
        filters.range === "custom" ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "dsh-trigger-records-dates", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            Input,
            {
              type: "date",
              "aria-label": t("records.filter.fromDate"),
              value: filters.fromDate,
              onChange: (event) => patchFilters({ fromDate: event.target.value })
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-footnote", children: t("common.none") }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            Input,
            {
              type: "date",
              "aria-label": t("records.filter.toDate"),
              value: filters.toDate,
              onChange: (event) => patchFilters({ toDate: event.target.value })
            }
          )
        ] }) : null,
        activeFilters ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Button, { variant: "quiet", onClick: clearFilters, children: t("records.filter.clear") }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-trigger-toolbar-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-footnote", children: t("history.loaded", { count: records.length }) }),
        hasMore ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-trigger-footnote", children: t("history.hasMore") }) : null
      ] })
    ] }),
    notice !== null && selected === null ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("p", { className: "dsh-trigger-notice", role: "status", children: notice }) : null,
    queryError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
      ErrorBar,
      {
        error: queryError,
        label: errorLabel(t, queryError.code),
        onRetry: retryFirstPage,
        retryLabel: t("common.retry")
      }
    ),
    catalogError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
      ErrorBar,
      {
        error: catalogError,
        label: errorLabel(t, catalogError.code),
        onRetry: () => {
          void catalogState.reload();
        },
        retryLabel: t("common.retry")
      }
    ),
    loadMoreError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
      ErrorBar,
      {
        error: loadMoreError,
        label: errorLabel(t, loadMoreError.code),
        onRetry: () => {
          void loadMore();
        },
        retryLabel: t("common.retry")
      }
    ),
    generation.ok ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("p", { className: "dsh-trigger-field-error", role: "alert", children: t(generation.error) }),
    !generation.ok ? null : loading ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Loading, { label: t("history.loading"), lines: 4 }) : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "dsh-trigger-table-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
      Table,
      {
        columns,
        rows: records,
        rowKey: (record, index) => `${record.taskId}:${record.time}:${index}`,
        onRowClick: openRecord,
        empty: loading || queryError !== null ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
          Empty,
          {
            title: activeFilters ? t("history.emptyFilteredTitle") : t("history.emptyTitle"),
            description: activeFilters ? t("history.emptyFilteredDescription") : t("history.emptyDescription"),
            action: activeFilters ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Button, { onClick: clearFilters, children: t("records.filter.clear") }) : null
          }
        )
      }
    ) }),
    hasMore ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "dsh-trigger-records-loadmore", children: /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Button, { onClick: () => {
      void loadMore();
    }, disabled: loadingMore || loading, children: t(loadingMore ? "history.loadingMore" : "history.loadMore") }) }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
      Dialog,
      {
        open: selected !== null,
        title: t("records.detailTitle"),
        onClose: () => setSelected(null),
        closeLabel: t("common.close"),
        className: "dsh-trigger-dialog-records",
        footer: selected === null ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(import_jsx_runtime11.Fragment, { children: [
          typeof openTaskDetail !== "function" || selectedDeleted ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Button, { onClick: openSelectedTask, children: t("records.openTask") }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Button, { variant: "primary", onClick: () => setSelected(null), children: t("common.close") })
        ] }),
        children: selected === null ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-trigger-records-detail", children: [
          notice !== null ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("p", { className: "dsh-trigger-notice", role: "status", children: notice }) : null,
          selectedDeleted ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("p", { className: "dsh-trigger-notice", role: "status", children: t("history.taskDeleted") }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("header", { className: "dsh-trigger-records-detail-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-trigger-records-detail-title", children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("h4", { children: taskLabel(selectedTask ?? { taskId: selected.taskId }) }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("p", { className: "dsh-trigger-footnote", children: selected.taskId }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("p", { className: "dsh-trigger-footnote", children: selectedTime })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Chip, { tone: selectedMeta.tone, children: t(selectedMeta.labelKey) })
          ] }),
          selectedBasics.length === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("dl", { className: "dsh-trigger-kv", children: selectedBasics.map((row) => /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-trigger-kv-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("dt", { children: t(row.labelKey) }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("dd", { children: detailValue(row, t, locale) })
          ] }, row.key)) }),
          selectedGroups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("section", { className: "dsh-trigger-detail-section", children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("h4", { children: t(group.labelKey) }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("dl", { className: "dsh-trigger-kv", children: group.rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-trigger-kv-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("dt", { children: t(row.labelKey) }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("dd", { children: detailValue(row, t, locale) })
            ] }, row.key)) })
          ] }, group.key)),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("section", { className: "dsh-trigger-detail-section", children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-trigger-records-json-head", children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("h4", { children: t("records.detail.json") }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Button, { variant: "quiet", onClick: () => {
                void copyDetail();
              }, children: t("records.copyJson") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("pre", { className: "dsh-trigger-code dsh-trigger-records-json", children: formatDetailJson(selected.detail) })
          ] })
        ] })
      }
    )
  ] });
}

// src/client/security/SecurityTab.jsx
var import_react8 = require("react");

// src/client/security/model.js
var SECURITY_FIELDS = Object.freeze([
  "shellWhitelist",
  "webWhitelist",
  "fakeIpCidrs"
]);
var SECURITY_SECTIONS = Object.freeze([
  Object.freeze({
    field: "shellWhitelist",
    titleKey: "security.shellTitle",
    hintKey: "security.shellHint",
    rows: 6
  }),
  Object.freeze({
    field: "webWhitelist",
    titleKey: "security.webTitle",
    hintKey: "security.webHint",
    rows: 6
  }),
  Object.freeze({
    field: "fakeIpCidrs",
    titleKey: "security.fakeIpTitle",
    hintKey: "security.fakeIpHint",
    rows: 6
  })
]);
var SECURITY_I18N_KEYS = Object.freeze([.../* @__PURE__ */ new Set([
  "security.sandbox.bwrap",
  "security.sandbox.unavailable",
  "security.shellTitle",
  "security.shellHint",
  "security.webTitle",
  "security.webHint",
  "security.fakeIpTitle",
  "security.fakeIpHint",
  "confirm.securityWrite"
])]);
function normalizeEntries(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  const seen = /* @__PURE__ */ new Set();
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    const text4 = raw.trim();
    if (text4 === "" || seen.has(text4)) continue;
    seen.add(text4);
    result.push(text4);
  }
  return result;
}
function linesToList(text4) {
  if (Array.isArray(text4)) return normalizeEntries(text4);
  if (typeof text4 !== "string") return [];
  return normalizeEntries(text4.split(/\r?\n/));
}
function listToLines(list) {
  return normalizeEntries(list).join("\n");
}
function sameLines(left, right) {
  const a = new Set(linesToList(left));
  const b = new Set(linesToList(right));
  if (a.size !== b.size) return false;
  for (const entry of a) {
    if (!b.has(entry)) return false;
  }
  return true;
}
function diffSummary(before, after) {
  const previous = linesToList(before);
  const next = linesToList(after);
  const previousSet = new Set(previous);
  const nextSet = new Set(next);
  const added = next.filter((entry) => !previousSet.has(entry));
  const removed = previous.filter((entry) => !nextSet.has(entry));
  const unchanged = next.filter((entry) => previousSet.has(entry)).length;
  return { added, removed, unchanged };
}
function securityDraft(view) {
  const source = view !== null && typeof view === "object" ? view : {};
  const draft = { shellWhitelist: "", webWhitelist: "", fakeIpCidrs: "" };
  for (const field of SECURITY_FIELDS) {
    draft[field] = listToLines(source[field]);
  }
  return draft;
}
function securityPatch(draft, original) {
  const source = draft !== null && typeof draft === "object" ? draft : {};
  const base = original !== null && typeof original === "object" ? original : {};
  const patch = {};
  const counts = {};
  const changedFields = [];
  const added = [];
  const removed = [];
  let unchanged = 0;
  for (const field of SECURITY_FIELDS) {
    const next = linesToList(source[field]);
    const previous = linesToList(base[field]);
    counts[field] = next.length;
    const diff = diffSummary(previous, next);
    added.push(...diff.added);
    removed.push(...diff.removed);
    unchanged += diff.unchanged;
    if (!sameLines(previous, next)) {
      patch[field] = next;
      changedFields.push(field);
    }
  }
  const changed = changedFields.length > 0;
  return {
    patch: changed ? patch : null,
    changed,
    changedFields,
    summary: {
      counts,
      added,
      removed,
      unchanged,
      addedCount: added.length,
      removedCount: removed.length
    }
  };
}
function sandboxMeta2(status) {
  return status === "bwrap" ? { key: "security.sandbox.bwrap", tone: "success" } : { key: "security.sandbox.unavailable", tone: "warning" };
}
function fieldForSecurityMessage(message) {
  if (typeof message !== "string" || message.trim() === "") return null;
  if (/^\s*patch\b/i.test(message)) return null;
  if (/fake-?ip|\bcidr\b|\bip(v[46])?\b/i.test(message)) return "fakeIpCidrs";
  if (/shell|命令|引号/i.test(message)) return "shellWhitelist";
  if (/\burl\b|\bhost\b|协议|web/i.test(message)) return "webWhitelist";
  return null;
}
function sameDraft(left, right) {
  for (const field of SECURITY_FIELDS) {
    if (!sameLines(left?.[field], right?.[field])) return false;
  }
  return true;
}
function nextSecurityDraft(current, view, options = {}) {
  if (options.force === true) return securityDraft(view);
  if (options.savedSnapshot !== void 0 && options.savedSnapshot !== null) {
    return sameDraft(current, options.savedSnapshot) ? securityDraft(view) : current;
  }
  if (options.initialized === true) return current;
  return securityDraft(view);
}

// src/client/security/SecurityTab.jsx
var import_jsx_runtime12 = require("react/jsx-runtime");
var EMPTY_DRAFT = securityDraft(null);
function SecurityTab({ remote = void 0, t }) {
  const remoteReady = hasRemoteMethod(remote, "security");
  const confirmation = useConfirm();
  const [reloadToken, setReloadToken] = (0, import_react8.useState)(0);
  const [draft, setDraft] = (0, import_react8.useState)(EMPTY_DRAFT);
  const [notice, setNotice] = (0, import_react8.useState)(null);
  const [busy, setBusy] = (0, import_react8.useState)(false);
  const [writeError, setWriteError] = (0, import_react8.useState)(null);
  const [fieldError, setFieldError] = (0, import_react8.useState)(null);
  const forceReloadRef = (0, import_react8.useRef)(false);
  const savedSnapshotRef = (0, import_react8.useRef)(null);
  const initializedRef = (0, import_react8.useRef)(false);
  const state = useAsync(
    async () => {
      if (!hasRemoteMethod(remote, "security")) return null;
      return remote.security({});
    },
    [remote, reloadToken],
    { initial: null }
  );
  const view = state.data;
  (0, import_react8.useEffect)(() => {
    if (view === null || view === void 0) return;
    const options = forceReloadRef.current ? { force: true } : savedSnapshotRef.current !== null ? { savedSnapshot: savedSnapshotRef.current } : { initialized: initializedRef.current };
    forceReloadRef.current = false;
    savedSnapshotRef.current = null;
    initializedRef.current = true;
    setDraft((current) => nextSecurityDraft(current, view, options));
    setFieldError(null);
  }, [view]);
  (0, import_react8.useEffect)(() => {
    if (notice === null) return void 0;
    const timer = setTimeout(() => setNotice(null), 4e3);
    return () => clearTimeout(timer);
  }, [notice]);
  const result = (0, import_react8.useMemo)(() => securityPatch(draft, view), [draft, view]);
  const loadError = state.status === "error" ? normalizeRemoteError(state.error) : null;
  const loading = (state.status === "loading" || state.status === "idle") && view === null;
  const meta = sandboxMeta2(view?.sandbox);
  if (!remoteReady) {
    return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
      Empty,
      {
        title: t("security.unavailableTitle"),
        description: t("security.unavailableDescription")
      }
    );
  }
  async function save() {
    if (busy || result.patch === null) return;
    const savedSnapshot = draft;
    setBusy(true);
    setWriteError(null);
    setFieldError(null);
    const outcome = await runConfirmedWrite({
      remote,
      method: "saveSecurity",
      request: { patch: result.patch },
      confirm: confirmation.confirm,
      confirmParams: {
        target: t("confirm.targetGlobal"),
        shell: result.summary.counts.shellWhitelist,
        web: result.summary.counts.webWhitelist,
        cidr: result.summary.counts.fakeIpCidrs,
        added: result.summary.addedCount,
        removed: result.summary.removedCount
      }
    });
    setBusy(false);
    if (outcome.ok === true) {
      savedSnapshotRef.current = savedSnapshot;
      setNotice(t("security.saved"));
      setReloadToken((value) => value + 1);
      return;
    }
    if (outcome.cancelled === true) return;
    setWriteError(outcome.error);
    if (outcome.error.code === "trigger/invalid-input") {
      const field = fieldForSecurityMessage(outcome.error.message);
      if (field !== null) setFieldError({ field, message: outcome.error.message });
    }
    if (outcome.error.code === "trigger/not-found" || outcome.error.code === "trigger/conflict") {
      setReloadToken((value) => value + 1);
    }
  }
  function retrySave() {
    if (result.patch === null) {
      reloadFromServer();
      return;
    }
    void save();
  }
  function reloadFromServer() {
    if (busy) return;
    forceReloadRef.current = true;
    setWriteError(null);
    setFieldError(null);
    setReloadToken((value) => value + 1);
  }
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dsh-trigger-security", children: [
    view === null ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: `dsh-trigger-sandbox is-${meta.tone}`, role: "status", children: t(meta.key) }),
    loadError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
      ErrorBar,
      {
        error: loadError,
        label: errorLabel(t, loadError.code),
        onRetry: () => setReloadToken((value) => value + 1),
        retryLabel: t("common.retry")
      }
    ),
    writeError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
      ErrorBar,
      {
        error: writeError,
        label: errorLabel(t, writeError.code),
        onRetry: retrySave,
        retryLabel: t("common.retry")
      }
    ),
    notice === null ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { className: "dsh-trigger-notice", role: "status", children: notice }),
    loading ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Loading, { label: t("security.loading"), lines: 5 }) : loadError !== null && view === null ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(import_jsx_runtime12.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "dsh-trigger-security-grid", children: SECURITY_SECTIONS.map((section) => {
        const lines2 = linesToList(draft[section.field]);
        const diff = diffSummary(view?.[section.field], lines2);
        const changed = diff.added.length > 0 || diff.removed.length > 0;
        return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
          Field,
          {
            label: t(section.titleKey),
            hint: t(section.hintKey),
            error: fieldError !== null && fieldError.field === section.field ? fieldError.message : void 0,
            className: "dsh-trigger-security-section",
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
                Textarea,
                {
                  rows: section.rows,
                  spellCheck: false,
                  disabled: busy,
                  "aria-label": t(section.titleKey),
                  value: draft[section.field],
                  onChange: (event) => {
                    const value = event.target.value;
                    setDraft((previous) => ({ ...previous, [section.field]: value }));
                  }
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { className: "dsh-trigger-security-meta", children: [
                /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dsh-trigger-footnote", children: t("security.lines", { count: lines2.length }) }),
                changed ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dsh-trigger-footnote", children: t("security.diff", { added: diff.added.length, removed: diff.removed.length }) }) : null
              ] })
            ]
          },
          section.field
        );
      }) }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dsh-trigger-security-actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { className: "dsh-trigger-footnote dsh-trigger-security-danger", children: t("security.dangerHint") }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dsh-trigger-footnote", children: result.changed ? t("security.unsaved") : t("security.noChanges") }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { variant: "quiet", disabled: busy, onClick: reloadFromServer, children: t("security.reload") }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
          Button,
          {
            variant: "primary",
            disabled: busy || !result.changed,
            onClick: () => {
              void save();
            },
            children: busy ? t("security.saving") : t("security.save")
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
      ConfirmDialog,
      {
        open: confirmation.pending !== null,
        title: t("confirm.title"),
        message: t(
          confirmation.pending?.params?.messageKey ?? confirmKeyForAction(confirmation.pending?.action),
          confirmation.pending?.params ?? {}
        ),
        confirmLabel: t("confirm.confirm"),
        cancelLabel: t("confirm.cancel"),
        closeLabel: t("common.close"),
        onConfirm: () => confirmation.resolve(true),
        onCancel: () => confirmation.resolve(false),
        tone: "danger"
      }
    )
  ] });
}

// src/client/manager/sessions-model.js
function countOf(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}
function timeOf(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function collectActiveSessions(sessionsSnapshot, isArchived = void 0) {
  const byId = /* @__PURE__ */ new Map();
  const pool = sessionsSnapshot?.bySessionId;
  if (pool === null || typeof pool !== "object") return [];
  for (const raw of Object.values(pool)) {
    if (raw === null || typeof raw !== "object") continue;
    const sessionId = (
      /** @type {{ sessionId?: unknown }} */
      raw.sessionId
    );
    if (typeof sessionId !== "string" || sessionId === "") continue;
    if (typeof isArchived === "function") {
      try {
        if (isArchived(sessionId)) continue;
      } catch {
      }
    }
    const active = countOf(
      /** @type {{ active?: unknown }} */
      raw.active
    );
    if (active <= 0) continue;
    byId.set(sessionId, {
      sessionId,
      active,
      total: countOf(
        /** @type {{ total?: unknown }} */
        raw.total
      ),
      nextAt: timeOf(
        /** @type {{ nextAt?: unknown }} */
        raw.nextAt
      )
    });
  }
  return [...byId.values()].sort(compareRows);
}
function compareRows(a, b) {
  if (a.nextAt === null && b.nextAt !== null) return 1;
  if (a.nextAt !== null && b.nextAt === null) return -1;
  if (a.nextAt !== null && b.nextAt !== null && a.nextAt !== b.nextAt) {
    return a.nextAt - b.nextAt;
  }
  if (a.active !== b.active) return b.active - a.active;
  return a.sessionId.localeCompare(b.sessionId);
}
function sessionLabel2(row, getSessionLabel, t) {
  if (typeof getSessionLabel === "function") {
    try {
      const label = getSessionLabel(row.sessionId);
      if (typeof label === "string" && label.trim() !== "") return label.trim();
    } catch {
    }
  }
  const fallback = typeof t === "function" ? t("sessions.unknown") : "Untitled session";
  const shortId = row.sessionId.length > 8 ? row.sessionId.slice(0, 8) : row.sessionId;
  return `${fallback} \xB7 ${shortId}`;
}
function openSessionPage(pageNav, sessionId) {
  if (typeof sessionId !== "string" || sessionId === "") return false;
  if (pageNav === null || pageNav === void 0 || typeof pageNav.openSessionPanel !== "function") {
    return false;
  }
  try {
    pageNav.openSessionPanel(sessionId, { page: "list" });
    return true;
  } catch {
    return false;
  }
}

// src/client/manager/SessionsTab.jsx
var import_jsx_runtime13 = require("react/jsx-runtime");
function SessionsTab({
  snapshot,
  t,
  locale,
  pageNav = void 0,
  getSessionLabel = void 0,
  isSessionArchived = void 0
}) {
  const rows = collectActiveSessions(snapshot?.sessions, isSessionArchived);
  if (rows.length === 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
      Empty,
      {
        title: t("sessions.empty"),
        description: t("sessions.emptyDesc")
      }
    );
  }
  const columns = [
    {
      key: "session",
      title: t("sessions.col.session"),
      render: (row) => /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("span", { className: "dsh-trigger-session-cell", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "dsh-trigger-session-name", children: sessionLabel2(row, getSessionLabel, t) }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("span", { className: "dsh-trigger-footnote", children: [
          " ",
          row.sessionId.slice(0, 8)
        ] })
      ] })
    },
    {
      key: "active",
      title: t("sessions.col.active"),
      width: "96px",
      render: (row) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Chip, { tone: "muted", children: row.active })
    },
    {
      key: "total",
      title: t("sessions.col.total"),
      width: "80px",
      render: (row) => row.total
    },
    {
      key: "nextAt",
      title: t("sessions.col.nextAt"),
      width: "180px",
      render: (row) => row.nextAt === null ? "\u2014" : formatDateTime(row.nextAt, locale)
    }
  ];
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "dsh-trigger-sessions-tab", children: [
    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("p", { className: "dsh-trigger-footnote", children: t("sessions.hint") }),
    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "dsh-trigger-table-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
      Table,
      {
        columns,
        rows,
        rowKey: (row) => row.sessionId,
        onRowClick: (row) => openSessionPage(pageNav, row.sessionId)
      }
    ) })
  ] });
}

// src/client/tasks/TriggerConfigDialog.jsx
var import_react13 = require("react");

// src/client/tasks/ActionEditorDialog.jsx
var import_react9 = require("react");

// src/expression/errors.js
var ExpressionError = class extends Error {
  /**
   * @param {string} code 稳定错误码
   * @param {string} message 人类可读描述
   * @param {number} [position] 0-based 字符偏移
   * @param {string} [source] 原始表达式/模板
   */
  constructor(code, message, position = 0, source = "") {
    super(message);
    this.name = "ExpressionError";
    this.code = code;
    this.position = position;
    this.source = source;
  }
};
var ENGINE_ERROR = /* @__PURE__ */ Symbol("dsh.expression.engineError");
function engineError(code, message, position = 0, source = "") {
  const error = new ExpressionError(code, message, position, source);
  Object.defineProperty(error, ENGINE_ERROR, { value: true });
  return error;
}

// src/expression/tokenize.js
var WHITESPACE = /* @__PURE__ */ new Set([" ", "	", "\n", "\r"]);
var OPERATORS = [
  "||",
  "&&",
  "|",
  "^",
  "&",
  "==",
  "!=",
  "<",
  "<=",
  ">",
  ">=",
  "+",
  "-",
  "*",
  "/",
  "%",
  "!",
  "~",
  "(",
  ")",
  ",",
  ";",
  "=",
  "?",
  ":"
].sort((a, b) => b.length - a.length);
var NULL_KEYWORDS = /* @__PURE__ */ new Set(["null", "None", "none"]);
var NUMBER_RE = /^[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/;
function isDigit(char) {
  return char >= "0" && char <= "9";
}
function isIdentifierStart(char) {
  return char >= "A" && char <= "Z" || char >= "a" && char <= "z" || char === "_";
}
function isIdentifierPart(char) {
  return isIdentifierStart(char) || isDigit(char) || char === ".";
}
function isHex(char) {
  return isDigit(char) || char >= "a" && char <= "f" || char >= "A" && char <= "F";
}
function fail2(code, message, position, source) {
  throw engineError(code, message, position, source);
}
function readString(source, start) {
  const quote = source[start];
  let i = start + 1;
  let value = "";
  while (i < source.length) {
    const char = source[i];
    if (char === quote) {
      return { token: { type: "string", value, start }, end: i + 1 };
    }
    if (char === "\\") {
      const escapeStart = i;
      i += 1;
      if (i >= source.length) {
        fail2("unterminated-string", "unterminated string literal", start, source);
      }
      const escaped = source[i];
      switch (escaped) {
        case "\\":
          value += "\\";
          i += 1;
          break;
        case "'":
          value += "'";
          i += 1;
          break;
        case '"':
          value += '"';
          i += 1;
          break;
        case "n":
          value += "\n";
          i += 1;
          break;
        case "r":
          value += "\r";
          i += 1;
          break;
        case "t":
          value += "	";
          i += 1;
          break;
        case "u": {
          const hex = source.slice(i + 1, i + 5);
          if (hex.length !== 4 || ![...hex].every(isHex)) {
            fail2("parse-error", "invalid unicode escape", escapeStart, source);
          }
          value += String.fromCharCode(Number.parseInt(hex, 16));
          i += 5;
          break;
        }
        default:
          fail2("parse-error", `unknown escape sequence \\${escaped}`, escapeStart, source);
      }
      continue;
    }
    value += char;
    i += 1;
  }
  fail2("unterminated-string", "unterminated string literal", start, source);
}
function readNumber(source, start) {
  const match = NUMBER_RE.exec(source.slice(start));
  const text4 = match[0];
  const end = start + text4.length;
  const next = source[end];
  if (next !== void 0 && isIdentifierPart(next)) {
    fail2("parse-error", `invalid number literal near "${text4}${next}"`, start, source);
  }
  return { token: { type: "number", value: Number(text4), start }, end };
}
function readVariable(source, start) {
  let i = start + 2;
  while (i < source.length && source[i] !== "}") {
    i += 1;
  }
  if (i >= source.length) {
    fail2("unterminated-variable", "unterminated ${...} variable", start, source);
  }
  return {
    token: {
      type: "variable",
      value: source.slice(start + 2, i).trim(),
      start
    },
    end: i + 1
  };
}
function tokenize(source) {
  if (typeof source !== "string") {
    fail2("parse-error", "expression source must be a string", 0, String(source ?? ""));
  }
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    if (WHITESPACE.has(char)) {
      i += 1;
      continue;
    }
    if (isDigit(char)) {
      const { token, end } = readNumber(source, i);
      tokens.push(token);
      i = end;
      continue;
    }
    if (isIdentifierStart(char)) {
      let end = i + 1;
      while (end < source.length && isIdentifierPart(source[end])) {
        end += 1;
      }
      const name = source.slice(i, end);
      if (name === "true" || name === "false") {
        tokens.push({ type: "boolean", value: name === "true", start: i });
      } else if (NULL_KEYWORDS.has(name)) {
        tokens.push({ type: "null", value: null, start: i });
      } else {
        tokens.push({ type: "identifier", value: name, start: i });
      }
      i = end;
      continue;
    }
    if (char === "'" || char === '"') {
      const { token, end } = readString(source, i);
      tokens.push(token);
      i = end;
      continue;
    }
    if (char === "$") {
      if (source[i + 1] !== "{") {
        fail2("parse-error", 'unexpected "$"; variables must use ${...}', i, source);
      }
      const { token, end } = readVariable(source, i);
      tokens.push(token);
      i = end;
      continue;
    }
    let operator = null;
    for (const candidate of OPERATORS) {
      if (source.startsWith(candidate, i)) {
        operator = candidate;
        break;
      }
    }
    if (operator === null) {
      fail2("parse-error", `unexpected character "${char}"`, i, source);
    }
    tokens.push({ type: "operator", value: operator, start: i });
    i += operator.length;
  }
  tokens.push({ type: "eof", value: null, start: source.length });
  return tokens;
}

// src/expression/parser.js
var BINARY_PRECEDENCE = Object.freeze({
  "||": 1,
  "&&": 2,
  "|": 3,
  "^": 4,
  "&": 5,
  "==": 6,
  "!=": 6,
  "<": 7,
  "<=": 7,
  ">": 7,
  ">=": 7,
  "+": 8,
  "-": 8,
  "*": 9,
  "/": 9,
  "%": 9
});
var UNARY_OPERATORS = /* @__PURE__ */ new Set(["!", "-", "~"]);
var Parser = class {
  constructor(tokens, source, mode, validateCall = void 0) {
    this.tokens = tokens;
    this.source = source;
    this.mode = mode;
    this.validateCall = typeof validateCall === "function" ? validateCall : void 0;
    this.index = 0;
  }
  peek(offset = 0) {
    return this.tokens[this.index + offset];
  }
  advance() {
    const token = this.tokens[this.index];
    this.index += 1;
    return token;
  }
  atEof() {
    return this.peek().type === "eof";
  }
  checkOp(value) {
    const token = this.peek();
    return token.type === "operator" && token.value === value;
  }
  matchOp(value) {
    if (!this.checkOp(value)) {
      return false;
    }
    this.advance();
    return true;
  }
  expectOp(value) {
    if (!this.matchOp(value)) {
      this.unexpected(`expected "${value}"`);
    }
  }
  fail(code, message, position) {
    throw engineError(code, message, position, this.source);
  }
  unexpected(message = "unexpected token") {
    const token = this.peek();
    this.fail("unexpected-token", message, token.start);
  }
  parseProgram() {
    const statements = this.mode === "action" ? this.parseActionStatements() : this.parseFilterStatement();
    return {
      type: "program",
      mode: this.mode,
      source: this.source,
      statements
    };
  }
  parseFilterStatement() {
    if (this.atEof()) {
      this.fail("parse-error", "expression source must not be empty", 0);
    }
    const expression = this.parseTernary();
    if (!this.atEof()) {
      this.unexpected("unexpected trailing token");
    }
    return [expression];
  }
  parseActionStatements() {
    const statements = [];
    while (!this.atEof()) {
      if (this.matchOp(";")) {
        continue;
      }
      statements.push(this.parseStatement());
      if (this.atEof()) {
        break;
      }
      if (!this.matchOp(";")) {
        this.unexpected('expected ";" between statements');
      }
    }
    return statements;
  }
  parseStatement() {
    const first = this.peek();
    const second = this.peek(1);
    if (second.type === "operator" && second.value === "=") {
      if (first.type !== "variable" && first.type !== "identifier") {
        this.fail("invalid-assignment", "assignment target must be a variable", first.start);
      }
      if (first.type === "variable" && first.value === "") {
        this.fail("invalid-assignment", "empty ${} cannot be assigned", first.start);
      }
      this.advance();
      this.advance();
      const expression2 = this.parseTernary();
      return {
        type: "assign",
        name: first.value,
        expression: expression2,
        start: first.start
      };
    }
    const expression = this.parseTernary();
    if (this.checkOp("=")) {
      this.fail("invalid-assignment", "assignment target must be a variable", expression.start);
    }
    return expression;
  }
  parseTernary() {
    const condition = this.parseExpression();
    if (!this.matchOp("?")) {
      return condition;
    }
    const consequent = this.parseTernary();
    this.expectOp(":");
    const alternate = this.parseTernary();
    return {
      type: "ternary",
      condition,
      consequent,
      alternate,
      start: condition.start
    };
  }
  parseExpression(minPrecedence = 1) {
    let left = this.parseUnary();
    while (true) {
      const token = this.peek();
      if (token.type !== "operator") {
        break;
      }
      if (this.mode === "filter" && token.value === "=") {
        this.fail("write-not-allowed", "assignment is not allowed in filter/template mode", token.start);
      }
      const precedence = BINARY_PRECEDENCE[token.value];
      if (precedence === void 0 || precedence < minPrecedence) {
        break;
      }
      this.advance();
      const right = this.parseExpression(precedence + 1);
      left = {
        type: "binary",
        op: token.value,
        left,
        right,
        start: left.start,
        opStart: token.start
      };
    }
    return left;
  }
  parseUnary() {
    const token = this.peek();
    if (token.type === "operator" && UNARY_OPERATORS.has(token.value)) {
      this.advance();
      return {
        type: "unary",
        op: token.value,
        argument: this.parseUnary(),
        start: token.start
      };
    }
    return this.parsePrimary();
  }
  parsePrimary() {
    const token = this.peek();
    switch (token.type) {
      case "number":
      case "string":
      case "boolean":
      case "null":
        this.advance();
        return { type: "literal", value: token.value, start: token.start };
      case "variable":
        this.advance();
        if (token.value === "") {
          return { type: "literal", value: null, start: token.start };
        }
        return { type: "variable", name: token.value, start: token.start };
      case "identifier":
        this.advance();
        if (this.checkOp("(")) {
          return this.parseCall(token);
        }
        return { type: "variable", name: token.value, start: token.start };
      case "operator":
        if (token.value === "(") {
          this.advance();
          if (this.checkOp(")")) {
            this.unexpected("empty parentheses");
          }
          const expression = this.parseTernary();
          this.expectOp(")");
          return expression;
        }
        this.unexpected("unexpected operator");
        break;
      case "eof":
        this.unexpected("unexpected end of input");
        break;
      default:
        this.unexpected("unexpected token");
    }
  }
  parseCall(nameToken) {
    this.expectOp("(");
    const args = [];
    if (this.checkOp(")")) {
      this.advance();
      const node2 = { type: "call", name: nameToken.value, args, start: nameToken.start };
      this.validateCall?.(node2);
      return node2;
    }
    while (true) {
      args.push(this.parseTernary());
      if (this.matchOp(",")) {
        continue;
      }
      if (this.matchOp(")")) {
        break;
      }
      this.unexpected('expected "," or ")" in argument list');
    }
    const node = { type: "call", name: nameToken.value, args, start: nameToken.start };
    this.validateCall?.(node);
    return node;
  }
};
function parse(source, options = {}) {
  if (typeof source !== "string") {
    throw engineError("parse-error", "expression source must be a string", 0, String(source ?? ""));
  }
  const mode = options?.mode === void 0 ? "filter" : options.mode;
  if (mode !== "filter" && mode !== "action") {
    throw engineError("parse-error", `invalid mode "${String(mode)}"`, 0, source);
  }
  const parser = new Parser(tokenize(source), source, mode, options?.validateCall);
  return parser.parseProgram();
}

// src/client/tasks/config-dialog-model.js
var DELAY_UNITS = Object.freeze([
  Object.freeze({ value: "ms", ms: 1, labelKey: "config.unit.ms" }),
  Object.freeze({ value: "s", ms: 1e3, labelKey: "config.unit.s" }),
  Object.freeze({ value: "minute", ms: 6e4, labelKey: "config.unit.minute" }),
  Object.freeze({ value: "hour", ms: 36e5, labelKey: "config.unit.hour" }),
  Object.freeze({ value: "day", ms: 864e5, labelKey: "config.unit.day" })
]);
var DIALOG_MODES = Object.freeze(["create", "view"]);
var DASH5 = "\u2014";
function nonNegativeInteger(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}
function delayPartsFromMs(ms) {
  const parsed = nonNegativeInteger(ms);
  if (parsed === null) return { value: "", unit: "ms" };
  if (parsed === 0) return { value: "0", unit: "ms" };
  const day = 864e5;
  const hour = 36e5;
  const minute = 6e4;
  if (parsed % day === 0 && parsed >= day) return { value: String(parsed / day), unit: "day" };
  if (parsed % hour === 0 && parsed >= hour) return { value: String(parsed / hour), unit: "hour" };
  if (parsed % minute === 0 && parsed >= 2 * minute) return { value: String(parsed / minute), unit: "minute" };
  if (parsed % 1e3 === 0) return { value: String(parsed / 1e3), unit: "s" };
  return { value: String(parsed), unit: "ms" };
}
function localAtTruncated(now) {
  const date = now instanceof Date ? now : new Date(typeof now === "number" ? now : Date.now());
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}
function createEmptyForm(options = {}) {
  const form = emptyForm({ scope: options.scope, sessionId: options.sessionId });
  return {
    ...form,
    trigger: {
      ...form.trigger,
      at: localAtTruncated(options.now),
      // P9 §5: at-relative starts at 0 and after at 60s (the model default).
      relativeMs: "0",
      delayMs: "60000"
    }
  };
}
function eventRowsFromText(text4) {
  if (typeof text4 !== "string" || text4.trim() === "") return [""];
  const rows = text4.split(/\r?\n/).map((row) => row.trim()).filter((row) => row !== "");
  return rows.length === 0 ? [""] : rows;
}
function eventRowsToEvents(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const events = [];
  const seen = /* @__PURE__ */ new Set();
  let duplicate = false;
  for (const row of list) {
    if (typeof row !== "string") continue;
    const event = row.trim();
    if (event === "") continue;
    if (seen.has(event)) {
      duplicate = true;
      continue;
    }
    seen.add(event);
    events.push(event);
  }
  return { events, duplicate };
}
function initialDialogState(mode) {
  return DIALOG_MODES.includes(mode) ? { mode, editing: mode === "create" } : { mode: "view", editing: false };
}
function reduceDialogState(state, action) {
  const current = state !== null && typeof state === "object" ? state : { mode: "view", editing: false };
  if (action === "edit") return { mode: current.mode, editing: true };
  if (action === "save") {
    if (current.mode === "create") return { mode: "closed", editing: false };
    return { mode: "view", editing: false };
  }
  return current;
}
function dialogChrome(state) {
  const mode = state?.mode === "create" ? "create" : "view";
  const editing = state?.editing === true;
  return {
    titleKey: mode === "create" ? "config.createTitle" : "config.viewTitle",
    readonly: mode === "view" && !editing,
    canEdit: mode === "view" && !editing,
    canSave: mode === "create" || editing,
    canDelete: mode === "view"
  };
}
function displayName(form, taskId) {
  const name = typeof form?.name === "string" ? form.name.trim() : "";
  if (name !== "") return name;
  return typeof taskId === "string" && taskId !== "" ? taskId.slice(0, 8) : DASH5;
}
function validateDialogForm(form, options = {}) {
  const result = validateForm(form);
  if (options.editing === true && typeof options.initialName === "string" && options.initialName !== "" && String(form?.name ?? "").trim() === "") {
    result.ok = false;
    result.errors.name = "validation.nameRequired";
  }
  if (typeof options.actionText === "string") {
    const parsed = parseActionsText(options.actionText);
    if (parsed.ok !== true) {
      result.ok = false;
      result.errors.actions = parsed.errorKey;
    }
  }
  return result;
}
function scopeFields(scope, sessionId) {
  return scope === "session" ? { scope: "session", sessionId } : { scope: "global" };
}
function buildCreateRequest(options) {
  return {
    method: "createTask",
    request: {
      ...scopeFields(options.scope, options.sessionId),
      spec: buildSpec(options.form)
    }
  };
}
function buildUpdateRequest(options) {
  return {
    method: "updateTask",
    request: {
      ...scopeFields(options.scope, options.sessionId),
      taskId: options.taskId,
      patch: buildPatch(options.form)
    }
  };
}
var TRIVIAL_EXPRESSION = /^(?:[A-Za-z_$\u4e00-\u9fff][\w$\u4e00-\u9fff]*|[-+]?[0-9][0-9._]*|(['"`]).*\1)$/su;
function checkExpressionAction(source) {
  const text4 = typeof source === "string" ? source.trim() : "";
  if (text4 === "") return { ok: false, errorKey: "validation.actionsRequired" };
  if (TRIVIAL_EXPRESSION.test(text4)) return { ok: false, errorKey: "validation.actionsTrivial" };
  try {
    parse(text4, { mode: "action" });
    return { ok: true };
  } catch {
    return { ok: false, errorKey: "validation.actionsExpr" };
  }
}
function parseActionsText(text4) {
  const source = typeof text4 === "string" ? text4 : "";
  if (source.trim() === "") return { ok: false, errorKey: "validation.actionsRequired" };
  if (source.trim().startsWith("[")) {
    return { ok: false, errorKey: "validation.actionsStatementsOnly" };
  }
  const checked = checkExpressionAction(source);
  if (checked.ok !== true) return checked;
  return { ok: true, actions: [{ kind: "expression", source }] };
}
function actionExpression(action) {
  if (action === null || typeof action !== "object") return null;
  const quote = (value) => JSON.stringify(typeof value === "string" ? value : "");
  switch (action.kind) {
    case "sendPrompt":
      return `sendPrompt(${quote(action.prompt ?? action.template)})`;
    case "sendEvent":
      return `sendEvent(${quote(action.event)})`;
    case "sentEventPool": {
      const count = action.count;
      const suffix = count === void 0 || count === null || count === "" ? "" : `, ${count}`;
      return `sentEventPool(${quote(action.pool)}${suffix})`;
    }
    case "setVar": {
      const name = typeof action.name === "string" ? action.name.trim() : "";
      const expression = typeof action.expression === "string" ? action.expression : "";
      const target = name === "" ? "<\u53D8\u91CF\u540D>" : name.includes("/") ? "${" + name + "}" : name;
      return `${target} = ${expression === "" ? "<\u8868\u8FBE\u5F0F>" : expression}`;
    }
    case "storeKey": {
      const key = typeof action.key === "string" ? action.key.trim() : "";
      const expression = typeof action.expression === "string" ? action.expression : "";
      return `storeKey(${JSON.stringify(key)}, ${expression === "" ? "<\u8868\u8FBE\u5F0F>" : expression})`;
    }
    case "expression":
      return typeof action.source === "string" ? action.source : "";
    default:
      return null;
  }
}
function actionsText(actions) {
  const list = Array.isArray(actions) ? actions : [];
  const parts = [];
  for (const action of list) {
    const expression = actionExpression(action);
    if (expression !== null && expression !== "") parts.push(expression);
  }
  return parts.join("; ");
}

// src/client/tasks/action-editor-model.js
var ACTION_EDITOR_KINDS = Object.freeze([
  "sendEvent",
  "sendPrompt",
  "sentEventPool",
  "setVar",
  "storeKey",
  "expression"
]);
var SUMMARY_LIMIT2 = 72;
function text2(value) {
  return typeof value === "string" ? value.trim() : "";
}
function rawText2(value) {
  return typeof value === "string" ? value : "";
}
function positiveIntegerOrNull(value) {
  if (value === "" || value === null || value === void 0) return null;
  const source = typeof value === "number" ? String(value) : String(value).trim();
  if (!/^[0-9]+$/.test(source)) return null;
  const parsed = Number(source);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}
function truncate(value, limit = SUMMARY_LIMIT2) {
  const source = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (source.length <= limit) return source;
  return `${source.slice(0, Math.max(0, limit - 1))}\u2026`;
}
function emptyActionDraft(kind = "sendEvent") {
  return {
    kind: ACTION_EDITOR_KINDS.includes(kind) ? kind : "sendEvent",
    event: "",
    prompt: "",
    pool: "",
    count: "",
    name: "",
    key: "",
    expression: "",
    source: ""
  };
}
function draftFromAction(action) {
  const source = action !== null && typeof action === "object" ? action : {};
  return {
    kind: ACTION_EDITOR_KINDS.includes(source.kind) ? source.kind : "expression",
    event: rawText2(source.event),
    prompt: rawText2(source.prompt ?? source.template),
    pool: rawText2(source.pool),
    count: source.count === void 0 || source.count === null ? "" : String(source.count),
    name: rawText2(source.name),
    key: rawText2(source.key),
    expression: rawText2(source.expression),
    source: rawText2(source.source)
  };
}
function actionFromDraft(draft) {
  const kind = draft?.kind;
  switch (kind) {
    case "sendEvent": {
      const event = text2(draft.event);
      if (event === "") return { ok: false, errorKey: "actionEditor.eventRequired" };
      return { ok: true, action: { kind, event } };
    }
    case "sendPrompt": {
      if (rawText2(draft.prompt).trim() === "") {
        return { ok: false, errorKey: "actionEditor.promptRequired" };
      }
      return { ok: true, action: { kind, prompt: rawText2(draft.prompt) } };
    }
    case "sentEventPool": {
      const pool = text2(draft.pool);
      if (pool === "") return { ok: false, errorKey: "actionEditor.poolRequired" };
      if (draft.count === "" || draft.count === null || draft.count === void 0) {
        return { ok: true, action: { kind, pool } };
      }
      const count = positiveIntegerOrNull(draft.count);
      if (count === null) return { ok: false, errorKey: "actionEditor.countInvalid" };
      return { ok: true, action: { kind, pool, count } };
    }
    case "setVar": {
      const name = text2(draft.name);
      const expression = rawText2(draft.expression);
      if (name === "") return { ok: false, errorKey: "actionEditor.varRequired" };
      if (expression.trim() === "") return { ok: false, errorKey: "actionEditor.expressionRequired" };
      const action = { kind, name, expression };
      if (!validateAction(action)) return { ok: false, errorKey: "actionEditor.varInvalid" };
      return { ok: true, action };
    }
    case "storeKey": {
      const key = text2(draft.key);
      const expression = rawText2(draft.expression);
      if (!isValidKvKey(key)) return { ok: false, errorKey: "actionEditor.kvKeyInvalid" };
      if (expression.trim() === "") {
        return { ok: false, errorKey: "actionEditor.kvExpressionRequired" };
      }
      const checked = parseActionsText(`storeKey(${JSON.stringify(key)}, ${expression})`);
      if (checked.ok !== true) {
        return { ok: false, errorKey: "actionEditor.kvExpressionInvalid" };
      }
      return { ok: true, action: { kind, key, expression } };
    }
    case "expression": {
      const source = rawText2(draft.source);
      const parsed = parseActionsText(source);
      if (parsed.ok !== true) {
        return { ok: false, errorKey: "actionEditor.sourceInvalid" };
      }
      return { ok: true, action: { kind, source } };
    }
    default:
      return { ok: false, errorKey: "actionEditor.kindInvalid" };
  }
}
function summarizeAction(action, t) {
  const translate = typeof t === "function" ? t : (key) => key;
  const source = action !== null && typeof action === "object" ? action : {};
  const kind = ACTION_EDITOR_KINDS.includes(source.kind) ? source.kind : "expression";
  const label = translate(`actionKind.${kind}`);
  switch (kind) {
    case "sendEvent":
      return { label, value: truncate(source.event) };
    case "sendPrompt":
      return { label, value: truncate(source.prompt ?? source.template) };
    case "sentEventPool":
      return { label, value: `${truncate(source.pool)}${source.count === void 0 || source.count === null ? "" : ` \xD7 ${source.count}`}` };
    case "setVar":
      return { label, value: truncate(`${rawText2(source.name)} = ${rawText2(source.expression)}`) };
    case "storeKey":
      return { label, value: truncate(`${rawText2(source.key)} = ${rawText2(source.expression)}`) };
    default:
      return { label, value: truncate(source.source) };
  }
}

// src/client/tasks/ActionEditorDialog.jsx
var import_jsx_runtime14 = require("react/jsx-runtime");
function ActionEditorDialog({
  actions,
  scope,
  taskLabel: taskLabel2,
  sessionLabel: sessionLabel3 = null,
  remote = void 0,
  sessionId = null,
  t,
  onClose,
  onSave
}) {
  const [items, setItems] = (0, import_react9.useState)(() => Array.isArray(actions) ? actions.map((action) => ({ ...action })) : []);
  const [draft, setDraft] = (0, import_react9.useState)(() => emptyActionDraft("sendEvent"));
  const [editingIndex, setEditingIndex] = (0, import_react9.useState)(null);
  const [errorKey, setErrorKey] = (0, import_react9.useState)(null);
  const [kvKeys, setKvKeys] = (0, import_react9.useState)([]);
  const kvListId = `${(0, import_react9.useId)()}-kv-keys`;
  (0, import_react9.useEffect)(() => {
    if (remote === void 0 || remote === null || typeof remote.kv !== "function") return void 0;
    const request = scope === "session" && typeof sessionId === "string" && sessionId !== "" ? { scope: "session", sessionId } : { scope: "global" };
    let cancelled = false;
    remote.kv(request).then(
      (result) => {
        if (cancelled) return;
        const items2 = Array.isArray(result?.items) ? result.items : [];
        setKvKeys(items2.filter((item) => item.scope === scope).map((item) => item.key));
      },
      () => {
      }
    );
    return () => {
      cancelled = true;
    };
  }, [remote, scope, sessionId]);
  const context = t("config.contextLine", {
    name: taskLabel2,
    scope: sessionLabel3 !== null && sessionLabel3 !== "" ? sessionLabel3 : t("scope.globalFixed")
  });
  const kindOptions = ACTION_EDITOR_KINDS.map((kind) => ({
    value: kind,
    label: t(`actionKind.${kind}`),
    disabled: kind === "sendPrompt" && scope === "global"
  }));
  function updateDraft(patch) {
    setDraft((previous) => ({ ...previous, ...patch }));
    setErrorKey(null);
  }
  function changeKind(kind) {
    setDraft(emptyActionDraft(kind));
    setEditingIndex(null);
    setErrorKey(null);
  }
  function editItem(index) {
    const action = items[index];
    if (action === void 0) return;
    setDraft(draftFromAction(action));
    setEditingIndex(index);
    setErrorKey(null);
  }
  function resetForm() {
    setDraft(emptyActionDraft(draft.kind));
    setEditingIndex(null);
    setErrorKey(null);
  }
  function commitDraft() {
    const built = actionFromDraft(draft);
    if (built.ok !== true) {
      setErrorKey(built.errorKey);
      return false;
    }
    setItems((previous) => {
      if (editingIndex === null) return [...previous, built.action];
      const next = [...previous];
      next[editingIndex] = built.action;
      return next;
    });
    resetForm();
    return true;
  }
  function removeItem(index) {
    setItems((previous) => previous.filter((_, position) => position !== index));
    if (editingIndex === index) resetForm();
    else if (editingIndex !== null && editingIndex > index) setEditingIndex(editingIndex - 1);
    setErrorKey(null);
  }
  function save() {
    if (editingIndex !== null || hasDraftInput(draft)) {
      if (!commitDraft()) return;
    }
    onSave(items);
  }
  function hasDraftInput(value) {
    return ["event", "prompt", "pool", "name", "key", "expression", "source"].some((key) => typeof value[key] === "string" && value[key].trim() !== "") || typeof value.count === "string" && value.count.trim() !== "";
  }
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
    Dialog,
    {
      open: true,
      className: "dsh-trigger-dialog-action-editor",
      title: t("actionEditor.title"),
      subtitle: context,
      onClose,
      closeLabel: t("common.close"),
      footer: /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(import_jsx_runtime14.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Button, { onClick: onClose, children: t("config.exit") }),
        /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Button, { variant: "primary", onClick: save, children: t("config.save") })
      ] }),
      children: /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dsh-trigger-editor", children: [
        /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "dsh-trigger-editor-list", role: "list", "aria-label": t("actionEditor.title"), children: items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("p", { className: "dsh-trigger-field-hint", children: t("actionEditor.empty") }) : items.map((action, index) => {
          const summary = summarizeAction(action, t);
          return /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
            "div",
            {
              className: `dsh-trigger-editor-row${editingIndex === index ? " is-editing" : ""}`,
              role: "listitem",
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
                  "button",
                  {
                    type: "button",
                    className: "dsh-trigger-editor-row-main",
                    title: t("actionEditor.rowHint"),
                    onClick: () => editItem(index),
                    children: [
                      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dsh-trigger-editor-kind", children: summary.label }),
                      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dsh-trigger-editor-value", children: summary.value })
                    ]
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
                  Button,
                  {
                    variant: "quiet",
                    "aria-label": `${t("form.removeAction")} #${index + 1}`,
                    onClick: () => removeItem(index),
                    children: "\xD7"
                  }
                )
              ]
            },
            `${action.kind}:${index}`
          );
        }) }),
        /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dsh-trigger-editor-add", children: [
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Field, { label: t("actionEditor.pick"), htmlFor: "dsh-trigger-action-kind", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
            Select,
            {
              id: "dsh-trigger-action-kind",
              value: draft.kind,
              options: kindOptions,
              onChange: (event) => changeKind(event.target.value)
            }
          ) }),
          draft.kind === "sendEvent" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Field, { label: t("field.actionEvent"), htmlFor: "dsh-trigger-action-event", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
            Input,
            {
              id: "dsh-trigger-action-event",
              value: draft.event,
              onChange: (event) => updateDraft({ event: event.target.value })
            }
          ) }) : null,
          draft.kind === "sendPrompt" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
            Field,
            {
              label: t("field.actionPrompt"),
              htmlFor: "dsh-trigger-action-prompt",
              hint: scope === "global" ? t("actionEditor.globalSendPrompt") : void 0,
              children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
                Textarea,
                {
                  id: "dsh-trigger-action-prompt",
                  rows: 3,
                  value: draft.prompt,
                  onChange: (event) => updateDraft({ prompt: event.target.value })
                }
              )
            }
          ) : null,
          draft.kind === "sentEventPool" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dsh-trigger-form-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Field, { label: t("field.actionPool"), htmlFor: "dsh-trigger-action-pool", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
              Input,
              {
                id: "dsh-trigger-action-pool",
                value: draft.pool,
                onChange: (event) => updateDraft({ pool: event.target.value })
              }
            ) }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Field, { label: t("field.actionCount"), htmlFor: "dsh-trigger-action-count", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
              NumberInput,
              {
                id: "dsh-trigger-action-count",
                min: 1,
                value: draft.count,
                onChange: (event) => updateDraft({ count: event.target.value })
              }
            ) })
          ] }) : null,
          draft.kind === "setVar" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dsh-trigger-form-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Field, { label: t("field.actionVarName"), htmlFor: "dsh-trigger-action-var", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
              Input,
              {
                id: "dsh-trigger-action-var",
                value: draft.name,
                onChange: (event) => updateDraft({ name: event.target.value })
              }
            ) }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Field, { label: t("field.actionExpression"), htmlFor: "dsh-trigger-action-expression", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
              CodeInput,
              {
                id: "dsh-trigger-action-expression",
                rows: 2,
                value: draft.expression,
                onChange: (event) => updateDraft({ expression: event.target.value })
              }
            ) })
          ] }) : null,
          draft.kind === "storeKey" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dsh-trigger-form-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
              Field,
              {
                label: t("field.actionKvKey"),
                htmlFor: "dsh-trigger-action-kv-key",
                hint: t("actionEditor.kvKeyHint"),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
                    Input,
                    {
                      id: "dsh-trigger-action-kv-key",
                      list: kvListId,
                      value: draft.key ?? "",
                      placeholder: t("actionEditor.kvKeyPlaceholder"),
                      onChange: (event) => updateDraft({ key: event.target.value })
                    }
                  ),
                  /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("datalist", { id: kvListId, children: kvKeys.map((key) => /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("option", { value: key }, key)) })
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
              Field,
              {
                label: t("field.actionExpression"),
                htmlFor: "dsh-trigger-action-kv-expression",
                hint: t("actionEditor.kvExpressionHint"),
                children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
                  CodeInput,
                  {
                    id: "dsh-trigger-action-kv-expression",
                    rows: 2,
                    value: draft.expression ?? "",
                    onChange: (event) => updateDraft({ expression: event.target.value })
                  }
                )
              }
            )
          ] }) : null,
          draft.kind === "expression" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
            Field,
            {
              label: t("field.actionSource"),
              htmlFor: "dsh-trigger-action-source",
              hint: t("actionEditor.expressionNote"),
              children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
                CodeInput,
                {
                  id: "dsh-trigger-action-source",
                  rows: 3,
                  value: draft.source,
                  onChange: (event) => updateDraft({ source: event.target.value })
                }
              )
            }
          ) : null,
          errorKey === null ? null : /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("p", { className: "dsh-trigger-field-error", role: "alert", children: t(errorKey) }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dsh-trigger-editor-add-actions", children: [
            editingIndex === null ? null : /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Button, { variant: "quiet", onClick: resetForm, children: t("actionEditor.cancelEdit") }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Button, { variant: "primary", onClick: () => {
              commitDraft();
            }, children: editingIndex === null ? t("actionEditor.add") : t("actionEditor.update") })
          ] })
        ] })
      ] })
    }
  );
}

// src/client/tasks/DurationInput.jsx
var import_react10 = require("react");
var import_jsx_runtime15 = require("react/jsx-runtime");
var UNIT_ARIA_LABEL = "config.delayUnit";
function DurationInput({
  id = void 0,
  value = "",
  onChange = void 0,
  min = 0,
  disabled = false,
  t
}) {
  const [unit, setUnit] = (0, import_react10.useState)(() => delayPartsFromMs(value).unit);
  const unitTouchedRef = (0, import_react10.useRef)(false);
  const previousValueRef = (0, import_react10.useRef)(value);
  (0, import_react10.useEffect)(() => {
    const previous = previousValueRef.current;
    previousValueRef.current = value;
    if (unitTouchedRef.current) return;
    const wasEmpty = previous === "" || previous === null || previous === void 0;
    const nowFilled = value !== "" && value !== null && value !== void 0;
    if (wasEmpty && nowFilled) setUnit(delayPartsFromMs(value).unit);
  }, [value]);
  const factor = DELAY_UNITS.find((candidate) => candidate.value === unit)?.ms ?? 1;
  const ms = value === "" || value === null || value === void 0 ? null : Number(value);
  const display = ms === null || !Number.isFinite(ms) ? "" : String(ms / factor);
  const unitOptions = DELAY_UNITS.map((candidate) => ({
    value: candidate.value,
    label: t(candidate.labelKey)
  }));
  function changeValue(event) {
    const raw = event.target.value;
    if (raw === "") {
      onChange?.("");
      return;
    }
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount < 0) {
      onChange?.("");
      return;
    }
    onChange?.(String(Math.round(amount * factor)));
  }
  return /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "dsh-trigger-duration", children: [
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
      Input,
      {
        id,
        type: "number",
        inputMode: "decimal",
        className: "dsh-trigger-duration-value",
        min: min / factor,
        step: "any",
        value: display,
        disabled,
        onChange: changeValue
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
      Select,
      {
        className: "dsh-trigger-duration-unit",
        "aria-label": t(UNIT_ARIA_LABEL),
        value: unit,
        options: unitOptions,
        disabled,
        onChange: (event) => {
          unitTouchedRef.current = true;
          setUnit(event.target.value);
        }
      }
    )
  ] });
}

// src/client/tasks/FilterEditorDialog.jsx
var import_react11 = require("react");

// src/client/tasks/filter-editor-model.js
var FILTER_OPERATORS = Object.freeze(["==", "!=", ">", ">=", "<", "<="]);
var FILTER_MODES = Object.freeze(["and", "or"]);
var OPERATOR_PROBES = Object.freeze(["==", "!=", ">=", "<=", ">", "<"]);
function text3(value) {
  return typeof value === "string" ? value.trim() : "";
}
function splitComparison(source) {
  const part = text3(source);
  if (part === "") return null;
  for (const op of OPERATOR_PROBES) {
    const index = part.indexOf(op);
    if (index < 0) continue;
    const left = part.slice(0, index).trim();
    const right = part.slice(index + op.length).trim();
    if (left === "" || right === "") return null;
    return { left, op, right };
  }
  return null;
}
function parseFilterExpression(source) {
  const trimmed = text3(source);
  if (trimmed === "") return { ok: true, mode: "and", conditions: [] };
  if (trimmed.includes("(") || trimmed.includes(")")) return { ok: false };
  const hasAnd = trimmed.includes("&&");
  const hasOr = trimmed.includes("||");
  if (hasAnd && hasOr) return { ok: false };
  const joiner = hasAnd ? "&&" : hasOr ? "||" : null;
  const parts = joiner === null ? [trimmed] : trimmed.split(joiner);
  const conditions = [];
  for (const part of parts) {
    const piece = part.trim();
    if (piece === "") return { ok: false };
    if (piece.includes("&&") || piece.includes("||")) return { ok: false };
    const comparison = splitComparison(piece);
    if (comparison === null) return { ok: false };
    conditions.push(comparison);
  }
  if (conditions.length === 0) return { ok: true, mode: "and", conditions: [] };
  return { ok: true, mode: joiner === "||" ? "or" : "and", conditions };
}
function buildFilterExpression(mode, conditions) {
  const joiner = FILTER_MODES.includes(mode) && mode === "or" ? " || " : " && ";
  const rows = (Array.isArray(conditions) ? conditions : []).map((condition) => {
    const left = text3(condition?.left);
    const right = text3(condition?.right);
    const op = FILTER_OPERATORS.includes(condition?.op) ? condition.op : null;
    if (left === "" || right === "" || op === null) return null;
    return `${left} ${op} ${right}`;
  }).filter((row) => row !== null);
  return rows.join(joiner);
}

// src/client/tasks/FilterEditorDialog.jsx
var import_jsx_runtime16 = require("react/jsx-runtime");
function emptyCondition() {
  return { left: "", op: "==", right: "" };
}
function FilterEditorDialog({
  filter,
  scope,
  taskLabel: taskLabel2,
  sessionLabel: sessionLabel3 = null,
  t,
  onClose,
  onSave
}) {
  const parsed = parseFilterExpression(filter);
  const [mode, setMode] = (0, import_react11.useState)(parsed.ok === true ? parsed.mode : "and");
  const [conditions, setConditions] = (0, import_react11.useState)(() => parsed.ok === true ? parsed.conditions : []);
  const [raw, setRaw] = (0, import_react11.useState)(parsed.ok === true ? "" : String(filter ?? ""));
  const [draft, setDraft] = (0, import_react11.useState)(emptyCondition);
  const [editingIndex, setEditingIndex] = (0, import_react11.useState)(null);
  const [errorKey, setErrorKey] = (0, import_react11.useState)(null);
  const context = t("config.contextLine", {
    name: taskLabel2,
    scope: sessionLabel3 !== null && sessionLabel3 !== "" ? sessionLabel3 : t("scope.globalFixed")
  });
  const modeOptions = [
    { value: "and", label: t("filterEditor.and") },
    { value: "or", label: t("filterEditor.or") }
  ];
  const operatorOptions = FILTER_OPERATORS.map((op) => ({ value: op, label: op }));
  function updateDraft(patch) {
    setDraft((previous) => ({ ...previous, ...patch }));
    setErrorKey(null);
  }
  function editCondition(index) {
    const condition = conditions[index];
    if (condition === void 0) return;
    setDraft({ left: condition.left, op: condition.op, right: condition.right });
    setEditingIndex(index);
    setErrorKey(null);
  }
  function resetForm() {
    setDraft(emptyCondition());
    setEditingIndex(null);
    setErrorKey(null);
  }
  function commitCondition() {
    const left = draft.left.trim();
    const right = draft.right.trim();
    const op = FILTER_OPERATORS.includes(draft.op) ? draft.op : null;
    if (left === "" || right === "" || op === null) {
      setErrorKey("filterEditor.invalid");
      return false;
    }
    setConditions((previous) => {
      if (editingIndex === null) return [...previous, { left, op, right }];
      const next = [...previous];
      next[editingIndex] = { left, op, right };
      return next;
    });
    resetForm();
    return true;
  }
  function removeCondition(index) {
    setConditions((previous) => previous.filter((_, position) => position !== index));
    if (editingIndex === index) resetForm();
    else if (editingIndex !== null && editingIndex > index) setEditingIndex(editingIndex - 1);
    setErrorKey(null);
  }
  function save() {
    if (editingIndex !== null || draft.left.trim() !== "" || draft.right.trim() !== "") {
      if (!commitCondition()) return;
    }
    if (conditions.length > 0) {
      onSave(buildFilterExpression(mode, conditions));
      return;
    }
    onSave(raw.trim());
  }
  function splitPasted(value) {
    const parsedPiece = splitComparison(value);
    if (parsedPiece !== null && parsedPiece.op !== "") {
      updateDraft({ left: parsedPiece.left, op: parsedPiece.op, right: parsedPiece.right });
      return;
    }
    updateDraft({ left: value });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
    Dialog,
    {
      open: true,
      className: "dsh-trigger-dialog-filter-editor",
      title: t("filterEditor.title"),
      subtitle: context,
      onClose,
      closeLabel: t("common.close"),
      footer: /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(import_jsx_runtime16.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Button, { onClick: onClose, children: t("config.exit") }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Button, { variant: "primary", onClick: save, children: t("config.save") })
      ] }),
      children: /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dsh-trigger-editor", children: [
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Field, { label: t("filterEditor.mode"), htmlFor: "dsh-trigger-filter-mode", children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
          Select,
          {
            id: "dsh-trigger-filter-mode",
            value: mode,
            options: modeOptions,
            onChange: (event) => setMode(event.target.value)
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "dsh-trigger-editor-list", role: "list", "aria-label": t("filterEditor.title"), children: conditions.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dsh-trigger-field-hint", children: t("filterEditor.empty") }) : conditions.map((condition, index) => /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(
          "div",
          {
            className: `dsh-trigger-editor-row dsh-trigger-filter-row${editingIndex === index ? " is-editing" : ""}`,
            role: "listitem",
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(
                "button",
                {
                  type: "button",
                  className: "dsh-trigger-editor-row-main dsh-trigger-filter-row-main",
                  title: t("filterEditor.rowHint"),
                  onClick: () => editCondition(index),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "dsh-trigger-editor-value", children: condition.left }),
                    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "dsh-trigger-filter-op", children: condition.op }),
                    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "dsh-trigger-editor-value", children: condition.right })
                  ]
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
                Button,
                {
                  variant: "quiet",
                  "aria-label": `${t("filterEditor.remove")} #${index + 1}`,
                  onClick: () => removeCondition(index),
                  children: "\xD7"
                }
              )
            ]
          },
          `${condition.left}:${condition.op}:${condition.right}:${index}`
        )) }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dsh-trigger-editor-add", children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "dsh-trigger-field-label", children: t("filterEditor.addTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dsh-trigger-filter-inputs", children: [
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
              Input,
              {
                "aria-label": t("filterEditor.left"),
                placeholder: t("filterEditor.left"),
                value: draft.left,
                onChange: (event) => splitPasted(event.target.value)
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
              Select,
              {
                "aria-label": t("filterEditor.op"),
                value: draft.op,
                options: operatorOptions,
                onChange: (event) => updateDraft({ op: event.target.value })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
              Input,
              {
                "aria-label": t("filterEditor.right"),
                placeholder: t("filterEditor.right"),
                value: draft.right,
                onChange: (event) => updateDraft({ right: event.target.value })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Button, { variant: "primary", onClick: () => {
              commitCondition();
            }, children: editingIndex === null ? t("filterEditor.add") : t("filterEditor.update") }),
            editingIndex === null ? null : /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Button, { variant: "quiet", onClick: resetForm, children: t("filterEditor.cancelEdit") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dsh-trigger-field-hint", children: t("filterEditor.hint") }),
          errorKey === null ? null : /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dsh-trigger-field-error", role: "alert", children: t(errorKey) })
        ] }),
        conditions.length === 0 && raw.trim() !== "" ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "dsh-trigger-editor-raw", children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
          Field,
          {
            label: t("filterEditor.rawTitle"),
            htmlFor: "dsh-trigger-filter-raw",
            hint: t("filterEditor.rawHint"),
            children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
              Textarea,
              {
                id: "dsh-trigger-filter-raw",
                className: "dsh-trigger-code-input",
                rows: 3,
                value: raw,
                onChange: (event) => setRaw(event.target.value)
              }
            )
          }
        ) }) : null
      ] })
    }
  );
}

// src/client/tasks/TriggerFields.jsx
var import_react12 = require("react");
var import_jsx_runtime17 = require("react/jsx-runtime");
var RANDOM_KINDS = Object.freeze([
  Object.freeze({ value: "", labelKey: "common.none" }),
  Object.freeze({ value: "uniform", labelKey: "summary.randomKind.uniform" }),
  Object.freeze({ value: "normal", labelKey: "summary.randomKind.normal" }),
  Object.freeze({ value: "exponential", labelKey: "summary.randomKind.exponential" })
]);
var KEYWORD_SOURCES = Object.freeze([
  Object.freeze({ value: "both", labelKey: "keywordSource.both" }),
  Object.freeze({ value: "user", labelKey: "keywordSource.user" }),
  Object.freeze({ value: "assistant", labelKey: "keywordSource.assistant" })
]);
function TriggerFields({
  form,
  errors,
  t,
  setTrigger,
  setFormField,
  showTypeSelect = true,
  eventRows = void 0,
  onEventRowsChange = void 0
}) {
  const uid = (0, import_react12.useId)();
  const trigger = form.trigger ?? {};
  const type = form.triggerType;
  function errorOf(key) {
    const value = errors[key];
    return typeof value === "string" && value !== "" ? t(value) : void 0;
  }
  const triggerOptions = TRIGGER_TYPES.map((option) => ({
    value: option,
    label: t(`triggerType.${option}`)
  }));
  const randomOptions = RANDOM_KINDS.map((option) => ({
    value: option.value,
    label: t(option.labelKey)
  }));
  const keywordSourceOptions = KEYWORD_SOURCES.map((option) => ({
    value: option.value,
    label: t(option.labelKey)
  }));
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-trigger-fields", children: [
    showTypeSelect ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.triggerType"), htmlFor: `${uid}-type`, required: true, error: errorOf("triggerType"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      Select,
      {
        id: `${uid}-type`,
        "data-autofocus": "true",
        value: type,
        options: triggerOptions,
        onChange: (event) => setFormField("triggerType", event.target.value)
      }
    ) }) : null,
    type === "at" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(import_jsx_runtime17.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-trigger-field-label", children: t("field.atMode") }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-seg", role: "group", "aria-label": t("field.atMode"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            "button",
            {
              type: "button",
              className: "dsh-trigger-seg-btn",
              "aria-pressed": form.atMode !== "relative",
              onClick: () => setFormField("atMode", "absolute"),
              children: t("field.atAbsolute")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            "button",
            {
              type: "button",
              className: "dsh-trigger-seg-btn",
              "aria-pressed": form.atMode === "relative",
              onClick: () => setFormField("atMode", "relative"),
              children: t("field.atRelative")
            }
          )
        ] })
      ] }),
      form.atMode === "relative" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        Field,
        {
          label: t("field.relativeMs"),
          htmlFor: `${uid}-relative`,
          hint: t("field.rangeHint"),
          required: true,
          error: errorOf("trigger.relativeMs"),
          children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            DurationInput,
            {
              id: `${uid}-relative`,
              min: 1,
              t,
              value: trigger.relativeMs ?? "",
              onChange: (value) => setTrigger("relativeMs", value)
            }
          )
        }
      ) : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.at"), htmlFor: `${uid}-at`, required: true, error: errorOf("trigger.at"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        DateTimeInput,
        {
          id: `${uid}-at`,
          value: trigger.at ?? "",
          onChange: (event) => setTrigger("at", event.target.value)
        }
      ) }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("p", { className: "dsh-trigger-field-hint", children: t("form.atOnceHint") })
    ] }) : null,
    type === "after" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      Field,
      {
        label: t("field.afterDelayMs"),
        htmlFor: `${uid}-after-delay`,
        hint: t("field.rangeHint"),
        required: true,
        error: errorOf("trigger.delayMs"),
        children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          DurationInput,
          {
            id: `${uid}-after-delay`,
            min: 1e3,
            t,
            value: trigger.delayMs ?? "",
            onChange: (value) => setTrigger("delayMs", value)
          }
        )
      }
    ) : null,
    type === "periodic" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(import_jsx_runtime17.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        Field,
        {
          label: t("field.intervalMs"),
          htmlFor: `${uid}-interval`,
          hint: t("field.rangeHint"),
          required: true,
          error: errorOf("trigger.intervalMs"),
          children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            DurationInput,
            {
              id: `${uid}-interval`,
              min: 1e3,
              t,
              value: trigger.intervalMs ?? "",
              onChange: (value) => setTrigger("intervalMs", value)
            }
          )
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.jitterMs"), htmlFor: `${uid}-jitter`, error: errorOf("trigger.jitterMs"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        DurationInput,
        {
          id: `${uid}-jitter`,
          min: 0,
          t,
          value: trigger.jitterMs ?? "",
          onChange: (value) => setTrigger("jitterMs", value)
        }
      ) })
    ] }) : null,
    type === "periodic" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(import_jsx_runtime17.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        Field,
        {
          label: t("field.randomKind"),
          htmlFor: `${uid}-random-kind`,
          hint: t("field.randomHintPeriodic"),
          error: errorOf("trigger.randomKind"),
          children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            Select,
            {
              id: `${uid}-random-kind`,
              value: trigger.randomKind ?? "",
              options: randomOptions,
              onChange: (event) => setTrigger("randomKind", event.target.value)
            }
          )
        }
      ),
      trigger.randomKind === "uniform" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-form-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.randomMinMs"), htmlFor: `${uid}-random-min`, required: true, error: errorOf("trigger.randomMinMs"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          DurationInput,
          {
            id: `${uid}-random-min`,
            min: 1,
            t,
            value: trigger.randomMinMs ?? "",
            onChange: (value) => setTrigger("randomMinMs", value)
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.randomMaxMs"), htmlFor: `${uid}-random-max`, required: true, error: errorOf("trigger.randomMaxMs"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          DurationInput,
          {
            id: `${uid}-random-max`,
            min: 1,
            t,
            value: trigger.randomMaxMs ?? "",
            onChange: (value) => setTrigger("randomMaxMs", value)
          }
        ) })
      ] }) : null,
      trigger.randomKind === "normal" || trigger.randomKind === "exponential" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-form-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.randomMeanMs"), htmlFor: `${uid}-random-mean`, required: true, error: errorOf("trigger.randomMeanMs"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          DurationInput,
          {
            id: `${uid}-random-mean`,
            min: 1,
            t,
            value: trigger.randomMeanMs ?? "",
            onChange: (value) => setTrigger("randomMeanMs", value)
          }
        ) }),
        trigger.randomKind === "normal" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.randomStddevMs"), htmlFor: `${uid}-random-stddev`, required: true, error: errorOf("trigger.randomStddevMs"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          DurationInput,
          {
            id: `${uid}-random-stddev`,
            min: 0,
            t,
            value: trigger.randomStddevMs ?? "",
            onChange: (value) => setTrigger("randomStddevMs", value)
          }
        ) }) : null
      ] }) : null
    ] }) : null,
    type === "cron" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.expression"), htmlFor: `${uid}-cron`, required: true, error: errorOf("trigger.expression"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      Input,
      {
        id: `${uid}-cron`,
        className: "dsh-trigger-code-input",
        spellCheck: false,
        placeholder: "0 9 * * *",
        value: trigger.expression ?? "",
        onChange: (event) => setTrigger("expression", event.target.value)
      }
    ) }) : null,
    type === "event" ? Array.isArray(eventRows) && typeof onEventRowsChange === "function" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-field", children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { className: "dsh-trigger-field-label", children: [
        t("config.events"),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-trigger-field-required", "aria-hidden": "true", children: "*" })
      ] }),
      errorOf("trigger.events") === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("p", { className: "dsh-trigger-field-error", role: "alert", children: errorOf("trigger.events") }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "dsh-trigger-event-rows", children: eventRows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-event-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Input,
          {
            "aria-label": `${t("config.events")} #${index + 1}`,
            placeholder: t("config.eventsPlaceholder"),
            value: row,
            onChange: (event) => {
              const next = eventRows.map((item, position) => position === index ? event.target.value : item);
              onEventRowsChange(next);
            }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Button,
          {
            variant: "quiet",
            "aria-label": `${t("form.removeAction")} #${index + 1}`,
            onClick: () => {
              const next = eventRows.filter((_, position) => position !== index);
              onEventRowsChange(next.length === 0 ? [""] : next);
            },
            children: "\xD7"
          }
        )
      ] }, index)) }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(Button, { variant: "quiet", onClick: () => onEventRowsChange([...eventRows, ""]), children: [
        "+ ",
        t("config.addEvent")
      ] }) })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.events"), htmlFor: `${uid}-events`, required: true, error: errorOf("trigger.events"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      Textarea,
      {
        id: `${uid}-events`,
        rows: 3,
        value: trigger.eventsText ?? "",
        onChange: (event) => setTrigger("eventsText", event.target.value)
      }
    ) }) : null,
    type === "variable" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.variableName"), htmlFor: `${uid}-var`, required: true, error: errorOf("trigger.name"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      Input,
      {
        id: `${uid}-var`,
        value: trigger.name ?? "",
        onChange: (event) => setTrigger("name", event.target.value)
      }
    ) }) : null,
    type === "keyword" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(import_jsx_runtime17.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        Field,
        {
          label: t("field.keywords"),
          htmlFor: `${uid}-keywords`,
          hint: t("field.keywordsHint"),
          required: true,
          error: errorOf("trigger.keywords"),
          children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            Textarea,
            {
              id: `${uid}-keywords`,
              rows: 4,
              placeholder: t("field.keywordsPlaceholder"),
              value: trigger.keywordsText ?? "",
              onChange: (event) => setTrigger("keywordsText", event.target.value)
            }
          )
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        Field,
        {
          label: t("field.keywordSource"),
          htmlFor: `${uid}-keyword-source`,
          error: errorOf("trigger.keywordSource"),
          children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            Select,
            {
              id: `${uid}-keyword-source`,
              value: trigger.keywordSource ?? "both",
              options: keywordSourceOptions,
              onChange: (event) => setTrigger("keywordSource", event.target.value)
            }
          )
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "dsh-trigger-field", children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        Checkbox,
        {
          label: t("field.caseSensitive"),
          checked: trigger.caseSensitive === true,
          onChange: (checked) => setTrigger("caseSensitive", checked)
        }
      ) }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        Field,
        {
          label: t("field.cooldownTurns"),
          htmlFor: `${uid}-cooldown-turns`,
          hint: t("field.cooldownTurnsHint"),
          error: errorOf("trigger.cooldownTurns"),
          children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
            NumberInput,
            {
              id: `${uid}-cooldown-turns`,
              min: 0,
              max: 1e3,
              value: trigger.cooldownTurns ?? "",
              onChange: (event) => setTrigger("cooldownTurns", event.target.value)
            }
          )
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("p", { className: "dsh-trigger-field-hint", children: t("form.keywordHint") })
    ] }) : null,
    type === "shell" || type === "web" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(import_jsx_runtime17.Fragment, { children: [
      type === "shell" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(import_jsx_runtime17.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.command"), htmlFor: `${uid}-command`, required: true, error: errorOf("trigger.command"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Textarea,
          {
            id: `${uid}-command`,
            rows: 2,
            className: "dsh-trigger-code-input",
            spellCheck: false,
            value: trigger.command ?? "",
            onChange: (event) => setTrigger("command", event.target.value)
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.cwd"), htmlFor: `${uid}-cwd`, children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Input,
          {
            id: `${uid}-cwd`,
            value: trigger.cwd ?? "",
            onChange: (event) => setTrigger("cwd", event.target.value)
          }
        ) })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.url"), htmlFor: `${uid}-url`, required: true, error: errorOf("trigger.url"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        Input,
        {
          id: `${uid}-url`,
          type: "url",
          placeholder: "https://example.com/health",
          value: trigger.url ?? "",
          onChange: (event) => setTrigger("url", event.target.value)
        }
      ) }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-form-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Field,
          {
            label: t("field.intervalMs"),
            htmlFor: `${uid}-probe-interval`,
            hint: t("field.rangeHint"),
            required: true,
            error: errorOf("trigger.intervalMs"),
            children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
              DurationInput,
              {
                id: `${uid}-probe-interval`,
                min: 1e3,
                t,
                value: trigger.intervalMs ?? "",
                onChange: (value) => setTrigger("intervalMs", value)
              }
            )
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.timeoutMs"), htmlFor: `${uid}-timeout`, error: errorOf("trigger.timeoutMs"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          DurationInput,
          {
            id: `${uid}-timeout`,
            min: 1,
            t,
            value: trigger.timeoutMs ?? "",
            onChange: (value) => setTrigger("timeoutMs", value)
          }
        ) }),
        type === "web" ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.maxBytes"), htmlFor: `${uid}-max-bytes`, error: errorOf("trigger.maxBytes"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          NumberInput,
          {
            id: `${uid}-max-bytes`,
            min: 1,
            value: trigger.maxBytes ?? "",
            onChange: (event) => setTrigger("maxBytes", event.target.value)
          }
        ) }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.condition"), htmlFor: `${uid}-condition`, children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
        Textarea,
        {
          id: `${uid}-condition`,
          rows: 2,
          className: "dsh-trigger-code-input",
          spellCheck: false,
          value: trigger.condition ?? "",
          onChange: (event) => setTrigger("condition", event.target.value)
        }
      ) }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Checkbox,
          {
            label: t("field.once"),
            checked: trigger.once === true,
            onChange: (checked) => setTrigger("once", checked)
          }
        ),
        trigger.once === true ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("p", { className: "dsh-trigger-field-hint", children: t("form.probeOnceHint") }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          Checkbox,
          {
            label: t("field.burst"),
            checked: trigger.burstEnabled === true,
            onChange: (checked) => setTrigger("burstEnabled", checked)
          }
        ),
        trigger.burstEnabled === true ? /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("p", { className: "dsh-trigger-field-hint", children: t("form.burstHint") }) : null
      ] }),
      trigger.burstEnabled === true ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-trigger-form-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.burstIntervalMs"), htmlFor: `${uid}-burst-interval`, error: errorOf("trigger.burstIntervalMs"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          DurationInput,
          {
            id: `${uid}-burst-interval`,
            min: 1,
            t,
            value: trigger.burstIntervalMs ?? "",
            onChange: (value) => setTrigger("burstIntervalMs", value)
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Field, { label: t("field.burstWindowMs"), htmlFor: `${uid}-burst-window`, error: errorOf("trigger.burstWindowMs"), children: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          DurationInput,
          {
            id: `${uid}-burst-window`,
            min: 1,
            t,
            value: trigger.burstWindowMs ?? "",
            onChange: (value) => setTrigger("burstWindowMs", value)
          }
        ) })
      ] }) : null
    ] }) : null
  ] });
}

// src/client/tasks/TriggerConfigDialog.jsx
var import_jsx_runtime18 = require("react/jsx-runtime");
function TriggerConfigDialog({
  mode,
  scope,
  sessionId = null,
  sessionLabel: sessionLabel3 = null,
  taskId = null,
  remote = void 0,
  store = null,
  t,
  onClose,
  onSaved = void 0,
  onOpenRecords = void 0
}) {
  const confirmation = useConfirm();
  const [dialogState, setDialogState] = (0, import_react13.useState)(() => initialDialogState(mode));
  const [form, setForm] = (0, import_react13.useState)(
    () => dialogState.mode === "create" ? createEmptyForm({ scope, sessionId }) : null
  );
  const [initialForm, setInitialForm] = (0, import_react13.useState)(() => form);
  const [eventRows, setEventRows] = (0, import_react13.useState)(() => eventRowsFromText(form?.trigger?.eventsText));
  const [actionText, setActionText] = (0, import_react13.useState)(() => actionsText(form?.actions));
  const [actionTextEdited, setActionTextEdited] = (0, import_react13.useState)(false);
  const [loadStatus, setLoadStatus] = (0, import_react13.useState)(dialogState.mode === "create" ? "ready" : "loading");
  const [loadError, setLoadError] = (0, import_react13.useState)(null);
  const [errors, setErrors] = (0, import_react13.useState)({});
  const [serverError, setServerError] = (0, import_react13.useState)(null);
  const [submitting, setSubmitting] = (0, import_react13.useState)(false);
  const [reload, setReload] = (0, import_react13.useState)(0);
  const [confirmClose, setConfirmClose] = (0, import_react13.useState)(false);
  const [actionEditorOpen, setActionEditorOpen] = (0, import_react13.useState)(false);
  const [filterEditorOpen, setFilterEditorOpen] = (0, import_react13.useState)(false);
  const chrome = dialogChrome(dialogState);
  const readonly = chrome.readonly;
  const targetScope = form?.scope === "session" ? "session" : "global";
  const targetSessionId = targetScope === "session" ? form.sessionId : null;
  const readScope2 = scope === "session" && typeof sessionId === "string" && sessionId !== "" ? "session" : "global";
  const readSessionId = readScope2 === "session" ? sessionId : null;
  const dirty = form !== null && initialForm !== null && isFormDirty(form, initialForm);
  const remoteReady = hasRemoteMethod(remote, "task");
  (0, import_react13.useEffect)(() => {
    if (dialogState.mode !== "view") return void 0;
    if (typeof taskId !== "string" || taskId === "" || !remoteReady) {
      if (!remoteReady) {
        setLoadStatus("error");
        setLoadError(normalizeRemoteError(new Error("remote.task is unavailable")));
      }
      return void 0;
    }
    let cancelled = false;
    setLoadStatus("loading");
    setLoadError(null);
    const request = readScope2 === "session" ? { scope: "session", sessionId: readSessionId, taskId } : { scope: "global", taskId };
    Promise.resolve().then(() => remote.task(request)).then((detail) => {
      if (cancelled) return;
      const next = formFromDetail(detail);
      setForm(next);
      setInitialForm(next);
      setEventRows(eventRowsFromText(next.trigger?.eventsText));
      setActionText(actionsText(next.actions));
      setActionTextEdited(false);
      setLoadStatus("ready");
    }).catch((failure) => {
      if (cancelled) return;
      const normalized = normalizeRemoteError(failure);
      if (normalized?.code === "trigger/not-found") {
        setLoadStatus("missing");
        setLoadError(normalized);
        try {
          store?.refreshNow?.();
        } catch {
        }
        return;
      }
      setLoadStatus("error");
      setLoadError(normalized);
    });
    return () => {
      cancelled = true;
    };
  }, [dialogState.mode, taskId, remoteReady, reload, readScope2, readSessionId, remote]);
  function errorOf(key) {
    const value = errors[key];
    if (typeof value !== "string" || value === "") return void 0;
    return value.startsWith("validation.") || value.startsWith("form.") ? t(value) : value;
  }
  function update(patch) {
    setForm((previous) => previous === null ? previous : { ...previous, ...patch });
    setServerError(null);
  }
  function clearAndUpdate(patch, fields) {
    setErrors((previous) => {
      const next = { ...previous };
      for (const field of fields) delete next[field];
      return next;
    });
    update(patch);
  }
  function setTrigger(key, value) {
    clearAndUpdate(
      { trigger: { ...form.trigger, [key]: value } },
      key === "eventsText" ? ["trigger.events"] : [`trigger.${key}`]
    );
  }
  function setFormField(key, value) {
    const fields = key === "triggerType" ? Object.keys(errors).filter((field) => field === "triggerType" || field.startsWith("trigger.")) : [key];
    clearAndUpdate({ [key]: value }, fields);
  }
  function changeActionText(text4) {
    setActionText(text4);
    setActionTextEdited(true);
    setServerError(null);
    setErrors((previous) => {
      const next = { ...previous };
      delete next.actions;
      return next;
    });
    const parsed = parseActionsText(text4);
    if (parsed.ok === true) {
      setForm((previous) => previous === null ? previous : { ...previous, actions: parsed.actions });
    }
  }
  function changeEventRows(rows) {
    const { events, duplicate } = eventRowsToEvents(rows);
    setEventRows(rows.length === 0 ? [""] : rows);
    setErrors((previous) => {
      const next = { ...previous };
      if (duplicate) next["trigger.events"] = "validation.events";
      else delete next["trigger.events"];
      return next;
    });
    update({ trigger: { ...form.trigger, eventsText: events.join("\n") } });
  }
  function transition(action) {
    setDialogState((previous) => reduceDialogState(previous, action));
  }
  function requestClose() {
    if (submitting) return;
    if (actionEditorOpen) {
      setActionEditorOpen(false);
      return;
    }
    if (filterEditorOpen) {
      setFilterEditorOpen(false);
      return;
    }
    if (dirty) {
      setConfirmClose(true);
      return;
    }
    onClose();
  }
  async function save() {
    if (form === null || submitting) return;
    const checked = validateDialogForm(form, {
      editing: dialogState.mode === "view",
      initialName: initialForm?.name,
      actionText: actionTextEdited ? actionText : void 0
    });
    if (!checked.ok) {
      setErrors(checked.errors);
      setServerError(null);
      return;
    }
    setErrors({});
    setServerError(null);
    setSubmitting(true);
    try {
      if (dialogState.mode === "create") {
        const { request: request2 } = buildCreateRequest({ form, scope: targetScope, sessionId: targetSessionId });
        const outcome2 = await runTaskCreate({ remote, store, request: request2 });
        if (outcome2.ok === true) {
          onSaved?.(outcome2.value?.task ?? outcome2.value);
          onClose();
        } else {
          setServerError(outcome2.error);
          const field2 = fieldForServerMessage(outcome2.error?.message);
          if (field2 !== null) setErrors({ [field2]: t("form.submitError") });
        }
        return;
      }
      const { request } = buildUpdateRequest({
        form,
        scope: targetScope,
        sessionId: targetSessionId,
        taskId: form.taskId ?? taskId
      });
      const outcome = await runTaskWrite({
        remote,
        store,
        confirm: confirmation.confirm,
        method: "updateTask",
        request,
        confirmParams: {
          name: displayName(form, taskId),
          target: confirmTarget(targetScope, targetSessionId, t, sessionLabel3)
        }
      });
      if (outcome.ok === true) {
        onSaved?.(outcome.value?.task ?? outcome.value);
        const saved = outcome.value?.task;
        if (saved !== null && saved !== void 0 && typeof saved === "object") {
          const next = formFromDetail(saved);
          setForm(next);
          setInitialForm(next);
          setEventRows(eventRowsFromText(next.trigger?.eventsText));
          setActionText(actionsText(next.actions));
          setLoadStatus("ready");
        } else {
          setInitialForm(form);
          setReload((value) => value + 1);
        }
        setErrors({});
        setServerError(null);
        transition("save");
        return;
      }
      if (outcome.cancelled === true) return;
      if (outcome.error?.code === "trigger/not-found") {
        setLoadStatus("missing");
        setLoadError(outcome.error);
        try {
          store?.refreshNow?.();
        } catch {
        }
        return;
      }
      setServerError(outcome.error);
      const field = fieldForServerMessage(outcome.error?.message);
      if (field !== null) setErrors({ [field]: t("form.submitError") });
    } finally {
      setSubmitting(false);
    }
  }
  async function remove() {
    if (submitting || form === null) return;
    setSubmitting(true);
    setServerError(null);
    try {
      const outcome = await runTaskWrite({
        remote,
        store,
        confirm: confirmation.confirm,
        method: "deleteTask",
        request: targetScope === "session" ? { scope: "session", sessionId: targetSessionId, taskId } : { scope: "global", taskId },
        confirmParams: {
          name: displayName(form, taskId),
          target: confirmTarget(targetScope, targetSessionId, t, sessionLabel3)
        }
      });
      if (outcome.ok === true) {
        onSaved?.(void 0);
        onClose();
        return;
      }
      if (outcome.cancelled === true) return;
      setServerError(outcome.error);
    } finally {
      setSubmitting(false);
    }
  }
  const taskLabel2 = typeof form?.name === "string" && form.name.trim() !== "" ? form.name.trim() : t("config.untitledTask");
  const scopeText = targetScope === "global" ? t("scope.globalFixed") : t("config.sessionLine", {
    label: sessionLabel3 !== null && sessionLabel3 !== void 0 && sessionLabel3 !== "" ? sessionLabel3 : t("sessionPanel.untitled")
  });
  const typeOptions = TRIGGER_TYPES.map((type) => ({ value: type, label: t(`triggerType.${type}`) }));
  if (dialogState.mode === "view" && loadStatus === "loading") {
    return /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Dialog, { open: true, title: t("config.viewTitle"), onClose: requestClose, closeLabel: t("config.exit"), children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Loading, { label: t("loading.dashboard"), lines: 5 }) });
  }
  if (dialogState.mode === "view" && loadStatus === "missing") {
    return /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Dialog, { open: true, title: t("config.viewTitle"), onClose, closeLabel: t("config.exit"), children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
      Empty,
      {
        title: t("detail.deletedTitle"),
        description: t("detail.deletedByOneShot"),
        action: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "primary", onClick: onClose, children: t("config.exit") })
      }
    ) });
  }
  if (dialogState.mode === "view" && loadStatus === "error") {
    return /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Dialog, { open: true, title: t("config.viewTitle"), onClose: requestClose, closeLabel: t("config.exit"), children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
      ErrorBar,
      {
        error: loadError,
        label: errorLabel(t, loadError?.code),
        onRetry: () => setReload((value) => value + 1),
        retryLabel: t("common.retry")
      }
    ) });
  }
  if (form === null) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)(import_jsx_runtime18.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
      Dialog,
      {
        open: true,
        className: "dsh-trigger-config-dialog",
        initialFocusSelector: "[data-config-focus]",
        title: t(chrome.titleKey),
        subtitle: scopeText,
        onClose: requestClose,
        closeLabel: t("config.exit"),
        headExtra: chrome.canDelete ? /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "dsh-trigger-config-head-extra", children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "quiet", className: "dsh-trigger-btn-danger", disabled: submitting, onClick: () => {
          void remove();
        }, children: t("config.delete") }) }) : null,
        footer: /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)(import_jsx_runtime18.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
            Button,
            {
              variant: "quiet",
              disabled: submitting || taskId === null || taskId === void 0,
              onClick: () => {
                onOpenRecords?.(taskId ?? form.taskId ?? null);
                onClose();
              },
              children: t("config.records")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dsh-trigger-config-foot-spacer" }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { onClick: requestClose, disabled: submitting, children: t("config.exit") }),
          chrome.canEdit ? /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "primary", disabled: submitting, onClick: () => transition("edit"), children: t("config.edit") }) : null,
          chrome.canSave ? /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Button, { variant: "primary", disabled: submitting, onClick: () => {
            void save();
          }, children: submitting ? t("form.submitting") : t("config.save") }) : null
        ] }),
        children: /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dsh-trigger-config", children: [
          serverError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(ErrorBar, { error: serverError, label: errorLabel(t, serverError.code) }),
          Object.keys(errors).length === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dsh-trigger-form-invalid", role: "alert", children: t("form.invalidTitle") }),
          /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)(
            "fieldset",
            {
              className: `dsh-trigger-config-fields${readonly ? " dsh-trigger-config-readonly" : ""}`,
              disabled: readonly || submitting,
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("section", { className: "dsh-trigger-config-section", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("h3", { className: "dsh-trigger-config-section-title", children: t("config.sectionTrigger") }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Field, { label: t("config.name"), htmlFor: "dsh-trigger-config-name", hint: t("config.namePlaceholder"), error: errorOf("name"), children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                    "input",
                    {
                      id: "dsh-trigger-config-name",
                      "data-config-focus": "true",
                      className: "dsh-trigger-input",
                      value: form.name ?? "",
                      placeholder: displayName(form, taskId) === "\u2014" ? void 0 : displayName(form, taskId),
                      onChange: (event) => setFormField("name", event.target.value)
                    }
                  ) }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "dsh-trigger-field", children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                    Checkbox,
                    {
                      label: t("config.enabled"),
                      checked: form.available !== false,
                      onChange: (checked) => setFormField("available", checked)
                    }
                  ) }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Field, { label: t("config.triggerType"), htmlFor: "dsh-trigger-config-type", required: true, error: errorOf("triggerType"), children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                    Select,
                    {
                      id: "dsh-trigger-config-type",
                      value: form.triggerType,
                      options: typeOptions,
                      onChange: (event) => setFormField("triggerType", event.target.value)
                    }
                  ) }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                    TriggerFields,
                    {
                      form,
                      errors,
                      t,
                      setTrigger,
                      setFormField,
                      showTypeSelect: false,
                      eventRows: form.triggerType === "event" ? eventRows : void 0,
                      onEventRowsChange: form.triggerType === "event" ? changeEventRows : void 0
                    }
                  )
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("section", { className: "dsh-trigger-config-section", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("h3", { className: "dsh-trigger-config-section-title", children: t("config.sectionFilter") }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dsh-trigger-field", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dsh-trigger-field-label", children: t("config.filter") }),
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                      CodeInput,
                      {
                        "aria-label": t("config.filterExpression"),
                        rows: 3,
                        value: form.filter ?? "",
                        placeholder: t("config.filterPlaceholder"),
                        spellCheck: false,
                        onChange: (event) => clearAndUpdate({ filter: event.target.value }, ["filter"])
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dsh-trigger-field-hint", children: t("config.filterVisualHint") }),
                    errorOf("filter") === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dsh-trigger-field-error", role: "alert", children: errorOf("filter") }),
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                      Button,
                      {
                        variant: "quiet",
                        disabled: readonly || submitting,
                        onClick: () => setFilterEditorOpen(true),
                        children: t("config.openFilterEditor")
                      }
                    ) })
                  ] })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("section", { className: "dsh-trigger-config-section", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("h3", { className: "dsh-trigger-config-section-title", children: t("config.sectionDelay") }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "dsh-trigger-field", children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Field, { label: t("config.delay"), htmlFor: "dsh-trigger-config-delay", error: errorOf("delayMs"), children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                    DurationInput,
                    {
                      id: "dsh-trigger-config-delay",
                      min: 0,
                      t,
                      value: form.delayMs ?? "",
                      onChange: (value) => clearAndUpdate({ delayMs: value }, ["delayMs"])
                    }
                  ) }) })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("section", { className: "dsh-trigger-config-section", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("h3", { className: "dsh-trigger-config-section-title", children: t("config.sectionActions") }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dsh-trigger-field", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                      Checkbox,
                      {
                        label: t("form.deliveryHint"),
                        checked: form.deliveryHint !== false,
                        onChange: (checked) => setFormField("deliveryHint", checked)
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dsh-trigger-field-hint", children: t("form.deliveryHintHint") })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dsh-trigger-field", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dsh-trigger-field-label", children: t("config.actions") }),
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                      CodeInput,
                      {
                        "aria-label": t("config.actionsExpression"),
                        rows: 5,
                        value: actionText,
                        placeholder: t("config.actionsPlaceholder"),
                        spellCheck: false,
                        onChange: (event) => changeActionText(event.target.value)
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dsh-trigger-field-hint", children: t("config.actionsVisualHint") }),
                    errorOf("actions") === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("p", { className: "dsh-trigger-field-error", role: "alert", children: errorOf("actions") }),
                    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
                      Button,
                      {
                        variant: "quiet",
                        disabled: readonly || submitting,
                        onClick: () => setActionEditorOpen(true),
                        children: t("config.openActionEditor")
                      }
                    ) })
                  ] })
                ] })
              ]
            }
          )
        ] })
      }
    ),
    actionEditorOpen && form !== null ? /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
      ActionEditorDialog,
      {
        actions: form.actions,
        scope: targetScope,
        sessionId: targetSessionId,
        remote,
        taskLabel: taskLabel2,
        sessionLabel: sessionLabel3,
        t,
        onClose: () => setActionEditorOpen(false),
        onSave: (actions) => {
          setActionEditorOpen(false);
          setActionText(actionsText(actions));
          setActionTextEdited(false);
          update({ actions });
          setErrors((previous) => {
            const next = { ...previous };
            delete next.actions;
            return next;
          });
        }
      }
    ) : null,
    filterEditorOpen && form !== null ? /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
      FilterEditorDialog,
      {
        filter: form.filter ?? "",
        scope: targetScope,
        taskLabel: taskLabel2,
        sessionLabel: sessionLabel3,
        t,
        onClose: () => setFilterEditorOpen(false),
        onSave: (source) => {
          setFilterEditorOpen(false);
          clearAndUpdate({ filter: source }, ["filter"]);
        }
      }
    ) : null,
    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
      ConfirmDialog,
      {
        open: confirmation.pending !== null,
        title: t("confirm.title"),
        message: t(
          confirmation.pending?.params?.messageKey ?? confirmKeyForAction(confirmation.pending?.action),
          confirmation.pending?.params ?? {}
        ),
        confirmLabel: t("confirm.confirm"),
        cancelLabel: t("confirm.cancel"),
        closeLabel: t("config.exit"),
        onConfirm: () => confirmation.resolve(true),
        onCancel: () => confirmation.resolve(false),
        tone: "danger"
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
      ConfirmDialog,
      {
        open: confirmClose,
        title: t("config.unsavedTitle"),
        message: t("config.unsavedDescription"),
        confirmLabel: t("config.unsavedConfirm"),
        cancelLabel: t("config.unsavedCancel"),
        closeLabel: t("config.exit"),
        onConfirm: () => {
          setConfirmClose(false);
          onClose();
        },
        onCancel: () => setConfirmClose(false),
        tone: "danger"
      }
    )
  ] });
}

// src/client/tasks/TasksTab.jsx
var import_react14 = require("react");
var import_jsx_runtime19 = require("react/jsx-runtime");
function TasksTab({
  store,
  remote,
  snapshot,
  t,
  locale,
  sessionId = null,
  sessionLabel: sessionLabel3 = null,
  includeGlobal = true,
  hideToolbarCreate = false,
  onCreateTask = void 0,
  openTaskDetail = void 0
}) {
  const now = useNow(3e4);
  const confirmation = useConfirm();
  const [filters, setFilters] = (0, import_react14.useState)({ types: [], status: "all", query: "", sort: "nextAt" });
  const [reload, setReload] = (0, import_react14.useState)(0);
  const [notice, setNotice] = (0, import_react14.useState)(null);
  const [error, setError] = (0, import_react14.useState)(null);
  const [busyId, setBusyId] = (0, import_react14.useState)(null);
  const scope = snapshot?.scope === "session" ? "session" : "global";
  const remoteReady = hasRemoteMethod(remote, "catalog");
  const scopeSessionId = scope === "session" ? snapshot?.sessionId ?? sessionId ?? null : null;
  const canUseSessionScope = scope === "session" && typeof scopeSessionId === "string" && scopeSessionId !== "";
  const request = (0, import_react14.useMemo)(() => {
    if (canUseSessionScope) {
      return { scope: "session", sessionId: scopeSessionId, includeGlobal };
    }
    return { scope: "global" };
  }, [canUseSessionScope, scopeSessionId, includeGlobal]);
  const requestKey = `${scope}:${scopeSessionId ?? ""}:${includeGlobal === false ? "own" : "all"}`;
  const revision = typeof snapshot?.revision === "number" ? snapshot.revision : 0;
  const refreshEpoch = typeof snapshot?.refreshEpoch === "number" ? snapshot.refreshEpoch : 0;
  const catalogState = useAsync(
    async () => {
      if (!hasRemoteMethod(remote, "catalog")) return null;
      return { key: requestKey, value: await remote.catalog(request) };
    },
    [remote, request, requestKey, revision, refreshEpoch, reload],
    { initial: null }
  );
  (0, import_react14.useEffect)(() => {
    if (notice === null) return void 0;
    const timer = setTimeout(() => setNotice(null), 4e3);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!remoteReady) {
    return /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      Empty,
      {
        title: t("tasks.unavailableTitle"),
        description: t("tasks.unavailableDescription")
      }
    );
  }
  const catalog = catalogState.data !== null && catalogState.data?.key === requestKey ? catalogState.data.value : null;
  const items = Array.isArray(catalog?.items) ? catalog.items : [];
  const visible = filterSortTasks(items, filters);
  const loading = catalog === null && catalogState.status !== "error";
  function targetOf(task) {
    if (typeof task.sessionId !== "string" || task.sessionId === "") {
      return { scope: "global", sessionId: null, taskId: task.taskId };
    }
    return { scope: "session", sessionId: task.sessionId, taskId: task.taskId };
  }
  async function perform(task, key) {
    if (busyId !== null) return;
    setBusyId(task.taskId);
    setError(null);
    try {
      const target = targetOf(task);
      const confirmParams = {
        name: taskLabel(task),
        target: confirmTarget(target.scope, target.sessionId, t, sessionLabel3)
      };
      const outcome = key === "delete" ? await runTaskWrite({
        remote,
        store,
        confirm: confirmation.confirm,
        method: "deleteTask",
        request: target,
        confirmParams
      }) : key === "toggle" ? await runTaskWrite({
        remote,
        store,
        confirm: confirmation.confirm,
        method: "setTaskAvailable",
        request: { ...target, available: task.available !== true },
        confirmParams
      }) : await runTaskWrite({
        remote,
        store,
        confirm: confirmation.confirm,
        method: "runTaskNow",
        request: target,
        confirmParams
      });
      if (outcome.ok === true) {
        setNotice(t(key === "delete" ? "tasks.deleted" : key === "toggle" ? "tasks.toggled" : "tasks.runQueued"));
        setReload((value) => value + 1);
      } else if (outcome.cancelled !== true) {
        setError(outcome.error);
      }
    } finally {
      setBusyId(null);
    }
  }
  function toggleType(type) {
    setFilters((previous) => {
      const types = previous.types.includes(type) ? previous.types.filter((candidate) => candidate !== type) : [...previous.types, type];
      return { ...previous, types };
    });
  }
  function clearFilters() {
    setFilters({ types: [], status: "all", query: "", sort: "nextAt" });
  }
  function openDetail(task) {
    const target = targetOf(task);
    const failure = openFailureKey(openTaskDetail?.(target));
    if (failure !== null) setNotice(t(failure));
  }
  const statusOptions = STATUS_VALUES.map((value) => ({
    value,
    label: t(`tasks.status.${value}`)
  }));
  const sortOptions = SORT_KEYS.map((value) => ({
    value,
    label: t(`tasks.sort.${value}`)
  }));
  const columns = [
    {
      key: "status",
      title: t("tasks.col.status"),
      width: "84px",
      render: (task) => /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("span", { className: "dsh-trigger-status-cell", children: [
        /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
          "span",
          {
            className: `dsh-trigger-dot${task.available === true ? " is-on" : ""}`,
            "aria-hidden": "true"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(Chip, { tone: task.available === true ? "default" : "muted", children: t(task.available === true ? "tasks.status.available" : "tasks.status.paused") })
      ] })
    },
    {
      key: "name",
      title: t("tasks.col.name"),
      render: (task) => /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("span", { className: "dsh-trigger-task-name", children: [
        openTaskDetail === void 0 ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dsh-trigger-task-name-text", children: taskLabel(task) }) : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-trigger-link dsh-trigger-task-name-text",
            onClick: (event) => {
              event.stopPropagation();
              openDetail(task);
            },
            children: taskLabel(task)
          }
        ),
        typeof task.sessionId === "string" && task.sessionId !== "" ? null : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(Chip, { tone: "muted", children: t("tasks.globalBadge") })
      ] })
    },
    {
      key: "type",
      title: t("tasks.col.type"),
      width: "110px",
      render: (task) => /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(Chip, { children: t(`triggerType.${task.triggerType}`) })
    },
    {
      key: "next",
      title: t("tasks.col.next"),
      width: "140px",
      render: (task) => {
        const view = nextRunView(task, now, t);
        return /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
          "span",
          {
            className: `dsh-trigger-row-time${view.expired ? " is-expired" : ""}`,
            title: view.title ?? (task.nextApproximate === true ? t("tasks.approxHint") : void 0),
            children: view.label
          }
        );
      }
    },
    {
      key: "version",
      title: t("tasks.col.version"),
      width: "64px",
      render: (task) => /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dsh-trigger-row-meta", children: `v${task.version ?? 0}` })
    },
    {
      key: "lastRun",
      title: t("tasks.col.lastRun"),
      width: "150px",
      render: (task) => /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dsh-trigger-row-meta", children: typeof task.state?.lastActionTime === "number" ? formatDateTime(task.state.lastActionTime, locale) : t("common.none") })
    },
    {
      key: "actions",
      title: t("tasks.col.actions"),
      width: "220px",
      render: (task) => /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)(
        "span",
        {
          className: "dsh-trigger-task-actions",
          onClick: (event) => event.stopPropagation(),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
              Button,
              {
                variant: "quiet",
                disabled: busyId !== null,
                onClick: () => {
                  void perform(task, "toggle");
                },
                children: t(task.available === true ? "tasks.action.pause" : "tasks.action.enable")
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
              Button,
              {
                variant: "quiet",
                disabled: busyId !== null || task.available !== true,
                onClick: () => {
                  void perform(task, "run");
                },
                children: t("tasks.action.run")
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
              Button,
              {
                variant: "quiet",
                className: "dsh-trigger-btn-danger",
                disabled: busyId !== null,
                onClick: () => {
                  void perform(task, "delete");
                },
                children: t("tasks.action.delete")
              }
            )
          ]
        }
      )
    }
  ];
  return /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "dsh-trigger-tasks", children: [
    /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "dsh-trigger-toolbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "dsh-trigger-toolbar-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "dsh-trigger-type-filter", role: "group", "aria-label": t("tasks.typeFilter"), children: TRIGGER_TYPES.map((type) => /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-trigger-filter-btn",
            "aria-pressed": filters.types.includes(type),
            onClick: () => toggleType(type),
            children: t(`triggerType.${type}`)
          },
          type
        )) }),
        /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("label", { className: "dsh-trigger-filter-labeled", children: [
          /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dsh-trigger-filter-label", children: t("tasks.statusFilter") }),
          /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
            Select,
            {
              "aria-label": t("tasks.statusFilter"),
              value: filters.status,
              options: statusOptions,
              onChange: (event) => setFilters((previous) => ({ ...previous, status: event.target.value }))
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("label", { className: "dsh-trigger-filter-labeled", children: [
          /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dsh-trigger-filter-label", children: t("tasks.sort") }),
          /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
            Select,
            {
              "aria-label": t("tasks.sort"),
              value: filters.sort,
              options: sortOptions,
              onChange: (event) => setFilters((previous) => ({ ...previous, sort: event.target.value }))
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("label", { className: "dsh-trigger-filter-labeled", children: [
          /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dsh-trigger-filter-label", children: t("tasks.search") }),
          /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
            "input",
            {
              type: "search",
              className: "dsh-trigger-input dsh-trigger-search",
              "aria-label": t("tasks.search"),
              placeholder: t("tasks.searchPlaceholder"),
              value: filters.query,
              onChange: (event) => setFilters((previous) => ({ ...previous, query: event.target.value }))
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "dsh-trigger-toolbar-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("span", { className: "dsh-trigger-footnote", children: t("tasks.count", { count: visible.length }) }),
        onCreateTask === void 0 || hideToolbarCreate ? null : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(Button, { variant: "primary", onClick: onCreateTask, children: t("tasks.new") })
      ] })
    ] }),
    error === null ? null : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      ErrorBar,
      {
        error,
        label: errorLabel(t, error.code),
        onRetry: () => setReload((value) => value + 1),
        retryLabel: t("common.retry")
      }
    ),
    notice === null ? null : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("p", { className: "dsh-trigger-notice", role: "status", children: notice }),
    catalogState.status === "error" ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      ErrorBar,
      {
        error: catalogState.error,
        label: errorLabel(t, catalogState.error?.code),
        onRetry: () => {
          void catalogState.reload();
        },
        retryLabel: t("common.retry")
      }
    ) : null,
    loading ? /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(Loading, { label: t("tasks.loading"), lines: 4 }) : catalogState.status === "error" && catalog === null ? null : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("div", { className: "dsh-trigger-table-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      Table,
      {
        columns,
        rows: visible,
        rowKey: (task) => task.taskId,
        onRowClick: openTaskDetail === void 0 ? void 0 : openDetail,
        empty: /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
          Empty,
          {
            title: items.length === 0 ? t("tasks.emptyTitle") : t("tasks.emptyFilteredTitle"),
            description: items.length === 0 ? t("tasks.emptyDescription") : t("tasks.emptyFilteredDescription"),
            action: items.length === 0 ? onCreateTask === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(Button, { variant: "primary", onClick: onCreateTask, children: t("tasks.emptyAction") }) : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(Button, { onClick: clearFilters, children: t("tasks.emptyFilteredAction") })
          }
        )
      }
    ) }),
    /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      ConfirmDialog,
      {
        open: confirmation.pending !== null,
        title: t("confirm.title"),
        message: t(confirmKeyForAction(confirmation.pending?.action), confirmation.pending?.params ?? {}),
        confirmLabel: t("confirm.confirm"),
        cancelLabel: t("confirm.cancel"),
        closeLabel: t("common.close"),
        onConfirm: () => confirmation.resolve(true),
        onCancel: () => confirmation.resolve(false),
        tone: "danger"
      }
    )
  ] });
}

// src/client/variables/VariablesTab.jsx
var import_react15 = require("react");

// src/client/session/session-model.js
var SESSION_PAGES = Object.freeze(["calendar", "list", "variables", "kv", "records"]);
var CREATE_PAGES = Object.freeze(["calendar", "list"]);
function normalizeSessionPage(page) {
  return SESSION_PAGES.includes(page) ? page : null;
}
function resolveSessionPage(target = {}) {
  return normalizeSessionPage(target?.paramsPage) ?? normalizeSessionPage(target?.initialPage) ?? "calendar";
}
function resolveFocusTaskId(target = {}) {
  const paramsTaskId = target?.paramsTaskId;
  if (typeof paramsTaskId === "string" && paramsTaskId !== "") return paramsTaskId;
  const focusTaskId = target?.focusTaskId;
  if (typeof focusTaskId === "string" && focusTaskId !== "") return focusTaskId;
  return null;
}
function sessionScope(sessionId) {
  return typeof sessionId === "string" && sessionId.trim() !== "" ? { kind: "session", sessionId } : null;
}
function buildSessionStoreOptions(options = {}) {
  const remote = options.remote;
  if (remote === null || typeof remote !== "object") return null;
  const scope = sessionScope(options.sessionId);
  if (scope === null) return null;
  return {
    remote,
    initialScope: scope,
    polling: false,
    visibility: options.visibility === void 0 ? null : options.visibility
  };
}
function sessionStats(snapshot) {
  const stats = snapshot?.dashboard?.stats;
  const read = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
  return {
    total: read(stats?.total),
    active: read(stats?.active),
    paused: read(stats?.paused)
  };
}
function variableRowMode(item, options = {}) {
  const unmarked = { marked: false, readonly: false, badgeKey: null };
  if (options.markGlobalScope !== true) return unmarked;
  if (options.scopeKind !== void 0 && options.scopeKind !== "session") return unmarked;
  if (item?.scope !== "global") return unmarked;
  return { marked: true, readonly: true, badgeKey: "sessionPanel.globalVar" };
}

// src/client/variables/model.js
var VARIABLES_DEBOUNCE_MS = 250;
var VAR_VALUE_TYPES = Object.freeze(["string", "number", "boolean", "null"]);
var RESERVED_VAR_NAMES = Object.freeze(["executedToday", "executedTotal", "lastActionTime"]);
var VAR_VALUE_LIMIT = 80;
var ELLIPSIS2 = "\u2026";
var RESERVED_NAME_SET = new Set(RESERVED_VAR_NAMES);
var VALUE_TYPE_SET = new Set(VAR_VALUE_TYPES);
var VARIABLE_I18N_KEYS = Object.freeze([.../* @__PURE__ */ new Set([
  "variables.scope.session",
  "variables.scope.global",
  "variables.type.string",
  "variables.type.number",
  "variables.type.boolean",
  "variables.type.null",
  "variables.nullValue",
  "variables.valueTrue",
  "variables.valueFalse",
  "variables.invalidType",
  "variables.invalidNumber",
  "variables.invalidName",
  "variables.invalidBoolean",
  "variables.readOnlyHint",
  "confirm.variableWrite",
  "confirm.variableDelete"
])]);
function valueTypeOf(value) {
  if (value === null) return "null";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return Number.isFinite(value) ? "number" : "invalid";
  if (typeof value === "string") return "string";
  return "invalid";
}
function parseVarValue(type, input) {
  if (!VALUE_TYPE_SET.has(type)) return { ok: false, error: "variables.invalidType" };
  if (type === "null") return { ok: true, value: null };
  if (typeof input === "boolean") {
    return type === "boolean" ? { ok: true, value: input } : { ok: true, value: String(input) };
  }
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return { ok: false, error: "variables.invalidNumber" };
    if (type === "number") return { ok: true, value: input };
    return { ok: true, value: String(input) };
  }
  const text4 = typeof input === "string" ? input : "";
  if (text4.trim() === "") return { ok: true, value: null };
  if (type === "string") return { ok: true, value: text4 };
  if (type === "number") {
    const value = Number(text4.trim());
    return Number.isFinite(value) ? { ok: true, value } : { ok: false, error: "variables.invalidNumber" };
  }
  const lower = text4.trim().toLowerCase();
  if (lower === "true") return { ok: true, value: true };
  if (lower === "false") return { ok: true, value: false };
  return { ok: false, error: "variables.invalidBoolean" };
}
function formatVarValue(value, t = void 0) {
  const translate = typeof t === "function" ? t : (key) => key;
  if (value === null || value === void 0) return translate("variables.nullValue");
  if (typeof value === "boolean") {
    return translate(value ? "variables.valueTrue" : "variables.valueFalse");
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : translate("variables.nullValue");
  }
  if (typeof value === "string") return value;
  try {
    const text4 = JSON.stringify(value);
    return typeof text4 === "string" ? text4 : translate("variables.nullValue");
  } catch {
    return translate("variables.nullValue");
  }
}
function truncateVarValue(value, max = VAR_VALUE_LIMIT) {
  if (typeof value !== "string") return "";
  const limit = typeof max === "number" && Number.isFinite(max) && max >= 2 ? Math.trunc(max) : 2;
  if (value.length <= limit) return value;
  let head = value.slice(0, limit - 1);
  const lastCode = head.charCodeAt(head.length - 1);
  if (lastCode >= 55296 && lastCode <= 56319) head = head.slice(0, -1);
  return `${head}${ELLIPSIS2}`;
}
function isReadOnlyName(name) {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (trimmed === "") return false;
  if (trimmed.startsWith("sys/")) return true;
  return RESERVED_NAME_SET.has(trimmed);
}
function readOnlyHintKey(name) {
  return isReadOnlyName(name) ? "variables.readOnlyHint" : null;
}
function varScopeMeta(scope) {
  return scope === "global" ? { key: "variables.scope.global", tone: "muted" } : { key: "variables.scope.session", tone: "accent" };
}
function filterVars(items, query) {
  const list = Array.isArray(items) ? items.filter((item) => item !== null && typeof item === "object" && typeof item.name === "string") : [];
  const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (needle === "") return list;
  return list.filter((item) => item.name.toLowerCase().includes(needle));
}
function writeScopeForItem(scopeInfo, item) {
  const sessionId = typeof scopeInfo?.sessionId === "string" && scopeInfo.sessionId !== "" ? scopeInfo.sessionId : null;
  const dashboard = scopeInfo?.kind === "session" && sessionId !== null ? { kind: "session", sessionId } : { kind: "global", sessionId: null };
  if (item === null || typeof item !== "object") return dashboard;
  if (item.scope === "global") return { kind: "global", sessionId: null };
  if (item.scope === "session") {
    const itemSession = typeof item.sessionId === "string" && item.sessionId !== "" ? item.sessionId : sessionId;
    return itemSession === null ? { kind: "global", sessionId: null } : { kind: "session", sessionId: itemSession };
  }
  return dashboard;
}
function variableWriteRequest(scopeInfo, name, value) {
  const request = { scope: scopeInfo?.kind === "session" ? "session" : "global" };
  if (request.scope === "session" && typeof scopeInfo?.sessionId === "string" && scopeInfo.sessionId !== "") {
    request.sessionId = scopeInfo.sessionId;
  }
  request.name = name;
  request.value = value;
  return request;
}
function withValueType(draft, type) {
  if (!VALUE_TYPE_SET.has(type)) return draft;
  return { type, input: "" };
}
function varConfirmKey(op) {
  return op === "delete" ? "confirm.variableDelete" : "confirm.variableWrite";
}
function createVariablesState() {
  return { token: 0, status: "idle", items: [], sessionId: null, error: null };
}
function reduceVariables(state, action) {
  if (action === null || typeof action !== "object") return state;
  if (action.type === "load") {
    return { ...state, token: action.token, status: "loading", error: null };
  }
  if (action.token !== state.token) return state;
  if (action.type === "success") {
    return {
      token: state.token,
      status: "ready",
      items: Array.isArray(action.items) ? action.items : [],
      sessionId: typeof action.sessionId === "string" ? action.sessionId : null,
      error: null
    };
  }
  if (action.type === "error") {
    return { ...state, status: "error", error: action.error ?? null };
  }
  return state;
}

// src/client/variables/VariablesTab.jsx
var import_jsx_runtime20 = require("react/jsx-runtime");
function editableText(value) {
  if (value === null || value === void 0) return "";
  if (typeof value === "string") return value;
  return String(value);
}
function ValueEditor({ draft, onChange, t, error, hint }) {
  const typeOptions = VAR_VALUE_TYPES.map((type) => ({
    value: type,
    label: t(`variables.type.${type}`)
  }));
  return /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("span", { className: "dsh-trigger-var-editor", children: [
    /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("span", { className: "dsh-trigger-var-editor-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
        Select,
        {
          className: "dsh-trigger-var-type",
          "aria-label": t("variables.type"),
          value: draft.type,
          options: typeOptions,
          onChange: (event) => onChange(withValueType(draft, event.target.value))
        }
      ),
      draft.type === "boolean" ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
        Select,
        {
          className: "dsh-trigger-var-value-control",
          "aria-label": t("variables.value"),
          value: draft.input,
          options: [
            { value: "", label: t("variables.nullValue") },
            { value: "true", label: t("variables.valueTrue") },
            { value: "false", label: t("variables.valueFalse") }
          ],
          onChange: (event) => onChange({ input: event.target.value })
        }
      ) : draft.type === "null" ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dsh-trigger-footnote dsh-trigger-var-value-control", children: t("variables.nullValue") }) : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
        Input,
        {
          className: "dsh-trigger-var-value-control",
          "aria-label": t("variables.value"),
          type: draft.type === "number" ? "number" : "text",
          inputMode: draft.type === "number" ? "numeric" : void 0,
          value: draft.input,
          placeholder: draft.type === "number" ? "0" : void 0,
          onChange: (event) => onChange({ input: event.target.value })
        }
      )
    ] }),
    hint === null ? null : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dsh-trigger-field-hint", children: hint }),
    error === null ? null : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dsh-trigger-field-error", role: "alert", children: error })
  ] });
}
function VariablesTab({
  remote = void 0,
  snapshot = void 0,
  t,
  sessionId = null,
  sessionLabel: sessionLabel3 = null,
  markGlobalScope = false,
  hideToolbarCreate = false,
  createSignal = 0
}) {
  const remoteReady = hasRemoteMethod(remote, "variables");
  const confirmation = useConfirm();
  const scope = snapshot?.scope === "session" ? "session" : "global";
  const scopeSessionId = scope === "session" ? snapshot?.sessionId ?? sessionId ?? null : null;
  const scopeInfo = scope === "session" && typeof scopeSessionId === "string" && scopeSessionId !== "" ? { kind: "session", sessionId: scopeSessionId } : { kind: "global", sessionId: null };
  const scopeKey = `${scopeInfo.kind}:${scopeInfo.sessionId ?? ""}`;
  const revision = typeof snapshot?.revision === "number" ? snapshot.revision : 0;
  const [state, setState] = (0, import_react15.useState)(createVariablesState);
  const [reload, setReload] = (0, import_react15.useState)(0);
  const [query, setQuery] = (0, import_react15.useState)("");
  const [searchQuery, setSearchQuery] = (0, import_react15.useState)("");
  const [notice, setNotice] = (0, import_react15.useState)(null);
  const [writeError, setWriteError] = (0, import_react15.useState)(null);
  const [busy, setBusy] = (0, import_react15.useState)(false);
  const [editor, setEditor] = (0, import_react15.useState)(null);
  const [rowError, setRowError] = (0, import_react15.useState)(null);
  const tokenRef = (0, import_react15.useRef)(0);
  const previousScopeRef = (0, import_react15.useRef)(scopeKey);
  (0, import_react15.useEffect)(() => {
    if (createSignal > 0) beginCreate();
  }, [createSignal]);
  (0, import_react15.useEffect)(() => {
    const timer = setTimeout(() => setSearchQuery(query), VARIABLES_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);
  (0, import_react15.useEffect)(() => {
    if (previousScopeRef.current === scopeKey) return;
    previousScopeRef.current = scopeKey;
    setEditor(null);
    setRowError(null);
    setWriteError(null);
  }, [scopeKey]);
  (0, import_react15.useEffect)(() => {
    if (!remoteReady) return void 0;
    const token = tokenRef.current + 1;
    tokenRef.current = token;
    setState((previous) => reduceVariables(previous, { type: "load", token }));
    const request = scopeInfo.kind === "session" ? { scope: "session", sessionId: scopeInfo.sessionId } : { scope: "global" };
    let cancelled = false;
    remote.variables(request).then(
      (result) => {
        if (cancelled) return;
        setState((previous) => reduceVariables(previous, {
          type: "success",
          token,
          items: result?.items,
          sessionId: result?.sessionId ?? null
        }));
      },
      (error) => {
        if (cancelled) return;
        setState((previous) => reduceVariables(previous, { type: "error", token, error }));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [remote, remoteReady, scopeKey, revision, reload, scopeInfo.kind, scopeInfo.sessionId]);
  (0, import_react15.useEffect)(() => {
    if (notice === null) return void 0;
    const timer = setTimeout(() => setNotice(null), 4e3);
    return () => clearTimeout(timer);
  }, [notice]);
  const visible = (0, import_react15.useMemo)(
    () => filterVars(state.items, searchQuery),
    [state.items, searchQuery]
  );
  const loadError = state.status === "error" ? normalizeRemoteError(state.error) : null;
  const loading = (state.status === "loading" || state.status === "idle") && state.items.length === 0;
  if (!remoteReady) {
    return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
      Empty,
      {
        title: t("variables.unavailableTitle"),
        description: t("variables.unavailableDescription")
      }
    );
  }
  function rowScopeFor(row) {
    return row.scope === "global" || row.scope === "session" ? row.scope : scopeInfo.kind;
  }
  function rowMode(row) {
    return variableRowMode(row, { markGlobalScope, scopeKind: scopeInfo.kind });
  }
  function activeEditorFor(row) {
    if (editor === null) return null;
    if (row.creating === true) return editor.mode === "create" ? editor : null;
    return editor.mode === "edit" && editor.name === row.name && editor.scope === rowScopeFor(row) ? editor : null;
  }
  function beginEdit(item) {
    if (rowMode(item).readonly) return;
    setEditor({
      mode: "edit",
      name: item.name,
      scope: rowScopeFor(item),
      type: valueTypeOf(item.value),
      input: editableText(item.value)
    });
    setRowError(null);
    setWriteError(null);
  }
  function beginCreate() {
    setEditor({ mode: "create", name: "", scope: scopeInfo.kind, type: "string", input: "" });
    setRowError(null);
    setWriteError(null);
    setNotice(null);
  }
  function closeEditor() {
    setEditor(null);
    setRowError(null);
  }
  function handleFailure(outcome, name, itemScope) {
    if (outcome.cancelled === true) return;
    setWriteError(outcome.error);
    if (outcome.error.code === "trigger/invalid-input") {
      setRowError({ name, scope: itemScope, message: outcome.error.message });
    }
    if (outcome.error.code === "trigger/not-found" || outcome.error.code === "trigger/conflict") {
      setReload((value) => value + 1);
    }
  }
  async function saveEditor() {
    if (editor === null || busy) return;
    const name = editor.mode === "create" ? editor.name.trim() : editor.name;
    if (name === "") {
      setRowError({ name: editor.name, scope: editor.scope, key: "variables.invalidName" });
      return;
    }
    const parsed = parseVarValue(editor.type, editor.input);
    if (parsed.ok !== true) {
      setRowError({ name, scope: editor.scope, key: parsed.error });
      return;
    }
    const writeScope = writeScopeForItem(scopeInfo, { scope: editor.scope });
    setBusy(true);
    setWriteError(null);
    const outcome = await runConfirmedWrite({
      remote,
      method: "setVariable",
      request: variableWriteRequest(writeScope, name, parsed.value),
      confirm: confirmation.confirm,
      confirmParams: {
        name,
        target: confirmTarget(writeScope.kind, writeScope.sessionId, t, sessionLabel3),
        messageKey: varConfirmKey("write")
      }
    });
    setBusy(false);
    if (outcome.ok === true) {
      setEditor(null);
      setRowError(null);
      setNotice(t("variables.saved"));
      setReload((value) => value + 1);
      return;
    }
    handleFailure(outcome, editor.mode === "create" ? editor.name : name, writeScope.kind);
  }
  async function removeVariable(item) {
    if (busy) return;
    const writeScope = writeScopeForItem(scopeInfo, item);
    setBusy(true);
    setWriteError(null);
    setRowError(null);
    const outcome = await runClientConfirmedWrite({
      remote,
      method: "setVariable",
      request: variableWriteRequest(writeScope, item.name, null),
      confirm: confirmation.confirm,
      confirmParams: {
        name: item.name,
        target: confirmTarget(writeScope.kind, writeScope.sessionId, t, sessionLabel3),
        messageKey: varConfirmKey("delete")
      }
    });
    setBusy(false);
    if (outcome.ok === true) {
      setNotice(t("variables.deleted"));
      setReload((value) => value + 1);
      return;
    }
    handleFailure(outcome, item.name, writeScope.kind);
  }
  function renderValue(row) {
    const active = activeEditorFor(row) !== null;
    if (!active) {
      const text4 = formatVarValue(row.value, t);
      const display = typeof row.value === "string" && row.value.length > VAR_VALUE_LIMIT ? truncateVarValue(row.value, VAR_VALUE_LIMIT) : text4;
      const mode = rowMode(row);
      return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
        "span",
        {
          className: `dsh-trigger-var-value${mode.marked ? " dsh-trigger-var-global-marked" : ""}`,
          title: text4,
          children: display
        }
      );
    }
    const error = rowError !== null && rowError.name === row.name && rowError.scope === editor.scope ? rowError.message ?? t(rowError.key) : null;
    const hintKey = readOnlyHintKey(editor.name);
    const hint = hintKey === null ? null : t(hintKey);
    return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
      ValueEditor,
      {
        draft: { type: editor.type, input: editor.input },
        onChange: (patch) => setEditor((previous) => previous === null ? previous : { ...previous, ...patch }),
        t,
        error,
        hint
      }
    );
  }
  function renderName(row) {
    const active = activeEditorFor(row) !== null;
    if (active && editor.mode === "create") {
      return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
        Input,
        {
          autoFocus: true,
          "aria-label": t("variables.name"),
          className: "dsh-trigger-var-name-input",
          value: editor.name,
          placeholder: t("variables.namePlaceholder"),
          onChange: (event) => setEditor((previous) => previous === null ? previous : { ...previous, name: event.target.value })
        }
      );
    }
    const mode = rowMode(row);
    if (mode.marked && mode.badgeKey !== null) {
      return /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("span", { className: "dsh-trigger-var-name dsh-trigger-var-global-marked", children: [
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Chip, { tone: "muted", title: t(mode.badgeKey), children: t(mode.badgeKey) }),
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("code", { className: "dsh-trigger-var-name-text", children: `${t(mode.badgeKey)} / ${row.name}` })
      ] });
    }
    const meta = varScopeMeta(row.scope);
    return /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("span", { className: "dsh-trigger-var-name", children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("code", { className: "dsh-trigger-var-name-text", children: row.name }),
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Chip, { tone: meta.tone, children: t(meta.key) })
    ] });
  }
  function renderActions(row) {
    const active = activeEditorFor(row) !== null;
    if (active) {
      return /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("span", { className: "dsh-trigger-var-actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "primary", disabled: busy, onClick: () => {
          void saveEditor();
        }, children: t("variables.action.save") }),
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "quiet", disabled: busy, onClick: closeEditor, children: t("variables.action.cancel") })
      ] });
    }
    const mode = rowMode(row);
    if (mode.marked) {
      return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dsh-trigger-var-actions dsh-trigger-var-global-marked", children: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dsh-trigger-footnote", children: t("sessionPanel.globalVar") }) });
    }
    return /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("span", { className: "dsh-trigger-var-actions", children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "quiet", disabled: busy, onClick: () => beginEdit(row), children: t("variables.action.edit") }),
      /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
        Button,
        {
          variant: "quiet",
          className: "dsh-trigger-btn-danger",
          disabled: busy,
          onClick: () => {
            void removeVariable(row);
          },
          children: t("variables.action.delete")
        }
      )
    ] });
  }
  const columns = [
    {
      key: "name",
      title: t("variables.col.name"),
      render: (row) => renderName(row)
    },
    {
      key: "value",
      title: t("variables.col.value"),
      render: (row) => renderValue(row)
    },
    {
      key: "actions",
      title: t("variables.col.actions"),
      width: "180px",
      render: (row) => renderActions(row)
    }
  ];
  const rows = editor !== null && editor.mode === "create" ? [{ creating: true, name: editor.name, value: null, scope: scopeInfo.kind }, ...visible] : visible;
  const activeFilters = searchQuery !== "";
  return /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dsh-trigger-variables", children: [
    /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dsh-trigger-toolbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dsh-trigger-toolbar-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
          Input,
          {
            type: "search",
            className: "dsh-trigger-search",
            "aria-label": t("variables.search"),
            placeholder: t("variables.searchPlaceholder"),
            value: query,
            onChange: (event) => setQuery(event.target.value)
          }
        ),
        activeFilters ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "quiet", onClick: () => {
          setQuery("");
          setSearchQuery("");
        }, children: t("variables.clearSearch") }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("div", { className: "dsh-trigger-toolbar-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dsh-trigger-footnote", children: t("variables.count", { count: visible.length }) }),
        hideToolbarCreate ? null : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "primary", disabled: busy, onClick: beginCreate, children: t("variables.new") })
      ] })
    ] }),
    writeError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
      ErrorBar,
      {
        error: writeError,
        label: errorLabel(t, writeError.code),
        onRetry: () => setReload((value) => value + 1),
        retryLabel: t("common.retry")
      }
    ),
    loadError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
      ErrorBar,
      {
        error: loadError,
        label: errorLabel(t, loadError.code),
        onRetry: () => setReload((value) => value + 1),
        retryLabel: t("common.retry")
      }
    ),
    notice === null ? null : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("p", { className: "dsh-trigger-notice", role: "status", children: notice }),
    loading ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Loading, { label: t("variables.loading"), lines: 4 }) : loadError !== null && state.items.length === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dsh-trigger-table-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
      Table,
      {
        columns,
        rows,
        rowKey: (row, index) => row.creating === true ? "new" : `${row.name}:${row.scope ?? ""}:${index}`,
        empty: editor === null || editor.mode !== "create" ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
          Empty,
          {
            title: activeFilters ? t("variables.emptyFilteredTitle") : t("variables.emptyTitle"),
            description: activeFilters ? t("variables.emptyFilteredDescription") : t("variables.emptyDescription"),
            action: activeFilters ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { onClick: () => {
              setQuery("");
              setSearchQuery("");
            }, children: t("variables.clearSearch") }) : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(Button, { variant: "primary", onClick: beginCreate, children: t("variables.new") })
          }
        ) : null
      }
    ) }),
    /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
      ConfirmDialog,
      {
        open: confirmation.pending !== null,
        title: t("confirm.title"),
        message: t(
          confirmation.pending?.params?.messageKey ?? confirmKeyForAction(confirmation.pending?.action),
          confirmation.pending?.params ?? {}
        ),
        confirmLabel: t("confirm.confirm"),
        cancelLabel: t("confirm.cancel"),
        closeLabel: t("common.close"),
        onConfirm: () => confirmation.resolve(true),
        onCancel: () => confirmation.resolve(false),
        tone: "danger"
      }
    )
  ] });
}

// src/client/kv/KvTab.jsx
var import_react16 = require("react");

// src/client/kv/model.js
var KV_DEBOUNCE_MS = 250;
var KV_VALUE_TYPES = Object.freeze(["string", "number", "boolean"]);
var KV_VALUE_LIMIT = 80;
var KV_KEY_MAX_BYTES = 128;
var KV_VALUE_MAX_BYTES = 8192;
var ELLIPSIS3 = "\u2026";
var NAME_PATTERN = /^[A-Za-z_][0-9A-Za-z._]*$/;
var VALUE_TYPE_SET2 = new Set(KV_VALUE_TYPES);
var KV_I18N_KEYS = Object.freeze([.../* @__PURE__ */ new Set([
  "kv.scope.session",
  "kv.scope.global",
  "kv.type.string",
  "kv.type.number",
  "kv.type.boolean",
  "kv.valueTrue",
  "kv.valueFalse",
  "kv.updatedNever",
  "kv.invalidKey",
  "kv.invalidKeyTooLong",
  "kv.invalidType",
  "kv.invalidNumber",
  "kv.invalidBoolean",
  "kv.valueTooLong",
  "confirm.kvWrite",
  "confirm.kvDelete"
])]);
function utf8Bytes(text4) {
  if (typeof text4 !== "string") return 0;
  if (typeof TextEncoder === "function") {
    return new TextEncoder().encode(text4).length;
  }
  return text4.length;
}
function valueTypeOf2(value) {
  if (typeof value === "string") return "string";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return Number.isFinite(value) ? "number" : "invalid";
  return "invalid";
}
function validateKvKey(key) {
  const text4 = typeof key === "string" ? key.trim() : "";
  if (text4 === "") return "kv.invalidKey";
  if (!NAME_PATTERN.test(text4) || text4.endsWith(".") || text4.includes("..")) {
    return "kv.invalidKey";
  }
  if (utf8Bytes(text4) > KV_KEY_MAX_BYTES) return "kv.invalidKeyTooLong";
  return null;
}
function parseKvValue(type, input) {
  if (!VALUE_TYPE_SET2.has(type)) return { ok: false, error: "kv.invalidType" };
  const text4 = typeof input === "string" ? input : input === null || input === void 0 ? "" : String(input);
  if (type === "string") {
    if (utf8Bytes(text4) > KV_VALUE_MAX_BYTES) return { ok: false, error: "kv.valueTooLong" };
    return { ok: true, value: text4 };
  }
  if (type === "number") {
    if (text4.trim() === "") return { ok: false, error: "kv.invalidNumber" };
    const value = Number(text4.trim());
    return Number.isFinite(value) ? { ok: true, value } : { ok: false, error: "kv.invalidNumber" };
  }
  const lower = text4.trim().toLowerCase();
  if (lower === "true") return { ok: true, value: true };
  if (lower === "false") return { ok: true, value: false };
  return { ok: false, error: "kv.invalidBoolean" };
}
function formatKvValue(value, t = void 0) {
  const translate = typeof t === "function" ? t : (key) => key;
  if (typeof value === "boolean") {
    return translate(value ? "kv.valueTrue" : "kv.valueFalse");
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "string") return value;
  return "";
}
function truncateKvValue(value, max = KV_VALUE_LIMIT) {
  if (typeof value !== "string") return "";
  const limit = typeof max === "number" && Number.isFinite(max) && max >= 2 ? Math.trunc(max) : 2;
  if (value.length <= limit) return value;
  let head = value.slice(0, limit - 1);
  const lastCode = head.charCodeAt(head.length - 1);
  if (lastCode >= 55296 && lastCode <= 56319) head = head.slice(0, -1);
  return `${head}${ELLIPSIS3}`;
}
function kvScopeMeta(scope) {
  return scope === "global" ? { key: "kv.scope.global", tone: "muted" } : { key: "kv.scope.session", tone: "accent" };
}
function filterKv(items, query) {
  const list = Array.isArray(items) ? items.filter((item) => item !== null && typeof item === "object" && typeof item.key === "string") : [];
  const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (needle === "") return list;
  return list.filter((item) => item.key.toLowerCase().includes(needle));
}
function writeScopeForItem2(scopeInfo, item) {
  const sessionId = typeof scopeInfo?.sessionId === "string" && scopeInfo.sessionId !== "" ? scopeInfo.sessionId : null;
  const dashboard = scopeInfo?.kind === "session" && sessionId !== null ? { kind: "session", sessionId } : { kind: "global", sessionId: null };
  if (item === null || typeof item !== "object") return dashboard;
  if (item.scope === "global") return { kind: "global", sessionId: null };
  if (item.scope === "session") {
    return sessionId === null ? { kind: "global", sessionId: null } : { kind: "session", sessionId };
  }
  return dashboard;
}
function kvWriteRequest(scopeInfo, key, value) {
  const request = { scope: scopeInfo?.kind === "session" ? "session" : "global" };
  if (request.scope === "session" && typeof scopeInfo?.sessionId === "string" && scopeInfo.sessionId !== "") {
    request.sessionId = scopeInfo.sessionId;
  }
  request.key = key;
  request.value = value;
  return request;
}
function kvDeleteRequest(scopeInfo, key) {
  const request = { scope: scopeInfo?.kind === "session" ? "session" : "global" };
  if (request.scope === "session" && typeof scopeInfo?.sessionId === "string" && scopeInfo.sessionId !== "") {
    request.sessionId = scopeInfo.sessionId;
  }
  request.key = key;
  return request;
}
function kvConfirmKey(op) {
  return op === "delete" ? "confirm.kvDelete" : "confirm.kvWrite";
}
function createKvState() {
  return { token: 0, status: "idle", items: [], sessionId: null, error: null };
}
function reduceKv(state, action) {
  if (action === null || typeof action !== "object") return state;
  if (action.type === "load") {
    return { ...state, token: action.token, status: "loading", error: null };
  }
  if (action.token !== state.token) return state;
  if (action.type === "success") {
    return {
      token: state.token,
      status: "ready",
      items: Array.isArray(action.items) ? action.items : [],
      sessionId: typeof action.sessionId === "string" ? action.sessionId : null,
      error: null
    };
  }
  if (action.type === "error") {
    return { ...state, status: "error", error: action.error ?? null };
  }
  return state;
}

// src/client/kv/KvTab.jsx
var import_jsx_runtime21 = require("react/jsx-runtime");
function editableText2(value) {
  if (value === null || value === void 0) return "";
  if (typeof value === "string") return value;
  return String(value);
}
function KvDialog({ open, mode, draft, error, busy, t, onChange, onSave, onClose }) {
  if (!open) return null;
  const typeOptions = KV_VALUE_TYPES.map((type) => ({
    value: type,
    label: t(`kv.type.${type}`)
  }));
  const footer = /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)(import_jsx_runtime21.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Button, { variant: "quiet", disabled: busy, onClick: onClose, children: t("common.close") }),
    /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Button, { variant: "primary", disabled: busy, onClick: onSave, children: t("kv.action.save") })
  ] });
  return /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)(
    Dialog,
    {
      open: true,
      title: mode === "create" ? t("kv.new") : t("kv.editTitle"),
      onClose,
      closeLabel: t("common.close"),
      footer,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Field, { label: t("kv.key"), required: true, children: /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
          Input,
          {
            autoFocus: true,
            "aria-label": t("kv.key"),
            value: draft.key,
            placeholder: t("kv.keyPlaceholder"),
            disabled: mode === "edit",
            onChange: (event) => onChange({ key: event.target.value })
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Field, { label: t("kv.type"), children: /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
          Select,
          {
            "aria-label": t("kv.type"),
            value: draft.type,
            options: typeOptions,
            onChange: (event) => onChange({ type: event.target.value, input: "" })
          }
        ) }),
        /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Field, { label: t("kv.value"), error, children: draft.type === "boolean" ? /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
          Select,
          {
            "aria-label": t("kv.value"),
            value: draft.input,
            options: [
              { value: "", label: t("kv.pickBoolean") },
              { value: "true", label: t("kv.valueTrue") },
              { value: "false", label: t("kv.valueFalse") }
            ],
            onChange: (event) => onChange({ input: event.target.value })
          }
        ) : /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
          Textarea,
          {
            "aria-label": t("kv.value"),
            rows: 3,
            value: draft.input,
            placeholder: draft.type === "number" ? "0" : t("kv.valuePlaceholder"),
            onChange: (event) => onChange({ input: event.target.value })
          }
        ) }),
        error === null ? null : /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("p", { className: "dsh-trigger-field-error", role: "alert", children: error })
      ]
    }
  );
}
function KvTab({
  remote = void 0,
  snapshot = void 0,
  t,
  locale = "zh",
  sessionId = null,
  sessionLabel: sessionLabel3 = null,
  markGlobalScope = false
}) {
  const remoteReady = hasRemoteMethod(remote, "kv");
  const confirmation = useConfirm();
  const scope = snapshot?.scope === "session" ? "session" : "global";
  const scopeSessionId = scope === "session" ? snapshot?.sessionId ?? sessionId ?? null : null;
  const scopeInfo = scope === "session" && typeof scopeSessionId === "string" && scopeSessionId !== "" ? { kind: "session", sessionId: scopeSessionId } : { kind: "global", sessionId: null };
  const scopeKey = `${scopeInfo.kind}:${scopeInfo.sessionId ?? ""}`;
  const revision = typeof snapshot?.revision === "number" ? snapshot.revision : 0;
  const [state, setState] = (0, import_react16.useState)(createKvState);
  const [reload, setReload] = (0, import_react16.useState)(0);
  const [query, setQuery] = (0, import_react16.useState)("");
  const [searchQuery, setSearchQuery] = (0, import_react16.useState)("");
  const [notice, setNotice] = (0, import_react16.useState)(null);
  const [writeError, setWriteError] = (0, import_react16.useState)(null);
  const [busy, setBusy] = (0, import_react16.useState)(false);
  const [editor, setEditor] = (0, import_react16.useState)(null);
  const [rowError, setRowError] = (0, import_react16.useState)(null);
  const tokenRef = (0, import_react16.useRef)(0);
  const previousScopeRef = (0, import_react16.useRef)(scopeKey);
  (0, import_react16.useEffect)(() => {
    const timer = setTimeout(() => setSearchQuery(query), KV_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);
  (0, import_react16.useEffect)(() => {
    if (previousScopeRef.current === scopeKey) return;
    previousScopeRef.current = scopeKey;
    setEditor(null);
    setRowError(null);
    setWriteError(null);
  }, [scopeKey]);
  (0, import_react16.useEffect)(() => {
    if (!remoteReady) return void 0;
    const token = tokenRef.current + 1;
    tokenRef.current = token;
    setState((previous) => reduceKv(previous, { type: "load", token }));
    const request = scopeInfo.kind === "session" ? { scope: "session", sessionId: scopeInfo.sessionId } : { scope: "global" };
    let cancelled = false;
    remote.kv(request).then(
      (result) => {
        if (cancelled) return;
        setState((previous) => reduceKv(previous, {
          type: "success",
          token,
          items: result?.items,
          sessionId: result?.sessionId ?? null
        }));
      },
      (error) => {
        if (cancelled) return;
        setState((previous) => reduceKv(previous, { type: "error", token, error }));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [remote, remoteReady, scopeKey, revision, reload, scopeInfo.kind, scopeInfo.sessionId]);
  (0, import_react16.useEffect)(() => {
    if (notice === null) return void 0;
    const timer = setTimeout(() => setNotice(null), 4e3);
    return () => clearTimeout(timer);
  }, [notice]);
  const visible = (0, import_react16.useMemo)(
    () => filterKv(state.items, searchQuery),
    [state.items, searchQuery]
  );
  const loadError = state.status === "error" ? normalizeRemoteError(state.error) : null;
  const loading = (state.status === "loading" || state.status === "idle") && state.items.length === 0;
  if (!remoteReady) {
    return /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
      Empty,
      {
        title: t("kv.unavailableTitle"),
        description: t("kv.unavailableDescription")
      }
    );
  }
  function rowScopeFor(row) {
    return row.scope === "global" || row.scope === "session" ? row.scope : scopeInfo.kind;
  }
  function rowMode(row) {
    const marked = markGlobalScope && row.scope === "global";
    return { marked, readonly: marked };
  }
  function beginCreate() {
    setEditor({ mode: "create", key: "", scope: scopeInfo.kind, type: "string", input: "" });
    setRowError(null);
    setWriteError(null);
    setNotice(null);
  }
  function beginEdit(item) {
    if (rowMode(item).readonly) return;
    setEditor({
      mode: "edit",
      key: item.key,
      scope: rowScopeFor(item),
      type: valueTypeOf2(item.value),
      input: editableText2(item.value)
    });
    setRowError(null);
    setWriteError(null);
  }
  function closeEditor() {
    setEditor(null);
    setRowError(null);
  }
  function handleFailure(outcome, key) {
    if (outcome.cancelled === true) return;
    setWriteError(outcome.error);
    if (outcome.error.code === "trigger/invalid-input") {
      setRowError({ key, message: outcome.error.message });
    }
    if (outcome.error.code === "trigger/not-found" || outcome.error.code === "trigger/conflict") {
      setReload((value) => value + 1);
    }
  }
  async function saveEditor() {
    if (editor === null || busy) return;
    const key = editor.mode === "create" ? editor.key.trim() : editor.key;
    const keyError = validateKvKey(key);
    if (keyError !== null) {
      setRowError({ key, keyOfMessage: keyError });
      return;
    }
    const parsed = parseKvValue(editor.type, editor.input);
    if (parsed.ok !== true) {
      setRowError({ key, keyOfMessage: parsed.error });
      return;
    }
    const writeScope = writeScopeForItem2(scopeInfo, { scope: editor.scope });
    setBusy(true);
    setWriteError(null);
    const outcome = await runConfirmedWrite({
      remote,
      method: "kvSet",
      request: kvWriteRequest(writeScope, key, parsed.value),
      confirm: confirmation.confirm,
      confirmParams: {
        key,
        target: confirmTarget(writeScope.kind, writeScope.sessionId, t, sessionLabel3),
        messageKey: kvConfirmKey("write")
      }
    });
    setBusy(false);
    if (outcome.ok === true) {
      setEditor(null);
      setRowError(null);
      setNotice(t("kv.saved"));
      setReload((value) => value + 1);
      return;
    }
    handleFailure(outcome, key);
  }
  async function removeItem(item) {
    if (busy) return;
    const writeScope = writeScopeForItem2(scopeInfo, item);
    setBusy(true);
    setWriteError(null);
    setRowError(null);
    const outcome = await runClientConfirmedWrite({
      remote,
      method: "kvDelete",
      request: kvDeleteRequest(writeScope, item.key),
      confirm: confirmation.confirm,
      confirmParams: {
        key: item.key,
        target: confirmTarget(writeScope.kind, writeScope.sessionId, t, sessionLabel3),
        messageKey: kvConfirmKey("delete")
      }
    });
    setBusy(false);
    if (outcome.ok === true) {
      setNotice(t("kv.deleted"));
      setReload((value) => value + 1);
      return;
    }
    handleFailure(outcome, item.key);
  }
  function renderValue(row) {
    const text4 = formatKvValue(row.value, t);
    const display = typeof row.value === "string" && row.value.length > KV_VALUE_LIMIT ? truncateKvValue(row.value, KV_VALUE_LIMIT) : text4;
    return /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("span", { className: "dsh-trigger-kv-value", title: text4, children: display });
  }
  function renderKey(row) {
    const meta = kvScopeMeta(row.scope);
    return /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("span", { className: "dsh-trigger-kv-key", children: [
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("code", { className: "dsh-trigger-kv-key-text", children: row.key }),
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Chip, { tone: meta.tone, children: t(meta.key) })
    ] });
  }
  function renderActions(row) {
    if (rowMode(row).readonly) {
      return /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("span", { className: "dsh-trigger-kv-actions", children: /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("span", { className: "dsh-trigger-footnote", children: t("kv.readonlyHint") }) });
    }
    return /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("span", { className: "dsh-trigger-kv-actions", children: [
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Button, { variant: "quiet", disabled: busy, onClick: () => beginEdit(row), children: t("kv.action.edit") }),
      /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
        Button,
        {
          variant: "quiet",
          className: "dsh-trigger-btn-danger",
          disabled: busy,
          onClick: () => {
            void removeItem(row);
          },
          children: t("kv.action.delete")
        }
      )
    ] });
  }
  const columns = [
    {
      key: "key",
      title: t("kv.col.key"),
      render: (row) => renderKey(row)
    },
    {
      key: "type",
      title: t("kv.col.type"),
      width: "90px",
      render: (row) => /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("span", { className: "dsh-trigger-footnote", children: t(`kv.type.${valueTypeOf2(row.value)}`) })
    },
    {
      key: "value",
      title: t("kv.col.value"),
      render: (row) => renderValue(row)
    },
    {
      key: "updatedAt",
      title: t("kv.col.updated"),
      width: "160px",
      render: (row) => /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("span", { className: "dsh-trigger-footnote", children: typeof row.updatedAt === "number" ? formatDateTime(row.updatedAt, locale) : t("kv.updatedNever") })
    },
    {
      key: "actions",
      title: t("kv.col.actions"),
      width: "180px",
      render: (row) => renderActions(row)
    }
  ];
  const activeFilters = searchQuery !== "";
  const editorError = rowError === null ? null : rowError.message ?? t(rowError.keyOfMessage);
  return /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { className: "dsh-trigger-kv", children: [
    /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { className: "dsh-trigger-toolbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { className: "dsh-trigger-toolbar-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
          Input,
          {
            type: "search",
            className: "dsh-trigger-search",
            "aria-label": t("kv.search"),
            placeholder: t("kv.searchPlaceholder"),
            value: query,
            onChange: (event) => setQuery(event.target.value)
          }
        ),
        activeFilters ? /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Button, { variant: "quiet", onClick: () => {
          setQuery("");
          setSearchQuery("");
        }, children: t("kv.clearSearch") }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)("div", { className: "dsh-trigger-toolbar-group", children: [
        /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("span", { className: "dsh-trigger-footnote", children: t("kv.count", { count: visible.length }) }),
        /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Button, { variant: "primary", disabled: busy, onClick: beginCreate, children: t("kv.new") })
      ] })
    ] }),
    writeError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
      ErrorBar,
      {
        error: writeError,
        label: errorLabel(t, writeError.code),
        onRetry: () => setReload((value) => value + 1),
        retryLabel: t("common.retry")
      }
    ),
    loadError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
      ErrorBar,
      {
        error: loadError,
        label: errorLabel(t, loadError.code),
        onRetry: () => setReload((value) => value + 1),
        retryLabel: t("common.retry")
      }
    ),
    notice === null ? null : /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("p", { className: "dsh-trigger-notice", role: "status", children: notice }),
    loading ? /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Loading, { label: t("kv.loading"), lines: 4 }) : loadError !== null && state.items.length === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("div", { className: "dsh-trigger-table-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
      Table,
      {
        columns,
        rows: visible,
        rowKey: (row, index) => `${row.key}:${row.scope ?? ""}:${index}`,
        empty: /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
          Empty,
          {
            title: activeFilters ? t("kv.emptyFilteredTitle") : t("kv.emptyTitle"),
            description: activeFilters ? t("kv.emptyFilteredDescription") : t("kv.emptyDescription"),
            action: activeFilters ? /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Button, { onClick: () => {
              setQuery("");
              setSearchQuery("");
            }, children: t("kv.clearSearch") }) : /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(Button, { variant: "primary", onClick: beginCreate, children: t("kv.new") })
          }
        )
      }
    ) }),
    /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
      KvDialog,
      {
        open: editor !== null,
        mode: editor?.mode ?? "create",
        draft: editor ?? { key: "", type: "string", input: "" },
        error: editorError,
        busy,
        t,
        onChange: (patch) => setEditor((previous) => previous === null ? previous : { ...previous, ...patch }),
        onSave: () => {
          void saveEditor();
        },
        onClose: closeEditor
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
      ConfirmDialog,
      {
        open: confirmation.pending !== null,
        title: t("confirm.title"),
        message: t(
          confirmation.pending?.params?.messageKey ?? confirmKeyForAction(confirmation.pending?.action),
          confirmation.pending?.params ?? {}
        ),
        confirmLabel: t("confirm.confirm"),
        cancelLabel: t("confirm.cancel"),
        closeLabel: t("common.close"),
        onConfirm: () => confirmation.resolve(true),
        onCancel: () => confirmation.resolve(false),
        tone: "danger"
      }
    )
  ] });
}

// src/client/manager/tabs.js
var TABS = Object.freeze([
  Object.freeze({ key: "calendar", labelKey: "tabs.calendar" }),
  Object.freeze({ key: "tasks", labelKey: "tabs.tasks" }),
  Object.freeze({ key: "records", labelKey: "tabs.records" }),
  Object.freeze({ key: "variables", labelKey: "tabs.variables" }),
  Object.freeze({ key: "kv", labelKey: "tabs.kv" }),
  Object.freeze({ key: "sessions", labelKey: "tabs.sessions" }),
  Object.freeze({ key: "pools", labelKey: "tabs.pools" }),
  Object.freeze({ key: "security", labelKey: "tabs.security" })
]);
var DEFAULT_TAB = "calendar";
function isTabKey(key) {
  return typeof key === "string" && TABS.some((tab) => tab.key === key);
}
function resolveTabKey(key, fallback = DEFAULT_TAB) {
  if (isTabKey(key)) return key;
  return isTabKey(fallback) ? fallback : DEFAULT_TAB;
}

// src/client/manager/mount.js
function takePendingTab(pageNav) {
  try {
    const tab = pageNav?.takeGlobalTab?.();
    return typeof tab === "string" && tab !== "" ? tab : null;
  } catch {
    return null;
  }
}
function mountManagerPage({ store, pageNav = null, onHideSessionPanels = void 0 }) {
  const steps = [];
  const hide = typeof onHideSessionPanels === "function" ? onHideSessionPanels : typeof pageNav?.hideSessionPanels === "function" ? () => pageNav.hideSessionPanels() : null;
  if (hide !== null) {
    try {
      hide();
      steps.push("hideSessionPanels");
    } catch {
    }
  }
  if (typeof store?.start === "function") {
    try {
      store.start();
      steps.push("start");
    } catch {
    }
  }
  if (typeof store?.refreshNow === "function") {
    try {
      store.refreshNow();
      steps.push("refreshNow");
    } catch {
    }
  }
  const requestedTab = takePendingTab(pageNav);
  if (requestedTab !== null) steps.push("takeGlobalTab");
  return { tab: resolveTabKey(requestedTab), requestedTab, steps };
}

// src/client/manager/ManagerPage.jsx
var import_jsx_runtime22 = require("react/jsx-runtime");
var NOOP_SUBSCRIBE2 = () => () => {
};
var NULL_SNAPSHOT = () => null;
function ManagerPage({
  store,
  remote = void 0,
  t,
  locale = void 0,
  localeService = void 0,
  pageNav = void 0,
  onHideSessionPanels = void 0,
  getSessionLabel = void 0,
  isSessionArchived = void 0,
  openConfig = void 0
}) {
  const snapshot = useCatalog(store);
  const activeLocale = useLocale(localeService);
  const resolvedLocale = locale === "en" || locale === "zh" ? locale : activeLocale;
  const [tab, setTab] = (0, import_react17.useState)(DEFAULT_TAB);
  const [config, setConfig] = (0, import_react17.useState)(null);
  const [recordTaskId, setRecordTaskId] = (0, import_react17.useState)(null);
  const didMount = (0, import_react17.useRef)(false);
  const subscribe = (0, import_react17.useMemo)(
    () => typeof pageNav?.subscribe === "function" ? (listener) => pageNav.subscribe(listener) : NOOP_SUBSCRIBE2,
    [pageNav]
  );
  const getNavSnapshot = (0, import_react17.useMemo)(
    () => typeof pageNav?.getSnapshot === "function" ? () => pageNav.getSnapshot() : NULL_SNAPSHOT,
    [pageNav]
  );
  const navSnapshot = (0, import_react17.useSyncExternalStore)(subscribe, getNavSnapshot, NULL_SNAPSHOT);
  (0, import_react17.useEffect)(() => {
    if (didMount.current) return;
    didMount.current = true;
    const result = mountManagerPage({ store, pageNav, onHideSessionPanels });
    setTab(result.tab);
  }, [store, pageNav, onHideSessionPanels]);
  (0, import_react17.useEffect)(() => {
    if (!didMount.current || navSnapshot === null || navSnapshot === void 0) return;
    const requested = takePendingTab(pageNav);
    if (requested !== null) setTab(resolveTabKey(requested));
  }, [navSnapshot, pageNav]);
  const requestConfig = (target) => {
    const taskId = typeof target?.taskId === "string" && target.taskId !== "" ? target.taskId : null;
    if (typeof openConfig === "function") {
      openConfig({ ...target, scope: "global", sessionId: null });
      return;
    }
    if (remote === void 0) return;
    if (taskId !== null) setConfig({ mode: "view", taskId });
  };
  const changeTab = (next) => {
    setRecordTaskId(null);
    setTab(resolveTabKey(next));
  };
  const requestCreate = () => {
    if (typeof openConfig === "function") {
      openConfig({ mode: "create", scope: "global", sessionId: null });
      return;
    }
    if (remote === void 0) return;
    setConfig({ mode: "create", taskId: null });
  };
  const tabs = TABS.map((definition) => ({ key: definition.key, label: t(definition.labelKey) }));
  const updatedAt = snapshot?.lastUpdated;
  const storeError = snapshot?.status === "error" && snapshot?.error !== null && snapshot?.error !== void 0 ? snapshot.error : null;
  const content = (() => {
    if (tab === "calendar") {
      return /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
        CalendarPage,
        {
          store,
          remote,
          snapshot,
          t,
          locale: resolvedLocale,
          scopeKind: "global",
          sessionId: null,
          onOpenConfig: requestConfig,
          onCreateTask: requestCreate,
          onOpenRecords: () => setTab("records")
        }
      );
    }
    if (tab === "tasks") {
      return /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
        TasksTab,
        {
          store,
          remote,
          snapshot,
          t,
          locale: resolvedLocale,
          sessionId: null,
          onCreateTask: requestCreate,
          openTaskDetail: requestConfig
        }
      );
    }
    if (tab === "sessions") {
      return /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
        SessionsTab,
        {
          snapshot,
          t,
          locale: resolvedLocale,
          pageNav,
          getSessionLabel,
          isSessionArchived
        }
      );
    }
    if (tab === "records") {
      return /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
        RecordsTab,
        {
          remote,
          snapshot,
          t,
          locale: resolvedLocale,
          sessionId: null,
          openTaskDetail: requestConfig,
          initialTaskId: recordTaskId
        }
      );
    }
    if (tab === "variables") return /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(VariablesTab, { remote, snapshot, t, sessionId: null });
    if (tab === "kv") return /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(KvTab, { remote, snapshot, t, locale: resolvedLocale, sessionId: null });
    if (tab === "pools") return /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(PoolsTab, { remote, t });
    if (tab === "security") return /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SecurityTab, { remote, t });
    return null;
  })();
  return /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dsh-trigger-page", "data-trigger-manager-scope": "global", children: [
    /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dsh-trigger-page-inner", children: [
      /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("header", { className: "dsh-trigger-header", children: [
        /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dsh-trigger-title-group", children: [
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("h1", { className: "dsh-trigger-title", children: t("manager.title") }),
          /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dsh-trigger-scope-summary", "data-trigger-scope-summary": "global", children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Chip, { tone: "muted", children: t("scope.globalFixed") }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dsh-trigger-actions", children: [
          updatedAt === null || updatedAt === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dsh-trigger-footnote", children: t("common.updatedAt", { time: formatDateTime(updatedAt, resolvedLocale) }) }),
          /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)(
            Button,
            {
              variant: "default",
              "aria-label": t("common.refresh"),
              title: t("common.refresh"),
              onClick: () => store?.refreshNow?.(),
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(RefreshIcon, {}),
                /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("span", { className: "dsh-trigger-refresh-label", children: t("common.refresh") })
              ]
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Tabs, { tabs, value: tab, onChange: changeTab, ariaLabel: t("tabs.aria") }),
      storeError === null ? null : /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
        ErrorBar,
        {
          error: storeError,
          label: errorLabel(t, storeError.code),
          onRetry: () => store?.refreshNow?.(),
          retryLabel: t("common.retry")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
        "div",
        {
          className: "dsh-trigger-tabpanel",
          role: "tabpanel",
          id: `dsh-trigger-panel-${tab}`,
          "aria-labelledby": `dsh-trigger-tab-${tab}`,
          children: content
        }
      )
    ] }),
    config !== null && remote !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
      TriggerConfigDialog,
      {
        mode: config.mode,
        scope: "global",
        sessionId: null,
        sessionLabel: null,
        taskId: config.taskId,
        remote,
        store,
        t,
        onClose: () => setConfig(null),
        onSaved: () => {
          setConfig(null);
          store?.refreshNow?.();
        },
        onOpenRecords: (taskId) => {
          setConfig(null);
          setRecordTaskId(typeof taskId === "string" && taskId !== "" ? taskId : null);
          setTab("records");
        }
      },
      `${config.mode}:${config.taskId ?? "new"}`
    ) : null
  ] });
}

// src/client/session/SessionTriggerPanel.jsx
var import_react18 = require("react");
var import_jsx_runtime23 = require("react/jsx-runtime");
var NO_TAB_INFO = () => void 0;
var NO_STORE = Object.freeze({
  subscribe: () => () => {
  },
  getSnapshot: () => null
});
function SessionTriggerPanel({
  remote,
  t,
  locale: localeProp = void 0,
  localeService = null,
  sessionId,
  sessionLabel: sessionLabel3 = null,
  initialPage = void 0,
  focusTaskId = void 0,
  onOpenGlobal = void 0,
  getSessionLabel = void 0,
  onWrote = void 0,
  visibility = void 0,
  useTabInfo = void 0
}) {
  const activeLocale = useLocale(localeService);
  const locale = localeProp === "en" || localeProp === "zh" ? localeProp : activeLocale;
  const readTabInfo = typeof useTabInfo === "function" ? useTabInfo : NO_TAB_INFO;
  const tabInfo = readTabInfo();
  const params = tabInfo?.tab?.navigation?.params;
  const resolvedPage = resolveSessionPage({ paramsPage: params?.page, initialPage });
  const focusedTaskId = resolveFocusTaskId({ paramsTaskId: params?.taskId, focusTaskId });
  const resolvedSessionId = typeof sessionId === "string" && sessionId !== "" ? sessionId : typeof params?.sessionId === "string" && params.sessionId !== "" ? params.sessionId : "";
  let resolvedSessionLabel = typeof sessionLabel3 === "string" && sessionLabel3.trim() !== "" ? sessionLabel3.trim() : "";
  if (resolvedSessionLabel === "" && typeof getSessionLabel === "function" && resolvedSessionId !== "") {
    try {
      const label = getSessionLabel(resolvedSessionId);
      if (typeof label === "string" && label.trim() !== "") resolvedSessionLabel = label.trim();
    } catch {
    }
  }
  const [page, setPage] = (0, import_react18.useState)(resolvedPage);
  const [dialog, setDialog] = (0, import_react18.useState)(null);
  const [recordTaskId, setRecordTaskId] = (0, import_react18.useState)(null);
  const [variableCreateSignal, setVariableCreateSignal] = (0, import_react18.useState)(0);
  (0, import_react18.useEffect)(() => {
    setPage(resolvedPage);
  }, [resolvedPage]);
  const storeOptions = (0, import_react18.useMemo)(
    () => buildSessionStoreOptions({ remote, sessionId: resolvedSessionId, visibility }),
    [remote, resolvedSessionId, visibility]
  );
  const store = (0, import_react18.useMemo)(() => {
    if (storeOptions === null) return null;
    try {
      return createTriggerStore(storeOptions);
    } catch {
      return null;
    }
  }, [storeOptions]);
  const snapshot = useCatalog(store ?? NO_STORE);
  const stats = sessionStats(snapshot);
  (0, import_react18.useEffect)(() => {
    if (store === null) return void 0;
    store.start();
    store.refreshNow();
    return () => {
      store.dispose();
    };
  }, [store]);
  (0, import_react18.useEffect)(() => {
    if (focusedTaskId === null) return;
    setDialog({ mode: "view", taskId: focusedTaskId });
  }, [focusedTaskId]);
  if (store === null) {
    return /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("div", { className: "dsh-trigger-session-panel", "data-trigger-session-panel": "", children: /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Empty, { title: t("tasks.unavailableTitle"), description: t("tasks.unavailableDescription") }) });
  }
  const tabs = SESSION_PAGES.map((entry) => ({
    key: entry,
    label: t(`sessionPanel.page.${entry}`)
  }));
  function openCreate() {
    setDialog({ mode: "create" });
  }
  function openConfig(target) {
    const taskId = typeof target === "string" ? target : target?.taskId;
    if (typeof taskId !== "string" || taskId === "") return;
    const scope = target?.scope === "global" ? "global" : "session";
    const targetSessionId = scope === "session" ? typeof target?.sessionId === "string" && target.sessionId !== "" ? target.sessionId : resolvedSessionId : null;
    if (scope === "session" && (typeof targetSessionId !== "string" || targetSessionId === "")) return;
    setDialog({ mode: "view", taskId, scope, sessionId: targetSessionId });
  }
  function openRecords(taskId = null) {
    setDialog(null);
    setRecordTaskId(typeof taskId === "string" && taskId !== "" ? taskId : null);
    setPage("records");
  }
  function changePage(next) {
    setRecordTaskId(null);
    setPage(next);
  }
  function handleSaved() {
    try {
      store.refreshNow();
    } catch {
    }
    onWrote?.();
  }
  return /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "dsh-trigger-session-panel", "data-trigger-session-panel": "", children: [
    /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("header", { className: "dsh-trigger-session-head", children: /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "dsh-trigger-session-head-main", children: [
      /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("h2", { className: "dsh-trigger-session-title", title: resolvedSessionId, children: resolvedSessionLabel !== "" ? resolvedSessionLabel : t("sessionPanel.untitled") }),
      /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("span", { className: "dsh-trigger-session-stats", children: [
        /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Chip, { tone: "muted", children: `${t("stats.total")} ${stats.total}` }),
        /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Chip, { tone: "accent", children: `${t("stats.active")} ${stats.active}` }),
        /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Chip, { children: `${t("stats.paused")} ${stats.paused}` })
      ] })
    ] }) }),
    /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Tabs, { tabs, value: page, onChange: changePage, ariaLabel: t("sessionPanel.title") }),
    /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "dsh-trigger-session-toolbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Button, { variant: "quiet", onClick: () => onOpenGlobal?.(), children: t("sessionPanel.openGlobal") }),
      /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("span", { className: "dsh-trigger-session-toolbar-actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
          Button,
          {
            variant: "default",
            "aria-label": t("common.refresh"),
            title: t("common.refresh"),
            onClick: () => {
              try {
                store?.refreshNow?.();
              } catch {
              }
            },
            children: t("common.refresh")
          }
        ),
        page === "calendar" || page === "list" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(Button, { variant: "primary", onClick: openCreate, children: t("tasks.new") }) : null,
        page === "variables" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
          Button,
          {
            variant: "primary",
            onClick: () => setVariableCreateSignal((value) => value + 1),
            children: t("variables.new")
          }
        ) : null
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "dsh-trigger-session-body", children: [
      page === "calendar" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
        CalendarPage,
        {
          store,
          remote,
          snapshot,
          t,
          locale,
          scopeKind: "session",
          sessionId: resolvedSessionId,
          embedded: true,
          onOpenConfig: openConfig,
          onCreateTask: openCreate,
          onOpenRecords: openRecords
        }
      ) : null,
      page === "list" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
        TasksTab,
        {
          store,
          remote,
          snapshot,
          t,
          locale,
          sessionId: resolvedSessionId,
          sessionLabel: resolvedSessionLabel !== "" ? resolvedSessionLabel : null,
          includeGlobal: false,
          hideToolbarCreate: true,
          onCreateTask: openCreate,
          openTaskDetail: openConfig
        }
      ) : null,
      page === "variables" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
        VariablesTab,
        {
          remote,
          snapshot,
          t,
          sessionId: resolvedSessionId,
          sessionLabel: resolvedSessionLabel !== "" ? resolvedSessionLabel : null,
          markGlobalScope: true,
          hideToolbarCreate: true,
          createSignal: variableCreateSignal
        }
      ) : null,
      page === "kv" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
        KvTab,
        {
          remote,
          snapshot,
          t,
          locale,
          sessionId: resolvedSessionId,
          sessionLabel: resolvedSessionLabel !== "" ? resolvedSessionLabel : null,
          markGlobalScope: true
        }
      ) : null,
      page === "records" ? /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
        RecordsTab,
        {
          remote,
          snapshot,
          t,
          locale,
          sessionId: resolvedSessionId,
          openTaskDetail: openConfig,
          initialTaskId: recordTaskId
        }
      ) : null
    ] }),
    dialog === null ? null : /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
      TriggerConfigDialog,
      {
        mode: dialog.mode,
        scope: dialog.scope ?? "session",
        sessionId: dialog.scope === "global" ? null : dialog.sessionId ?? resolvedSessionId,
        sessionLabel: resolvedSessionLabel !== "" ? resolvedSessionLabel : null,
        taskId: dialog.taskId ?? null,
        remote,
        store,
        t,
        onClose: () => setDialog(null),
        onSaved: handleSaved,
        onOpenRecords: openRecords
      },
      `${dialog.mode}:${dialog.taskId ?? "new"}`
    )
  ] });
}

// src/client/decorations/ComposerCalendarButton.jsx
var import_jsx_runtime24 = require("react/jsx-runtime");
function ComposerCalendarButton({ sessionId = null, onOpen = void 0, t }) {
  if (typeof sessionId !== "string" || sessionId === "") return null;
  const label = t("composer.calendarTitle");
  return /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
    "button",
    {
      type: "button",
      className: "dsh-trigger-composer-calendar",
      "aria-label": label,
      title: label,
      onClick: () => {
        if (typeof onOpen === "function") onOpen(sessionId);
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(CalendarIcon, { size: 16 })
    }
  );
}

// src/client/shared/nav.js
var GLOBAL_PANEL_KEY = "triggers";
var SESSION_PANEL_KIND = "trigger-session";
var SESSION_PANEL_ID = "trigger-session";
var SESSION_PAGES2 = Object.freeze(["calendar", "list", "variables", "records"]);
function nonEmptyString(value) {
  return typeof value === "string" && value !== "" ? value : null;
}
function mountedSessionId(sidebarRight) {
  try {
    return nonEmptyString(sidebarRight?.mounted?.getSnapshot?.());
  } catch {
    return null;
  }
}
function sessionIdsOf(sessions) {
  try {
    const rows = sessions?.list?.getSnapshot?.()?.byId;
    if (rows === null || typeof rows !== "object") return [];
    return Object.keys(rows).filter((id) => typeof id === "string" && id !== "");
  } catch {
    return [];
  }
}
function createTriggerNav(services = {}) {
  const { layout = null, uiWorkspace = null, sidebarRight = null, sessions = null } = services;
  let pendingGlobalTab = null;
  const listeners = /* @__PURE__ */ new Set();
  function emit() {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
      }
    }
  }
  function requestGlobalTab(tab) {
    if (typeof tab !== "string" || tab === "") return;
    pendingGlobalTab = tab;
    emit();
  }
  function takeGlobalTab() {
    const tab = pendingGlobalTab;
    pendingGlobalTab = null;
    return tab;
  }
  function subscribe(listener) {
    if (typeof listener !== "function") return () => {
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
  function getSnapshot() {
    return pendingGlobalTab;
  }
  function openGlobalPage(tab = "calendar") {
    try {
      layout?.selectPanel?.(GLOBAL_PANEL_KEY);
    } catch {
    }
    requestGlobalTab(tab);
    return true;
  }
  function openSessionPanel(sessionId, options = {}) {
    const target = nonEmptyString(sessionId);
    if (target === null) return false;
    const page = SESSION_PAGES2.includes(options.page) ? options.page : "calendar";
    const params = { page, sessionId: target };
    const taskId = nonEmptyString(options.taskId);
    if (taskId !== null) params.taskId = taskId;
    const open = () => {
      if (sidebarRight === null || sidebarRight === void 0 || typeof sidebarRight.openTab !== "function") {
        throw new Error("sidebarRight.openTab is unavailable");
      }
      sidebarRight.openTab(SESSION_PANEL_KIND, { params, revealIfOpened: true });
    };
    if (mountedSessionId(sidebarRight) === target) {
      try {
        open();
        return true;
      } catch {
      }
    }
    try {
      layout?.selectPanel?.(null);
    } catch {
    }
    if (uiWorkspace === null || uiWorkspace === void 0 || typeof uiWorkspace.openSession !== "function") {
      return false;
    }
    try {
      uiWorkspace.openSession(target);
    } catch {
      return false;
    }
    setTimeout(() => {
      try {
        open();
      } catch {
      }
    }, 200);
    return true;
  }
  function hideSessionPanels(ids = void 0) {
    if (sidebarRight === null || sidebarRight === void 0 || typeof sidebarRight.tabsIn !== "function" || typeof sidebarRight.hide !== "function") {
      return 0;
    }
    const sessionIds = Array.isArray(ids) ? ids : sessionIdsOf(sessions);
    let hidden = 0;
    for (const sessionId of sessionIds) {
      if (typeof sessionId !== "string" || sessionId === "") continue;
      let tabs;
      try {
        tabs = sidebarRight.tabsIn(sessionId);
      } catch {
        continue;
      }
      if (!Array.isArray(tabs)) continue;
      for (const tab of tabs) {
        if (tab?.kind !== SESSION_PANEL_KIND) continue;
        const tabId = nonEmptyString(tab.id);
        if (tabId === null) continue;
        try {
          sidebarRight.hide(tabId);
          hidden += 1;
        } catch {
        }
      }
    }
    return hidden;
  }
  return { requestGlobalTab, takeGlobalTab, subscribe, getSnapshot, openGlobalPage, openSessionPanel, hideSessionPanels };
}

// src/client/index.jsx
var PANEL_KEY = "triggers";
var inject = [
  "remote",
  "slots",
  "locale",
  "sidebarRight",
  "sidebarRightTabs",
  "uiConversation",
  "sessions",
  "layout",
  "uiWorkspace"
];
function readOptionalService(ctx, name) {
  try {
    const direct = ctx?.[name];
    if (direct !== void 0 && direct !== null) return direct;
  } catch {
  }
  try {
    return typeof ctx?.get === "function" ? ctx.get(name) ?? null : null;
  } catch {
    return null;
  }
}
function resolveSessionLabel(ctx, sessionId) {
  if (typeof sessionId !== "string" || sessionId === "") return null;
  try {
    const sessions = ctx?.sessions ?? ctx?.get?.("sessions");
    const snapshot = sessions?.list?.getSnapshot?.();
    if (snapshot === null || typeof snapshot !== "object") return null;
    const pools = [snapshot.byId, snapshot.sessions, snapshot.items, snapshot.list];
    for (const pool of pools) {
      if (pool === null || typeof pool !== "object") continue;
      const entry = Array.isArray(pool) ? pool.find((candidate) => candidate?.id === sessionId || candidate?.sessionId === sessionId) : pool[sessionId] ?? void 0;
      if (entry === null || typeof entry !== "object") continue;
      const label = entry.title ?? entry.name;
      if (typeof label === "string" && label.trim() !== "") return label.trim();
    }
  } catch {
  }
  return null;
}
function safeT(translate) {
  return (key, params) => {
    try {
      const text4 = translate(key, params);
      return typeof text4 === "string" && text4 !== "" ? text4 : key;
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
    fiber = ctx.inject([
      "remote.trigger",
      "slots",
      "locale",
      "sidebarRight",
      "sidebarRightTabs",
      "uiConversation",
      "sessions",
      "layout",
      "uiWorkspace"
    ], (child) => {
      const t = safeT(child.locale.bind(MANAGER_NS));
      const tPanel = safeT(child.locale.bind(NS));
      const services = {
        uiConversation: readOptionalService(child, "uiConversation"),
        sessions: readOptionalService(child, "sessions"),
        layout: readOptionalService(child, "layout"),
        uiWorkspace: readOptionalService(child, "uiWorkspace")
      };
      for (const name of Object.keys(services)) {
        if (services[name] === null) warnServiceUnavailable(name);
      }
      const hasConversation = services.uiConversation !== null;
      const hasSessions = services.sessions !== null;
      let isSessionArchived = () => false;
      try {
        const workspaceFiber = child.inject(["workspaces"], (workspaceCtx) => {
          isSessionArchived = (sessionId) => {
            try {
              const workspaces = workspaceCtx.workspaces ?? workspaceCtx.get?.("workspaces");
              const snapshot = workspaces?.list?.getSnapshot?.();
              const ids = snapshot?.archivedSessionIds;
              return Array.isArray(ids) && ids.includes(sessionId);
            } catch {
              return false;
            }
          };
        });
        keep(disposers, () => workspaceFiber?.dispose?.());
      } catch {
      }
      const nav = createTriggerNav({
        layout: services.layout,
        uiWorkspace: services.uiWorkspace,
        sidebarRight: child.sidebarRight ?? null,
        sessions: child.sessions ?? services.sessions
      });
      keep(disposers, child.locale.register(NS, DICTIONARIES));
      keep(disposers, child.locale.register(MANAGER_NS, DICTIONARIES));
      keep(disposers, injectStyles());
      const remote = createTriggerRemote({ ctx: child });
      const store = createTriggerStore({
        remote,
        visibility: typeof document === "undefined" ? null : document,
        // v1.2: no auto-refresh from remote changes (tool calls / task runs).
        // Refresh happens on plugin start, manager entry, UI writes, manual button.
        polling: false
      });
      keep(disposers, () => store.dispose());
      store.start();
      const sessionCache = createSessionTaskCache({ remote });
      keep(disposers, () => sessionCache.dispose());
      function seat(name, definition, component) {
        return bindSlot(
          child.slots,
          name,
          definition,
          component,
          (dispose) => keep(disposers, dispose)
        );
      }
      if (hasConversation) {
        try {
          const eventRegistry = services.uiConversation?.events;
          if (typeof eventRegistry?.register !== "function") {
            throw new Error("uiConversation.events.register is unavailable");
          }
          keep(disposers, eventRegistry.register(createTriggerSourceDefinition()));
          keep(disposers, eventRegistry.register(createTriggerDeliveryDefinition()));
        } catch (error) {
          warnSlotUnavailable("conversation.chat.turnTail", error);
        }
      }
      keep(
        disposers,
        child.sidebarRightTabs.register({
          id: SESSION_PANEL_ID,
          kind: SESSION_PANEL_KIND,
          priority: "extension",
          keepMounted: true,
          title: () => t("sessionPanel.title")
        })
      );
      keep(
        disposers,
        child.slots.inject("sidebar.right.pane.tab", () => child.slots.register({
          name: "sidebar.right.pane.tab",
          key: SESSION_PANEL_ID,
          locale: MANAGER_NS,
          inject: () => ({
            remote,
            t,
            localeService: child.locale,
            getSessionLabel: (sessionId) => resolveSessionLabel(child, sessionId),
            onOpenGlobal: () => {
              try {
                nav.hideSessionPanels();
              } catch {
              }
              nav.openGlobalPage("calendar");
            },
            onWrote: () => {
              try {
                store.refreshNow();
              } catch {
              }
            }
          })
        }, SessionTriggerPanel))
      );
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
            remote,
            t,
            localeService: child.locale,
            pageNav: nav,
            getSessionLabel: (sessionId) => resolveSessionLabel(child, sessionId),
            isSessionArchived: (sessionId) => isSessionArchived(sessionId),
            onHideSessionPanels: () => nav.hideSessionPanels()
          })
        }, ManagerPage))
      );
      if (hasConversation) {
        seat(
          "conversation.session.header.utilities",
          {
            name: "conversation.session.header.utilities",
            id: "trigger-chip",
            order: 5,
            locale: MANAGER_NS,
            inject: (sessionId) => ({
              sessionId: typeof sessionId === "string" && sessionId !== "" ? sessionId : resolveActiveSessionId(child),
              // Slot injection can run before the main view retains a session;
              // the chip subscribes to sessions.list and resolves it live.
              sessions: child.sessions ?? null,
              getSessionId: () => resolveActiveSessionId(child),
              store,
              t,
              open: (sessionId2) => nav.openSessionPanel(sessionId2, { page: "calendar" })
            })
          },
          SessionTriggerChip
        );
      }
      if (hasSessions) {
        seat(
          "sidebar.session.row.leading",
          {
            name: "sidebar.session.row.leading",
            id: "trigger-mark",
            order: 12,
            locale: MANAGER_NS,
            inject: () => ({
              store,
              t,
              open: (sessionId) => nav.openSessionPanel(sessionId, { page: "calendar" })
            })
          },
          SessionRowMark
        );
        seat(
          "sidebar.session.row.hover",
          {
            name: "sidebar.session.row.hover",
            id: "trigger-tasks",
            order: 12,
            locale: MANAGER_NS,
            inject: () => ({
              store,
              cache: sessionCache,
              t,
              openTaskDetail: (options) => {
                const sessionId = options?.sessionId;
                if (typeof sessionId !== "string" || sessionId === "") return;
                nav.openSessionPanel(sessionId, { page: "list", taskId: options?.taskId });
              }
            })
          },
          SessionHoverCard
        );
      }
      if (hasConversation) {
        seat(
          "conversation.chat.turnTail",
          {
            name: "conversation.chat.turnTail",
            id: "trigger-delivery",
            order: 20,
            locale: MANAGER_NS,
            inject: (sessionId) => ({
              t,
              localeService: child.locale,
              open: (taskId) => {
                if (typeof sessionId !== "string" || sessionId === "") return;
                nav.openSessionPanel(sessionId, { page: "list", taskId });
              }
            })
          },
          TriggerDeliveryChip
        );
      }
      if (hasConversation) {
        seat(
          "conversation.input.left",
          {
            name: "conversation.input.left",
            id: "trigger-calendar",
            order: 30,
            locale: MANAGER_NS,
            inject: (sessionId) => ({
              sessionId: typeof sessionId === "string" && sessionId !== "" ? sessionId : null,
              t,
              onOpen: (sid) => nav.openSessionPanel(sid, { page: "calendar" })
            })
          },
          ComposerCalendarButton
        );
      }
      seat(
        "settings.section",
        {
          name: "settings.section",
          id: "trigger",
          order: 120,
          label: () => t("settings.title"),
          locale: MANAGER_NS,
          inject: () => ({ remote, t, localeService: child.locale })
        },
        TriggerSettingsSection
      );
      seat(
        "settings.section.icon",
        {
          name: "settings.section.icon",
          id: "trigger",
          order: 120,
          label: () => t("settings.title"),
          locale: MANAGER_NS
        },
        TriggerPanelIcon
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
