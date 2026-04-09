import React, { useMemo, useState } from "react";
import { AlertTriangle, CloudRain, Plus, Trash2, Clock3 } from "lucide-react";

const DAY_START = 6.5;
const LUNCH_START = 12;
const LUNCH_END = 12.5;
const MAX_ACTUAL_WORK = 7;
const MAX_PAID_HOURS = 8;
const MAX_END = 16.5;
const AUTO_GO_HOME_RAIN_START = 14;
const AUTO_GO_HOME_RAIN_NOT_STOPPED_AFTER = 15;

function parseTime(str) {
  if (!str) return null;
  const [h, m] = str.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h + m / 60;
}

function formatTime(value) {
  if (value == null) return "—";
  const hour24 = Math.floor(value);
  const minutes = Math.round((value - hour24) * 60);
  const normalizedMinutes = minutes === 60 ? 0 : minutes;
  const normalizedHour = minutes === 60 ? hour24 + 1 : hour24;
  const suffix = normalizedHour >= 12 ? "PM" : "AM";
  const hour12 = normalizedHour % 12 === 0 ? 12 : normalizedHour % 12;
  return `${hour12}:${String(normalizedMinutes).padStart(2, "0")} ${suffix}`;
}

function overlap(a1, a2, b1, b2) {
  return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
}

function mergeBlocks(blocks) {
  const valid = blocks
    .map((b) => ({ start: parseTime(b.start), stop: parseTime(b.stop) }))
    .filter((b) => b.start != null && b.stop != null && b.stop > b.start)
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const block of valid) {
    if (!merged.length) {
      merged.push({ ...block });
      continue;
    }
    const last = merged[merged.length - 1];
    const gap = block.start - last.stop;
    if (gap < 2) last.stop = Math.max(last.stop, block.stop);
    else merged.push({ ...block });
  }
  return merged;
}

function workUntilTime(merged, endTime) {
  let actualWorked = 0;
  let lunchTaken = false;
  let current = DAY_START;

  for (const block of merged) {
    if (current >= endTime) break;
    if (block.start > current) {
      const segmentEnd = Math.min(block.start, endTime);
      if (segmentEnd > current) {
        let segmentWork = segmentEnd - current;
        const lunchOverlap = overlap(current, segmentEnd, LUNCH_START, LUNCH_END);
        if (lunchOverlap > 0 && !lunchTaken) {
          segmentWork -= lunchOverlap;
          lunchTaken = true;
        }
        actualWorked += Math.max(0, segmentWork);
      }
    }
    if (block.start >= endTime) break;
    current = Math.max(current, Math.min(block.stop, endTime));
  }

  if (current < endTime) {
    let segmentWork = endTime - current;
    const lunchOverlap = overlap(current, endTime, LUNCH_START, LUNCH_END);
    if (lunchOverlap > 0 && !lunchTaken) {
      segmentWork -= lunchOverlap;
      lunchTaken = true;
    }
    actualWorked += Math.max(0, segmentWork);
  }

  return Number(Math.min(MAX_ACTUAL_WORK, actualWorked).toFixed(2));
}

