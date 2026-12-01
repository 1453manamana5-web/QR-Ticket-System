import {previewNow, sampleStart} from './clock';
import {previewScenario} from './scenario';
import {analyze} from '../../../reception-app/public/people-counter/ledger.mjs';

// A deliberately small, memory-only adapter for the APIs used by the original
// counter UI. No Firebase package, credential, persistence or networking is used.
export type DocumentData = Record<string,any>;
export type SnapshotMetadata = {fromCache:boolean;hasPendingWrites:boolean};
export const database = Object.freeze({preview:true});
export const managerUid = 'preview-manager';
export const seriesId = '20261114-0000-4000-8000-000000000001';
export const currentDay = seriesId + '_2026-11-14';
export const pairedCode = '123456';

export class Timestamp {
  readonly seconds:number;
  readonly nanoseconds:number;
  constructor(seconds:number,nanoseconds=0) {this.seconds=seconds;this.nanoseconds=nanoseconds;}
  static fromMillis(value:number) {return new Timestamp(Math.floor(value/1000),Math.floor(value%1000)*1e6);}
  static fromDate(value:Date) {return Timestamp.fromMillis(value.getTime());}
  static now() {return Timestamp.fromMillis(previewNow());}
  toMillis() {return this.seconds*1000+this.nanoseconds/1e6;}
  toDate() {return new Date(this.toMillis());}
  isEqual(other:unknown) {return other instanceof Timestamp && this.toMillis()===other.toMillis();}
}
export const serverTimestamp = () => Timestamp.now();

type Constraint = {kind:'order';field:string;direction:'asc'|'desc'} | {kind:'limit';count:number};
export type DocumentReference = {kind:'document';path:string;id:string};
export type CollectionReference = {kind:'collection';path:string;id:string;constraints?:Constraint[]};
type Reference = DocumentReference | CollectionReference;
const pathOf = (parent:unknown,parts:string[]) => [
  ...(parent && typeof parent==='object' && 'path' in parent ? [String(parent.path)] : []),...parts,
].join('/').replace(/^\/+|\/+$/g,'');
export function doc(parent:unknown,...parts:string[]):DocumentReference {
  const path=pathOf(parent,parts);return {kind:'document',path,id:path.split('/').at(-1)!};
}
export function collection(parent:unknown,...parts:string[]):CollectionReference {
  const path=pathOf(parent,parts);return {kind:'collection',path,id:path.split('/').at(-1)!};
}
export const orderBy = (field:string,direction:'asc'|'desc'='asc'):Constraint => ({kind:'order',field,direction});
export const limit = (count:number):Constraint => ({kind:'limit',count});
export const query = (reference:CollectionReference,...constraints:Constraint[]):CollectionReference => ({...reference,constraints});

const records = new Map<string,DocumentData>();
function clone<T>(value:T):T {
  if (value instanceof Timestamp) return Timestamp.fromMillis(value.toMillis()) as T;
  if (Array.isArray(value)) return value.map(clone) as T;
  if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,clone(item)])) as T;
  return value;
}
const metadata:SnapshotMetadata = {fromCache:false,hasPendingWrites:false};
export class DocumentSnapshot {
  readonly metadata=metadata;
  readonly id:string;
  protected readonly value:DocumentData|undefined;
  constructor(readonly ref:DocumentReference,value=records.get(ref.path)) {this.id=ref.id;this.value=value&&clone(value);}
  exists() {return this.value!==undefined;}
  data():DocumentData|undefined {return this.value&&clone(this.value);}
  get(field:string):any {return clone(field.split('.').reduce((value,key)=>value?.[key],this.value as any));}
}
export class QueryDocumentSnapshot extends DocumentSnapshot {
  override data():DocumentData {return super.data()!;}
}
type Change = {type:'added'|'modified'|'removed';doc:QueryDocumentSnapshot};
export class QuerySnapshot {
  readonly metadata=metadata;
  readonly size:number;
  readonly empty:boolean;
  constructor(readonly docs:QueryDocumentSnapshot[],private readonly changes:Change[]=docs.map(doc=>({type:'added',doc}))) {
    this.size=docs.length;this.empty=docs.length===0;
  }
  docChanges(_options?:unknown) {return this.changes;}
  forEach(callback:(row:QueryDocumentSnapshot)=>void) {this.docs.forEach(callback);}
}
function rows(reference:CollectionReference) {
  const prefix=reference.path+'/';
  let values=[...records].filter(([path])=>path.startsWith(prefix)&&!path.slice(prefix.length).includes('/'))
    .map(([path,value])=>new QueryDocumentSnapshot(doc(database,path),value));
  for (const constraint of reference.constraints??[]) {
    if (constraint.kind==='limit') values=values.slice(0,constraint.count);
    else values.sort((a,b)=>{
      const rawA=a.get(constraint.field),rawB=b.get(constraint.field);
      const av=rawA instanceof Timestamp?rawA.toMillis():rawA,bv=rawB instanceof Timestamp?rawB.toMillis():rawB;
      return (av===bv?0:av<bv?-1:1)*(constraint.direction==='desc'?-1:1);
    });
  }
  return values;
}
export async function getDocFromServer(reference:DocumentReference) {return new DocumentSnapshot(reference);}
export async function getDocsFromServer(reference:CollectionReference) {return new QuerySnapshot(rows(reference));}

