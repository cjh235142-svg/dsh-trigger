# dsh-trigger插件需求与架构设计

## 需求

触发器被触发, 且满足过滤条件, 在经过可选延时后, 执行指定动作

触发器包括:
- 延迟一定时间后触发
- 指定时间点触发
- 周期性触发, 可选抖动, 可选随机
- shell探针触发
- web探针触发
- 事件触发

过滤条件包括:
- 变量相关的逻辑表达式, 如 `(${time.hour} >= 12) && (${weather} == "fine")`
- 内置条件, 如触发器执行次数限制

可选延时:
- 在触发器触发且满足过滤条件后, 可选择延时一段时间后执行. 延时一段时间二次检查过滤条件, 若不满足则跳过此次执行

动作包括:
- 使用可配置的提示词唤醒当前会话
- 发送一个或多个事件以触发其他触发器
- 执行一条变量相关的动作表达式

## 整体链路

```
触发 --mq-> 过滤 -> 延时 -> 执行
```

## 术语表

- 任务
    指代一条 `触发->执行` 链路的所有配置与状态的集合
    每一条`触发->执行`链路都是一条任务

- 会话
    指在dsh中的会话

- 触发器
    指任务触发条件的实现, 如 单次时间触发, 可选随机的循环时间触发, CRON触发, 事件/变量触发, shell探针触发, web探针触发等

- 单次时间触发
    包括指定时间点触发/delay一段时间
    delay一段时间在运行时**视作**指定时间点触发
    单次时间触发未通过过滤器不重试

- 随机循环时间触发
    不指定随机时为普通循环触发
    可指定 抖动 正态 均匀 指数 等随机方式

- CRON触发
    正常的CRON表达式

- 事件/变量触发
    收到指定事件/指定变量变更后触发, 触发器主要监听系统事件, 其他事件/变量在事件分发时触发
    系统事件由事件触发器接收后, 通过 sendTriggerMsg(None, eventName) 投递给消费者统一分发
    任务配置中的事件名带前缀时按前缀匹配; 不带前缀时按任务所属作用域补全
    全局任务触发时使用全局上下文(无会话); 会话任务使用任务自身的 sessionId

- shell探针触发
    按指定间隔轮询shell指令, 直到满足指定条件
    指定条件待定

- web探针触发
    按指定时间发送GET请求, 直到满足指定条件
    指定条件待定
    探针的具体条件与轮询参数由触发器子类封装; 本文只定触发器子类接口, 参数后续补充

- 作用域
    作用域是指**任务/变量/事件**的作用范围
    作用域包括 `系统作用域 > 全局作用域 > 会话作用域 > 任务作用域`
    系统作用域主要包括插件提供的只读的变量/事件, 例如`${time}`
    全局作用域主要包括全局任务/全局变量/全局事件
    会话作用域主要包括某一会话的任务/变量/事件
    任务作用域主要包括某一任务的只读变量/事件, 如任务当天执行计数, 上一次执行时间, 任务名称, 触发事件名称, 探针输出内容等
    变量读取时作用域遵循覆盖关系, 即小作用域可遮蔽大作用域. 变量写入时只会写入当前作用域
    跨作用域写入使用带前缀名称: 全局任务写会话变量/事件时直接写 `<sessionId>/x`; 创建/修改时校验目标并做权限检查, 运行时不再推断目标
    事件使用时不加前缀固定为当前作用域
    以下使用"会话任务"/"全局任务"/"会话变量"/"全局变量"/"系统变量"/"系统函数"等缩略语称呼对应作用域的任务/变量/事件

- 变量
    每个变量都是一个键值对, 值的类型与JSON类型一致, 不包括数组和对象
    每一个作用域都有一份当前作用域的变量集合
    寻找变量时按作用域从小到大寻找
    可通过路径前缀实现寻找指定作用域的变量

- 事件
    每个事件都是一个自命名字符串
    事件是运行时动态产生的, 生命周期持续至分发完成即销毁

- 变量变更事件
    一个语法糖, 用于简化变量变更触发的实现复杂度
    变量变更时自动生成`<作用域>/var:<变量名>`的事件, 按事件分发
    触发时自动将变量变更触发**视作**对应的事件触发

