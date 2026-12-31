import assert from "assert";
import { matchKeyword, groupMatches, isSafeUserRegex } from "../src/lib/match";
import { parseLocation, domainMatches } from "../src/lib/url";

console.log("Bismillah - Running URL & Keyword Matcher Tests...");

// 1. Exact Domain Matching
{
  const loc = parseLocation("https://instagram.com/reels")!;
  assert.strictEqual(matchKeyword(loc, "instagram.com"), true, "Should match exact domain");
  assert.strictEqual(matchKeyword(loc, "www.instagram.com"), true, "Should match www normalized domain");
  assert.strictEqual(matchKeyword(loc, "facebook.com"), false, "Should not match different domain");
  assert.strictEqual(domainMatches("sub.instagram.com", "instagram.com"), true);
  assert.strictEqual(domainMatches("notinstagram.com", "instagram.com"), false);
}

// 2. Subdomain & Wildcard Matching
{
  const loc = parseLocation("https://sub.m.youtube.com/watch")!;
  assert.strictEqual(matchKeyword(loc, "youtube.com"), true, "Should match root domain with subdomains");
  assert.strictEqual(matchKeyword(loc, "*.youtube.com"), true, "Should match wildcard subdomain");
  assert.strictEqual(matchKeyword(loc, "sub.*.youtube.com"), true, "Should match nested wildcard");
  assert.strictEqual(matchKeyword(loc, "sub.?.youtube.com"), true, "Should match single-char wildcard");
}

// 3. Path Matching
{
  const loc = parseLocation("https://youtube.com/shorts/12345")!;
  assert.strictEqual(matchKeyword(loc, "/shorts"), true, "Should match global path /shorts");
  assert.strictEqual(matchKeyword(loc, "youtube.com/shorts"), true, "Should match specific domain + path");
  assert.strictEqual(matchKeyword(loc, "tiktok.com/shorts"), false, "Should not match different domain with same path");
}

// 4. Regex Pattern Matching (r:...)
{
  const loc1 = parseLocation("https://tiktok.com/@user/video/123")!;
  const loc2 = parseLocation("https://instagram.com/reels/feed")!;
  const loc3 = parseLocation("https://wikipedia.org/wiki/Science")!;

  assert.strictEqual(matchKeyword(loc1, "r:shorts|reels|video"), true, "Regex should match video in path");
  assert.strictEqual(matchKeyword(loc2, "r:shorts|reels|video"), true, "Regex should match reels in path");
  assert.strictEqual(matchKeyword(loc3, "r:shorts|reels|video"), false, "Regex should not match unrelated page");
}

// 5. Word Matching in Domain
{
  const loc = parseLocation("https://some-casino-portal.com/games")!;
  assert.strictEqual(matchKeyword(loc, "casino-portal"), true, "Should match domain part");
}

// 6. Group Matching
{
  const loc = parseLocation("https://reddit.com/r/all")!;
  const blocklist = ["twitter.com", "reddit.com", "facebook.com"];
  const safelist = ["wikipedia.org", "khanacademy.org"];

  assert.strictEqual(groupMatches(loc, blocklist), true, "Should match list of domains");
  assert.strictEqual(groupMatches(loc, safelist), false, "Should not match safe domains");
}

// 7. ReDoS Catastrophic Backtracking & Adversarial Input Defense
{
  const unsafePatterns = [
    "(a+)+$",
    "(a+b)+$",
    "(a+b)*$",
    "(?:a+b)+$",
    "((a+)b)+$",
    "(a+b){2,}",
    "([a-z]+)*$",
    "(a|aa)+$",
    "(.*)*x",
    "([a-z]{1,5}){2,}",
    "(a+)\\1",
    "a".repeat(257),
    "",
  ];
  for (const pat of unsafePatterns) {
    assert.strictEqual(isSafeUserRegex(pat), false, `Unsafe regex must be rejected: ${pat.slice(0, 32)}`);
  }

  // Safe regexes must still be accepted
  for (const safePat of ["shorts|reels|video", "(shorts|reels)", "[a+b]+", "foo\\.com/bar"]) {
    assert.strictEqual(isSafeUserRegex(safePat), true, `Safe regex must be accepted: ${safePat}`);
  }

  // Verify ReDoS inputs execute in < 50ms even on long adversarial paths
  const evilLoc = parseLocation(`https://evil.example/${"a".repeat(3000)}!`)!;
  const t0 = performance.now();
  assert.strictEqual(matchKeyword(evilLoc, "r:(a+)+$"), false);
  assert.strictEqual(matchKeyword(evilLoc, "r:(a+b)+$"), false);
  assert.strictEqual(matchKeyword(evilLoc, "r:((a+)b)+$"), false);
  assert.strictEqual(matchKeyword(evilLoc, "r:([a-z]+)*$"), false);
  assert.strictEqual(matchKeyword(evilLoc, "r:(a|aa)+$"), false);
  assert.strictEqual(matchKeyword(evilLoc, "r:(.*)*x"), false);
  assert.strictEqual(matchKeyword(evilLoc, "r:([a-z]{1,5}){2,}"), false);
  assert.strictEqual(matchKeyword(evilLoc, "r:(a+)\\1"), false);
  assert.strictEqual(matchKeyword(evilLoc, `r:${"a".repeat(260)}`), false);
  assert.strictEqual(matchKeyword(evilLoc, "r:[unclosed("), false);
  assert.strictEqual(matchKeyword(evilLoc, ".*+?^${}()|[]\\"), false);
  assert.strictEqual(matchKeyword(evilLoc, "   "), false);
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 50, `Adversarial ReDoS checks took ${elapsed.toFixed(2)}ms (budget < 50ms)`);
}

// 8. Malformed / Non-HTTP URL Scheme Defense
{
  for (const bad of [
    "",
    "not a url",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "chrome://settings",
    "chrome-extension://abcdef/options.html",
    "moz-extension://abcdef/options.html",
    "edge://settings",
    "about:blank",
    "file:///C:/Windows/System32/drivers/etc/hosts",
    "view-source:https://example.com",
  ]) {
    assert.strictEqual(parseLocation(bad), null, `Non-web/malformed URL must return null: ${bad}`);
  }
}

console.log("Alhamdulillah - All URL & Keyword Matcher tests passed successfully!");
