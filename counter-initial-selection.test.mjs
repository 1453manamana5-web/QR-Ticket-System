import {strict as assert} from "node:assert";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import ts from "typescript";

const input = readFileSync(new URL("./management-app/src/counterInitialSelection.ts",import.meta.url),"utf8");
const compiled = ts.transpileModule(input,{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
}}).outputText;
const target = {};
new Function("exports",compiled)(target);
const {initialCounterEvent} = target;
const now = Date.parse("2026-12-01T03:00:00Z");

function permutations(rows) {
  if (!rows.length) return [[]];
  return rows.flatMap((row,index) => permutations(rows.filter((_,i) => i !== index)).map(rest => [row,...rest]));
}

test("catalog arrival order cannot change today's native event selection",() => {
  const candidates = Object.freeze([
    Object.freeze({id:"legacy-today",date:"2026-12-01"}),
    Object.freeze({id:"native-today",date:"2026-12-01",native:true}),
    Object.freeze({id:"newer-preparation",date:"2026-12-10",native:true}),
    Object.freeze({id:"past",date:"2026-11-30"}),
  ]);
  assert.equal(initialCounterEvent(candidates,now),"native-today");
  for (const order of permutations(candidates)) {
    assert.equal(initialCounterEvent(order,now),"native-today");
  }
});

test("today changes at midnight in Japan even while UTC is still the previous day",() => {
  const candidates = [
    {id:"december-one",date:"2026-12-01",native:true},
    {id:"december-two",date:"2026-12-02",native:true},
  ];
  assert.equal(initialCounterEvent(candidates,Date.parse("2026-12-01T14:59:59.999Z")),"december-one");
  assert.equal(initialCounterEvent(candidates,Date.parse("2026-12-01T15:00:00.000Z")),"december-two");
});

test("without a day today the newest past event precedes future preparations",() => {
  const candidates = [
    {id:"tomorrow",date:"2026-12-02",native:true},
    {id:"older",date:"2025-11-30",native:true},
    {id:"recent",date:"2026-11-30"},
  ];
  assert.equal(initialCounterEvent(candidates,now),"recent");
});

test("a future-only catalog opens the earliest scheduled date",() => {
  const candidates = [
    {id:"last",date:"2027-01-01",native:true},
    {id:"first",date:"2026-12-02"},
    {id:"middle",date:"2026-12-10",native:true},
  ];
  assert.equal(initialCounterEvent(candidates,now),"first");
});

test("same-day ties prefer native events and then a stable ID",() => {
  const candidates = [
    {id:"a-legacy",date:"2026-12-01"},
    {id:"z-native",date:"2026-12-01",native:true},
    {id:"b-native",date:"2026-12-01",native:true},
  ];
  for (const order of permutations(candidates)) {
    assert.equal(initialCounterEvent(order,now),"b-native");
  }
});

test("a duplicate ID uses its native date instead of a conflicting legacy date",() => {
  const candidates = [
    {id:"shared",date:"2026-12-01"},
    {id:"shared",date:"2026-12-02",native:true},
    {id:"past",date:"2026-11-30"},
  ];
  for (const order of permutations(candidates)) {
    assert.equal(initialCounterEvent(order,now),"past");
  }
});

test("invalid formats and impossible calendar dates do not outrank a usable event",() => {
  const candidates = ["", "2026-12-1", "2026/12/01", "2026-12-01T00:00:00Z", "2026-02-29", "2026-11-31", "2026-13-01"]
    .map((date,index) => ({id:"invalid-" + index,date}));
  candidates.push({id:"valid",date:"2026-11-30"});
  assert.equal(initialCounterEvent(candidates,now),"valid");
  assert.equal(initialCounterEvent([
    {id:"february-28",date:"2024-02-28"},
    {id:"leap-day",date:"2024-02-29"},
  ],Date.parse("2024-03-01T03:00:00Z")),"leap-day");
});

test("same-origin duplicate dates resolve consistently without discarding a valid date",() => {
  const candidates = [
    {id:"shared",date:"unavailable"},
    {id:"shared",date:"2026-12-01"},
    {id:"shared",date:"2026-12-02"},
    {id:"past",date:"2026-11-30"},
  ];
  for (const order of permutations(candidates)) {
    assert.equal(initialCounterEvent(order,now),"shared");
  }
});

test("an undated catalog has a deterministic ID fallback and an empty catalog has none",() => {
  const candidates = [
    {id:"z-event",date:"未定",native:true},
    {id:"a-event",date:"2026-02-30"},
    {id:"m-event",date:""},
  ];
  for (const order of permutations(candidates)) {
    assert.equal(initialCounterEvent(order,now),"a-event");
  }
  assert.equal(initialCounterEvent([],now),"");
});
