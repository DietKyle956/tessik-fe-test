import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import type {
  AppPageHandle,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
} from "../lib/types";

// Mirrors desktop/ui/src/particles/geometry.ts.
const EXPECTED_PARTICLE_COUNT = 27000;
const SPHERE_RADIUS = 1.8;

// Dense volume samples radius uniformly by volume: E[cbrt(U)] = 3 / 4.
const DENSE_MEAN_RADIUS = 0.75 * SPHERE_RADIUS;
// Mirrors IDLE_MAX_RADIUS_FACTOR and THINKING_MAX_RADIUS_FACTOR.
const IDLE_MAX_RADIUS = 1.3 * SPHERE_RADIUS;
const THINKING_MAX_RADIUS = 1.04 * SPHERE_RADIUS;

const TYPED_TEXT = "Verify particle motion";
const REDUCED_TEXT = "Reduced motion check";

const PROBE_SCRIPT = `
(() => {
  if (window.top !== window) {
    return;
  }
  if (window.__tessikWebglProbe) {
    return;
  }

  const ARRAY_BUFFER = 0x8892;
  const probe = {
    uploads: 0,
    positions: null,
    positionsAt: 0,
    colors: null,
    colorsAt: 0,
    drawCalls: 0,
    previousPositions: null,
    previousColors: null,
  };
  window.__tessikWebglProbe = probe;

  function sampleMaxAbs(data) {
    let max = 0;
    const directLimit = Math.min(data.length, 24);
    for (let i = 0; i < directLimit; i += 1) {
      const value = data[i];
      const abs = value < 0 ? -value : value;
      if (abs > max) {
        max = abs;
        if (max > 1.05) {
          return max;
        }
      }
    }
    for (let i = directLimit; i < data.length; i += 17) {
      const value = data[i];
      const abs = value < 0 ? -value : value;
      if (abs > max) {
        max = abs;
        if (max > 1.05) {
          return max;
        }
      }
    }
    return max;
  }

  function capture(data, destOffsetElements, srcOffset, length) {
    if (!(data instanceof Float32Array) || data.length < 3) {
      return;
    }
    const start = typeof srcOffset === "number" ? srcOffset : 0;
    const count =
      typeof length === "number" ? length : data.length - start;
    if (count <= 0 || start < 0 || start + count > data.length) {
      return;
    }
    const view =
      start === 0 && count === data.length
        ? data
        : data.subarray(start, start + count);
    if (view.length < 3) {
      return;
    }
    const isPositions = sampleMaxAbs(view) > 1.05;
    const dest =
      typeof destOffsetElements === "number" ? destOffsetElements : 0;
    if (isPositions) {
      if (probe.positions === null) {
        if (dest !== 0) {
          return;
        }
        probe.positions = new Float32Array(view);
      } else if (dest + view.length <= probe.positions.length) {
        probe.positions.set(view, dest);
      } else if (view.length === probe.positions.length) {
        probe.positions.set(view);
      } else {
        return;
      }
      probe.uploads += 1;
      probe.positionsAt = performance.now();
    } else {
      if (probe.colors === null) {
        if (dest !== 0) {
          return;
        }
        probe.colors = new Float32Array(view);
      } else if (dest + view.length <= probe.colors.length) {
        probe.colors.set(view, dest);
      } else if (view.length === probe.colors.length) {
        probe.colors.set(view);
      } else {
        return;
      }
      probe.uploads += 1;
      probe.colorsAt = performance.now();
    }
  }

  function patchContext(proto) {
    if (!proto) {
      return;
    }
    const originalBufferData = proto.bufferData;
    if (typeof originalBufferData === "function") {
      proto.bufferData = function (
        target,
        dataOrSize,
        usage,
        srcOffset,
        length,
      ) {
        try {
          if (target === ARRAY_BUFFER && dataOrSize instanceof Float32Array) {
            const start = typeof srcOffset === "number" ? srcOffset : 0;
            const count =
              typeof length === "number"
                ? length
                : dataOrSize.length - start;
            capture(dataOrSize, 0, start, count);
          }
        } catch {}
        return originalBufferData.apply(this, arguments);
      };
    }

    const originalBufferSubData = proto.bufferSubData;
    if (typeof originalBufferSubData === "function") {
      proto.bufferSubData = function (
        target,
        dstByteOffset,
        srcData,
        srcOffset,
        length,
      ) {
        try {
          if (target === ARRAY_BUFFER && srcData instanceof Float32Array) {
            const start = typeof srcOffset === "number" ? srcOffset : 0;
            const count =
              typeof length === "number" ? length : srcData.length - start;
            const destElements =
              typeof dstByteOffset === "number"
                ? Math.floor(dstByteOffset / 4)
                : 0;
            capture(srcData, destElements, start, count);
          }
        } catch {}
        return originalBufferSubData.apply(this, arguments);
      };
    }

    const originalDrawArrays = proto.drawArrays;
    if (typeof originalDrawArrays === "function") {
      proto.drawArrays = function () {
        try {
          probe.drawCalls += 1;
        } catch {}
        return originalDrawArrays.apply(this, arguments);
      };
    }
  }

  if (typeof WebGL2RenderingContext !== "undefined") {
    patchContext(WebGL2RenderingContext.prototype);
  }
  if (typeof WebGLRenderingContext !== "undefined") {
    patchContext(WebGLRenderingContext.prototype);
  }

  window.__tessikParticleMetrics = function () {
    const positions = probe.positions;
    const colors = probe.colors;
    let count = 0;
    let meanRadius = 0;
    let stdRadius = 0;
    let minRadius = 0;
    let maxRadius = 0;
    let maxDisplacement = 0;
    let positionChanged = false;

    if (positions !== null && positions.length >= 3) {
      count = Math.floor(positions.length / 3);
      let sum = 0;
      let sumSquares = 0;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < count; i += 1) {
        const base = i * 3;
        const x = positions[base];
        const y = positions[base + 1];
        const z = positions[base + 2];
        const radius = Math.sqrt(x * x + y * y + z * z);
        sum += radius;
        sumSquares += radius * radius;
        if (radius < min) {
          min = radius;
        }
        if (radius > max) {
          max = radius;
        }
      }
      meanRadius = count > 0 ? sum / count : 0;
      const variance =
        count > 0 ? sumSquares / count - meanRadius * meanRadius : 0;
      stdRadius = variance > 0 ? Math.sqrt(variance) : 0;
      minRadius = min === Infinity ? 0 : min;
      maxRadius = max === -Infinity ? 0 : max;

      const previous = probe.previousPositions;
      if (previous !== null && previous.length === positions.length) {
        for (let i = 0; i < positions.length; i += 1) {
          const diff = Math.abs(positions[i] - previous[i]);
          if (diff > maxDisplacement) {
            maxDisplacement = diff;
          }
        }
        positionChanged = maxDisplacement > 1e-6;
      }
      probe.previousPositions = new Float32Array(positions);
    }

    let meanR = 0;
    let meanG = 0;
    let meanB = 0;
    let colorMaxDisplacement = 0;
    let colorChanged = false;

    if (colors !== null && colors.length >= 3) {
      const colorCount = Math.floor(colors.length / 3);
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      for (let i = 0; i < colorCount; i += 1) {
        const base = i * 3;
        sumR += colors[base];
        sumG += colors[base + 1];
        sumB += colors[base + 2];
      }
      meanR = colorCount > 0 ? sumR / colorCount : 0;
      meanG = colorCount > 0 ? sumG / colorCount : 0;
      meanB = colorCount > 0 ? sumB / colorCount : 0;

      const previous = probe.previousColors;
      if (previous !== null && previous.length === colors.length) {
        for (let i = 0; i < colors.length; i += 1) {
          const diff = Math.abs(colors[i] - previous[i]);
          if (diff > colorMaxDisplacement) {
            colorMaxDisplacement = diff;
          }
        }
        colorChanged = colorMaxDisplacement > 1e-6;
      }
      probe.previousColors = new Float32Array(colors);
    }

    return {
      count,
      meanRadius,
      stdRadius,
      minRadius,
      maxRadius,
      meanR,
      meanG,
      meanB,
      positionChanged,
      colorChanged,
      maxDisplacement,
      colorMaxDisplacement,
      positionsAt: probe.positionsAt,
      colorsAt: probe.colorsAt,
      drawCalls: probe.drawCalls,
      uploads: probe.uploads,
      hasPositions: positions !== null,
      hasColors: colors !== null,
    };
  };
})();
`;

