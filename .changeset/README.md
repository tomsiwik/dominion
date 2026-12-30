# Changesets

A change that users of `create-dominion` will notice gets a changeset in its pull request:

    pnpm changeset

Pick `create-dominion`, the kind of change (patch, minor, major) and write one or two sentences for the changelog. The other
packages of the workspace are private and take no part.

Merging to `main` opens or updates the "Version Packages" pull request. Merging that one releases: `.github/workflows/release.yml`
builds the programs on a Mac, packs `package/dist`, publishes it to npm without a token, and makes the version tag and the GitHub
release. `pnpm publish:once` was the one manual step, to put the name on npm and let npm trust that workflow.