- 生命周期
    生命周期指变量/事件等对象的存在时长
    事件生命周期仅局限于分发过程中, 分发结束即销毁
    变量生命周期和dsh-web服务端一致, 重启即销毁, 以简化存储逻辑

- 表达式
    变量相关的表达式, 支持调用内部提供的工具函数

- 过滤条件
    用户输入的逻辑表达式, 求值为真时继续, 为假时放弃

- 内部过滤条件
    在过滤时将任务每天执行次数等限制**视作**内部过滤条件, 与过滤条件同时满足(and)才算通过, 用于简化实现逻辑

- 逻辑表达式
    在**过滤**阶段使用的, 仅有逻辑判断,基础运算和工具函数的表达式, 如`> >= == != <= < ! && || & | ^ ~ ()`等

- 动作表达式
    在**动作**阶段使用的, 除**逻辑表达式**外, 允许使用特殊函数及赋值表达式对变量进行赋值或产生动作, 如`${xxx}=${a}+${b};`

- 工具函数
    可在变量相关表达式中使用的, 用于提供仅使用表达式无法实现的功能如字符串长度
    无副作用, 可重入
    工具函数列表待定

- 特殊函数
    可在动作表达式中使用的, 特殊的函数.
    有副作用, 不可重入
    用于简化实现逻辑
    如使用`${sendEvent(<事件名称>)}`发送事件, 或使用`${sentEventPool(<事件池名称>, <挑选数量>)}按权重挑选n个事件发送`
    以及使用`${sendPrompt(<模板>)}`发送提示词
    提供的发送事件动作在创建时自动创建为`sendEvent`表达式(语法糖)
    提供的发送提示词动作在创建任务时自动创建为`sendPrompt`表达式(语法糖)

- 路径前缀
    用于区分不同作用域的**变量/事件**前缀
    包括: 
        系统作用域: `sys/xxx`
        全局作用域: `global/xxx`
        会话作用域: `<会话id>/xxx`
    如果没有路径前缀就按作用域从小到大寻找

- 命名规则
    可设置的事件/变量的命名规则
    允许字符: [0-9A-Za-z._]
    首字符限制: 首字符只能是[a-zA-Z_]
    区分大小写
    内部保留字符: [/:] 用于变量事件和作用域等
  

- 事件分发
    事件分发是指, 在某一任务发送事件后, 处理该事件及其触发的任务发送的后续事件及执行任务的整个流程
    事件分发实现有以下约束:
        1. 一次事件分发过程中每种事件最多发送一次
        2. 一次事件分发过程中每个任务最多执行一次
        3. 事件分发过程需保证无微时序
        4. 事件分发结果需尽量贴合正常逻辑

- 提示词
    发送到当前会话的提示词
    可使用变量`{{<变量名>}}`, 提示词池`{{promptPool(<提示词池名称>)}}`等, 直接复用逻辑表达式求值部分加转字符串

- 提示词池
    用于保存提示词预设的存储池, 全局共享
    内容可使用变量
    支持指定权重, 在发送时按权重抽取一条发送
    提示词池使用系统函数调用. 不区分调用位置, 可以在任意支持执行函数的位置使用以简化实现, 但不推荐在提示词外的地方使用

- 事件池
    用于保存事件预设的存储池, 全局共享
    支持指定权重, 在发送时按权重抽取n条发送
    事件池使用系统函数发送. 只在动作表达式中允许调用

- 权限
    会话任务只能设置会话变量/事件
    全局任务可以设置全局变量/事件
    全局任务允许设置会话变量/事件, 但不推荐使用
    全局任务没有当前会话, 不能使用 sendPrompt
    
- 授权
    本插件的工具中, 
        用于查看/创建/修改/删除**当前**会话任务/变量的工具**不需要授权**
        用于查看/创建/修改/删除**其他会话或全局**任务/变量的工具需要**用户手动授权**
        用于查看 提示词池/事件池 的工具**不需要授权**
        用于创建/修改/删除 提示词池/事件池 的工具需要**用户手动授权**

- 任务配置
    任务配置是任务的相关参数的集合, 不包括运行状态与执行记录
    任务配置使用配置文件固化, 每个会话一个文件, 全局任务单独一个文件

