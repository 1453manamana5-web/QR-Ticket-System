const NativeDate = globalThis.Date;
const start = performance.now();
export const sampleStart = NativeDate.parse('2026-11-14T13:42:00+09:00');
export const previewNow = () => Math.floor(sampleStart + performance.now() - start);

/** Keep sample records and the original app's freshness/forecast logic aligned. */
export function installPreviewClock() {
  function PreviewDate(this:unknown,...arguments_:unknown[]) {
    if (!new.target) return new NativeDate(previewNow()).toString();
    return Reflect.construct(NativeDate,arguments_.length ? arguments_ : [previewNow()],new.target);
  }
  Object.setPrototypeOf(PreviewDate,NativeDate);
  PreviewDate.prototype = NativeDate.prototype;
  Object.defineProperty(PreviewDate,'now',{value:previewNow});
  globalThis.Date = PreviewDate as unknown as DateConstructor;
}

