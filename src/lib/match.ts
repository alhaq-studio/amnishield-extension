import type { SiteLocation } from "./url";
import { domainMatches } from "./url";

// Mirrors the Android keyword syntax (see keyword-blocker docs):
//   youtube.com            whole site
//   youtube.com/shorts     one section
//   /shorts                a path on any site
//   *.youtube.com          subdomain wildcard
//   youtube                a word in the domain
//   r:shorts|reels         raw regex against the url
const MAX_REGEX_PATTERN_LENGTH = 256;
const MAX_URL_MATCH_LENGTH = 2048;
// Reject nested quantifiers such as `(a+)+`, `(a+b)+`, `((a+)b)+`, `(.*)*`, `([a-z]+){2,}`, quantified alternations `(a|aa)+`, and backreferences `\1` that cause catastrophic ReDoS
const UNSAFE_REDOS_PATTERN =
  /(\+|\*|\{[0-9,]+\})\??\)\s*(\+|\*|\{[0-9,]+\})|\([^)]*(?:\+|\*|\{[0-9,]+\})[^)]*\)\??\s*(\+|\*|\{[0-9,]+\})|\([^)]*\|[^)]*\)\??\s*(\+|\*|\{[0-9,]+\})|\\[1-9]/;

function readRepeatingQuantifierLength(expr: string, index: number): number {
  const ch = expr[index];
  if (ch === "+" || ch === "*") return 1;
  if (ch === "{") {
    const match = expr.slice(index).match(/^\{[0-9]+(?:,[0-9]*)?\}/);
    if (match) return match[0].length;
  }
  return 0;
}

function hasUnsafeNestedQuantifierOrAlternation(expr: string): boolean {
  interface GroupState {
    hasQuantifier: boolean;
    hasAlternation: boolean;
  }

  const stack: GroupState[] = [];
  let inCharClass = false;

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];

    if (ch === "\\") {
      if (!inCharClass && i + 1 < expr.length && expr[i + 1] >= "1" && expr[i + 1] <= "9") {
        return true;
      }
      i++;
      continue;
    }

    if (inCharClass) {
      if (ch === "]") inCharClass = false;
      continue;
    }

    if (ch === "[") {
      inCharClass = true;
      continue;
    }

    if (ch === "(") {
      stack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }

    if (ch === ")") {
      const closed = stack.pop();
      if (!closed) continue;

      let lookahead = i + 1;
      if (expr[lookahead] === "?") lookahead++;
      while (lookahead < expr.length && expr[lookahead] === " ") lookahead++;
      const quantLen = readRepeatingQuantifierLength(expr, lookahead);

      if (quantLen > 0) {
        if (closed.hasQuantifier || closed.hasAlternation) {
          return true;
        }
        if (stack.length > 0) {
          stack[stack.length - 1].hasQuantifier = true;
        }
      } else if (stack.length > 0) {
        if (closed.hasQuantifier) stack[stack.length - 1].hasQuantifier = true;
        if (closed.hasAlternation) stack[stack.length - 1].hasAlternation = true;
      }
      continue;
    }

    if (ch === "|") {
      if (stack.length > 0) {
        stack[stack.length - 1].hasAlternation = true;
      }
      continue;
    }

    const quantLen = readRepeatingQuantifierLength(expr, i);
    if (quantLen > 0) {
      if (stack.length > 0) {
        stack[stack.length - 1].hasQuantifier = true;
      }
      i += quantLen - 1;
    }
  }

  return false;
}

export function isSafeUserRegex(expr: string): boolean {
  if (!expr || expr.length > MAX_REGEX_PATTERN_LENGTH) return false;
  if (UNSAFE_REDOS_PATTERN.test(expr)) return false;
  if (hasUnsafeNestedQuantifierOrAlternation(expr)) return false;
  return true;
}

export function matchKeyword(loc: SiteLocation, rawPattern: string): boolean {
  const pattern = rawPattern.trim();
  if (!pattern) return false;

  const domain = loc.domain.toLowerCase();
  const path = loc.path.toLowerCase() || "/";
  const full = `${domain}${path}`.slice(0, MAX_URL_MATCH_LENGTH);

  if (pattern.startsWith("r:")) {
    const expr = pattern.slice(2);
    if (!isSafeUserRegex(expr)) return false;
    try {
      return new RegExp(expr, "i").test(full);
    } catch {
      return false;
    }
  }

  const p = pattern
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "");

  if (p.includes("*") || p.includes("?")) {
    const re = wildcardToRegex(p);
    return re.test(domain) || re.test(full);
  }

  if (p.startsWith("/")) {
    return path.startsWith(p);
  }

  if (p.includes("/")) {
    const slash = p.indexOf("/");
    const d = p.slice(0, slash);
    const sub = p.slice(slash);
    return domainMatches(domain, d) && path.startsWith(sub);
  }

  if (p.includes(".")) {
    return domainMatches(domain, p);
  }

  return domain.split(".").includes(p) || domain.includes(p);
}

export function groupMatches(loc: SiteLocation, matchers: string[]): boolean {
  return matchers.some((m) => matchKeyword(loc, m));
}

function wildcardToRegex(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}
