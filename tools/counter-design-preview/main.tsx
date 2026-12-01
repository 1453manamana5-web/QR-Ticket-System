import {createRoot} from 'react-dom/client';
import {useEffect,useRef,useState} from 'react';
import {CounterManagerApp} from '../../management-app/src/CounterManagerApp';
import '../../management-app/src/counter-management.css';
import './preview.css';
import {installPreviewClock} from './fixtures/clock';
import {fixtureReport,managerUid,pairedCode,startFixtureHeartbeat} from './fixtures/firestore';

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
    const observer=new ResizeObserver(()=>document.documentElement.style.setProperty('--design-preview-height',(label.current?.offsetHeight??62)+'px'));
    if(label.current)observer.observe(label.current);
    return ()=>{window.removeEventListener('counter-preview-link',blocked);clearInterval(timer);observer.disconnect();};
  },[]);
  const clock=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(now);
  return <aside ref={label} className="design-preview-label" aria-label="デザインプレビューの説明">
    <div className="design-preview-bar">
      <div><strong>デザインプレビュー · サンプルデータ</strong><span>本番データには接続していません。</span><span>サンプル時計：2026/{clock}</span></div>
      <div className="design-preview-actions"><button onClick={()=>setHelp(!help)} aria-expanded={help}>試せる操作</button><button onClick={resetPreview}>初期状態に戻す</button></div>
    </div>
    {help&&<div className="design-preview-help">
      <p>2026年11月14日 13:42を起点とした架空の文化祭です。変更はこの画面内だけに反映され、再読み込みで初期化されます。</p>
      <p>画面切り替え、記録の追加・修正、新しいイベント、開催状態、比較、CSV・PNG・JSON出力、印刷、Luxnoraを試せます。端末への指示はサンプル内で完了します。</p>
      <p>予備端末の接続コード：<code>{pairedCode}</code>。入口・出口は各1台が使用中です。役割の解除条件も本番と同じ画面で確認できます。</p>
      <p>Luxnoraの「現在の滞在人数」「入口の状態」「来場者分析を開いて」などはサンプルから応答します。追加の意味解析モデルは読み込みません。</p>
    </div>}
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

