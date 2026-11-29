import { describe, it, expect } from "vitest";
import { outermostBlocks, pickMainHtml } from "../src/lib/articleFetch";

const body = "Full body paragraph with the real reporting in it. ".repeat(20);
const text = (html: string) => html.replace(/<[^>]+>/g, " ");

describe("pickMainHtml", () => {
  it("keeps the whole article when a summary box is a nested <article>", () => {
    const html = `<body><article><article class="summary"><p>Key points only.</p></article><p>${body}</p></article></body>`;
    const picked = text(pickMainHtml(html));
    expect(picked).toContain("Key points only.");
    expect(picked).toContain("real reporting");
  });

  it("prefers the longest <article>, not the first", () => {
    const html = `<body><article><p>Teaser summary.</p></article><article><p>${body}</p></article></body>`;
    expect(text(pickMainHtml(html))).toContain("real reporting");
  });

  it("falls back to <body> when no article/main block has real content", () => {
    const html = `<body><article>tiny</article><div><p>${body}</p></div></body>`;
    expect(text(pickMainHtml(html))).toContain("real reporting");
  });
});

describe("outermostBlocks", () => {
  it("balances nested tags", () => {
    expect(outermostBlocks("<a><article>x<article>y</article>z</article>", "article")).toEqual([
      "x<article>y</article>z",
    ]);
  });
});
