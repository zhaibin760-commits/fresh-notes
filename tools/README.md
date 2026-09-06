# Build tools

`rcedit-x64.exe` is vendored from `rcedit` 5.0.2 (MIT):
https://github.com/electron/node-rcedit

The release build uses it to embed `icon.ico` and Fresh Notes version metadata
into the Windows executable. It is a build-time tool and is not copied into the
published application.
