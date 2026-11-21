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

- shell探针触发
    按指定间隔轮询shell指令, 直到满足指定条件
    指定条件待定

- web探针触发
    按指定时间发送GET请求, 直到满足指定条件
    指定条件待定

- 作用域
    作用域是指**任务/变量/事件**的作用范围
    作用域包括 `系统作用域 > 全局作用域 > 会话作用域 > 任务作用域`
    系统作用域主要包括插件提供的只读的变量/事件, 例如`${time}`
    全局作用域主要包括全局任务/全局变量/全局事件
    会话作用域主要包括某一会话的任务/变量/事件
    任务作用域主要包括某一任务的只读变量/事件, 如任务当天执行计数, 上一次执行时间, 任务名称, 触发事件名称, 探针输出内容等
    变量读取时作用域遵循覆盖关系, 即小作用域可遮蔽大作用域. 变量写入时只会写入当前作用域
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
    提供的发送提示词动作在创建事件时自动创建为`sendPrompt`表达式(语法糖)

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
    任务状态是任务当前状态的集合, 包括变量及其他运行时的状态集合
    任务状态中, 任务执行统计如任务本日执行次数, 上次执行时间等使用普通文件固化, 其他不固化
    任务执行统计采用每天轮换, 仅追加的方式固化. 每一行记录一次完整的任务状态
    打开时打开最近日期的记录, 读取时从头到尾读取, 采用最后一条. 读取完成后判断日期轮换, 如果日期轮换的话就清理部分按天有效的变量, 然后进行轮换.
    每条记录携带 插件版本, 时间, 任务ID, 状态名, 新值. 使用json格式. 
    最多保留近7天的任务状态记录

- 执行记录
    执行记录是任务执行时留下的记录, 用于审计任务执行及调试
    执行记录采用每天轮换, 仅追加的方式固化, 每行一条记录.
    执行记录携带 插件版本, 时间, 任务ID, 及任务的详细执行信息, 包括触发层级等
    最多保留近30天的任务执行记录
    
- 任务ID
    任务的UUID, 在整个dsh实例中唯一

- 任务版本号
    任务的U32版本号, 重启后置零, 每次配置修改+1, 用于丢弃修改过的在途任务

## 具体实现

### 变量存储

1. 仅存储在内存

2. 提供变量写入/读取相关接口

#### 定义和接口(伪代码)

```
Class DshTriggerVars
{
    map<name, value> vars;

    setVar(name, value);
    getVar(name, value);
    getIterator(None);
}
```

### 任务状态存储

1. 使用普通文件存储, 按会话分文件, 按天轮转, 只追加

2. 初始化时自动读取相关文件, 更新状态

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
    DshTriggerTaskStateObj[];
    //...
    /**
    * 初始化, 打开文件, 更新状态.
    */
    constructor(senssionId, statePath);
    /**
    * 设置状态
    */
    setState(stateName, value);
    /*
    * 获取状态
    */
    getState(stateName, value);

    /*
    * 获取迭代器
    */
    getIterator(None);

    /**
    * 删除所有记录, 一般在任务删除时调用
    */
    deleteAll(None);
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
    triggerTyle;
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
    sessionId;
    DshTriggerTaskConfig config;
    triggerTypeOverlap; //用于延迟执行. 如果有延迟执行, 则分发器设置triggerTypeOverlap为特殊的延迟执行触发类型, 并通知触发管理器更新. 在下一次触发结束后, triggerTypeOverlap置空, 并再次通知触发管理器更新
    version;
    DshTriggerTaskStateStorage states;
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
    getVar(name, value);
    getVarInterator(None);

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
    updateTask(sessionId, taskId, DshTriggerTaskConfig); //更新task
    deleteTask(sessionId, taskId); // 删除task

    //变量相关, 在这一层处理作用域及接入状态作为任务变量, sessionId置空代表全局作用域, taskId置空不检索任务作用域
    setVar(sessionId, taskId, name, value);
    getVar(sessionId, taskId, name, value);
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

1. 一个主要的无锁定时器实现, 如最近到期时间或多层时间轮, 提供基础的定时功能, 使用UNIX时间戳. 

2. 初始化阶段遍历所有任务, 调用对应触发器插入任务接口将任务插入定时器中, 之后监听任务配置创建/修改/删除, 调用对应触发器更新任务接口更新定时器

3. 定时器到期后触发对应触发器的回调, 触发器检查探针任务(异步)并判断是否满足条件(如果需要), 发送对应通知到消息队列, 通知后端, 并计算新时间戳后插入定时器(如果需要)

#### 定时器

暂时按单定时器+最近到期时间来

定时器对象维护一个最小堆, 最小堆每个条目是到期UTC时间戳, 任务ID, 带闭包的回调函数, 闭包中带任务对象的副本

##### 接口和定义(伪代码)

