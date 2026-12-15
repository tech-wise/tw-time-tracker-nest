// Purpose: Declare the token bundles that session issue and refresh return.
// Boundary: Raw token values only travel to the controller, which sets them as cookies.
export type SessionTokens = {
  accessToken: string;
  refreshToken: string;
};

export type IssuedSession = SessionTokens & {
  deviceToken?: string;
};
