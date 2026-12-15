/**
 * 模拟运行（B21）测试夹具：真实 B01/B14/B15 + 轻量 fake 存储/触发器管理器。
 *
 * fake 存储只实现被模拟链路用到的读接口，并记录所有“真实写入”调用，
 * 便于断言“模拟零副作用”。
 */

import { createActionExecutor } from '../../src/action-exec/index.js'
import { createEvalFunctions } from '../../src/action-exec/index.js'
import { createExpressionEngine } from '../../src/expression/index.js'
import { createSimulator } from '../../src/simulation/index.js'
import { createEventTriggers } from '../../src/trigger-event/index.js'
import { createKeywordTrigger } from '../../src/trigger-keyword/index.js'
import { createProbeTriggers } from '../../src/trigger-probe/index.js'

export const NOW = 1_700_000_000_000

/** @returns {{ now: () => number, set: (value: number) => void }} */
export function makeClock(start = NOW) {
  let value = start
  return { now: () => value, set: (next) => { value = next } }
}

/** @returns {import('../../src/contracts/index.js').Logger} */
export function makeLogger() {
  const entries = []
  const record = (level) => (...args) => entries.push({ level, args })
  return {
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  }
}

/**
 * 创建任务对象（compiled 由表达式引擎编译）。
 *
 * @param {{
 *   taskId: string,
 *   sessionId?: string | null,
 *   available?: boolean,
 *   version?: number,
 *   name?: string,
 *   triggerType?: string,
 *   triggerConfig?: object,
 *   triggerEvents?: string[],
 *   delayMs?: number,
 *   limits?: { maxPerDay?: number, maxTotal?: number },
 *   filter?: string | null,
 *   action?: string | null,
 *   state?: object,
 * }} spec
 * @returns {object}
 */
export function makeTask(spec, expressionEngine) {
  const config = {
    taskId: spec.taskId,
    name: spec.name ?? spec.taskId,
    triggerType: spec.triggerType ?? 'at',
    triggerConfig: spec.triggerConfig ?? { kind: 'at', at: '2030-01-01T00:00:00' },
    triggerEvents: spec.triggerEvents ?? [],
    ...(spec.delayMs === undefined ? {} : { delayConfig: { delayMs: spec.delayMs } }),
    ...(spec.limits === undefined ? {} : { limitConfig: spec.limits }),
  }
  return Object.freeze({
    taskId: spec.taskId,
    sessionId: spec.sessionId === undefined ? 's1' : spec.sessionId,
    available: spec.available !== false,
    version: spec.version ?? 1,
    config: Object.freeze(config),
    compiled: Object.freeze({
      filter: spec.filter ? expressionEngine.compile(spec.filter, { mode: 'filter' }) : null,
      action: spec.action ? expressionEngine.compile(spec.action, { mode: 'action' }) : null,
    }),
    state: Object.freeze(spec.state ?? {}),
  })
}

/**
 * @param {{
 *   tasks: object[],
 *   vars?: Map<string, unknown>,
 *   states?: Map<string, object>,
 *   poolEntries?: Record<string, string[]>,
 *   now?: number,
 * }} options
 */
