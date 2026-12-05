import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { resolveBundledDefaultParserAsset } from "../lib/tree-sitter/default-parser-assets.bun.js"
import { getCurrentNodeAssetTarget, getNativeAssetDescriptor } from "../node-asset-target.js"
import { OPENTUI_CORE_VERSION } from "../version.js"
import { resolveAssetPath, resolveAssetRootPath } from "./assets.js"
import { resolveBundledFilePath } from "./runtime.js"

interface NativePackageModule {
  readonly default: string
}

const CORE_ASSET_PREFIX = "@opentui/core/"
const PARSER_WORKER_ASSET_KEY = `${CORE_ASSET_PREFIX}parser.worker.js`
const TREE_SITTER_WASM_ASSET_KEY = "web-tree-sitter/tree-sitter.wasm"

function resolveBundledTreeSitterWorkerPath(): string {
  const sibling = fileURLToPath(new URL("./parser.worker.js", import.meta.url))
  if (existsSync(sibling)) return sibling
  const sourceTs = fileURLToPath(new URL("../lib/tree-sitter/parser.worker.ts", import.meta.url))
  if (existsSync(sourceTs)) return sourceTs
  return fileURLToPath(new URL("../lib/tree-sitter/parser.worker.js", import.meta.url))
}

function resolveRoveNativeLibraryPath(): string | undefined {
  if (process.env.ROVE_STOCK_OPENTUI === "1") return undefined
  if (process.platform === "linux" && process.env.OPENTUI_LIBC === "musl") return undefined
  try {
    const require = createRequire(import.meta.url)
    const manifestPath = require.resolve(`@sma1lboy/opentui-rove-${process.platform}-${process.arch}/package.json`)
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { opentui?: string; lib?: string }
    if (!manifest.lib || !manifest.opentui || manifest.opentui !== OPENTUI_CORE_VERSION) return undefined
    const libPath = join(dirname(manifestPath), manifest.lib)
    return existsSync(libPath) ? libPath : undefined
  } catch {
    return undefined
  }
}

export function resolveDefaultParserAsset(relativePath: string, fallbackPath: URL): Promise<string> {
  return resolveBundledDefaultParserAsset(relativePath, fallbackPath)
}

export function resolveDefaultTreeSitterWorkerPath(_fallbackPath: URL): string {
  return resolveAssetPath(PARSER_WORKER_ASSET_KEY, resolveBundledTreeSitterWorkerPath())
}

export function resolveTreeSitterWasm(): Promise<string> {
  return resolveBundledFilePath(
    TREE_SITTER_WASM_ASSET_KEY,
    () => import("web-tree-sitter/tree-sitter.wasm" as string, { with: { type: "wasm" } }),
    () => import.meta.resolve(TREE_SITTER_WASM_ASSET_KEY),
    import.meta.url,
  )
}

export async function resolveNativeLibraryPath(): Promise<string> {
  const asset = getNativeAssetDescriptor(getCurrentNodeAssetTarget())
  if (process.env.OPENTUI_LIB_PATH) {
    return resolve(process.env.OPENTUI_LIB_PATH)
  }

  const configuredPath = resolveAssetRootPath(asset.key)
  if (configuredPath !== undefined) {
    return configuredPath
  }

  const roveLibPath = resolveRoveNativeLibraryPath()
  if (roveLibPath !== undefined) {
    return roveLibPath
  }

  if (process.platform === "darwin") {
    if (process.arch === "x64") {
      return ((await import("@opentui/core-darwin-x64" as string)) as NativePackageModule).default
    }
    if (process.arch === "arm64") {
      return ((await import("@opentui/core-darwin-arm64" as string)) as NativePackageModule).default
    }
  }

  if (process.platform === "linux") {
    if (process.arch === "x64") {
      if (process.env.OPENTUI_LIBC === "musl") {
        return ((await import("@opentui/core-linux-x64-musl" as string)) as NativePackageModule).default
      }
      return ((await import("@opentui/core-linux-x64" as string)) as NativePackageModule).default
    }

    if (process.arch === "arm64") {
      if (process.env.OPENTUI_LIBC === "musl") {
        return ((await import("@opentui/core-linux-arm64-musl" as string)) as NativePackageModule).default
      }
      return ((await import("@opentui/core-linux-arm64" as string)) as NativePackageModule).default
    }
  }

  if (process.platform === "win32") {
    if (process.arch === "x64") {
      return ((await import("@opentui/core-win32-x64" as string)) as NativePackageModule).default
    }
    if (process.arch === "arm64") {
      return ((await import("@opentui/core-win32-arm64" as string)) as NativePackageModule).default
    }
  }

  throw new Error(`OpenTUI is not supported on the current platform: ${asset.packageName}`)
}
