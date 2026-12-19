import { describe, expect, test } from "bun:test";

import {
  createParticleStateController,
  DEFAULT_PARTICLE_STATE_SIGNALS,
} from "./stateController";

describe("createParticleStateController", () => {
  test("defaults to an idle snapshot with default signals", () => {
    const controller = createParticleStateController();
    const snapshot = controller.getSnapshot();

    expect(snapshot.state).toBe("idle");
    expect(snapshot.prototypeState).toBeNull();
    expect(snapshot.signals).toEqual(DEFAULT_PARTICLE_STATE_SIGNALS);
  });

  test("merges initialSignals over defaults and applies initialPrototypeState", () => {
    const controller = createParticleStateController(
      { draft: "hello", inputFocused: true },
      "thinking",
    );
    const snapshot = controller.getSnapshot();

    expect(snapshot.signals).toEqual({
      ...DEFAULT_PARTICLE_STATE_SIGNALS,
      draft: "hello",
      inputFocused: true,
    });
    expect(snapshot.prototypeState).toBe("thinking");
    expect(snapshot.state).toBe("thinking");
  });

  test("derives listening from focused non-empty draft", () => {
    const controller = createParticleStateController();
    controller.updateSignals({ inputFocused: true, draft: "hi" });

    expect(controller.getSnapshot().state).toBe("listening");
  });

  test("derives listening from focused recent keystroke", () => {
    const controller = createParticleStateController();
    controller.updateSignals({ inputFocused: true, hasRecentKeystroke: true });

    expect(controller.getSnapshot().state).toBe("listening");
  });

  test("derives listening from voice listening", () => {
    const controller = createParticleStateController();
    controller.updateSignals({ voiceListening: true });

    expect(controller.getSnapshot().state).toBe("listening");
  });

  test("derives thinking from an active turn", () => {
    const controller = createParticleStateController();
    controller.updateSignals({ turnActive: true });

    expect(controller.getSnapshot().state).toBe("thinking");
  });

  test("listening takes precedence over an active turn", () => {
    const controller = createParticleStateController();
    controller.updateSignals({
      inputFocused: true,
      draft: "hello",
      turnActive: true,
    });

    expect(controller.getSnapshot().state).toBe("listening");
  });

  test("voice listening takes precedence over an active turn", () => {
    const controller = createParticleStateController();
    controller.updateSignals({ voiceListening: true, turnActive: true });

    expect(controller.getSnapshot().state).toBe("listening");
  });

  test("prototype state forces idle, listening, and thinking over active signals", () => {
    const controller = createParticleStateController({
      inputFocused: true,
      draft: "hello",
      voiceListening: true,
      turnActive: true,
    });

    controller.setPrototypeState("idle");
    expect(controller.getSnapshot().state).toBe("idle");

    controller.setPrototypeState("listening");
    expect(controller.getSnapshot().state).toBe("listening");

    controller.setPrototypeState("thinking");
    expect(controller.getSnapshot().state).toBe("thinking");
  });

  test("clearing prototype state returns to derived state", () => {
    const controller = createParticleStateController({ turnActive: true });
    controller.setPrototypeState("listening");
    expect(controller.getSnapshot().state).toBe("listening");

    controller.setPrototypeState(null);
    expect(controller.getSnapshot().prototypeState).toBeNull();
    expect(controller.getSnapshot().state).toBe("thinking");
  });

  test("keeps the same snapshot reference on no-op updates", () => {
    const controller = createParticleStateController();
    const initial = controller.getSnapshot();

    controller.updateSignals({});
    controller.updateSignals({ draft: "" });
    controller.updateSignals({ voiceListening: false });
    controller.setPrototypeState(null);

    expect(controller.getSnapshot()).toBe(initial);
  });

  test("replaces the snapshot and notifies even when resolved state is unchanged", () => {
    const controller = createParticleStateController();
    const initial = controller.getSnapshot();
    let notifications = 0;
    controller.subscribe(() => {
      notifications += 1;
    });

    controller.updateSignals({ draft: "changed" });

    expect(controller.getSnapshot().state).toBe("idle");
    expect(controller.getSnapshot()).not.toBe(initial);
    expect(notifications).toBe(1);
  });

  test("notifies listeners on signal and prototype changes and supports idempotent unsubscribe", () => {
    const controller = createParticleStateController();
    let notifications = 0;
    const unsubscribe = controller.subscribe(() => {
      notifications += 1;
    });

    controller.updateSignals({ turnActive: true });
    controller.setPrototypeState("idle");
    expect(notifications).toBe(2);

    unsubscribe();
    controller.updateSignals({ turnActive: false });
    expect(notifications).toBe(2);

    // A second unsubscribe is a no-op and leaves the listener unsubscribed.
    expect(() => unsubscribe()).not.toThrow();
    controller.updateSignals({ turnActive: true });
    expect(notifications).toBe(2);
  });

  test("notifies listeners added before notification even when one unsubscribes mid-run", () => {
    const controller = createParticleStateController();
    const calls: string[] = [];
    let unsubscribeSecond: () => void = () => {};

    controller.subscribe(() => {
      calls.push("first");
      unsubscribeSecond();
    });
    unsubscribeSecond = controller.subscribe(() => {
      calls.push("second");
    });

    controller.updateSignals({ draft: "x" });

    expect(calls).toEqual(["first", "second"]);

    controller.updateSignals({ draft: "y" });
    expect(calls).toEqual(["first", "second", "first"]);
  });
});