- 任务状态
    任务状态是任务当前运行状态的集合; 变量本身仅存内存, 不在其中
    任务执行统计如任务本日执行次数, 上次执行时间等使用普通文件固化, 其他不固化
    任务执行统计采用每天轮换, 仅追加的方式固化. 每一行记录一次完整的任务状态
    每条记录携带 格式版本, 插件版本, 时间, 任务ID, 完整状态. 使用json格式
    读取时从最近日期的文件往前, 每个任务取最新一条; 若该条日期早于今天, 清零按天字段
    删除任务时追加一条 deleted=true 的记录, 不重写文件
    最多保留近7天的任务状态记录

- 执行记录
    执行记录是任务执行时留下的记录, 用于审计任务执行及调试
    执行记录采用每天轮换, 仅追加的方式固化, 每行一条记录.
    执行记录携带 格式版本, 插件版本, 时间, 任务ID, 结果, 及任务的详细执行信息, 包括触发层级等
    最多保留近30天的任务执行记录
    
- 任务ID
    任务的UUID, 在整个dsh实例中唯一

- 任务版本号
    任务的U32版本号, 重启后置零, 每次配置修改+1, 用于丢弃修改过的在途任务

## 具体实现

### 运行时安全

1. shell 探针在只读沙箱中执行, 命令受全局白名单约束
2. web 探针禁止访问局域网/内网地址, URL 受全局白名单约束
3. 表达式使用自建 AST 解释器, 只允许给定函数, 不使用 JS eval
4. 工具清单与人工审批细节后续补充

### 变量存储

1. 仅存储在内存

2. 提供变量写入/读取相关接口

#### 定义和接口(伪代码)

```
Class DshTriggerVars
{
    map<name, value> vars;

    setVar(name, value);
    getVar(name);
    getIterator(None);
}
```

### 任务状态存储

1. 使用普通文件存储, 按会话分文件, 按天轮转, 只追加; 删除任务时追加删除记录, 不重写文件

2. 初始化时从近到远读取保留的文件, 每个任务取最新一条状态, 更新状态

3. 提供任务状态的更新/读取相关接口

4. 在日期变更时进行文件轮换与超过保存日期的旧文件删除. 日期轮换时部分变量需要清零

#### 定义和接口(伪代码)

```
Class DshTriggerTaskState
{
    taskId;
    Date;
    lastActionTime;
    todayActionTimes;
    //...
}
/**
* 状态存储类 每个会话一个, 全局单独一个(sessionId==None)
*/
Class DshTriggerTaskStateStorage
{
    sessionId;
    fdDate;
    fd;
    /*
    * 状态列表, 每个任务一个
    */
    DshTriggerTaskState states[];
    //...
    /**
    * 初始化, 打开文件, 更新状态.
    */
    constructor(sessionId, statePath);
    /**
    * 写入一次完整状态
    */
    setState(DshTriggerTaskState state);
    /*
    * 获取某任务的最新状态
    */
    getState(taskId);

    /*
    * 获取迭代器
    */
    getIterator(None);

    /**
    * 删除任务状态, 追加删除记录, 不重写文件
    */
    deleteTask(taskId);
}
```

### 任务存储

1. 使用文件存储任务配置, 使用写入+重命名的方式更新

2. 提供对任务配置的增删改查接口

3. 提供COW更新和只读迭代器, 支持一写多读场景的异步调用

4. 提供对var和state的接口封装, 处理作用域

#### 定义和接口(伪代码)

