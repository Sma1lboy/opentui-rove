# opentui-rove

Rove's maintained fork of [OpenTUI](https://github.com/anomalyco/opentui), mounted in [Rove](https://github.com/Sma1lboy/rove) as a git submodule at `vendor/opentui`.

- **Long-lived branch**: `rove` (fast-forward only — never force-push commits already referenced by Rove's `main`)
- **Upstream base**: `v0.8.4` (`d4a2af24ba50636da5f222367f91746a1bf89644`)
- **Remotes**: `origin` = `Sma1lboy/opentui-rove`, `upstream` = `anomalyco/opentui`

## Rove changes over upstream `v0.8.4`

### Native (`packages/native/`)
- `80aa5bb6` — `perf(native): write only the colors that change inside a run of cells`
- `b2859e19` — `chore: package the native library for Rove` (`scripts/rove-package.ts`)

When a frame changes several styled runs next to each other on one row, the stock encoder writes a reset, a cursor move, the foreground and the background before each run. This build writes only the colors that differ when all three hold:

- the previous cell on the row was just written, and it was printable ASCII, so the terminal cursor is known to be on the next column;
- no text attribute has to be turned off (bold to plain still takes a reset);
- the run is not the first of a row.

Graphemes, images and the first run after a skipped cell take the stock path.

Measured in Rove on a 132x46 terminal pane, 10 seconds at 60 frames a second, bytes written to the host terminal:

| output | stock | this build |
| --- | --- | --- |
| every cell a new color each frame | 15.6 MB | 10.2 MB |
| every row rewritten, bold toggling every 9 cells | 14.4 MB | 14.1 MB |
| last two rows rewritten | 69 KB | 69 KB |

CPU time did not move. The gain is bytes on the wire, which matters over SSH.

### JS (`packages/core/`, `packages/react/`)
- Workspace integration for Rove (`vendor/opentui` submodule): dropped unused `@opentui/keymap` workspace devDep, added `build:types` declaration emit scripts, pinned `@types/react-reconciler` to `0.33.0`, exported `OPENTUI_CORE_VERSION`, resolved `@sma1lboy/opentui-rove-<os>-<arch>` ahead of upstream `@opentui/core-<os>-<arch>` in `runtime-assets.bun.ts`, and resolved bundled sibling `parser.worker.js` cleanly.
- Lazy-load `marked` on first Markdown parse (`packages/core/src/renderables/markdown-parser.ts`, `Markdown.ts`) so TUI cold start avoids compiling Markdown regexes and Bun splits `marked` (39.7 KB) into a deferred chunk.
- Defer `FFIRenderLib` construction until `resolveRenderLib()` (`packages/core/src/zig.ts`), removing top-level eager `dlopen` so callers using `setRenderLibPath()` (including Rove's TUI boot) load the native library once instead of twice.
- Reuse scratch buffers and eliminate per-chunk allocations in `encodeStyledText` / `contextBufferColor` (`packages/core/src/zig.ts`): hoist `ot_styled_text_chunk` offsets, write RGBA channels straight into the record buffer, fast-path ASCII UTF-8 bytes into a single contiguous buffer with `encodeInto` fallback for non-ASCII, and reuse checkout-guarded scratch buffers across FFI calls.
- Store packed RGBA channels inline on `RGBA` with lazy `.buffer` `Uint16Array` materialization and allocation-free hex parsing (`packages/core/src/lib/RGBA.ts`, `packages/core/src/zig.ts`), avoiding per-color `Uint16Array(4)` heap allocations on every render frame.

### Upstream cherry-picks
- (none yet)

## Build native libraries

Needs Zig 0.17.0 and Bun. From `packages/native`:

```sh
bun run prepare:zig                       # Zig deps and the host FFmpeg
zig build -Doptimize=ReleaseFast          # lib/aarch64-macos on an Apple silicon Mac

bun scripts/build-ffmpeg.ts --target=x86_64-linux
zig build -Doptimize=ReleaseFast -Dlibrary-target=x86_64-linux-gnu.2.17 -Drequire-video
```

On a Mac with Homebrew's FFmpeg installed, `zig build test` compiles `video-shim.c` against `/opt/homebrew/include` and fails; the library builds above are not affected.

## Native packages

`bun scripts/rove-package.ts <version>` writes one npm package per built target into `dist-rove/`:

- `@sma1lboy/opentui-rove-darwin-arm64`
- `@sma1lboy/opentui-rove-linux-x64`

Each holds the library, the license notices upstream ships with its own native packages, and a `package.json` naming the OpenTUI version it was built from (`opentui`) and the library file (`lib`). Rove bundles `@opentui/core` and `@opentui/react` JS into `@sma1lboy/rove`'s `dist/cli/`, resolves `@sma1lboy/opentui-rove-<os>-<arch>` first when its `opentui` version matches `OPENTUI_CORE_VERSION`, and falls back to upstream `@opentui/core-<os>-<arch>` on uncovered platforms or when `ROVE_STOCK_OPENTUI=1`. Publish with `npm publish --access public` from each directory.

## Syncing upstream fixes

- **Targeted fix (default)**: `git fetch upstream && git cherry-pick -x <sha>`, run `bun --filter @opentui/core test && bun --filter @opentui/react test`, record the commit above, push fast-forward to `origin rove`, then advance the `vendor/opentui` gitlink in Rove. If `packages/native/` changed, rebuild and publish `@sma1lboy/opentui-rove-*` and bump `optionalDependencies` in the same Rove PR.
- **New upstream base tag**: merge the tag into `rove` (never rewrite history referenced by Rove `main`), run `zig build test-abi`, publish updated native packages, and run Rove's `render-track` + `visual-ground-truth`.
