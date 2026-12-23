#!/bin/bash
# Reads changed paths on stdin. Prints "false" when none of them can change what the Go tests and the smoke suite see,
# else "true" (.github/workflows/ci.yml). Only the web and the browser suite are known to be outside both, so a path
# this script has never heard of runs them. The smoke suite and the vector scripts import a few files of the web:
# their folders count as the api's.
# shortcut: what those web files import in turn is not followed; today all three import only packages.
cd "$(dirname "$0")/../.." || exit 2
shared=$(grep -rhoE '"(\.\./)+web/[^"]+"' --include='*.ts' --exclude-dir=node_modules apps/smoke apps/api-go/vectors |
  sed -E 's#^"(\.\./)+#apps/#; s#[^/]*"$##' | sort -u)
while IFS= read -r path; do
  case "$path" in "" | docs/* | .claude/* | *.md) continue ;; esac
  case "$path" in apps/web/* | apps/e2e/*) ;; *) echo true && exit ;; esac
  for dir in $shared; do case "$path" in "$dir"*) echo true && exit ;; esac; done
done
echo false
