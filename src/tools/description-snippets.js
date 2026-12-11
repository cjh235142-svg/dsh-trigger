/**
 * 工具说明/帮助正文共用的固定措辞（《工具帮助与描述优化计划》§3）。
 *
 * 同一概念只在这里定义一次；工具 schema 与 help 正文都引用这些常量，
 * 测试断言它们原样出现在对应位置，避免口径漂移。
 */

/** `scope` 参数的统一 description。 */
export const SCOPE_DESCRIPTION = '省略=当前会话；global=全局；其它=会话 id（跨作用域需授权）'

/** 表达式（filter/condition）统一提示。 */
export const EXPR_HINT = '过程式只读表达式；顶层 true 才通过；语法/函数见 trigger_help("expressions")'

/** 事件名规则。 */
export const EVENTS_RULE = '裸名=任务作用域；跨域加 global/ 或 <sid>/；不能含 "-"'

/** 探针前置条件。 */
export const PROBE_HINT = 'shell/web 需先加白名单（trigger_security）'

/** 动作数组的五种 kind 形状。 */
export const ACTIONS_SHAPE = '按序执行：{kind:"sendPrompt",prompt}/{kind:"sendEvent",event}/{kind:"sentEventPool",pool,count?}/{kind:"setVar",name,expression}/{kind:"expression",source}'

/** 动作细节指针。 */
export const ACTIONS_HINT = '细节见 trigger_help("actions")'

/** 变量规则。 */
export const VARIABLE_RULE = '标量；null=删除；仅动作链 setVar 产生变量事件'

/** 批量 taskId 规则（get/delete）。 */
export const BATCH_RULE = 'taskId 可传数组（同一 scope，最多 50；缺失项进 missing）'

/** 时长字段统一写法（毫秒 + 范围）。 */
export const duration = (range) => `毫秒（${range}）`