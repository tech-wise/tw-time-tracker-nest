// Purpose: Declare the commands, results, and decisions that the login, login-code, and password services exchange.
// Boundary: Plain shapes only. The rules that produce them live in services.
import { OneTimePasswordView, RequestMeta, SessionView } from "./auth.types";
import { SessionTokens } from "./session.types";

export type LoginCommand = {
  email: string;
  password: string;
  // Raw tw_device cookie (vault or legacy single token).
  deviceToken: string | null;
  // Raw tw_device_id cookie (stable browser id).
  deviceId: string | null;
  meta: RequestMeta;
};

export type LoginContext = LoginCommand & { now: Date };

export type LoginResult =
  | ({ kind: "session"; session: SessionView } & SessionTokens & { deviceToken?: string; deviceId?: string })
  | ({ kind: "otp_required"; oneTimePassword: OneTimePasswordView } & { deviceId: string });

export type SignInRefusal =
  | { kind: "blocked" }
  | { kind: "inactive" }
  | { kind: "cooldown"; retryAfterSeconds: number };

export type FailedPasswordAction =
  | { kind: "block"; failedLoginCount: number }
  | { kind: "cooldown"; failedLoginCount: number; cooldownUntil: Date; retryAfterSeconds: number }
  | { kind: "reject"; failedLoginCount: number };

export type VerifyLoginCode = {
  oneTimePasswordId: string;
  code: string;
  trustDevice: boolean;
  deviceLabel: string;
  // Existing tw_device_id when present; minted by the controller when missing.
  deviceId: string;
  // Existing tw_device vault (may be empty).
  deviceVault: Record<string, string>;
  meta: RequestMeta;
};

export type ConfirmReset = {
  email: string;
  code: string;
  password: string;
  meta: RequestMeta;
};

export type ChangePassword = {
  userId: string;
  currentPassword: string;
  password: string;
  meta: RequestMeta;
};