interface ParticleMetrics {
  count: number;
  meanRadius: number;
  stdRadius: number;
  minRadius: number;
  maxRadius: number;
  meanR: number;
  meanG: number;
  meanB: number;
  positionChanged: boolean;
  colorChanged: boolean;
  maxDisplacement: number;
  colorMaxDisplacement: number;
  positionsAt: number;
  colorsAt: number;
  drawCalls: number;
  uploads: number;
  hasPositions: boolean;
  hasColors: boolean;
}

interface CanvasInfo {
  width: number;
  height: number;
  clientWidth: number;
  clientHeight: number;
}

function sleep(milliseconds: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, milliseconds);
  return promise;
}

async function poll<T>(
  probe: () => Promise<T | null | undefined | false>,
  timeoutMs: number,
  intervalMs: number,
): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value !== null && value !== undefined && value !== false) {
      return value;
    }
    if (Date.now() >= deadline) {
      return null;
    }
    await sleep(intervalMs);
  }
}

async function readMetrics(page: Page): Promise<ParticleMetrics | null> {
  const value = await page.evaluate(() => {
    const metricsWindow = window as unknown as {
      __tessikParticleMetrics?: () => unknown;
    };
    const computeMetrics = metricsWindow.__tessikParticleMetrics;
    if (typeof computeMetrics !== "function") {
      return null;
    }
    return computeMetrics.call(metricsWindow);
  });
  if (value === null || typeof value !== "object") {
    return null;
  }
  return value as ParticleMetrics;
}