```
/**
* 任务配置
*/
Class DshTriggerTaskConfig
{
    taskId;
    available;
    triggerEvents[];
    triggerType;
    triggerConfig;
    filterConfig;
    delayConfig;
    actionConfig;
    limitConfig;
    //...
}
/*
** 任务在内存中的形式
*/
Class DshTriggerTask
{
    sessionId; // 置空代表全局任务
    DshTriggerTaskConfig config;
    version;
    DshTriggerTaskState state; // 任务状态视图, 由所在会话的 DshTriggerTaskStateStorage 管理
    //...
}

Class DshTriggerTaskList
{
    sessionId;
    fd;
    DshTriggerVars vars;
    map<taskId, DshTriggerTask> tasks; // 任务列表, COW更新点
    map<eventName, tasks[]> eventLookupTable; // 事件->任务 反查表
    //...

    constructor(sessionId, path); // 初始化, 从文件中读取配置, 建立事件->任务反查表, 以及触发DshTriggerTaskStateStorage初始化
    //更新时首先复制新的map, 修改后替换旧map
    insertTask(DshTriggerTaskConfig); //插入task, 返回taskId
    getTask(taskId); //查找task, 返回DshTriggerTask
    updateTask(taskId, DshTriggerTaskConfig); //更新task
    deleteTask(taskId); // 删除task
    getTaskIterator(None); // 获取迭代器, 使用闭包存储tasks引用

    //变量相关, 直接转发到DshTriggerVars
    setVar(name, value);
    getVar(name);
    getVarIterator(None);

    //event相关
    findTaskByEvent(eventNames[]); //返回监听列表内event的task列表

}

Class DshTriggerTaskStorage
{
    DshTriggerTaskList globalTask;
    map<sessionId, DshTriggerTaskList> sessions;

    constructor(path);//初始化, 读取配置目录, 读取全局任务配置和会话配置, 清理已删除会话的任务配置

    //任务相关, 转发到对应DshTriggerTaskList sessionId置空代表全局任务
    insertTask(sessionId, DshTriggerTaskConfig); //插入task, 返回taskId
    getTask(sessionId, taskId); //查找task, 返回DshTriggerTask
    getTaskById(taskId); //全局按ID查找task(内部用索引或遍历)
    updateTask(sessionId, taskId, DshTriggerTaskConfig); //更新task
    deleteTask(sessionId, taskId); // 删除task, 同时追加任务状态删除记录

    //变量相关, 在这一层处理作用域及接入状态作为任务变量, sessionId置空代表全局作用域, taskId置空不检索任务作用域
    setVar(sessionId, taskId, name, value);
    getVar(sessionId, taskId, name);
    getVarFullNameRd(sessionId, taskId, name); // 返回带作用域前缀的变量名称(读取时命中的变量, 返回读取时实际命中的变量名称)
    getVarFullNameWr(sessionId, taskId, name); // 返回带作用域前缀的变量名称(写入时命中的变量, 单纯添加session/global前缀)
    getVarIterator(sessionId); // 返回迭代器, 迭代器返回的名称追加作用域前缀
    updateVars(DshTriggerVars); // 使用传入的变量表更新所有变量, 事件分发时使用

    //event相关
    getEventFullName(sessionId, taskId, name); // 返回带作用域前缀的事件名称(单纯添加session/global前缀)
    findTaskByEvent(eventNames[]); //返回监听列表内event的task列表, 列表中名称必须带作用域前缀
}
```

### 触发器

1. 一个单线程定时器实现, 最近到期时间, 提供基础的定时功能, 使用UNIX时间戳(毫秒). 

2. 初始化阶段遍历所有任务, 调用对应触发器插入任务接口将任务插入定时器中, 之后监听任务配置创建/修改/删除, 调用对应触发器更新任务接口更新定时器

3. 定时器到期后触发对应触发器的回调, 触发器检查探针任务(异步)并判断是否满足条件(如果需要), 发送对应通知到消息队列, 并计算新时间戳后插入定时器(如果需要)

4. 定时器按 (taskId, slot) 维护到期项, slot 为 trigger/delay; 下一次触发用 trigger 槽, 延时执行用 delay 槽, 两者互不覆盖

5. 循环触发的下一次排期由到期回调自己完成(rearm), 不依赖消费者处理信号; 消费者只处理信号对应的业务, 不重排 trigger 槽

##### 启动与重启

1. 启动时已过期的一次性触发直接跳过, 不补发
2. 循环/CRON 只计算当前时间之后的下一次; 停机期间错过的点不补
3. pending delay 不持久化, 重启即丢弃
4. 任务当天执行计数从状态文件恢复; 只有日期变化时清零

##### 时间语义

1. 单次时间点与 CRON 均按 host 本地时区解释; CRON 使用标准本地时间实现, DST 遵循系统本地行为
2. time.* 在每次进入后端执行时, 用触发消息里的 triggerUtcTime 生成快照; 同一次分发内不变

#### 定时器

暂时按单定时器+最近到期时间来

定时器对象维护一个最小堆, 最小堆每个条目是到期UTC时间戳, 任务ID, 槽位(slot), 带闭包的回调函数, 闭包中带任务对象的副本

##### 接口和定义(伪代码)

