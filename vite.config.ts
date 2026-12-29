import { createReadStream, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { APP_NAME } from './src/config.ts'
import { checkEnv } from './src/env.ts'

/**
 * The list of things the browser is allowed to do on our site.
 * Even if someone manages to inject a script, the browser refuses to run it.
 */
function contentSecurityPolicy(supabaseUrl: string): string {
  return [
    "default-src 'self'",
    `connect-src 'self' ${supabaseUrl}`,
    // "blob:" is for the photos that the student is preparing.
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ')
}

/** Writes the site name and, in the production build only, the security policy into index.html. */
function htmlPlugin(supabaseUrl: string, isBuild: boolean): Plugin {
  return {
    name: 'daftari-html',
    transformIndexHtml(html) {
      return {
        html: html.replaceAll('__APP_NAME__', APP_NAME),
        tags: isBuild
          ? [
              {
                tag: 'meta',
                attrs: {
                  'http-equiv': 'Content-Security-Policy',
                  content: contentSecurityPolicy(supabaseUrl),
                },
                injectTo: 'head-prepend',
              },
            ]
          : [],
      }
    },
  }
}

/**
 * The PDF viewer needs extra files for some scanned images and fonts.
 * Copies them to /pdfjs/ in the build, and serves them during development.
 */
function pdfAssetsPlugin(): Plugin {
  const source = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist')
  const files = ['wasm', 'standard_fonts'].flatMap((folder) =>
    readdirSync(path.join(source, folder))
      .filter((name) => !name.startsWith('quickjs')) // only for scripts inside PDFs
      .map((name) => `${folder}/${name}`),
  )
  return {
    name: 'daftari-pdf-assets',
    generateBundle() {
      for (const file of files) {
        this.emitFile({
          type: 'asset',
          fileName: `pdfjs/${file}`,
          source: readFileSync(path.join(source, file)),
        })
      }
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (request, response, next) => {
        const file = files.find((name) => `/${name}` === request.url)
        if (!file) return next()
        if (file.endsWith('.js')) response.setHeader('Content-Type', 'text/javascript')
        if (file.endsWith('.wasm')) response.setHeader('Content-Type', 'application/wasm')
        createReadStream(path.join(source, file)).pipe(response)
      })
    },
  }
}

export default defineConfig(({ command, mode }) => {
  // Stops here, with a clear message, if a value is missing or if a secret key was pasted.
  const env = checkEnv(loadEnv(mode, process.cwd(), 'VITE_'))

  return {
    // The site is at the root of https://<org>.github.io/
    base: '/',
    plugins: [react(), htmlPlugin(env.supabaseUrl, command === 'build'), pdfAssetsPlugin()],
    // Google sends the user back to this exact address, so never switch port silently.
    server: { port: 5173, strictPort: true },
  }
})
