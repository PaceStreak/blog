#!/usr/bin/env python3
"""Fail the build on markup mistakes that ship silently.

Two classes of problem, both of which have reached production here:

Astro collapses the whitespace between a text node and an inline element, so

    Write to
    <a href="...">hello@pacestreak.com</a>
    and it will get answered.

renders as "Write tohello@pacestreak.comand it will get answered." It is silent,
it survives every linter, and it has now happened three separate times in this
file — so it gets a check rather than another manual fix.

    python3 check-html.py dist
"""

from __future__ import annotations

import base64
import hashlib
import pathlib
import re
import sys

# `Pace<span>Streak</span>` is deliberate: the wordmark is one word in two
# colours. Anything else abutting an inline tag is a missing space.
ALLOWED = {"e<span>"}

# Any glyph, not just a letter. The first version of this check only matched
# [A-Za-z], so it gave a clean bill of health to `</a> ·<a …>` on the 404 pages
# — a typed separator butting straight into the next link.
INLINE_BEFORE = re.compile(r"[A-Za-z0-9,;:)·—–&]<(?:a|em|strong|span|code)\b[^>]*>")
INLINE_AFTER = re.compile(r"</(?:a|em|strong|span|code)>[A-Za-z0-9(·—–]")

# CSS draws separators inside the footer link lists only
# (.footer__meta / .footer__links, via `a + a::before`). A typed separator
# THERE renders doubled. Elsewhere on the page a typed separator is correct, so
# the check is scoped to those containers rather than flagging every one.
SEPARATOR_SCOPE = re.compile(
    r"<(?:p|span)[^>]*class=\"[^\"]*footer__(?:meta|links)[^\"]*\"[^>]*>.*?</(?:p|span)>",
    re.S,
)
TYPED_SEPARATOR = re.compile(r"</a>\s*(?:·|&middot;)\s*<a")

# `application/ld+json` is a data block, not executable, so the CSP does not
# apply to it. Everything else inside <script> would be blocked outright by
# `script-src 'self'` — silently, which is how it shipped once already.
LD_JSON = re.compile(r"<script[^>]*type=\"application/ld\+json\"[^>]*>.*?</script>", re.S)
INLINE_SCRIPT = re.compile(r"<script[^>]*>[^<]")
DATA_URI = re.compile(r"(?:src|href)=\"data:(?!image/)")

# `style-src 'self'` blocks inline style ATTRIBUTES too, not just <style>
# blocks, and it does it silently - the declaration is simply dropped and the
# element renders unstyled. That includes highlighted code: Shiki's per-token
# colours are classes here (src/lib/shiki-classes.mjs), so a style attribute
# inside <pre> is as broken as one anywhere else.
#
# `<style>` elements are checked separately below: the stylesheet is inlined on
# purpose and allowed by hash, so each block's hash must be in dist/_headers.
INLINE_STYLE_ATTR = re.compile(r"<[a-zA-Z][^>]*\sstyle=\"[^\"]")
STYLE_BLOCK = re.compile(r"<style[^>]*>(.*?)</style>", re.S)

# Every Shiki colour class a page uses must be defined in /code.css, and the
# page must link it, or that code renders uncoloured.
CODE_CLASS = re.compile(r"\bsh-(?:c|bg)-[0-9a-f]{3,8}\b")
CODE_CSS_LINK = '<link rel="stylesheet" href="/code.css">'


def site_files(root: pathlib.Path) -> tuple[str, str]:
    def read(name: str) -> str:
        p = root / name
        return p.read_text() if p.exists() else ""

    return read("_headers"), read("code.css")


# Highlighted code is excluded from the prose whitespace-collapse scan below,
# since the `-`/`+` diff marker in a
# highlighted diff block is *meant* to touch the next token with zero space.
PRE_BLOCK = re.compile(r"<pre\b.*?</pre>", re.S)


def check(path: pathlib.Path, headers: str = "", code_css: str = "") -> list[str]:
    html = path.read_text()
    problems = []
    for css in STYLE_BLOCK.findall(html):
        digest = base64.b64encode(hashlib.sha256(css.encode()).digest()).decode()
        if f"'sha256-{digest}'" not in headers:
            problems.append(
                f"{path.name}: inline <style> whose hash isn't in _headers — "
                f"the CSP blocks it and the page renders unstyled"
            )
    used = set(CODE_CLASS.findall(html))
    if used and CODE_CSS_LINK not in html:
        problems.append(f"{path.name}: highlighted code but no link to /code.css")
    for cls in sorted(c for c in used if f".{c}" not in code_css):
        problems.append(f"{path.name}: code colour class {cls} missing from code.css")
    # Shiki wraps every highlighted token — including a diff block's leading
    # `-`/`+` marker — in its own <span>, directly against the next token with
    # no real whitespace between them by design. That is correct rendering,
    # not the prose bug this check exists to catch, so <pre> is excluded here
    # the same way.
    prose = PRE_BLOCK.sub("", html)
    for m in INLINE_BEFORE.finditer(prose):
        frag = m.group(0)
        if re.sub(r"\s+[^>]*>", ">", frag) in ALLOWED or frag in ALLOWED:
            continue
        if any(frag.startswith(a[0]) and a in frag for a in ALLOWED):
            continue
        problems.append(f"{path.name}: text runs into an inline tag: …{frag}")
    for m in INLINE_AFTER.finditer(prose):
        problems.append(f"{path.name}: inline tag runs into text: {m.group(0)}…")

    for scope in SEPARATOR_SCOPE.finditer(html):
        if TYPED_SEPARATOR.search(scope.group(0)):
            problems.append(
                f"{path.name}: typed separator in a footer link list — "
                f"CSS already draws one there, so it renders doubled"
            )

    stripped = LD_JSON.sub("", html)
    if INLINE_SCRIPT.search(stripped):
        problems.append(
            f"{path.name}: inline <script> body — `script-src 'self'` blocks it"
        )
    if DATA_URI.search(stripped):
        problems.append(
            f"{path.name}: data: URI in src/href — the CSP blocks it"
        )
    for m in INLINE_STYLE_ATTR.finditer(stripped):
        tag = m.group(0)[:70]
        problems.append(
            f"{path.name}: inline style attribute — `style-src 'self'` drops it "
            f"silently: {tag}…"
        )
    return problems


def main() -> int:
    root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "dist")
    pages = sorted(root.rglob("*.html"))
    if not pages:
        print(f"no HTML found in {root}", file=sys.stderr)
        return 1

    headers, code_css = site_files(root)
    problems = [p for page in pages for p in check(page, headers, code_css)]
    for p in problems:
        print(f"  {p}", file=sys.stderr)

    if problems:
        print(f"\n{len(problems)} problem(s) in the built HTML.", file=sys.stderr)
        return 1

    print(f"checked {len(pages)} page(s): markup and CSP checks pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