```
Class DshTriggerTimer
{
    /**
    * 检查 (taskId, slot) 是否已经存在
    */
    hasTask(taskId, slot);
    /**
    * 插入一个到期项, 插入时拒绝过期时间和已存在项
    */
    insert(taskId, slot, utcTimestamp, cb);
    /**
    * 更新一个到期项, 不存在时报错
    */
    update(taskId, slot, utcTimestamp, cb);
    /**
    * 删除一个到期项, 不存在时报错
    */
    delete(taskId, slot);
    // 以上接口均为同步方法, 可在定时器回调或消费者 handler 中直接调用; 调用序列中不得 await
    // Node 单线程 + 同步调用已保证堆操作原子, 不需要额外加锁
}
/**
* 接受的cb函数形式
*/
callbackType(taskId, slot, utcTimestamp, result);
```

##### 到期回调与 rearm

1. 定时器到点后只负责调用触发器子类提供的回调, 不处理触发业务.

2. 回调内按以下顺序闭环, 不依赖消费者是否处理信号:
   - 校验任务存在且 taskVersion 匹配, 不匹配直接返回.
   - 循环触发: 计算下一次到期时间, 调用 timer.update/insert 排入 trigger 槽.
   - 一次性触发: 不插入下一次.
   - 使用 sendMsgFunc 发送触发信号到消息队列.

3. 建议先 rearm 再发信号; 发送/rearm 抛异常时用 try/finally 保证下一次已排上.

4. 消费者只处理触发信号对应的业务, 不负责 trigger 槽的重排; 信号处理失败、队列丢消息都不影响下一次触发.

5. 探针等异步回调: await 之后必须重新校验任务存在性和 taskVersion, 再决定 rearm 或 fire; 轮询可能重叠时需要单飞保护.

```
onTriggerFire(task)
{
    if(!isCurrent(task)){
        return;
    }
    if(isRecurring(task)){
        timer.update(task.taskId, "trigger", nextAt(task), onTriggerFire);
    }
    sendMsgFunc(task); // 只发信号, 业务由消费者处理
}
```

#### 触发器子类

是某一类触发器的具体实现, 提供任务触发相关接口, 以及该触发器子类 json配置<->js配置对象 的转换函数

##### 接口和定义(伪代码)

```
Class DshTriggerXXXConfig
{
    //各种触发相关配置
}

Class DshTriggerXXX
{
    /**
    * 返回Json化的触发配置, 可留空, 留空直接使用标准JSON.stringify
    */
    configObjToJson(DshTriggerXXXConfigObj);
    /**
    * 返回触发配置, 可留空, 留空直接使用标准JSON.parse
    */
    JsonToConfigObj(jsonStr);
    /**
    * 返回配置的打印字符串, 用于保存log时调用, 可留空, 留空使用空字符串""
    */
    configObjToLogStr(DshTriggerXXXConfigObj);
    /**
    * 获取支持的触发类型
    */
    getSupportTriggerType(None);
    /**
    * 将任务更新到定时器中, 定时器直接从参数传入. 若不存在直接创建
    * 做的工作: 计算到期UTC时间戳, 产生带闭包的回调, 调用DshTriggerTimerObj.insert(taskId, 'trigger', ...)插入任务
    * 回调中, 先检查taskId和taskVersion; 循环触发先计算下一次时间并插入 trigger 槽, 再使用sendMsgFunc发送DshTriggerOptTrigger消息到消息队列; 一次性任务不插入
    * rearm 在回调内闭环, 不依赖消费者处理信号; 延时执行由执行流程通过 delay 槽调度, 触发器子类不处理
    */
    listenTo(DshTriggerTimerObj, task, sendMsgFunc);
    /**
    * 将任务从定时器的 trigger 槽移除
    */
    remove(DshTriggerTimerObj, task);
}

```

#### 触发器管理器

持有定时器对象与各触发器子类对象

在初始化时创建定时器与触发器子类对象, 将触发器子类绑定到触发类型上, 并监听所有生效的任务

在任务创建修改或删除时重新监听或清除对应触发器

##### 接口和定义(伪代码)

