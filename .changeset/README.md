# Changesets

This folder is managed by
[Changesets](https://github.com/changesets/changesets). It holds the
pending changesets that drive versioning and the changelog on release.

Run `pnpm changeset` to create a changeset for a user-facing change,
pick a semver bump (`patch` / `minor` / `major`), and commit the
generated file with your PR. The release workflow
(`.github/workflows/release.yml`) turns merged changesets into a
version PR, and publishes to npm once that PR is merged.
