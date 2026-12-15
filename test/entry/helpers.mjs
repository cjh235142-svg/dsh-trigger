/**
 * B19 entry 测试辅助：宿主端口 fake + 全量 fake 模块工厂。
 *
 * - `makeFakeModules()` 为每个 B00–B18 工厂返回带调用记录的假对象；
 *   工厂键名与 wire.js 的 `modules` 注入表一致。
 * - 所有创建调用写入 `log`；关闭/刷新写入 `closes`，用于断言顺序。
 * - 宿主端口只提供 wire/delivery/host-bridge 需要的字段。
 */

/**
 * 测试默认存储根。按进程隔离：同一 storage root 只允许一个存活插件实例，
 * 而 node --test 会并行跑多个测试文件（不同进程），共用固定路径会互相触发实例锁。
 */
export const DEFAULT_ROOT = `/tmp/dsh-trigger-entry-test-${process.pid}`

/** 记录日志调用。 */
export function makeLogger() {
  /** @type {{ level: string, args: unknown[] }[]} */
  const entries = []
  const record = (level) => (...args) => entries.push({ level, args })
  return {
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
    entries,
    warnings: () => entries.filter((entry) => entry.level === 'warn'),
    errors: () => entries.filter((entry) => entry.level === 'error'),
  }
}

/** 固定时钟（wire 只透传，不推进时间）。 */
export function makeClock(now = 1_700_000_000_000) {
  return {
    now: () => now,
    setTimeout: () => 0,
    clearTimeout: () => {},
  }
}

/**
 * 宿主端口 fake：sessions.list/flush、agents.get、ctx.on、tools.register。
 *
 * @param {Record<string, unknown>} [overrides]
 */
export function makeHost(overrides = {}) {
  // 模拟真实 Cordis 的 callable logger：typeof === 'function' 且带 debug/info/warn/error。
  const baseLogger = makeLogger()
  const logger = Object.assign((name = 'dsh-trigger') => name, baseLogger.logger)
  const { entries, warnings, errors } = baseLogger
  const clock = makeClock()
  const messages = []
  const followups = []
  const flushes = []
  const onCalls = []
  const offCalls = []
  const provided = []
  const agent = {
    session: { id: 'sess-1' },
    followup(message) {
      followups.push(message)
    },
  }
  const host = {
    logger,
    defaultRoot: DEFAULT_ROOT,
    clock,
    sessions: {
      list: () => [{ id: 'sess-1' }],
      flush: async (session) => {
        flushes.push(session)
        return true
      },
    },
    agents: {
      get: (sessionId) => (sessionId === 'sess-1' ? agent : undefined),
    },
    createUserMessage: (payload) => {
      messages.push(payload)
      return { id: 'msg-1', ...payload }
    },
    defineTool: (definition) => definition,
    tools: {
      register: (definition) => definition,
    },
    provide: (name, value) => {
      provided.push({ name, value })
      return () => {}
    },
    on: (event, handler) => {
      onCalls.push({ event, handler })
      let active = true
      return () => {
        if (!active) {
          return
        }
        active = false
        offCalls.push(event)
      }
    },
    ...overrides,
  }
  return {
    host,
    agent,
    messages,
    followups,
    flushes,
    onCalls,
    offCalls,
    provided,
    logger,
    entries,
    warnings,
    errors,
  }
}

/**
 * 构造全量 fake 模块。覆盖项在默认项之后合并（键 = 工厂名）。
 *
 * @param {Record<string, Function>} [overrides]
 */