function calculateResult(blocks, actualEndInput) {
  const merged = mergeBlocks(blocks);
  if (!merged.length) return { status: "idle", message: "Enter at least one valid rain block." };

  const lateStartBlock = merged.find((b) => b.start >= AUTO_GO_HOME_RAIN_START);
  if (lateStartBlock) {
    const goHomeAt = lateStartBlock.start;
    const actualWork = workUntilTime(merged, goHomeAt);
    return {
      status: "go_home",
      allowedEnd: null,
      actualEnd: goHomeAt,
      actualWork,
      paidHours: Number(Math.min(MAX_PAID_HOURS, actualWork + 1).toFixed(2)),
      reason: "Rain started at or after 2:00 PM. Auto GO HOME.",
      actualEndNote: "Actual work and paid hours were calculated up to the automatic GO HOME time.",
      merged,
    };
  }

  const stillRainingAfter3 = merged.find((b) => b.stop > AUTO_GO_HOME_RAIN_NOT_STOPPED_AFTER);
  if (stillRainingAfter3) {
    const goHomeAt = AUTO_GO_HOME_RAIN_NOT_STOPPED_AFTER;
    const actualWork = workUntilTime(merged, goHomeAt);
    return {
      status: "go_home",
      allowedEnd: null,
      actualEnd: goHomeAt,
      actualWork,
      paidHours: Number(Math.min(MAX_PAID_HOURS, actualWork + 1).toFixed(2)),
      reason: "Rain was still not stopped after 3:00 PM. Auto GO HOME.",
      actualEndNote: "Actual work and paid hours were calculated up to 3:00 PM.",
      merged,
    };
  }

  const longMergedRainBlock = merged.find((b) => b.stop - b.start >= 3);
  if (longMergedRainBlock) {
    const goHomeAt = longMergedRainBlock.start + 3;
    const actualWork = workUntilTime(merged, goHomeAt);
    return {
      status: "go_home",
      allowedEnd: null,
      actualEnd: goHomeAt,
      actualWork,
      paidHours: Number(Math.min(MAX_PAID_HOURS, actualWork + 1).toFixed(2)),
      reason: "A merged rain block reached 3 hours or more. Auto GO HOME.",
      actualEndNote: "Actual work and paid hours were calculated up to the 3-hour rain limit.",
      merged,
    };
  }

  const lastStop = merged[merged.length - 1].stop;
  const actualWorkedBeforeLastStop = workUntilTime(merged, lastStop);
  const remainingWork = Math.max(0, MAX_ACTUAL_WORK - actualWorkedBeforeLastStop);
  const lunchStillNeedsToBeTaken = lastStop < LUNCH_END && overlap(lastStop, MAX_END, LUNCH_START, LUNCH_END) > 0;
  let allowedEnd = lastStop + remainingWork + (lunchStillNeedsToBeTaken ? 0.5 : 0);
  if (allowedEnd > MAX_END) allowedEnd = MAX_END;

  if (allowedEnd <= lastStop) {
    const paidHours = Number(Math.min(MAX_PAID_HOURS, actualWorkedBeforeLastStop + 1).toFixed(2));
    return {
      status: "go_home",
      allowedEnd: null,
      actualEnd: lastStop,
      actualWork: actualWorkedBeforeLastStop,
      paidHours,
      reason: "No remaining allowed work time. GO HOME.",
      actualEndNote: "Actual work and paid hours were calculated up to the go home time.",
      merged,
    };
  }

  const actualEndParsed = parseTime(actualEndInput);
  let actualEnd = allowedEnd;
  let actualEndNote = "Using allowed end time because no actual end time was entered.";
  if (actualEndParsed != null) {
    actualEnd = Math.min(actualEndParsed, allowedEnd);
    actualEndNote = actualEndParsed > allowedEnd
      ? "Actual end time was later than allowed end time, so calculation used the allowed end time."
      : "Calculation uses the actual end time entered below.";
  }

  let actualWork = workUntilTime(merged, actualEnd);
  if (actualEnd === allowedEnd) {
    actualWork = Math.min(MAX_ACTUAL_WORK, actualWork);
  }
  const paidHours = Number(Math.min(MAX_PAID_HOURS, actualWork + 1).toFixed(2));

  return {
    status: "ok",
    allowedEnd,
    actualEnd,
    actualWork,
    paidHours,
    actualEndNote,
    reason: "Allowed end time is based on rain rules. Actual work hours and total paid hours use the actual end time entered below.",
    merged,
  };
}

function TimeInputRow({ label, value, onChange }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input" type="time" value={value} onChange={onChange} />
    </label>
  );
}

