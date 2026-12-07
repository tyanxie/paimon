import { ChevronRight } from "lucide-react";
import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Collapsible } from "../../components/ui/Collapsible";
import { MarkdownRenderer } from "./Markdown";
import {
  splitThinkingSections,
  type ThinkingSection,
} from "./thinkingSections";

export function ThinkingBlock({
  content,
  streaming,
  onBeforeToggle,
}: {
  content: string;
  streaming: boolean;
  onBeforeToggle?: (element: HTMLElement) => void;
}) {
  const { t } = useTranslation();
  const sections = useMemo(() => splitThinkingSections(content), [content]);

  if (sections.length === 0) {
    return (
      <div className="conversation-thinking">
        <div className="conversation-thinking-row">
          <span className="conversation-thinking-dot" aria-hidden="true" />
          <span className="conversation-thinking-summary">
            <span
              className={`conversation-thinking-summary-text${streaming ? " conversation-thinking-summary-streaming" : ""}`}
            >
              {streaming
                ? t("entries.thinkingStreaming")
                : t("entries.thinking")}
            </span>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="conversation-thinking">
      {sections.map((section, index) => (
        <ThinkingSectionRow
          key={index}
          section={section}
          activeStreaming={streaming && index === sections.length - 1}
          animateEntrance={streaming}
          onBeforeToggle={onBeforeToggle}
        />
      ))}
    </div>
  );
}

function ThinkingSectionRow({
  section,
  activeStreaming,
  animateEntrance,
  onBeforeToggle,
}: {
  section: ThinkingSection;
  activeStreaming: boolean;
  animateEntrance: boolean;
  onBeforeToggle?: (element: HTMLElement) => void;
}) {
  const reducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const [visited, setVisited] = useState(false);
  const contentId = useId();
  const hasDetail = section.detail.length > 0;
  const summaryTextClassName = `conversation-thinking-summary-text${activeStreaming ? " conversation-thinking-summary-streaming" : ""}`;

  return (
    <m.div
      initial={animateEntrance && !reducedMotion ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeOut" }}
      className="conversation-thinking-section"
    >
      {hasDetail ? (
        <>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={(event) => {
              onBeforeToggle?.(event.currentTarget);
              setVisited(true);
              setExpanded((prev) => !prev);
            }}
            className="conversation-thinking-row conversation-thinking-toggle select-none focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
          >
            <ChevronRight
              size={14}
              aria-hidden="true"
              className={`conversation-thinking-icon transition-transform duration-150 motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`}
            />
            <span className="conversation-thinking-summary">
              <span className={summaryTextClassName}>{section.summary}</span>
            </span>
          </button>
          <Collapsible id={contentId} expanded={expanded}>
            {visited && (
              <div className="conversation-thinking-detail">
                <MarkdownRenderer
                  content={section.detail}
                  streaming={activeStreaming}
                />
              </div>
            )}
          </Collapsible>
        </>
      ) : (
        <div className="conversation-thinking-row">
          <span className="conversation-thinking-dot" aria-hidden="true" />
          <span className="conversation-thinking-summary">
            <span className={summaryTextClassName}>{section.summary}</span>
          </span>
        </div>
      )}
    </m.div>
  );
}
