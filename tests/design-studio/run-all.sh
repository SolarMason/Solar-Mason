#!/bin/bash
# Runs the Design Studio regression against the files in this checkout (not the live copy).
# First time: npm install && npx playwright install chromium, then create sites.local.json and put a sample utility bill here as bill.pdf.
cd "$(dirname "$0")" || exit 1
F="$(cd ../.. && pwd)/calculators/design-studio/index.html"
mkdir -p out; fail=0
run() { name=$1; shift; node "$@" > "out/$name.txt" 2>&1; rc=$?; pe=$(grep -ci 'PAGEERROR' "out/$name.txt"); ce=$(grep -c 'console.error' "out/$name.txt"); echo "$name: page errors $pe, console errors $ce$([ $rc = 0 ] || echo ", SCRIPT CRASHED (exit $rc)")"; [ "$pe" = 0 ] && [ "$ce" = 0 ] && [ $rc = 0 ] || fail=1; }
run full full.js t "$F"; run features feat.js t "$F"; run features-phone feat.js tm "$F" 390 844; run readiness ready.js "$F"
run finance fin.js quick; run ground gtest.js; run flatroof ftest.js; run new new.js; run map-marks click.js; run project-file proj.js; run project-ground proj2.js; run project-flat proj3.js; run datasheets dsr.js
for c in micro string flat ground; do run "planset-$c" pstest.js $c; done
INV=SE50KUS run planset-commercial-string pstest.js flat; CEN='ABB PVS800-57-0100kW-A' run planset-central pstest.js flat; run guide guide.js
grep -h "IDENTICAL\|^total " out/project-file.txt out/project-ground.txt out/project-flat.txt out/datasheets.txt
[ "$(grep -c "IDENTICAL: true" out/project-file.txt out/project-ground.txt out/project-flat.txt | grep -c ":1")" = 3 ] || { echo "project file round trip NOT identical"; fail=1; }
[ $fail = 0 ] && echo "ALL CLEAN" || echo "SOMETHING FAILED — see tests/design-studio/out/"
exit $fail