async function readParticleState(page: Page): Promise<string | null> {
  return await page.evaluate(() => {
    const stage = document.querySelector("[data-particle-state]");
    return stage === null ? null : stage.getAttribute("data-particle-state");
  });
}

async function readCanvasInfo(page: Page): Promise<CanvasInfo | null> {
  return await page.evaluate(() => {
    const canvas = document.querySelector(".particle-stage canvas");
    if (!(canvas instanceof HTMLCanvasElement)) {
      return null;
    }
    return {
      width: canvas.width,
      height: canvas.height,
      clientWidth: canvas.clientWidth,
      clientHeight: canvas.clientHeight,
    };
  });
}

async function waitForParticleState(
  page: Page,
  expected: string,
  timeoutMs = 4000,
): Promise<boolean> {
  const result = await poll(
    async () => {
      const state = await readParticleState(page);
      return state === expected ? expected : null;
    },
    timeoutMs,
    25,
  );
  return result !== null;
}

async function waitForProbeReady(
  page: Page,
  timeoutMs = 8000,
): Promise<ParticleMetrics | null> {
  return await poll(
    async () => {
      const metrics = await readMetrics(page);
      if (
        metrics !== null &&
        metrics.hasPositions &&
        metrics.hasColors &&
        metrics.count > 0 &&
        metrics.drawCalls > 0 &&
        metrics.uploads > 0
      ) {
        return metrics;
      }
      return null;
    },
    timeoutMs,
    50,
  );
}

async function waitForSteadyPositions(
  page: Page,
  timeoutMs = 3000,
): Promise<ParticleMetrics | null> {
  let previous = await readMetrics(page);
  if (previous === null) {
    return null;
  }
  let quietIntervals = 0;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(200);
    const current = await readMetrics(page);
    if (current === null) {
      return null;
    }
    if (current.hasPositions && current.maxDisplacement < 1e-6) {
      quietIntervals += 1;
      if (quietIntervals >= 2) {
        return current;
      }
    } else {
      quietIntervals = 0;
    }
    previous = current;
  }
  return previous;
}

async function waitForDenseMeanRadius(
  page: Page,
  timeoutMs = 3500,
): Promise<ParticleMetrics | null> {
  return await poll(
    async () => {
      const metrics = await readMetrics(page);
      if (
        metrics !== null &&
        metrics.hasPositions &&
        Math.abs(metrics.meanRadius - DENSE_MEAN_RADIUS) < 0.05 &&
        metrics.maxRadius <= SPHERE_RADIUS * 1.05
      ) {
        return metrics;
      }
      return null;
    },
    timeoutMs,
    100,
  );
}

