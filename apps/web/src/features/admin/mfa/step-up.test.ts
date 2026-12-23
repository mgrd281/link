import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mfaRefusal } from "./answers";
import { isSkipped, skipForNow } from "./skip";
import { askStepUp, backToGate, STEP_UP_CANCELLED, stepUpAsk, withStepUp } from "./step-up";

const live = vi.hoisted(() => ({ refreshLive: vi.fn(() => Promise.resolve(true)) }));
vi.mock("../live", () => ({ refreshLive: live.refreshLive, useLiveTeam: () => ({ status: "loading" }) }));

interface Answer { error: { message: string } | null }
const fine: Answer = { error: null };
const refused = (word: string): Answer => ({ error: { message: `linkyo:${word}` } });
const read = (answer: Answer) => mfaRefusal(answer.error);
/** An action that answers these, one after the other. */
const answering = (...answers: Answer[]) => {
  const run = vi.fn(() => Promise.resolve(answers[Math.min(run.mock.calls.length, answers.length) - 1] ?? fine));
  return run;
};

/** Stands for the dialog: answers every question with `passed`, and counts them. */
function dialog(passed: boolean) {
  const asked = vi.fn();
  const stop = stepUpAsk.subscribe(() => {
    if (!stepUpAsk.get()) return;
    asked();
    queueMicrotask(() => {
      stepUpAsk.answer(passed);
    });
  });
  return { asked, stop };
}

let stop: (() => void) | null = null;
beforeEach(() => {
  live.refreshLive.mockClear();
});
afterEach(() => {
  stop?.();
  stop = null;
});

describe("withStepUp", () => {
  it("runs once and asks nothing when nothing was refused", async () => {
    const host = dialog(true);
    stop = host.stop;
    const run = answering(fine);
    expect(await withStepUp(run, read)).toBe(fine);
    expect(run).toHaveBeenCalledTimes(1);
    expect(host.asked).not.toHaveBeenCalled();
    expect(live.refreshLive).not.toHaveBeenCalled();
  });

  it("leaves every other error to the caller", async () => {
    const host = dialog(true);
    stop = host.stop;
    const answer = refused("forbidden");
    expect(await withStepUp(answering(answer), read)).toBe(answer);
    expect(host.asked).not.toHaveBeenCalled();
  });

  it("asks for a code and runs once more", async () => {
    const host = dialog(true);
    stop = host.stop;
    const run = answering(refused("stepUpRequired"), fine);
    expect(await withStepUp(run, read)).toBe(fine);
    expect(run).toHaveBeenCalledTimes(2);
    expect(host.asked).toHaveBeenCalledTimes(1);
  });

  it("does nothing more when the member closes the dialog", async () => {
    const host = dialog(false);
    stop = host.stop;
    const run = answering(refused("stepUpRequired"), fine);
    expect(await withStepUp(run, read)).toBe(STEP_UP_CANCELLED);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("hands a second refusal to the caller, never asks in a loop", async () => {
    const host = dialog(true);
    stop = host.stop;
    const second = refused("stepUpRequired");
    const run = answering(refused("stepUpRequired"), second, fine);
    expect(await withStepUp(run, read)).toBe(second);
    expect(run).toHaveBeenCalledTimes(2);
    expect(host.asked).toHaveBeenCalledTimes(1);
  });

  it("goes back to the gate when the second step is missing at all", async () => {
    skipForNow("me");
    const host = dialog(true);
    stop = host.stop;
    const run = answering(refused("mfaRequired"), fine);
    expect(await withStepUp(run, read)).toBe(STEP_UP_CANCELLED);
    expect(run).toHaveBeenCalledTimes(1);
    expect(host.asked).not.toHaveBeenCalled();
    expect(live.refreshLive).toHaveBeenCalledTimes(1);
    // "Later" ends there: the gate must take over, also for a member who skipped it.
    expect(isSkipped("me")).toBe(false);
  });

  it("goes back to the gate when the second step was lost while the code was typed", async () => {
    const host = dialog(true);
    stop = host.stop;
    expect(await withStepUp(answering(refused("stepUpRequired"), refused("mfaRequired")), read)).toBe(STEP_UP_CANCELLED);
    expect(live.refreshLive).toHaveBeenCalledTimes(1);
  });

  it("passes a thrown error on", async () => {
    await expect(withStepUp(() => Promise.reject(new Error("offline")), read)).rejects.toThrow("offline");
  });
});

describe("askStepUp", () => {
  it("answers no when nothing on screen can ask (the gate took over)", async () => {
    expect(await askStepUp()).toBe(false);
  });

  it("asks once for two actions at the same time", async () => {
    const host = dialog(true);
    stop = host.stop;
    expect(await Promise.all([askStepUp(), askStepUp()])).toEqual([true, true]);
    expect(host.asked).toHaveBeenCalledTimes(1);
  });

  it("answers no when the dialog leaves the screen with the question open", async () => {
    const leave = stepUpAsk.subscribe(() => undefined);
    const asked = askStepUp();
    leave();
    expect(await asked).toBe(false);
    expect(stepUpAsk.get()).toBe(false);
  });
});

describe("a quiet question", () => {
  /** What the dialog would be told while its question stands open. */
  function listening() {
    const heard: boolean[] = [];
    stop = stepUpAsk.subscribe(() => {
      if (stepUpAsk.get()) heard.push(stepUpAsk.quiet());
    });
    return heard;
  }

  it("tells the dialog to leave its own word out", async () => {
    const heard = listening();
    const run = answering(refused("stepUpRequired"), fine);
    const asked = withStepUp(run, read, { quiet: true });
    await vi.waitFor(() => expect(stepUpAsk.get()).toBe(true));
    expect(heard).toEqual([true]);
    expect(stepUpAsk.quiet()).toBe(true);
    stepUpAsk.answer(false);
    expect(await asked).toBe(STEP_UP_CANCELLED);
    expect(stepUpAsk.quiet()).toBe(false);
  });

  it("is not what an action asks for by itself", async () => {
    const heard = listening();
    const asked = askStepUp();
    expect(heard).toEqual([false]);
    stepUpAsk.answer(true);
    expect(await asked).toBe(true);
  });

  it("is quiet only while everybody who shares it wants that", async () => {
    listening();
    for (const [first, second, quiet] of [
      [true, true, true],
      [true, false, false],
      [false, true, false],
    ] as const) {
      const asked = [askStepUp({ quiet: first }), askStepUp({ quiet: second })];
      expect(stepUpAsk.quiet(), `${String(first)} and ${String(second)}`).toBe(quiet);
      stepUpAsk.answer(false);
      expect(await Promise.all(asked)).toEqual([false, false]);
    }
  });
});

describe("backToGate", () => {
  it("reads the member once for several refused reads", async () => {
    await Promise.all([backToGate(), backToGate(), backToGate()]);
    expect(live.refreshLive).toHaveBeenCalledTimes(1);
    await backToGate();
    expect(live.refreshLive).toHaveBeenCalledTimes(2);
  });
});
