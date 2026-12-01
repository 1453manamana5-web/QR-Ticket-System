import {database,managerUid} from './firestore';
const auth={currentUser:{uid:managerUid}};
export const getFirebaseDb=()=>database;
export const ensureFirebaseAuth=async()=>auth;
export const getFirebaseUid=async()=>managerUid;
export const getKnownFirebaseUid=()=>managerUid;
export const getFirebaseApp=()=>({name:'design-preview-only'});

