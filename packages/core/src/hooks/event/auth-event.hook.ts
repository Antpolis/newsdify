import { Service } from "@tsed/di";
import { EventHook, type EventCallback } from "../event.hook.ts";

export interface AuthLoggedInPayload {
  userId: string;
  email: string;
  role: string;
  ipAddress: string | null;
}

export interface AuthLoggedOutPayload {
  userId: string;
  sessionId: string;
}

export const AUTH_LOGGED_IN_EVENT = "auth.loggedIn" as const;
export const AUTH_LOGGED_OUT_EVENT = "auth.loggedOut" as const;

@Service()
export class AuthEventHook extends EventHook {
  static readonly NAMESPACE = "auth" as const;

  registerLoggedIn(
    handler: EventCallback<AuthLoggedInPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(AUTH_LOGGED_IN_EVENT, handler, sourceId, order);
  }

  loggedIn(payload: AuthLoggedInPayload): Promise<void> {
    return this.emit(AUTH_LOGGED_IN_EVENT, payload);
  }

  registerLoggedOut(
    handler: EventCallback<AuthLoggedOutPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(AUTH_LOGGED_OUT_EVENT, handler, sourceId, order);
  }

  loggedOut(payload: AuthLoggedOutPayload): Promise<void> {
    return this.emit(AUTH_LOGGED_OUT_EVENT, payload);
  }
}