export function makeFakeModules(overrides = {}) {
  /** @type {string[]} */
  const log = []
  /** @type {string[]} */
  const closes = []
  /** @type {Record<string, any>} */
  const fakes = {}
  /** @type {Record<string, any>} */
  const factoryOptions = {}
  const registeredTriggers = []
  const posted = []

  /**
   * @param {string} name
   * @param {Record<string, any>} [extra]
   */
  function fake(name, extra = {}) {
    const obj = {
      __name: name,
      ...extra,
      async close() {
        closes.push(`${name}.close`)
      },
    }
    fakes[name] = obj
    return obj
  }

  const calendar = fake('calendar', {
    async open() {
      log.push('calendar.open')
    },
    getYears: () => ({}),
  })
  const security = fake('security', {
    async open() {
      log.push('security.open')
    },
    async runShell() {
      throw new Error('not used')
    },
    async fetchUrl() {
      throw new Error('not used')
    },
  })
  const configStore = fake('configStore', {
    openScope: async () => ({}),
    listSessionIds: async () => [],
    deleteSession: async () => {},
  })
  const stateStore = fake('stateStore', {
    openScope: async () => ({}),
    async flush() {
      closes.push('stateStore.flush')
    },
  })
  const runStore = fake('runStore', {
    openScope: async () => ({}),
    async flush() {
      closes.push('runStore.flush')
    },
  })
  const poolStore = fake('poolStore', {
    async open() {
      log.push('poolStore.open')
    },
    draw: () => [],
    async flush() {
      closes.push('poolStore.flush')
    },
  })
  const taskStorage = fake('taskStorage', {
    openScope: async () => ({}),
    getVar: () => undefined,
    getVarFullNameWr: () => 'global/var:x',
    getEventFullName: (name) => name,
    getTaskById: () => undefined,
    findTaskByEvent: () => [],
    updateVars: () => [],
    getVarEventFullName: (name) => name,
    deleteTask: async () => {},
  })
  const timer = fake('timer', {})
  const expressionEngine = fake('expressionEngine', {
    compile: () => ({}),
    evaluate: () => null,
    render: () => '',
  })
  const actionExecutor = fake('actionExecutor', {
    createTimeSnapshot(ms) {
      log.push(`executor.snapshot:${ms}`)
      return { timestamp: ms }
    },
    runFilter: () => false,
    runAction: () => ({ value: undefined, changes: new Map(), events: [], prompts: [] }),
  })
  const evalFunctions = { promptPool: () => null }
  const triggerManager = fake('triggerManager', {
    register(trigger) {
      log.push('triggerManager.register')
      registeredTriggers.push(trigger)
    },
    getNextAt: () => null,
  })
  /** 假 lifecycle 的变更监听器（wire 通过 onChanged 订阅）。 */
  const changeListeners = []
  const inbox = fake('inbox', {
    post(message) {
      log.push('inbox.post')
      posted.push(message)
    },
    register: () => {},
    async flush() {},
  })
  const lifecycle = fake('lifecycle', {
    async start() {
      log.push('lifecycle.start')
    },
    async deleteTask(sessionId, taskId) {
      log.push(`lifecycle.deleteTask:${String(sessionId)}:${taskId}`)
    },
    async ensureScope() {
      return {}
    },
    async handleCommand() {
      return {}
    },
    onChanged(listener) {
      changeListeners.push(listener)
      return () => {
        const index = changeListeners.indexOf(listener)
        if (index !== -1) {
          changeListeners.splice(index, 1)
        }
      }
    },
  })
  const dispatcher = fake('dispatcher', {
    cancelDelay(taskId) {
      log.push(`dispatcher.cancelDelay:${taskId}`)
    },
    async handleTrigger() {
      return {}
    },
    async executeTask() {
      return { status: 'ok', stats: {}, rounds: 0, truncated: false }
    },
  })
  const authorizer = fake('authorizer', {
    registerRule: () => () => {},
  })
  const tools = fake('tools', {
    register() {
      log.push('tools.register')
    },
  })
  const interop = fake('interop', {
    api: { apiVersion: 1 },
  })

  /** @type {Record<string, any>[]} */
  const timeTriggers = [
    { __type: 'time-1' },
    { __type: 'time-2' },
    { __type: 'time-3' },
    { __type: 'time-4' },
    { __type: 'time-5' },
  ]
  /** @type {Record<string, any>[]} */
  const eventTriggers = [{ __type: 'event' }, { __type: 'variable' }]
  const keywordTrigger = { __type: 'keyword' }
  /** @type {Record<string, any>[]} */
  const probeTriggers = [{ __type: 'shell' }, { __type: 'web' }]

  const modules = {
    createCalendarStore(options) {
      log.push('createCalendarStore')
      factoryOptions.createCalendarStore = options
      return calendar
    },
    createSecurity(options) {
      log.push('createSecurity')
      factoryOptions.createSecurity = options
      return security
    },
    createConfigStore(options) {
      log.push('createConfigStore')
      factoryOptions.createConfigStore = options
      return configStore
    },
    createStateStore(options) {
      log.push('createStateStore')
      factoryOptions.createStateStore = options
      return stateStore
    },
    createRunStore(options) {
      log.push('createRunStore')
      factoryOptions.createRunStore = options
      return runStore
    },
    createPoolStore(options) {
      log.push('createPoolStore')
      factoryOptions.createPoolStore = options
      return poolStore
    },
    createTaskStorage(options) {
      log.push('createTaskStorage')
      factoryOptions.createTaskStorage = options
      return taskStorage
    },
    createTimer(options) {
      log.push('createTimer')
      factoryOptions.createTimer = options
      return timer
    },
    createEvalFunctions(options) {
      log.push('createEvalFunctions')
      factoryOptions.createEvalFunctions = options
      return evalFunctions
    },
    createExpressionEngine(options) {
      log.push('createExpressionEngine')
      factoryOptions.createExpressionEngine = options
      return expressionEngine
    },
    createActionExecutor(options) {
      log.push('createActionExecutor')
      factoryOptions.createActionExecutor = options
      return actionExecutor
    },
    createTriggerManager(options) {
      log.push('createTriggerManager')
      factoryOptions.createTriggerManager = options
      return triggerManager
    },
    createTimeTriggers(options) {
      log.push('createTimeTriggers')
      factoryOptions.createTimeTriggers = options
      return timeTriggers
    },
    createEventTriggers(options) {
      log.push('createEventTriggers')
      factoryOptions.createEventTriggers = options
      return eventTriggers
    },
    createKeywordTrigger(options) {
      log.push('createKeywordTrigger')
      factoryOptions.createKeywordTrigger = options
      return keywordTrigger
    },
    createProbeTriggers(options) {
      log.push('createProbeTriggers')
      factoryOptions.createProbeTriggers = options
      return probeTriggers
    },
    createInbox(options) {
      log.push('createInbox')
      factoryOptions.createInbox = options
      return inbox
    },
    createLifecycle(options) {
      log.push('createLifecycle')
      factoryOptions.createLifecycle = options
      return lifecycle
    },
    createDispatcher(options) {
      log.push('createDispatcher')
      factoryOptions.createDispatcher = options
      return dispatcher
    },
    createAuthorizer(options) {
      log.push('createAuthorizer')
      factoryOptions.createAuthorizer = options
      return authorizer
    },
    createTools(options) {
      log.push('createTools')
      factoryOptions.createTools = options
      return tools
    },
    createInterop(options) {
      log.push('createInterop')
      factoryOptions.createInterop = options
      return interop
    },
  }

  return {
    modules: { ...modules, ...overrides },
    log,
    closes,
    fakes,
    factoryOptions,
    registeredTriggers,
    posted,
    changeListeners,
    interop,
    timeTriggers,
    eventTriggers,
    keywordTrigger,
    probeTriggers,
  }
}
