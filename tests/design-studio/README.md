# Design Studio tests

Browser tests (Playwright) that load the real page with the files from this checkout substituted in.
They call the live Google and NREL services, so they need a network connection and use a few paid map requests per run.

    npm install && npx playwright install chromium
    cp sites.example.json sites.local.json   # then fill in real addresses (kept out of the repository)
    ./run-all.sh

`node val10.js` runs the ten-site production check and writes `out/val10.json`.
`node pstest.js micro|string|flat|ground` builds a plan set and writes every sheet to `out/` as SVG and PNG.