```
Class DshTriggerTimer
{
    /**
    * 检查任务是否已经存在
    */
    hasTask(taskId);
    /**
    * 插入一个任务, 插入时拒绝过期时间和已存在任务
    */
    insert(taskId, utcTimestamp, cb);
    /**
    * 更新一个任务, 任务不存在时报错
    */
    update(taskId, utcTimestamp, cb);
    /**
    * 删除一个任务, 任务不存在时报错
    */
    delete(taskId);
    // 以上接口都需要支持回调中异步调用. 
}
/**
* 接受的cb函数形式
*/
callbackType(taskId, utcTimestamp, result);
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
    * 做的工作: 计算到期UTC时间戳, 产生带闭包的回调, 调用DshTriggerTimerObj.insert插入任务
    * 回调中, 检查taskId和taskVersion. 若是需要重复的类型, 直接重新计算时间插入到定时器, 若为一次性任务则不插入. 使用sendMsgFunc发送DshTriggerOptTrigger*消息到消息队列
    */
    listenTo(DshTriggerTimerObj, task, sendMsgFunc);
    /**
    * 将任务从定时器中移除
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
    * 更新任务触发器(新增/变更/删除)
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
    taskId;
    opt; // enum, 包括 DshTriggerOptTriggerEvent, DshTriggerOptTriggerTask, DshTriggerOptDelete, DshTriggerOptUpdate, DshTriggerOptInsert等
    cb;
    // 下列字段根据type的不同而不同

    taskVersion;
    triggerUtcTime;
    isSingleTask;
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

    sendTriggerTaskMsg(taskId, cb, taskVersion, triggerUtcTime, isSingleTask);
    sendTriggerEventMsg(eventName, cb, triggerUtcTime);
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

### 事件分发执行

1. 用于执行触发的任务

#### 执行过程(伪代码)
```
getEval(task, vars, events)
{
    //根据task生成闭包函数列表, 写变量发event都写到变量里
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
executeTaskInside(task)
{
    if(needDelay(task) && !task.hasTriggerTypeOverlap()){
        task.setTriggerTypeOverlap(DELAY);
        updateTriggerManager();
        return;
    }
    events = [];
    vars = [];
    eval = getEval(task);
    eval.eval(getTaskUserFilter(task), True);
    if(task.hasTriggerTypeOverlap()){
        task.cleanTriggerTypeOverlap();
        updateTriggerManager();
    }
    //事件记录
}

executeTask(taskId, eventName)
{
    // ASSERT(taskId为空或有效 && eventName为空或是sys/xxx形式)
    allEvents = Set();
    newEvents = Set();
    varsChangeLog = DshTriggerVars();
    allTasks = Set();
    newTasks = Set();
    waitFilterTasks = Set();
    if(!isNone(taskId)){
        newTasks.add(getTaskFromId(taskId));
    }
    if(!isNone(eventName)){
        newEvents.add(eventName);
    }
    allEvents.add(newEvents);
    allTasks.add(newTasks);
    while(!isEmpty(newTasks) || !isEmpty(newEvents)){
        for(t in newTasks){
            // 执行并获取这次执行发送的event和修改的变量
            (events[], vars[]) = executeTaskInside(t);
            // 更新新增Events
            for(e in events){
                if(isInSet(allEvents, e)){
                    continue;
                }
                newEvents.add(e);
            }
            // 记录修改的变量, 执行完成会实际应用
            for(v in vars){
                if(!isNone(varsChangeLog.getVar(v.name))){ // 未定义行为, 两个task在相同触发条件设置了相同的变量
                    //可以选择打个警告
                }
                varsChangeLog.setVar(v.name, v.value);
            }
        }
        // 实际应用修改的变量
        updateVarsByVarChangeLog(varsChangeLog);
        newTasks = Set();
        // 获取新event对应的任务
        tasks = Set(getTasksListenToEvents(newEvents));
        // 去重并尝试过滤
        for(t in tasks){
            if(isInSet(allTasks, t)){
                continue;
            }
            waitFilterTasks.add(t)
        }
        for(t in waitFilterTasks){
            if(checkFilter(t) == True){
                waitFilterTasks.delete(t);
                newTasks.add(t);
            }
        }
        // 更新总Task和Event集合
        allTasks.add(newTasks);
        allEvents.add(newEvents);
        // 清空新增Events
        newEvents = Set();
    }
}

```

### DshTriggerOptTriggerTask后端执行流程(伪代码)

```
//input: taskId, taskVersion, triggerUtcTime, isSingleTask, cb

task = getTaskById(taskId);
if(isNone(task)){
    cb(taskId, DshTriggerOptTriggerTask, "xxxxx");
    return;
}
if(task.getTaskVersion() != taskVersion){
    cb(taskId, DshTriggerOptTriggerTask, "xxxxx");
    return;
}
if(needDelay(task) && !task.hasTriggerTypeOverlap()){
    task.setTriggerTypeOverlap(DELAY);
    updateTriggerManager();
    return;
}
if(isSingleTask){
    deleteTask(task);
}
if(checkFilter(task) == True){
    executeTask(task); // 见上面的执行过程
}
if(task.hasTriggerTypeOverlap()){
    task.cleanTriggerTypeOverlap();
    updateTriggerManager();
}
```
