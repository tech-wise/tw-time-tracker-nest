// Purpose: Turn a User-Agent header into a short readable device name such as "Chrome on Windows".
// Boundary: Pure string matching with no network and no database. Unrecognised or missing agents become "Unknown device". Labels are capped at 80 characters.
const MAX_LABEL_LENGTH = 80;
const UNKNOWN_DEVICE = "Unknown device";

// Tools are matched first because they never name a browser engine. Order matters inside each list: the first match wins.
const TOOLS: ReadonlyArray<[RegExp, string]> = [
  [/PostmanRuntime/i, "Postman"],
  [/insomnia/i, "Insomnia"],
  [/curl\//i, "curl"],
];

// Edge, Opera, and Chrome all contain "Chrome" or "Safari", so the specific names come first.
const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:Edg|Edge|EdgA|EdgiOS)\//, "Edge"],
  [/\bOPR\/|\bOpera\b/, "Opera"],
  [/\b(?:Firefox|FxiOS)\//, "Firefox"],
  [/\b(?:Chrome|CriOS)\//, "Chrome"],
  [/\bSafari\//, "Safari"],
];

// Phones and tablets come before desktops because an iPhone agent also says "Mac OS X" and an Android agent also says "Linux".
const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bAndroid\b/, "Android"],
  [/\bWindows\b/, "Windows"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bMac(?:intosh| OS X)\b/, "macOS"],
  [/\b(?:Linux|X11)\b/, "Linux"],
];

// Returns the first label whose pattern matches, or undefined.
function firstMatch(table: ReadonlyArray<[RegExp, string]>, text: string): string | undefined {
  return table.find(([pattern]) => pattern.test(text))?.[1];
}

// "Browser on System" when both are known, one name when only one is, and "Unknown device" otherwise.
export function deviceLabelFromUserAgent(userAgent?: string): string {
  const agent = userAgent?.trim();
  if (!agent) {
    return UNKNOWN_DEVICE;
  }
  const label = firstMatch(TOOLS, agent) ?? describeBrowser(agent) ?? UNKNOWN_DEVICE;
  return label.slice(0, MAX_LABEL_LENGTH);
}

// Joins the browser and system names that were found.
function describeBrowser(agent: string): string | undefined {
  const browser = firstMatch(BROWSERS, agent);
  const system = firstMatch(SYSTEMS, agent);
  if (browser && system) {
    return `${browser} on ${system}`;
  }
  return browser ?? system;
}
