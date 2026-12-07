// 思考内容小标题与正文拆分

export interface ThinkingSection {
  summary: string;
  detail: string;
}

const FENCE_RE = /^\s*(```|~~~)/u;
const BOLD_HEADING_RE = /^\s*\*\*(\S(?:(?!\*\*).)*?\S|\S)\*\*\s*$/u;
const MARKDOWN_HEADING_RE = /^\s{0,3}#{1,6}\s+(.+?)\s*$/u;
const INLINE_MARKDOWN_RE =
  /`([^`]+)`|\[([^\]]+)\]\([^)]*\)|\*\*(?=\S)((?:(?!\*\*).)+?)(?<=\S)\*\*|(?<!\w)__(?=\S)((?:(?!__).)+?)(?<=\S)__(?!\w)|~~(?=\S)((?:(?!~~).)+?)(?<=\S)~~|\*(?=\S)([^*]+?)(?<=\S)\*|(?<!\w)_(?=\S)([^_]+?)(?<=\S)_(?!\w)/gu;

function stripInlineMarkdown(text: string): string {
  return text.replace(
    INLINE_MARKDOWN_RE,
    (
      _match,
      code: string | undefined,
      link: string | undefined,
      bold: string | undefined,
      boldAlt: string | undefined,
      strike: string | undefined,
      italic: string | undefined,
      italicAlt: string | undefined,
    ) => {
      if (code !== undefined) return code;
      const inner = link ?? bold ?? boldAlt ?? strike ?? italic ?? italicAlt;
      return inner !== undefined ? stripInlineMarkdown(inner) : "";
    },
  );
}

function plainSummary(line: string): string {
  const withoutPrefix = line
    .replace(/^\s{0,3}#{1,6}\s+/u, "")
    .replace(/^\s*[-*+]\s+/u, "");
  return stripInlineMarkdown(withoutPrefix).replace(/\s+/gu, " ").trim();
}

/** 按独立加粗行或 Markdown 标题将思考过程拆分为多个阶段 */
export function splitThinkingSections(markdown: string): ThinkingSection[] {
  const normalized = markdown.includes("\r")
    ? markdown.replace(/\r\n?/gu, "\n")
    : markdown;
  const lines = normalized.split("\n");

  let first = -1;
  let summary = "";
  for (let index = 0; index < lines.length; index++) {
    const candidate = plainSummary(lines[index]!);
    if (candidate) {
      first = index;
      summary = candidate;
      break;
    }
  }
  if (first < 0) return [];

  const sections: ThinkingSection[] = [];
  let detail: string[] = [];
  let inFence = FENCE_RE.test(lines[first]!);

  const flush = () => {
    sections.push({
      summary,
      detail: detail.join("\n").trim(),
    });
    detail = [];
  };

  for (let index = first + 1; index < lines.length; index++) {
    const line = lines[index]!;
    const isFence = FENCE_RE.test(line);
    if (!inFence) {
      const heading =
        line.match(BOLD_HEADING_RE)?.[1] ??
        line.match(MARKDOWN_HEADING_RE)?.[1];
      if (heading) {
        const nextSummary = plainSummary(heading);
        if (nextSummary) {
          flush();
          summary = nextSummary;
          continue;
        }
      }
    }
    detail.push(line);
    if (isFence) inFence = !inFence;
  }

  flush();
  return sections;
}
