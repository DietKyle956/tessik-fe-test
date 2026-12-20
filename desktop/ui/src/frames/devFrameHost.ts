import type { FrameDocumentHost } from "./frameHost";

interface MountResponse {
  id: string;
  url: string;
}

function parseMountResponse(payload: unknown): MountResponse {
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    throw new Error("frame host returned an invalid mount response");
  }
  if (
    !("id" in payload) ||
    typeof payload.id !== "string" ||
    payload.id.length === 0
  ) {
    throw new Error("frame host returned an invalid mount response");
  }
  if (
    !("url" in payload) ||
    typeof payload.url !== "string" ||
    payload.url.length === 0
  ) {
    throw new Error("frame host returned an invalid mount response");
  }
  return { id: payload.id, url: payload.url };
}

async function readErrorMessage(response: Response): Promise<string> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (
    typeof payload === "object" &&
    payload !== null &&
    !Array.isArray(payload)
  ) {
    if (
      "error" in payload &&
      typeof payload.error === "object" &&
      payload.error !== null &&
      !Array.isArray(payload.error) &&
      "message" in payload.error &&
      typeof payload.error.message === "string" &&
      payload.error.message.length > 0
    ) {
      return payload.error.message;
    }
    if (
      "message" in payload &&
      typeof payload.message === "string" &&
      payload.message.length > 0
    ) {
      return payload.message;
    }
  }
  return `frame host request failed with status ${response.status}`;
}

export function createDevFrameHost(
  options: { baseUrl?: string; fetchImpl?: typeof fetch } = {},
): FrameDocumentHost {
  const baseUrl = (options.baseUrl ?? "").replace(/\/+$/, "");
  const callFetch = (input: string, init?: RequestInit): Promise<Response> =>
    options.fetchImpl
      ? options.fetchImpl(input, init)
      : globalThis.fetch(input, init);

  return {
    async mountScripted(params: { documentId: string; body: string }) {
      const response = await callFetch(`${baseUrl}/__tessik/frames/mount`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          documentId: params.documentId,
          body: params.body,
        }),
      });
      if (!response.ok) {
        throw new Error(await readErrorMessage(response));
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new Error("frame host returned an invalid mount response");
      }
      const mounted = parseMountResponse(payload);
      return {
        url: mounted.url,
        unmount: async () => {
          const deleteResponse = await callFetch(
            `${baseUrl}/__tessik/frames/${encodeURIComponent(mounted.id)}`,
            { method: "DELETE" },
          );
          if (deleteResponse.ok || deleteResponse.status === 204) return;
          throw new Error(await readErrorMessage(deleteResponse));
        },
      };
    },
  };
}
