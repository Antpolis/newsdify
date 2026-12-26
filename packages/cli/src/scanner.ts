export interface ScanFinding {
  rule: string;
  message: string;
}

const FORBIDDEN_PATTERNS: Array<{ rule: string; pattern: RegExp; message: string }> = [
  {
    rule: "no-child-process",
    pattern: /\b(?:node:)?child_process\b/,
    message: "Importing child_process is forbidden in Newsdify plugins"
  },
  {
    rule: "no-raw-fs",
    pattern: /from\s+["'](?:node:)?fs(?:\/promises)?["']|require\(["'](?:node:)?fs(?:\/promises)?["']\)/,
    message: "Direct filesystem access is forbidden; use ctx.storage instead"
  },
  {
    rule: "no-raw-net",
    pattern: /from\s+["'](?:node:)?(?:net|dgram|tls)["']|require\(["'](?:node:)?(?:net|dgram|tls)["']\)/,
    message: "Direct socket/network imports are forbidden"
  },
  {
    rule: "no-vm",
    pattern: /from\s+["'](?:node:)?vm["']|require\(["'](?:node:)?vm["']\)/,
    message: "Importing vm is forbidden"
  },
  {
    rule: "no-process-env",
    pattern: /\bprocess\.env\b/,
    message: "Reading process.env is forbidden; use plugin configuration"
  },
  {
    rule: "no-eval",
    pattern: /\beval\s*\(|\bnew\s+Function\s*\(/,
    message: "Dynamic code execution (eval / new Function) is forbidden"
  }
];

export function scanPluginSource(code: string): ScanFinding[] {
  const findings: ScanFinding[] = [];
  for (const { rule, pattern, message } of FORBIDDEN_PATTERNS) {
    if (pattern.test(code)) {
      findings.push({ rule, message });
    }
  }
  return findings;
}
