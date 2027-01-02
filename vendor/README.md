# Lingva Scraper dependency

`lingva-scraper-1.3.3.tgz` is the compiled npm package of [Thana-Teros/lingva-scraper](https://github.com/Thana-Teros/lingva-scraper), source commit `af02503c606ce48d86124b7f692c67e46bb1ff7f`. Apply the included libretranslate.patch to that revision before building to support the complete Argos catalog. It is included to make Docker and Yarn installs reproducible without publishing a package to npm or requiring GitHub credentials.

SHA-256: `686bf6a9f29b81fc2c26f3bd737a80b9a50d67159e662c73c79dd1983a74cb1d`.

To update, build the scraper using `yarn install --frozen-lockfile && yarn build`, run its provider tests, then `yarn pack` and update the local tarball reference in `package.json` and `yarn.lock`.
