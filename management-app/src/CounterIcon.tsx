export type CounterIconName = "home" | "analysis" | "stations" | "records" | "event" | "settings" | "people" | "entry" | "exit" | "clock" | "peak" | "download" | "lock" | "check" | "plus" | "menu";

const paths: Record<CounterIconName, string> = {
  home: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  analysis: "M4 3v17h17 M8 15l4-5 4 3 5-7",
  stations: "M4 3h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M8 21h8 M12 17v4 M7 7h10 M7 11h5",
  records: "M8 4h12v17H4V4h4 M8 2h8v4H8z M8 10h8 M8 14h8 M8 18h5",
  event: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M7 2v6 M17 2v6 M3 11h18 M7 15h3 M14 15h3",
  settings: "M4 7h6 M14 7h6 M4 17h10 M18 17h2 M10 4v6 M14 14v6",
  people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z M17 3a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-3.87",
  entry: "M14 3h6v18h-6 M3 12h12 M10 7l5 5-5 5",
  exit: "M10 3H4v18h6 M9 12h12 M16 7l5 5-5 5",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z M12 7v5l3 2",
  peak: "M3 19l6-9 4 5 4-10 4 14 M15 5h2v3",
  download: "M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5",
  lock: "M6 10h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z M8 10V6a4 4 0 0 1 8 0v4 M12 14v3",
  check: "M5 12l4 4L19 6",
  plus: "M12 5v14 M5 12h14",
  menu: "M4 6h16 M4 12h16 M4 18h16",
};

export function CounterIcon({name, size = 20}: {name: CounterIconName; size?: number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={paths[name]}/></svg>;
}