function colorRangeAcross(samples: readonly ParticleMetrics[]): number {
  if (samples.length < 2) {
    return 0;
  }
  let minR = Infinity;
  let maxR = -Infinity;
  let minG = Infinity;
  let maxG = -Infinity;
  let minB = Infinity;
  let maxB = -Infinity;
  for (const sample of samples) {
    minR = Math.min(minR, sample.meanR);
    maxR = Math.max(maxR, sample.meanR);
    minG = Math.min(minG, sample.meanG);
    maxG = Math.max(maxG, sample.meanG);
    minB = Math.min(minB, sample.meanB);
    maxB = Math.max(maxB, sample.meanB);
  }
  return Math.max(maxR - minR, maxG - minG, maxB - minB);
}

function maxChannelDelta(
  first: ParticleMetrics,
  second: ParticleMetrics,
): number {
  return Math.max(
    Math.abs(first.meanR - second.meanR),
    Math.abs(first.meanG - second.meanG),
    Math.abs(first.meanB - second.meanB),
  );
}

function maxSampleDisplacement(samples: readonly ParticleMetrics[]): number {
  let max = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const sample = samples[i];
    if (sample !== undefined && sample.maxDisplacement > max) {
      max = sample.maxDisplacement;
    }
  }
  return max;
}

function maxSampleColorDisplacement(
  samples: readonly ParticleMetrics[],
): number {
  let max = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const sample = samples[i];
    if (sample !== undefined && sample.colorMaxDisplacement > max) {
      max = sample.colorMaxDisplacement;
    }
  }
  return max;
}

function isKnownSandboxNoise(error: string): boolean {
  return (
    /SecurityError/i.test(error) &&
    /(sandbox|srcdoc|cross-origin frame|Blocked a frame with origin|window\.frames|contentWindow)/i.test(
      error,
    )
  );
}

function formatErrors(errors: readonly string[]): string {
  const joined = errors.join(" | ");
  return joined.length > 800 ? `${joined.slice(0, 800)}...` : joined;
}

