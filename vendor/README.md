# Lingva Scraper dependency

`lingva-scraper-1.3.2.tgz` is the compiled npm package of [Thana-Teros/lingva-scraper](https://github.com/Thana-Teros/lingva-scraper), source commit `af02503c606ce48d86124b7f692c67e46bb1ff7f`. It is included to make Docker and Yarn installs reproducible without publishing a package to npm or requiring GitHub credentials.

SHA-256: `b99580bfe8578e59c34629f9fe8bb00b39c5c6bedc11d0b2cf105a0205ed1fbc`.

To update, build the scraper using `yarn install --frozen-lockfile && yarn build`, run its provider tests, then `yarn pack` and update the local tarball reference in `package.json` and `yarn.lock`.
