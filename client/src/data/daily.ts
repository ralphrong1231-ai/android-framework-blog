// 每日面试题记录：Muse 每日推送一道 Framework 高频面试题，站长回复确认去留。
// ① DAILY_INCLUDED：站长回复「进」、已写进博客的题（完整问答，按推送日期倒序展示）。
// ② DAILY_EXCLUDED：站长回复「不进」并说明原因的题（记录题目与原因，方便回顾为什么没进）。
// 维护方式：后续每日推送确认后，在对应数组头部追加一条即可；
// 内容随源码同步到 GitHub 镜像与 NAS，主站/镜像/APP/NAS 四端一致，不走账号数据库。

export interface DailyIncluded {
  date: string; // 推送日期 YYYY-MM-DD
  topic: string; // 主题，如「应用启动流程」
  question: string; // 题目
  answer: string; // 完整问答（Markdown，blog.tsx 的 Markdown 渲染）
}

export interface DailyExcluded {
  date: string; // 推送日期 YYYY-MM-DD
  topic: string;
  question: string;
  reason: string; // 站长回复不进的原因（原样记录）
}

export const DAILY_INCLUDED: DailyIncluded[] = [
  {
    date: "2026-12-29",
    topic: "应用启动流程",
    question: "从点击桌面图标到界面显示，Android 应用的完整启动流程是怎样的？（Launcher / AMS / Zygote / ActivityThread）",
    answer: `## 先说结论

整条链一句话：**Launcher 通过 Binder 调 ATMS 的 startActivity → ATMS 发现目标进程不存在，请 AMS 经 Zygote 用 socket fork 出新进程 → 新进程 ActivityThread.main 里 attach 回 AMS 完成双向握手 → AMS 回调 bindApplication，跑 Application.onCreate → ATMS 下发 LaunchActivity 事务，Activity 走 onCreate / onStart / onResume → ViewRootImpl 完成首帧 measure / layout / draw，SurfaceFlinger 合成上屏。**

## 分步拆解

### 1. Launcher 发起启动（Binder）

点击图标后，Launcher 调用 **startActivity**，经 Binder 进入 system_server。注意接电话的不是 AMS 本人：Android 10 起 Activity 启动相关职责从 AMS 拆到 **ATMS（ActivityTaskManagerService）**，入口是 IActivityTaskManager，内部由 ActivityStarter 做参数校验、Intent 解析、任务栈（Task / ActivityRecord）决策，先把目标 Activity 的记录建好，再看它所属进程在不在。

### 2. 进程不存在 → Zygote fork（socket，不是 Binder）

冷启动时进程不存在，ATMS 请 AMS 拉起进程：AMS 的 startProcessLocked 最终走 Process.start，通过 **LocalSocket 连接 /dev/socket/zygote**，把 uid、gid、进程名等参数写给 Zygote，Zygote fork 出子进程并做 specialize（设置 uid/gid、seccomp、挂载命名空间、关闭多余 fd），然后跳进 ActivityThread.main。

为什么不用 Binder？Zygote 是单线程、且 fork 前预加载了大量 Framework 类和资源；Binder 需要线程池，多线程进程 fork 后子进程只保留调用 fork 的线程，锁和线程状态会出问题。所以 Zygote 只用一条 socket 通道收命令，fork 出来的子进程再自己起 Binder 线程池。顺带答预加载：fork + 写时复制（COW）让每个应用进程共享预加载的类和资源页，这是 Android 应用启动快、内存省的根基。

### 3. attachApplication：新进程回头报到（Binder）

ActivityThread.main 先 Looper.prepareMainLooper()，然后 **attach(false)**：通过 Binder 调 AMS 的 **attachApplication**，把自己的 ApplicationThread（IApplicationThread 的 Binder 桩）交给 AMS。这一步最容易漏——它是一次双向握手：AMS 由此知道「这个 pid 的进程活了、回调通道在这」，并把之前挂起的启动请求和它对上。注意 attachApplication 仍归 AMS 管（进程管理没拆走），拆走的只是 Activity / Task 管理。

### 4. bindApplication → Application.onCreate

AMS 在 attachApplication 里回调应用进程的 **bindApplication**：ActivityThread.handleBindApplication 里先 LoadedApk.makeApplication 创建 Application 实例，**先安装 ContentProvider，再调 Application.onCreate**（所以 Provider.onCreate 比 Application.onCreate 更早，面试常挖这个顺序）。这一步全在应用主线程，Application.onCreate 里做重活会直接拖慢冷启动。

### 5. LaunchActivity 事务 → Activity 生命周期

进程就绪后，ATMS 的 realStartActivityLocked 通过 ApplicationThread.scheduleTransaction 下发 ClientTransaction（内含 LaunchActivityItem + ResumeActivityItem）。应用主线程 handleLaunchActivity：Instrumentation.newActivity 反射创建 Activity，Activity.attach 里创建 PhoneWindow 并关联 WindowManager，然后依次 **onCreate → onStart → onResume**。等待期间 WMS 会先贴一张 StartingWindow（启动闪屏窗）盖住黑屏，首帧好了再撤掉。

### 6. 首帧绘制上屏

onResume 后 ViewRootImpl.setView 把 DecorView 挂上，scheduleTraversals 触发 **measure → layout → draw**，硬件加速下绘制命令经 RenderThread 提交 GPU，BufferQueue 把帧交给 **SurfaceFlinger** 合成显示。界面真正可见是这一步完成之后——所以「onResume 了」不等于「用户看见了」。

## 冷 / 温 / 热启动，一句带过

- **冷启动**：进程不存在，走上面全流程（fork + Application + Activity）。
- **温启动**：进程在、Activity 被销毁重建（如返回键退出后重进、配置变更），省掉 fork 和 Application 创建。
- **热启动**：进程和 Activity 都在，只是从后台切回前台，基本只走 onRestart / onStart / onResume。

## 失分点（这题最容易栽的三处）

- **说 Zygote 走 Binder**：错。AMS → Zygote 是 socket（/dev/socket/zygote），Binder 只出现在 Launcher → ATMS、attachApplication、scheduleTransaction 这些环节。能顺手说清「为什么不用 Binder」（多线程 fork 危险），是加分项。
- **漏 attach**：只讲 fork 完直接 onCreate 是断链的。attachApplication 是进程向 AMS 报到、递交回调通道的握手，没有它 AMS 不知道进程活了，后面的 bindApplication 和 LaunchActivity 都无从下发。
- **AMS / ATMS 不分**：Android 10 后 startActivity 的入口是 ATMS（Activity / Task 管理），AMS 管进程、广播、Service 等；attachApplication 仍走 AMS。老版本全归 AMS，答题时先报版本分界，再分工。

## 追问预备

- **为什么要 Zygote 预加载？** Framework 类、资源、字体等每个应用都要用，预加载一次、fork 时 COW 共享，省内存也省启动时间；代价是 Zygote 本身不能随便多线程。
- **Application.onCreate 和 ContentProvider 谁先？** Provider 先。handleBindApplication 里先 installContentProviders，再 callApplicationOnCreate。
- **点击图标到 onCreate 之间卡顿怎么查？** 分段看：进程 fork 慢看 Zygote / specialize，attach 后慢看 Application 与 Provider 初始化，Activity 起来后慢看首帧布局与绘制；用 logcat 的 ActivityTaskManager Displayed 时间和 systrace 分段定位。

## 背诵关键词

Launcher startActivity → ATMS 建 ActivityRecord → AMS startProcess → Zygote socket fork → ActivityThread.main → attachApplication 双向握手 → bindApplication（Provider 先于 Application.onCreate）→ scheduleTransaction → onCreate / onStart / onResume → ViewRootImpl 首帧 → SurfaceFlinger 合成。`,
  },
];

export const DAILY_EXCLUDED: DailyExcluded[] = [];
