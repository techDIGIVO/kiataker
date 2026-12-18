import { Fragment, type ReactNode } from "react";

/** **bold** inside a line of a legal document. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    /^\*\*[^*]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
  );
}

/**
 * The few Markdown forms the legal documents use (paragraphs, bold, bullet and numbered lists,
 * tables), drawn as plain HTML. Used by the website pages and the chat's acceptance card, so a
 * landlord reads the same words in both.
 */
export function LegalBody({ text, compact }: { text: string; compact?: boolean }) {
  const blocks = text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const gap = compact ? 8 : 14;
  return (
    <>
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((l) => l.trim().startsWith("|"))) {
          const rows = lines.filter((l) => !/^\|\s*-/.test(l.trim())).map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
          const [head, ...body] = rows;
          return (
            <div key={i} style={{ overflowX: "auto", margin: `0 0 ${gap}px` }}>
              <table style={{ borderCollapse: "collapse", fontSize: compact ? 11.5 : 14, minWidth: "100%" }}>
                <thead><tr>{head!.map((c, j) => <th key={j} style={{ textAlign: "left", padding: "6px 8px", borderBottom: "1px solid rgba(0,0,0,.15)" }}>{inline(c)}</th>)}</tr></thead>
                <tbody>{body.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} style={{ padding: "6px 8px", borderBottom: "1px solid rgba(0,0,0,.07)", verticalAlign: "top" }}>{inline(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        if (lines.every((l) => /^(\s*[-•]\s|\s*\d+\.\s)/.test(l))) {
          const ordered = /^\s*\d+\.\s/.test(lines[0]!);
          const items = lines.map((l) => l.replace(/^\s*([-•]|\d+\.)\s/, ""));
          const List = ordered ? "ol" : "ul";
          return <List key={i} style={{ margin: `0 0 ${gap}px`, paddingLeft: 20 }}>{items.map((it, k) => <li key={k} style={{ marginBottom: 4 }}>{inline(it)}</li>)}</List>;
        }
        return <p key={i} style={{ margin: `0 0 ${gap}px`, whiteSpace: "pre-wrap" }}>{inline(block)}</p>;
      })}
    </>
  );
}
