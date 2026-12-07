import { describe, expect, test } from "bun:test";
import { splitThinkingSections } from "./thinkingSections";

describe("splitThinkingSections", () => {
  test("按独立加粗行与 Markdown 标题拆分多个阶段", () => {
    const sections = splitThinkingSections(
      [
        "**Analyzing Request**",
        "Inspecting conversation display.",
        "",
        "### Planning Changes",
        "- Split thinking from execution",
        "- Keep tool order",
      ].join("\n"),
    );

    expect(sections).toEqual([
      {
        summary: "Analyzing Request",
        detail: "Inspecting conversation display.",
      },
      {
        summary: "Planning Changes",
        detail: "- Split thinking from execution\n- Keep tool order",
      },
    ]);
  });

  test("忽略代码块内的标题与加粗行", () => {
    const sections = splitThinkingSections(
      [
        "**Checking Code**",
        "```md",
        "**Not A Heading**",
        "# Also Not A Heading",
        "```",
        "",
        "**Next Step**",
        "Done.",
      ].join("\n"),
    );

    expect(sections).toEqual([
      {
        summary: "Checking Code",
        detail: "```md\n**Not A Heading**\n# Also Not A Heading\n```",
      },
      {
        summary: "Next Step",
        detail: "Done.",
      },
    ]);
  });

  test("不把包含多段加粗的普通正文误拆为小标题", () => {
    const sections = splitThinkingSections(
      [
        "**Analyzing Dependencies**",
        "**A** depends on **B**",
        "**foo** -> **bar**",
      ].join("\n"),
    );

    expect(sections).toEqual([
      {
        summary: "Analyzing Dependencies",
        detail: "**A** depends on **B**\n**foo** -> **bar**",
      },
    ]);
  });

  test("清洗小标题时保留技术标识符、通配符与行内代码字符", () => {
    const sections = splitThinkingSections(
      [
        "**Checking use_conversation_display**",
        "detail 1",
        "",
        "### Matching *.ts files",
        "detail 2",
        "",
        "**Updating `foo_bar` with _emphasis_ and [docs](https://example.com)**",
        "detail 3",
      ].join("\n"),
    );

    expect(sections).toEqual([
      {
        summary: "Checking use_conversation_display",
        detail: "detail 1",
      },
      {
        summary: "Matching *.ts files",
        detail: "detail 2",
      },
      {
        summary: "Updating foo_bar with emphasis and docs",
        detail: "detail 3",
      },
    ]);
  });

  test("纯独白保留首行作为摘要，其余内容归入详情", () => {
    const sections = splitThinkingSections("第一段思考。\n\n第二段继续分析。");
    expect(sections).toEqual([
      {
        summary: "第一段思考。",
        detail: "第二段继续分析。",
      },
    ]);
  });

  test("空白内容返回空数组", () => {
    expect(splitThinkingSections("   \n\t  ")).toEqual([]);
  });
});
