import type { Classified } from './classify';
import { keyLines, type Failure } from './report';

// Backticks would end the inline code span the error line is printed in.
function inlineCode(text: string): string {
  return '`' + text.replaceAll('`', "'") + '`';
}

function testLine(f: Failure): string {
  return `- ${inlineCode(`${f.file}:${f.line}`)} ${f.title} (${f.project})`;
}

export function renderSummary(failures: Classified[], flaky: Failure[]): string {
  const lines = ['## Test failure summary', ''];

  if (failures.length === 0) {
    lines.push('No failed tests.');
  } else {
    lines.push(`${failures.length} failed ${failures.length === 1 ? 'test' : 'tests'}.`, '');

    // Biggest group first; ties keep the order the categories first appeared in.
    const groups = new Map<string, Classified[]>();
    for (const f of failures) groups.set(f.category, [...(groups.get(f.category) ?? []), f]);
    const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);

    lines.push('| Category | Failures | What to check first |', '| --- | --- | --- |');
    for (const [category, items] of sorted) {
      lines.push(`| ${category} | ${items.length} | ${items[0]!.hint} |`);
    }
    for (const [category, items] of sorted) {
      lines.push('', `### ${category} (${items.length})`, '');
      for (const f of items) {
        lines.push(testLine(f));
        const detail = keyLines(f.message);
        if (detail) lines.push(`  ${inlineCode(detail)}`);
        for (const extra of f.moreErrors) lines.push(`  then: ${inlineCode(keyLines(extra))}`);
      }
    }
  }

  if (flaky.length) {
    lines.push('', `### Flaky (${flaky.length}): failed first, passed on retry`, '');
    for (const f of flaky) lines.push(testLine(f));
  }

  return lines.join('\n') + '\n';
}
