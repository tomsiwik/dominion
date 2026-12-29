# The check with one visible window

What the tests can't show, because their windows are never on screen. It opens one window, sends it to AeroSpace workspace V, runs the steps and closes itself after 20 seconds.

From the repository's root, with the program built (`blood build launcher.main.main -o dominion`):

```
package/checks/window.sh ./dominion
```

It needs AeroSpace running, and Node with the repository's `typescript` to compile the script. The window can appear on the current workspace for a moment before it is moved. It doesn't take the keyboard. Each time it is shown, it must be on V within a second; otherwise the check hides it, fails and stops.

| Step | Expected |
|---|---|
| shown without activating | visible, and no focus event |
| moved | AeroSpace lists it on V, with the title "dominion check" |
| hidden, shown again | the visible state follows |
| minimized, restored | the minimized state follows, within 2 seconds |
| always on top, all workspaces | both states follow, on and off |
| resized | a resize event with the window's id |
| resizable off and on | no error |
| asked to close, refused | `will-close` arrives and the window stays |
| closed after 20 seconds | `close` arrives, the app is asked to quit, exit code 0 |

Every step prints `ok` or `FAIL`. The last line is `window check: N ok, 0 failed`, and the script answers 0 only then.

`package/checks/window.sh ./dominion --focus` adds activation, maximize and full screen. That takes the keyboard and changes the visible space, so run it only when nobody is working on the Mac.

By hand, not in the script: dragging by a view, sheets, the Dock menu, and `Screen.captureRegion`, which asks for permission to record the screen.
