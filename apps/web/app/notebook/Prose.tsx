import { Lexer, type Token } from "marked";
import { createElement, type ReactNode } from "react";

// Untrusted Markdown never loads a resource by itself.
type Follow = ((href: string) => void) | "link";
function children(t: Token, follow?: Follow) {
  return "tokens" in t && t.tokens ? render(t.tokens, follow) : t.raw;
}

function render(tokens: Token[], follow?: Follow): ReactNode {
  return tokens.map((t, i): ReactNode => {
    switch (t.type) {
      case "link":
        if (follow === "link") return /^(?:https?:\/\/|\/[a-z])/i.test(t.href)
          ? <a key={i} href={t.href} rel="noreferrer">{children(t)}</a> : children(t);
        return follow && /^(?:https?:\/\/|[\w./@+-]+$)/i.test(t.href)
          ? <button type="button" key={i} className="nd-link" onClick={() => follow(t.href)}>{children(t)}</button>
          : children(t);
      case "heading": return createElement("h" + t.depth, { key: i }, children(t, follow));
      case "paragraph": return <p key={i}>{children(t, follow)}</p>;
      case "blockquote": return <blockquote key={i}>{children(t, follow)}</blockquote>;
      case "strong": return <strong key={i}>{children(t, follow)}</strong>;
      case "em": return <em key={i}>{children(t, follow)}</em>;
      case "codespan": return <code key={i}>{t.text}</code>;
      case "code": return <pre key={i}>{t.text}</pre>;
      case "br": return <br key={i} />;
      case "hr": return <hr key={i} />;
      case "space": return null;
      case "list": {
        const List = t.ordered ? "ol" : "ul";
        return <List key={i}>{t.items.map((item: Token, j: number) =>
          <li key={j}>{children(item, follow)}</li>)}</List>;
      }
      default: return children(t, follow);
    }
  });
}

export function Prose({ content, follow, pageTitle }: { content: string; follow?: Follow; pageTitle?: string }) {
  const tokens = Lexer.lex(content);
  const first = tokens.find(token => token.type !== "space");
  if (pageTitle && first?.type === "heading" && first.depth === 1 && first.text === pageTitle) {
    tokens.splice(0, tokens.indexOf(first) + 1);
    if (!tokens.length) return null;
  }
  return follow === "link" ? <>{render(tokens, follow)}</> : <div className="nd-prose">{render(tokens, follow)}</div>;
}
