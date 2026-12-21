export type NotificationPermissionState = "default" | "granted" | "denied";

export interface DecisionNotification {
  cardId: string;
  title: string;
  body: string;
}

export interface NotificationHost {
  permissionState(): Promise<NotificationPermissionState>;
  requestPermission(): Promise<NotificationPermissionState>;
  show(notification: DecisionNotification): Promise<void>;
  onActivate(listener: (cardId: string) => void): () => void;
  isWindowFocused(): Promise<boolean>;
  focusWindow(): Promise<void>;
}
