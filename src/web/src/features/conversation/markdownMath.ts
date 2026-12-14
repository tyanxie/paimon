import type { Nodes } from "mdast";
import { mathToMarkdown } from "mdast-util-math";
import { toMarkdown } from "mdast-util-to-markdown";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

const parser = unified()
  .use(remarkParse)
  .use(remarkFrontmatter)
  .use(remarkGfm, { singleTilde: false })
  .use(remarkMath);
const mathOptions = { extensions: [mathToMarkdown()] };

/** 只转换正文中的 LaTeX 定界符，保留其他源码和公式所属的 Markdown 容器 */
export function normalizeMathDelimiters(content: string): string {
  if (!content.includes("\\[") && !content.includes("\\(")) return content;

  const protectedRanges: { start: number; end: number }[] = [];
  const containers: { start: number; end: number; prefix: string }[] = [];

  // Tab 按 Markdown 的四列停靠点计算，列表续行使用相同的实际缩进宽度
  const columnAt = (offset: number) => {
    let column = 0;
    for (
      let index = content.lastIndexOf("\n", offset - 1) + 1;
      index < offset;
      index++
    ) {
      column += content[index] === "\t" ? 4 - (column % 4) : 1;
    }
    return column;
  };

  const collect = (node: Nodes, prefix: string) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start !== undefined && end !== undefined) {
      if (
        node.type === "code" ||
        node.type === "inlineCode" ||
        node.type === "html" ||
        node.type === "yaml" ||
        node.type === "math" ||
        node.type === "inlineMath" ||
        node.type === "image" ||
        node.type === "imageReference" ||
        node.type === "definition"
      ) {
        protectedRanges.push({ start, end });
        return;
      }

      if (node.type === "link" || node.type === "linkReference") {
        const labelStart = node.children[0]?.position?.start.offset;
        const labelEnd = node.children.at(-1)?.position?.end.offset;
        if (
          content[start] !== "[" ||
          labelStart === undefined ||
          labelEnd === undefined
        ) {
          protectedRanges.push({ start, end });
          return;
        }
        // 链接文字仍可包含公式，目标地址、title 和引用标识保持原样
        protectedRanges.push(
          { start, end: labelStart },
          { start: labelEnd, end },
        );
      }

      if (node.type === "blockquote" || node.type === "listItem") {
        const before = content.slice(
          content.lastIndexOf("\n", start - 1) + 1,
          start,
        );
        const whitespace = before.match(/[ \t]*$/)?.[0] ?? "";
        const inheritedIndent = prefix.match(/[ \t]*$/)?.[0].length ?? 0;
        const sourceIndent =
          columnAt(start) - columnAt(start - whitespace.length);
        // 首行的父列表标记尚未替换为空格，只补充超过父容器的额外缩进
        prefix += " ".repeat(Math.max(0, sourceIndent - inheritedIndent));
        if (node.type === "blockquote") {
          prefix += "> ";
        } else {
          const child = node.children[0]?.position?.start;
          if (child?.offset !== undefined) {
            const width =
              child.line === node.position?.start.line
                ? columnAt(child.offset) - columnAt(start)
                : (content.slice(start).match(/^(?:[-+*]|\d+[.)])/)?.[0]
                    .length ?? 0) + 1;
            prefix += " ".repeat(width);
          }
        }
        containers.push({ start, end, prefix });
      }
    }

    if ("children" in node) {
      for (const child of node.children) collect(child, prefix);
    }
  };
  collect(parser.parse(content), "");
  protectedRanges.sort((left, right) => left.start - right.start);

  const normalize = (text: string, sourceOffset: number) =>
    text.replace(
      /(?<!\\)\\\[([\s\S]*?)(?<!\\)\\\]|(?<!\\)\\\([^\n]*?(?<!\\)\\\)/g,
      (match: string, display: string | undefined, offset: number) => {
        if (display === undefined) {
          // 去掉 toMarkdown 自动追加的结尾换行，避免行内公式改变正文换行
          return toMarkdown(
            { type: "inlineMath", value: match.slice(2, -2) },
            mathOptions,
          ).slice(0, -1);
        }

        const sourceStart = sourceOffset + offset;
        const linePrefix = content.slice(
          content.lastIndexOf("\n", sourceStart - 1) + 1,
          sourceStart,
        );
        let containerPrefix = "";
        for (const container of containers) {
          if (container.start <= sourceStart && sourceStart < container.end) {
            containerPrefix = container.prefix;
          }
        }
        if (!containerPrefix && /^[ \t]*(?:>[ \t]*)*$/.test(linePrefix)) {
          containerPrefix = linePrefix;
        }
        const quoteDepth = (containerPrefix.match(/>/g) ?? []).length;
        const quotePrefix = quoteDepth
          ? new RegExp(`^(?:[ \\t]*>[ \\t]?){${quoteDepth}}`)
          : undefined;
        const indent = quoteDepth
          ? containerPrefix.slice(containerPrefix.lastIndexOf(">") + 2)
          : containerPrefix;

        // 续行的引用标记和列表缩进属于 Markdown，不应作为公式内容传递
        const formula = display
          .split(/\r?\n/)
          .map((line, index) => {
            if (index === 0) return line;
            const value = quotePrefix ? line.replace(quotePrefix, "") : line;
            return value.startsWith(indent)
              ? value.slice(indent.length)
              : value;
          })
          .join("\n")
          .trim();
        // 去掉序列化器自动追加的结尾换行，后续按原文边界补充容器前缀
        const block = toMarkdown({ type: "math", value: formula }, mathOptions)
          .slice(0, -1)
          .split("\n")
          .join(`\n${containerPrefix}`);
        const prefix =
          linePrefix === containerPrefix ? "" : `\n${containerPrefix}`;
        const next = content[sourceStart + match.length];
        const suffix =
          next === undefined || next === "\n" || next === "\r"
            ? ""
            : `\n${containerPrefix}`;
        return prefix + block + suffix;
      },
    );

  let cursor = 0;
  let result = "";
  for (const { start, end } of protectedRanges) {
    result += normalize(content.slice(cursor, start), cursor);
    result += content.slice(start, end);
    cursor = end;
  }
  return result + normalize(content.slice(cursor), cursor);
}