```
class DshTriggerManager
{
    /*
    * 一个只读的任务存储对象引用, 初始化时传入
    */
    roTasksStorageObj;
    /*
    * 一个触发类型->触发器子类对象的映射
    */
    triggerTypeMap;
    //各种触发器子类对象...
    /*
    * 初始化
    */
    constructor(roTasksStorageObj);
    /*
    * 更新任务触发器(新增/变更/删除): 重建 trigger 槽; 已排的 delay 取消, 不补排, 等下一次触发
    * 一次性任务配置改成过去时间时, 按已过期跳过处理
    */
    updateTask(taskId);
}
```
### 路由管理器

1. 管理消息队列, 管理操作路由

#### 接口和定义(伪代码)

```
Class DshTriggerOptPkg
{
    taskId; // 与 eventName 二选一
    opt; // enum, 包括 DshTriggerOptTrigger, DshTriggerOptDelete, DshTriggerOptUpdate, DshTriggerOptInsert等
    cb;
    // 下列字段根据type的不同而不同

    sessionId;
    eventName; // 与 taskId 二选一
    taskVersion;
    triggerUtcTime;
    isSingleTask;
    isDelayWake;
    DshTriggerTaskConfig;
}
/**
* 接受的cb函数形式
*/
callbackType(taskId, opt, result);

Class DshTriggerRouteManager
{
    mqueue;
    map<opt, func> optFuncTable;

    constructor(optFuncTable); // 构造函数, 初始化消息队列, 保存函数表

    sendTriggerMsg(taskId, eventName, isDelayWake, cb, taskVersion, triggerUtcTime, isSingleTask); // taskId/eventName 二选一, eventName 为带作用域前缀的完整事件名
    sendDeleteMsg(taskId, taskVersion, cb);
    sendInsertMsg(sessionId, cb, DshTriggerTaskConfig);
    sendUpdateMsg(taskId, taskVersion, cb, DshTriggerTaskConfig);
    //...
}
```

### 过滤器(表达式求值引擎)

1. 内部无状态, 传入表达式, 会自动根据表达式计算并返回计算结果

2. 可控制是否允许赋值及写入相关函数的调用

#### 接口和定义(伪代码)

```
Class DshTriggerEval
{
    setVarFunc;
    getVarFunc;
    map<name, func> roFunc;
    map<name, func> wrFunc;
    
    constructor(setVarFunc, getVarFunc, roFunc, wrFunc);

    eval(expression, allowWrite)
}
```

#### 编译与缓存

1. 表达式引擎(B01)本身无状态、不缓存; 只提供 compile/evaluate/render.
2. 任务创建/修改时立即编译 filter/action 表达式; 编译失败直接拒绝创建/修改, 把错误暴露在配置阶段.
3. 编译结果保存在内存任务对象上, 不写入任务配置文件.
4. 启动加载任务配置时编译一次; 单个任务表达式不合法时按配置错误处理, 不启动该任务.
5. 任务修改时先编译新表达式, 全部成功后再替换内存任务并落盘; 失败保留旧任务.
6. 提示词池/事件池不在加载时全量编译; 第一次求值某条目时懒编译, 编译结果挂在池条目的内存对象上; 条目修改或删除时失效.
7. 动态模板(文本由运行时变量拼接)无法预编译, 每次 render 时解析; 配置里的字面量模板可预编译.
8. 不做按字符串 key 的全局 AST 缓存/LRU, 避免失效和内存问题.

### 事件分发执行

1. 用于执行触发的任务

