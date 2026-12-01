import {previousOperation} from "./luxnora/adapt";
import type {Plan} from "./luxnora/language";
import {LuxnoraPanel} from "./luxnora/LuxnoraPanel";
import {diagnose,type Target} from "./luxnora/assistant";
import {forecast,type Forecast} from "./luxnora/forecast";
import {useEffect, useId, useMemo, useRef, useState, type FormEvent} from "react";
import {CounterIcon} from "./CounterIcon";
import {initialCounterEvent} from "./counterInitialSelection";
import {bounded, counterEvents, permissionDenied, verifyManager, watchCounterAuth, type CounterEvent, type CounterManager} from "./counterAuth";
import {
  addCounterPassage, analyze, csv, pauseCounterEvent, reviseCounterPassage, saveCounterConfig, saveCounterStation,
  subscribeCounterEvent, type CounterConfig, type CounterMode, type CounterOperation, type CounterSnapshot, type CounterStation,
} from "./counterManagementData";
import {createCounterSeries,editCounterSchedule,listCounterSeries,operateCounterDay,watchCounterDay,type SeriesAndDays} from "./counterEvents";
import {stageLabels,type Day} from "./counterLifecycle";
import {CounterDayPanel,CounterScheduleEditor,NewCounterEvent,type EventDraft,type LuxnoraEventProvider} from "./CounterEventPanels";
import {CounterComparison} from "./CounterComparison";
import {CounterRestorePanel} from "./CounterRestorePanel";
import {CounterPairPanel,CounterRemotePanel} from "./CounterStationCommands";
import {CounterAnalysisTools} from "./CounterAnalysisTools";
import type {EffectiveCounterPassage} from "../../reception-app/public/people-counter/ledger.mjs";

const base = import.meta.env.BASE_URL;
const stamp = (at?: number | null) => typeof at === "number" && Number.isFinite(at)
  ? new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}).format(at) : "—";
const passageStamp = (at: number) => new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(at);
const displayDate = (date: string) => date.replace(/-/g,"/");
const hour = (at: number) => new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(at);
const localInput = (at: number) => new Date(at + 32400000).toISOString().slice(0,16);
const parsedInput = (value: FormDataEntryValue | null) => value ? Date.parse(String(value) + ":00+09:00") : null;
const failure = (part:CounterSnapshot<unknown>) => /permission-denied|unauthenticated/.test(part.errorCode ?? '');
const count = (value: number) => value.toLocaleString("ja-JP");
const freshMs = 180000;
const modeTitle = {live:"本番",test:"試験"};
const roleTitle = {in:"入口",out:"出口"};
const statusTitle = {pending:"承認待ち",approved:"承認済み",rejected:"拒否",revoked:"解除済み"};
const alertTitle: Record<string,string> = {paused:"停止指示あり",setup:"設置設定を確認",recalibrate:"再キャリブレーション",camera:"カメラ要確認",storage:"保存エラー",network:"通信要確認"};
const modeLabels: Record<string,string> = {baseline:"無補正",detail:"細部優先",lighting:"暗部補助",unknown:"未確認"};
const pages = {home:"会場の状況",analysis:"分析・出力",stations:"計測端末",records:"入退場の記録",event:"開催日の運用",settings:"管理端末の設定"} as const;
type Page = keyof typeof pages;
type PageDetail = "in"|"out"|"peak"|"add";
const navigationGroups = [{title:"運営",items:["home","records","stations","analysis"]},{title:"管理",items:["event","settings"]}] as const;
const pageDescriptions: Record<Page,string> = {
  home:"滞在人数の推移と、入口・出口端末の状態を確認できます。",
  analysis:"人数の推移を詳しく調べ、開催日ごとの比較やデータ出力ができます。",
  stations:"入口・出口の計測端末と、通信・同期の状態を管理します。",
  records:"入退場の記録を確認し、理由を添えて追加・修正できます。",
  event:"開催日程と、準備から集計確定までの運用を管理します。",
  settings:"この管理端末の情報と、アクセス権限を確認できます。",
};
type AuthState = {kind:"loading"|"ready"|"stale"|"denied"|"error"; manager?:CounterManager; message?:string};
type DataState = {config:CounterSnapshot<CounterConfig|null>; stations:CounterSnapshot<CounterStation[]>; operations:CounterSnapshot<CounterOperation[]>};
const initialData = (): DataState => ({config:{data:null,source:"pending"},stations:{data:[],source:"pending"},operations:{data:[],source:"pending"}});

function useManager(locked: boolean) {
  const [state,setState] = useState<AuthState>({kind:"loading"});
  const [request,refresh] = useState(0);
  useEffect(() => {
    if (locked) return;
    let active = true, version = 0, loading = false, currentUid: string|null|undefined;
    let unsubscribe: (() => void)|undefined;
    const verify = (force = false) => {
      if (loading && !force) return;
      loading = true;
      const generation = ++version;
      void bounded(verifyManager()).then(manager => {
        if (active && generation === version) setState({kind:"ready",manager});
      }).catch(error => {
        if (active && generation === version) setState(previous =>
          permissionDenied(error) ? {kind:"denied"} :
            previous.manager ? {kind:"stale",manager:previous.manager,message:"管理端末の権限を現在確認できません。"} :
              {kind:"error",message:"サーバーとの接続を確認してから再試行してください。"});
      }).finally(() => {if (generation === version) loading = false;});
    };
    void watchCounterAuth(uid => {
      if (!active || currentUid === uid) return;
      currentUid = uid;
      setState({kind:"loading"});
      verify(true);
    }).then(stop => {if (active) unsubscribe = stop; else stop();}).catch(() => {});
    verify();
    const update = () => verify();
    const offline = () => setState(prev => prev.manager ? {kind:"stale",manager:prev.manager} : prev);
    const interval = setInterval(update,45000);
    window.addEventListener("focus",update);
    window.addEventListener("online",update);
    window.addEventListener("offline",offline);
    return () => {
      active = false; unsubscribe?.(); clearInterval(interval);
      window.removeEventListener("focus",update);
      window.removeEventListener("online",update);
      window.removeEventListener("offline",offline);
    };
  },[locked,request]);
  return {state,retry:() => refresh(n => n + 1),clear:() => setState({kind:"loading"})};
}

export function CounterManagerApp({suggest}: {suggest?:LuxnoraEventProvider} = {}) {
  const [locked,setLocked] = useState(() => {try {return sessionStorage.getItem("counter-manager-lock") === "1";} catch {return false;}});
  const {state,retry,clear} = useManager(locked);
  function lock(value: boolean) {
    clear(); setLocked(value);
    try {sessionStorage.setItem("counter-manager-lock",value ? "1" : "0");} catch { /* browser-only lock */ }
  }
  if (!locked && state.manager) return <Dashboard key={state.manager.uid} manager={state.manager} authReady={state.kind === "ready"} suggest={suggest} recheck={retry} lock={() => lock(true)} />;
  return <div className="cm-gate-layout">
    <main className="cm-gate">
      <div className="cm-brand-mark" aria-hidden="true"><i/><i/><i/></div>
      <p className="cm-tenant">交通研究部 · 文化祭</p>
      <h1>人数カウント管理</h1>
      <p className="cm-gate-copy">入退場の集計と、入口・出口に設置する端末を管理します。</p>
      {locked ? <div className="cm-gate-state"><strong>管理画面はロックされています</strong><p>再接続時にこの端末の権限を確認します。</p><button className="cm-primary" onClick={() => lock(false)}>管理画面を開く</button></div>
      : state.kind === "loading" ? <div className="cm-gate-state" role="status"><strong>管理端末の権限を確認しています</strong><p>初回はインターネット接続が必要です。</p></div>
      : <div className="cm-gate-state" role="status"><strong>{state.kind === "denied" ? "この端末に管理権限がありません" : "サーバーに接続できません"}</strong>
        <p>{state.kind === "denied" ? "QR受付管理で承認済みの管理者または副管理者の端末で開いてください。" : state.message}</p>
        <button className="cm-primary" onClick={() => {clear();retry();}}>接続を再確認</button></div>}
      <div className="cm-gate-links"><a href={base + "management-app/"}>QR受付管理</a><a href={base + "people-counter/"}>計測端末を開く</a></div>
    </main>
  </div>;
}

