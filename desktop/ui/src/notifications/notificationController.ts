import type { CardSnapshot } from "../contract/generated";
import { CardStatus } from "../contract/generated";
import type { CardDetail } from "../cards/cardWire";
import { deriveCardKind } from "../cards/cardModel";
import { getMessage } from "../generated/messages";
import type {
  NotificationHost,
  NotificationPermissionState,
} from "./notificationHost";

export interface CardNotificationControllerOptions {
  host: NotificationHost;
  fetchCardDetail(cardId: string): Promise<CardDetail>;
}

export interface CardNotificationController {
  handleNewCard(card: Pick<CardSnapshot, "id" | "status">): Promise<void>;
  dispose(): void;
}

export function createCardNotificationController(
  options: CardNotificationControllerOptions,
): CardNotificationController {
  const { host, fetchCardDetail } = options;

  const handledCardIds = new Set<string>();
  let disposed = false;
  let promptPromise: Promise<NotificationPermissionState> | null = null;

  async function resolvePermission(): Promise<NotificationPermissionState> {
    const state = await host.permissionState();
    if (state !== "default") {
      return state;
    }
    if (disposed) {
      return "denied";
    }
    if (promptPromise === null) {
      promptPromise = (async () => {
        try {
          return await host.requestPermission();
        } catch {
          return "denied";
        }
      })();
    }
    return promptPromise;
  }

  async function handleNewCard(
    card: Pick<CardSnapshot, "id" | "status">,
  ): Promise<void> {
    if (disposed) return;
    if (handledCardIds.has(card.id)) return;
    handledCardIds.add(card.id);
    if (card.status !== CardStatus.Open) return;

    let detail: CardDetail;
    try {
      detail = await fetchCardDetail(card.id);
    } catch {
      return;
    }
    if (disposed) return;
    if (detail.card.status !== CardStatus.Open) return;
    if (deriveCardKind(detail.card) !== "decision") return;

    let permission: NotificationPermissionState;
    try {
      permission = await resolvePermission();
    } catch {
      return;
    }
    if (disposed) return;
    if (permission !== "granted") return;

    let focused: boolean;
    try {
      focused = await host.isWindowFocused();
    } catch {
      return;
    }
    if (disposed) return;
    if (focused) return;

    try {
      await host.show({
        cardId: detail.card.id,
        title: getMessage("notifications.decision.title"),
        body: detail.card.title,
      });
    } catch {
      // Notification failures must never propagate.
    }
  }

  function dispose(): void {
    disposed = true;
  }

  return { handleNewCard, dispose };
}