export function makeHarness(options) {
  const clock = makeClock(options.now ?? NOW)
  const logger = makeLogger()
  const records = []
  const stateWrites = []
  const varWrites = []
  const tasks = new Map((options.tasks ?? []).map((task) => [task.taskId, task]))
  const vars = new Map(options.vars ?? [])
  const states = new Map(options.states ?? [])
  const securityCalls = []
  const poolDraws = []

  const security = {
    async runShell(...args) {
      securityCalls.push(['runShell', ...args])
      throw new Error('模拟期间不应执行 shell')
    },
    async fetchUrl(...args) {
      securityCalls.push(['fetchUrl', ...args])
      throw new Error('模拟期间不应访问网络')
    },
    checkShellCommand: () => ({ ok: true, argv: [] }),
    checkWebUrl: () => ({ ok: true, url: '' }),
  }

  const poolStore = {
    draw(kind, name, count) {
      poolDraws.push([kind, name, count])
      const values = options.poolEntries?.[`${kind}:${name}`] ?? []
      return values.slice(0, count).map((value, index) => ({ id: `e${index}`, value, weight: 1 }))
    },
  }

  const expressionEngine = createExpressionEngine({
    functions: createEvalFunctions({ poolStore }),
  })

  const taskStorage = {
    getTaskById(taskId) {
      return tasks.get(taskId) ?? null
    },
    findTaskByEvent(fullEventNames) {
      const matched = []
      for (const task of tasks.values()) {
        if (!task.available) {
          continue
        }
        const expanded = task.config.triggerEvents.map((name) =>
          name.includes('/') ? name : `${task.sessionId ?? 'global'}/${name}`,
        )
        if (fullEventNames.some((name) => expanded.includes(name))) {
          matched.push(task)
        }
      }
      return matched
    },
    updateVars(changes) {
      varWrites.push([...changes.entries()])
      return [...changes.keys()]
    },
    getVar(sessionId, _taskId, name) {
      const full = name.includes('/') ? name : `${sessionId ?? 'global'}/${name}`
      return vars.get(full)
    },
    getVarFullNameRd(sessionId, _taskId, name) {
      return name.includes('/') ? name : `${sessionId ?? 'global'}/${name}`
    },
    getVarFullNameWr(sessionId, _taskId, name) {
      return name.includes('/') ? name : `${sessionId ?? 'global'}/${name}`
    },
    getEventFullName(sessionId, name) {
      return name.includes('/') ? name : `${sessionId ?? 'global'}/${name}`
    },
    getVarEventFullName(fullVarName) {
      const [scope, rest] = fullVarName.split('/')
      return `${scope}/var:${rest}`
    },
  }

  const stateStore = {
    openScope: async () => ({
      getState: (taskId) => states.get(taskId),
      setState(taskId, next) {
        stateWrites.push([taskId, next])
        return Promise.resolve()
      },
      flush: () => Promise.resolve(),
    }),
  }

  const runStore = {
    openScope: async () => ({
      append(entry) {
        records.push(entry)
        return Promise.resolve()
      },
      flush: () => Promise.resolve(),
    }),
  }

  const probes = createProbeTriggers({
    security,
    expression: expressionEngine,
    resolveTimeSnapshot: () => ({}),
    logger,
    onProbeFailure: () => {},
  })

  const eventTriggers = createEventTriggers({ logger })
  const keywordTrigger = createKeywordTrigger({ logger })

  const extraTriggers = options.extraTriggers ?? {}

  const triggerManager = {
    getTriggerType(triggerType) {
      if (extraTriggers[triggerType] !== undefined) {
        return extraTriggers[triggerType]
      }
      const probe = probes.find((item) => item.getSupportTriggerType().includes(triggerType))
      if (probe !== undefined) {
        return probe
      }
      const eventTrigger = eventTriggers.find((item) =>
        item.getSupportTriggerType().includes(triggerType),
      )
      if (eventTrigger !== undefined) {
        return eventTrigger
      }
      if (keywordTrigger.getSupportTriggerType().includes(triggerType)) {
        return keywordTrigger
      }
      return { isSingleShot: () => triggerType === 'at' }
    },
  }

  const simulator = createSimulator({
    taskStorage,
    stateStore,
    runStore,
    poolStore,
    expressionEngine,
    triggerManager,
    clock,
    logger,
    maxRounds: 64,
  })

  return {
    simulator,
    clock,
    logger,
    records,
    stateWrites,
    varWrites,
    tasks,
    vars,
    states,
    securityCalls,
    poolDraws,
    expressionEngine,
    actionExecutor: createActionExecutor({
      taskStorage,
      poolStore,
      expressionEngine,
      clock,
      logger,
    }),
  }
}
