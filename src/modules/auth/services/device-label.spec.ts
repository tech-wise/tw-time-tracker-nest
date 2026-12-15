// Purpose: Cover the device label derived from the User-Agent header.
// Boundary: Pure function checks with sample agents. No HTTP and no database.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deviceLabelFromUserAgent } from "./device-label";

const agents = {
  chromeWindows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  edgeWindows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
  firefoxLinux: "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0",
  safariMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  chromeAndroid: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  safariIphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  chromeIphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1",
  firefoxMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:127.0) Gecko/20100101 Firefox/127.0",
  chromeLinux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  edgeMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
  safariIpad: "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
};

describe("deviceLabelFromUserAgent", () => {
  it("names Chrome, Edge, Firefox, and Safari with their system", () => {
    assert.equal(deviceLabelFromUserAgent(agents.chromeWindows), "Chrome on Windows");
    assert.equal(deviceLabelFromUserAgent(agents.edgeWindows), "Edge on Windows");
    assert.equal(deviceLabelFromUserAgent(agents.firefoxLinux), "Firefox on Linux");
    assert.equal(deviceLabelFromUserAgent(agents.safariMac), "Safari on macOS");
  });

  it("names Windows, macOS, Linux, Android, and iOS systems", () => {
    assert.equal(deviceLabelFromUserAgent(agents.firefoxMac), "Firefox on macOS");
    assert.equal(deviceLabelFromUserAgent(agents.chromeLinux), "Chrome on Linux");
    assert.equal(deviceLabelFromUserAgent(agents.edgeMac), "Edge on macOS");
    assert.equal(deviceLabelFromUserAgent(agents.chromeAndroid), "Chrome on Android");
    assert.equal(deviceLabelFromUserAgent(agents.safariIphone), "Safari on iPhone");
    assert.equal(deviceLabelFromUserAgent(agents.chromeIphone), "Chrome on iPhone");
    assert.equal(deviceLabelFromUserAgent(agents.safariIpad), "Safari on iPad");
  });

  it("names API tools by tool", () => {
    assert.equal(deviceLabelFromUserAgent("PostmanRuntime/7.39.0"), "Postman");
    assert.equal(deviceLabelFromUserAgent("curl/8.5.0"), "curl");
  });

  it("falls back to Unknown device for empty, missing, and unrecognised agents", () => {
    assert.equal(deviceLabelFromUserAgent(undefined), "Unknown device");
    assert.equal(deviceLabelFromUserAgent(""), "Unknown device");
    assert.equal(deviceLabelFromUserAgent("   "), "Unknown device");
    assert.equal(deviceLabelFromUserAgent("my-custom-client/1.0"), "Unknown device");
  });

  it("keeps a label to 80 characters at most", () => {
    const label = deviceLabelFromUserAgent(`Mozilla/5.0 (Windows NT 10.0) ${"x".repeat(2000)} Chrome/126.0`);
    assert.ok(label.length <= 80);
  });
});
