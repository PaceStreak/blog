import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { codeCss } from "../lib/shiki-classes.mjs";

// Shiki's token colours as a stylesheet, so the CSP can be `style-src 'self'`.
// Built from every post's rendered HTML (drafts included: they still render),
// so it holds exactly the colours the highlighted code uses.
export const GET: APIRoute = async () => {
  const posts = await getCollection("blog");
  const html = posts.map((p) => p.rendered?.html ?? "").join("\n");
  return new Response(codeCss(html), {
    headers: { "Content-Type": "text/css; charset=utf-8" },
  });
};
