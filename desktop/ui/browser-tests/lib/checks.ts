import type { Checker, SuiteReport } from "./types";

export function createChecker(name: string): Checker {
  const report: SuiteReport = {
    name,
    checks: 0,
    passed: 0,
    failures: [],
  };

  return {
    report,
    check(label: string, condition: boolean, detail?: string): boolean {
      report.checks += 1;
      if (condition) {
        report.passed += 1;
        return true;
      }
      report.failures.push(
        detail !== undefined && detail.length > 0
          ? `${label}: ${detail}`
          : label,
      );
      return false;
    },
    fail(label: string, detail: string): void {
      report.checks += 1;
      report.failures.push(`${label}: ${detail}`);
    },
  };
}