function StatCard({ label, value, dark = false }) {
  return (
    <div className={`stat-card ${dark ? "dark" : ""}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
    </div>
  );
}

export default function App() {
  const [blocks, setBlocks] = useState([
    { id: 1, start: "08:00", stop: "09:30" },
    { id: 2, start: "13:00", stop: "14:30" },
  ]);
  const [actualEndInput, setActualEndInput] = useState("16:30");

  const result = useMemo(() => calculateResult(blocks, actualEndInput), [blocks, actualEndInput]);

  function updateBlock(id, field, value) {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, [field]: value } : b)));
  }
  function addBlock() { setBlocks((prev) => [...prev, { id: Date.now(), start: "", stop: "" }]); }
  function removeBlock(id) { setBlocks((prev) => (prev.length === 1 ? prev : prev.filter((b) => b.id !== id))); }
  function resetExample() {
    setBlocks([{ id: 1, start: "08:00", stop: "09:30" }, { id: 2, start: "13:00", stop: "14:30" }]);
    setActualEndInput("16:30");
  }

  return (
    <div className="page">
      <div className="container">
        <div className="grid">
          <section className="panel">
            <div className="panel-header">
              <div className="title-row"><CloudRain size={26} /><h1>Rain Delay Calculator</h1></div>
              <p className="muted">Enter one or more rain blocks. The calculator returns the allowed end time, actual work hours, and total paid hours using your rain rules.</p>
            </div>

            <div className="stack">
              {blocks.map((block, index) => (
                <div className="block-card" key={block.id}>
                  <div className="block-header">Rain Block {index + 1}</div>
                  <div className="block-grid">
                    <TimeInputRow label="Start" value={block.start} onChange={(e) => updateBlock(block.id, "start", e.target.value)} />
                    <TimeInputRow label="Stop" value={block.stop} onChange={(e) => updateBlock(block.id, "stop", e.target.value)} />
                    <button className="btn btn-outline" onClick={() => removeBlock(block.id)}><Trash2 size={16} />Remove</button>
                  </div>
                </div>
              ))}

              <div className="note-box">
                <TimeInputRow label="Actual End Time (optional)" value={actualEndInput} onChange={(e) => setActualEndInput(e.target.value)} />
                <p className="muted small">Enter the real time the crew stopped working. Allowed end time is the latest allowed time. Actual work hours and paid hours use the actual end time entered here.</p>
              </div>

              <div className="actions">
                <button className="btn" onClick={addBlock}><Plus size={16} />Add Rain Block</button>
                <button className="btn btn-outline" onClick={resetExample}>Reset Example</button>
              </div>
            </div>
          </section>

          <section className="right-col">
            <div className="panel">
              <div className="panel-header">
                <div className="title-row"><Clock3 size={22} /><h2>Result</h2></div>
              </div>

              {result.status === "idle" && <div className="note-box">{result.message}</div>}

              {result.status === "ok" && (
                <div className="stack">
                  <div className="stats-two">
                    <StatCard label="Allowed End Time" value={formatTime(result.allowedEnd)} dark />
                    <StatCard label="Actual End Time Used" value={formatTime(result.actualEnd)} />
                  </div>
                  <div className="stats-three">
                    <StatCard label="Actual Work Hours" value={String(result.actualWork)} />
                    <StatCard label="Rain Compensation" value="1.0 hour" />
                    <StatCard label="Total Paid Hours" value={String(result.paidHours)} />
                  </div>
                  <div className="note-box">{result.actualEndNote}</div>
                </div>
              )}

              {result.status === "go_home" && (
                <div className="stack">
                  <div className="alert-box">
                    <div className="title-row"><AlertTriangle size={20} /><strong>GO HOME</strong></div>
                    <p>{result.reason}</p>
                  </div>
                  <div className="stats-three">
                    <StatCard label="Go Home Time Used" value={formatTime(result.actualEnd)} />
                    <StatCard label="Actual Work Hours" value={String(result.actualWork)} />
                    <StatCard label="Total Paid Hours" value={String(result.paidHours)} />
                  </div>
                  {result.actualEndNote && <div className="note-box">{result.actualEndNote}</div>}
                </div>
              )}

              {result.status !== "idle" && (
                <div className="note-box">
                  <div className="note-title">Notes</div>
                  <ul className="notes-list">
                    <li>Multiple rain blocks are supported.</li>
                    <li>Rain blocks with less than a 2-hour gap are treated as one merged rain block.</li>
                    <li>Any merged rain block of 3 hours or more = automatic GO HOME.</li>
                    <li>Rain starting at 2:00 PM or later = automatic GO HOME.</li>
                    <li>If rain is still not stopped after 3:00 PM = automatic GO HOME.</li>
                    <li>Total paid hours are capped at 8 unless overtime is pre-approved.</li>
                    <li>Allowed end time is the latest allowed time. Actual work and paid hours use the actual end time entered.</li>
                  </ul>
                </div>
              )}
            </div>

            <div className="panel">
              <div className="panel-header"><h2>Merged Rain Blocks Used for Calculation</h2></div>
              <div className="stack">
                {result.merged?.length ? (
                  result.merged.map((b, i) => (
                    <div className="merged-row" key={i}>
                      <span>Block {i + 1}</span>
                      <strong>{formatTime(b.start)} – {formatTime(b.stop)}</strong>
                    </div>
                  ))
                ) : <div className="muted">No valid rain blocks yet.</div>}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
