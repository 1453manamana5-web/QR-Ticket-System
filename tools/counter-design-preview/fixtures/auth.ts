import {managerUid} from './firestore';
export function onAuthStateChanged(_auth:unknown,next:(user:{uid:string}|null)=>void) {
  let active=true;
  queueMicrotask(()=>{if(active)next({uid:managerUid});});
  return ()=>{active=false;};
}