function checkHandleErrors(
  checker: Checker,
  label: string,
  handle: AppPageHandle,
): void {
  const pageErrors = handle.pageErrors.filter(
    (error) => !isKnownSandboxNoise(error),
  );
  const consoleErrors = handle.consoleErrors.filter(
    (error) => !isKnownSandboxNoise(error),
  );
  checker.check(
    `${label}: no page errors`,
    pageErrors.length === 0,
    formatErrors(handle.pageErrors),
  );
  checker.check(
    `${label}: no console errors`,
    consoleErrors.length === 0,
    formatErrors(handle.consoleErrors),
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function closeHandle(handle: AppPageHandle): Promise<void> {
  try {
    await handle.close();
  } catch {
    // Closing is best-effort after checks are recorded.
  }
}

async function runMainFlow(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  let handle: AppPageHandle | null = null;
  try {
    handle = await context.openApp({ initScript: PROBE_SCRIPT });
    const activeHandle = handle;
    const page = activeHandle.page;

    const initialState = await readParticleState(page);
    checker.check(
      "idle: stage reports idle state after live boot",
      initialState === "idle",
      `state=${String(initialState)}`,
    );

    const probeStart = await waitForProbeReady(page);
    checker.check(
      "idle: WebGL probe captured position and color uploads",
      probeStart !== null,
      "timed out waiting for particle buffer uploads and draw calls",
    );
    if (probeStart === null) {
      return;
    }

    await sleep(700);
    const idleEnd = await readMetrics(page);
    checker.check(
      "idle: metrics sampled after ~700ms",
      idleEnd !== null,
      "metrics helper returned null after idle wait",
    );
    if (idleEnd === null) {
      return;
    }

    const canvasInfo = await readCanvasInfo(page);
    checker.check(
      "idle: WebGL canvas exists and has drawn",
      canvasInfo !== null &&
        canvasInfo.width > 0 &&
        canvasInfo.height > 0 &&
        idleEnd.drawCalls > 0,
      canvasInfo === null
        ? "canvas missing"
        : `canvas=${canvasInfo.width}x${canvasInfo.height} drawCalls=${idleEnd.drawCalls}`,
    );
    checker.check(
      "idle: particle count matches expected buffer size",
      idleEnd.count === EXPECTED_PARTICLE_COUNT &&
        idleEnd.hasPositions &&
        idleEnd.hasColors,
      `count=${idleEnd.count} hasPositions=${String(idleEnd.hasPositions)} hasColors=${String(idleEnd.hasColors)}`,
    );
    checker.check(
      "idle: positions drift over ~700ms",
      idleEnd.positionChanged && idleEnd.maxDisplacement > 0.002,
      `positionChanged=${String(idleEnd.positionChanged)} maxDisplacement=${idleEnd.maxDisplacement.toFixed(4)}`,
    );
    checker.check(
      "idle: mean radius expands above home sphere",
      idleEnd.meanRadius > SPHERE_RADIUS * 1.05,
      `meanRadius=${idleEnd.meanRadius.toFixed(4)} home=${SPHERE_RADIUS}`,
    );
    checker.check(
      "idle: expanded radius stays bounded",
      idleEnd.meanRadius < IDLE_MAX_RADIUS &&
        idleEnd.maxRadius <= IDLE_MAX_RADIUS + 0.02,
      `meanRadius=${idleEnd.meanRadius.toFixed(4)} maxRadius=${idleEnd.maxRadius.toFixed(4)} bound=${IDLE_MAX_RADIUS.toFixed(4)}`,
    );
    checker.check(
      "idle: radial spread exceeds 0.01",
      idleEnd.stdRadius > 0.01,
      `stdRadius=${idleEnd.stdRadius.toFixed(4)}`,
    );
    checker.check(
      "idle: draw calls advance during animation",
      idleEnd.drawCalls > probeStart.drawCalls,
      `before=${probeStart.drawCalls} after=${idleEnd.drawCalls}`,
    );

    const composer = page.locator("[data-composer-input]");
    await composer.focus();
    await composer.fill(TYPED_TEXT);
    const listeningReached = await waitForParticleState(page, "listening");
    checker.check(
      "listening: stage reports listening state after typing",
      listeningReached,
      `state=${String(await readParticleState(page))}`,
    );

    const denseReached = await waitForDenseMeanRadius(page);
    checker.check(
      "listening: transition reaches dense volume geometry",
      denseReached !== null,
      denseReached === null
        ? "timed out waiting for listening dense radius"
        : `meanRadius=${denseReached.meanRadius.toFixed(4)}`,
    );
    await sleep(200);
    const listeningSteady = await waitForSteadyPositions(page);
    checker.check(
      "listening: steady positions sampled",
      listeningSteady !== null,
      "timed out waiting for listening positions to settle",
    );
    if (listeningSteady === null) {
      return;
    }

    checker.check(
      "listening: dense mean radius near volumetric center",
      Math.abs(listeningSteady.meanRadius - DENSE_MEAN_RADIUS) < 0.12,
      `meanRadius=${listeningSteady.meanRadius.toFixed(4)} expected=${DENSE_MEAN_RADIUS.toFixed(4)}`,
    );
    checker.check(
      "listening: dense outer radius stays inside home sphere",
      listeningSteady.maxRadius <= SPHERE_RADIUS * 1.05,
      `maxRadius=${listeningSteady.maxRadius.toFixed(4)} home=${SPHERE_RADIUS}`,
    );
    checker.check(
      "listening: dense volume has radial spread",
      listeningSteady.stdRadius > 0.1,
      `stdRadius=${listeningSteady.stdRadius.toFixed(4)}`,
    );
    checker.check(
      "transition: idle shell collapses into dense listening volume",
      listeningSteady.meanRadius < idleEnd.meanRadius - 0.2,
      `idleMean=${idleEnd.meanRadius.toFixed(4)} listeningMean=${listeningSteady.meanRadius.toFixed(4)}`,
    );

    const listeningSamples: ParticleMetrics[] = [listeningSteady];
    for (let sampleIndex = 0; sampleIndex < 3; sampleIndex += 1) {
      await sleep(500);
      const sample = await readMetrics(page);
      if (sample !== null) {
        listeningSamples.push(sample);
      }
    }
    const listeningSamplesComplete = listeningSamples.length === 4;
    const listeningColorRange = colorRangeAcross(listeningSamples);
    checker.check(
      "listening: colors pulse measurably over ~1.5s",
      listeningSamplesComplete && listeningColorRange > 0.02,
      `samples=${listeningSamples.length} maxChannelRange=${listeningColorRange.toFixed(4)}`,
    );
    checker.check(
      "listening: positions stay steady while colors pulse",
      listeningSamples.length >= 2 &&
        maxSampleDisplacement(listeningSamples) < 1e-6,
      `maxDisplacement=${maxSampleDisplacement(listeningSamples).toFixed(4)}`,
    );
    checker.check(
      "listening: color buffer updates between samples",
      maxSampleColorDisplacement(listeningSamples) > 0.005,
      `maxColorDisplacement=${maxSampleColorDisplacement(listeningSamples).toFixed(4)}`,
    );
    const listeningFirst = listeningSamples[0];
    const listeningLast = listeningSamples[listeningSamples.length - 1];
    checker.check(
      "listening: animation keeps drawing during pulse",
      listeningFirst !== undefined &&
        listeningLast !== undefined &&
        listeningLast.drawCalls > listeningFirst.drawCalls,
      listeningFirst === undefined || listeningLast === undefined
        ? "missing samples"
        : `before=${listeningFirst.drawCalls} after=${listeningLast.drawCalls}`,
    );
    checker.check(
      "listening: stage still reports listening after color sampling",
      (await readParticleState(page)) === "listening",
      `state=${String(await readParticleState(page))}`,
    );

    await composer.press("Enter");
    const thinkingReached = await waitForParticleState(page, "thinking");
    checker.check(
      "thinking: stage reports thinking state after submit",
      thinkingReached,
      `state=${String(await readParticleState(page))}`,
    );

    const sendCommand = await poll(
      async () => {
        const requests = await activeHandle.getCommandRequests();
        const match = requests.find((request) => {
          if (request.command.type !== "send_message") {
            return false;
          }
          const content = request.command.content;
          return content !== undefined && content["text"] === TYPED_TEXT;
        });
        return match ?? null;
      },
      3000,
      50,
    );
    checker.check(
      "thinking: send_message command recorded",
      sendCommand !== null,
      "no matching send_message command request was recorded",
    );

    await sleep(850);
    const thinkingStart = await readMetrics(page);
    await sleep(700);
    const thinkingEnd = await readMetrics(page);
    checker.check(
      "thinking: metrics sampled after settle and ~700ms interval",
      thinkingStart !== null && thinkingEnd !== null,
      "metrics helper returned null while sampling thinking",
    );
    if (thinkingStart === null || thinkingEnd === null) {
      return;
    }

    checker.check(
      "thinking: positions retain ripple variance after settle",
      thinkingStart.stdRadius > 0.005 && thinkingEnd.stdRadius > 0.005,
      `startStd=${thinkingStart.stdRadius.toFixed(4)} endStd=${thinkingEnd.stdRadius.toFixed(4)}`,
    );
    checker.check(
      "thinking: positions keep a dense mean radius",
      Math.abs(thinkingEnd.meanRadius - DENSE_MEAN_RADIUS) < 0.12,
      `meanRadius=${thinkingEnd.meanRadius.toFixed(4)} expected=${DENSE_MEAN_RADIUS.toFixed(4)}`,
    );
    checker.check(
      "thinking: positions stay bounded inside ripple radius",
      thinkingEnd.maxRadius <= Math.max(THINKING_MAX_RADIUS, 1.95),
      `maxRadius=${thinkingEnd.maxRadius.toFixed(4)} bound=${Math.max(THINKING_MAX_RADIUS, 1.95).toFixed(4)}`,
    );
    checker.check(
      "thinking: positions ripple over ~700ms",
      thinkingEnd.positionChanged && thinkingEnd.maxDisplacement > 0.002,
      `positionChanged=${String(thinkingEnd.positionChanged)} maxDisplacement=${thinkingEnd.maxDisplacement.toFixed(4)}`,
    );
    checker.check(
      "thinking: colors animate over ~700ms",
      thinkingEnd.colorChanged && thinkingEnd.colorMaxDisplacement > 0.005,
      `colorChanged=${String(thinkingEnd.colorChanged)} colorMaxDisplacement=${thinkingEnd.colorMaxDisplacement.toFixed(4)}`,
    );
    checker.check(
      "thinking: draw calls advance during ripple",
      thinkingEnd.drawCalls > thinkingStart.drawCalls,
      `before=${thinkingStart.drawCalls} after=${thinkingEnd.drawCalls}`,
    );
    checker.check(
      "transition: listening palette shifts into thinking palette",
      listeningLast !== undefined &&
        maxChannelDelta(listeningLast, thinkingEnd) > 0.02,
      listeningLast === undefined
        ? "missing listening sample"
        : `meanDelta=${maxChannelDelta(listeningLast, thinkingEnd).toFixed(4)}`,
    );
    checker.check(
      "thinking: stage still reports thinking after sampling",
      (await readParticleState(page)) === "thinking",
      `state=${String(await readParticleState(page))}`,
    );
  } catch (error) {
    checker.fail("particles main flow", errorMessage(error));
  } finally {
    if (handle !== null) {
      checkHandleErrors(checker, "main page", handle);
      await closeHandle(handle);
    }
  }
}

async function runReducedMotionFlow(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  let handle: AppPageHandle | null = null;
  try {
    handle = await context.openApp({
      initScript: PROBE_SCRIPT,
      reducedMotion: "reduce",
    });
    const page = handle.page;

    const probeStart = await waitForProbeReady(page);
    checker.check(
      "reduced motion: WebGL probe captured particle buffers",
      probeStart !== null,
      "timed out waiting for particle buffer uploads and draw calls",
    );
    if (probeStart === null) {
      return;
    }

    const composer = page.locator("[data-composer-input]");
    await composer.focus();
    await composer.fill(REDUCED_TEXT);
    const listeningReached = await waitForParticleState(page, "listening");
    checker.check(
      "reduced motion: stage reports listening state after typing",
      listeningReached,
      `state=${String(await readParticleState(page))}`,
    );

    const reducedDense = await waitForDenseMeanRadius(page, 2000);
    checker.check(
      "reduced motion: listening frame switches to dense geometry",
      reducedDense !== null,
      reducedDense === null
        ? "timed out waiting for reduced-motion listening frame"
        : `meanRadius=${reducedDense.meanRadius.toFixed(4)}`,
    );
    await sleep(250);
    const reducedStart = await readMetrics(page);
    await sleep(500);
    const reducedEnd = await readMetrics(page);
    checker.check(
      "reduced motion: metrics sampled across ~500ms",
      reducedStart !== null && reducedEnd !== null,
      "metrics helper returned null in reduced-motion page",
    );
    if (reducedStart === null || reducedEnd === null) {
      return;
    }

    checker.check(
      "reduced motion: particle count matches expected buffer size",
      reducedEnd.count === EXPECTED_PARTICLE_COUNT && reducedEnd.hasPositions,
      `count=${reducedEnd.count} hasPositions=${String(reducedEnd.hasPositions)}`,
    );
    checker.check(
      "reduced motion: positions stay frozen over ~500ms",
      !reducedEnd.positionChanged && reducedEnd.maxDisplacement < 1e-6,
      `positionChanged=${String(reducedEnd.positionChanged)} maxDisplacement=${reducedEnd.maxDisplacement.toFixed(4)}`,
    );
    checker.check(
      "reduced motion: draw calls remain available and do not decrease",
      reducedEnd.drawCalls > 0 &&
        reducedEnd.drawCalls >= reducedStart.drawCalls,
      `start=${reducedStart.drawCalls} end=${reducedEnd.drawCalls}`,
    );
  } catch (error) {
    checker.fail("particles reduced-motion flow", errorMessage(error));
  } finally {
    if (handle !== null) {
      checkHandleErrors(checker, "reduced-motion page", handle);
      await closeHandle(handle);
    }
  }
}

export const particleSuite: BrowserSuite = {
  name: "particles",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("particles");
    await runMainFlow(context, checker);
    await runReducedMotionFlow(context, checker);
    return checker.report;
  },
};