type Listener = {ref:Reference;next:(value:any)=>void;last?:Map<string,QueryDocumentSnapshot>;error?:(error:unknown)=>void;unavailable?:boolean};
const listeners=new Set<Listener>();
function publish(listener:Listener) {
  if(listener.unavailable)return;
  try {
    if (listener.ref.kind==='document') {listener.next(new DocumentSnapshot(listener.ref));return;}
    const current=rows(listener.ref),next=new Map(current.map(row=>[row.id,row]));
    const changes:Change[]=current.flatMap<Change>(row=>{
      const prior=listener.last?.get(row.id);
      return !prior?[{type:'added',doc:row}]:JSON.stringify(prior.data())!==JSON.stringify(row.data())?[{type:'modified',doc:row}]:[];
    });
    for (const [id,row] of listener.last??[]) if (!next.has(id)) changes.push({type:'removed',doc:row});
    listener.last=next;
    listener.next(new QuerySnapshot(current,changes));
  } catch (error) {listener.error?.(error);}
}
let pendingNotify=false;
function notify() {
  if (pendingNotify) return;
  pendingNotify=true;
  queueMicrotask(()=>{pendingNotify=false;for (const listener of listeners) publish(listener);});
}
export function onSnapshot(ref:DocumentReference,options:unknown,next:(snapshot:DocumentSnapshot)=>void,error?:(error:unknown)=>void):()=>void;
export function onSnapshot(ref:CollectionReference,options:unknown,next:(snapshot:QuerySnapshot)=>void,error?:(error:unknown)=>void):()=>void;
export function onSnapshot(ref:Reference,_options:unknown,next:(snapshot:any)=>void,error?:(error:unknown)=>void) {
  const listener:Listener={ref,next,error};listeners.add(listener);
  let unavailableTimer:ReturnType<typeof setTimeout>|undefined;
  queueMicrotask(()=>{
    if(!listeners.has(listener))return;
    publish(listener);
    // Seed a real-looking snapshot first so the original observed() wrapper can
    // retain it on failure. Auth, the event catalog and one-off reads still work.
    if(previewScenario==='stale'&&/^events\/[^/]+\/(?:counterConfig\/(?:live|test)|counterDevices|counterRuns\/(?:live|test)\/operations)$/.test(ref.path)) {
      unavailableTimer=setTimeout(()=>{
        if(!listeners.has(listener))return;
        listener.unavailable=true;
        listener.error?.(Object.assign(new Error('プレビューでデータ接続の失敗を再現しています。取得済みの記録を表示しています。'),{code:'unavailable'}));
      },600);
    }
  });
  return ()=>{listeners.delete(listener);clearTimeout(unavailableTimer);};
}
type Write = {kind:'set'|'update'|'delete';ref:DocumentReference;value?:DocumentData;merge?:boolean};
async function commit(writes:Write[]) {
  const manualRecord=writes.some(write=>write.kind==='set'&&
    /^events\/[^/]+\/counterRuns\/(?:live|test)\/operations\/[^/]+$/.test(write.ref.path)&&
    !write.value?.restoredByUid&&(write.value?.payload?.source==='manual'||write.value?.payload?.kind==='revision'));
  if(manualRecord&&(previewScenario==='save-error'||previewScenario==='slow-save')) {
    await new Promise<void>(resolve=>setTimeout(resolve,previewScenario==='save-error'?700:1800));
    if(previewScenario==='save-error')throw new Error('プレビューで保存エラーを再現しました。記録は保存されていません。');
  }
  for (const write of writes) {
    if (write.kind==='update'&&!records.has(write.ref.path)) throw new Error('サンプルデータが見つかりません。');
  }
  for (const write of writes) {
    const {path}=write.ref;
    if(write.kind==='delete')records.delete(path);
    else records.set(path,clone(write.kind==='update'||write.merge?{...records.get(path),...write.value}:write.value!));
  }
  simulate(writes);notify();
}
function writer() {
  const writes:Write[]=[];
  return {
    get:async (ref:DocumentReference)=>new DocumentSnapshot(ref),
    set(ref:DocumentReference,value:DocumentData,options?:{merge?:boolean}) {writes.push({kind:'set',ref,value,merge:options?.merge});},
    update(ref:DocumentReference,value:DocumentData) {writes.push({kind:'update',ref,value});},
    delete(ref:DocumentReference) {writes.push({kind:'delete',ref});},
    async commit() {await commit(writes);},
  };
}
export const writeBatch = (_db:unknown) => writer();
export async function runTransaction<T>(_db:unknown,update:(transaction:ReturnType<typeof writer>)=>Promise<T>,_options?:unknown):Promise<T> {
  const transaction=writer(),result=await update(transaction);await transaction.commit();return result;
}
export async function setDoc(ref:DocumentReference,value:DocumentData,options?:{merge?:boolean}) {await commit([{kind:'set',ref,value,merge:options?.merge}]);}

