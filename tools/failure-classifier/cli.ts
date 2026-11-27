// Classifies the failures in a Playwright JSON report and writes a markdown summary.
// Usage: npm run classify-failures [-- path/to/report.json]
// Exits 0 even when tests failed: the test step has already failed the job, and this only explains
// why. It exits 1 only when the report cannot be read.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { classify } from './classify';
import { extractFailures, type JsonReport } from './report';
import { renderSummary } from './summary';

const reportPath = process.argv[2] ?? 'reports/playwright.json';
const summaryPath = 'reports/failure-summary.md';

let report: JsonReport;
try {
  report = JSON.parse(readFileSync(reportPath, 'utf8'));
} catch (err) {
  console.error(`cannot read ${reportPath}: ${(err as Error).message}`);
  process.exit(1);
}

const { failures, flaky } = extractFailures(report);
const summary = renderSummary(failures.map(classify), flaky);

mkdirSync('reports', { recursive: true });
writeFileSync(summaryPath, summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
console.log(summary);