function Dashboard({manager,authReady,recheck,lock,suggest}: {manager:CounterManager;authReady:boolean;recheck:()=>void;lock:()=>void;suggest?:LuxnoraEventProvider}) {
  const [page,setPage] = useState<Page>("home");
  const [mode,setMode] = useState<CounterMode>("live");
  const [eventId,setEventId] = useState("");
  const [events,setEvents] = useState<CounterEvent[]|null>(null);
  const [eventsError,setEventsError] = useState("");
  const [catalog,setCatalog] = useState<SeriesAndDays|null>(null);
  const [catalogError,setCatalogError] = useState("");
  const [create,setCreate] = useState(false);
  const [createBusy,setCreateBusy] = useState(false);
  const [search,setSearch] = useState("");
  const eventMenu=useRef<HTMLDetailsElement>(null);
  const creating=useRef(false);
  const [activeDay,setActiveDay] = useState<{id:string;row:Day|null;verified:boolean}|null>(null);
  const [snapshot,setSnapshot] = useState<{key:string;value:DataState} | null>(null);
  const [now,setNow] = useState(Date.now);
  const [notice,updateNotice] = useState<{text:string;tone:"success"|"error"}|null>(null);
  const setNotice = (text:string,tone:"success"|"error"="success") => updateNotice(text?{text,tone}:null);
  const [working,setWorking] = useState(false);
  const recordDraft = useRef(false);
  const [revision,setRevision] = useState(0);
  const scope = eventId + "/" + mode;
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const submitting = useRef(false);
  const admin = manager.role === "admin";
  const day = activeDay?.id===eventId ? activeDay.row : catalog?.days.find(item=>item.id===eventId);
  const event = events?.find(item => item.id === eventId);
  const series = catalog?.series.find(item=>item.id===day?.eventId);
  const eventName = series?.name ?? event?.name ?? "イベントを選ぶ";
  const eventDate = day?.date ?? event?.date ?? "";
  const data = snapshot?.key === scope ? snapshot.value : null;
  const fetchEvents = () => setRevision(n => n + 1);

  useEffect(() => {
    if (!authReady) return;
    let current = true;
    setEventsError("");
    void bounded(counterEvents()).then(items => {
      if (!current) return;
      setEvents(items);
    }).catch(error => {if (current) setEventsError(permissionDenied(error) ? "イベントを閲覧する権限がありません。" : "イベント一覧を取得できませんでした。");});
    return () => {current = false;};
  },[manager.uid,authReady,revision]);

  useEffect(() => {
    if (!authReady) return;
    let current=true;
    setCatalogError("");
    void bounded(listCounterSeries()).then(next=>{
      if (!current) return;
      setCatalog(next);
    }).catch(()=>{if(current)setCatalogError("人数カウントのイベント一覧を取得できませんでした。");});
    return ()=>{current=false;};
  },[authReady,revision,manager.uid]);

  useEffect(()=>{
    if(eventId || !authReady || (events===null&&!eventsError) || (catalog===null&&!catalogError)) return;
    const next=initialCounterEvent([
      ...(catalog?.days??[]).map(row=>({id:row.id,date:row.date,native:true})),
      ...(events??[]).map(row=>({id:row.id,date:row.date,native:false})),
    ],now);
    if(next) setEventId(previous=>previous||next);
  },[eventId,authReady,events,eventsError,catalog,catalogError,now]);

  useEffect(()=>{
    const beforeUnload=(event:BeforeUnloadEvent)=>{
      if(!recordDraft.current)return;
      event.preventDefault();event.returnValue="";
    };
    window.addEventListener("beforeunload",beforeUnload);
    return ()=>window.removeEventListener("beforeunload",beforeUnload);
  },[]);

  const nativeDay = !!catalog?.days.some(item=>item.id===eventId);
  useEffect(()=>{
    if (!nativeDay) return;
    return watchCounterDay(eventId,(row,verified)=>{
      if (verified) setActiveDay({id:eventId,row,verified});
      else setActiveDay(prior=>prior?.id===eventId ? {...prior,verified:false} : null);
    },()=>setActiveDay(prior=>prior?.id===eventId ? {...prior,verified:false}:null));
  },[eventId,nativeDay]);

  useEffect(() => {
    if (!eventId) return;
    let current = true;
    const setPart = <K extends keyof DataState>(part: K) => (value:DataState[K]) => {
      if (!current) return;
      setSnapshot(previous => ({key:scope,value:{...(previous?.key === scope ? previous.value : initialData()),[part]:value}}));
    };
    const stop = subscribeCounterEvent(eventId,mode,{config:setPart("config"),stations:setPart("stations"),operations:setPart("operations")});
    return () => {current = false;stop();};
  },[scope,eventId,mode,manager.uid,revision]);

  useEffect(() => {const id = setInterval(() => setNow(Date.now()),10000);return () => clearInterval(id);},[]);

  const denied = !!data && Object.values(data).some(failure);
  const ready = authReady && !denied && !!data && Object.values(data).every(part => part.source === "server");
  const config = denied ? null : data?.config.data ?? null;
  const operations = denied ? undefined : data?.operations.data;
  const stations = denied ? [] : data?.stations.data ?? [];
  const scopeStations = stations.filter(station => station.status === "approved" && station.mode === mode);
  const stationsCurrent = (["in","out"] as const).every(role => scopeStations.some(station =>
     station.role === role && station.lastSeen !== undefined && now - station.lastSeen <= freshMs)) &&
     stations.filter(station => station.status === "approved").every(station =>
       station.lastSeen !== undefined && now - station.lastSeen <= freshMs);
  const pending = scopeStations.reduce((sum,station) => sum + (station.pending ?? 0),0);
  const invalidRows = (data?.operations.invalid ?? 0) + (data?.config.invalid ?? 0) + (data?.stations.invalid ?? 0);
  const sealed = ready && !invalidRows && scopeStations.every(station=>station.pending===0) && config?.verified === true && config.closed != null &&
    (["in","out"] as const).every(role => scopeStations.some(station => station.role === role)) &&
    scopeStations.every(station => (station.lastSeen ?? 0) >= config.closed!);
  const analysisTime = config?.closed == null ? now : Math.min(now,config.closed);
  const analysis = useMemo(() => config?.opened != null && operations
    ? analyze(operations,{eventId,mode,opened:config.opened,closed:config.closed,now:analysisTime,verified:sealed}) : null,
    [operations,config,eventId,mode,analysisTime,sealed]);
  const current = ready&&!invalidRows&&stationsCurrent&&scopeStations.every(station=>station.pending===0);
  const prediction=useMemo(()=>analysis&&config?.opened!=null?forecast({
    now,opened:config.opened,
    ends:day?Date.parse(day.date+"T"+day.end+":00+09:00"):undefined,
    healthy:current&&mode==="live"&&config.closed==null&&!config.paused&&(!day||["open","restricted"].includes(day.stage))&&
      !analysis.issues.length&&scopeStations.every(station=>station.camera===true&&station.ai===true&&station.alert==="none"&&station.pending===0),
    total:analysis.entries,occupancy:analysis.occupancy,events:analysis.effective,
  }):[],[analysis,config,day,current,mode,now,scopeStations]);
  const [focusRequest,setFocusRequest]=useState<{target:Target;stamp:number;plan?:Plan}|null>(null);
  useEffect(()=>{
    if(!focusRequest) return;
    const targetId=focusRequest.target==="graph"&&focusRequest.plan?.period!==undefined?"range":focusRequest.target;
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let target:HTMLElement|null=null,ray:HTMLElement|null=null,panel:HTMLElement|null=null;
    function restorePanel(){if(panel?.hasAttribute('data-focus-position')){panel.setAttribute('data-focus-return','true');panel.removeAttribute('data-focus-position');}}
    let frameId=0,timer:number|undefined,stopped=false;
    const started=performance.now();
    function find(){
      if(stopped) return;
      target=document.querySelector<HTMLElement>('[data-lux-focus="'+targetId+'"]')??
        ((targetId==="in"||targetId==="out")?document.querySelector<HTMLElement>('[data-lux-focus="stations"]'):null);
      if(!target){if(performance.now()-started<1200)frameId=requestAnimationFrame(find);return;}
      if(focusRequest?.target==="in"||focusRequest?.target==="out") {
        const diagnosis=target.querySelector<HTMLDetailsElement>(".cm-station-diagnosis");
        if(diagnosis) diagnosis.open=true;
      }
      panel=document.querySelector<HTMLElement>(".lux-dock[data-open=true] .lux-panel");
      const bounds=target.getBoundingClientRect();
      if(panel){
        const p=panel.getBoundingClientRect();
        const overlap=bounds.left<p.right&&bounds.right>p.left&&bounds.top<p.bottom&&bounds.bottom>p.top;
        if(overlap||bounds.top<0||bounds.bottom>innerHeight||innerWidth<=700){
          panel.removeAttribute("data-focus-return");
          panel.setAttribute("data-focus-position","right");
        }
      }
      const p=panel?.getBoundingClientRect();
      const sheet=!!(p&&bounds.left<p.right&&bounds.right>p.left&&panel?.hasAttribute("data-focus-position"));
      const visibleBottom=sheet&&p?Math.max(90,p.top-18):innerHeight-24;
      const y=bounds.height>visibleBottom-50?60:Math.max(50,(visibleBottom-bounds.height)/2);
      if(bounds.top<40||bounds.bottom>visibleBottom)window.scrollTo({top:Math.max(0,scrollY+bounds.top-y),behavior:reduced?"auto":"smooth"});
      const movingSince=performance.now();
      let lastTop=NaN,lastLeft=NaN,lastWidth=NaN,stable=0;
      function settle(){
        if(stopped||!target?.isConnected)return;
        const box=target.getBoundingClientRect();
        if(Math.abs(box.top-lastTop)<.6&&Math.abs(box.left-lastLeft)<.6&&Math.abs(box.width-lastWidth)<.6)stable++;else stable=0;
        lastTop=box.top;lastLeft=box.left;lastWidth=box.width;
        const elapsed=performance.now()-movingSince;
        if(!reduced&&elapsed<900&&(elapsed<260||stable<5)){frameId=requestAnimationFrame(settle);return;}
        const origin=document.querySelector(".lux-dock[data-open=true] .lux-header-mark")??document.querySelector(".lux-trigger");
        if(!reduced&&origin&&box.bottom>0&&box.top<visibleBottom){
          const o=origin.getBoundingClientRect(),x=o.left+o.width/2,y=o.top+o.height/2;
          const dx=Math.min(innerWidth-8,Math.max(8,box.right))-x;
          const dy=Math.min(visibleBottom-8,Math.max(8,box.top+Math.min(28,box.height/2)))-y;
          ray=document.createElement("span");
          ray.className="lux-focus-ray";
          ray.style.setProperty("--ray-angle",Math.atan2(dy,dx)+"rad");
          Object.assign(ray.style,{left:x+"px",top:y+"px",width:Math.hypot(dx,dy)+"px"});
          ray.setAttribute("aria-hidden","true");document.body.append(ray);
        }
        target.classList.remove("lux-highlight");
        void target.offsetWidth;
        target.classList.add("lux-highlight");
        timer=window.setTimeout(()=>{target?.classList.remove("lux-highlight");ray?.remove();restorePanel();},3600);
      }
      frameId=requestAnimationFrame(settle);
    }
    frameId=requestAnimationFrame(find);
    return ()=>{stopped=true;cancelAnimationFrame(frameId);clearTimeout(timer);target?.classList.remove("lux-highlight");ray?.remove();restorePanel();};
  },[focusRequest,page]);
  function canLeaveRecord() {
    if(page!=="records") return true;
    if(submitting.current) return false;
    return !recordDraft.current || window.confirm("保存していない入力があります。破棄して移動しますか？");
  }
  const luxFocus=(target:Target,plan?:Plan)=>{
    if(!eventId||denied||create) return;
    if(page==="records"&&(target!=="records"||direction!==undefined||addRecord)){
      if(!canLeaveRecord())return;
      recordDraft.current=false;
    }
    if(page==="home") homeScroll.current=window.scrollY;
    setDirection(undefined);setAddRecord(false);
    if(target==="compare"||target==="graph") setPage("analysis");
    else if(target==="in"||target==="out"||target==="stations") setPage("stations");
    else setPage(target==="occupancy"?"home":target);
    setFocusRequest({target,plan,stamp:Date.now()});
  };
  const lastUpdate = denied ? undefined : data?.operations.lastChangeAt;
  useEffect(()=>{
    function closeMenus(e:PointerEvent) {
      if(!(e.target instanceof Node)) return;
      for(const item of [eventMenu.current,menu.current]) if(item?.open&&!item.contains(e.target)) item.open=false;
    }
    function dismiss(e:KeyboardEvent) {
      if(e.key!=="Escape") return;
      for(const item of [eventMenu.current,menu.current]) if(item?.open) {
        item.open=false;
        item.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown",closeMenus);
    document.addEventListener("keydown",dismiss);
    return ()=>{document.removeEventListener("pointerdown",closeMenus);document.removeEventListener("keydown",dismiss);};
  },[]);

  async function perform(task: () => Promise<unknown>, success: string, onSuccess?:()=>void) {
    if (!ready || submitting.current) return;
    const current = scope;
    submitting.current = true;
    setWorking(true);setNotice("");
    try {
      await bounded(task());
      if (activeScope.current === current) {setNotice(success);onSuccess?.();}
    } catch(error) {
      if (activeScope.current === current) setNotice(permissionDenied(error)
        ? "権限が変更されたか、他の端末で先に更新されました。再確認してください。"
        : error instanceof Error && !("code" in error) ? error.message
        : "更新を確認できませんでした。表示を確認してから再試行してください。","error");
      if (permissionDenied(error)) recheck();
    } finally {submitting.current=false;setWorking(false);}
  }
  const choose = (next:string,nextMode=mode) => {
    if(next===eventId&&nextMode===mode){if(eventMenu.current)eventMenu.current.open=false;return true;}
    if(!canLeaveRecord())return false;
    recordDraft.current=false;
    setFocusRequest(null);setNotice("");setEventId(next);setMode(nextMode);
    setAddRecord(false);setDirection(undefined);
    if (eventMenu.current) eventMenu.current.open=false;
    return true;
  };
  const homeScroll=useRef(0);
  const [direction,setDirection]=useState<"in"|"out"|undefined>(undefined);
  const [addRecord,setAddRecord]=useState(false);
  const menu=useRef<HTMLDetailsElement>(null);
  const content=useRef<HTMLElement>(null);
  const transitionOrigin=useRef<DOMRect|undefined>(undefined);
  const detailSurface=useRef<HTMLDivElement>(null);
  const navigate = (next:Page,detail?:PageDetail) => {
    const nextDirection=next==="records"&&(detail==="in"||detail==="out")?detail:undefined;
    const nextAdd=next==="records"&&detail==="add";
    if(page==="records"&&(next!==page||nextDirection!==direction||nextAdd!==addRecord)){
      if(!canLeaveRecord())return;
      recordDraft.current=false;
    }
    if(page==="home"&&next!=="home") {
      homeScroll.current=window.scrollY;
      const selected=document.activeElement;
      transitionOrigin.current=selected instanceof HTMLElement&&selected.matches(".cm-row-link,.cm-metric-action,.cm-chart-link,.cm-status-action,.cm-home-link")
        ?selected.getBoundingClientRect():undefined;
    }
    setDirection(nextDirection);
    setAddRecord(nextAdd);
    if(next==="stations"&&(detail==="in"||detail==="out")) setFocusRequest({target:detail,stamp:Date.now()});
    else if(next==="analysis"&&detail==="peak"&&peakPoint!=null) {
      const center=Math.floor((peakPoint+32400000)%86400000/60000);
      setFocusRequest({target:"graph",stamp:Date.now(),plan:{intent:"graph",focus:true,readOnly:true,period:{from:Math.max(0,center-15),to:Math.min(1440,center+15)}}});
    } else setFocusRequest(null);
    if(menu.current) menu.current.open=false;
    setPage(next);setNotice("");
  };
  const peakPoint=analysis?.timeline.reduce<{at:number;occupancy:number}|null>((best,row)=>!best||row.occupancy>best.occupancy?row:best,null)?.at;
  useEffect(()=>{
    if(page==="home"&&!focusRequest) window.scrollTo(0,homeScroll.current);
    else if(!focusRequest) {window.scrollTo(0,0);content.current?.focus({preventScroll:true});}
    const origin=transitionOrigin.current;
    transitionOrigin.current=undefined;
    const surface=detailSurface.current;
    if(!origin||!surface||window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const frame=surface.getBoundingClientRect();
    const x=Math.max(0,Math.min(frame.width,origin.left+origin.width/2-frame.left));
    const y=Math.max(0,Math.min(frame.height,origin.top+origin.height/2-frame.top));
    const animation=surface.animate?.([
      {clipPath:`inset(${y}px ${frame.width-x}px ${frame.height-y}px ${x}px round 14px)`,opacity:.6},
      {clipPath:"inset(0 0 0 0 round 0)",opacity:1},
    ],{duration:240,easing:"cubic-bezier(.2,.75,.25,1)"});
    return ()=>animation?.cancel();
  },[page]);
  async function saveNew(draft:EventDraft) {
    if (!authReady || creating.current) return false;
    creating.current=true;setCreateBusy(true);setNotice("");
    try {
      const dayId=await createCounterSeries(draft);
      setEventId(dayId);setMode("live");setPage("event");setCreate(false);
      setNotice("イベントを作成しました。開催準備を確認してください。");fetchEvents();
      return true;
    } catch(error) {
      setNotice(error instanceof Error ? error.message : "イベントを保存できませんでした。","error");
      return false;
    } finally {creating.current=false;setCreateBusy(false);}
  }
  const eventSuggestions:LuxnoraEventProvider=async draft=>previousOperation(catalog,draft);
  const pendingRequests = stations.filter(row => row.status === "pending").length;
  const updating = Object.values(data ?? initialData()).some(part => part.source === "pending");
  const status = denied ? "管理権限を確認中" : ready ? "データ接続済み" : updating ? "データを取得中" : "データ接続を確認";
  const navigation = () => navigationGroups.map(group=><div className="cm-nav-group" key={group.title}>
    <p>{group.title}</p>{group.items.map(id=><button key={id}
      className={"cm-nav-button"+(page===id&&!create?" is-current":"")}
      aria-current={page===id&&!create?"page":undefined} disabled={page==="records"&&working}
      onClick={()=>{setCreate(false);navigate(id);}}>
      <CounterIcon name={id}/><span>{pages[id]}</span>
      {id==="stations"&&pendingRequests>0&&<small aria-label={"承認待ち "+pendingRequests+"件"}>{pendingRequests}</small>}
    </button>)}
  </div>);
  const lockScreen=()=>{if(canLeaveRecord())lock();};

  return <div className="cm-shell">
    <a className="cm-skip" href="#cm-content">内容へ移動</a>
    <aside className="cm-sidebar" aria-label="人数カウント管理">
      <button className="cm-sidebar-brand" onClick={()=>{setCreate(false);navigate("home");}} aria-label="人数カウント管理のホーム">
        <span className="cm-brand-mark" aria-hidden="true"><i/><i/><i/></span>
        <span><strong>人数カウント</strong><small>交通研究部 · 文化祭</small></span>
      </button>
      <nav className="cm-sidebar-nav" aria-label="メインナビゲーション">{navigation()}</nav>
      <div className="cm-sidebar-support"><span className="cm-sidebar-assistant-slot"/></div>
      <div className="cm-sidebar-footer">
        <span className="cm-manager-avatar" aria-hidden="true">管</span>
        <div><strong>{manager.name}</strong><small>{admin?"管理者":"副管理者"}</small></div>
        <button onClick={lockScreen} disabled={page==="records"&&working} aria-label="管理画面をロック"><CounterIcon name="lock" size={18}/><span>ロック</span></button>
      </div>
    </aside>
    <div className="cm-main">
      <div className="cm-mobile-topbar"><span className="cm-mobile-brand-label">人数カウント</span><span className="cm-mobile-assistant-slot"/>
        <details className="cm-work-menu cm-mobile-menu" ref={menu}>
          <summary><CounterIcon name="menu" size={18}/><span>メニュー</span></summary>
          <nav aria-label="モバイルメニュー">{navigation()}<button className="cm-mobile-lock" onClick={lockScreen} disabled={page==="records"&&working}><CounterIcon name="lock" size={18}/>管理画面をロック</button></nav>
        </details>
      </div>
      <main ref={content} id="cm-content" tabIndex={-1}>
        <div className="cm-title"><div className="cm-event-context">
          <details className="cm-picker" ref={eventMenu}><summary><span className="cm-picker-name"><strong>{eventName}</strong>{eventDate&&<span className="cm-picker-date">{displayDate(eventDate)}</span>}</span><span className="cm-picker-change">開催日を変更</span></summary>
            <div className="cm-picker-menu">
              <label>イベント名・会場で検索<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
              <button disabled={!authReady||working} onClick={()=>{if(!canLeaveRecord())return;recordDraft.current=false;setCreate(true);if(eventMenu.current)eventMenu.current.open=false;}}>イベントを新規作成</button>
              {catalog?.series.filter(item=>(item.name+" "+item.venue).includes(search.trim())).map(item=><div className="cm-event-option" key={item.id}>
                <strong>{item.name}</strong><p>{item.venue}</p>
                {catalog.days.filter(row=>row.eventId===item.id).sort((a,b)=>a.date.localeCompare(b.date)).map(row=><button
                  key={row.id} aria-current={eventId===row.id?"true":undefined} disabled={page==="records"&&working} onClick={()=>{if(choose(row.id,"live"))navigate("home");}}>
                  {displayDate(row.date)}　{stageLabels[row.id===day?.id ? day.stage : row.stage]}{eventId===row.id?" · 選択中":""}
                </button>)}
              </div>)}
              {events?.filter(item=>(item.name+" "+item.date).includes(search.trim())).map(item=><div className="cm-event-option" key={item.id}>
                <button aria-current={eventId===item.id?"true":undefined} disabled={page==="records"&&working} onClick={()=>{if(choose(item.id,"live"))navigate("home");}}>
                  {item.name}　{displayDate(item.date)} <small>従来のイベント{eventId===item.id?" · 選択中":""}</small>
                </button>
              </div>)}
            </div>
          </details>
          {series&&<p className="cm-venue">{series.venue}</p>}

        </div>
          <div className="cm-selectors">
            <span className={"cm-health"+(ready?" is-ready":"")} role="status">{status}</span>
            {eventId&&<label className="cm-mode"><span>集計対象</span><select aria-label="表示する集計" value={mode} disabled={page==="records"&&working} onChange={e => choose(eventId,e.target.value as CounterMode)}><option value="live">本番</option><option value="test">試験</option></select></label>}

          </div>
        </div>
        {!create&&<div className="cm-page-heading"><div>
          <h1>{pages[page]}</h1>{page!=="home"&&<p>{pageDescriptions[page]}</p>}
        </div>{page==="home"&&<div className="cm-page-actions"><button className="cm-primary" disabled={!ready||working} onClick={()=>navigate("records","add")}><CounterIcon name="plus" size={18}/>記録を追加</button><button onClick={()=>navigate("analysis")}><CounterIcon name="analysis" size={18}/>分析・出力</button></div>}</div>}
        {catalogError&&<p role="alert" className="cm-warning">{catalogError} <button onClick={fetchEvents}>再試行</button></p>}
        {eventsError && <p role="alert" className="cm-warning">{eventsError} <button onClick={fetchEvents}>再試行</button></p>}
        {notice && <p role={notice.tone==="error"?"alert":"status"} className={notice.tone==="error"?"cm-error":"cm-notice"}>{notice.text}</p>}
        {!authReady && <p className="cm-warning" role="status">管理端末の権限を現在確認できません。表示済みの情報は古い可能性があります。 <button onClick={recheck}>再確認</button></p>}
        <div ref={detailSurface} className={"cm-detail-surface"+(page==="home"&&!create?" cm-home-surface":"")}>{create ? <NewCounterEvent owner={manager.uid} busy={createBusy} onSave={saveNew} onClose={()=>setCreate(false)} provider={suggest??eventSuggestions}/>
        : page === "settings" ? <section className="cm-section"><h2>この管理端末</h2><dl className="cm-definition"><dt>名称</dt><dd>{manager.name}</dd><dt>権限</dt><dd>{admin ? "管理者" : "副管理者"}</dd><dt>承認先</dt><dd>QR受付の管理端末認証</dd></dl>
          <p>管理者・副管理者の登録と権限変更は、既存の管理端末設定で行います。</p><a href={base+"management-app/"}>QR受付管理を開く</a></section>
        : !eventId ? <p className="cm-empty">{events?.length === 0 && catalog?.days.length === 0 ? "イベント名のメニューから新規作成できます。" : "イベントを読み込んでいます。"}</p>
        : denied ? <p className="cm-warning" role="alert">人数カウントの閲覧権限をサーバーで確認できません。 <button onClick={() => {recheck();fetchEvents();}}>再確認</button></p>
        : <>
          {mode === "test" && <p className="cm-test">試験の通過記録を表示中。本番の人数集計とは別です。{page==="event"&&" 開催日の運用操作は、本番・試験に共通です。"}</p>}
          {(data?.operations.source === "error" || data?.config.source === "error" || data?.stations.source === "error") &&
            <p className="cm-warning" role="status">イベントの一部を取得できませんでした。 <button onClick={fetchEvents}>再試行</button></p>}
          {invalidRows > 0 && <p className="cm-warning" role="status">読み取れないデータが {invalidRows}件あります。集計を確認してください。</p>}
          {(page === "home" || page === "analysis") && <Home day={day??undefined} navigate={navigate} detailed={page==="analysis"} analysis={analysis} config={config} stations={stations} mode={mode} now={now}
            lastUpdate={lastUpdate} prediction={prediction} current={current||sealed} waiting={updating} inspect={luxFocus} />}
          {page==="analysis"&&analysis&&operations&&config?.opened!=null&&<CounterAnalysisTools key={scope}
            luxPeriod={focusRequest?.target==="graph"?focusRequest.plan?.period:undefined} luxStamp={focusRequest?.stamp}
            report={analysis} rows={operations} from={config.opened} to={config.closed??now} mode={mode} scope={eventId}
            name={eventName} venue={series?.venue} current={current}/>}
          {page==="analysis"&&catalog&&<div data-lux-focus="compare"><CounterComparison key={day?.eventId??"catalog"} catalog={catalog} initialSeriesId={day?.eventId} initialView={focusRequest?.target==="compare"?"year":undefined}/></div>}
          {page==="stations"&&nativeDay&&<CounterPairPanel key={eventId} day={eventId} enabled={ready&&!working}/>}
          {page === "stations" && <StationList stations={stations} mode={mode} now={now} admin={admin} dedicated={nativeDay} enabled={ready&&!working}
            loading={data?.stations.source === "pending" || !data} perform={perform} eventId={eventId} version={day?.version} />}
          {page === "records" && <div data-lux-focus="records"><Records key={scope+":"+(direction??"all")+":"+(addRecord?"add":"browse")} initialAdd={addRecord} initialDirection={direction} eventId={eventId} eventName={eventName} eventDate={eventDate} config={config} mode={mode} rows={operations ?? []} enabled={ready&&!working} busy={working} draftRef={recordDraft} saveError={notice?.tone==="error"?notice.text:undefined} onStart={()=>setNotice("")}
            loading={data?.operations.source==="pending" || !data} perform={perform} now={now} /></div>}
          {page==="records"&&admin&&<details className="cm-section cm-record-advanced"><summary>バックアップ・復元</summary>
          {config?.verified&&<section className="cm-section">
            <h2>確定済みの集計を再確認</h2>
            <p>JSONからの復元前に、集計を確認待ちへ戻してください。開催日と計測端末は閉場したままです。</p>
            <button disabled={!ready||working||nativeDay&&(activeDay?.id!==eventId||!activeDay.verified)} onClick={()=>{
              if (!window.confirm("この日の集計を確認待ちに戻しますか？ 復元後に記録を確認し、再度確定できます。")) return;
              void perform(()=>nativeDay&&day
                ? operateCounterDay(day.id,day.version,"unverify",{empty:false,synced:false})
                : saveCounterConfig(eventId,mode,{...config,verified:false},config),"集計を確認待ちに戻しました。");
            }}>集計確定を取り消す</button>
          </section>}
          <CounterRestorePanel key={scope} scope={eventId} mode={mode} name={eventName}
            config={config} rows={operations??[]} enabled={ready&&!working}/></details>}
          {page==="event"&&series&&day&&<CounterScheduleEditor key={day.id+"/"+series.name+"/"+series.venue+"/"+day.start+"/"+day.end}
            suggestion={focusRequest?.plan?.schedule} suggestionId={focusRequest?.stamp}
            series={series} day={day} enabled={ready&&!working&&activeDay?.id===eventId&&activeDay.verified}
            onSave={fields=>{void perform(async()=>{await editCounterSchedule(series,day,fields);fetchEvents();},"イベント情報を保存しました。");}}/>}
          {page === "event" && <div data-lux-focus="event">{nativeDay && day ? <CounterDayPanel key={day.id+"/"+day.version} day={day} now={now}
            proposal={focusRequest?.plan?.operation} proposalId={focusRequest?.stamp}
            canOperate={ready&&!working&&activeDay?.id===eventId&&activeDay.verified} stations={stations}
            synced={mode==="live"&&ready&&!invalidRows&&pending===0&&analysis?.occupancy===0&&analysis.issues.length===0&&
              (["in","out"] as const).every(role=>scopeStations.some(station=>station.role===role))&&
              scopeStations.every(station=>station.pending===0&&(station.lastSeen??0)>=(day.ended??Infinity))}
            goStations={()=>navigate("stations")} openTest={()=>{choose(eventId,"test");navigate("analysis");}}
            onAction={(command,review)=>{setFocusRequest(null);void perform(()=>operateCounterDay(day.id,day.version,command,review),
              "操作を保存しました。端末の通信状況を確認してください。");}}
          /> : <EventControls key={scope+"/"+data?.config.serverAt} eventId={eventId} mode={mode} config={config}
            enabled={ready&&!working&&!nativeDay} admin={admin} perform={perform} />}</div>}
        </>}</div>
      </main>
    </div>
    {!denied&&<LuxnoraPanel key={scope} evidence={{name:eventName,mode,now,config,day,stations,analysis,prediction,current}} focus={luxFocus} cancel={()=>setFocusRequest(null)}/>}
  </div>;
}
type Analysis = ReturnType<typeof analyze>;
type Mutation = (task:()=>Promise<unknown>,success:string,onSuccess?:()=>void)=>Promise<void>;

function Home({analysis,config,stations,mode,now,lastUpdate,current,waiting,day,navigate,detailed,prediction,inspect}: {
  analysis:Analysis|null;config:CounterConfig|null;stations:CounterStation[];mode:CounterMode;now:number;lastUpdate?:number;current:boolean;waiting:boolean;day?:Day;
  navigate:(page:Page,detail?:PageDetail)=>void;detailed:boolean;prediction:Forecast;inspect:(target:Target)=>void;
}) {
  const peak=analysis?.timeline.reduce<{at:number;occupancy:number}|null>((best,row)=>!best||row.occupancy>best.occupancy?row:best,null);
  const average=analysis?.sumAverage??(current?analysis?.estimate:null);
  const averageHint=average!=null?(analysis?.sumAverage==null?"暫定値":"確定値"):
    !analysis?"記録の取得後に算出":analysis.occupancy>0?"場内に人がいるため未算出":
    analysis.issues.length?"記録の整合性を確認":!current?"同期状態を確認":
    analysis.entries<10&&config?.closed==null?"入場10回以上から算出":"確定・集計条件を確認";
  const open=config?.opened;
  const stage=day?.stage??(config?.closed!=null?"finished":open==null||open>now?"prepare":"open");
  const label=day?stageLabels[day.stage]:stageLabels[stage];
  const preparation=stage==="prepare"||stage==="trial"&&mode==="live";
  const activeStations=stations.filter(row=>row.status==="approved");
  const issue=activeStations.find(row=>["camera","storage","network","recalibrate"].includes(row.alert??"")&&row.lastSeen!=null&&now-row.lastSeen<=freshMs);
  const showDashboard=true;
  const [range,setRange]=useState<"15"|"60"|"day">("day");
  const end=config?.closed??now;
  const chartFrom=open==null?null:Math.max(open,range==="day"||detailed?open:end-Number(range)*60000);
  const chartRows=analysis&&chartFrom!=null&&analysis.timeline.length?[
    {at:chartFrom,occupancy:analysis.timeline.filter(row=>row.at<=chartFrom).at(-1)?.occupancy??0},
    ...analysis.timeline.filter(row=>row.at>chartFrom&&row.at<=end)
  ]:[];
  const devices=<section className="cm-devices-home" aria-label="計測端末">
    <div className="cm-device-header"><div><h2>計測端末</h2></div><button onClick={()=>navigate("stations")}>端末一覧</button></div>
    <ul className="cm-device-rows">
    {(["in","out"] as const).map(role=>{
      const matching=activeStations.filter(row=>row.role===role);
      const pending=matching.reduce((sum,row)=>sum+(row.pending??0),0);
      const operatingModes=[...new Set(matching.map(row=>row.mode?modeTitle[row.mode]:"運用未確認"))].join("・");
      const reported=matching.length>0&&matching.every(row=>row.pending!==undefined&&row.lastSeen!=null&&now-row.lastSeen<=freshMs);
      const fault=matching.some(row=>["camera","storage","network","recalibrate"].includes(row.alert??""));
      const state=!matching.length?"未登録":!reported?"通信未確認":fault?"要確認":matching.every(row=>row.camera===true&&row.ai===true)?"計測中":"待機中";
      return <li key={role}><button className="cm-row-link" onClick={()=>navigate("stations",role)}>
        <span className="cm-station-symbol"><CounterIcon name="stations" size={23}/></span>
        <span className="cm-device-info"><span className="cm-device-title-line"><StationBadge role={role}/><strong>{matching.length===1?matching[0].name:roleTitle[role]+"端末"}</strong></span>
          <small>{matching.length}台{operatingModes?" · "+operatingModes:""} · {reported?pending?"未同期 "+pending+"件":"同期済み":"同期未確認"}</small></span><span className="cm-device-end"><span className={fault&&reported?"cm-problem":reported?"cm-row-state is-reported":"cm-row-state"}>{state}</span><span className="cm-device-action">状態を見る</span></span>
      </button></li>;
    })}
  </ul></section>;
  return <>
    {!detailed&&<div className="cm-event-strip"><span className={"cm-status-action stage-"+stage}>{label}</span>
      {day&&<span>{day.start} – {day.end}</span>}{stage==="finished"&&<span>{config?.verified?"集計確定済み":"暫定集計"}</span>}
      <button className="cm-inline-action" onClick={()=>navigate("event")}>運用を確認</button><span className="cm-updated">記録更新 {stamp(lastUpdate)}</span></div>}
    {waiting&&<p className="cm-empty" role="status">人数と端末の状況を読み込んでいます。</p>}
    {!preparation&&showDashboard&&!current&&!waiting&&<p className="cm-warning" role="status">一部の端末状態や同期を確認できていません。人数は取得済みの記録です。</p>}
    {issue&&<button className="cm-alert-link" onClick={()=>inspect(issue.role)}><strong>{roleTitle[issue.role]}端末に確認事項</strong><span>{alertTitle[issue.alert??""]} · 診断を見る</span></button>}
    {!detailed&&stage==="closing"&&<section className="cm-section cm-phase"><h2>退場を確認</h2><p>{analysis?"取得済みの滞在 "+count(analysis.occupancy)+"人。":"滞在人数は未取得です。"} 退場を計測中です。</p><button onClick={()=>navigate("event")}>閉場の確認へ </button></section>}
    {showDashboard&&<>{!detailed&&<dl className="cm-metrics">
      <Metric title={stage==="finished"?"閉場時の滞在":preparation||waiting?"滞在人数":current?"現在の滞在":"取得済みの滞在"} value={analysis?count(analysis.occupancy):"—"} unit={analysis?"人":""} detail={preparation?"開場後に集計を開始":current?"同期済みの記録から集計":"最新の人数は端末の同期を確認"} mark accent actionLabel="推移を見る" drill={()=>navigate("analysis")}/>
      <Metric title="累計入場" value={analysis?count(analysis.entries):"—"} unit={analysis?"回":""} detail="再入場を含む通過回数" actionLabel="入場記録" drill={()=>navigate("records","in")}/>
      <Metric title="累計退場" value={analysis?count(analysis.exits):"—"} unit={analysis?"回":""} detail="出口で記録した通過回数" actionLabel="退場記録" drill={()=>navigate("records","out")}/>
    </dl>}
    <div className={"cm-overview"+(!detailed?" cm-home-overview":"")}>
      <section className="cm-section cm-occupancy-chart" data-lux-focus="graph">
        <div className="cm-dashboard-chart-head"><h2>滞在人数の推移</h2>
        {!detailed&&<div className="cm-chart-range" aria-label="表示期間">{([["15","15分"],["60","1時間"],["day","全体"]] as const).map(([key,title])=><button key={key} aria-label={key==="day"?"開催日全体":(config?.closed!=null?"閉場前":"直近")+title} aria-pressed={range===key} onClick={()=>setRange(key)}>{title}</button>)}</div>}</div>
        <p className="cm-chart-key"><span aria-hidden="true"/>滞在人数<span className="cm-chart-unit">単位：人</span></p>
        {chartRows.length&&chartFrom!=null?<OccupancyChart rows={detailed?analysis!.timeline:chartRows} from={chartFrom} to={end} prediction={prediction} compact={!detailed}/>:<div className="cm-dashboard-empty"><span>{preparation?"開場後に滞在人数の推移が表示されます。":"まだ表示できる通過記録がありません。"}</span></div>}
      </section>
      {!detailed&&<dl className="cm-secondary-metrics">
      <Metric title="平均滞在" value={average==null?"—":(average/60000).toFixed(1)} unit={average==null?"":"分"} detail={averageHint}/>
      <Metric title="最大同時滞在" value={peak?count(peak.occupancy):"—"} unit={peak?"人":""} detail={peak?stamp(peak.at):""} actionLabel="詳細" drill={peak?()=>navigate("analysis","peak"):undefined}/>
    </dl>}
      {detailed&&<section className="cm-section cm-hourly-home"><h2>{detailed?"時間帯別の入退場":<button className="cm-chart-link" onClick={()=>navigate("analysis")}>時間帯別の入退場 </button>}</h2><p className="cm-caption"><span className="cm-legend in">入場</span><span className="cm-legend out">退場</span></p>
        {analysis?.hours.length?<HourlyChart rows={analysis.hours}/>:<p className="cm-chart-empty">まだ集計できる記録がありません。</p>}
      </section>}
    </div></>}
    {!detailed&&devices}
    {!detailed&&preparation&&<section className="cm-section cm-phase cm-prep-compact"><h2>開催準備</h2><ul className="cm-device-rows">
      <li><button className="cm-row-link" onClick={()=>navigate("event")}><strong>開催日程・開場時刻</strong><span>{day?day.start+" – "+day.end:"設定を確認"}</span></button></li>
      <li><button className="cm-row-link" onClick={()=>navigate("stations")}><strong>計測端末の設置・調整</strong><span>{activeStations.length}台登録</span></button></li>
      <li><button className="cm-row-link" onClick={()=>navigate("event")}><strong>試験運用・開場前確認</strong><span>{stage==="trial"?"試験実施中":"方向と通過を確認"}</span></button></li>
    </ul></section>}
    {!detailed&&<p className="cm-flow-note">滞在人数は、入場と退場の記録から集計しています。累計入場・退場は、再入場を含む回数です。</p>}
    {analysis?.issues.length?<details className="cm-section"><summary>記録の確認事項 {analysis.issues.length}件</summary><ul>{[...new Set(analysis.issues.map(row=>row.code))].map(item=><li key={item}>{item}</li>)}</ul></details>:null}
  </>;
}
function Metric({title,value,unit,detail,accent,drill,mark,actionLabel="詳細"}: {title:string;value:string;unit:string;detail?:string;accent?:boolean;drill?:()=>void;mark?:boolean;actionLabel?:string}) {
  return <div className={accent?"cm-metric cm-feature":"cm-metric"} data-lux-focus={mark?"occupancy":undefined}>
    <dt className="cm-metric-label"><span>{title}</span>{drill&&<button className="cm-metric-action" onClick={drill} aria-label={title+"："+actionLabel}>{actionLabel}</button>}</dt>
    <dd>{value}<small>{unit}</small></dd>{detail&&<p>{detail}</p>}
  </div>;
}
function OccupancyChart({rows,from,to,prediction,compact=false}: {rows:Analysis["timeline"];from:number;to:number;prediction:Forecast;compact?:boolean}) {
  const gradientId = useId();
  const figure = useRef<HTMLElement>(null);
  const [width,setWidth] = useState(572);
  useEffect(()=>{
    const node=figure.current;
    if (!node) return;
    const measure=()=>setWidth(Math.max(240,Math.round(node.getBoundingClientRect().width)));
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  const chunk = Math.ceil(rows.length/800);
  const points = rows.filter((_,i) => i % chunk === 0 || i === rows.length-1);
  const upper = rows.reduce((max,row) => Math.max(max,row.occupancy),Math.max(1,...prediction.map(row=>row.high)));
  const limit=prediction.at(-1)?.at??to;
  const last=rows.at(-1)!.occupancy;
  const lower = rows.reduce((min,row) => Math.min(min,row.occupancy),0);
  const plotWidth = width-60;
  const px = (at:number) => 42 + plotWidth * (at-from)/Math.max(1,limit-from);
  const bottom=compact?150:176;
  const py = (people:number) => bottom - (people-lower)*(bottom-26)/(upper-lower);
  const plot = points.map(row => "H"+px(row.at)+"V"+py(row.occupancy)).join("");
  const initial=rows[0].at===from?rows[0].occupancy:0;
  const levels=Array.from({length:5},(_,i)=>Math.round(lower+(upper-lower)*i/4)).filter((v,i,all)=>all.indexOf(v)===i);
  const projected=[{at:to,occupancy:last,low:last,high:last},...prediction];
  const projection=(key:"occupancy"|"low"|"high",points:typeof projected)=>points.map(row=>px(row.at)+","+py(row[key])).join(" ");
  const tickCount=width<420?3:5;
  return <figure ref={figure} className="cm-plot"><svg viewBox={"0 0 "+width+" "+(compact?190:220)} role="img" aria-label={"滞在人数の時系列。最終値 "+rows[rows.length-1].occupancy+"人。"}>
    <defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--blue)" stopOpacity=".18"/><stop offset="100%" stopColor="var(--blue)" stopOpacity=".015"/></linearGradient></defs>
    {levels.map(value => <g key={value}><path d={"M42 "+py(value)+"H"+(width-18)} className="cm-axis"/><text x="2" y={py(value)+4}>{value}</text></g>)}
    <path d={"M42 "+py(initial)+plot+"H"+px(to)+"V"+py(0)+"H42Z"} className="cm-chart-area" style={{fill:"url(#"+gradientId+")"}}/><path d={"M42 "+py(initial)+plot+"H"+px(to)} className="cm-line"/><circle cx={px(to)} cy={py(last)} r="5" className="cm-chart-last"/>
    {!!prediction.length&&<g aria-label="推計の範囲">
      <polygon points={projection("high",projected)+" "+projection("low",[...projected].reverse())} className="lux-forecast-band"/>
      <line x1={px(to)} x2={px(to)} y1="26" y2={bottom} className="lux-forecast-border"/>
      <polyline points={projection("occupancy",projected)} className="lux-forecast-line"/>
    </g>}
    {Array.from({length:tickCount},(_,i)=><text key={i} x={42+plotWidth*i/(tickCount-1)} y={compact?179:207} textAnchor={i===0?"start":i===tickCount-1?"end":"middle"}>{hour(from+(limit-from)*i/(tickCount-1))}</text>)}
  </svg>{!!prediction.length&&<p className="cm-caption">青紫の破線は滞在人数の予測、帯は直近の変動から算出した目安です。</p>}{!compact&&<details><summary>推移の数値を表示（直近20点）</summary><table><thead><tr><th>時刻</th><th>滞在</th></tr></thead><tbody>
    {rows.slice(-20).map(row => <tr key={row.at}><td>{stamp(row.at)}</td><td>{row.occupancy}人</td></tr>)}</tbody></table></details>}</figure>;
}
function HourlyChart({rows}: {rows:Analysis["hours"]}) {
  const max = rows.reduce((a,b) => Math.max(a,b.entries,b.exits),1);
  return <div className="cm-hour-list">{rows.map(row => <div key={row.at} className="cm-hour">
    <span>{hour(row.at)}</span><div><div className="cm-hour-bar"><i className="in" style={{width:(row.entries/max*100)+"%"}}/><b aria-label={"入場 "+row.entries}>{row.entries}</b></div>
    <div className="cm-hour-bar"><i className="out" style={{width:(row.exits/max*100)+"%"}}/><b aria-label={"退場 "+row.exits}>{row.exits}</b></div></div></div>)}</div>;
}

function StationBadge({role}:{role:"in"|"out"}) {return <span className={"cm-role "+role}>{roleTitle[role]}</span>;}
function DeviceSignal({station,now}:{station:CounterStation;now:number}) {
  const live = station.lastSeen !== undefined && now-station.lastSeen<=freshMs;
  return <span className={live ? "cm-health is-ready":"cm-health"}>{live ? "通信確認済み" : "現在は未確認"}</span>;
}
function StationList({stations,mode,now,admin,dedicated,enabled,loading,perform,eventId,version}: {
  stations:CounterStation[];mode:CounterMode;now:number;admin:boolean;dedicated:boolean;enabled:boolean;loading:boolean;perform:Mutation;eventId:string;version?:number;
}) {
  return <section className="cm-section" data-lux-focus="stations"><h2>登録端末</h2><p className="cm-caption">計測画面からこのイベントIDで申請してください。 <code>{eventId}</code></p>
    {loading ? <p className="cm-empty">端末を読み込んでいます。</p> : stations.length === 0 ? <p className="cm-empty">申請された端末がありません。</p> :
      <ul className="cm-stations">{[...stations].sort((a,b) => Number(b.status==="pending")-Number(a.status==="pending") || a.name.localeCompare(b.name,"ja")).map(station =>
        <li key={station.uid} data-lux-focus={station.status==="approved"?station.role:undefined}><div className="cm-device-title"><StationBadge role={station.role}/><h3>{station.name}</h3><span>{statusTitle[station.status]}</span></div>
          <div className="cm-device-meta"><DeviceSignal station={station} now={now}/><span>最終通信 {stamp(station.lastSeen)}</span>
            <span>{station.mode ? modeTitle[station.mode]+"運用" : "運用未確認"}</span>{station.mode && station.mode !== mode && <span>表示中の運用と異なります</span>}</div>
          <dl className="cm-definition cm-telemetry"><dt>カメラ</dt><dd>{station.camera === undefined ? "—" : station.camera ? "稼働" : "停止"}</dd>
            <dt>AI</dt><dd>{station.ai === undefined ? "—" : station.ai ? "稼働" : "停止"}</dd><dt>認識</dt><dd>{modeLabels[station.profile ?? ""] ?? "—"}</dd>
            <dt>未同期</dt><dd>{station.pending ?? "—"}件</dd><dt>バージョン</dt><dd>{station.version ?? "—"}</dd>
            {version!==undefined&&<><dt>配信設定</dt><dd>{station.mode===mode&&station.configVersion===version&&station.lastSeen!=null&&now-station.lastSeen<=freshMs
              ? "端末で確認済み · v"+version : "端末で未確認 · v"+version}</dd></>}</dl>
          {station.lastSeen && now-station.lastSeen>freshMs && <p className="cm-caption">表示は最後に取得した状態です。</p>}
          {alertTitle[station.alert ?? ""] && <p className="cm-caption">端末からの通知　{alertTitle[station.alert ?? ""]}</p>}
          {station.status==="approved"&&<details className="cm-station-diagnosis"><summary>Luxnoraの診断</summary><p>{diagnose(station,now)}</p>
            {Number(station.version)>=16&&station.lux&&<p>端末からの最終報告　{station.lux.fps??"—"} FPS · 推論 {station.lux.inferenceMs??"—"} ms</p>}
            {station.lux?.activity&&<p>直近の自己診断・復旧　{stamp(station.lux.activity.at)} ·
              {({camera:"カメラ",inference:"認識処理",storage:"端末内保存"})[station.lux.activity.reason as "camera"|"inference"|"storage"]??"状態未確認"} ·
              {({recovering:"復旧開始",verified:"復旧確認",failed:"現地確認待ち"})[station.lux.activity.state as "recovering"|"verified"|"failed"]??"結果未確認"}</p>}
          </details>}
          {dedicated&&station.status==="approved"&&<CounterRemotePanel day={eventId} station={station} enabled={enabled} now={now}/>}
          {dedicated&&station.status!=="approved"&&<p className="cm-caption">計測端末で接続コードを表示し、上のペアリング欄で承認してください。</p>}
          {((!dedicated&&admin)||(dedicated&&station.status==="approved")) && <form className="cm-inline-form" key={station.uid+":"+station.name+":"+station.role+":"+station.status} onSubmit={event => {
            event.preventDefault();
            const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
            const fields = new FormData(event.currentTarget);
            const name = String(fields.get("name") ?? "").trim(), role = fields.get("role") === "out" ? "out":"in";
            if (!name || !enabled) return;
            const status = button?.value as "approved" | "rejected" | "revoked" | "" | undefined;
            if (status === "revoked" && !window.confirm("旧端末が現地で停止していることを確認してください。同期済み記録は保持されます。承認を解除しますか？")) return;
            if (role !== station.role && station.status === "approved" &&
                (station.pending !== 0 || station.camera !== false || station.lastSeen == null || now-station.lastSeen>freshMs)) {
              window.alert("端末を停止して同期を完了し、最終通信状態が更新されてから役割を変更してください。");
              return;
            }
            if (role !== station.role && station.status === "approved" &&
                !window.confirm("役割変更の前に端末を停止し、以前の役割の未同期記録がないことを確認してください。続行しますか？")) return;
            void perform(() => saveCounterStation(eventId,station.uid,{name,role,...(status ? {status}:{})}),"端末情報を更新しました。");
          }}><label>端末名<input name="name" defaultValue={station.name} maxLength={60} required disabled={!enabled}/></label>
            <label>役割<select name="role" defaultValue={station.role} disabled={!enabled}><option value="in">入口</option><option value="out">出口</option></select></label>
            {station.status === "pending" ? <><button className="cm-primary" disabled={!enabled} value="approved">承認</button><button disabled={!enabled} value="rejected">拒否</button></>
              : station.status === "approved" ? <><button disabled={!enabled}>変更を保存</button>{admin&&<button disabled={!enabled} value="revoked">承認を解除</button>}</>
              : <button disabled={!enabled} value="approved">再承認</button>}
          </form>}
        </li>)}</ul>}
  </section>;
}

function EventControls({eventId,mode,config,enabled,admin,perform}:{eventId:string;mode:CounterMode;config:CounterConfig|null;enabled:boolean;admin:boolean;perform:Mutation}) {
  return <section className="cm-section"><h2>{modeTitle[mode]}の運用設定</h2>
    <p className="cm-caption">時刻は日本時間で入力します。停止・再開は通信が届いた計測端末で反映されます。</p>
    {config && <p><button className={config.paused ? "cm-primary":""} disabled={!enabled || config.closed != null} onClick={() =>
      void perform(() => pauseCounterEvent(eventId,mode,!config.paused),config.paused ? "再開を指示しました。" : "停止を指示しました。")}>
      {config.paused ? "受付を再開" : "受付を停止"}</button></p>}
    {admin && <form className="cm-form" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const opened = parsedInput(form.get("opened")),closed = parsedInput(form.get("closed"));
      if (opened == null || !Number.isFinite(opened) || (closed != null && (!Number.isFinite(closed) || closed < opened || closed > Date.now()))) {
        window.alert("開場日時と閉場日時の順序を確認してください。閉場日時は現在以前を指定してください。");return;
      }
      void perform(() => saveCounterConfig(eventId,mode,{opened,closed,paused:closed != null || !!config?.paused,
        verified:closed != null && form.get("verified") === "on"},config),"運用設定を保存しました。");
    }}>
      <label>開場日時<input name="opened" type="datetime-local" defaultValue={config?.opened != null ? localInput(config.opened) : ""} required disabled={!enabled}/></label>
      <label>閉場日時<input name="closed" type="datetime-local" defaultValue={config?.closed != null ? localInput(config.closed) : ""} disabled={!enabled}/></label>
      <label className="cm-check"><input name="verified" type="checkbox" defaultChecked={config?.verified} disabled={!enabled}/>開場・閉場時は空室で、入退場記録を確認済み</label>
      <button className="cm-primary" disabled={!enabled}>運用設定を保存</button>
    </form>}
    {!admin && !config && <p className="cm-empty">管理者が運用設定を作成すると、受付の停止と再開を操作できます。</p>}
  </section>;
}

function Records({eventId,eventName,eventDate,config,mode,rows,enabled,busy,draftRef,saveError,onStart,loading,perform,now,initialDirection,initialAdd=false}:{
  eventId:string;eventName:string;eventDate:string;config:CounterConfig|null;mode:CounterMode;rows:CounterOperation[];enabled:boolean;busy:boolean;draftRef:{current:boolean};saveError?:string;onStart:()=>void;
  loading:boolean;perform:Mutation;now:number;initialDirection?:"in"|"out";initialAdd?:boolean;
}) {
  const operations = useMemo(() => analyze(rows,{eventId,mode,opened:0,closed:null,now}),[rows,eventId,mode,now]);
  const [target,setTarget] = useState("");
  const [editing,setEditing] = useState<EffectiveCounterPassage|undefined>(undefined);
  const [page,setPage] = useState(0);
  const [filter,setFilter]=useState<"in"|"out"|"all">(initialDirection??"all");
  const [editorOpen,setEditorOpen]=useState(initialAdd);
  const [editorEpoch,setEditorEpoch]=useState(0);
  const [editorTime,setEditorTime]=useState(Date.now);
  const [validation,setValidation]=useState("");
  const editor=useRef<HTMLElement>(null);
  const addButton=useRef<HTMLButtonElement>(null);
  const listTitle=useRef<HTMLHeadingElement>(null);
  const returnFocus=useRef(false);
  const editSession=useRef(0);
  const sorted = useMemo(() => operations.effective.filter(row=>filter==="all"||row.direction===filter).sort((a,b) => b.at-a.at),[operations.effective,filter]);
  const selected = editing;
  const latestSelected = operations.effective.find(row => row.originalId === target);
  const changedWhileEditing = !!selected && selected.id!==latestSelected?.id;
  const start = Math.min(page,Math.max(0,Math.ceil(sorted.length/25)-1))*25;
  const conflict = selected && operations.issues.some(row => row.target === selected.originalId && row.code === "修正競合");
  const revisions = selected ? rows.filter(row => row.kind==="revision" && row.target===selected.originalId) : [];
  const siblings = conflict && selected ? revisions.filter(row => row.kind === "revision" && row.parent === selected.id).map(row => row.id) : [];
  const openEditor=(id="")=>{
    if(busy)return;
    if(editorOpen&&target===id){editor.current?.querySelector<HTMLElement>("h3")?.focus();return;}
    if(draftRef.current&&!window.confirm("入力中の内容を破棄して、別の記録を開きますか？"))return;
    draftRef.current=false;setValidation("");onStart();editSession.current+=1;
    setTarget(id);setEditing(operations.effective.find(row=>row.originalId===id));setEditorTime(Date.now());setEditorEpoch(value=>value+1);setEditorOpen(true);
  };
  const closeEditor=()=>{draftRef.current=false;setValidation("");editSession.current+=1;returnFocus.current=true;setEditorOpen(false);setTarget("");setEditing(undefined);};
  const discardEditor=()=>{if(!busy&&(!draftRef.current||window.confirm("保存していない入力を破棄しますか？")))closeEditor();};
  const refreshEditor=()=>{
    if(busy||!latestSelected||(draftRef.current&&!window.confirm("入力中の内容を破棄して、最新の記録を読み込みますか？")))return;
    draftRef.current=false;setValidation("");onStart();editSession.current+=1;
    setEditing(latestSelected);setEditorTime(Date.now());setEditorEpoch(value=>value+1);
  };
  useEffect(()=>()=>{draftRef.current=false;},[draftRef]);
  useEffect(()=>{
    if(!editorOpen&&!returnFocus.current)return;
    const frame=requestAnimationFrame(()=>{
      if(editorOpen){
        editor.current?.querySelector<HTMLElement>("h3")?.focus({preventScroll:true});
        editor.current?.scrollIntoView({block:"nearest"});
      }else{
        const target=addButton.current&&!addButton.current.disabled?addButton.current:listTitle.current;
        target?.focus({preventScroll:true});returnFocus.current=false;
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[editorOpen,editorEpoch]);
  return <section className="cm-section">
    <div className="cm-section-top"><div><h2 ref={listTitle} tabIndex={-1}>記録一覧</h2><p className="cm-caption">{count(sorted.length)}件 · 日本時間</p></div>
      <div className="cm-record-actions"><button ref={addButton} className="cm-primary" disabled={!enabled||editorOpen} onClick={()=>openEditor()}><CounterIcon name="plus" size={18}/>記録を追加</button><button disabled={!sorted.length} onClick={() => {
        const content = csv([["記録ID","日時（UTC）","方向","区分","無効"],...sorted.map(row =>
          [row.originalId,new Date(row.at).toISOString(),row.direction==="in"?"入場":"退場",row.person==="staff"?"部員":"来場者",row.invalid?"無効":""])]);
        const url = URL.createObjectURL(new Blob([content],{type:"text/csv;charset=utf-8"}));
        const anchor = document.createElement("a");anchor.href=url;anchor.download="counter-"+eventId+"-"+mode+".csv";document.body.append(anchor);anchor.click();anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url),1500);
      }}>CSVを出力</button></div>
    </div>
    {!enabled&&!busy&&!loading&&<p className="cm-warning">データ接続と管理権限を確認できると、記録を追加・修正できます。</p>}
    {editorOpen&&<section className="cm-record-editor" ref={editor} aria-labelledby="cm-record-editor-title">
      <div className="cm-section-top"><h3 id="cm-record-editor-title" tabIndex={-1}>{selected?"記録を修正":"記録を追加"}</h3><button disabled={busy} onClick={discardEditor}>閉じる</button></div>
      <div className="cm-record-scope"><strong>{displayDate(eventDate)||eventName}</strong><span>{modeTitle[mode]}の記録</span><span>{eventName}</span></div>
      {selected?<p className="cm-record-target">修正する記録：{passageStamp(selected.at)} · {selected.direction==="in"?"入場":"退場"} · {selected.source==="manual"?"手動":"自動"}</p>:<p className="cm-caption">数え漏れを1回分追加します。</p>}
      <p className="cm-record-period">{config?.opened!=null?"集計期間："+stamp(config.opened)+" ～ "+(config.closed!=null?stamp(config.closed):"現在")+"（日本時間）":"開場時刻は未設定です。開催期間の設定後に集計します。"}</p>
      {changedWhileEditing&&<p id="cm-record-updated" className="cm-warning" role="alert">この記録に新しい更新があります。入力内容は保持しています。最新の内容を確認してから修正してください。 <button disabled={busy||!latestSelected} onClick={refreshEditor}>最新の記録を読み込む</button></p>}
      <PassageEditor key={(selected?.id??"new")+":"+editorEpoch} selected={selected} enabled={enabled} busy={busy} saveBlocked={changedWhileEditing} now={editorTime} config={config} eventDate={eventDate}
        onDirty={()=>{draftRef.current=true;setValidation("");}} error={validation||saveError}
        conflict={!!conflict} commit={(form) => {
          if(changedWhileEditing){setValidation("記録が更新されています。最新の内容を確認してください。");return;}
          if (conflict && (siblings.length < 2 || !window.confirm("競合した修正履歴を保持し、入力した内容を採用しますか？"))) return;
          const entered = String(form.get("at") ?? "");
          const unchanged = selected && entered === localInput(selected.at);
          const at = unchanged ? selected.at : parsedInput(entered),reason = String(form.get("reason") ?? "").trim();
          if (at == null || !Number.isFinite(at) || at > Date.now() || !reason) {setValidation("現在以前の通過日時と、理由を入力してください。");return;}
          if((!selected||!unchanged)&&config?.opened!=null&&(at<config.opened||(config.closed!=null&&at>config.closed))&&
            !window.confirm("この時刻は開催期間外のため、人数集計には入りません。記録として保存しますか？"))return;
          setValidation("");
          const fields = {at,direction:form.get("direction")==="out" ? "out" as const:"in" as const,
            person:form.get("person")==="staff" ? "staff" as const:"visitor" as const,invalid:form.get("invalid")==="on",
            ...(unchanged ? {clockWarning:selected.clockWarning,clockUncertainty:selected.clockUncertainty} : {})};
          const session=editSession.current;
          void perform(() => selected ? reviseCounterPassage(eventId,mode,selected,fields,reason,siblings)
            : addCounterPassage(eventId,mode,fields,reason),selected?"記録を修正しました。":"記録を追加しました。",()=>{
            if(editSession.current!==session)return;
            closeEditor();setPage(0);
            if(filter!=="all"&&filter!==fields.direction)setFilter(fields.direction);
          });
        }} />
      {revisions.length>0 && <details><summary>修正履歴 {revisions.length}件</summary><ul>{revisions.map(row => <li key={row.id}>{stamp(row.rawAt)}　{row.reason}</li>)}</ul></details>}
    </section>}
    <div className="cm-record-filter" aria-label="通過方向">{([["all","すべて"],["in","入場"],["out","退場"]] as const).map(([value,label])=><button key={value} aria-pressed={filter===value} onClick={()=>{setFilter(value);setPage(0);}}>{label}</button>)}</div>
    {loading ? <p className="cm-empty">記録を読み込んでいます。</p> : sorted.length === 0 ? <p className="cm-empty">保存済みの通過記録がありません。</p> :
      <div className="cm-table-wrap" tabIndex={0} role="region" aria-label="通過記録の一覧"><table><thead><tr><th scope="col">日時</th><th scope="col">方向</th><th scope="col">状態</th><th scope="col">操作</th></tr></thead><tbody>
        {sorted.slice(start,start+25).map(row => <tr key={row.originalId}><td>{passageStamp(row.at)}</td><td><span className={"cm-role "+row.direction}>{row.direction==="in"?"入場":"退場"}</span></td>
          <td>{row.invalid ? "無効" : row.person==="staff" ? "部員・除外" : row.source==="manual" ? "手動" : "自動"}</td>
          <td><button disabled={!enabled} aria-label={passageStamp(row.at)+"の"+(row.direction==="in"?"入場":"退場")+"記録を修正"} onClick={() => openEditor(row.originalId)}>修正</button></td></tr>)}</tbody></table>
        {sorted.length>25 && <div className="cm-pagination"><button disabled={start===0} onClick={() => setPage(start/25-1)}>前へ</button><span>{start+1}–{Math.min(start+25,sorted.length)} / {sorted.length}</span><button disabled={start+25>=sorted.length} onClick={() => setPage(start/25+1)}>次へ</button></div>}
      </div>}
  </section>;
}
function PassageEditor({selected,enabled,busy,saveBlocked,now,config,eventDate,commit,conflict,onDirty,error}:{
  selected?:EffectiveCounterPassage;enabled:boolean;busy:boolean;saveBlocked:boolean;now:number;config:CounterConfig|null;eventDate:string;commit:(form:FormData)=>void;conflict:boolean;onDirty:()=>void;error?:string;
}) {
  const sameDay=!eventDate||new Date(now+32400000).toISOString().slice(0,10)===eventDate;
  const currentMinute=parsedInput(localInput(now))!;
  const currentInPeriod=sameDay&&config?.opened!=null&&currentMinute>=config.opened&&(config.closed==null||currentMinute<=config.closed);
  const initialAt=selected?localInput(selected.at):currentInPeriod?localInput(now):"";
  const [enteredAt,setEnteredAt]=useState(initialAt);
  const inputAt=selected&&enteredAt===localInput(selected.at)?selected.at:parsedInput(enteredAt);
  const outside=inputAt!=null&&Number.isFinite(inputAt)&&config?.opened!=null&&(inputAt<config.opened||(config.closed!=null&&inputAt>config.closed));
  return <form className="cm-form" aria-busy={busy} onChange={onDirty} onSubmit={(event:FormEvent<HTMLFormElement>) => {event.preventDefault();if (enabled&&!saveBlocked) commit(new FormData(event.currentTarget));}}>
    {conflict && <p className="cm-warning">競合した修正があります。履歴を確認して、採用する内容を入力してください。</p>}
    <fieldset className="cm-direction-choice" disabled={!enabled}><legend>方向</legend>{(["in","out"] as const).map(direction=><label key={direction}><input type="radio" name="direction" value={direction} defaultChecked={(selected?.direction??"in")===direction}/><span>{direction==="in"?"入場":"退場"}</span></label>)}</fieldset>
    <label>通過日時（日本時間）<input name="at" type="datetime-local" defaultValue={initialAt} onInput={e=>{setEnteredAt(e.currentTarget.value);onDirty();}} onChange={e=>setEnteredAt(e.target.value)} required disabled={!enabled} aria-describedby={!selected&&!currentInPeriod?"cm-record-date-help":undefined}/></label>
    {!selected&&!currentInPeriod&&<p id="cm-record-date-help" className="cm-record-period">この開催日の通過日時を指定してください。</p>}
    {outside&&<p className="cm-warning" role="status">この時刻は開催期間外です。保存しても人数集計には入りません。</p>}
    <label>理由<input name="reason" required maxLength={180} placeholder={selected?"例：方向を訂正":"例：数え漏れを補正"} disabled={!enabled}/></label>
    {selected&&<details className="cm-record-extra-fields"><summary>集計対象を変更</summary><label>来場者区分<select name="person" defaultValue={selected.person} disabled={!enabled}><option value="visitor">来場者</option><option value="staff">部員・集計から除外</option></select></label>
      <label className="cm-check"><input name="invalid" type="checkbox" defaultChecked={selected.invalid} disabled={!enabled}/>集計から除外する</label></details>}
    {error&&<p className="cm-error" role="alert">{error}</p>}
    <button className="cm-primary" disabled={!enabled||saveBlocked} aria-describedby={saveBlocked?"cm-record-updated":undefined}>{busy?"保存中…":selected ? "修正を保存" : "記録を追加する"}</button>
    {busy&&<p className="cm-form-status" role="status">保存が完了するまでお待ちください。</p>}
  </form>;
}
