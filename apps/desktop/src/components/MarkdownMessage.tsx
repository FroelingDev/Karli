import * as React from "react";

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches: `code`, [label](url), **bold**, *italic*
  const pattern =
    /(`[^`]+`|\[[^\]]+\]\((?:https?:\/\/|mailto:)[^)]+\)|\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code key={key++} className="karli-md-inline-code">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key++} className="karli-md-strong">
          {renderInlineMarkdown(token.slice(2, -2))}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key++} className="karli-md-em">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("[")) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        nodes.push(
          <a
            key={key++}
            href={linkMatch[2]}
            target="_blank"
            rel="noreferrer"
            className="karli-md-link"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

/**
 * Crisp, XSS-safe Markdown renderer for Karli's iMessage-style chat bubbles.
 * Formats headings, bold, italics, inline/fenced code, lists, blockquotes, and links
 * with zero raw asterisk clutter.
 */
export function MarkdownMessage({ text }: { text: string }): React.ReactElement {
  const blocks = React.useMemo(() => {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const result: React.ReactNode[] = [];
    let i = 0;
    let key = 0;

    while (i < lines.length) {
      const line = lines[i]!;

      // Fenced code block
      if (line.trimStart().startsWith("```")) {
        const lang = line.trimStart().slice(3).trim();
        const codeLines: string[] = [];
        i += 1;
        while (i < lines.length && !lines[i]!.trimStart().startsWith("```")) {
          codeLines.push(lines[i]!);
          i += 1;
        }
        i += 1; // consume closing ```
        result.push(
          <pre key={key++} className="karli-md-pre" data-lang={lang || undefined}>
            <code>{codeLines.join("\n")}</code>
          </pre>,
        );
        continue;
      }

      // Blank line
      if (!line.trim()) {
        i += 1;
        continue;
      }

      // Headings
      const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1]!.length;
        result.push(
          <div key={key++} className={`karli-md-h karli-md-h${level}`}>
            {renderInlineMarkdown(headingMatch[2]!)}
          </div>,
        );
        i += 1;
        continue;
      }

      // Blockquote
      if (line.trimStart().startsWith("> ")) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i]!.trimStart().startsWith("> ")) {
          quoteLines.push(lines[i]!.trimStart().slice(2));
          i += 1;
        }
        result.push(
          <blockquote key={key++} className="karli-md-quote">
            {quoteLines.map((ql, idx) => (
              <div key={idx}>{renderInlineMarkdown(ql)}</div>
            ))}
          </blockquote>,
        );
        continue;
      }

      // Unordered list
      if (/^\s*[-*•]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i]!)) {
          items.push(lines[i]!.replace(/^\s*[-*•]\s+/, ""));
          i += 1;
        }
        result.push(
          <ul key={key++} className="karli-md-ul">
            {items.map((item, idx) => (
              <li key={idx}>{renderInlineMarkdown(item)}</li>
            ))}
          </ul>,
        );
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
          items.push(lines[i]!.replace(/^\s*\d+\.\s+/, ""));
          i += 1;
        }
        result.push(
          <ol key={key++} className="karli-md-ol">
            {items.map((item, idx) => (
              <li key={idx}>{renderInlineMarkdown(item)}</li>
            ))}
          </ol>,
        );
        continue;
      }

      // Horizontal rule
      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
        result.push(<hr key={key++} className="karli-md-hr" />);
        i += 1;
        continue;
      }

      // Paragraph (collect consecutive plain text lines)
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i]!.trim() !== "" &&
        !lines[i]!.trimStart().startsWith("```") &&
        !/^(#{1,4})\s+/.test(lines[i]!) &&
        !lines[i]!.trimStart().startsWith("> ") &&
        !/^\s*[-*•]\s+/.test(lines[i]!) &&
        !/^\s*\d+\.\s+/.test(lines[i]!)
      ) {
        paraLines.push(lines[i]!);
        i += 1;
      }
      result.push(
        <p key={key++} className="karli-md-p">
          {paraLines.map((pl, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 ? <br /> : null}
              {renderInlineMarkdown(pl)}
            </React.Fragment>
          ))}
        </p>,
      );
    }

    return result;
  }, [text]);

  return <div className="karli-md-root">{blocks}</div>;
}
