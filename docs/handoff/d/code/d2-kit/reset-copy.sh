#!/bin/bash
# Puts the copy back to its base commit.
cd "${TO:-/tmp/claude-0/s/479666850261/scratchpad/dspec/try/d2-kit/repo}" && git checkout -q -- . && git clean -fdq apps/web/src packages && echo reset
