// Optional QA behavior belongs to this isolated preview only. An omitted or
// unrecognized URL parameter preserves the ordinary sample and its behavior.
const requested=new URLSearchParams(typeof location==='undefined'?'':location.search).get('scenario');
export const previewScenario=requested==='save-error'||requested==='slow-save'||requested==='stale'?requested:'default';
export const previewScenarioInfo={
  default:null,
  'save-error':{name:'保存エラー',description:'手動の記録追加・修正を約0.7秒後に失敗させます。サンプル記録は変更されません。'},
  'slow-save':{name:'保存待ち',description:'手動の記録追加・修正を約1.8秒待ってから保存します。'},
  stale:{name:'取得失敗',description:'取得済みの記録を残し、約0.6秒後にデータ接続の失敗を再現します。記録の追加・修正はできません。'},
}[previewScenario];
