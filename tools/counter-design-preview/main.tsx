import {createRoot} from 'react-dom/client';
import {useEffect,useRef,useState} from 'react';
import {CounterManagerApp} from '../../management-app/src/CounterManagerApp';
import '../../management-app/src/counter-management.css';
import './preview.css';
import {installPreviewClock} from './fixtures/clock';
import {fixtureReport,managerUid,pairedCode,startFixtureHeartbeat} from './fixtures/firestore';
import {previewScenario,previewScenarioInfo} from './fixtures/scenario';

installPreviewClock();
// Only this isolated build resets a preview lock. Production sessions are not
// read or modified: the preview is hosted on its own origin.
try {sessionStorage.removeItem('counter-manager-lock');} catch { /* optional */ }
const initial=fixtureReport();
if(initial.entries!==860||initial.exits!==740||initial.occupancy!==120||initial.issues.length) {
  throw new Error('The design preview fixture did not pass ledger validation.');
}
startFixtureHeartbeat();

function resetPreview() {
  try {
    sessionStorage.removeItem('counter-manager-lock');
    sessionStorage.removeItem('counter-event-draft:'+managerUid);
    localStorage.removeItem('counter-lux-profile');
  } catch { /* The sample still resets when browser storage is restricted. */ }
  location.reload();
}

function PreviewLabel() {
  const [help,setHelp]=useState(false),[message,setMessage]=useState('');
  const [now,setNow]=useState(Date.now);
  const label=useRef<HTMLElement>(null);
  useEffect(()=>{
    const blocked=()=>setMessage('このプレビューでは、本番アプリへのリンクは開きません。');
    window.addEventListener('counter-preview-link',blocked);
    const timer=setInterval(()=>setNow(Date.now()),30000);
    const observer=new ResizeObserver(()=>document.documentElement.style.setProperty('--design-preview-height',(label.current?.offsetHeight??52)+'px'));
    if(label.current)observer.observe(label.current);
    return ()=>{window.removeEventListener('counter-preview-link',blocked);clearInterval(timer);observer.disconnect();};
  },[]);
  const clock=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(now);
  return <aside ref={label} className="design-preview-label" aria-label="デザインプレビューの説明">
    <div className="design-preview-bar">
      <strong>サンプルデータ</strong>
      <div className="design-preview-actions">
        <button onClick={()=>setHelp(!help)} aria-expanded={help} aria-controls="design-preview-help">説明</button>
        <button onClick={resetPreview} aria-label="サンプルデータとプレビューの設定をリセット">リセット</button>
      </div>
    </div>
    <div id="design-preview-help" className="design-preview-help" hidden={!help}>
      <p>デザイン確認用の画面です。本番データには接続していません。操作はこのプレビュー内だけに反映されます。</p>
      <p>サンプル時計：2026/{clock}（日本時間）。架空の文化祭のデータを表示しています。</p>
      <p>「リセット」で記録、未保存の下書き、Luxnoraの表示設定を初期状態に戻せます。</p>
      <p>予備端末の接続コード：<code>{pairedCode}</code></p>
      {previewScenarioInfo&&<p>確認シナリオ：{previewScenarioInfo.name}（<code>{previewScenario}</code>）。{previewScenarioInfo.description}</p>}
    </div>
    {message&&<p className="design-preview-message" role="status">{message}<button onClick={()=>setMessage('')} aria-label="通知を閉じる">閉じる</button></p>}
  </aside>;
}

document.addEventListener('click',event=>{
  const anchor=(event.target as Element|null)?.closest?.('a');
  if(!anchor||anchor.hasAttribute('download'))return;
  const href=anchor.getAttribute('href')??'';
  if(href.startsWith('#')||href.startsWith('blob:')||href.startsWith('data:'))return;
  event.preventDefault();
  window.dispatchEvent(new Event('counter-preview-link'));
},true);

createRoot(document.getElementById('preview-label')!).render(<PreviewLabel/>);
createRoot(document.getElementById('counter-root')!).render(<CounterManagerApp/>);

