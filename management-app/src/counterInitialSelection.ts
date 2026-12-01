type Candidate = {id:string; date:string; native?:boolean};
type DatedCandidate = Candidate & {validDate:boolean};

const compareText = (a:string,b:string) => a < b ? -1 : a > b ? 1 : 0;

function isCalendarDate(value:string):boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(at) && new Date(at).toISOString().slice(0,10) === value;
}

// Native days own their date when the same ID is also in the legacy catalog.
// Malformed duplicate rows from one catalog still resolve independently of order.
function duplicateOrder(a:DatedCandidate,b:DatedCandidate):number {
  return Number(!!b.native) - Number(!!a.native)
    || Number(b.validDate) - Number(a.validDate)
    || compareText(a.date,b.date);
}

/** Select today in Japan, then the latest past day, then the earliest future day. */
export function initialCounterEvent(candidates:readonly Candidate[],now:number):string {
  const unique = new Map<string,DatedCandidate>();
  for (const candidate of candidates) {
    const next = {...candidate,validDate:isCalendarDate(candidate.date)};
    const prior = unique.get(next.id);
    if (!prior || duplicateOrder(next,prior) < 0) unique.set(next.id,next);
  }
  const dated = [...unique.values()].filter(candidate => candidate.validDate);
  // Undated legacy events remain reachable when no calendar dates are usable.
  if (!dated.length) return [...unique.keys()].sort(compareText)[0] ?? "";

  const today = new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0,10);
  dated.sort((a,b) => {
    if (a.date !== b.date) {
      const aPast = a.date <= today, bPast = b.date <= today;
      if (aPast !== bPast) return aPast ? -1 : 1;
      return aPast ? compareText(b.date,a.date) : compareText(a.date,b.date);
    }
    return Number(!!b.native) - Number(!!a.native) || compareText(a.id,b.id);
  });
  return dated[0].id;
}
