import { Lexer, type Token } from "marked";
import { createElement, type ReactNode } from "react";

// Untrusted Markdown. Keep raw HTML, links and image URLs inert.
function children(t: Token) {
  return "tokens" in t && t.tokens ? render(t.tokens) : t.raw;
}

function render(tokens: Token[]): ReactNode {
  return tokens.map((t, i): ReactNode => {
    switch (t.type) {
      case "heading": return createElement("h" + t.depth, { key: i }, children(t));
      case "paragraph": return <p key={i}>{children(t)}</p>;
      case "blockquote": return <blockquote key={i}>{children(t)}</blockquote>;
      case "strong": return <strong key={i}>{children(t)}</strong>;
      case "em": return <em key={i}>{children(t)}</em>;
      case "codespan": return <code key={i}>{t.text}</code>;
      case "code": return <pre key={i}>{t.text}</pre>;
      case "br": return <br key={i} />;
      case "hr": return <hr key={i} />;
      case "space": return null;
      case "list": {
        const List = t.ordered ? "ol" : "ul";
        return <List key={i}>{t.items.map((item: Token, j: number) =>
          <li key={j}>{children(item)}</li>)}</List>;
      }
      default: return children(t);
    }
  });
}

export function Prose({ content }: { content: string }) {
  return <div className="nd-prose">{render(Lexer.lex(content))}</div>;
}
