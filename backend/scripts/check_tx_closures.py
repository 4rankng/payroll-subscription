#!/usr/bin/env python3
"""Flag transaction closures that declare txCtx but never use it.

A closure shaped `func(txCtx context.Context) error` that forwards the OUTER
`ctx` to repositories makes them fall back to the base connection, because the
transaction travels in the context (see internal/infra/persistence/
base_repository.go dbForContext). The write silently escapes the transaction and
survives a rollback. That defect shipped in the timesheet service.

Prints one `path:line` per offending closure. Exit status is always 0; the
caller decides how to fail.
"""

import os
import re
import sys

# Matches the closure signature handed to WithTransaction / WithTransactionResult.
DECL = re.compile(
    r"func\(\s*txCtx\s+context\.Context\s*\)\s*"
    r"(?:error|\(\s*(?:interface\{\}|any)\s*,\s*error\s*\))"
)


def strip_noise(src):
    """Blank out comments and string/rune/raw literals, preserving offsets.

    Brace matching must not be confused by braces inside literals or comments.
    """
    out = list(src)
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        if c == "/" and i + 1 < n and src[i + 1] == "/":
            while i < n and src[i] != "\n":
                out[i] = " "
                i += 1
        elif c == "/" and i + 1 < n and src[i + 1] == "*":
            out[i] = out[i + 1] = " "
            i += 2
            while i < n and not (src[i] == "*" and i + 1 < n and src[i + 1] == "/"):
                if src[i] != "\n":
                    out[i] = " "
                i += 1
            if i < n:
                out[i] = out[i + 1] = " "
                i += 2
        elif c in ('"', "'", "`"):
            quote = c
            out[i] = " "
            i += 1
            while i < n:
                if src[i] == "\\" and quote != "`":
                    out[i] = " "
                    if i + 1 < n:
                        out[i + 1] = " "
                    i += 2
                    continue
                if src[i] == quote:
                    out[i] = " "
                    i += 1
                    break
                if src[i] != "\n":
                    out[i] = " "
                i += 1
        else:
            i += 1
    return "".join(out)


def closure_body(clean, match_end):
    """Return the brace-delimited body following a closure signature."""
    open_idx = clean.find("{", match_end)
    if open_idx < 0:
        return None
    depth = 0
    for j in range(open_idx, len(clean)):
        if clean[j] == "{":
            depth += 1
        elif clean[j] == "}":
            depth -= 1
            if depth == 0:
                return clean[open_idx:j]
    return None


def main():
    root_dir = sys.argv[1] if len(sys.argv) > 1 else "internal"
    problems = []
    for root, _dirs, files in os.walk(root_dir):
        for name in sorted(files):
            if not name.endswith(".go") or name.endswith("_test.go"):
                continue
            path = os.path.join(root, name)
            with open(path, encoding="utf-8") as fh:
                raw = fh.read()
            clean = strip_noise(raw)
            for m in DECL.finditer(clean):
                body = closure_body(clean, m.end())
                if body is None:
                    continue
                if not re.search(r"\btxCtx\b", body):
                    line = raw[: m.start()].count("\n") + 1
                    problems.append(f"{path}:{line}")
    for p in problems:
        print(p)
    return 0


if __name__ == "__main__":
    sys.exit(main())
