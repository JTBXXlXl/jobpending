import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { preHtml } = require('@dcloudio/uni-cli-shared/dist/preprocess/index.js')

// uni's MP using-component pass expects an inline template. Resolve local,
// versioned presentation sources BEFORE that pass; never fetch runtime code.
export function expandThemeSource(source, filename, watch = () => {}, preprocess = text => text) {
  return source.replace(/<template src="([^"]+)"><\/template>/g, (_, relative) => {
    const target = resolve(dirname(filename), relative)
    watch(target)
    return `<template>${preprocess(readFileSync(target, 'utf8'), target)}</template>`
  })
}
export function readPresentation(url) {
  const path = url instanceof URL ? fileURLToPath(url) : url
  return expandThemeSource(readFileSync(path, 'utf8'), path)
}
export function themeSources() {
  const owners = new Map()
  return {
    name: 'local-versioned-theme-templates', enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.vue') || !code.includes('<template src=')) return
      return { code: expandThemeSource(code, id, target => {
        this.addWatchFile(target)
        if (!owners.has(target)) owners.set(target, new Set())
        owners.get(target).add(id)
      }, preHtml), map: null }
    },
    handleHotUpdate(context) {
      const files = owners.get(context.file)
      if (files) return [...files].flatMap(file => [...(context.server.moduleGraph.getModulesByFile(file) || [])])
    },
  }
}
