import { Fragment, type ReactNode } from "react";
import { markdownToRichText } from "@/lib/notebook/markdown";
import type { RichText } from "@/lib/notebook/model";
import { MathStatic } from "@/components/math/math-static";

interface Node {
  type: string;
  text?: string;
  attrs?: { latex?: string; start?: number };
  marks?: { type: string }[];
  content?: Node[];
}

const WRAP: Record<string, (children: ReactNode) => ReactNode> = {
  bold: (children) => <strong>{children}</strong>,
  italic: (children) => <em>{children}</em>,
  strike: (children) => <s>{children}</s>,
  code: (children) => <code>{children}</code>,
};

function render(node: Node, key: number): ReactNode {
  const children = node.content?.map(render);
  switch (node.type) {
    case "text":
      return <Fragment key={key}>{(node.marks ?? []).reduce<ReactNode>((inner, mark) => WRAP[mark.type]?.(inner) ?? inner, node.text)}</Fragment>;
    case "inlineMath":
      return <MathStatic key={key} latex={node.attrs?.latex ?? ""} className="rich-math" />;
    case "paragraph":
      return <p key={key}>{children}</p>;
    case "bulletList":
      return <ul key={key}>{children}</ul>;
    case "orderedList":
      return <ol key={key} start={node.attrs?.start}>{children}</ol>;
    case "listItem":
      return <li key={key}>{children}</li>;
    default:
      return <Fragment key={key}>{children}</Fragment>;
  }
}

/** The same document the text editor shows, for reading only. */
export const RichTextView = ({ doc, className = "" }: { doc: RichText; className?: string }) => (
  <div className={`rich-text ${className}`}>{(doc.content as unknown as Node[] | undefined)?.map(render)}</div>
);

/** A sentence or two that may contain maths between dollar signs. */
export function InlineText({ text }: { text: string }) {
  const blocks = (markdownToRichText(text).content ?? []) as unknown as Node[];
  return blocks.map((block, i) => (
    <Fragment key={i}>
      {i > 0 && " "}
      {block.type === "paragraph" ? block.content?.map(render) : render(block, i)}
    </Fragment>
  ));
}
