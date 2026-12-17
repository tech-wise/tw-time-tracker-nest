// Purpose: Declare the token bundles that session issue and refresh return.
// Boundary: Raw token values only travel to the controller, which sets them as cookies.
export type SessionTokens = {
  accessToken: string;
  refreshToken: string;
};

export type IssuedSession = SessionTokens & {
  // Serialized multi-account vault for the tw_device cookie.
  deviceToken?: string;
  // Stable browser id for the tw_device_id cookie.
  deviceId?: string;
};