function simulate(writes:Write[]) {
  for (const write of writes) {
    const parts=write.ref.path.split('/');
    if(parts[0]!=='events')continue;
    const day=parts[1];
    if(parts[2]==='counterConfig') {
      const dayState=records.get('counterDays/'+day);
      const mode=dayState?.stage==='trial'?'test':'live';
      const config=records.get(`events/${day}/counterConfig/${mode}`);
      if(!config)continue;
      for(const [path,station] of records) if(path.startsWith(`events/${day}/counterDevices/`)&&station.status==='approved') {
        records.set(path,{...station,mode,configVersion:config.version??station.configVersion,lastSeen:Timestamp.now(),
          camera:!config.paused&&config.closed==null,ai:!config.paused&&config.closed==null});
      }
    }
    if(parts[2]==='counterCommands'&&parts.length===4&&write.value?.state==='issued') {
      const path=write.ref.path,id=write.value.id;
      setTimeout(()=>{
        const command=records.get(path);if(!command||command.id!==id)return;
        records.set(path,{...command,state:'running',startedAt:Timestamp.now()});notify();
      },250);
      setTimeout(()=>{
        const command=records.get(path);if(!command||command.id!==id)return;
        const stationPath=`events/${day}/counterDevices/${parts[3]}`,station=records.get(stationPath);
        if(station)records.set(stationPath,{...station,lastSeen:Timestamp.now(),pending:0,
          ...(command.action==='stop'?{camera:false,ai:false}:['camera','engine'].includes(command.action)?{camera:true,ai:true}:{})});
        records.set(path,{...command,state:'finished',finishedAt:Timestamp.now(),downtimeMs:1000,
          result:command.action==='recalibrate'?'local':'ok'});notify();
      },1100);
    }
  }
}

