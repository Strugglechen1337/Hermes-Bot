import { describe, expect, it } from "vitest";
import type { HermesChatMessage } from "../../shared/types";
import {
  answerSoFar, carryUiKeys, completeAnswer, mergeLiveTail, partialAnswer, restoreLiveAnswer, sealSegment,
  settleStreamingAnswer, startAnswer, storedSubmissionIds,
} from "./liveTurn";
import { applyStreamDeltas } from "./streamDeltas";

const T = 1_800_000_000_000;
const sent = (id: string, content: string, ts = T): HermesChatMessage => ({
  id: `u-${id}`, role: "user", content, timestamp: ts, submission_ids: [id], sent_session: "s1",
});
const stored = (id: number, role: "user" | "assistant", content: string, sub?: string): HermesChatMessage => ({
  id, role, content, timestamp: T / 1000, ...(sub ? { submission_ids: [sub] } : {}),
});
const live = (content: string): HermesChatMessage => ({ id: "stream-1", ui_key: "stream-1", role: "assistant", content, streaming: true });
const texts = (list: HermesChatMessage[]) => list.map((m) => m.content);
const merge = (prev: HermesChatMessage[], fresh: HermesChatMessage[], streaming = false, now = T) =>
  mergeLiveTail(prev, fresh, { sessionId: "s1", streaming, now });

describe("a second message while the answer is still being written", () => {
  it("keeps the answer in one bubble above it and puts the next answer below", () => {
    let m: HermesChatMessage[] = [sent("a", "Erste")];
    m = startAnswer(m, "a", 1);
    m = applyStreamDeltas(m, { text: "Ant", reasoning: "" }, "a");
    m = [...m, sent("b", "Zweite"), sent("c", "Dritte")];
    m = applyStreamDeltas(m, { text: "wort", reasoning: "" }, "a");
    expect(texts(m)).toEqual(["Erste", "Antwort", "Zweite", "Dritte"]);
    m = completeAnswer(m, { text: "Antwort eins", submissionId: "a" });
    m = startAnswer(m, "b", 2);
    m = completeAnswer(m, { text: "Antwort zwei", submissionId: "b" });
    expect(texts(m)).toEqual(["Erste", "Antwort eins", "Zweite", "Antwort zwei", "Dritte"]);
    expect(m.some((x) => x.streaming)).toBe(false);
  });
});

describe("text before a tool", () => {
  it("gives every piece its own identity, even when missed events are applied all at once", () => {
    let m: HermesChatMessage[] = [sent("a", "?")];
    for (const piece of ["Eins", "Zwei", "Drei"]) {
      m = applyStreamDeltas(m, { text: piece, reasoning: "" }, "a", T);
      m = sealSegment(m, { text: piece, submissionId: "a" }, T);
    }
    m = applyStreamDeltas(m, { text: "Ende", reasoning: "" }, "a", T);
    m = completeAnswer(m, { text: "Ende", submissionId: "a" }, T);
    expect(texts(m)).toEqual(["?", "Eins", "Zwei", "Drei", "Ende"]);
    const keys = m.slice(1).map((x) => x.ui_key);
    expect(new Set(keys).size).toBe(4);
    const saved = [stored(1, "user", "?", "a"), ...["Eins", "Zwei", "Drei", "Ende"].map((t, i) => stored(2 + i, "assistant", t))];
    expect(carryUiKeys(m, merge(m, saved)).slice(1).map((x) => x.ui_key)).toEqual(keys);
  });

  it("becomes its own message instead of being glued to the next text", () => {
    let m: HermesChatMessage[] = applyStreamDeltas([sent("a", "?")], { text: "Ich schaue nach.", reasoning: "" }, "a");
    m = sealSegment(m, { text: "", submissionId: "a" });
    m = applyStreamDeltas(m, { text: "Gefunden", reasoning: "" }, "a");
    m = completeAnswer(m, { text: "Gefunden!", submissionId: "a" });
    expect(texts(m)).toEqual(["?", "Ich schaue nach.", "Gefunden!"]);
  });
  it("is shown once when it was not streamed, also if the turn ends with the same text", () => {
    let m = sealSegment([sent("a", "?")], { text: "Fertig.", submissionId: "a" });
    m = sealSegment(m, { text: "Fertig.", submissionId: "a" });
    expect(texts(completeAnswer(m, { text: "Fertig.", submissionId: "a" }))).toEqual(["?", "Fertig."]);
    expect(completeAnswer(m, { text: "Fertig.", error: "Limit", submissionId: "a" })).toHaveLength(3);
  });
});