#### 执行过程(伪代码)
```
getEval(task, vars, events)
{
    // 生成表达式求值器; 动作阶段写变量追加到 vars, 发事件追加到 events
    return DshTriggerEval(...);
}

checkFilter(task)
{
    filter = getEval(task, None, None);
    if(filter.eval(getTaskInsideFilter(task), False) != True){
        return False;
    }
    if(filter.eval(getTaskUserFilter(task), False) != True){
        return False;
    }
    return True;
}

scheduleDelayWake(task, isSingleTask)
{
    // delay 槽为一次性, 到期后由 runTask 清理, 不在这里 rearm
    if(timer.hasTask(task.taskId, "delay")){
        return;
    }
    taskVersion = task.version;
    timer.insert(task.taskId, "delay", now() + getDelayMs(task), function(){
        route.sendTriggerMsg(task.taskId, None, True, function(){}, taskVersion, now(), isSingleTask);
    });
}

clearDelayWake(task)
{
    if(timer.hasTask(task.taskId, "delay")){
        timer.delete(task.taskId, "delay");
    }
}

runTask(task, isDelayWake, isSingleTask, varsChangeLog)
{
    // 所有入口共用同一条管线: 触发 -> 过滤 -> 延时 -> 复查 -> 执行
    if(isDelayWake){
        clearDelayWake(task);
    }
    if(checkFilter(task) != True){
        return {status: "skipped", events: []};
    }
    if(needDelay(task) && !isDelayWake){
        scheduleDelayWake(task, isSingleTask);
        return {status: "delayed", events: []};
    }
    vars = [];
    taskEvents = [];
    eval = getEval(task, vars, taskEvents);
    eval.eval(getTaskAction(task), True);
    for(v in vars){
        varsChangeLog.setVar(v.name, v.value); // v.name 为带作用域前缀的完整变量名
    }
    updateTaskState(task); // 本日执行次数+1, 上次执行时间=now
    recordExecution(task, "executed");
    return {status: "executed", events: taskEvents};
}

executeTask(rootTask, rootEvent, isDelayWake)
{
    // rootEvent 为带作用域前缀的完整事件名: sys/xxx, global/xxx, <sessionId>/xxx
    // 按前缀查找监听任务: sys/ 查全局和所有会话, global/ 查全局, <sessionId>/ 查该会话
    allEvents = Set();
    newEvents = Set();
    varsChangeLog = DshTriggerVars();
    allTasks = Set();
    newTasks = Set();
    waitFilterTasks = Set();
    if(!isNone(rootTask)){
        newTasks.add(rootTask);
        allTasks.add(rootTask);
    }
    if(!isNone(rootEvent)){
        newEvents.add(rootEvent);
        allEvents.add(rootEvent);
    }
    rootResult = None;
    while(!isEmpty(newTasks) || !isEmpty(newEvents)){
        for(t in newTasks){
            result = runTask(t, !isNone(rootTask) && t == rootTask && isDelayWake, isSingleTask(t), varsChangeLog);
            if(t == rootTask){
                rootResult = result;
            }
            for(e in result.events){
                if(!isInSet(allEvents, e)){
                    newEvents.add(e);
                }
            }
        }
        // 实际应用修改的变量, 并为每个变更生成变量变更事件
        updateVarsByVarChangeLog(varsChangeLog);
        for(v in varsChangeLog){
            e = varEventName(v.name);
            if(!isInSet(allEvents, e)){
                newEvents.add(e);
            }
        }
        varsChangeLog = DshTriggerVars();
        newTasks = Set();
        // 获取新event对应的任务
        tasks = Set(getTasksListenToEvents(newEvents));
        // 去重并尝试过滤; 过滤失败的任务留在 waitFilterTasks, 变量更新后重试
        for(t in tasks){
            if(isInSet(allTasks, t)){
                continue;
            }
            waitFilterTasks.add(t);
        }
        for(t in waitFilterTasks){
            if(checkFilter(t) == True){
                waitFilterTasks.delete(t);
                newTasks.add(t);
            }
        }
        // 更新总Task和Event集合
        for(t in newTasks){
            allTasks.add(t);
        }
        for(e in newEvents){
            allEvents.add(e);
        }
        newEvents = Set();
    }
    return rootResult;
}

```

### DshTriggerOptTrigger后端执行流程(伪代码)

```
//input: taskId, eventName, taskVersion, triggerUtcTime, isSingleTask, isDelayWake, cb
// taskId/eventName 二选一

if(isNone(taskId)){
    executeTask(None, eventName, False); // 系统事件: 统一分发给所有监听任务
    cb(None, DshTriggerOptTrigger, "ok");
    return;
}
task = getTaskById(taskId);
if(isNone(task)){
    cb(taskId, DshTriggerOptTrigger, "not-found");
    return;
}
if(task.getTaskVersion() != taskVersion){
    cb(taskId, DshTriggerOptTrigger, "version-mismatch");
    return;
}
result = executeTask(task, None, isDelayWake); // 见上面的执行过程
if(result.status == "delayed"){
    cb(taskId, DshTriggerOptTrigger, "delayed");
    return;
}
if(isSingleTask){
    deleteTask(task.sessionId, task.taskId); // 执行或跳过后收尾; 延时任务在延时唤醒时再收尾
}
cb(taskId, DshTriggerOptTrigger, "ok");
```
