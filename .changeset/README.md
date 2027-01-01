# Changesets

A change that users of `dmnn` will notice gets a changeset in its pull request:

    pnpm changeset

Pick `dmnn`, the kind of change (patch, minor, major) and write one or two sentences for the changelog. `create-dominion` always gets the same
version by itself. The other packages of the workspace are private and take no part.

Merging to `main` opens or updates the "Version Packages" pull request. Merging that one releases: `.github/workflows/release.yml`
builds the programs on a Mac, packs `package/dist`, publishes it to npm without a token, and makes the version tag and the GitHub
release.

Before the first release, run `pnpm publish:once` from the repository root. It opens npm login if needed and asks you to
confirm the account. It publishes only a README, license and manifest at `0.0.0` for each package, then authorizes
`tomsiwik/dominion` to publish from `release.yml` in the `npm` environment. Preview with `pnpm publish:once --dry-run`.
Merge the version PR soon enough for the workflow to publish both packages within
[npm’s two-day validation window](https://docs.npmjs.com/trusted-publishers/).