describe("a refresh at the wrong moment", () => {
  const old = [stored(1, "user", "alt", "x"), stored(2, "assistant", "ok")];
  it("keeps a message that was just sent, until the stored version (same id) is there", () => {
    const prev = [...old, sent("a", "ok?")];
    expect(texts(merge(prev, old))).toEqual(["alt", "ok", "ok?"]);
    expect(texts(merge(prev, [...old, stored(3, "user", "ok?", "a")]))).toEqual(["alt", "ok", "ok?"]);
    // Two queued messages that Hermes joined into one.
    const joined = { ...stored(3, "user", "ok?\n\nund?"), submission_ids: ["a", "b"] };
    expect(merge([...prev, sent("b", "und?")], [...old, joined])).toHaveLength(3);
  });
  it("recognises it by its text when Hermes stores no id, but not an older identical one", () => {
    expect(merge([sent("a", "Ja")], [stored(3, "user", "Ja")])).toHaveLength(1);
    const before = { ...stored(1, "user", "Ja"), timestamp: T / 1000 - 3600 };
    expect(merge([before, sent("a", "Ja")], [before])).toHaveLength(2);
  });
  it("lets go after a minute, except while it is still on its way or an answer runs", () => {
    const prev = [...old, sent("a", "weg")];
    expect(merge(prev, old, false, T + 61_000)).toEqual(old);
    expect(merge(prev, old, true, T + 61_000)).toHaveLength(3);
    expect(mergeLiveTail(prev, old, { sessionId: "s1", streaming: false, sending: new Set(["a"]), now: T + 61_000 })).toHaveLength(3);
  });
  it("never moves a message into another chat", () => {
    expect(mergeLiveTail([sent("a", "privat")], old, { sessionId: "s2", streaming: true, now: T })).toEqual(old);
  });
  it("keeps the running answer in order and never shows a saved part twice", () => {
    const q = sent("a", "Frage");
    expect(texts(merge([...old, q, live("Ja, ge")], old, true))).toEqual(["alt", "ok", "Frage", "Ja, ge"]);
    const saved = [...old, stored(3, "user", "Frage", "a")];
    expect(texts(merge([...old, q, live("Ja, ge")], saved, true))).toEqual(["alt", "ok", "Frage", "Ja, ge"]);
    expect(texts(merge([...old, q, live("Ja, ge")], [...saved, stored(4, "assistant", "Ja, gern")], true))).toEqual(["alt", "ok", "Frage", "Ja, gern"]);
    expect(texts(merge([...old, q, live("Ja, ge")], [...saved, stored(4, "assistant", "Ja,")], true))).toEqual(["alt", "ok", "Frage", "Ja, ge"]);
  });
  it("keeps the waiting dots until the first word is there", () => {
    const saved = [...old, stored(3, "user", "Frage", "a")];
    expect(texts(merge([...old, sent("a", "Frage"), live("")], saved, true))).toEqual(["alt", "ok", "Frage", ""]);
    expect(texts(merge([...old, sent("a", "Frage"), live("")], [...saved, stored(4, "assistant", "Ja")], true))).toEqual(["alt", "ok", "Frage", "Ja"]);
  });
  it("does not mistake the previous answer for the running one while the question is unsaved", () => {
    expect(texts(merge([...old, sent("a", "Und?"), live("ok, mache ich")], old, true))).toEqual(["alt", "ok", "Und?", "ok, mache ich"]);
  });
  it("keeps finished text of the running turn until it is stored", () => {
    const prev = sealSegment([...old, sent("a", "Los"), live("Ich suche.")], { text: "" });
    const saved = [...old, stored(3, "user", "Los", "a")];
    expect(texts(merge(prev, saved, true))).toEqual(["alt", "ok", "Los", "Ich suche."]);
    expect(texts(merge(prev, [...saved, stored(4, "assistant", "Ich suche.")], true))).toEqual(["alt", "ok", "Los", "Ich suche."]);
  });
});

describe("an answer that finished while a refresh was under way", () => {
  const asked = [stored(3, "user", "Los", "a")];
  const finished = (text = "Fertig!") => completeAnswer([sent("a", "Los"), live("Fer")], { text, submissionId: "a" }, T);
  it("stays until the stored version arrives, and is never shown next to it", () => {
    expect(texts(merge(finished(), asked, false, T + 500))).toEqual(["Los", "Fertig!"]);
    expect(texts(merge(finished(), [...asked, stored(4, "assistant", "Fertig!")], false, T + 500))).toEqual(["Los", "Fertig!"]);
    expect(texts(merge(finished(), [...asked, stored(4, "assistant", "**Fertig**")], false, T + 500))).toEqual(["Los", "**Fertig**"]);
    expect(texts(merge(finished(), asked, false, T + 21_000))).toEqual(["Los"]);
  });
  it("also when the bot said something before and the next message is already on its way", () => {
    let m = sealSegment([sent("a", "Los"), live("Moment.")], { text: "" }, T);
    m = completeAnswer(m, { text: "Fertig!", submissionId: "a" }, T);
    m = [...m, sent("b", "Danke")];
    const saved = [...asked, stored(4, "assistant", "Moment.")];
    expect(texts(merge(m, saved, true, T + 500))).toEqual(["Los", "Moment.", "Fertig!", "Danke"]);
  });
  it("does not turn up below a newer question", () => {
    expect(texts(merge(finished(), [...asked, stored(5, "user", "Neu", "z")], false, T + 500))).toEqual(["Los", "Neu"]);
  });
});

