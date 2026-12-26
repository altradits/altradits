# Ye₿ente (served app)

The wallet Altradits serves at altradits.com/yebente lives in `app/`
(built static files). Its API and wallet library are `api/yebente.js`
and `lib/ywallet.js` in the repo root. No source for this build
lives in this repo: rebuilds are produced outside it and
committed here as new built files. The wallet developed in
this repo is the Self-Custody wallet in `selfcustody/`.

The earlier TypeScript wallet that used to live here now lives at
https://github.com/altradits/yebente-original-wallet and is deployed
separately.
