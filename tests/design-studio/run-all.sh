#!/bin/bash
# Runs the Design Studio regression against the files in this checkout (not the live copy).
# First time: npm install && npx playwright install chromium, then create sites.local.json.
cd "$(dirname "$0")" || exit 1
F="$(cd ../.. && pwd)/calculators/design-studio/index.html"
mkdir -p out; fail=0
run() { name=$1; shift; node "$@" > "out/$name.txt" 2>&1; pe=$(grep -ci 'PAGEERROR' "out/$name.txt"); ce=$(grep -c 'console.error' "out/$name.txt"); echo "$name: page errors $pe, console errors $ce"; [ "$pe" = 0 ] && [ "$ce" = 0 ] || fail=1; }
run full full.js t "$F"; run features feat.js t "$F"; run features-phone feat.js tm "$F" 390 844; run readiness ready.js "$F"
run finance fin.js quick; run ground gtest.js; run flatroof ftest.js; run new new.js; run map-marks click.js; run project-file proj.js; run datasheets dsr.js
for c in micro string flat ground; do run "planset-$c" pstest.js $c; done
grep -h "IDENTICAL\|^total " out/project-file.txt out/datasheets.txt
[ $fail = 0 ] && echo "ALL CLEAN" || echo "SOMETHING FAILED — see tests/design-studio/out/"
exit $fail