describe("opening a chat mid-answer", () => {
  const ev = (type: string, text: string | null, generation = 7) => ({ type, payload: { text }, execution_generation: generation });
  it("rebuilds the text written so far from the turn's events", () => {
    const events = [ev("message.delta", "alt", 6), ev("message.start", null), ev("message.delta", "Moment."), ev("message.interim", ""), ev("message.delta", "Das "), ev("message.delta", null), ev("message.delta", "ist")];
    expect(partialAnswer(events, 7)).toMatchObject({ text: "Das ist", done: false, tool: null, steps: 0 });
    expect(partialAnswer([...events, ev("message.complete", "Das ist es.")], 7)).toMatchObject({ text: "Das ist es.", done: true });
  });
  it("knows the tool in use and how many there were", () => {
    const tool = (type: string, name: string) => ({ type, execution_generation: 7, payload: { name, tool_name: name } });
    const used = [tool("tool.start", "web_search"), tool("tool.complete", "web_search"), tool("tool.start", "image_generate")];
    expect(partialAnswer([ev("message.start", null), ...used], 7)).toMatchObject({ tool: "image_generate", steps: 2 });
    expect(partialAnswer([ev("message.start", null), ...used, tool("tool.complete", "image_generate")], 7)).toMatchObject({ tool: null, steps: 2 });
    // The beginning of the turn is no longer known: better no number than a wrong one.
    expect(partialAnswer(used, 7)).toMatchObject({ tool: "image_generate", steps: 0 });
    expect(partialAnswer([ev("message.start", null), ev("status.update", "Fasse zusammen…")], 7).status).toBe("Fasse zusammen…");
  });
  it("shows only the part being written, not what is a stored message by now", () => {
    const rows = [stored(1, "user", "Wann ist mein Termin?"), stored(2, "assistant", "Ich schaue nach."), stored(3, "assistant", "Noch im Kalender.")];
    const glued = "Ich schaue nach.\n\nNoch im Kalender.Morgen um";
    const late = [ev("message.delta", "gen um")];
    const all = [ev("message.start", null), ev("message.delta", "Noch im Kalender."), ev("message.interim", "Noch im Kalender."), ev("message.delta", "Morgen um 9")];
    // The events are newer than the gateway's copy, as long as they know where the part began.
    expect(answerSoFar(partialAnswer(all, 7), glued, rows)).toBe("Morgen um 9");
    expect(answerSoFar(partialAnswer(late, 7), glued, rows)).toBe("Morgen um");
    expect(answerSoFar(null, glued, rows)).toBe("Morgen um");
    expect(answerSoFar(null, "Ich schaue nach.", rows.slice(0, 2))).toBe("");
    expect(answerSoFar(null, glued, rows.slice(0, 1))).toBe(glued);
    // An older gateway without its own copy: better the end of the answer than nothing.
    expect(answerSoFar(partialAnswer(late, 7), undefined, rows)).toBe("gen um");
    expect(answerSoFar(null, undefined, rows)).toBe("");
  });
  it("replaces what this device had of it", () => {
    expect(texts(restoreLiveAnswer([sent("a", "?"), live("Das")], "Das ist", "a"))).toEqual(["?", "Das ist"]);
    expect(texts(restoreLiveAnswer([], "Das ist"))).toEqual(["Das ist"]);
  });
});

it("keeps a bubble's identity when its stored version arrives", () => {
  const prev = [stored(1, "assistant", "Hallo"), { ...live("Hallo"), streaming: false }];
  const next = [stored(1, "assistant", "Hallo"), stored(2, "assistant", "Hallo")];
  const out = carryUiKeys(prev, next);
  expect(out.map((m) => m.ui_key)).toEqual([undefined, "stream-1"]);
  expect(carryUiKeys([stored(1, "user", "x")], next)).toBe(next);
});

it("reads the send ids from stored messages and settles leftovers", () => {
  expect(storedSubmissionIds('{"submission_id":"a","submission_ids":["a","b"]}')).toEqual(["a", "b"]);
  expect(storedSubmissionIds({ submission_id: "a" })).toEqual(["a"]);
  expect(storedSubmissionIds("kaputt")).toEqual([]);
  expect(settleStreamingAnswer([live("x")])[0].streaming).toBe(false);
  const done = [stored(1, "user", "x")];
  expect(settleStreamingAnswer(done)).toBe(done);
});
