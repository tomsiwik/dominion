# The check of createUI on macOS

What the tests can't show, because they run on the fake system. `ui.sh` runs `ui.ts` in the program, with AppKit and the native renderer. From the repository's root:

```
package/checks/ui.sh ./dominion
```

Nothing appears: the window stays hidden. The steps cover the accessibility tree, pixels, layout, a click, typing in AppKit's text field, a media query after a resize, pictures from a `data:` URL and a file, and an animated background.

`package/checks/ui.sh ./dominion --show` also shows the window on AeroSpace workspace V for about 2 seconds, without taking the keyboard. If AeroSpace doesn't have it on V within a second, the check hides it, fails and stops. It adds a drawn frame and a simulated click, which wait for the display. The window can appear on the current workspace for a moment before it is moved.

Every step prints `ok` or `FAIL`, and the script answers 0 only when all pass.
