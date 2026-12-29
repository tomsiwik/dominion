# Kitchen

One test per feature of the SDK, grouped by area. Start it with `dominion dev`: the window lists the tests that need a person, with a button for each.

Two arguments of the app run the other tests without a window, and it exits with 1 if one fails. A complete run ends with a line like `17 of 17 passed, 14 not run`:

- `--headless` runs the tests that leave no trace on the Mac. Use it with the bundled app.
- `--headless --fake` runs the tests that need neither macOS nor a bundle, and those that change the clipboard, the Dock, the menu bar and so on. It's only for `dominion-headless`, where the system is a fake.