const uuid = (value:number) => '00000000-0000-4000-8000-'+value.toString(16).padStart(12,'0');
const localDate = (date:string,time:string) => Date.parse(date+'T'+time+':00+09:00');
function seedPassages(day:string,date:string,entries:number,exits:number,end:number,mode:'live'|'test'='live',salt=0) {
  const opened=localDate(date,'09:00'),duration=end-opened;
  const inputTimes=Array.from({length:entries},(_,i)=>opened+Math.round((i+.5)/entries*(duration-90000)));
  const outputTimes=Array.from({length:exits},(_,i)=>{
    const earliest=inputTimes[i]+(12+(i%24))*60000;
    return Math.min(end-20000+Math.floor(i/Math.max(exits,1)*15000),Math.max(earliest,opened+1800000+(i+.6)/exits*(duration-1840000)));
  });
  for(const [direction,times,offset] of [['in',inputTimes,0],['out',outputTimes,entries]] as const) {
    times.forEach((at,index)=>{
      const id='ledger:'+uuid(salt+offset+index+1);
      const payload={id,eventId:day,mode,kind:'passage',source:'auto',at,rawAt:at,createdAt:at,
        direction,station:direction,person:'visitor',invalid:false,device:uuid(direction==='in'?900001:900002),
        sequence:index+1,clockWarning:'',clockUncertainty:20};
      records.set(`events/${day}/counterRuns/${mode}/operations/${id}`,{payload,receivedAt:Timestamp.fromMillis(at+350)});
    });
  }
}
function seedDay(series:string,date:string,entries:number,exits:number,finished=false,stage='open',salt=0) {
  const day=series+'_'+date,opened=localDate(date,'09:00');
  const end=finished?localDate(date,'16:00'):sampleStart;
  records.set('counterDays/'+day,{eventId:series,date,start:'09:00',end:'16:00',stage,version:3,
    opened:stage==='prepare'?null:opened,trialOpened:opened-3600000,closing:finished?end-600000:null,
    ended:finished?end:null,emptyConfirmed:finished?end:null,finalized:finished?end+60000:null});
  records.set(`events/${day}/counterConfig/live`,{opened:stage==='prepare'?null:opened,closed:finished?end:null,
    paused:finished||stage==='prepare',verified:finished,version:3});
  records.set(`events/${day}/counterConfig/test`,{opened:opened-3600000,closed:opened-1800000,paused:true,verified:true,version:3});
  if(stage!=='prepare')seedPassages(day,date,entries,exits,end,'live',salt);
  const testOpen=opened-3600000;
  for(let i=0;i<12;i++)for(const direction of ['in','out'] as const) {
    const at=testOpen+60000+i*90000+(direction==='out'?30000:0),id='ledger:'+uuid(salt+10000+i*2+(direction==='in'?1:2));
    records.set(`events/${day}/counterRuns/test/operations/${id}`,{payload:{id,eventId:day,mode:'test',kind:'passage',source:'auto',at,rawAt:at,
      direction,person:'visitor',invalid:false,device:uuid(900001),clockWarning:'',clockUncertainty:20},receivedAt:Timestamp.fromMillis(at)});
  }
  return day;
}
function seed() {
  records.set('terminalInstallations/'+managerUid,{authUid:managerUid,approved:true,terminalId:'preview-control'});
  records.set('terminals/preview-control',{approved:true,managementApproved:true,role:'management',admin:true,name:'運営本部 · プレビュー端末'});
  records.set('terminalOwners/preview-control',{enabled:true,ownerUid:managerUid});
  records.set('counterEvents/'+seriesId,{name:'2026 文化祭',venue:'交通研究部 展示会場'});
  seedDay(seriesId,'2026-11-14',860,740,false,'open');
  seedDay(seriesId,'2026-11-13',0,0,false,'prepare',100000);
  const previous='20251115-0000-4000-8000-000000000001';
  records.set('counterEvents/'+previous,{name:'2025 文化祭',venue:'交通研究部 展示会場'});
  seedDay(previous,'2025-11-15',1210,1210,true,'finished',200000);
  seedDay(previous,'2025-11-16',1348,1348,true,'finished',300000);
  for(const role of ['in','out'] as const) {
    const uid='preview-'+role;
    const updatedAt=Timestamp.fromMillis(sampleStart-3600000);
    records.set(`events/${currentDay}/counterDevices/${uid}`,{
      name:role==='in'?'入口 · iPad 01':'出口 · iPad 02',device:uuid(role==='in'?900001:900002),role,status:'approved',
      requestedAt:updatedAt,updatedAt,lastSeen:Timestamp.now(),mode:'live',camera:true,ai:true,profile:'baseline',pending:0,
      version:'16',configVersion:3,alert:'none',lux:{fps:29,inferenceMs:32,activity:null},
    });
    records.set(`events/${currentDay}/counterAssignments/${role}`,{uid,updatedAt});
  }
  const issuedAt=Timestamp.now();
  // The spare tablet is pending, so the two approved live roles remain unique.
  records.set(`events/${currentDay}/counterDevices/preview-spare`,{
    name:'予備端末 · iPad 03',device:uuid(900003),role:'in',status:'pending',requestedAt:issuedAt,pairingIssuedAt:issuedAt,
    lastSeen:issuedAt,camera:false,ai:false,mode:'test',pending:0,version:'16',configVersion:3,
  });
  records.set(`events/${currentDay}/counterPairCodes/${pairedCode}`,{uid:'preview-spare',device:uuid(900003),issuedAt,usedAt:null});
}
seed();

export function fixtureReport() {
  const prefix=`events/${currentDay}/counterRuns/live/operations/`;
  const rows=[...records].filter(([path])=>path.startsWith(prefix)).map(([,value])=>({...value.payload,synced:true}));
  return analyze(rows,{eventId:currentDay,mode:'live',opened:localDate('2026-11-14','09:00'),closed:null,now:previewNow()});
}
export function startFixtureHeartbeat() {
  return setInterval(()=>{
    for(const [path,value] of records) if(path.includes('/counterDevices/')&&value.status==='approved') {
      records.set(path,{...value,lastSeen:Timestamp.now()});
    }
    notify();
  },20000);
}

